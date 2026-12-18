import { BaseInstaller, type InstallContext } from './base-installer.js';
import type { SetupStep } from '../types/setup-plan.js';
import type { CommandResult } from '../utils/process.js';
import { RuntimeValidator } from '../validators/runtime-validator.js';
import { DependencyValidator } from '../validators/dependency-validator.js';

export class PythonInstaller extends BaseInstaller {
  canHandle(step: SetupStep): boolean {
    return (
      step.category === 'virtual-environment' ||
      (step.category === 'dependency-install' &&
        ['python', 'python3', 'pip', 'pip3', 'pipenv', 'poetry', 'uv', 'conda'].includes(
          step.executable || step.command?.split(' ')[0] || ''
        ))
    );
  }

  /**
   * Get virtual environment python binary path (.venv or venv)
   */
  static getVenvPython(componentDir: string): string | null {
    const venv = DependencyValidator.findVirtualEnv(componentDir);
    return venv ? venv.pythonPath : null;
  }

  async execute(step: SetupStep, context: InstallContext): Promise<CommandResult> {
    const fullDir = this.resolveStepDir(context.projectRoot, step.directory);

    // Case 1: Create virtual environment
    if (step.category === 'virtual-environment') {
      const existing = DependencyValidator.findVirtualEnv(fullDir);
      if (existing) {
        return {
          stdout: `Reusing existing virtual environment at ${existing.dir}`,
          stderr: '',
          exitCode: 0,
          success: true,
          durationMs: 0,
        };
      }

      if (context.dryRun)
        return this.executeCommand('python', ['-m', 'venv', '.venv'], fullDir, context);
      const pyCheck = await RuntimeValidator.checkPython();
      if (!pyCheck.installed || !pyCheck.executablePath) {
        return {
          stdout: '',
          stderr: 'Python 3 was not found. Install Python 3 and try again.',
          exitCode: 1,
          success: false,
          durationMs: 0,
        };
      }

      return await this.executeCommand(
        pyCheck.executablePath,
        ['-m', 'venv', '.venv'],
        fullDir,
        context
      );
    }

    // Case 2: Install dependencies into venv
    const venvPy = PythonInstaller.getVenvPython(fullDir);

    const executable = step.executable || step.command?.split(' ')[0] || '';
    if (['pipenv', 'poetry', 'uv', 'conda'].includes(executable))
      return this.executeCommand(
        executable,
        step.args ?? step.command?.split(' ').slice(1) ?? [],
        fullDir,
        context
      );
    if (step.command && /^(?:pip3?|python3? -m pip) /.test(step.command)) {
      if (!venvPy && !context.dryRun) {
        return {
          stdout: '',
          stderr:
            'Could not find a virtual environment (.venv). Not installing into system Python. Create one with `python3 -m venv .venv` and run devset again.',
          exitCode: 1,
          success: false,
          durationMs: 0,
        };
      }
      const simulatedVenvPy =
        process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python';
      const pythonExe = venvPy || simulatedVenvPy;
      const match = step.command.match(/-r\s+([^\s]+)/);
      const reqFile = match ? match[1] : 'requirements.txt';
      const args = ['-m', 'pip', 'install', ...(step.command.endsWith(' .') ? ['.'] : ['-r', reqFile])];

      return await this.executeCommand(pythonExe, args, fullDir, context);
    }

    const exe = step.executable;
    const args = step.args || [];
    if (!exe || exe === 'pip' || exe === 'pip3' || (args.includes('pip') && !venvPy)) {
      return {
        stdout: '',
        stderr:
          'Could not find a virtual environment (.venv). Not installing into system Python. Create one with `python3 -m venv .venv` and run devset again.',
        exitCode: 1,
        success: false,
        durationMs: 0,
      };
    }
    return await this.executeCommand(exe, args, fullDir, context);
  }
}
