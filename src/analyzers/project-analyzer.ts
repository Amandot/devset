import { orderPackages } from './workspaces.js';
import picomatch from 'picomatch';
import { manifest, nodeIssues } from '../validators/node.js';
import path from 'node:path';
import { scanDirectoryAsync, type ScannerOptions } from '../scanner/file-scanner.js';
import { DirectoryScanner } from '../scanner/directory-scanner.js';
import { LanguageDetector } from '../detectors/language-detector.js';
import { FrameworkDetector } from '../detectors/framework-detector.js';
import { PackageManagerDetector } from '../detectors/package-manager-detector.js';
import { DatabaseDetector } from '../detectors/database-detector.js';
import { DockerDetector } from '../detectors/docker-detector.js';
import { EnvironmentDetector } from '../detectors/environment-detector.js';
import { DependencyAnalyzer } from './dependency-analyzer.js';
import { StructureAnalyzer } from './structure-analyzer.js';
import { DependencyValidator } from '../validators/dependency-validator.js';
import type { ProjectAnalysis, ProjectComponent, DetectedTechnology } from '../types/project.js';

export class ProjectAnalyzer {
  static async analyze(rootDir: string, options: ScannerOptions = {}): Promise<ProjectAnalysis> {
    rootDir = path.resolve(rootDir);
    const startTime = Date.now();
    const scanResult = await scanDirectoryAsync(rootDir, options);
    const projectName = path.basename(path.resolve(rootDir));

    const monorepoConfig = DirectoryScanner.detectMonorepo(rootDir, scanResult.files);
    const discoveredComps = DirectoryScanner.discoverComponents(rootDir, scanResult.files);

    const components: ProjectComponent[] = [];
    const allTechsMap = new Map<string, DetectedTechnology>();
    const errors = [...scanResult.warnings];
    if (scanResult.truncated) errors.push('Incomplete scan. Increase --max-depth or --max-files.');
    const warnings: string[] = [];
    const patterns = monorepoConfig.workspacePatterns || [];
    const includes = patterns.filter((p) => !p.startsWith('!'));
    const excludes = patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
    const workspace = (dir: string) =>
      dir !== '.' &&
      includes.some((p) => picomatch.isMatch(dir, p)) &&
      !excludes.some((p) => picomatch.isMatch(dir, p));
    const nodeNames = new Set([
      'package.json',
      'pnpm-workspace.yaml',
      'package-lock.json',
      'yarn.lock',
      'pnpm-lock.yaml',
      'bun.lock',
      'bun.lockb',
      '.yarnrc',
      '.yarnrc.yml',
      'bunfig.toml',
    ]);
    const pyNames = new Set([
      'pyproject.toml',
      'requirements.txt',
      'Pipfile',
      'Pipfile.lock',
      'uv.lock',
      'poetry.lock',
      'manage.py',
      'environment.yml',
      'environment.yaml',
    ]);
    const javaNames = new Set([
      'pom.xml',
      'build.gradle',
      'build.gradle.kts',
      'gradlew',
      'gradlew.bat',
      'mvnw',
      'mvnw.cmd',
    ]);

    const unsupportedEcosystems: string[] = [];

    for (const comp of discoveredComps) {
      const local = comp.files.filter((f) => f.directory === comp.relativePath);
      const groups = [nodeNames, pyNames, javaNames].filter((group) =>
        local.some((f) => group.has(f.fileName))
      );
      const pkg = manifest(comp.absolutePath);
      for (const group of groups.length ? groups : [undefined]) {
        const node = group === nodeNames;
        const python = group === pyNames;
        const member = node && workspace(comp.relativePath);
        if (node && !pkg && !local.some((f) => f.fileName === 'pnpm-workspace.yaml'))
          errors.push('Missing package.json in ' + comp.relativePath);
        const prefix = groups.length > 1 ? '-' + (node ? 'node' : python ? 'python' : 'java') : '';

        const compDir = comp.absolutePath;
        const langResult = LanguageDetector.detect(compDir, comp.files);
        const fwResult = FrameworkDetector.detect(compDir, comp.files);
        if (groups.length > 1) {
          fwResult.technologies = fwResult.technologies.filter((f) => {
            if (f.name === 'Spring Boot') return group === javaNames;
            if (['Django', 'FastAPI', 'Flask', 'Streamlit'].includes(f.name)) return python;
            return node;
          });
          fwResult.primary = fwResult.technologies[0]?.name;
        }
        const pmResult = PackageManagerDetector.detect(
          compDir,
          local.filter((f) => group?.has(f.fileName))
        );
        if (node) langResult.primary = langResult.primary === 'typescript' ? 'typescript' : 'javascript';
        if (python) langResult.primary = 'python';
        if (group === javaNames) langResult.primary = 'java';
        if (member) {
          const owner = components.find(
            (c) =>
              c.path === '.' && ['npm', 'pnpm', 'yarn', 'bun'].includes(c.primaryPackageManager || '')
          );
          if (owner) {
            if (pmResult.lockfiles.length && pmResult.primary !== owner.primaryPackageManager)
              errors.push('Workspace lockfile conflicts with root in ' + comp.relativePath);
            pmResult.primary = owner.primaryPackageManager;
            pmResult.installCommand = undefined;
          } else errors.push('Missing workspace package manager at root');
        }

        const dbResult = DatabaseDetector.detect(compDir, comp.files);
        const envResult = EnvironmentDetector.detect(compDir, comp.files);

        // Report lockfile conflicts
        if (pmResult.hasConflict && pmResult.conflictingManagers) {
          errors.push(
            `Conflicting lockfiles detected in [${comp.relativePath}]: ${pmResult.conflictingManagers.join(' and ')}. Please standardize on one package manager.`
          );
        }

        // Record unsupported ecosystems
        const unsupportedList = ['rust', 'go', 'php', 'ruby', 'c#', 'dart', 'elixir', 'swift'];
        for (const lang of langResult.technologies) {
          const lowerName = lang.name.toLowerCase();
          for (const unsupp of unsupportedList) {
            if (lowerName.includes(unsupp) && !unsupportedEcosystems.includes(lang.name)) {
              unsupportedEcosystems.push(lang.name);
            }
          }
        }

        // Collect services / dev scripts
        let runCommands = node
          ? DependencyAnalyzer.analyzeNodeComponent(compDir, comp.name, comp.relativePath).runServices
          : [];

        if (python) {
          const pyServices = DependencyAnalyzer.analyzePythonComponent(
            compDir,
            comp.name,
            comp.relativePath,
            comp.files
          );
          runCommands = [...runCommands, ...pyServices];
        }

        if (node) for (const svc of runCommands) svc.command = pmResult.primary || 'npm';
        if (python && ['poetry', 'pipenv', 'uv', 'conda'].includes(pmResult.primary || '')) {
          for (const svc of runCommands) {
            svc.args = [
              'run',
              ...(pmResult.primary === 'conda' ? ['--prefix', '.devset/conda'] : []),
              svc.command,
              ...(svc.args || []),
            ];
            svc.command = pmResult.primary!;
          }
        }
        for (const svc of runCommands) svc.name += prefix;
        // Determine component type
        let resolvedType = comp.suggestedType;
        if (resolvedType === 'root' && discoveredComps.length > 1) {
          resolvedType = 'root';
        } else if (resolvedType === 'root' || resolvedType === 'service') {
          if (
            fwResult.primary &&
            ['React', 'Next.js', 'Vue.js', 'Vite', 'Svelte', 'Angular'].includes(fwResult.primary)
          ) {
            resolvedType = 'frontend';
          } else if (
            langResult.primary === 'python' ||
            (fwResult.primary &&
              ['Django', 'Flask', 'FastAPI', 'Express', 'NestJS'].includes(fwResult.primary))
          ) {
            resolvedType = 'backend';
          }
        }

        if (groups.length > 1 && python) resolvedType = 'backend';
        const manifestFiles = local
          .filter((f) => !group || group.has(f.fileName))
          .filter((f) =>
            [
              'package.json',
              'requirements.txt',
              'pyproject.toml',
              'Pipfile',
              'pom.xml',
              'build.gradle',
              'build.gradle.kts',
              'environment.yml',
              'environment.yaml',
              'Cargo.toml',
            ].includes(f.fileName)
          )
          .map((f) => f.relativePath);

        let virtualEnv: ProjectComponent['virtualEnv'];
        let dependenciesInstalled = false;

        if (python) {
          const venv = DependencyValidator.findVirtualEnv(compDir);
          virtualEnv = venv
            ? { exists: true, path: venv.dir, pythonPath: venv.pythonPath }
            : { exists: false };

          const depCheck = DependencyValidator.inspectPython(
            compDir,
            comp.files.map((f) => f.fileName),
            venv
          );

          dependenciesInstalled = depCheck.satisfied && pmResult.primary === 'pip';
        } else if (node) {
          const issues = nodeIssues(compDir, member ? rootDir : compDir, false, pmResult.primary);
          dependenciesInstalled = issues.length === 0 && Boolean(pkg || member);
          if (member && !dependenciesInstalled) {
            const owner = components.find(
              (c) => c.path === '.' && c.primaryPackageManager === pmResult.primary
            );
            if (owner) owner.dependenciesInstalled = false;
          }
        }
        const componentObj: ProjectComponent = {
          id: (comp.relativePath === '.' ? 'root' : comp.relativePath) + prefix,
          hasBuild: Boolean(pkg?.scripts?.build),
          workspaceRoot: member ? rootDir : undefined,
          name: comp.name,
          path: comp.relativePath,
          absolutePath: comp.absolutePath,
          type: resolvedType,
          languages: langResult.technologies,
          frameworks: fwResult.technologies,
          packageManagers: pmResult.technologies,
          databases: dbResult.technologies,
          primaryPackageManager: pmResult.primary,
          primaryLanguage: langResult.primary,
          primaryFramework: fwResult.primary,
          installCommand: pmResult.installCommand,
          runCommands,
          manifestFiles,
          lockfiles: pmResult.lockfiles,
          envFiles: {
            existing: envResult.existingEnvFiles,
            examples: envResult.exampleEnvFiles,
            missingVariables: envResult.missingVariables,
          },
          virtualEnv,
          dependenciesInstalled,
        };

        components.push(componentObj);

        // Aggregate global technologies
        for (const t of [
          ...langResult.technologies,
          ...fwResult.technologies,
          ...pmResult.technologies,
          ...dbResult.technologies,
        ]) {
          const key = `${t.category}:${t.name}`;
          if (!allTechsMap.has(key) || allTechsMap.get(key)!.score < t.score) {
            allTechsMap.set(key, t);
          }
        }
      }
    }
    if (
      patterns.length &&
      components.some(
        (c) =>
          c.path === '.' && c.runCommands.some((s) => ['npm', 'pnpm', 'yarn', 'bun'].includes(s.command))
      )
    ) {
      for (const c of components) if (c.workspaceRoot) c.runCommands = [];
    }
    const ordered = orderPackages(components, errors);
    components.splice(0, components.length, ...ordered);
    warnings.push(...errors);
    // Root environment and Docker analysis
    if (options.filter) {
      const selected = components.filter(
        (c) => c.name === options.filter || c.path === options.filter || c.id === options.filter
      );
      if (!selected.length) throw new Error('Unknown component ' + options.filter);
      const keep = new Set(selected);
      for (const c of keep) {
        for (const other of components) {
          if (
            (c.workspaceRoot === other.absolutePath &&
              c.primaryPackageManager === other.primaryPackageManager) ||
            (c.localDependencies?.includes(other.path) && other.primaryPackageManager)
          )
            keep.add(other);
        }
      }
      components.splice(0, components.length, ...components.filter((c) => keep.has(c)));
    }
    const selectedFiles = options.filter
      ? discoveredComps
          .filter((d) => components.some((c) => c.path === d.relativePath))
          .flatMap((d) => d.files)
      : scanResult.files;
    const rootEnv = EnvironmentDetector.detect(rootDir, selectedFiles);
    const dockerAnalysis = await DockerDetector.detect(rootDir, selectedFiles);

    const { projectType, primaryFrontend, primaryBackend } = StructureAnalyzer.classifyProject(
      components,
      monorepoConfig
    );

    return {
      projectRoot: rootDir,
      projectName,
      projectType,
      components,
      primaryFrontend,
      primaryBackend,
      technologies: Array.from(allTechsMap.values()),
      environment: rootEnv,
      docker: dockerAnalysis,
      warnings,
      errors,
      unsupportedEcosystems,
      stats: {
        scannedFiles: scanResult.totalFiles,
        scannedDirectories: scanResult.totalDirectories,
        scanDurationMs: Date.now() - startTime,
      },
    };
  }
}
