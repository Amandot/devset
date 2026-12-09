import { describe, it, expect, vi, afterEach } from 'vitest';
import { PythonInstaller } from '../../src/installers/python-installer.js';
import { DependencyValidator } from '../../src/validators/dependency-validator.js';
import { RuntimeValidator } from '../../src/validators/runtime-validator.js';
import * as processUtil from '../../src/utils/process.js';
import type { SetupStep } from '../../src/types/setup-plan.js';

describe('PythonInstaller system Python protection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses to run pip against system Python when no .venv/venv exists', async () => {
    vi.spyOn(DependencyValidator, 'findVirtualEnv').mockReturnValue(null);
    const runSpy = vi.spyOn(processUtil, 'runProcess');

    const installer = new PythonInstaller();
    const step: SetupStep = {
      id: 'install-backend',
      order: 1,
      category: 'dependency-install',
      title: 'Install backend dependencies (pip)',
      description: 'Run python -m pip install -r requirements.txt',
      directory: '.',
      command: 'python -m pip install -r requirements.txt',
      isOptional: false,
      status: 'pending',
    };

    const result = await installer.execute(step, { projectRoot: process.cwd() });

    expect(result.success).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Could not find a virtual environment (.venv)');
    expect(runSpy).not.toHaveBeenCalled();
  });

  it('returns a clear error when Python 3 is missing during venv creation', async () => {
    vi.spyOn(DependencyValidator, 'findVirtualEnv').mockReturnValue(null);
    vi.spyOn(RuntimeValidator, 'checkPython').mockResolvedValue({
      name: 'Python',
      category: 'runtime',
      installed: false,
    });
    const runSpy = vi.spyOn(processUtil, 'runProcess');

    const installer = new PythonInstaller();
    const step: SetupStep = {
      id: 'venv-backend',
      order: 1,
      category: 'virtual-environment',
      title: 'Create Python virtual environment (.venv)',
      description: 'Create .venv',
      directory: '.',
      command: 'python -m venv .venv',
      isOptional: false,
      status: 'pending',
    };

    const result = await installer.execute(step, { projectRoot: process.cwd() });

    expect(result.success).toBe(false);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe('Python 3 was not found. Install Python 3 and try again.');
    expect(runSpy).not.toHaveBeenCalled();
  });
});
