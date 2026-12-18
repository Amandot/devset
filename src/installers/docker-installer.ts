import { BaseInstaller, type InstallContext } from './base-installer.js';
import type { SetupStep } from '../types/setup-plan.js';
import type { CommandResult } from '../utils/process.js';

export class DockerInstaller extends BaseInstaller {
  canHandle(step: SetupStep): boolean {
    return (
      step.category === 'dependency-install' &&
      (step.executable || step.command?.split(' ')[0]) === 'docker'
    );
  }

  async execute(step: SetupStep, context: InstallContext): Promise<CommandResult> {
    const fullDir = this.resolveStepDir(context.projectRoot, step.directory);
    const executable = 'docker';
    const args = step.args || ['compose', 'build'];

    return await this.executeCommand(executable, args, fullDir, context);
  }
}
