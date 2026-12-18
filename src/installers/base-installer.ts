import type { SetupStep } from '../types/setup-plan.js';
import { runProcess, type CommandResult } from '../utils/process.js';
import { resolveWithinRoot } from '../utils/filesystem.js';

export interface InstallContext {
  projectRoot: string;
  dryRun?: boolean;
  signal?: AbortSignal;
  onOutput?: (stream: 'stdout' | 'stderr', data: string) => void;
  verbose?: boolean;
  ignoreScripts?: boolean;
}

export abstract class BaseInstaller {
  abstract canHandle(step: SetupStep): boolean;
  abstract execute(step: SetupStep, context: InstallContext): Promise<CommandResult>;

  protected resolveStepDir(projectRoot: string, stepDirectory: string): string {
    const resolved = resolveWithinRoot(projectRoot, stepDirectory);
    if (!resolved) {
      throw new Error(`Refusing to execute step outside project root: ${stepDirectory}`);
    }
    return resolved;
  }

  protected async executeCommand(
    executable: string,
    args: string[],
    cwd: string,
    context: InstallContext
  ): Promise<CommandResult> {
    if (context.dryRun) {
      return {
        stdout: '[dry-run simulated success]',
        stderr: '',
        exitCode: 0,
        success: true,
        durationMs: 0,
      };
    }

    return await runProcess(executable, args, {
      cwd,
      signal: context.signal,
      timeoutMs: 600000, // 10 min timeout for large dependency installations
      onStdout: (data) => {
        if (context.verbose) {
          context.onOutput?.('stdout', data);
        }
      },
      onStderr: (data) => {
        if (context.verbose) {
          context.onOutput?.('stderr', data);
        }
      },
    });
  }
}
