import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { issues, labels, checks } from './community.mjs';
const read = (file) => fs.readFileSync(file, 'utf8');
const yaml = (file) => parse(read('.github/' + file));
for (const file of ['bug_report', 'feature_request', 'framework_support']) {
  const form = yaml('ISSUE_TEMPLATE/' + file + '.yml');
  assert(form.name && form.description && form.body.length > 1);
  const ids = form.body.filter((x) => x.id).map((x) => x.id);
  assert.equal(ids.length, new Set(ids).size);
  for (const name of form.labels) assert(Object.hasOwn(labels, name));
}
for (const link of yaml('ISSUE_TEMPLATE/config.yml').contact_links)
  assert.equal(new URL(link.url).protocol, 'https:');
assert.equal(yaml('dependabot.yml').version, 2);
assert.equal(new Set(issues.map((i) => i.id)).size, issues.length);
assert.equal(new Set(issues.map((i) => i.title)).size, issues.length);
assert(issues.length >= 15);
for (const color of Object.values(labels)) assert.match(color, /^[0-9a-f]{6}$/i);
const ci = yaml('workflows/ci.yml').jobs;
const matrix = ci.checks.strategy.matrix;
const expected = matrix.os
  .flatMap((os) => matrix.node.map((n) => 'checks (' + os + ', ' + n + ')'))
  .concat(
    ci['minimum-runtime'].strategy.matrix.node.map((n) => 'minimum-runtime (' + n + ')'),
    'integration'
  );
assert.deepEqual([...checks].sort(), expected.sort(), 'Update branch checks when CI changes');
assert(yaml('workflows/publish.yml').jobs.verify);
assert(read('devset-site/index.html').includes('src="lockfiles.js"'));
const docs = [
  'README.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'GOVERNANCE.md',
  'CODE_OF_CONDUCT.md',
  'ROADMAP.md',
  '.github/community/README.md',
  '.github/community/issues.md',
  ...fs
    .readdirSync('docs')
    .filter((f) => f.endsWith('.md'))
    .map((f) => 'docs/' + f),
];
for (const doc of docs) {
  for (const [, target] of read(doc).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(?:https?:|mailto:|#)/.test(target)) continue;
    assert(
      fs.existsSync(path.resolve(path.dirname(doc), target.split('#')[0])),
      doc + ' links to missing ' + target
    );
  }
}
console.log(
  'Community checks passed for ' + docs.length + ' documents and ' + issues.length + ' issue drafts.'
);
await import('./test-settings.mjs');
