import { InstallView } from '../../src/cli/install-view.js';
import type { SetupStep } from '../../src/types/setup-plan.js';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { it, expect, vi } from 'vitest';
import { Dashboard, supportsTabs } from '../../src/runner/dashboard.js';
import { ProcessManager, type RunningService } from '../../src/runner/process-manager.js';

function terminal() {
  const raw = vi.fn();
  const stdin = Object.assign(new PassThrough(), { isTTY: true, isRaw: false, setRawMode: raw });
  const stdout = Object.assign(new PassThrough(), { isTTY: true, columns: 100, rows: 7 });
  let frame = '';
  stdout.on('data', (chunk) => {
    frame = chunk.toString();
  });
  return {
    input: stdin as unknown as typeof process.stdin,
    output: stdout as unknown as typeof process.stdout,
    press: (key: string) => stdin.write(key),
    frame: () => frame,
    raw,
  };
}

const service = (name: string): RunningService => ({
  name,
  service: { name, command: 'node', directory: '.' },
  color: (text) => text,
  status: 'running',
});

it('cycles, scrolls and clears independent histories, handles resize and restores the terminal', () => {
  const t = terminal();
  const services = [service('frontend'), service('backend')];
  const stop = vi.fn();
  const restart = vi.fn(() => 'Restart requested');
  const ui = new Dashboard(services, stop, restart, t.input, t.output);
  expect(ui.open()).toBe(true);
  try {
    ui.log(services[0], 'web\x1b[2J');
    ui.log(services[1], 'api');
    t.press('\t');
    expect(t.frame()).toContain('[ 2 frontend ]');
    expect(t.frame()).toContain('web');
    expect(t.frame()).not.toContain('\x1b[2J');
    expect(t.frame()).not.toContain('api');
    t.press('\t');
    expect(t.frame()).toContain('api');
    t.press('\t');
    expect(t.frame()).toContain('[ 1 All Services ]');
    t.press('\x1b[Z');
    expect(t.frame()).toContain('[ 3 backend ]');
    t.press('r');
    expect(restart).toHaveBeenCalledWith(services[1]);
    t.press('c');
    expect(t.frame()).not.toContain('api');
    t.press('1');
    expect(t.frame()).toContain('api');
    t.press('\x1b[C');
    for (let i = 0; i < 10; i++) ui.log(services[0], 'line-' + i);
    t.press('\x1b[A');
    expect(t.frame()).not.toContain('line-9');
    ui.log(services[0], 'last');
    t.press('\x1b[F');
    expect(t.frame()).toContain('last');
    t.output.columns = 24;
    t.output.emit('resize');
    ui.log(services[0], 'x'.repeat(65) + 'tail');
    t.press('2');
    expect(t.frame()).toContain('tail');
    t.press('\x1b[D');
    expect(t.frame()).toContain('All Services');
    t.press('\x03');
    expect(stop).toHaveBeenCalledOnce();
  } finally {
    ui.close();
  }
  expect(t.raw.mock.calls).toEqual([[true], [false]]);
  expect(t.input.listenerCount('data')).toBe(0);
  expect(t.output.listenerCount('resize')).toBe(0);
  expect(t.frame()).toContain('\x1b[?1049l');
});

it.each([true, false])(
  'toggles NestJS timestamps without adding a second clock (colors %s)',
  (colors) => {
    const t = terminal();
    t.output.columns = 180;
    const backend = service('backend');
    const ui = new Dashboard([backend], vi.fn(), () => '', t.input, t.output, colors);
    const frame = () => stripVTControlCharacters(t.frame());
    const stamp = '23/12/2026, 11:31:59 am';
    const body = '[RouterExplorer] Mapped {/reports/vendor-quality, GET} route +1ms';
    ui.open();
    try {
      ui.log(backend, '\x1b[32m[Nest] 1460  - \x1b[39m' + stamp + '     \x1b[32mLOG\x1b[39m ' + body);
      t.press('1');
      expect(frame()).toContain('[backend] [Nest] 1460 LOG ' + body);
      expect(frame()).not.toContain(stamp);
      if (colors) expect(t.frame()).toContain('\x1b[32mLOG\x1b[39m');
      t.press('t');
      expect(frame()).toContain('[backend] [Nest] 1460  - ' + stamp);
      expect(frame().match(/\d\d:\d\d:\d\d/g)).toEqual(['11:31:59']);
      ui.log(backend, '[Nest] 1460  - 12/23/2026, 23:32:01   WARN Due 25/12/2026');
      t.press('2');
      expect(frame()).toContain('23:32:01');
      t.press('t');
      expect(frame()).not.toMatch(/\d\d:\d\d:\d\d/);
      expect(frame()).toContain('[Nest] 1460 WARN Due 25/12/2026');
      ui.log(backend, 'Delivery scheduled for ' + stamp);
      t.press('1');
      expect(frame()).toContain('Delivery scheduled for ' + stamp);
    } finally {
      ui.close();
    }
  }
);

it('uses plain logs in CI, dumb terminals and pipelines', () => {
  const { input, output } = terminal();
  expect(supportsTabs(input, output, {})).toBe(true);
  expect(supportsTabs(input, output, { CI: 'true' })).toBe(false);
  expect(supportsTabs(input, output, { TERM: 'dumb' })).toBe(false);
  Object.assign(output, { isTTY: false });
  expect(supportsTabs(input, output, {})).toBe(false);
  Object.assign(output, { isTTY: true });
  Object.assign(input, { isTTY: false });
  expect(supportsTabs(input, output, {})).toBe(false);
});

it('restarts only the selected process and keeps failures visible until Ctrl+C', async () => {
  const t = terminal();
  const manager = new ProcessManager(
    ['web', 'api', 'broken'].map((name) => ({
      name,
      directory: '.',
      command: 'node',
      args: [
        '-e',
        name === 'broken'
          ? 'process.exit(1)'
          : "console.log('" + name + "-pid='+process.pid);setInterval(()=>{},1000)",
      ],
    })),
    t
  );
  const running = manager.startAll(process.cwd());
  const wait = (test: () => boolean) => vi.waitFor(() => expect(test()).toBe(true), { timeout: 6000 });
  try {
    t.output.rows = 30;
    await wait(() => ['web-pid=', 'api-pid=', 'FAILED'].every((s) => t.frame().includes(s)));
    const pid = t.frame().match(/web-pid=(\d+)/)![1];
    t.press('2');
    t.press('r');
    await wait(() => t.frame().split('web-pid=').length === 3);
    expect(t.frame().split('web-pid=').at(-1)!.trim().split(/\s/)[0]).not.toBe(pid);
    t.press('3');
    expect(t.frame().split('api-pid=')).toHaveLength(2);
    t.press('4');
    t.press('r');
    await wait(() => t.frame().split('BROKEN failed').length === 3);
    t.press('\x03');
    await running;
    expect(manager.interrupted).toBe(true);
  } finally {
    await manager.shutdown();
    await running.catch(() => undefined);
  }
}, 25000);

it('keeps native colors across wrapped rows and toggles timestamps on existing logs', () => {
  const t = terminal();
  const web = service('frontend');
  web.color = (text) => '\x1b[36m' + text + '\x1b[39m';
  const ui = new Dashboard([web], vi.fn(), () => '', t.input, t.output, true);
  ui.open();
  try {
    ui.log(web, '\x1b[32mVite ready\x1b[0m\x1b[2J');
    t.press('1');
    expect(t.frame()).toContain('\x1b[36m[frontend]\x1b[39m \x1b[32mVite ready');
    expect(t.frame()).not.toContain('\x1b[2J');
    expect(t.frame()).not.toMatch(/\d\d:\d\d:\d\d/);
    t.press('t');
    expect(t.frame()).toMatch(/\d\d:\d\d:\d\d/);
    t.press('\t');
    expect(t.frame()).toContain('\x1b[32mVite ready');
    t.press('t');
    expect(t.frame()).not.toMatch(/\d\d:\d\d:\d\d/);
    t.output.columns = 20;
    ui.log(web, '\x1b[31m' + 'x'.repeat(20) + 'failure');
    t.press('2');
    expect(t.frame()).toContain('\x1b[31mfailure\x1b[0m');
  } finally {
    ui.close();
  }
});

it('honors disabled colors even if a service emits styling', () => {
  const t = terminal();
  const web = service('frontend');
  const ui = new Dashboard([web], vi.fn(), () => '', t.input, t.output, false);
  ui.open();
  try {
    ui.log(web, '\x1b[32mready\x1b[0m');
    t.press('t');
    expect(t.frame()).toContain('[frontend] ready');
    expect(t.frame()).not.toMatch(/\x1b\[[\d;]*m/);
  } finally {
    ui.close();
  }
});

it('shows reported URLs and framework details without promoting inferred ports to URLs', () => {
  const t = terminal();
  t.output.rows = 20;
  const web = service('frontend');
  web.service.framework = 'Vite';
  web.service.port = 5173;
  web.service.inferredPort = true;
  web.detectedUrl = 'http://localhost:5174';
  const api = service('backend');
  api.service.framework = 'NestJS';
  const ui = new Dashboard([web, api], vi.fn(), () => '', t.input, t.output);
  ui.open();
  try {
    expect(t.frame()).toContain('http://localhost:5174');
    expect(t.frame()).not.toContain('5173');
    expect(t.frame()).toContain('Vite');
    expect(t.frame()).toContain('NestJS');
    t.press('3');
    expect(t.frame()).not.toContain('http://localhost:5174');
  } finally {
    ui.close();
  }
});

it('toggles live installer output, keeps progress, handles cancellation and restores stdin', () => {
  const t = terminal();
  t.output.rows = 16;
  const cancel = vi.fn();
  const steps: SetupStep[] = ['Check runtime', 'Install backend'].map((title, i) => ({
    id: String(i),
    order: i + 1,
    title,
    description: title,
    directory: '.',
    category: 'dependency-install',
    status: 'pending',
    isOptional: false,
  }));
  const view = new InstallView(steps, cancel, t.input, t.output);
  expect(view.open()).toBe(true);
  try {
    view.step(steps[0], 'running');
    view.step(steps[0], 'completed');
    view.step(steps[1], 'running');
    view.outputChunk('stdout', 'down');
    view.outputChunk('stdout', 'loading\n');
    view.outputChunk('stderr', 'warn\x1b[2Jing');
    expect(t.frame()).toContain('1 of 2 complete');
    expect(t.frame()).not.toContain('downloading');
    t.press('\x0f');
    expect(t.frame()).toContain('LIVE OUTPUT');
    expect(t.frame()).toContain('downloading');
    expect(t.frame()).toContain('warning');
    expect(t.frame()).not.toContain('\x1b[2J');
    t.press('\x0f');
    expect(t.frame()).toContain('SETUP PLAN');
    expect(t.frame()).not.toContain('downloading');
    t.press('\x03');
    expect(cancel).toHaveBeenCalledOnce();
  } finally {
    view.close();
  }
  expect(t.raw.mock.calls).toEqual([[true], [false]]);
  expect(t.input.listenerCount('data')).toBe(0);
  expect(t.output.listenerCount('resize')).toBe(0);
});

it('leaves streams untouched if raw keyboard input is unavailable', () => {
  const t = terminal();
  t.raw.mockImplementation(() => {
    throw new Error('unsupported');
  });
  const view = new InstallView([], vi.fn(), t.input, t.output);
  expect(view.open()).toBe(false);
  expect(t.frame()).toBe('');
  expect(t.input.listenerCount('data')).toBe(0);
});
