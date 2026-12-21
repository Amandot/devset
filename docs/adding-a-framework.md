# Adding framework detection

Try following the existing Vite rule before adding a new one.

1. Search `FRAMEWORK_RULES` in `src/detectors/rules.ts` and read `src/detectors/framework-detector.ts`. Identify independent evidence such as a config filename and a declared dependency. Avoid guessing from a directory name.
2. In `tests/detectors/detectors.test.ts`, create a temporary fixture with a real minimal manifest. Add a negative fixture with a similar name, and an ambiguous case with only weak evidence.
3. Add a unique rule ID, display name, evidence descriptions and scores. Set the minimum and confirmation thresholds so a weak signal alone stays below confirmation. Check reported evidence and competing frameworks.
4. For service discovery, inspect `src/analyzers/dependency-analyzer.ts`. Test the actual startup script. A Nest service with Vite installed as tooling must not reserve port 5173.
5. Check how `src/analyzers/project-analyzer.ts` combines components. Detection alone does not add an installer. Document the precise support level in [supported technologies](supported-technologies.md).

```sh
npm test -- tests/detectors tests/analyzers
npm run build
node dist/cli.js analyze examples/react-vite --include-examples --json
```

Review the JSON for the matched framework and the reason for each signal. Use a synthetic local example of your new framework for the same check.
