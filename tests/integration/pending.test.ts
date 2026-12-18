import { pathToFileURL } from 'node:url';
import { createProgram } from '../../src/cli/program.js';
import { JavaInstaller } from '../../src/installers/java-installer.js';
import { DockerInstaller } from '../../src/installers/docker-installer.js';
import { PythonInstaller } from '../../src/installers/python-installer.js';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import { once } from 'node:events';
import {
  ExecutionEngine,
  ProjectAnalyzer,
  PlanGenerator,
  ProcessManager,
  RuntimeValidator,
  DependencyValidator,
  checkSpecifier,
  compareVersions,
  parseDeclaredDependencies,
  localDatabases,
  ServiceRunner,
} from '../../src/index.js';
import { setupCommand } from '../../src/cli/commands/setup.js';
import { cleanCommand } from '../../src/cli/commands/clean.js';
import { analyzeCommand } from '../../src/cli/commands/analyze.js';
import { doctorCommand } from '../../src/cli/commands/doctor.js';
import { runCommand } from '../../src/cli/commands/run.js';
import { composeCommand } from '../../src/cli/commands/compose.js';
import { verifyRuntime } from '../../src/validators/setup.js';
import { healthy } from '../../src/runner/process-manager.js';
import * as proc from '../../src/utils/process.js';
import { logger } from '../../src/utils/logger.js';
import inquirer from 'inquirer';

let dir: string;
const success = { success: true, stdout: '', stderr: '', durationMs: 5, exitCode: 0 };
const originalExit = process.exitCode;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-test-'));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = originalExit;
  logger.setLevel('normal');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});
function write(file: string, data: unknown) {
  const name = path.join(dir, file);
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, typeof data === 'string' ? data : JSON.stringify(data));
}
function cli() {
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
}
async function plan() {
  return PlanGenerator.generate(await ProjectAnalyzer.analyze(dir));
}
it('orders linked packages and follows local dependencies when filtering', async () => {
  write('app/package.json', { dependencies: { lib: 'file:../lib' } });
  write('lib/package.json', { name: 'lib', dependencies: { react: '*' } });
  write('unused/package.json', {});
  const a = await ProjectAnalyzer.analyze(dir, { filter: 'app' });
  expect(a.components.map((c) => c.path)).toEqual(['lib', 'app']);
  expect(
    PlanGenerator.generate(a)
      .steps.filter((s) => s.category === 'dependency-install')
      .map((s) => s.directory)
  ).toEqual(['lib', 'app']);
  write('lib/package.json', { dependencies: { app: 'file:../app' } });
  expect((await plan()).errors?.join()).toMatch(/Circular/);
});
it('selects workspace closure and uses a single installation', async () => {
  write('package.json', { workspaces: ['apps/*'] });
  write('apps/web/package.json', { dependencies: { shared: 'workspace:*' } });
  write('apps/shared/package.json', { name: 'shared' });
  const p = PlanGenerator.generate(await ProjectAnalyzer.analyze(dir, { filter: 'web' }));
  expect(p.components?.map((c) => c.path)).toContain('apps/shared');
  expect(p.steps.filter((s) => s.category === 'dependency-install')).toHaveLength(1);
});
it('finds named development scripts and ASGI app objects', async () => {
  write('web/package.json', {
    scripts: {
      'dev:ui': 'vite --port=3141',
      'dev:admin': 'vite --port=3142',
      'dev:all': 'npx devset run',
    },
  });
  write('api/requirements.txt', 'fastapi');
  write('api/server/http.py', 'service = FastAPI()');
  const p = await plan();
  expect(p.runCommands.map((s) => s.port)).toEqual([8000, 3141, 3142]);
  expect(p.runCommands[0].args).toContain('server.http:service');
});
it('checks PEP 440 prereleases, exclusions, compatible releases and includes', () => {
  expect(compareVersions('1.0rc1', '1.0')).toBeLessThan(0);
  expect(checkSpecifier('1.4.5', '~=1.4.1,!=1.4.4')).toBe(true);
  expect(checkSpecifier('1.4.5', '!=1.4.*')).toBe(false);
  write('requirements.txt', '-r req/base.txt');
  write('req/base.txt', '-r ../requirements.txt\nDjango>=4,<6');
  expect(parseDeclaredDependencies(dir)).toHaveLength(1);
});
it('verifies editable reports and fails on malformed pip output', async () => {
  const mock = vi
    .spyOn(proc, 'runProcess')
    .mockResolvedValueOnce({
      ...success,
      stdout: JSON.stringify({
        install: [
          {
            metadata: { name: 'demo', version: '1.0' },
            is_direct: true,
            download_info: { dir_info: { editable: true } },
          },
        ],
      }),
    })
    .mockResolvedValueOnce({ ...success, stdout: 'Version: 1.0\nEditable project location: demo' })
    .mockResolvedValue({ ...success, stdout: 'broken' });
  expect((await DependencyValidator.checkPipDryRun(process.execPath, 'req.txt', dir)).allSatisfied).toBe(
    true
  );
  expect((await DependencyValidator.checkPipDryRun(process.execPath, 'req.txt', dir)).success).toBe(
    false
  );
  expect(mock).toHaveBeenCalledTimes(3);
});
it('uses a real HTTP status and checks only local database sockets', async () => {
  const server = http.createServer((req, res) => res.writeHead(req.url === '/ready' ? 204 : 503).end());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const port = (server.address() as import('node:net').AddressInfo).port;
    expect(await healthy(port, '/ready')).toBe(true);
    expect(await healthy(port, '/bad')).toBe(false);
    write(
      '.env',
      'DATABASE_URL=postgres://me:private@localhost:' +
        port +
        '/db\nREDIS_URL=redis://external.invalid:6379'
    );
    const db = await localDatabases(await ProjectAnalyzer.analyze(dir));
    expect(db).toHaveLength(1);
    expect(db[0].reachable).toBe(true);
    expect(JSON.stringify(db)).not.toContain('private');
  } finally {
    server.close();
  }
});
it('times out services which never become ready', async () => {
  write('wait.js', 'setInterval(()=>{},500)');
  const manager = new ProcessManager([
    {
      name: 'wait',
      command: 'node',
      args: ['wait.js'],
      directory: '.',
      port: 49152,
      healthPath: '/health',
      startupTimeoutMs: 300,
    },
  ]);
  await expect(manager.startAll(dir)).rejects.toThrow(/readiness|in use/);
});
it('recovers after an interrupted installation without overwriting the existing environment', async () => {
  write('.env.example', 'KEY=example');
  write('package.json', { dependencies: { dep: '^1' } });
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({ installed: true, version: '24.0.0' });
  const ac = new AbortController();
  const result = await new ExecutionEngine().executePlan(await plan(), {
    signal: ac.signal,
    onStep: (step, status) => {
      if (step.category === 'environment' && status === 'completed') ac.abort();
    },
  });
  expect(result.stepResults.find((s) => s.status === 'failed')?.code).toBe('CANCELLED');
  write('.env', 'KEY=mine');
  const p = await plan();
  expect(p.steps.some((s) => s.category === 'environment')).toBe(false);
  vi.spyOn(proc, 'runProcess').mockImplementation(async () => {
    write('node_modules/dep/package.json', { version: '1.2.0' });
    return success;
  });
  expect((await new ExecutionEngine().executePlan(p)).success).toBe(true);
  expect(fs.readFileSync(path.join(dir, '.env'), 'utf8')).toBe('KEY=mine');
});
it('exercises analysis, preview, setup, run, doctor and tracked cleanup', async () => {
  cli();
  write('package.json', {
    scripts: { dev: 'node --version', postinstall: 'echo done' },
    dependencies: { demo: '*' },
  });
  write('.env.example', 'KEY=test');
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({ installed: true, version: '24.0.0' });
  vi.spyOn(proc, 'runProcess').mockImplementation(async () => {
    write('node_modules/demo/package.json', { version: '1.0.0' });
    return success;
  });
  await analyzeCommand(dir);
  await analyzeCommand(dir, { json: true });
  await setupCommand(dir, { dryRun: true });
  await setupCommand(dir, { yes: true });
  expect(ServiceRunner.loadConfig(dir)).toBeTruthy();
  await runCommand({ dryRun: true });
  await runCommand({ filter: path.basename(dir) });
  await doctorCommand();
  await doctorCommand({ json: true, checkDatabases: true });
  await cleanCommand({ dryRun: true, yes: true });
  expect(fs.existsSync(path.join(dir, 'devset.config.json'))).toBe(true);
  await cleanCommand({ yes: true });
  await cleanCommand({ yes: true });
  expect(fs.existsSync(path.join(dir, 'devset.config.json'))).toBe(false);
});
it('uses JSON mode for real failures and previews', async () => {
  cli();
  write('package.json', { dependencies: { a: '*' } });
  await setupCommand(dir, { json: true, dryRun: true });
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({ installed: false });
  await setupCommand(dir, { json: true, yes: true });
  expect(process.exitCode).toBe(1);
  await runCommand();
  await doctorCommand({ checkDatabases: true });
  expect((await RuntimeValidator.checkPython()).installed).toBe(false);
});
it('handles denied prompts without side effects', async () => {
  cli();
  write('.env.example', 'X=y');
  const descriptor = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  Object.defineProperty(process.stdin, 'isTTY', { configurable: true, value: true });
  try {
    vi.spyOn(inquirer, 'prompt').mockResolvedValue({ proceed: false, confirmClean: false });
    await setupCommand(dir);
    expect(fs.existsSync(path.join(dir, '.env'))).toBe(false);
    ServiceRunner.saveConfig(dir, 'demo', []);
    await cleanCommand();
    expect(ServiceRunner.loadConfig(dir)).toBeTruthy();
  } finally {
    if (descriptor) Object.defineProperty(process.stdin, 'isTTY', descriptor);
    else Reflect.deleteProperty(process.stdin, 'isTTY');
  }
});
it.each(['up', 'status', 'stop'])('limits compose %s to a selected project file', async (action) => {
  cli();
  write('compose.yaml', 'services:\n  app: { image: hello-world }');
  const spy = vi.spyOn(proc, 'runProcess').mockResolvedValue({ ...success, stdout: '[]' });
  await composeCommand(action, { dryRun: true });
  expect(spy).not.toHaveBeenCalled();
  await composeCommand(action, { yes: true, json: true });
  expect(spy.mock.calls[0][1]?.[3]).toBe(action === 'status' ? 'ps' : action);
  await expect(composeCommand(action, { file: '../outside' })).rejects.toThrow();
});
it('rejects incompatible Java toolchains', async () => {
  write('build.gradle.kts', 'languageVersion.set(JavaLanguageVersion.of(21))');
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({
    installed: true,
    version: 'openjdk version "17.0.1"',
  });
  await expect(verifyRuntime('Java', await plan())).rejects.toThrow(/21/);
});

it('retries interrupted installs even when packages exist', async () => {
  write('package.json', { dependencies: { lib: '*' } });
  const step = (await plan()).steps.find((s) => s.category === 'dependency-install')!.id;
  write('node_modules/lib/package.json', { name: 'lib', version: '1.0.0' });
  const journal = JSON.stringify({ step, status: 'running' }) + '\n';
  write('.devset/history.jsonl', journal);
  expect((await plan()).steps.some((s) => s.id === step)).toBe(true);
  write('.devset/history.jsonl', journal + JSON.stringify({ step, status: 'completed' }));
  expect((await plan()).steps.some((s) => s.id === step)).toBe(false);
});
it('uses the isolated Bun linker for Windows directory dependencies only', async () => {
  write('app/package.json', { packageManager: 'bun@1.3.5', dependencies: { lib: 'file:../lib' } });
  write('lib/package.json', { name: 'lib' });
  const cmd = (await plan()).steps.find(
    (s) => s.directory === 'app' && s.category === 'dependency-install'
  )!.command;
  expect(cmd?.includes('--linker=isolated')).toBe(process.platform === 'win32');
});

it.each([
  ['pom.xml', '<maven.compiler.source> 21 </maven.compiler.source>'],
  ['build.gradle', 'sourceCompatibility = JavaVersion.VERSION_21'],
])('reads Java source levels in %s', async (file, text) => {
  write(file, text);
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({ installed: true, version: '17.0.1' });
  await expect(verifyRuntime('Java', await plan())).rejects.toThrow(/21/);
});

it('routes command line previews and rejects conflicting options', async () => {
  cli();
  write('package.json', { name: 'demo', dependencies: { demo: '*' } });
  write('compose.yaml', 'services: {}');
  const invoke = (...args: string[]) => createProgram().parseAsync(args, { from: 'user' });
  for (const args of [
    ['analyze', '--json'],
    ['setup', '--json', '--dry-run'],
    ['--dry-run', '--json'],
    ['compose', 'up', '--dry-run', '--json'],
  ]) {
    await invoke(...args);
    const last = vi.mocked(console.log).mock.calls.at(-1)![0];
    expect(JSON.parse(last)).toBeTruthy();
  }
  expect(fs.existsSync(path.join(dir, '.devset'))).toBe(false);
  await expect(invoke('run', '--json')).rejects.toThrow(/json/);
  await expect(invoke('clean', '--filter', 'app')).rejects.toThrow(/filters/);
  await expect(invoke('analyze', '--retries', '4')).rejects.toThrow(/Maximum/);
  await expect(invoke('doctor', '--docker')).rejects.toThrow(/setup/);
  await expect(invoke('analyze', '--max-files', '0')).rejects.toThrow(/positive/);
});
it.each(['maven', 'gradle'])(
  'executes the detected %s wrapper and passes output to the caller',
  async (manager) => {
    const gradle = manager === 'gradle';
    const wrapper =
      process.platform === 'win32' ? (gradle ? 'gradlew.bat' : 'mvnw.cmd') : gradle ? 'gradlew' : 'mvnw';
    write(gradle ? 'build.gradle' : 'pom.xml', ' ');
    write(wrapper, '');
    const step = (await plan()).steps.find((s) => s.category === 'dependency-install')!;
    const java = new JavaInstaller();
    expect(java.canHandle(step)).toBe(true);
    const output = vi.fn();
    const call = vi.spyOn(proc, 'runProcess').mockImplementation(async (_, __, options) => {
      options?.onStdout?.('progress');
      options?.onStderr?.('warning');
      return success;
    });
    await java.execute(step, { projectRoot: dir, verbose: true, onOutput: output });
    expect(call.mock.calls[0][0]).toContain(wrapper);
    expect(output).toHaveBeenCalledWith('stdout', 'progress');
    expect(output).toHaveBeenCalledWith('stderr', 'warning');
    const docker = {
      ...step,
      command: 'docker compose -f gradle/compose.yaml up',
      executable: 'docker',
    };
    expect(java.canHandle(docker)).toBe(false);
    expect(new DockerInstaller().canHandle(docker)).toBe(true);
  }
);
it('prevents installation into system Python and reports a missing interpreter', async () => {
  write('requirements.txt', 'example==1');
  const p = await plan();
  const py = new PythonInstaller();
  vi.spyOn(RuntimeValidator, 'checkPython').mockResolvedValue({
    installed: false,
    name: 'Python',
    category: 'runtime',
  });
  for (const category of ['virtual-environment', 'dependency-install']) {
    const step = p.steps.find((s) => s.category === category)!;
    expect((await py.execute(step, { projectRoot: dir })).success).toBe(false);
    expect((await py.execute(step, { projectRoot: dir, dryRun: true })).success).toBe(true);
  }
});

it('rejects editable packages from a different source and reports pip conflicts', async () => {
  write('requirements.txt', '-e .');
  vi.spyOn(proc, 'runProcess')
    .mockResolvedValueOnce({ ...success, success: false, stdout: 'broken dependencies' })
    .mockResolvedValueOnce({
      ...success,
      stdout: JSON.stringify({
        install: [
          {
            is_direct: true,
            metadata: { name: 'demo', version: '1' },
            download_info: { url: pathToFileURL(dir).href, dir_info: { editable: true } },
          },
        ],
      }),
    })
    .mockResolvedValueOnce({
      ...success,
      stdout: 'Version: 1\nEditable project location: ' + path.join(dir, 'other'),
    });
  const check = await DependencyValidator.checkPythonDependencies(dir, [], process.execPath);
  expect(check.satisfied).toBe(false);
  expect(check.conflicts).toContain('broken dependencies');
  expect(check.missing).toContain('demo');
});
it('checks installed package metadata against project constraints', async () => {
  write('pyproject.toml', '[project]\ndependencies=["django>=4","requests"]');
  vi.spyOn(proc, 'runProcess')
    .mockResolvedValueOnce(success)
    .mockResolvedValueOnce({ ...success, stdout: '{"django":"5.0"}' });
  expect(
    (await DependencyValidator.checkPythonDependencies(dir, ['pyproject.toml'], process.execPath))
      .missing
  ).toEqual(['requests']);
  expect((await DependencyValidator.checkPythonDependencies(dir)).satisfied).toBe(false);
});
