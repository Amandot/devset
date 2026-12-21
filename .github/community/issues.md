# Contribution backlog

These are local drafts. Search existing issues and PRs before publishing or starting work. IDs remain stable even when priorities change. The settings script uses the headings and fields below.

## DS-01 Document the two kinds of port conflicts with a worked example

Labels: documentation, good first issue

Show a frontend using Vite and a Nest backend that only uses Vite as a test dependency.

**Scope** — Extend docs/troubleshooting.md with the expected dry-run lines and a separate explicit duplicate case. Explain why killing an unrelated process would not help.

**Verification** — Compare against tests/integration/reliability.test.ts and run npm run check:community.

## DS-02 Add a PowerShell walkthrough for the Django example

Labels: documentation, windows, good first issue

New Windows users need a concrete example of a safe preview.

**Scope** — Use examples/django and show the project-root command, expected Python step, and how to identify a missing venv tool. Avoid recommending permanent execution-policy changes.

**Verification** — Run the documented preview on PowerShell and confirm no .venv was created.

## DS-03 Explain service dependencies with a minimal config

Labels: documentation, cli, good first issue

The README describes dependsOn without a copyable two-service example.

**Scope** — Include valid directories, names, healthPath, a timeout and one dependency in docs/development.md. Distinguish readiness from process startup.

**Verification** — Validate the example with ServiceRunner.loadConfig in a disposable directory.

## DS-04 Test .node-version precedence in the runtime check

Labels: testing, good first issue

A checkout can declare a Node version in more than one place.

**Scope** — Cover engines.node, .nvmrc and .node-version together and individually in temporary directories. Verify precedence against nodeRange in src/validators/node.ts.

**Verification** — Run npm test -- tests/integration and confirm the tests do not depend on the host Node version.

## DS-05 Test the Bun binary and text lockfiles together

Labels: testing, package-manager, good first issue

A migrating project can temporarily contain both Bun lockfile formats.

**Scope** — Create a fixture containing both files and assert the detector selects one manager with no conflict. Add a different manager as the negative case.

**Verification** — Run npm test -- tests/detectors without installing Bun.

## DS-06 Make simulator copy feedback accessible to screen readers

Labels: website, accessibility, good first issue

The clipboard action should provide a clear confirmation without moving keyboard focus.

**Scope** — Check the existing toast and fallback behavior in devset-site/app.js. Add an accessible announcement if missing and test the normal and fallback paths.

**Verification** — Run npm run test:browser and describe a keyboard-only pass.

## DS-07 Add a Linux troubleshooting example for missing Python venv

Labels: linux, documentation, good first issue

Some Linux installations ship the virtual environment module separately.

**Scope** — Show how to check Python and venv availability, where to find distribution-specific instructions and when to retry. Keep the advice independent of any one distro.

**Verification** — Check that all diagnostic commands are read-only and run npm run check:community.

## DS-08 Test mixed-case and scoped npm dependency names

Labels: testing, good first issue

Packages under an npm scope should be checked in the correct directory.

**Scope** — Add temporary project fixtures covering valid scoped dependencies, a missing package and a version mismatch. Do not depend on the network.

**Verification** — Run npm test -- tests/integration and verify fixture cleanup.

## DS-09 Add Next.js simulator parity for a real lockfile fixture

Labels: testing, website, help wanted

The Next.js simulation uses pnpm while the checked-in Next.js example has no pnpm lockfile.

**Scope** — Build a temporary pnpm fixture using the example manifest. Compare its plan with the Next.js simulator result, without modifying the example.

**Verification** — Run npm test -- tests/integration/site.test.ts and npm run test:browser.

## DS-10 Improve actionable errors for conflicting managers

Labels: cli, package-manager, help wanted

An ambiguous manager is easier to resolve when the message names the conflicting sources.

**Scope** — Show the relative component, declarations and lockfile names. Keep setup blocked and preserve all files.

**Verification** — Test a declared manager mismatch, two locks, and a valid single-manager control.

## DS-11 Cover symlink handling on macOS

Labels: macos, testing, help wanted

Contributor fixtures should verify the scanner respects symlink boundaries across platforms.

**Scope** — Add temporary symlink and cycle fixtures for both scanner APIs. Confirm files outside the test root never appear and skip only if links are unavailable.

**Verification** — Run npm test -- tests/scanner and share the macOS result.

## DS-12 Add a minimal FastAPI example

Labels: framework, help wanted

Show how a nonstandard ASGI variable name affects service discovery.

**Scope** — Provide a small example with a documented command and synthetic settings. Verify that the plan finds the module and variable without starting Python.

**Verification** — Run the focused analyzer tests and a dry run against the example.

## DS-13 Measure scan behavior in a nested workspace

Labels: performance, help wanted

The scanner benchmark currently measures many files at a similar depth.

**Scope** — Add an optional nested fixture with ignored directories. Report scanned counts and elapsed time separately and retain the original benchmark.

**Verification** — Run both variants three times on the same machine. Confirm temporary files are cleaned up.

## DS-14 Document Compose lifecycle and cleanup boundaries

Labels: documentation, help wanted

Users need to distinguish stopping containers from cleaning DevSet artifacts.

**Scope** — Use examples/fullstack-react-django to show Compose selection, preview, status and stop. Explain which resources persist without suggesting deletion of volumes.

**Verification** — Verify the preview from the example folder and check commands against src/cli/commands/compose.ts.

## DS-15 Design a read-only framework extension interface

Labels: enhancement, framework, help wanted

A small extension surface could let contributors add detectors independently.

**Scope** — Write a proposal covering inputs, evidence, precedence, compatibility, read-only behavior and a sample rule. Keep execution and automatic plugin loading out of scope.

**Verification** — Walk through one current framework and two ambiguous inputs with the proposed interface.
