import path from 'node:path';
import { parse } from 'smol-toml';
import { fileExists, readFileSafe } from '../utils/filesystem.js';
import { checkSpecifier } from './dependency-validator.js';
import semver from 'semver';
import { RuntimeValidator } from './runtime-validator.js';
import { DependencyValidator } from './dependency-validator.js';
import { EnvironmentValidator } from './environment-validator.js';
import { EnvironmentDetector } from '../detectors/environment-detector.js';
import { scanDirectoryAsync } from '../scanner/file-scanner.js';
import { manifest, nodeRange, nodeIssues, markInstalled, verifyPnp } from './node.js';
import { checkToolInstalled, runProcess } from '../utils/process.js';
import type { SetupPlan } from '../types/setup-plan.js';

export async function verifyRuntime(name: string, plan: SetupPlan) {
  const tool = name === 'Node.js' ? 'node' : name.toLowerCase();
  const result =
    name === 'Python'
      ? await RuntimeValidator.checkPython()
      : await checkToolInstalled(tool, [tool === 'java' ? '-version' : '--version']);
  if (!result.installed) throw new Error('Install ' + name + ' and ensure it is on PATH');
  for (const c of plan.components || []) {
    const pm = manifest(c.absolutePath)?.packageManager?.split('@');
    let range = tool === 'node' ? nodeRange(c.absolutePath) : pm?.[0] === tool ? pm[1] : undefined;
    if (tool === 'python' && c.primaryLanguage === 'python') {
      const text = readFileSafe(path.join(c.absolutePath, 'pyproject.toml'));
      const required = text
        ? (parse(text) as { project?: { 'requires-python'?: string } }).project?.['requires-python']
        : undefined;
      if (required && !checkSpecifier(result.version?.match(/\d+\.\d+(?:\.\d+)?/)?.[0] || '', required))
        throw new Error(c.name + ' requires Python ' + required);
    }
    if (tool === 'java' && c.primaryLanguage === 'java') {
      const pom = readFileSafe(path.join(c.absolutePath, 'pom.xml')) || '';
      const gradle =
        readFileSafe(path.join(c.absolutePath, 'build.gradle')) ||
        readFileSafe(path.join(c.absolutePath, 'build.gradle.kts')) ||
        '';
      const minimum =
        pom
          .replace(/<!--[\s\S]*?-->/g, '')
          .match(/<(?:java\.version|maven\.compiler\.(?:release|source))>\s*(?:1\.)?(\d+)/)?.[1] ||
        gradle.match(/JavaLanguageVersion\.of\(\s*(\d+)\s*\)/)?.[1] ||
        gradle.match(
          /^\s*(?:java\.)?sourceCompatibility\s*=?\s*(?:JavaVersion\.VERSION_|["']?)(?:1[._])?(\d+)/m
        )?.[1];
      if (minimum) range = '>=' + minimum;
    }
    if (
      range &&
      semver.validRange(range) &&
      !semver.satisfies(
        semver.coerce(
          tool === 'java'
            ? (result.version || '').replace(/\b1\.([5-8])\./, '$1.')
            : result.version || ''
        )?.version || '',
        range
      )
    )
      throw new Error(c.name + ' requires ' + name + ' ' + range + ', found ' + result.version);
  }
}

export async function validateSetup(plan: SetupPlan) {
  const issues: string[] = [];
  if (plan.environmentSummary.exampleFiles.length) {
    const scan = await scanDirectoryAsync(plan.projectRoot, { includeExamples: true });
    for (const template of plan.environmentSummary.exampleFiles) {
      if (!scan.files.some((f) => f.relativePath === template))
        issues.push('Could not recheck ' + template);
      const folder = path.join(plan.projectRoot, path.dirname(template));
      if (
        !['.env', '.env.local', '.env.development'].some((name) => fileExists(path.join(folder, name)))
      )
        issues.push('Missing .env for ' + template);
    }
    const env = EnvironmentDetector.detect(
      plan.projectRoot,
      scan.files.filter(
        (f) =>
          plan.environmentSummary.exampleFiles.includes(f.relativePath) || f.fileName.startsWith('.env')
      )
    );
    const result = EnvironmentValidator.validate(env);
    if (!result.isReady) issues.push(result.recommendation);
  }
  const nodes: string[] = [];
  for (const c of plan.components || []) {
    const dir = c.absolutePath;
    const manager = c.primaryPackageManager;
    if (manager && ['npm', 'pnpm', 'yarn', 'bun'].includes(manager)) {
      const missing = nodeIssues(dir, c.workspaceRoot || dir, true, manager);
      if (manager === 'yarn') missing.push(...(await verifyPnp(dir, c.workspaceRoot || dir)));
      if (missing.length) issues.push(c.name + ' missing or incompatible: ' + missing.join(', '));
      nodes.push(dir);
    } else if (manager === 'pip' || (c.virtualEnv && !manager && c.manifestFiles.length)) {
      const venv = DependencyValidator.findVirtualEnv(dir);
      if (!venv) {
        issues.push(c.name + ' has no Python environment');
        continue;
      }
      const check = await runProcess(venv.pythonPath, ['-m', 'pip', 'check'], { cwd: dir });
      if (!check.success) issues.push(c.name + ' pip check failed: ' + (check.stdout || check.stderr));
      if (manager === 'pip') {
        if (c.installCommand?.endsWith(' .')) {
          const text = readFileSafe(path.join(dir, 'pyproject.toml')) || '';
          const name = (parse(text) as { project?: { name?: string } }).project?.name;
          if (
            name &&
            !(await runProcess(venv.pythonPath, ['-m', 'pip', 'show', name], { cwd: dir })).success
          )
            issues.push('Missing local package ' + name);
        } else {
          const report = await DependencyValidator.checkPipDryRun(
            venv.pythonPath,
            'requirements.txt',
            dir
          );
          if (!report.success || !report.allSatisfied)
            issues.push(
              'Check requirements in ' + c.name + ' ' + (report.error || report.wouldInstall.join(', '))
            );
        }
      }
    } else if (manager && ['pipenv', 'uv', 'poetry', 'conda'].includes(manager)) {
      const check = await runProcess(
        manager,
        ['run', ...(manager === 'conda' ? ['--prefix', '.devset/conda'] : []), 'python', '--version'],
        { cwd: dir }
      );
      if (!check.success) issues.push('Unable to start Python via ' + manager);
    }
  }
  if (issues.length) throw new Error(issues.join('\n'));
  if (plan.steps.some((s) => s.category === 'dependency-install'))
    for (const dir of nodes) markInstalled(dir);
}
