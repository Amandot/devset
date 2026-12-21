import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  ProjectAnalyzer,
  PlanGenerator,
  ExecutionEngine,
  ServiceRunner,
  PythonInstaller,
  ProcessManager,
} from '../../src/index.js';
import { owned, track } from '../../src/utils/artifacts.js';
import { markInstalled } from '../../src/validators/node.js';
import * as proc from '../../src/utils/process.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-regression-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});
function write(file: string, value: unknown = '') {
  const name = path.join(dir, file);
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, typeof value === 'string' ? value : JSON.stringify(value));
}
async function plan() {
  return PlanGenerator.generate(await ProjectAnalyzer.analyze(dir));
}
const app = { scripts: { dev: 'vite' }, dependencies: { vite: '^5.0.0' } };
it('rejects missing directories and malformed manifests', async () => {
  await expect(ProjectAnalyzer.analyze(path.join(dir, 'missing'))).rejects.toThrow();
  write('package.json', '{');
  await expect(plan()).rejects.toThrow(/Invalid package/);
});
it('blocks truncated setup', async () => {
  write('package.json', app);
  write('index.js');
  const analysis = await ProjectAnalyzer.analyze(dir, { maxFiles: 1 });
  await expect(new ExecutionEngine().executePlan(PlanGenerator.generate(analysis))).rejects.toThrow(
    /Incomplete/
  );
});
it('detects stale installs and lockfile changes', async () => {
  write('package.json', app);
  write('node_modules/vite/package.json', { version: '4.0.0' });
  expect((await plan()).steps.some((s) => s.command === 'npm install')).toBe(true);
  write('node_modules/vite/package.json', { version: '5.3.0' });
  markInstalled(dir);
  expect((await plan()).steps).toHaveLength(0);
  write('package-lock.json', '{}');
  expect((await plan()).steps.some((s) => s.command === 'npm ci')).toBe(true);
});
it('fails real validation if dependencies are absent', async () => {
  write('package.json', app);
  const p = await plan();
  p.steps = p.steps.filter((s) => s.category === 'validation');
  expect((await new ExecutionEngine().executePlan(p)).success).toBe(false);
});
it('isolates templates and never replaces existing env files', async () => {
  write('a/.env.example', 'export TOKEN=demo');
  write('b/.env.example', 'URL=local');
  write('b/.env', 'URL=custom');
  const p = await plan();
  expect(p.steps.filter((s) => s.category === 'environment')).toHaveLength(1);
  expect((await new ExecutionEngine().executePlan(p)).success).toBe(true);
  expect(fs.readFileSync(path.join(dir, 'a/.env'), 'utf8')).toBe('export TOKEN=demo');
  expect(fs.readFileSync(path.join(dir, 'b/.env'), 'utf8')).toBe('URL=custom');
  expect(fs.existsSync(path.join(dir, '.env'))).toBe(false);
});
it('does not mistake a blank key for a configured value', async () => {
  write('.env.example', 'TOKEN=');
  write('.env', 'TOKEN=');
  expect((await plan()).environmentSummary.missingVariables).toEqual(['TOKEN']);
});
it('does not take ownership of user files', () => {
  write('.venv/user');
  write('devset.config.json', 'original');
  expect(ServiceRunner.saveConfig(dir, 'test', [])).toBe(false);
  expect(owned(dir)).toEqual([]);
  write('nested/api/.venv/pyvenv.cfg');
  track(dir, path.join(dir, 'nested/api/.venv'), true);
  expect(owned(dir)).toHaveLength(1);
});
it('protects customized generated config', () => {
  expect(ServiceRunner.saveConfig(dir, 'test', [])).toBe(true);
  expect(owned(dir)).toHaveLength(1);
  write('devset.config.json', 'edited');
  expect(owned(dir)).toHaveLength(0);
});
it.each(['npm', 'yarn', 'pnpm', 'bun'])(
  'uses one workspace install and %s for services',
  async (manager) => {
    write('package.json', { packageManager: manager + '@1.0.0', workspaces: ['modules/*'] });
    write('modules/web/package.json', app);
    write('modules/api/package.json', app);
    const p = await plan();
    expect(p.steps.filter((s) => s.category === 'dependency-install').map((s) => s.executable)).toEqual([
      manager,
    ]);
    expect(p.runCommands.map((s) => s.command)).toEqual([manager, manager]);
  }
);
it('keeps both ecosystems in mixed directories', async () => {
  write('package.json', app);
  write('requirements.txt', 'flask');
  write('app.py');
  const p = await plan();
  expect(p.steps.filter((s) => s.category === 'dependency-install')).toHaveLength(2);
  expect(p.runCommands).toHaveLength(2);
});
it.each([
  ['Pipfile', '[packages]', 'pipenv'],
  ['environment.yml', 'name: demo', 'conda'],
  ['pyproject.toml', '[tool.poetry]', 'poetry'],
  ['uv.lock', '', 'uv'],
])('dispatches %s by executable', async (file, body, exe) => {
  write(file, body);
  const spy = vi
    .spyOn(proc, 'runProcess')
    .mockResolvedValue({ stdout: '', stderr: '', success: true, exitCode: 0, durationMs: 0 });
  const p = await plan();
  expect(spy).not.toHaveBeenCalled();
  expect(p.steps.some((s) => s.category === 'virtual-environment')).toBe(false);
  await new PythonInstaller().execute(
    p.steps.find((s) => s.category === 'dependency-install')!,
    { projectRoot: dir }
  );
  expect(spy.mock.calls[0][0]).toBe(exe);
});
it('plans a PEP 621 project and nested FastAPI entry point', async () => {
  write('pyproject.toml', '[project]\nname="app"\ndependencies=["fastapi"]');
  write('src/main.py');
  const p = await plan();
  expect(p.steps.some((s) => s.command === 'python -m pip install .')).toBe(true);
  expect(p.runCommands[0].args).toContain('src');
});
it('handles YAML and opt-in Compose', async () => {
  write('compose.yaml', 'services:\n    db: { image: postgres }');
  const a = await ProjectAnalyzer.analyze(dir);
  expect(a.docker.services).toEqual(['db']);
  expect(PlanGenerator.generate(a, { docker: true }).steps.some((s) => s.executable === 'docker')).toBe(
    true
  );
});
it('blocks conflicting lockfiles', async () => {
  write('package.json', app);
  write('yarn.lock');
  write('package-lock.json');
  expect((await plan()).errors?.length).toBeGreaterThan(0);
});
it('settles when the final service exits and propagates failures', async () => {
  const service = { name: 'once', directory: '.', command: 'node', args: ['--version'] };
  await new ProcessManager([service]).startAll(dir);
  await expect(new ProcessManager([{ ...service, args: ['missing.js'] }]).startAll(dir)).rejects.toThrow(
    /failed/
  );
});

it('rejects cycles before launching any child', async () => {
  const service = {
    name: 'self',
    directory: '.',
    command: 'node',
    args: ['--version'],
    dependsOn: ['self'],
  };
  await expect(new ProcessManager([service]).startAll(dir)).rejects.toThrow(/Circular/);
});
it('checks reserved service ports', async () => {
  const service = { name: 'one', directory: '.', command: 'node', port: 47111 };
  await expect(new ProcessManager([service, { ...service, name: 'two' }]).startAll(dir)).rejects.toThrow(
    /Port 47111 is assigned to both one and two/
  );
});
it('recognizes Java and detection-only languages', async () => {
  write('pom.xml', '<project>spring-boot</project>');
  write('demo/pubspec.yaml', 'name: demo');
  const analysis = await ProjectAnalyzer.analyze(dir);
  expect(analysis.components[0].primaryFramework).toBe('Spring Boot');
  expect(analysis.components[1].primaryLanguage).toBe('dart');
  expect(PlanGenerator.generate(analysis).runtimeChecks).toContain('Java');
});
it('filters examples and gitignored folders by default', async () => {
  write('.gitignore', 'sandbox/');
  write('sandbox/package.json', app);
  write('examples/demo/package.json', app);
  expect((await plan()).steps).toHaveLength(0);
  expect((await ProjectAnalyzer.analyze(dir, { includeExamples: true })).components).toHaveLength(2);
});

it('uses nested ignore files and honors workspace exclusions', async () => {
  write('pnpm-workspace.yaml', 'packages: ["services/*", "!services/independent"]');
  write('package.json', { name: 'root' });
  write('services/.gitignore', 'hidden/');
  for (const name of ['hidden', 'independent', 'ui']) write('services/' + name + '/package.json', app);
  const p = await plan();
  expect(p.steps.filter((s) => s.category === 'dependency-install').map((s) => s.executable)).toEqual([
    'pnpm',
    'npm',
  ]);
  expect(p.runCommands.map((s) => s.command)).toEqual(['npm', 'pnpm']);
});
it('records a failed step and reports skipped steps without logging installer output to history', async () => {
  write('package.json', app);
  const p = await plan();
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({ installed: false });
  const r = await new ExecutionEngine().executePlan(p);
  expect(r.success).toBe(false);
  expect(r.stepResults[1].status).toBe('skipped');
  expect(fs.readFileSync(path.join(dir, '.devset/history.jsonl'), 'utf8')).toContain('failed');
});
it('previews without running probes or changing files', async () => {
  write('requirements.txt', 'flask');
  const spy = vi.spyOn(proc, 'runProcess');
  const r = await new ExecutionEngine().executePlan(await plan(), { dryRun: true });
  expect(spy).not.toHaveBeenCalled();
  expect(r.completedSteps).toBe(0);
  expect(fs.readdirSync(dir)).toEqual(['requirements.txt']);
});
it('detects the correct frontend and backend in a shared directory', async () => {
  write('package.json', app);
  write('requirements.txt', 'flask');
  write('app.py');
  const analysis = await ProjectAnalyzer.analyze(dir);
  expect(analysis.projectType).toBe('fullstack');
  expect(analysis.primaryBackend?.primaryFramework).toBe('Flask');
});

it('rejects incompatible engines before scheduling a real install', async () => {
  write('package.json', { ...app, engines: { node: '>=99' } });
  vi.spyOn(proc, 'checkToolInstalled').mockResolvedValue({ installed: true, version: 'v24.0.0' });
  const result = await new ExecutionEngine().executePlan(await plan());
  expect(result.success).toBe(false);
  expect(result.stepResults[0].error).toContain('>=99');
});
it('does not treat a missing executable as a successful command', async () => {
  const r = await proc.runProcess('devset-nonexistent-tool-9231', [], { cwd: dir });
  expect(r.success).toBe(false);
  expect(r.exitCode).not.toBe(0);
});
it('starts a dependent service after a local listener is available', async () => {
  const net = await import('node:net');
  const probe = net.createServer();
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
  const port = (probe.address() as import('node:net').AddressInfo).port;
  await new Promise<void>((r) => probe.close(() => r()));
  write(
    'server.cjs',
    "const s=require('net').createServer(c=>c.end());s.listen(" +
      port +
      ",'127.0.0.1');setTimeout(()=>s.close(),2000)"
  );
  write(
    'client.cjs',
    "require('net').connect(" +
      port +
      ",'127.0.0.1').once('connect',()=>require('fs').writeFileSync('ok','connected'))"
  );
  await new ProcessManager([
    { name: 'client', directory: '.', command: 'node', args: ['client.cjs'], dependsOn: ['server'] },
    {
      name: 'server',
      directory: '.',
      command: 'node',
      args: ['server.cjs'],
      port,
      startupTimeoutMs: 5000,
    },
  ]).startAll(dir);
  expect(fs.readFileSync(path.join(dir, 'ok'), 'utf8')).toBe('connected');
});

it('does not assign Vite or Next defaults to a Nest backend with frontend tooling', async () => {
  write('backend/package.json', {
    scripts: { 'start:dev': 'nest start --watch --env-file .env' },
    devDependencies: { vite: '^6', next: '^15' },
  });
  write('frontend/package.json', app);
  const { runCommands } = await plan();
  expect(runCommands.map((s) => [s.name, s.port])).toEqual([
    ['backend', undefined],
    ['frontend', 5173],
  ]);
  expect(runCommands[1].inferredPort).toBe(true);
  expect(ServiceRunner.saveConfig(dir, 'erp', runCommands)).toBe(true);
  expect(ServiceRunner.loadConfig(dir)?.services[1].inferredPort).toBe(true);
});
it.each([
  ['vite preview', undefined, undefined],
  ['next dev', 3000, true],
  ['node app.js', undefined, undefined],
  ['vite --port=5173', 5173, undefined],
  ['PORT=4510 next dev', 4510, undefined],
  ['node app.js --inspect-port=9229', undefined, undefined],
  ['vite --port 0', undefined, undefined],
] as const)('identifies actual listener hints in %s', async (script, port, inferred) => {
  write('package.json', { scripts: { dev: script }, dependencies: { vite: '*', next: '*' } });
  const service = (await plan()).runCommands[0];
  expect(service.port).toBe(port);
  expect(service.inferredPort).toBe(inferred);
});
it('blocks a real listener for explicit ports and readiness checks but allows advisory defaults', async () => {
  const net = await import('node:net');
  const server = net.createServer((c) => c.end());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as import('node:net').AddressInfo).port;
    const svc = { name: 'web', directory: '.', command: 'node', args: ['--version'], port };
    await expect(new ProcessManager([svc]).startAll(dir)).rejects.toThrow(
      'Port ' + port + ' is in use on 127.0.0.1'
    );
    await expect(
      new ProcessManager([{ ...svc, inferredPort: true, startupTimeoutMs: 100 }]).startAll(dir)
    ).rejects.toThrow(/in use/);
    await expect(
      new ProcessManager([{ ...svc, inferredPort: true }]).startAll(dir)
    ).resolves.toBeUndefined();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
