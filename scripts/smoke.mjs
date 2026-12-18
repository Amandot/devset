import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-consumer-'));
const npm = (cwd, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 120000,
  });
try {
  const [info] = JSON.parse(
    npm(process.cwd(), 'pack', '--ignore-scripts', '--json', '--pack-destination', dir)
  );
  assert(info.size < 250000 && !info.files.some((f) => /^(src|tests|examples)\//.test(f.path)));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  npm(
    dir,
    'install',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--prefer-offline',
    './' + info.filename
  );
  const cli = path.join(dir, 'node_modules/devset/dist/cli.js');
  let cwd = path.join(dir, 'fixture');
  fs.mkdirSync(cwd);
  function run(args, status = 0) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: 'utf8',
      timeout: 90000,
      env: {
        ...process.env,
        PIP_NO_INDEX: '1',
        PIP_DISABLE_PIP_VERSION_CHECK: '1',
        npm_config_audit: 'false',
        npm_config_fund: 'false',
      },
    });
    assert.equal(result.status, status, result.stdout + result.stderr);
    return result.stdout;
  }
  assert.equal(run(['--version']).trim(), info.version);
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { ProjectAnalyzer } from 'devset'; if(!ProjectAnalyzer)process.exit(1)",
    ],
    { cwd }
  );
  run(['setup', 'missing', '--dry-run'], 1);
  run(['setup', '--yes'], 1);
  const write = (p, s) => fs.writeFileSync(path.join(cwd, p), s);
  write('package.json', JSON.stringify({ name: 'smoke', scripts: { dev: 'node --version' } }));
  write('.env.example', 'KEY=demo');
  fs.mkdirSync(path.join(cwd, '.venv'));
  write('.venv/keep', 'mine');
  const preview = JSON.parse(run(['setup', '--dry-run', '--json']));
  assert(preview.result.success && !fs.existsSync(path.join(cwd, '.env')));
  run(['setup', '--yes']);
  assert.equal(fs.readFileSync(path.join(cwd, '.env'), 'utf8'), 'KEY=demo');
  run(['run']);
  run(['clean', '--dry-run', '--yes']);
  assert(fs.existsSync(path.join(cwd, 'devset.config.json')));
  run(['clean', '--yes']);
  assert(!fs.existsSync(path.join(cwd, 'devset.config.json')));
  assert(fs.existsSync(path.join(cwd, '.venv/keep')));
  write('devset.config.json', '{"custom":true}');
  run(['setup', '--yes']);
  assert.equal(fs.readFileSync(path.join(cwd, 'devset.config.json'), 'utf8'), '{"custom":true}');
  write('.env', 'KEY=');
  run(['setup', '--yes'], 1);
  cwd = path.join(dir, 'python');
  fs.mkdirSync(cwd);
  write('requirements.txt', 'pip>=21');
  run(['setup', '--yes']);
  assert(fs.existsSync(path.join(cwd, '.venv', '.devset-owner')));
  const second = JSON.parse(run(['setup', '--json', '--yes']));
  assert.equal(second.result.totalSteps, 0);
  run(['clean', '--yes']);
  assert(!fs.existsSync(path.join(cwd, '.venv')));
  console.log('Consumer smoke passed', info.size, 'bytes packed', info.unpackedSize, 'bytes unpacked');
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
