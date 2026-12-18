import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';
import { resolveWithinRoot } from '../utils/filesystem.js';
import { nodeIssues } from './node.js';
import { compare, valid, satisfies, validRange } from '@renovatebot/pep440';
import fs from 'node:fs';
import path from 'node:path';
import { dirExists, fileExists, readFileSafe } from '../utils/filesystem.js';
import { runProcess } from '../utils/process.js';
import type { ProjectComponent } from '../types/project.js';

export interface VirtualEnvInfo {
  dir: string;
  pythonPath: string;
  venvName: string;
}

export interface DependencyCheckResult {
  satisfied: boolean;
  missing: string[];
  conflicts: string[];
  details: string;
}

export interface ParsedRequirement {
  name: string;
  normalizedName: string;
  spec?: string;
  raw: string;
}

export interface ComponentDependencyStatus {
  componentName: string;
  isInstalled: boolean;
  details: string;
  virtualEnv?: {
    exists: boolean;
    path?: string;
    pythonPath?: string;
  };
  missingDependencies?: string[];
  dependencyConflicts?: string[];
}

export function isRealExecutable(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    fs.accessSync(filePath, fs.constants.X_OK);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

export function normalizePackageName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

export function parseVersion(v: string): number[] {
  return v
    .split(/[.\-+]/)
    .map((part) => parseInt(part, 10))
    .filter((n) => !isNaN(n));
}

export function compareVersions(v1: string, v2: string) {
  if (!valid(v1) || !valid(v2)) throw new Error('Invalid Python package version');
  return compare(v1, v2);
}
export function checkSingleConstraint(installed: string, op: string, target: string) {
  return checkSpecifier(installed, op + target);
}
export function checkSpecifier(installed: string, spec?: string) {
  if (!spec?.trim()) return true;
  return Boolean(valid(installed) && validRange(spec) && satisfies(installed, spec));
}

export function parseRequirementsTxt(content: string): ParsedRequirement[] {
  const lines = content.split('\n');
  const reqs: ParsedRequirement[] = [];

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].trim();
    if (!line || line.startsWith('-')) continue;

    const match = line.match(/^([a-zA-Z0-9_\-\.]+)(?:\[[^\]]*\])?\s*([<>=!~].*)?$/);
    if (match) {
      const name = match[1];
      const spec = match[2]?.trim();
      reqs.push({
        name,
        normalizedName: normalizePackageName(name),
        spec,
        raw: line,
      });
    }
  }

  return reqs;
}

export function parsePyprojectToml(content: string): ParsedRequirement[] {
  const doc = parse(content) as {
    project?: { dependencies?: string[] };
    tool?: { poetry?: { dependencies?: Record<string, unknown> } };
  };
  return [
    ...parseRequirementsTxt(doc.project?.dependencies?.join('\n') || ''),
    ...fromTable(doc.tool?.poetry?.dependencies),
  ];
}
function fromTable(table?: Record<string, unknown>) {
  return Object.entries(table || {})
    .filter(([key]) => key !== 'python')
    .map(([name, v]) => ({
      name,
      normalizedName: normalizePackageName(name),
      raw: name,
      spec: typeof v === 'string' && v !== '*' ? v : undefined,
    }));
}
export function parsePipfile(content: string) {
  return fromTable(parse(content).packages as Record<string, unknown>);
}

export function parseDeclaredDependencies(
  componentDir: string,
  manifestFiles: string[] = []
): ParsedRequirement[] {
  const reqs: ParsedRequirement[] = [];
  const visited = new Set<string>();

  const reqFiles = manifestFiles.filter(
    (f) => f.toLowerCase().includes('requirement') && f.endsWith('.txt')
  );
  if (reqFiles.length === 0 && fileExists(path.join(componentDir, 'requirements.txt'))) {
    reqFiles.push('requirements.txt');
  }

  for (const file of reqFiles) {
    const full = resolveWithinRoot(componentDir, file);
    if (!full) continue;
    if (visited.has(full)) continue;
    visited.add(full);
    const content = readFileSafe(full);
    if (content) {
      for (const m of content.matchAll(/^\s*(?:-r|--requirement)\s+([^\s#]+)/gm))
        reqFiles.push(path.resolve(path.dirname(full), m[1]));
      reqs.push(...parseRequirementsTxt(content));
    }
  }

  if (reqs.length === 0) {
    const pyproject = path.join(componentDir, 'pyproject.toml');
    if (fileExists(pyproject)) {
      const content = readFileSafe(pyproject);
      if (content) {
        reqs.push(...parsePyprojectToml(content));
      }
    }
  }

  if (reqs.length === 0) {
    const pipfile = path.join(componentDir, 'Pipfile');
    if (fileExists(pipfile)) {
      const content = readFileSafe(pipfile);
      if (content) {
        reqs.push(...parsePipfile(content));
      }
    }
  }

  return reqs;
}

export class DependencyValidator {
  // Planning is offline. Never invoke Python or pip while scanning a repository.
  static inspectPython(dir: string, files: string[], venv = this.findVirtualEnv(dir)) {
    if (!venv) return { satisfied: false };
    const installed = this.getInstalledPackagesFromSitePackages(venv.dir);
    const reqs = parseDeclaredDependencies(dir, files);
    const text = readFileSafe(path.join(dir, 'requirements.txt')) || '';
    if (!text && fileExists(path.join(dir, 'pyproject.toml'))) {
      const doc = parse(readFileSafe(path.join(dir, 'pyproject.toml')) || '') as {
        project?: { name?: string };
      };
      if (!doc.project?.name || !installed[normalizePackageName(doc.project.name)])
        return { satisfied: false };
    }
    if (/^\s*(?:-e|--editable)|;| @ /m.test(text)) return { satisfied: false };
    return {
      satisfied:
        reqs.length > 0 &&
        reqs.every(
          (r) => installed[r.normalizedName] && checkSpecifier(installed[r.normalizedName], r.spec)
        ),
    };
  }

  /**
   * Detect existing .venv and venv directories.
   * Windows: Scripts/python.exe
   * Linux/macOS: bin/python
   */
  static findVirtualEnv(componentDir: string): VirtualEnvInfo | null {
    const isWin = process.platform === 'win32';
    const candidates = ['.venv', 'venv'];

    for (const candidate of candidates) {
      const venvDir = path.resolve(componentDir, candidate);
      if (!dirExists(venvDir)) continue;

      const binCandidates = isWin
        ? [
            path.join(venvDir, 'Scripts', 'python.exe'),
            path.join(venvDir, 'Scripts', 'python'),
            path.join(venvDir, 'bin', 'python'),
            path.join(venvDir, 'bin', 'python3'),
          ]
        : [
            path.join(venvDir, 'bin', 'python'),
            path.join(venvDir, 'bin', 'python3'),
            path.join(venvDir, 'Scripts', 'python.exe'),
            path.join(venvDir, 'Scripts', 'python'),
          ];

      for (const bin of binCandidates) {
        if (isRealExecutable(bin)) {
          return {
            dir: venvDir,
            pythonPath: bin,
            venvName: candidate,
          };
        }
      }
    }

    return null;
  }

  /**
   * Inspect site-packages on filesystem directly
   */
  static getInstalledPackagesFromSitePackages(venvDir: string): Record<string, string> {
    const dists: Record<string, string> = {};
    const searchDirs: string[] = [
      path.join(venvDir, 'Lib', 'site-packages'),
      path.join(venvDir, 'lib', 'site-packages'),
    ];

    const libDir = path.join(venvDir, 'lib');
    if (dirExists(libDir)) {
      try {
        const entries = fs.readdirSync(libDir);
        for (const ent of entries) {
          if (ent.startsWith('python')) {
            searchDirs.push(path.join(libDir, ent, 'site-packages'));
          }
        }
      } catch {}
    }

    for (const siteDir of searchDirs) {
      if (!dirExists(siteDir)) continue;
      try {
        const entries = fs.readdirSync(siteDir);
        for (const ent of entries) {
          if (ent.endsWith('.dist-info') || ent.endsWith('.egg-info')) {
            const base = ent.replace(/\.(dist|egg)-info$/, '');
            const match = base.match(/^(.+?)-([0-9a-zA-Z.\-_+]+)$/);
            if (match) {
              const rawName = match[1];
              const version = match[2];
              dists[normalizePackageName(rawName)] = version;
            }
          }
        }
      } catch {}
    }

    return dists;
  }

  /**
   * Query installed distributions from Python using standard library importlib.metadata
   */
  static async getInstalledPackagesFromPython(
    pythonBin: string
  ): Promise<Record<string, string> | null> {
    if (!isRealExecutable(pythonBin)) {
      return null;
    }

    const script =
      'import json, sys\n' +
      'try:\n' +
      '    import importlib.metadata as md\n' +
      "    d = {dist.metadata['Name'].lower().replace('_', '-').replace('.', '-'): dist.version for dist in md.distributions() if dist.metadata and 'Name' in dist.metadata}\n" +
      '    print(json.dumps(d))\n' +
      'except Exception:\n' +
      '    try:\n' +
      '        import pkg_resources\n' +
      "        d = {dist.key.lower().replace('_', '-').replace('.', '-'): dist.version for dist in pkg_resources.working_set}\n" +
      '        print(json.dumps(d))\n' +
      '    except Exception:\n' +
      '        print(json.dumps({}))';

    try {
      const res = await runProcess(pythonBin, ['-c', script], { timeoutMs: 5000 });
      if (res.success && res.stdout.trim()) {
        return JSON.parse(res.stdout.trim());
      }
    } catch {}
    return null;
  }

  /**
   * Check pip dry-run functionality
   */
  static async checkPipDryRun(
    pythonBin: string,
    reqPath: string,
    componentDir: string
  ): Promise<{
    success: boolean;
    allSatisfied: boolean;
    wouldInstall: string[];
    error?: string;
    hasConflict: boolean;
  }> {
    if (!isRealExecutable(pythonBin)) {
      return { success: false, allSatisfied: false, wouldInstall: [], hasConflict: false };
    }

    const report = await runProcess(
      pythonBin,
      ['-m', 'pip', 'install', '--dry-run', '--no-deps', '--report', '-', '--quiet', '-r', reqPath],
      { cwd: componentDir, timeoutMs: 60000 }
    );
    const failure = { success: false, allSatisfied: false, wouldInstall: [], hasConflict: false };
    if (!report.success)
      return {
        ...failure,
        error: report.stderr || 'pip resolution failed',
        hasConflict: /conflict|ResolutionImpossible/i.test(report.stderr),
      };
    try {
      type Item = {
        metadata: { name: string; version: string };
        is_direct?: boolean;
        download_info?: { url?: string; dir_info?: { editable?: boolean } };
      };
      const items: Item[] = JSON.parse(report.stdout).install;
      const pending: string[] = [];
      // pip can report even an installed editable project as a candidate. Verify its metadata.
      for (const item of items) {
        const { name, version } = item.metadata;
        if (item.is_direct) {
          const check = await runProcess(pythonBin, ['-m', 'pip', 'show', name], { cwd: componentDir });
          if (
            check.success &&
            check.stdout.split(/\r?\n/).includes('Version: ' + version) &&
            (!item.download_info?.dir_info?.editable ||
              editableMatches(item.download_info.url, check.stdout))
          )
            continue;
        }
        pending.push(name);
      }
      return { success: true, allSatisfied: !pending.length, wouldInstall: pending, hasConflict: false };
    } catch {
      return { ...failure, error: 'Invalid pip report. Check that pip supports --report.' };
    }
  }

  static async checkPipCheck(pythonBin: string, componentDir: string): Promise<string[]> {
    if (!isRealExecutable(pythonBin)) {
      return [];
    }

    try {
      const res = await runProcess(pythonBin, ['-m', 'pip', 'check'], {
        cwd: componentDir,
        timeoutMs: 5000,
      });
      if (!res.success) return (res.stdout || res.stderr || 'pip check failed').trim().split(/\r?\n/);
    } catch {
      return ['pip check failed'];
    }
    return [];
  }

  /**
   * Determine whether all declared dependencies in a Python component are satisfied
   */
  static async checkPythonDependencies(
    componentDir: string,
    manifestFiles: string[] = [],
    pythonBin?: string
  ): Promise<DependencyCheckResult> {
    const venv = pythonBin
      ? {
          dir: path.dirname(path.dirname(pythonBin)),
          pythonPath: pythonBin,
          venvName: path.basename(path.dirname(path.dirname(pythonBin))),
        }
      : this.findVirtualEnv(componentDir);

    if (!venv) {
      return {
        satisfied: false,
        missing: ['Virtual environment not found or incomplete'],
        conflicts: [],
        details: 'Python virtual environment (.venv or venv) not found or incomplete',
      };
    }

    const conflicts = await this.checkPipCheck(venv.pythonPath, componentDir);
    const req = path.join(componentDir, 'requirements.txt');
    let missing: string[] = [];
    if (fileExists(req)) {
      const report = await this.checkPipDryRun(venv.pythonPath, req, componentDir);
      if (!report.success) conflicts.push(report.error || 'Could not verify requirements');
      missing = report.wouldInstall;
    } else {
      const packages = await this.getInstalledPackagesFromPython(venv.pythonPath);
      if (!packages) conflicts.push('Could not inspect installed packages');
      const declared = parseDeclaredDependencies(componentDir, manifestFiles);
      missing = declared
        .filter(
          (r) => !packages?.[r.normalizedName] || !checkSpecifier(packages[r.normalizedName], r.spec)
        )
        .map((r) => r.name);
    }
    const satisfied = !missing.length && !conflicts.length;
    return {
      satisfied,
      missing,
      conflicts,
      details: satisfied ? 'Python checks passed' : [...missing, ...conflicts].join(', '),
    };
  }

  static validateComponent(component: ProjectComponent): ComponentDependencyStatus {
    const dir = component.absolutePath;
    if (component.primaryLanguage === 'python') {
      const venv = this.findVirtualEnv(dir);
      const ready = this.inspectPython(
        dir,
        component.manifestFiles.map((f) => path.basename(f)),
        venv
      ).satisfied;
      return {
        componentName: component.name,
        isInstalled: ready,
        details: ready ? 'Python metadata matches' : 'Verify Python dependencies',
        virtualEnv: { exists: !!venv, path: venv?.dir, pythonPath: venv?.pythonPath },
      };
    }
    const missing = component.manifestFiles.some((f) => f.endsWith('package.json'))
      ? nodeIssues(dir, component.workspaceRoot || dir, false, component.primaryPackageManager)
      : [];
    return {
      componentName: component.name,
      isInstalled: !missing.length,
      missingDependencies: missing,
      details: missing.join(', ') || 'No missing direct dependencies',
    };
  }

  static async validateComponentAsync(component: ProjectComponent): Promise<ComponentDependencyStatus> {
    const dir = component.absolutePath;

    if (component.primaryLanguage !== 'python') return this.validateComponent(component);
    const venv = this.findVirtualEnv(dir);
    if (!venv) {
      return {
        componentName: component.name,
        isInstalled: false,
        details: 'Python virtual environment (.venv or venv) not found or incomplete',
      };
    }

    const res = await this.checkPythonDependencies(dir, component.manifestFiles, venv.pythonPath);
    return {
      componentName: component.name,
      isInstalled: res.satisfied,
      details: res.details,
      virtualEnv: { exists: true, path: venv.dir, pythonPath: venv.pythonPath },
      missingDependencies: res.missing,
      dependencyConflicts: res.conflicts,
    };
  }
}

function editableMatches(url: string | undefined, output: string) {
  const location = output.match(/^Editable project location: (.+)$/m)?.[1]?.trim();
  if (!location) return false;
  return !url?.startsWith('file:') || path.relative(fileURLToPath(url), location) === '';
}
