import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ServiceRunner } from '../../src/runner/service-runner.js';

describe('ServiceRunner.addScriptToPackageJson', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-pkg-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns false when package.json does not exist', () => {
    expect(ServiceRunner.addScriptToPackageJson(tmpDir)).toBe(false);
    expect(ServiceRunner.hasDevAllScript(tmpDir)).toBe(false);
  });

  it('adds "dev:all": "npx devset run" when missing', () => {
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify({ name: 'demo', scripts: { dev: 'vite' } }, null, 2));

    expect(ServiceRunner.addScriptToPackageJson(tmpDir)).toBe(true);
    const updated = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    expect(updated.scripts['dev:all']).toMatch(/^npx devset@[\d.]+ run$/);
    expect(ServiceRunner.hasDevAllScript(tmpDir)).toBe(true);
  });

  it('does not overwrite an existing dev:all script', () => {
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        { name: 'demo', scripts: { 'dev:all': 'concurrently "npm run a" "npm run b"' } },
        null,
        2
      )
    );

    expect(ServiceRunner.addScriptToPackageJson(tmpDir)).toBe(true);
    const updated = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    expect(updated.scripts['dev:all']).toBe('concurrently "npm run a" "npm run b"');
  });
});
