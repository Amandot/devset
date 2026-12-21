# Adding a package manager

Use npm as the small example. A package-lock.json normally selects npm ci. Without that file, the npm fallback is npm install.

1. Review `SupportedPackageManager` in `src/types/project.ts` and `PACKAGE_MANAGER_RULES` in `src/detectors/rules.ts`. Add matching evidence and a fixture with and without the lockfile.
2. Edit `src/detectors/node-install.json` for Node lockfile names, normal and locked commands. Run `npm run sync:site` and include the generated `devset-site/lockfiles.js` in the PR. The static playground uses the first filename per manager. Tests cover all aliases.
3. In `src/detectors/package-manager-detector.ts` handle the declared manager, conflicting locks and any manager-specific exceptions. Check `src/analyzers/project-analyzer.ts` for workspace selection.
4. Inspect installer dispatch, runtime checks, service command validation and executable resolution. Test POSIX and Windows argument handling. Never concatenate untrusted manifest text into a shell command.
5. Test a temporary project with a local dependency. Verify setup, repeat setup, missing tools, disabled scripts when applicable and dry-run behavior. Document exactly which versions and platforms you tested.

```sh
npm run check:community
npm test -- tests/detectors tests/installers tests/integration/site.test.ts
npm run test:browser
```

A new ecosystem needs its own validation and lifecycle decisions. The shared Node table only describes standard Node commands.
