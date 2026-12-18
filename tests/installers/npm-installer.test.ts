import { describe, it, expect, vi, afterEach } from 'vitest';
import { NpmInstaller } from '../../src/installers/npm-installer.js';
import type { SetupStep } from '../../src/types/setup-plan.js';
import * as processUtil from '../../src/utils/process.js';

describe('NpmInstaller --ignore-scripts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const cases: Array<{
    pm: string;
    command: string;
    expectedArgsWithout: string[];
    expectedArgsWith: string[];
  }> = [
    {
      pm: 'npm',
      command: 'npm ci',
      expectedArgsWithout: ['ci'],
      expectedArgsWith: ['ci', '--ignore-scripts'],
    },
    {
      pm: 'yarn',
      command: 'yarn install --frozen-lockfile',
      expectedArgsWithout: ['install', '--frozen-lockfile'],
      expectedArgsWith: ['install', '--frozen-lockfile', '--ignore-scripts'],
    },
    {
      pm: 'pnpm',
      command: 'pnpm install --frozen-lockfile',
      expectedArgsWithout: ['install', '--frozen-lockfile'],
      expectedArgsWith: ['install', '--frozen-lockfile', '--ignore-scripts'],
    },
    {
      pm: 'bun',
      command: 'bun install --frozen-lockfile',
      expectedArgsWithout: ['install', '--frozen-lockfile'],
      expectedArgsWith: ['install', '--frozen-lockfile', '--ignore-scripts'],
    },
  ];

  for (const tc of cases) {
    it(`adds --ignore-scripts for ${tc.pm} only when ignoreScripts is true`, async () => {
      const spy = vi.spyOn(processUtil, 'runProcess').mockResolvedValue({
        stdout: '',
        stderr: '',
        exitCode: 0,
        success: true,
        durationMs: 1,
      });

      const installer = new NpmInstaller();
      const step: SetupStep = {
        id: `install-${tc.pm}`,
        order: 1,
        category: 'dependency-install',
        title: `Install (${tc.pm})`,
        description: `Run ${tc.command}`,
        directory: '.',
        command: tc.command,
        isOptional: false,
        status: 'pending',
      };

      await installer.execute(step, { projectRoot: process.cwd(), ignoreScripts: false });
      expect(spy).toHaveBeenLastCalledWith(tc.pm, tc.expectedArgsWithout, expect.any(Object));

      await installer.execute(step, { projectRoot: process.cwd(), ignoreScripts: true });
      expect(spy).toHaveBeenLastCalledWith(tc.pm, tc.expectedArgsWith, expect.any(Object));
    });
  }

  it('does not duplicate --ignore-scripts if already present in args', async () => {
    const spy = vi.spyOn(processUtil, 'runProcess').mockResolvedValue({
      stdout: '',
      stderr: '',
      exitCode: 0,
      success: true,
      durationMs: 1,
    });

    const installer = new NpmInstaller();
    const step: SetupStep = {
      id: 'install-npm-dup',
      order: 1,
      category: 'dependency-install',
      title: 'Install (npm)',
      description: 'Run npm ci --ignore-scripts',
      directory: '.',
      command: 'npm ci --ignore-scripts',
      isOptional: false,
      status: 'pending',
    };

    await installer.execute(step, { projectRoot: process.cwd(), ignoreScripts: true });
    expect(spy).toHaveBeenLastCalledWith('npm', ['ci', '--ignore-scripts'], expect.any(Object));
  });
});
