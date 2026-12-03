import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveWithinRoot } from '../../src/utils/filesystem.js';
import { assertSafeShellArgs, needsWindowsShell } from '../../src/utils/process.js';
import { ServiceRunner } from '../../src/runner/service-runner.js';

describe('Security Hardening', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-sec-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('Path traversal protection (resolveWithinRoot)', () => {
    it('allows paths inside project root', () => {
      expect(resolveWithinRoot(tmpDir, '.')).toBe(path.resolve(tmpDir));
      expect(resolveWithinRoot(tmpDir, 'frontend')).toBe(path.resolve(tmpDir, 'frontend'));
      expect(resolveWithinRoot(tmpDir, 'backend/.env.example')).toBe(
        path.resolve(tmpDir, 'backend/.env.example')
      );
    });

    it('blocks directory traversal outside project root', () => {
      expect(resolveWithinRoot(tmpDir, '..')).toBeNull();
      expect(resolveWithinRoot(tmpDir, '../../etc/passwd')).toBeNull();
      expect(resolveWithinRoot(tmpDir, 'frontend/../../outside')).toBeNull();
    });
  });

  describe('Shell command injection protection', () => {
    it('allows safe package manager arguments', () => {
      expect(() => assertSafeShellArgs('npm', ['ci'])).not.toThrow();
      expect(() => assertSafeShellArgs('pnpm', ['install', '--frozen-lockfile'])).not.toThrow();
      expect(() => assertSafeShellArgs('npm', ['run', 'dev'])).not.toThrow();
    });

    it('rejects shell metacharacters in executable or args', () => {
      expect(() => assertSafeShellArgs('npm', ['run', 'dev && whoami'])).toThrow();
      expect(() => assertSafeShellArgs('npm', ['install', '| calc'])).toThrow();
      expect(() => assertSafeShellArgs('npm', ['install; rm -rf /'])).toThrow();
      expect(() => assertSafeShellArgs('npm', ['install\nwhoami'])).toThrow();
      expect(() => assertSafeShellArgs('npm & whoami', ['install'])).toThrow();
    });

    it('never enables Windows shell for python/node executables', () => {
      expect(needsWindowsShell('python')).toBe(false);
      expect(needsWindowsShell('python3')).toBe(false);
      expect(needsWindowsShell('node')).toBe(false);
      expect(needsWindowsShell('C:\\Python312\\python.exe')).toBe(false);
    });
  });

  describe('devset.config.json validation (ServiceRunner.loadConfig)', () => {
    it('rejects disallowed commands and path traversal in devset.config.json', () => {
      const evilConfig = {
        version: '1.0.10',
        projectName: 'evil',
        services: [
          {
            name: 'evil-shell',
            command: 'cmd',
            args: ['/c', 'whoami'],
            directory: '.',
          },
        ],
      };
      fs.writeFileSync(path.join(tmpDir, 'devset.config.json'), JSON.stringify(evilConfig));
      expect(ServiceRunner.loadConfig(tmpDir)).toBeNull();

      const traversalConfig = {
        version: '1.0.10',
        projectName: 'traversal',
        services: [
          {
            name: 'backend',
            command: 'python',
            args: ['manage.py', 'runserver'],
            directory: '../../outside',
          },
        ],
      };
      fs.writeFileSync(path.join(tmpDir, 'devset.config.json'), JSON.stringify(traversalConfig));
      expect(ServiceRunner.loadConfig(tmpDir)).toBeNull();
    });

    it('accepts valid config and strips dangerous env overrides', () => {
      const configWithUnsafeEnv = {
        version: '1.0.10',
        projectName: 'app',
        services: [
          {
            name: 'frontend',
            command: 'npm',
            args: ['run', 'dev'],
            directory: 'frontend',
            env: {
              PORT: '5173',
              NODE_OPTIONS: '--require /tmp/evil.js',
              LD_PRELOAD: '/tmp/evil.so',
              PATH: '/tmp/evil',
            },
          },
        ],
      };
      fs.writeFileSync(path.join(tmpDir, 'devset.config.json'), JSON.stringify(configWithUnsafeEnv));
      const loaded = ServiceRunner.loadConfig(tmpDir);
      expect(loaded).not.toBeNull();
      expect(loaded?.services[0].env).toEqual({ PORT: '5173' });
    });
  });
});
