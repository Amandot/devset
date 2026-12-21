// No remote read or write in preview mode. Only an explicit --apply enables gh.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { repo, labels, issues, protection, applySetting } from './community.mjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const operations = args.filter((x) => x !== '--apply');
const plan = {
  labels,
  discussions: { has_discussions: true },
  reporting: 'Enable private vulnerability reporting',
  protection,
  issues: issues.map((i) => i.id + ' ' + i.title),
};
assert(
  operations.every((op) => Object.hasOwn(plan, op)),
  'Unknown operation'
);
if (!apply) {
  console.log('Offline preview for ' + repo);
  for (const op of operations.length ? operations : Object.keys(plan))
    console.log(op, JSON.stringify(plan[op], null, 2));
  process.exit(0);
}
assert.equal(operations.length, 1, 'Apply one reviewed operation at a time');
const op = operations[0];
function call(path = '', method = 'GET', body, paginate = false) {
  const args = ['api', 'repos/' + repo + path, '--method', method];
  if (paginate) args.push('--paginate', '--slurp');
  if (body) args.push('--input', '-');
  const raw = execFileSync('gh', args, {
    encoding: 'utf8',
    input: body ? JSON.stringify(body) : undefined,
    maxBuffer: 32 * 1024 * 1024,
  });
  const result = raw.trim() ? JSON.parse(raw) : null;
  if (method !== 'GET') console.log(result?.html_url || method + ' ' + path);
  return result;
}
applySetting(op, call);
console.log('Finished ' + op + ' for ' + repo);
