# Contributing to DevSet

A useful first change can be a failing test, a clearer error message, or an example that shows how a real project starts. No publishing credentials are needed.

## Pick a task

1. Read the [code of conduct](CODE_OF_CONDUCT.md). For a vulnerability, use the [private reporting instructions](SECURITY.md).
2. Browse [starter tasks](.github/community/issues.md) or [open beginner issues](https://github.com/Amandot/devset/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Check for an existing PR before starting. Comment with what you plan to try. If a draft has no issue yet, open one referencing its ID.
3. Discuss changes to public commands, JSON output, installer behavior or dependencies first. Small corrections can go straight to a PR.

## Run your first local check

Use Node.js 22 or 24, Git and npm. Fork [Amandot/devset](https://github.com/Amandot/devset) and replace YOUR_HANDLE below. These commands work in PowerShell and POSIX shells.

```sh
git clone https://github.com/YOUR_HANDLE/devset.git
cd devset
git remote add upstream https://github.com/Amandot/devset.git
git switch -c fix/describe-the-change
npm ci
npm test -- tests/detectors/detectors.test.ts
npm run build
node dist/cli.js setup examples/react-vite --include-examples --dry-run
```

Expect a plan and a preview completion message. Use the local build for manual testing. Running `npx devset` can fetch the published release. See [development](docs/development.md) for prerequisites and the website.

## Make and submit a change

- Keep the diff focused. Follow the TypeScript and Prettier conventions in [development](docs/development.md). Preserve existing user files, dry-run behavior and readable error messages.
- For bugs, reproduce the failure in a small test first. Use temporary directories and synthetic inputs. Never include live keys, private manifests, production logs or real credentials.
- Follow the [test matrix](docs/testing.md). Run `npm run check` before submitting code, and `npm run test:browser` for website changes. State any checks you could not run. No version bump or published artifact is expected.
- Review `git diff` and stage the intended paths individually. Review `git diff --cached` before committing. Include lockfile changes when dependencies change.
- Push your branch to your fork and open a pull request targeting `Amandot/devset:main`. Fill in the template, reference the issue, explain expected behavior and attach screenshots for visual changes.
- Respond to feedback in the same branch. Wait for review before merging. Maintainers handle releases.

## Where to contribute

| Area | Starting point |
| --- | --- |
| Framework recognition | [Add a framework](docs/adding-a-framework.md) |
| Installer or lockfile | [Add a package manager](docs/adding-a-package-manager.md) |
| Scanning, planning or services | [Architecture](docs/architecture.md) |
| Developer support | [Troubleshooting](docs/troubleshooting.md) |
| Larger proposals | [Roadmap](ROADMAP.md) and [governance](GOVERNANCE.md) |
