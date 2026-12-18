import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { ProcessManager } from '../../src/runner/process-manager.js';

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('ProcessManager', () => {
  it('terminates spawned service process trees on shutdown', async () => {
    const tmpScript = path.join(os.tmpdir(), `devset-pm-test-${Date.now()}.cjs`);
    fs.writeFileSync(
      tmpScript,
      [
        "const { spawn } = require('child_process');",
        "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
        "console.log('CHILD_PID:' + child.pid);",
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8'
    );

    let childPid: number | undefined;
    const origLog = console.log;
    const manager = new ProcessManager([
      {
        name: 'test-svc',
        directory: '.',
        command: 'node',
        args: [tmpScript],
      },
    ]);

    try {
      console.log = (...args: unknown[]) => {
        const line = args.map(String).join(' ');
        const match = line.match(/CHILD_PID:(\d+)/);
        if (match) {
          childPid = Number(match[1]);
        }
      };

      const runPromise = manager.startAll(process.cwd());

      const deadline = Date.now() + 5000;
      while (childPid === undefined && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      console.log = origLog;

      expect(childPid).toBeDefined();
      expect(isProcessAlive(childPid!)).toBe(true);

      await manager.shutdown();
      await runPromise;

      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(isProcessAlive(childPid!)).toBe(false);
    } finally {
      console.log = origLog;
      await manager.shutdown();
      fs.rmSync(tmpScript, { force: true });
    }
  });

  it('is idempotent when shutdown is called multiple times', async () => {
    const manager = new ProcessManager([]);
    await Promise.all([manager.shutdown(), manager.shutdown()]);
  });
});
