import path from 'node:path';
import { BaseInstaller, type InstallContext } from './base-installer.js';
import type { SetupStep } from '../types/setup-plan.js';
import type { CommandResult } from '../utils/process.js';
import { resolveExecutable } from '../utils/process.js';

export class NpmInstaller extends BaseInstaller {
  canHandle(step: SetupStep): boolean {
    const mgrs = ['npm', 'yarn', 'pnpm', 'bun'];
    return (
      step.category === 'dependency-install' &&
      mgrs.some(m => step.command?.startsWith(m) || step.executable === m)
    );
  }

  async execute(step: SetupStep, context: InstallContext): Promise<CommandResult> {
    const fullDir = this.resolveStepDir(context.projectRoot, step.directory);
    const cmdParts = step.command ? step.command.split(' ') : [];
    const exeName = step.executable || cmdParts[0] || 'npm';
    const executable = resolveExecutable(exeName);
    const args = step.args ? [...step.args] : (cmdParts.length > 1 ? cmdParts.slice(1) : ['install']);

    if (context.ignoreScripts && !args.includes('--ignore-scripts')) {
      args.push('--ignore-scripts');
    }

    return await this.executeCommand(executable, args, fullDir, context);
  }
}
