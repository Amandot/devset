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
import { showBanner } from '../banner.js';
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
  showBanner();
  logger.info(`Scanning project at: ${chalk.bold(rootDir)}...`);

  const analysis = await ProjectAnalyzer.analyze(rootDir, options);

  // Print detected stack
  console.log();
  for (const tech of analysis.technologies) {
    if (tech.confidence === 'confirmed') {
      logger.success(`${tech.name} detected (${tech.category})`);
    }
  }

  console.log();
  console.log(chalk.bold('PROJECT TYPE: ') + chalk.bold.cyan(analysis.projectType.toUpperCase()));

  for (const comp of analysis.components) {
    console.log();
    console.log(
      chalk.bold.magenta(comp.name.toUpperCase()) +
        (comp.path !== '.' ? chalk.dim(` (${comp.path})`) : '')
    );
    if (comp.primaryFramework) {
      console.log(`  Framework: ${chalk.white(comp.primaryFramework)}`);
    }
    if (comp.primaryLanguage) {
      console.log(`  Language: ${chalk.white(comp.primaryLanguage)}`);
    }
    if (comp.primaryPackageManager) {
      console.log(`  Package Manager: ${chalk.white(comp.primaryPackageManager)}`);
    }
  }

  if (analysis.environment.exampleEnvFiles.length > 0) {
    console.log();
    console.log(chalk.bold.yellow('ENVIRONMENT'));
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
      console.log(chalk.bold.cyan('Configured Services:'));
      for (const svc of plan.runCommands) {
        console.log(
          `  • ${chalk.bold(svc.name)}: ${svc.command} ${(svc.args || []).join(' ')} (in ${svc.directory})`
        );
      }

      const hasDevAll = ServiceRunner.hasDevAllScript(rootDir);
      console.log();
      logger.info('To start all services together, run:');
      console.log(chalk.bold.green('   npx devset run'));
      if (hasDevAll) {
        console.log(chalk.dim('   or'));
        console.log(chalk.bold.green('   npm run dev:all'));
      }
      console.log(chalk.dim('   (or `devset run` if installed globally)'));
    }
    return;
  }

  logger.section('SETUP PLAN');
  plan.steps.forEach((step, idx) => {
    console.log(`  ${idx + 1}. ${chalk.bold(step.title)}`);
    if (step.command) {
      const cmdDisplay =
        options.ignoreScripts &&
        /^(npm|yarn|pnpm|bun)\b/.test(step.command) &&
        !step.command.includes('--ignore-scripts')
          ? `${step.command} ${scriptFlag(step.executable || step.command.split(' ')[0], step.args || [], path.resolve(plan.projectRoot, step.directory))}`
          : step.command;
      console.log(chalk.dim(`     Command: ${cmdDisplay} (in ${step.directory})`));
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
    logger.info(chalk.yellow.bold('[DRY-RUN MODE ACTIVE]'));
    logger.info('Simulating plan execution without modifying files or installing packages...');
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

      console.log(chalk.bold.cyan('Configured Services:'));
      for (const svc of plan.runCommands) {
        console.log(
          `  • ${chalk.bold(svc.name)}: ${svc.command} ${(svc.args || []).join(' ')} (in ${svc.directory})`
        );
      }
      console.log();

      // Mention an existing DevSet shortcut only.
      const hasDevAll = ServiceRunner.hasDevAllScript(rootDir);
      logger.info('To start all services together, run:');
      console.log(chalk.bold.green('   npx devset run'));
      if (hasDevAll) {
        console.log(chalk.dim('   or'));
        console.log(chalk.bold.green('   npm run dev:all'));
      }
      console.log(chalk.dim('   (or `devset run` if installed globally)'));
    }
  } else {
    process.exitCode ||= 1;
    logger.error('Setup encountered issues. Check the log above for details.');
  }
}

async function execute(plan: SetupPlan, options: GlobalCliOptions) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  const spinner = ora({ isSilent: options.json || options.dryRun });
  try {
    return await new ExecutionEngine().executePlan(plan, {
      ...options,
      signal: controller.signal,
      onOutput: (stream, data) => process[stream].write(data),
      onStep: (step, status, error) => {
        const title = '[' + step.order + '/' + plan.steps.length + '] ' + step.title;
        if (status === 'running') spinner.start(title);
        else if (status === 'completed') spinner.succeed(title);
        else spinner.fail(title + ' ' + (error || ''));
      },
    });
  } finally {
    spinner.stop();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    if (controller.signal.aborted) process.exitCode = 130;
  }
}
