# DevSet reliability work

This cross-reference uses the numbers from the initial 290-item review. Some items were feature proposals or overlapping observations. A range describes the area changed. It does not imply every individual scenario has been verified.

| Review items | Changes | Remaining limits |
|---|---|---|
| 1-5 | Real validation, error exit status, tracked cleanup, dry-run protection and configuration preservation | Old untracked environments are intentionally retained. |
| 6-18 | Invalid-path errors, visible limits, nested ignore files, manifest ancestor lookup and batched scanning | Filesystem calls within a batch are synchronous. The root component remains as a container for shared files. |
| 19-32 | Added language mappings, Spring Boot content checks, separate ecosystem tasks, revised library and service classification | Detection is heuristic. Python source sampling is bounded. A directory with multiple frameworks can still have an ambiguous primary framework. |
| 33-50 | Direct dependency versions, manifest fingerprints, lockfile conflicts, manager-specific startup, runtime ranges and validated manifests | Fingerprints start after a validated install. Setup verifies Yarn PnP after approval. Conventional startup scripts take precedence over named development scripts. |
| 51-74 | Exact installer dispatch, pip reports, standard Python packages, TOML parsing, requirement includes, explicit Conda prefix and manager-specific service commands | Offline version checks are conservative. Pip provides final resolution. Local editable paths are checked against pip reports. Custom build backends and package entry points still need project tests. |
| 75-88 | Local dependency ordering and cycle detection, root workspace installation, package manager inheritance, workspace globs, exclusions and component filtering | Installation ordering inside workspaces is delegated to the package manager. Root startup takes precedence over workspace scripts. There is no complete task graph for arbitrary monorepo tools. |
| 89-102 | Directory-specific template handling, exclusive file creation, validation of missing and blank keys | Templates in one directory share a destination. Additional required keys may need manual entry. Placeholder detection covers common values only. |
| 103-120 | Java runtime and common minimum version checks, platform wrapper choice, YAML parsing, Compose lifecycle commands and daemon diagnostics | Maven still runs clean install. Java builds can run on each invocation. Compose is started only on request and remains independent of run and clean. |
| 121-127 | Broader driver matching and clearer diagnostics | Optional loopback TCP checks do not authenticate or run migrations. |
| 128-150 | Process groups on POSIX, Windows process-tree handling, fail-fast runner, streaming lines, port checks, startup dependencies, bounded restart and config preservation | Windows termination is forced. HTTP readiness requires an explicit health path and port. The runner uses the current working directory. |
| 151-161 | Project-aware runtime checks, additional tools, Compose checks and failure status | Doctor does not fully verify every managed environment or distribution. |
| 162-182 | Simulation statuses, skipped steps, JSON setup, opt-in transient retries, progress history, explicit noninteractive flags and error status | Recovery recalculates the plan and retries unfinished installs. There is no transactional rollback. Some CLI presentation and option logic remains shared through global state. |
| 183-217 | Engine range, exports, smaller distribution, consumer smoke test, formatting, type checks and coverage tooling | Existing public library exports remain available. The execution engine accepts installer adapters and progress callbacks. Some analyzers still use static methods. |
| 218-245 | Added regression cases and an installed CLI smoke test including isolated Python setup | Platform jobs await CI. Chrome and a Windows scanner benchmark were checked separately. |
| 246-259 | Pull-request checks, shared release artifact, version guard, platform matrix, scoped GitHub package and size gate | Registry publishing and hosted workflows were not executed locally. |
| 260-277 | Updated support documentation and added runnable entry points to all four examples | The examples exercise setup and builds. They do not model deployed applications. |
| 278-290 | Simulator parity tests, copy fallback, storage guards, request cancellation and bounded history | The simulator remains illustrative. The external chat request sends only the current message. The browser test blocks external requests. Live webhook delivery remains unverified. |

## Local verification

Use npm run check for type checks, formatting, builds, Vitest and a packed consumer install. The smoke test uses a disposable project, including an isolated Python environment. npm run test:coverage measures the Vitest suite separately. Both commands require the ability to stop test subprocesses. The consumer install can use the registry. The smoke test disables the pip index.

## Windows results

The release check passed type checking, formatting, compilation, all 106 tests across 15 files and a fresh consumer install. Vitest reported 74.13% line coverage across the repository and 89.17% under src (4,587 of 5,144 lines). The separate browser and packed consumer runs do not contribute to these figures.

- Yarn Classic and Yarn 4 Plug'n'Play completed repeat setup and startup with a local package. Pipenv completed repeat setup. Earlier checks covered pnpm, Poetry and uv.
- Windows Bun 1.3.5 completed two setup runs and startup with a sibling directory dependency using the isolated linker.
- Chrome exercised desktop and mobile website behavior. External requests were blocked during tests.
- The scanner found all 10,000 temporary files on three passes in 1.69, 2.52 and 2.55 seconds. These local measurements vary with machine load.
- Earlier temporary copies of Django, React Vite, Next.js and React/Django completed repeat setup. Applicable frontend builds and Django checks passed.
- The Docker daemon was unavailable. Live Compose, Maven, Gradle and Conda tests are configured for hosted Linux CI. Hosted results, other operating systems and registry publication have not been verified here.
