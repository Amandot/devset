import path from 'node:path';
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

const SERVICE_COLORS = [
  chalk.cyan,
  chalk.magenta,
  chalk.yellow,
  chalk.green,
  chalk.blue,
  chalk.red,
];

export async function killProcessTree(pid: number): Promise<void> {
  if (process.platform === 'win32') {
    await execa('taskkill', ['/pid', String(pid), '/T', '/F'], { reject: false });
    return;
  }

  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Process may already be dead
  }
}

export class ProcessManager {
  private services: RunningService[] = [];
  private isShuttingDown = false;
  private shutdownPromise?: Promise<void>;
  private resolveRun?: () => void;
  private signalHandler?: () => void;

  constructor(services: ComponentService[]) {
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

    logger.banner('DEVSET - MULTI-SERVICE RUNNER', 'Press Ctrl+C to stop all services');

    this.registerSignalHandlers();

    for (const item of this.services) {
      this.startService(item, projectRoot);
    }

    // Keep running until shutdown completes
    await new Promise<void>(resolve => {
      this.resolveRun = resolve;
    });
  }

  private startService(item: RunningService, projectRoot: string): void {
    const svc = item.service;
    const prefix = item.color(`[${item.name}] `);
    const workingDir = resolveWithinRoot(projectRoot, svc.directory);
    if (!workingDir) {
      console.error(prefix + chalk.red(`Refusing to start service outside project root: ${svc.directory}`));
      item.status = 'failed';
      return;
    }

    console.log(prefix + chalk.dim(`Starting service in ${svc.directory}...`));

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
      const subprocess = execa(resolvedExe, args, {
        cwd: workingDir,
        env: { ...process.env, ...svc.env, FORCE_COLOR: '1' },
        reject: false,
        shell: useShell,
      });

      item.subprocess = subprocess;
      item.status = 'running';

      const handleOutput = (chunk: Buffer) => {
        const lines = chunk.toString().split('\n');
        for (const line of lines) {
          if (!line.trim()) continue;

          // Detect URLs
          const urlMatch = line.match(/(https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0):\d{2,5})/i);
          if (urlMatch && !item.detectedUrl) {
            item.detectedUrl = urlMatch[1];
            console.log(prefix + chalk.bold.green(`🚀 Ready at: ${item.detectedUrl}`));
          }

          console.log(prefix + line);
        }
      };

      if (subprocess.stdout) subprocess.stdout.on('data', handleOutput);
      if (subprocess.stderr) subprocess.stderr.on('data', handleOutput);

      subprocess.then(res => {
        if (!this.isShuttingDown) {
          if (res.exitCode !== 0) {
            console.log(prefix + chalk.red(`Process exited with code ${res.exitCode}`));
            item.status = 'failed';
          } else {
            console.log(prefix + chalk.gray(`Process terminated cleanly`));
            item.status = 'stopped';
          }
        }
      }).catch(err => {
        if (!this.isShuttingDown) {
          console.error(prefix + chalk.red(`Process error: ${err.message}`));
          item.status = 'failed';
        }
      });
    } catch (err: any) {
      console.error(prefix + chalk.red(`Failed to spawn: ${err.message}`));
      item.status = 'failed';
    }
  }

  async shutdown(): Promise<void> {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.isShuttingDown = true;
    console.log('\n' + chalk.yellow('Shutting down all services gracefully...'));

    this.shutdownPromise = (async () => {
      const activeServices = this.services.filter(
        item =>
          item.subprocess &&
          item.subprocess.pid &&
          item.status !== 'stopped' &&
          item.status !== 'failed'
      );

      if (process.platform === 'win32') {
        await Promise.allSettled(
          activeServices.map(item => killProcessTree(item.subprocess!.pid!))
        );
      } else {
        for (const item of activeServices) {
          try {
            item.subprocess!.kill('SIGTERM');
          } catch {
            // Process may already be dead
          }
        }

        // Wait up to 1500ms for services to exit cleanly before force-killing
        const waitAll = Promise.allSettled(activeServices.map(item => item.subprocess!));
        const timeout = new Promise<'timeout'>(resolve => setTimeout(() => resolve('timeout'), 1500));
        const result = await Promise.race([waitAll, timeout]);

        if (result === 'timeout') {
          for (const item of activeServices) {
            try {
              item.subprocess!.kill('SIGKILL');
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
      this.resolveRun?.();
    })();

    return this.shutdownPromise;
  }

  private registerSignalHandlers(): void {
    const handleExit = () => {
      if (this.isShuttingDown) {
        // Second Ctrl+C forces immediate exit
        process.exit(1);
      }
      void this.shutdown().finally(() => {
        process.exit(0);
      });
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
