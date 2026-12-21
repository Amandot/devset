# DevSet architecture

The CLI and ESM library share the same analyzer, plan generator and execution engine.

1. The scanner walks a bounded directory tree, checks ignore rules and associates each file with its nearest component.
2. Detection rules collect weighted evidence. The analyzer separates installation tasks for different ecosystems in one folder and assigns shared workspace installations to the root.
3. Planning creates runtime checks, local environment copies, isolated Python environments, installation commands and a validation step. Analysis and preview use local files.
4. Execution checks required tools, runs installers, checks dependency state and records generated artifacts. Setup returns a failing status when a required check fails.
5. The service runner uses saved configuration or discovery, checks declared ports or configured HTTP health paths and streams prefixed output. On Windows it uses taskkill for process trees. On POSIX it signals process groups.

## Shared install rules

The detector reads src/detectors/node-install.json. The browser uses a generated projection of the same data. Run npm run sync:site after editing that table. Yarn modern mode and the Windows Bun directory workaround depend on local project evidence and stay in the CLI. The website illustrates conventional commands without running a package manager.

## Library

Import ProjectAnalyzer, PlanGenerator and ExecutionEngine from devset. Use ProjectAnalyzer.analyze(directory), PlanGenerator.generate(analysis) and executePlan(plan, options) on an ExecutionEngine instance. Review plan.errors before execution. Explicitly set dryRun for preview. The CLI renders progress. Library callers can supply onStep and onOutput callbacks, enable verbose output and pass an AbortSignal as signal. Pass a list of installer adapters to the ExecutionEngine constructor to replace its defaults. Lower-level exports are retained for compatibility and may evolve.
