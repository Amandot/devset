import chalk from 'chalk';
import { banner, orange } from './banner.js';
import { Command } from 'commander';
import { setupCommand } from './commands/setup.js';
import { analyzeCommand } from './commands/analyze.js';
import { doctorCommand } from './commands/doctor.js';
import { runCommand } from './commands/run.js';
import { cleanCommand } from './commands/clean.js';
import { dryRunOption, verboseOption, yesOption, jsonOption, ignoreScriptsOption } from './options.js';
import { PACKAGE_VERSION } from '../utils/version.js';

export function createProgram() {
  const program = new Command();

  program
    .name('devset')
    .description('Universal, rule-based project analysis and automated environment setup tool')
    .version(PACKAGE_VERSION, '-v, --version');

  // Global options
  function positive(value: string) {
    if (!Number.isSafeInteger(Number(value)) || Number(value) < 1)
      throw new Error('Expected a positive integer');
    return Number(value);
  }
  program
    .option('--retries <count>', 'Retry transient installation errors up to three times', positive)
    .option('--filter <name>', 'Select a component or service')
    .option('--max-files <count>', 'Maximum scanned files', positive)
    .option('--max-depth <count>', 'Maximum directory depth', positive)
    .option('--include-examples', 'Include examples and fixtures')
    .option('--docker', 'Start Compose services during setup');
  program.addOption(dryRunOption);
  program.addOption(verboseOption);
  program.addOption(yesOption);
  program.addOption(jsonOption);
  program.addOption(ignoreScriptsOption);

  // Default action: devset [path]
  program
    .argument('[directory]', 'Target project directory', '.')
    .action(async (directory, cmdOpts, cmd) => {
      const opts = { ...program.opts(), ...(cmdOpts || {}), ...(cmd?.opts() || {}) };
      await setupCommand(directory, opts);
    });

  // setup command
  program
    .command('setup')
    .description('Analyze project and execute automated dependency installation')
    .argument('[directory]', 'Target project directory', '.')
    .addOption(dryRunOption)
    .addOption(verboseOption)
    .addOption(yesOption)
    .addOption(ignoreScriptsOption)
    .action(async (directory, cmdOpts, cmd) => {
      const opts = { ...program.opts(), ...(cmdOpts || {}), ...(cmd?.opts() || {}) };
      await setupCommand(directory, opts);
    });

  // analyze command
  program
    .command('analyze')
    .description(
      'Scan and analyze project structure, languages, frameworks, and configuration without installing anything'
    )
    .argument('[directory]', 'Target project directory', '.')
    .addOption(verboseOption)
    .addOption(jsonOption)
    .action(async (directory, cmdOpts, cmd) => {
      const opts = { ...program.opts(), ...(cmdOpts || {}), ...(cmd?.opts() || {}) };
      await analyzeCommand(directory, opts);
    });

  // doctor command
  program
    .command('doctor')
    .option('--check-databases', 'Check loopback database ports from local environment files')
    .description('Diagnose installed runtimes, package managers, and tools on host system')
    .addOption(verboseOption)
    .addOption(jsonOption)
    .action(async (cmdOpts, cmd) => {
      const opts = { ...program.opts(), ...(cmdOpts || {}), ...(cmd?.opts() || {}) };
      await doctorCommand(opts);
    });

  // run command
  program
    .command('run')
    .description('Run services together. Press Tab to switch logs in interactive terminals')
    .option('--plain', 'Stream prefixed logs without interactive tabs')
    .addOption(verboseOption)
    .action(async (cmdOpts, cmd) => {
      const opts = { ...program.opts(), ...(cmdOpts || {}), ...(cmd?.opts() || {}) };
      await runCommand(opts);
    });

  // clean command
  program
    .command('clean')
    .description(
      'Safely remove DevSet-generated virtual environments and configuration files after confirmation'
    )
    .addOption(yesOption)
    .addOption(dryRunOption)
    .action(async (cmdOpts, cmd) => {
      const opts = { ...program.opts(), ...(cmdOpts || {}), ...(cmd?.opts() || {}) };
      await cleanCommand(opts);
    });

  program
    .command('compose <action>')
    .description('Manage the current Compose project (up, status, stop)')
    .option('-f, --file <path>', 'Select a Compose file')
    .action(async (action, opts, cmd) => {
      const { composeCommand } = await import('./commands/compose.js');
      await composeCommand(action, { ...cmd.optsWithGlobals(), ...opts });
    });

  program.hook('preAction', (_, command) => {
    const opts = command.optsWithGlobals();
    const setup = ['setup', 'devset'].includes(command.name());
    if (opts.retries > 3) throw new Error('Maximum retries is 3');
    if (
      command.name() === 'clean' &&
      (opts.filter || opts.includeExamples || opts.maxFiles || opts.maxDepth)
    )
      throw new Error('Cleanup does not support scan filters');
    if (opts.json && ['run', 'clean'].includes(command.name()))
      throw new Error('--json supports setup, analyze, compose and doctor');
    if (!setup && (opts.docker || opts.ignoreScripts || opts.retries))
      throw new Error('--docker and --ignore-scripts require setup');
  });
  for (const cmd of [program, ...program.commands]) {
    cmd.configureHelp({
      styleTitle: (title) => chalk.bold(title),
      styleSubcommandText: (name) => orange.bold(name),
      styleOptionText: (flag) => chalk.cyan(flag),
    });
    cmd.addHelpText('before', banner('Help') + '\n');
  }
  return program;
}
