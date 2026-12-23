import { scriptFlag } from '../../installers/npm-installer.js';
import ora from 'ora';
import type { SetupPlan } from '../../types/setup-plan.js';
import path from 'node:path';
import inquirer from 'inquirer';
import chalk from 'chalk';
import { ProjectAnalyzer } from '../../analyzers/project-analyzer.js';
import { PlanGenerator } from '../../core/plan-generator.js';
import { ExecutionEngine } from '../../core/execution-engine.js';
import { ServiceRunner } from '../../runner/service-runner.js';
import { readJsonSafe, resolveWithinRoot } from '../../utils/filesystem.js';
import { logger } from '../../utils/logger.js';
import { InstallView } from '../install-view.js';
import { supportsTabs } from '../../runner/dashboard.js';
import { showBanner, projectSummary, serviceList, safe, orange } from '../banner.js';
import type { GlobalCliOptions } from '../options.js';

export async function setupCommand(
  targetDir: string = '.',
  options: GlobalCliOptions = {}
): Promise<void> {
  const rootDir = targetDir;
  if (options.verbose && !options.json) logger.setLevel('verbose');

  if (options.json) {
    const analysis = await ProjectAnalyzer.analyze(rootDir, options);
    const plan = PlanGenerator.generate(analysis, options);
    if (plan.errors?.length || (!plan.steps.length && !plan.runtimeChecks?.length))
      throw new Error(plan.errors?.join(', ') || 'No supported setup detected');
    if (!options.dryRun && !options.yes) throw new Error('JSON setup requires --yes or --dry-run');
    const result = await execute(plan, { ...options, verbose: false });
    const saved =
      !options.filter &&
      result.success &&
      !options.dryRun &&
      plan.steps.length &&
      plan.runCommands.length
        ? ServiceRunner.saveConfig(rootDir, analysis.projectName, plan.runCommands)
        : false;
    console.log(JSON.stringify({ steps: plan.steps, result, saved }));
    if (!result.success) process.exitCode ||= 1;
    return;
  }
  showBanner('Setup');
  logger.info(`Scanning ${chalk.bold(safe(rootDir))}…`);

  const analysis = await ProjectAnalyzer.analyze(rootDir, options);

  projectSummary(analysis);
  const detected = analysis.technologies
    .filter((t) => t.confidence === 'confirmed')
    .map((t) => safe(t.name));
  if (options.verbose && detected.length) console.log(chalk.dim(detected.join(' · ')));

  if (analysis.environment.exampleEnvFiles.length > 0) {
    logger.section('Environment');
    console.log(`  Example: ${analysis.environment.exampleEnvFiles.join(', ')}`);
    if (analysis.environment.existingEnvFiles.length === 0) {
      console.log(chalk.yellow(`  Status: .env file missing (template available)`));
    } else {
      console.log(chalk.green(`  Status: .env file present`));
    }
  }

  if (analysis.environment.missingVariables.length)
    logger.warn('Review environment keys: ' + analysis.environment.missingVariables.join(', '));
  if (analysis.warnings.length > 0) {
    console.log();
    for (const w of analysis.warnings) {
      logger.warn(w);
    }
  }

  // Generate Setup Plan
  const plan = PlanGenerator.generate(analysis, options);
  if (plan.errors?.length) throw new Error(plan.errors.join('\n'));
  if (!plan.steps.length && !plan.runtimeChecks?.length)
    throw new Error(
      'No supported setup detected.' + (analysis.docker.hasCompose ? ' Use --docker for Compose.' : '')
    );

  if (plan.steps.length === 0) {
    if (options.dryRun) {
      logger.info('No installation planned. Preview only.');
      return;
    }
    if (
      !options.yes &&
      plan.components?.some((c) => c.virtualEnv?.exists || c.primaryPackageManager === 'yarn')
    ) {
      if (!process.stdin.isTTY) throw new Error('Use --yes to verify local environments');
      const { verify } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'verify',
          message: 'Run checks in the existing project environment?',
          default: false,
        },
      ]);
      if (!verify) {
        logger.info('Verification cancelled.');
        return;
      }
    }
    await new ExecutionEngine().executePlan(plan);
    console.log();
    logger.success('No setup changes required. Project is already configured!');

    if (plan.runCommands.length > 0) {
      console.log();
      nextSteps(plan, rootDir);
    }
    return;
  }

  logger.section('SETUP PLAN');
  plan.steps.forEach((step, idx) => {
    console.log(orange(String(idx + 1).padStart(2, '0')) + '  ' + chalk.bold(safe(step.title)));
    if (step.command) {
      const cmdDisplay =
        options.ignoreScripts &&
        /^(npm|yarn|pnpm|bun)\b/.test(step.command) &&
        !step.command.includes('--ignore-scripts')
          ? `${step.command} ${scriptFlag(step.executable || step.command.split(' ')[0], step.args || [], path.resolve(plan.projectRoot, step.directory))}`
          : step.command;
      console.log(chalk.dim('    ' + safe(step.directory) + '  ›  ' + safe(cmdDisplay)));
    }
  });

  const hasDepInstall = plan.steps.some((s) => s.category === 'dependency-install');
  const projectScriptsWarnings: string[] = [];
  if (hasDepInstall && !options.ignoreScripts) {
    const seenDirs = new Set<string>();
    for (const step of plan.steps) {
      if (step.category !== 'dependency-install' || seenDirs.has(step.directory)) continue;
      seenDirs.add(step.directory);
      const safeDir = resolveWithinRoot(rootDir, step.directory);
      if (!safeDir) continue;
      const pkg = readJsonSafe<{ scripts?: Record<string, string> }>(path.join(safeDir, 'package.json'));
      if (pkg?.scripts) {
        const found = ['preinstall', 'install', 'postinstall'].filter((k) => Boolean(pkg.scripts?.[k]));
        if (found.length > 0) {
          const label = step.directory === '.' ? 'package.json' : `${step.directory}/package.json`;
          projectScriptsWarnings.push(`${label} defines ${found.join(', ')} script(s)`);
        }
      }
    }
  }

  console.log();

  if (options.dryRun) {
    if (hasDepInstall && !options.ignoreScripts) {
      if (projectScriptsWarnings.length > 0) {
        logger.warn(`Project install scripts detected: ${projectScriptsWarnings.join('; ')}.`);
      }
      logger.info(
        "Dependency installation may run the project's own install scripts. Use --ignore-scripts for Node package installs."
      );
    }
    logger.info('Dry run · no files will change.');
    const engine = new ExecutionEngine();
    const result = await engine.executePlan(plan, {
      dryRun: true,
      verbose: options.verbose,
      ignoreScripts: options.ignoreScripts,
    });
    console.log();
    if (result.success) logger.info(result.summary);
    else {
      logger.error(result.summary);
      process.exitCode ||= 1;
    }
    return;
  }

  // Confirmation
  if (hasDepInstall && !options.ignoreScripts) {
    if (projectScriptsWarnings.length > 0) {
      logger.warn(`Project install scripts detected: ${projectScriptsWarnings.join('; ')}.`);
    }
    console.log(
      "Dependency installation may run the project's own install scripts. Use --ignore-scripts for Node package installs."
    );
  }

  if (!options.yes && !process.stdin.isTTY)
    throw new Error('Noninteractive setup requires --yes or --dry-run');
  let shouldProceed = options.yes;
  if (!shouldProceed) {
    const response = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'proceed',
        message: 'Proceed with setup and dependency installation?',
        default: true,
      },
    ]);
    shouldProceed = response.proceed;
  }

  if (!shouldProceed) {
    logger.info('Setup aborted by user.');
    return;
  }

  const execResult = await execute(plan, options);
  console.log();
  if (execResult.success) {
    logger.banner('SETUP COMPLETE', 'Setup checks passed. Run services to confirm readiness.');

    // Save config for runner
    if (plan.runCommands.length > 0) {
      if (!options.dryRun) {
        if (
          !options.filter &&
          !ServiceRunner.saveConfig(rootDir, analysis.projectName, plan.runCommands)
        )
          logger.warn('Kept existing configuration or could not save generated services.');
      }

      nextSteps(plan, rootDir);
    }
  } else {
    process.exitCode ||= 1;
    const failed = execResult.stepResults.find((s) => s.status === 'failed');
    const step = plan.steps.find((s) => s.id === failed?.stepId);
    if (process.exitCode === 130) {
      logger.warn('Setup cancelled.');
      return;
    }
    logger.error(
      step
        ? 'Setup stopped at step ' + step.order + ' of ' + plan.steps.length
        : 'Setup encountered issues.'
    );
    if (step?.componentName) logger.info('Component  ' + safe(step.componentName));
    if (step?.command) logger.info('Command  ' + safe(step.command));
    logger.section('Next step');
    logger.info(
      /ETIMEDOUT|EAI_AGAIN|ECONNRESET/.test(failed?.error || '')
        ? 'Check your network and registry access before retrying with --retries 2.'
        : 'Review the error above. Use --verbose for full command output.'
    );
  }
}

function nextSteps(plan: SetupPlan, rootDir: string) {
  serviceList(plan.runCommands);
  logger.section('Next step');
  console.log(orange.bold('  npx devset run'));
  if (ServiceRunner.hasDevAllScript(rootDir)) console.log(chalk.dim('  or npm run dev:all'));
}

async function execute(plan: SetupPlan, options: GlobalCliOptions) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const view =
    !options.json && !options.dryRun && !options.verbose && supportsTabs()
      ? new InstallView(plan.steps, stop)
      : undefined;
  const spinner = ora({ isSilent: options.json || options.dryRun });
  try {
    const interactive = view?.open();
    const result = await new ExecutionEngine().executePlan(plan, {
      ...options,
      signal: controller.signal,
      verbose: interactive || options.verbose,
      onOutput: (stream, data) => {
        if (interactive) view?.outputChunk(stream, data);
        else process[stream].write(data);
      },
      onStep: (step, status, error) => {
        if (interactive) return view?.step(step, status);
        const title = '[' + step.order + '/' + plan.steps.length + '] ' + step.title;
        if (status === 'running') spinner.start(title);
        else if (status === 'completed') spinner.succeed(title);
        else spinner.fail(title + ' ' + (error || ''));
      },
    });
    if (interactive) {
      view?.close();
      for (const step of result.stepResults) {
        if (step.status === 'completed') logger.success(safe(step.title));
        if (step.status === 'failed')
          logger.error(safe(step.title) + ' — ' + safe(step.error || 'Failed'));
      }
    }
    return result;
  } finally {
    view?.close();
    spinner.stop();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (controller.signal.aborted) process.exitCode = 130;
  }
}
