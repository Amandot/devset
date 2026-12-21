# Testing changes

From the repository root, install with `npm ci`. No live application credentials are needed.

| Change | Fast check | What to verify |
| --- | --- | --- |
| Detection or package manager | `npm test -- tests/detectors` | Positive and negative inputs, explicit versions and conflicting files |
| Analysis and plans | `npm test -- tests/analyzers tests/integration` | Nested components, ordering, repeat setup, dry runs |
| Installers and runner | `npm test -- tests/installers tests/runner` | Correct executable, working directory, failure and shutdown |
| Website | `npm run test:browser` | Chrome, both themes, simulator, conflicts, mobile layout |
| Community metadata | `npm run check:community` | Templates, local links, issue drafts, shared rule output |
| Scanner performance | `npm run build` then `npm run benchmark` | Compare three scans of 10,000 files on the same machine |

## Before opening a PR

Run `npm run check`. This runs type checking, formatting checks, compilation, Vitest and a temporary installation of the packed npm package. It can access the npm registry and requires a working Python venv. Tests may spawn and stop local child processes. Run `npm run test:coverage` separately to inspect coverage.

CI runs platform jobs for Node 22 and 24 on Windows, macOS and Linux. Additional jobs exercise minimum Node runtimes, Chrome and disposable Linux integrations with Docker Compose, Maven, Gradle and Conda. Those integration tools are unnecessary for ordinary unit tests.

## Regression test recipe

1. Build a small, synthetic fixture in a temporary directory. Use `path.join` and cleanup hooks.
2. Assert the exact symptom before the fix. For a port conflict, distinguish two assigned ports from an actual listener. Use ephemeral ports and close listeners in finally blocks.
3. Add a counterexample that must keep working. Verify a preview does not mutate files.
4. Report the commands, platform and any skipped integration checks in the PR.
