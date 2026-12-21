# Maintainer setup

Everything here starts as local files. No workflow calls the settings script. Run from the repository root after reviewing the [15 drafts](issues.md), [label colors](labels.json), and [policy](../../scripts/community.mjs).

```sh
node scripts/github-settings.mjs
node scripts/github-settings.mjs protection
```

Both previews work offline. The script targets **Amandot/devset** only. To make changes later, authenticate the GitHub CLI with an administrator account, then choose a single operation with `node scripts/github-settings.mjs OPERATION --apply`. Do not add these commands to CI.

| Operation | Effect |
| --- | --- |
| labels | Add missing labels without editing existing colors or descriptions. |
| discussions | Enable community discussions. Choose categories and moderation expectations on GitHub. |
| reporting | Enable private vulnerability reports if supported. Keep the email fallback. |
| protection | Require the existing main CI checks, current branches, resolved conversations and one review. Permit administrator bypass for solo maintenance. Refuse to replace existing protections or rulesets. |
| issues | Publish reviewed drafts publicly, possibly notifying watchers. Add labels first. Existing titles and stable draft markers are skipped, including closed issues. |

Merge community files before enabling related settings so referenced files exist. Check the CI context names against a successful pull request and confirm a trusted reviewer is available before applying protection. Check registry permissions separately using [the release guide](../../docs/releases.md). Verify results in GitHub Settings. For partial failures, check existing objects before retrying. Nothing deletes or closes an existing issue.
