# Project governance

[Aman Prajapati](https://github.com/Amandot) maintains DevSet, reviews changes, manages access and publishes releases. CODEOWNERS routes reviews. It grants no permissions.

## How decisions are made

Contributors can propose changes in an issue. For a change affecting the CLI, service execution or configuration, describe the user problem, alternatives, compatibility impact, migration and tests. Record the decision in the issue or PR. The maintainer resolves unresolved disagreements and explains why. Revisit a decision when new use cases or evidence appear.

## Maintainer checklist

1. Triage by reproducing the behavior, removing sensitive details and applying area and difficulty labels. Link duplicates. Reserve `good first issue` for tasks with a small scope and clear verification.
2. Review behavior and tests before style. Look for unexpected writes, secrets in output, shell invocation, changed public types and platform assumptions. Never run an untrusted contribution with release credentials.
3. Require passing relevant checks and review for external changes. Use a focused squash commit unless the history is useful. Explain requested changes and close superseded PRs with a reason.
4. Credit authors through Git history and release notes. Invite regular contributors to review areas they know. Grant access only by explicit maintainer decision and review it periodically.
5. Follow [release instructions](docs/releases.md). A merged PR does not automatically publish a package.

For a solo maintainer, a one-review branch policy needs a second trusted reviewer for maintainer-authored PRs or a documented admin exception. Never approve your own work. Record any exception and the checks run.
