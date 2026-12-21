# Troubleshooting

| Symptom | First check |
| --- | --- |
| Local edits have no effect | Rebuild with `npm run build` and run `node dist/cli.js --version`. A global executable may still point to the published package. |
| Port assigned to two services | Run `devset run --dry-run`. Compare script arguments and explicit ports in devset.config.json. Assign distinct ports for distinct listeners. |
| Port in use | Check the actual listener. On PowerShell use `Get-NetTCPConnection -LocalPort 5173 -State Listen`. On macOS or Linux with lsof use `lsof -nP -iTCP:5173 -sTCP:LISTEN`. Stop only a process you own or choose another port. |
| Multiple lockfiles | Ask the project owner which manager is authoritative. Check packageManager and workspace roots before changing tracked files. |
| Python environment creation failed | Verify Python 3, pip and venv. On Windows try `py -3 --version`. On POSIX check `python3 --version`. |
| Missing environment settings | Follow the repository template and enter local values privately. Preserve existing .env files. |
| No services detected | Check startup scripts, entry points, scan limits and ignore rules. Examples need `--include-examples`. |
| Chrome test fails to launch | Install Google Chrome and run the browser test from the root. |
| Installation interrupted | Inspect .devset/history.jsonl and any changes from package scripts, then rerun setup. Recovery does not roll back external changes. |

For an unresolved problem, include a minimal project tree, versions and sanitized steps in a [bug report](https://github.com/Amandot/devset/issues/new/choose). Use [private reporting](../SECURITY.md) for vulnerabilities.
