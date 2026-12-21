# Changelog

All notable changes to **DevSet CLI** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Contributor guides, issue forms, offline repository settings previews and shared lockfile rules for the CLI and website.

### Changed
- Service detection distinguishes inferred framework ports from configured ports. A backend using Vite only as tooling no longer reserves the frontend port.

### Fixed
- **Install Script Safety (`--ignore-scripts`)**: Added global `--ignore-scripts` flag for `npm`, `yarn`, `pnpm`, and `bun`, added setup warnings for project `preinstall`/`install`/`postinstall` scripts, and clarified documentation/website copy.
- **Website Simulator Confirmation Guard**: Added `[hidden]` CSS rule and `awaitingConfirm` state guard so Yes/No buttons hide cleanly and cannot trigger duplicate or post-abort runs.
- **Accurate Run Command Hints**: Updated `addScriptToPackageJson` to write `"npx devset run"` and only print `npm run dev:all` when `dev:all` exists in `package.json`.
- **System Python Protection**: Removed system Python fallbacks in `PythonInstaller` so `pip` never installs outside a detected `.venv`/`venv` virtual environment, and preferred `python3` first on POSIX.

## [1.0.0] - 2026-11-01

### Added
- **Local Rule-Based Detection Engine**: Zero-AI, scoring-based technology analyzer.
- **Languages Supported**: JavaScript, TypeScript, Python, Java, Rust, Go, PHP, Ruby, C#/.NET, Dart.
- **Frameworks Supported**: React, Next.js, Vite, Vue, Svelte, Angular, Express, NestJS, Fastify, Django, Flask, FastAPI, Streamlit, Spring Boot.
- **Package Managers**: npm, yarn, pnpm, bun, pip, poetry, pipenv, uv, conda, maven, gradle.
- **Conflict Detection**: Identification and warning for multiple conflicting lockfiles in the same component.
- **Deterministic Installations**: Prefers `npm ci`, `yarn install --frozen-lockfile`, `pnpm install --frozen-lockfile`, and `bun install --frozen-lockfile`.
- **Python Virtualenv Automation**: Automatic `.venv` creation on Windows, macOS, and Linux with isolated dependency installation.
- **Multi-Service Concurrent Runner**: `devset run` concurrent process manager with colored logs, automatic URL/port detection, and graceful Ctrl+C teardown.
- **System Doctor**: `devset doctor` diagnostics for installed runtimes and tools.
- **Safe Environment Handling**: Detection of `.env.example` templates and missing variables without exposing secrets.
- **Dry-Run Capability**: `--dry-run` simulation mode across all setup actions.
- **Full Test Suite**: 20 unit and integration tests covering all subsystems.
