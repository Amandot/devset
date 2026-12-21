// Use an in-memory transport. This file never imports the CLI that invokes gh.
import assert from 'node:assert/strict';
import { applySetting, repo, labels, checks, issues } from './community.mjs';
const writes = [];
const names = [{ name: 'BUG' }];
const existing = [{ title: issues[0].title }, { title: 'Renamed task', body: issues[1].body }];
const branch = { protected: false, commit: { sha: 'abc' } };
const current = {
  full_name: repo,
  default_branch: 'main',
  has_issues: true,
  permissions: { admin: true },
};
const runs = checks.map((name) => ({ name, app: { slug: 'github-actions' }, conclusion: 'success' }));
function mock(path = '', method = 'GET', body) {
  if (method !== 'GET') {
    writes.push({ method, path, body });
    if (path === '/labels') names.push(body);
    if (path === '/issues') existing.push(body);
    return;
  }
  switch (path.split('?')[0]) {
    case '':
      return current;
    case '/labels':
      return [names];
    case '/issues':
      return [existing];
    case '/rulesets':
      return [[]];
    case '/commits/abc/check-runs':
      return { check_runs: runs };
    case '/branches/main':
      return branch;
    case '/private-vulnerability-reporting':
      return { enabled: false };
    default:
      throw Error('Unexpected API route ' + path);
  }
}
assert.throws(() => applySetting('issues', mock), /labels first/);
applySetting('labels', mock);
assert.equal(names.length, Object.keys(labels).length);
applySetting('issues', mock);
assert.equal(existing.length, issues.length);
const before = writes.length;
applySetting('issues', mock);
applySetting('labels', mock);
assert.equal(writes.length, before);
applySetting('discussions', mock);
applySetting('reporting', mock);
applySetting('protection', mock);
assert.deepEqual(
  writes.slice(-3).map((w) => w.path),
  ['', '/private-vulnerability-reporting', '/branches/main/protection']
);
branch.protected = true;
assert.throws(() => applySetting('protection', mock), /Existing/);
branch.protected = false;
runs.pop();
assert.throws(() => applySetting('protection', mock), /Missing passing check/);
current.permissions.admin = false;
assert.throws(() => applySetting('labels', mock), /admin access/);
assert.equal(writes.length, before + 3);
console.log('Offline settings simulations passed.');
