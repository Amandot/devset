# DevSet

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

## Running several services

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

## License

MIT. See [LICENSE](LICENSE).
