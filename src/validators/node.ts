import { runProcess } from '../utils/process.js';
import path from 'node:path';
import fs from 'node:fs';
import semver from 'semver';
import { z } from 'zod';
import { digest } from '../utils/artifacts.js';
import { fileExists, isSymlink, readJsonSafe, readFileSafe } from '../utils/filesystem.js';

const strings = z.record(z.string(), z.string());
const schema = z.object({
  scripts: strings.optional(),
  dependencies: strings.optional(),
  devDependencies: strings.optional(),
  packageManager: z.string().optional(),
  engines: strings.optional(),
  name: z.string().optional(),
  version: z.string().optional(),
});
export function manifest(dir: string) {
  const file = path.join(dir, 'package.json');
  if (!fileExists(file)) return;
  const result = schema.safeParse(readJsonSafe(file));
  if (!result.success)
    throw new Error('Invalid package.json in ' + dir + '. Check JSON and script/dependency types.');
  return result.data;
}
export function nodeRange(dir: string) {
  return (
    manifest(dir)?.engines?.node ||
    readFileSafe(path.join(dir, '.nvmrc'))?.trim() ||
    readFileSafe(path.join(dir, '.node-version'))?.trim()
  );
}
export function nodeIssues(dir: string, root = dir, afterInstall = false, manager?: string) {
  const pkg = manifest(dir);
  const issues: string[] = [];
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if (manager === 'yarn' && fileExists(path.join(root, '.pnp.cjs'))) {
    if (!afterInstall && !fileExists(path.join(dir, '.devset', 'node.sha256')))
      issues.push('Verify Yarn PnP installation');
  } else {
    for (const [name, version] of Object.entries(deps)) {
      if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) throw new Error('Invalid dependency name ' + name);
      const installed = [dir, root]
        .map((d) => readJsonSafe(path.join(d, 'node_modules', name, 'package.json')))
        .find(Boolean);
      const range = version.replace(/^workspace:/, '');
      if (!installed || (semver.validRange(range) && !semver.satisfies(installed.version, range)))
        issues.push(name + '@' + version);
    }
  }
  const stamp = path.join(dir, '.devset', 'node.sha256');
  if (!afterInstall && fileExists(stamp) && readFileSafe(stamp) !== fingerprint(dir))
    issues.push('manifest or lockfile changed');
  return issues;
}
function fingerprint(dir: string) {
  return [
    'package.json',
    'package-lock.json',
    'yarn.lock',
    '.yarnrc.yml',
    '.pnp.cjs',
    '.pnp.data.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'bun.lock',
    'bun.lockb',
  ]
    .map((name) => path.join(dir, name))
    .filter(fileExists)
    .map(digest)
    .join(':');
}
export function markInstalled(dir: string) {
  const dest = path.join(dir, '.devset');
  if (isSymlink(dest) || isSymlink(path.join(dest, 'node.sha256')))
    throw new Error('Invalid state path');
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'node.sha256'), fingerprint(dir));
}

// Load the project's PnP runtime only after installation approval. The issuer must
// be the workspace manifest, since PnP restricts access per workspace.
export async function verifyPnp(dir: string, root: string) {
  const pnp = path.join(root, '.pnp.cjs');
  if (!fileExists(pnp)) return [];
  const pkg = manifest(dir);
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const script = [
    "const api=require('pnpapi'),fs=require('node:fs'),path=require('node:path')",
    "const file=path.resolve('package.json'),pkg=JSON.parse(fs.readFileSync(file,'utf8'))",
    'const versions=Object.create(null)',
    "for(const name of Object.keys({...pkg.dependencies,...pkg.devDependencies})){try{const base=api.resolveToUnqualified(name,file);versions[name]=JSON.parse(fs.readFileSync(path.join(base,'package.json'),'utf8')).version}catch{versions[name]=null}}",
    'console.log(JSON.stringify(versions))',
  ].join(';');
  const probe = await runProcess(process.execPath, ['--require', pnp, '-e', script], {
    cwd: dir,
    timeoutMs: 15000,
  });
  if (!probe.success) throw new Error('Cannot load Yarn PnP in ' + dir);
  const versions = JSON.parse(probe.stdout.trim().split('\n').at(-1)!);
  return Object.entries(deps)
    .filter(
      ([name, range]) =>
        !versions[name] || (semver.validRange(range) && !semver.satisfies(versions[name], range))
    )
    .map(([name]) => name);
}
