import { unfinishedInstalls } from '../utils/artifacts.js';
import path from 'node:path';
import type { ProjectAnalysis, ComponentService } from '../types/project.js';
import type { SetupPlan, SetupStep } from '../types/setup-plan.js';
import { DependencyValidator } from '../validators/dependency-validator.js';
import { nodeIssues } from '../validators/node.js';

export class PlanGenerator {
  static generate(analysis: ProjectAnalysis, options: { docker?: boolean } = {}): SetupPlan {
    const actionableSteps: SetupStep[] = [];

    const runCommands: ComponentService[] = [];
    for (const comp of analysis.components)
      for (const svc of comp.runCommands) {
        let name = svc.name;
        let suffix = 2;
        while (runCommands.some((s) => s.name === name)) name = svc.name + '-' + suffix++;
        runCommands.push({ ...svc, name });
      }
    const seen = new Set<string>();
    for (const template of analysis.environment.exampleEnvFiles) {
      const directory = path.posix.dirname(template);
      if (
        seen.has(directory) ||
        analysis.environment.existingEnvFiles.some(
          (file) =>
            path.posix.dirname(file) === directory &&
            ['.env', '.env.local', '.env.development'].includes(path.posix.basename(file))
        )
      )
        continue;
      seen.add(directory);
      actionableSteps.push({
        id: 'env-' + directory,
        order: 0,
        category: 'environment',
        template,
        directory,
        title: 'Create ' + path.posix.join(directory, '.env'),
        description: 'Copy ' + template,
        isOptional: false,
        status: 'pending',
      });
    }
    // 2. Virtual environment creation for Python components
    for (const comp of analysis.components) {
      if (
        comp.primaryLanguage === 'python' &&
        (comp.primaryPackageManager === 'pip' || !comp.primaryPackageManager) &&
        comp.manifestFiles.length
      ) {
        const compAbsDir = comp.absolutePath || path.resolve(analysis.projectRoot, comp.path);
        const hasVenv =
          comp.virtualEnv?.exists ?? DependencyValidator.findVirtualEnv(compAbsDir) !== null;
        if (!hasVenv) {
          actionableSteps.push({
            id: `venv-${comp.id}`,
            order: 0,
            category: 'virtual-environment',
            title: `Create Python virtual environment (.venv) for ${comp.name}`,
            description: `Create an isolated Python environment in ${comp.path}/.venv`,
            componentName: comp.name,
            directory: comp.path,
            command: 'python -m venv .venv',
            runtimeRequired: { name: 'Python' },
            isOptional: false,
            status: 'pending',
          });
        }
      }
    }

    const pending = unfinishedInstalls(analysis.projectRoot);
    for (const comp of analysis.components) {
      if (comp.installCommand) {
        let isInstalled = comp.dependenciesInstalled;
        if (isInstalled === undefined) {
          const compAbsDir = comp.absolutePath || path.resolve(analysis.projectRoot, comp.path);
          if (
            comp.primaryLanguage === 'python' &&
            (comp.primaryPackageManager === 'pip' || !comp.primaryPackageManager) &&
            comp.manifestFiles.length
          ) {
            const status = DependencyValidator.validateComponent(comp);
            isInstalled = status.isInstalled;
          } else if (comp.manifestFiles.some((m) => m.endsWith('package.json'))) {
            isInstalled =
              nodeIssues(compAbsDir, comp.workspaceRoot || compAbsDir, false, comp.primaryPackageManager)
                .length === 0;
          } else {
            isInstalled = false;
          }
        }

        if (!isInstalled || pending.has('install-' + comp.id)) {
          actionableSteps.push({
            id: `install-${comp.id}`,
            order: 0,
            category: 'dependency-install',
            title: `Install ${comp.name} dependencies (${comp.primaryPackageManager || 'package manager'})`,
            description: `Run: ${comp.installCommand} in ${comp.path}`,
            componentName: comp.name,
            directory: comp.path,
            command: comp.installCommand,
            executable: comp.installCommand.split(' ')[0],
            args: comp.installCommand.split(' ').slice(1),
            isOptional: false,
            status: 'pending',
          });
        }
      }
    }

    if (options.docker)
      for (const file of analysis.docker.composeFiles) {
        const args = ['compose', '-f', file, 'up', '-d', '--wait'];
        actionableSteps.push({
          id: 'compose-' + file,
          order: 0,
          category: 'dependency-install',
          directory: '.',
          title: 'Start ' + file,
          description: 'Start Compose services',
          executable: 'docker',
          command: 'docker ' + args.join(' '),
          args,
          isOptional: false,
          status: 'pending',
        });
      }
    const steps: SetupStep[] = [];
    let order = 1;
    const neededRuntimes = new Set<string>();
    for (const c of analysis.components) {
      const manager = c.primaryPackageManager;
      if (manager && ['npm', 'pnpm', 'yarn', 'bun'].includes(manager)) neededRuntimes.add('Node.js');
      if (c.primaryLanguage === 'python' && c.manifestFiles.length && (!manager || manager === 'pip'))
        neededRuntimes.add('Python');
      if (manager === 'maven' || manager === 'gradle') neededRuntimes.add('Java');
      const tool = c.installCommand?.split(' ')[0];
      if (
        tool &&
        ['npm', 'yarn', 'pnpm', 'bun', 'mvn', 'gradle', 'pipenv', 'poetry', 'uv', 'conda'].includes(tool)
      )
        neededRuntimes.add(tool);
    }
    if (options.docker && analysis.docker.hasCompose) neededRuntimes.add('docker');
    if (actionableSteps.length) {
      for (const runtime of neededRuntimes) {
        steps.push({
          id: `check-${runtime.toLowerCase()}`,
          order: order++,
          category: 'runtime-check',
          title: `Verify ${runtime} runtime installation`,
          description: `Ensure ${runtime} is installed and available in PATH`,
          directory: '.',
          runtimeRequired: { name: runtime },
          isOptional: false,
          status: 'pending',
        });
      }

      // Add actionable steps with sequential order numbers
      for (const step of actionableSteps) {
        step.order = order++;
        steps.push(step);
      }

      // Validation step
      steps.push({
        id: 'validate-setup',
        order: order++,
        category: 'validation',
        title: 'Validate environment and dependency setup',
        description: 'Check environment keys and installed dependencies',
        directory: '.',
        isOptional: false,
        status: 'pending',
      });
    }
    return {
      components: analysis.components,
      errors: analysis.errors,
      runtimeChecks: [...neededRuntimes],
      id: `plan-${Date.now()}`,
      createdAt: new Date().toISOString(),
      projectRoot: analysis.projectRoot,
      projectName: analysis.projectName,
      projectType: analysis.projectType,
      steps,
      runCommands,
      unsupportedEcosystems: analysis.unsupportedEcosystems,
      warnings: analysis.warnings,
      environmentSummary: {
        missingVariables: analysis.environment.missingVariables,
        exampleFiles: analysis.environment.exampleEnvFiles,
        actionRecommended:
          analysis.environment.exampleEnvFiles.length > 0 &&
          analysis.environment.existingEnvFiles.length === 0
            ? `Create .env by copying from ${analysis.environment.exampleEnvFiles[0]}`
            : undefined,
      },
    };
  }
}
