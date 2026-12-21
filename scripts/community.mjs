import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

export const repo = 'Amandot/devset';
export const labels = JSON.parse(readFileSync('.github/community/labels.json', 'utf8'));
export const issues = readFileSync('.github/community/issues.md', 'utf8')
  .replaceAll('\r\n', '\n')
  .split(/^## /m)
  .slice(1)
  .map((section) => {
    const match = section.match(/^(DS-\d+) (.+)\n\nLabels: (.+)\n\n([\s\S]+)/);
    assert(match, 'Malformed issue draft');
    const [, id, title, names, content] = match;
    const tags = names.split(', ');
    for (const tag of tags) assert(Object.hasOwn(labels, tag), 'Unknown label ' + tag);
    assert(content.includes('**Scope**') && content.includes('**Verification**'), id);
    return { id, title, labels: tags, body: content.trim() + '\n\n<!-- devset-draft:' + id + ' -->' };
  });
export const checks = ['ubuntu', 'macos', 'windows']
  .flatMap((os) => [22, 24].map((node) => 'checks (' + os + '-latest, ' + node + ')'))
  .concat(['minimum-runtime (18.19.0)', 'minimum-runtime (20.5.0)', 'integration']);
export const protection = {
  required_status_checks: { strict: true, contexts: checks },
  enforce_admins: false,
  required_pull_request_reviews: { dismiss_stale_reviews: true, required_approving_review_count: 1 },
  required_conversation_resolution: true,
  restrictions: null,
  allow_force_pushes: false,
  allow_deletions: false,
};

export function applySetting(op, call) {
  const current = call();
  assert(
    current.full_name === repo &&
      current.default_branch === 'main' &&
      current.permissions?.admin &&
      !current.archived,
    'Check repository identity, default branch and admin access'
  );
  const list = (path) => call(path, 'GET', undefined, true).flat();
  if (op === 'labels') {
    const existing = new Set(list('/labels?per_page=100').map((l) => l.name.toLowerCase()));
    for (const [name, color] of Object.entries(labels)) {
      if (!existing.has(name.toLowerCase())) call('/labels', 'POST', { name, color });
    }
  }
  if (op === 'discussions' && !current.has_discussions) call('', 'PATCH', { has_discussions: true });
  if (op === 'reporting' && !call('/private-vulnerability-reporting').enabled)
    call('/private-vulnerability-reporting', 'PUT');
  if (op === 'protection') {
    const branch = call('/branches/main');
    assert(
      !branch.protected && !list('/rulesets?per_page=100').length,
      'Existing protections or rulesets found. Review them manually.'
    );
    const names = call('/commits/' + branch.commit.sha + '/check-runs?per_page=100')
      .check_runs.filter((c) => c.app?.slug === 'github-actions' && c.conclusion === 'success')
      .map((c) => c.name);
    for (const name of protection.required_status_checks.contexts)
      assert(names.includes(name), 'Missing passing check on main: ' + name);
    call('/branches/main/protection', 'PUT', protection);
  }
  if (op === 'issues') {
    assert(current.has_issues, 'Issues are disabled');
    const existing = list('/issues?state=all&per_page=100');
    const available = list('/labels?per_page=100').map((l) => l.name);
    for (const issue of issues)
      for (const label of issue.labels)
        assert(available.includes(label), 'Apply labels first: ' + label);
    for (const { id, title, labels, body } of issues) {
      if (
        existing.some(
          (x) =>
            x.title.toLowerCase() === title.toLowerCase() ||
            x.body?.includes('<!-- devset-draft:' + id + ' -->')
        )
      )
        continue;
      call('/issues', 'POST', { title, labels, body });
    }
  }
}
