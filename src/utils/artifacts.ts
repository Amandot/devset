import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { isSymlink, resolveWithinRoot, readJsonSafe } from './filesystem.js';

type RecordEntry = { path: string; key: string };
const ledger = '.devset/owned.json';
const marker = '.devset-owner';

function records(root: string): RecordEntry[] {
  const file = resolveWithinRoot(root, ledger);
  if (!file || isSymlink(path.join(root, '.devset')) || isSymlink(file))
    throw new Error('Invalid ownership file');
  const data = readJsonSafe<unknown>(file);
  if (!fs.existsSync(file)) return [];
  if (
    !Array.isArray(data) ||
    !data.every((r) => typeof r?.path === 'string' && typeof r.key === 'string')
  )
    throw new Error('Invalid ownership records');
  return data;
}
export function digest(file: string) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
export function track(root: string, file: string, venv = false) {
  const list = records(root);
  const relative = path.relative(root, file);
  const key = venv ? randomUUID() : digest(file);
  if (venv) fs.writeFileSync(path.join(file, marker), key, { flag: 'wx' });
  const target = path.join(root, ledger);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = target + '.' + randomUUID();
  fs.writeFileSync(
    temp,
    JSON.stringify([...list.filter((r) => r.path !== relative), { path: relative, key }]),
    { flag: 'wx' }
  );
  fs.renameSync(temp, target);
}
export function owned(root: string) {
  return records(root).flatMap((r) => {
    const file = resolveWithinRoot(root, r.path);
    if (!file || file === path.resolve(root) || isSymlink(file) || !fs.existsSync(file)) return [];
    if (r.path === 'devset.config.json' && digest(file) === r.key) return [{ file, dir: false }];
    if (path.basename(file) !== '.venv' || !fs.statSync(file).isDirectory()) return [];
    const tag = path.join(file, marker);
    return !isSymlink(tag) && fs.existsSync(tag) && fs.readFileSync(tag, 'utf8') === r.key
      ? [{ file, dir: true }]
      : [];
  });
}

// Store only step identifiers and status. Installer output may contain private data.
export function recordProgress(root: string, plan: string, step: string, status: string) {
  const directory = path.join(root, '.devset');
  const file = path.join(directory, 'history.jsonl');
  if (isSymlink(directory) || isSymlink(file)) throw new Error('Invalid history path');
  fs.mkdirSync(directory, { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), plan, step, status }) + '\n', {
    mode: 0o600,
  });
}

export function unfinishedInstalls(root: string) {
  const file = path.join(root, '.devset', 'history.jsonl');
  const pending = new Set<string>();
  if (isSymlink(path.dirname(file)) || isSymlink(file) || !fs.existsSync(file)) return pending;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    try {
      const entry = JSON.parse(line);
      if (typeof entry?.step !== 'string' || !entry.step.startsWith('install-')) continue;
      if (entry.status === 'completed') pending.delete(entry.step);
      else if (['failed', 'running'].includes(entry.status)) pending.add(entry.step);
    } catch {
      /* Ignore a partial record from an interrupted write. */
    }
  }
  return pending;
}
