# DevSet

[![npm version](https://img.shields.io/npm/v/devset)](https://www.npmjs.com/package/devset)
[![Weekly downloads](https://img.shields.io/npm/dw/devset)](https://www.npmjs.com/package/devset)
[![Verify](https://github.com/Amandot/devset/actions/workflows/ci.yml/badge.svg)](https://github.com/Amandot/devset/actions/workflows/ci.yml)
[![GitHub stars](https://img.shields.io/github/stars/Amandot/devset)](https://github.com/Amandot/devset)
[![License](https://img.shields.io/github/license/Amandot/devset)](LICENSE)

[Try the simulator](https://dev-set.vercel.app/#try) | [Contribute](CONTRIBUTING.md) | [Starter tasks](.github/community/issues.md) | [Roadmap](ROADMAP.md)

Preview a repository's dependencies, prepare a development environment and start detected services.

Requires Node.js 18.19 or newer in the 18.x series, or Node.js 20.5 and above. Use Node.js 22 or 24 for development.

## Quick start

Run these commands from the root of a trusted checkout.

```sh
npx devset analyze
npx devset setup --dry-run
npx devset setup
npx devset run
```

Review the preview before approving installation. Package managers and build tools can execute project code. DevSet stops on conflicting Node lockfiles, incomplete scans and invalid package manifests. A passing setup checks dependencies and configuration. Verify application behavior separately.

## What changes in a full-stack project?

For the [React and Django example](examples/fullstack-react-django), manual setup means finding two manifests, preparing a Python environment, installing both dependency sets and reading the environment template. Preview the plan from a DevSet checkout.

```sh
npx devset setup examples/fullstack-react-django --include-examples --dry-run
```

| Detected input | Proposed action |
| --- | --- |
| Frontend package.json | Run npm install in the frontend directory |
| Backend requirements.txt | Create a local Python environment and install requirements |
| .env.example | Prepare a missing .env without replacing your existing one |

For an actual install, review the repository and run setup without the preview flag. Supply your own settings and configure any required database. Run services from the project directory. See the [support matrix](docs/supported-technologies.md) for other workflows.

## Commands

| Command | Behavior |
|---|---|
| `devset [dir]` or `devset setup [dir]` | Plan and confirm setup. Use `--yes` for noninteractive installation. |
| `devset analyze [dir]` | Inspect local files without running package managers. |
| `devset doctor` | Check system tools and report issues for the current project. |
| `devset run` | Use devset.config.json if present, otherwise discover services. Ctrl+C stops services. |
| `devset compose up`, `status` or `stop` | Manage one detected Compose project. Select a file with `--file compose.yaml`. Use `--dry-run` to preview changes or `--yes` to approve them. |
| `devset clean` | Preview tracked environments and unchanged generated config, then confirm removal. |

## Options

- `--dry-run` previews setup, run or cleanup. Setup previews do not probe installed runtimes.
- `--json` supports analyze, doctor, compose and setup. For setup, combine with `--dry-run` or `--yes`. Doctor returns tools and problems.
- `--ignore-scripts` requests disabled install scripts for Node package managers. It does not apply to Python, Java or Docker.
- `--filter <name>` selects a component and its local dependencies for analysis or setup, or a service for run. Workspace installs run at the root.
- `--docker` explicitly starts detected Compose projects with `up -d --wait`. Review their files first. Containers remain running after DevSet exits.
- `--max-files` and `--max-depth` override 50,000 files and depth 32. `--include-examples` includes examples and fixtures.
- `--verbose` streams installer output. Treat logs as potentially sensitive.

Use `devset doctor --check-databases` to check local TCP listeners for PostgreSQL, MySQL, Redis and MongoDB URLs in `.env`, `.env.local` and `.env.development`. It reads keys ending in URL or URI and limits connections to loopback addresses. A successful check only establishes that a listener exists. Database authentication and migrations are separate tasks.

## Watch setup progress

During an interactive installation, press **Ctrl+O** to switch between the setup plan and live installer output. The installation continues while you switch views. Press **Ctrl+C** to cancel. The live view keeps the latest 200 lines in memory. Check logs for sensitive information before sharing them.

Use `devset setup --verbose` for continuous output in terminal history. CI, redirected streams, dry runs and JSON output skip the interactive progress screen.

## Running several services

### Switch between service logs

Run `devset run` in an interactive terminal. The first tab shows all services. Press **Tab** to cycle through each detected service and back to the combined view. Switching tabs keeps every service running.

| Shortcut | Action |
| --- | --- |
| Tab / Shift+Tab or Right / Left | Next / previous tab |
| 1-9 | Jump to a tab, starting with All Services |
| Up / Down / End | Scroll the current view or return to live output |
| T | Show or hide timestamps across all tabs (hidden by default) |
| C | Clear only this view |
| R | Restart the selected service after initial startup |
| Ctrl+C | Stop all services and exit |

The dashboard hides standard NestJS date and time headers by default. Press **T** to restore the original timestamp without adding a second clock. Dates in messages and durations such as `+1ms` remain visible.

Service labels match their tab colors. Logs retain the colors emitted by each tool. Set `NO_COLOR=1` to disable dashboard colors.

Each view keeps the latest 1,000 entries in memory. After startup, a failed service stays visible for inspection and manual restart once its automatic retries run out. Other services keep running. A restart affects only the selected process tree. Initial startup and dependency readiness failures still stop the runner.

Use `devset run --plain` for continuous prefixed logs and automatic shutdown on failure. CI, redirected streams and terminals without raw input use plain mode automatically.

### Readiness and retries

A service in devset.config.json can declare dependsOn as an array of service names. Give a prerequisite a port so DevSet can wait for its local TCP listener. Set startupTimeoutMs to a positive number of milliseconds to require a listener for a standalone service. Use restartLimit for up to ten retries after failures. The default is zero. For HTTP readiness, set `healthPath` to a path such as `/health` and supply a port. DevSet waits for a 2xx response from the local service. Without a health path it checks TCP readiness.

When there is no conventional startup script, DevSet also looks for named `dev:*` scripts. Inspect detected services with `devset run --dry-run`.

## Repeat setup

DevSet inspects direct Node dependencies, lockfile fingerprints from previous installations and Python package metadata. Manager-controlled environments and Java builds can run again. Each template is resolved in its own directory. Existing environment files and custom service configurations are preserved. Fill in missing values and retry if validation fails.

For temporary network failures, use --retries 2 to allow two additional installation attempts. Setup records step identifiers and status in .devset/history.jsonl. After an interruption, rerun setup. Failed or interrupted dependency installs are retried even when some packages exist. Review any project-specific changes made by install scripts before retrying.

DevSet records generated artifacts and Node installation fingerprints in `.devset/`. Ignore that directory in version control. Cleanup leaves untracked environments, edited service configuration, .env files, Node packages and containers in place. Review the list with `devset clean --dry-run` before removal.

## Development

```sh
npm ci
npm run check
npm run test:coverage
npm run test:browser
npm run benchmark
```

The browser test needs Google Chrome. The benchmark times three scans of 10,000 temporary files. The check script includes a temporary consumer installation of the packed tarball and may need registry access. For a local example, build the CLI and run `node dist/cli.js setup examples/react-vite` then run `node ../../dist/cli.js run` from that example directory.

See the [support matrix](docs/supported-technologies.md), [architecture](docs/architecture.md) and [operating precautions](docs/security.md).

## Contributing

New to DevSet? Follow the [first contribution walkthrough](CONTRIBUTING.md) and pick a [starter task](.github/community/issues.md). We welcome improvements to documentation, tests, detection rules and platform support. Browse [good first issues](https://github.com/Amandot/devset/issues?q=is%3Aopen+is%3Aissue+label%3A%22good+first+issue%22) and [pull requests](https://github.com/Amandot/devset/pulls) before starting.

- [Development setup](docs/development.md) and [testing](docs/testing.md)
- [Add a framework](docs/adding-a-framework.md) or [package manager](docs/adding-a-package-manager.md)
- [Troubleshooting](docs/troubleshooting.md) and [private vulnerability reporting](SECURITY.md)
- [Code of conduct](CODE_OF_CONDUCT.md), [governance](GOVERNANCE.md) and [release process](docs/releases.md)

## Contributors

Maintained by [Aman Prajapati](https://github.com/Amandot). Thanks to everyone sharing reproducible examples, reviews and fixes. See [all contributors](https://github.com/Amandot/devset/graphs/contributors).

## License

MIT. See [LICENSE](LICENSE).
