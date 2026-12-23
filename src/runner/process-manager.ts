import { stripVTControlCharacters } from 'node:util';
import { Dashboard } from './dashboard.js';
import { createInterface } from 'node:readline';
import { get } from 'node:http';
import { listening } from '../validators/connectivity.js';
import { execa, type ResultPromise } from 'execa';
import chalk from 'chalk';
import type { ComponentService } from '../types/project.js';
import { logger } from '../utils/logger.js';
import { resolveWithinRoot } from '../utils/filesystem.js';
import { resolveExecutable, needsWindowsShell, assertSafeShellArgs } from '../utils/process.js';
import { PythonInstaller } from '../installers/python-installer.js';

export interface RunningService {
  name: string;
  service: ComponentService;
  subprocess?: ResultPromise;
  color: (text: string) => string;
  detectedUrl?: string;
  status: 'starting' | 'running' | 'stopped' | 'failed';
}

const SERVICE_COLORS = [chalk.cyan, chalk.magenta, chalk.yellow, chalk.green, chalk.blue, chalk.red];

export async function killProcessTree(pid: number): Promise<void> {
  if (process.platform === 'win32') {
    await execa('taskkill', ['/pid', String(pid), '/T', '/F']);
    return;
  }

  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Process may already be dead
  }
}

export class ProcessManager {
  private services: RunningService[] = [];
  interrupted = false;
  private isShuttingDown = false;
  private shutdownPromise?: Promise<void>;

  private signalHandler?: () => void;

  private dashboard?: Dashboard;
  private ready = false;
  private waiting = new Map<RunningService, (restart: boolean) => void>();
  private restarting = new Map<RunningService, Promise<void>>();

  constructor(
    services: ComponentService[],
    private terminal?: { input: typeof process.stdin; output: typeof process.stdout }
  ) {
    this.services = services.map((svc, i) => ({
      name: svc.name.toUpperCase(),
      service: svc,
      color: SERVICE_COLORS[i % SERVICE_COLORS.length],
      status: 'starting',
    }));
  }

  async startAll(projectRoot: string): Promise<void> {
    if (this.services.length === 0) {
      logger.warn('No development services configured to run.');
      return;
    }

    if (!this.terminal) logger.info('Press Ctrl+C to stop all services');

    const ports = new Map<number, string>();
    for (const { service } of this.services) {
      if (!service.port) continue;
      // Never block startup on a guessed port. Readiness checks, however,
      // need an unambiguous target or they could accept an unrelated server.
      if (
        service.inferredPort &&
        !service.healthPath &&
        !service.startupTimeoutMs &&
        !this.services.some((item) => item.service.dependsOn?.includes(service.name))
      )
        continue;
      const previous = ports.get(service.port);
      if (previous !== undefined)
        throw new Error(
          'Port ' +
            service.port +
            ' is assigned to both ' +
            previous +
            ' and ' +
            service.name +
            '. Set different ports in their startup commands or devset.config.json.'
        );
      ports.set(service.port, service.name);
    }
    for (const [port, name] of ports) {
      if (await listening(port))
        throw new Error(
          'Port ' +
            port +
            ' is in use on 127.0.0.1. Stop the listener or change the port for ' +
            name +
            '.'
        );
    }
    // Validate the entire service graph before launching anything.
    const services = new Map(this.services.map((item) => [item.service.name, item]));
    if (services.size !== this.services.length) throw new Error('Duplicate service name');
    const groups: RunningService[][] = [];
    const pending = new Set(this.services);
    while (pending.size) {
      const ready = [...pending].filter((item) =>
        (item.service.dependsOn || []).every((name) => {
          const parent = services.get(name);
          if (!parent) throw new Error('Missing service ' + name);
          return !pending.has(parent);
        })
      );
      if (!ready.length) throw new Error('Circular service dependency');
      groups.push(ready);
      for (const item of ready) pending.delete(item);
    }
    this.registerSignalHandlers();
    const jobs: Promise<void>[] = [];
    try {
      if (this.terminal) {
        this.dashboard = new Dashboard(
          this.services,
          this.signalHandler!,
          (item) => this.restart(item),
          this.terminal.input,
          this.terminal.output
        );
        if (!this.dashboard.open()) this.dashboard = undefined;
      }
      for (const group of groups) {
        if (this.isShuttingDown) break;
        for (const item of group) jobs.push(this.supervise(item, projectRoot));
        await Promise.all(
          group.map(async (item) => {
            const svc = item.service;
            const required = this.services.some((s) => s.service.dependsOn?.includes(svc.name));
            if (!svc.port || (!required && !svc.startupTimeoutMs && !svc.healthPath)) return;
            const deadline = Date.now() + (svc.startupTimeoutMs || 30000);
            while (!this.isShuttingDown) {
              if (svc.healthPath ? await healthy(svc.port, svc.healthPath) : await listening(svc.port)) {
                if (this.dashboard) this.dashboard.log(item, 'Listening on ' + svc.port);
                else logger.info(svc.name + ' is listening on ' + svc.port);
                return;
              }
              if (Date.now() >= deadline || item.status === 'stopped')
                throw new Error(svc.name + ' failed readiness on port ' + svc.port);
              await new Promise((resolve) => setTimeout(resolve, 150));
            }
          })
        );
      }
      this.ready = true;
      await Promise.all(jobs);
      if (this.shutdownPromise) await this.shutdownPromise;
      const failures = this.services.filter((item) => item.status === 'failed');
      if (failures.length && !this.interrupted)
        throw new Error('Service failed: ' + failures.map((s) => s.name).join(', '));
    } catch (error) {
      await this.shutdown();
      throw error;
    } finally {
      this.dashboard?.close();
      this.cleanupSignalHandlers();
    }
  }

  private restart(item: RunningService) {
    if (!this.ready || this.isShuttingDown) return 'Wait for startup to finish';
    const wake = this.waiting.get(item);
    if (wake) {
      this.waiting.delete(item);
      item.subprocess = undefined;
      item.status = 'starting';
      wake(true);
      return 'Restart requested';
    }
    const child = item.subprocess;
    if (!child?.pid || item.status !== 'running' || this.restarting.has(item)) return 'Service is busy';
    const task = killProcessTree(child.pid).catch((error) => {
      this.restarting.delete(item);
      this.dashboard?.log(item, 'Restart failed: ' + error);
    });
    this.restarting.set(item, task);
    return 'Restart requested';
  }

  private async supervise(item: RunningService, root: string) {
    const retries = item.service.restartLimit || 0;
    let attempt = 0;
    while (!this.isShuttingDown) {
      item.status = 'starting';
      item.detectedUrl = undefined;
      item.subprocess = undefined;
      this.startService(item, root);
      const child = item.subprocess as ResultPromise | undefined;
      const result = await child?.catch(() => undefined);
      if (this.isShuttingDown) return;
      const task = this.restarting.get(item);
      if (task) {
        await task;
        if (this.restarting.delete(item)) {
          attempt = 0;
          continue;
        }
      }
      if (result?.exitCode === 0) {
        item.status = 'stopped';
        this.dashboard?.log(item, 'Service stopped');
      } else {
        item.status = 'failed';
        const error = item.name + ' failed' + (result?.shortMessage ? ' ' + result.shortMessage : '');
        if (this.dashboard) this.dashboard.log(item, error);
        else logger.error(error);
        if (attempt++ < retries) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          continue;
        }
        if (!this.dashboard || !this.ready) {
          await this.shutdown();
          return;
        }
      }
      if (!this.dashboard) return;
      // Leave crashed services available for inspection and manual restart.
      if (this.services.every((s) => s.status === 'stopped')) {
        for (const wake of this.waiting.values()) wake(false);
        this.waiting.clear();
        return;
      }
      const restart = await new Promise<boolean>((resolve) => this.waiting.set(item, resolve));
      if (!restart) return;
      attempt = 0;
    }
  }

  private startService(item: RunningService, projectRoot: string): void {
    const svc = item.service;
    const log = (line: string, error = false) => {
      if (this.dashboard) this.dashboard.log(item, line);
      else (error ? console.error : console.log)(item.color('[' + item.name + '] ') + line);
    };
    const workingDir = resolveWithinRoot(projectRoot, svc.directory);
    if (!workingDir) {
      log(chalk.red(`Refusing to start service outside project root: ${svc.directory}`), true);
      item.status = 'failed';
      return;
    }

    log(chalk.dim(`Starting service in ${svc.directory}`));

    // Resolve python executable in venv if python service
    let command = svc.command;
    const args = [...(svc.args || [])];

    if (command === 'python' || command === 'python3') {
      const venvPy = PythonInstaller.getVenvPython(workingDir);
      if (venvPy) {
        command = venvPy;
      }
    }

    const resolvedExe = resolveExecutable(command);
    const useShell = needsWindowsShell(resolvedExe);

    try {
      if (useShell) {
        assertSafeShellArgs(resolvedExe, args);
      }
      const env = { ...process.env, ...svc.env };
      if (!env.NO_COLOR && env.FORCE_COLOR === undefined) env.FORCE_COLOR = '1';
      const subprocess = execa(resolvedExe, args, {
        cwd: workingDir,
        env,
        reject: false,
        buffer: false,
        detached: process.platform !== 'win32',
        shell: useShell,
      });

      item.subprocess = subprocess;
      subprocess.once('spawn', () => {
        item.status = 'running';
        this.dashboard?.refresh();
      });

      for (const input of [subprocess.stdout, subprocess.stderr]) {
        if (!input) continue;
        createInterface({ input, crlfDelay: Infinity }).on('line', (line) => {
          const url = stripVTControlCharacters(line).match(
            /https?:\/\/(?:[\w.-]+|\[::1\]):\d{1,5}/i
          )?.[0];
          if (url && !item.detectedUrl) {
            item.detectedUrl = url;
            if (!this.dashboard) log(chalk.green('Reported URL ' + url));
          }
          log(line);
        });
      }
    } catch (cause) {
      const err = cause instanceof Error ? cause : new Error(String(cause));
      log(chalk.red(`Failed to spawn: ${err.message}`), true);
      item.status = 'failed';
    }
  }

  async shutdown(): Promise<void> {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.isShuttingDown = true;
    this.dashboard?.close();
    for (const wake of this.waiting.values()) wake(false);
    this.waiting.clear();
    console.log('\n' + chalk.yellow('Shutting down all services gracefully...'));

    this.shutdownPromise = (async () => {
      const activeServices = this.services.filter(
        (item) =>
          item.subprocess && item.subprocess.pid && item.status !== 'stopped' && item.status !== 'failed'
      );

      if (process.platform === 'win32') {
        const results = await Promise.allSettled(
          activeServices.map((item) => killProcessTree(item.subprocess!.pid!))
        );
        results.forEach((result, i) => {
          if (result.status === 'rejected') {
            activeServices[i].subprocess?.kill();
            logger.error('Process tree shutdown failed: ' + result.reason);
          }
        });
      } else {
        for (const item of activeServices) {
          try {
            process.kill(-item.subprocess!.pid!, 'SIGTERM');
          } catch {
            // Process may already be dead
          }
        }

        // Wait up to 1500ms for services to exit cleanly before force-killing
        const waitAll = Promise.allSettled(activeServices.map((item) => item.subprocess!));
        const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1500));
        await Promise.race([waitAll, timeout]);

        {
          for (const item of activeServices) {
            try {
              await killProcessTree(item.subprocess!.pid!);
            } catch {
              // Process may already be dead
            }
          }
        }
      }

      for (const item of activeServices) {
        item.status = 'stopped';
      }

      this.cleanupSignalHandlers();
    })();

    return this.shutdownPromise;
  }

  private registerSignalHandlers(): void {
    const handleExit = () => {
      if (this.isShuttingDown) return;
      this.interrupted = true;
      void this.shutdown();
    };

    this.signalHandler = handleExit;
    process.on('SIGINT', handleExit);
    process.on('SIGTERM', handleExit);
  }

  private cleanupSignalHandlers(): void {
    if (this.signalHandler) {
      process.off('SIGINT', this.signalHandler);
      process.off('SIGTERM', this.signalHandler);
      this.signalHandler = undefined;
    }
  }
}

export function healthy(port: number, path: string) {
  return new Promise<boolean>((resolve) => {
    const req = get({ host: '127.0.0.1', port, path, agent: false }, (response) => {
      resolve((response.statusCode || 0) >= 200 && (response.statusCode || 0) < 300);
      response.destroy();
    });
    const timer = setTimeout(() => {
      req.destroy();
      resolve(false);
    }, 750);
    req.on('error', () => resolve(false)).on('close', () => clearTimeout(timer));
  });
}
