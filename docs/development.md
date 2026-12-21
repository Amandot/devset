# Development setup

Start with the [fork workflow](../CONTRIBUTING.md). Use Node.js 22 or 24 and npm. The CLI also supports older runtime versions tested by the minimum-runtime smoke jobs. Install Python 3.12 with pip and venv for full checks, and Google Chrome for browser tests. No global DevSet install, registry login, GitHub token or database is required.

## CLI development loop

```sh
npm ci
npm run build
node dist/cli.js --version
node dist/cli.js analyze examples/fullstack-react-django --include-examples
node dist/cli.js setup examples/fullstack-react-django --include-examples --dry-run
```

The last command should plan Python and frontend work without creating an environment. Run `npm run dev` for a watch build in a separate terminal. Rebuild before checking changes to bundled code. Use a disposable copy for real installation tests.

## Website development

This branch serves static files from `devset-site`. Run the following from the repository root and open http://127.0.0.1:8080. On Windows, replace `python` with `py` if needed.

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory devset-site
```

The simulator uses example data. The chat form contacts an external service. Do not submit credentials. The browser test blocks external requests. Check both themes, keyboard navigation and small screens. For shared command changes see [package managers](adding-a-package-manager.md).

## Code conventions

- Use strict TypeScript for CLI logic and `.js` extensions for relative ESM imports. Keep output formatting in the CLI layer.
- Pass arguments as arrays. Keep analysis read-only and avoid running tools to identify a project. Treat manifests as untrusted input.
- Use `npm run format` for CLI code and tests. Check the resulting diff for unrelated formatting.
- Use the existing temporary fixture helpers. Do not commit `node_modules`, `dist`, coverage, logs, secrets or personal machine configuration.
