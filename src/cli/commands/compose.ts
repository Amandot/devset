import { showBanner, field, safe } from '../banner.js';
import chalk from 'chalk';
import { logger } from '../../utils/logger.js';
import { ProjectAnalyzer } from '../../analyzers/project-analyzer.js';
import { runProcess } from '../../utils/process.js';
import type { GlobalCliOptions } from '../options.js';
import inquirer from 'inquirer';

export async function composeCommand(action: string, options: GlobalCliOptions & { file?: string }) {
  if (!options.json) showBanner('Compose');
  const args =
    action === 'up'
      ? ['up', '-d', '--wait']
      : action === 'stop'
        ? ['stop']
        : action === 'status'
          ? ['ps', '--format', 'json']
          : null;
  if (!args) throw new Error('Expected up, status or stop');
  const root = process.cwd();
  const { docker } = await ProjectAnalyzer.analyze(root, options);
  const file = options.file || (docker.composeFiles.length === 1 ? docker.composeFiles[0] : '');
  if (!file || !docker.composeFiles.includes(file))
    throw new Error('Select one detected Compose file with --file');
  const command = ['compose', '-f', file, ...args];
  if (options.dryRun) {
    console.log(
      options.json
        ? JSON.stringify({ file, action, dryRun: true, command: ['docker', ...command] })
        : 'docker ' + command.join(' ')
    );
    return;
  }
  if (action !== 'status' && !options.yes) {
    if (!process.stdin.isTTY || options.json)
      throw new Error('Use --yes or --dry-run for Compose changes');
    const answer = await inquirer.prompt([
      { type: 'confirm', name: 'ok', message: action + ' services in ' + file + '?', default: false },
    ]);
    if (!answer.ok) return;
  }
  const result = await runProcess('docker', command, { cwd: root });
  if (!result.success) throw new Error(result.stderr || 'Docker Compose failed');
  const services =
    action === 'status'
      ? result.stdout
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .flatMap((line) => JSON.parse(line))
      : [];
  if (options.json) console.log(JSON.stringify({ file, action, services }));
  else if (action === 'status') {
    logger.section(safe(file));
    if (!services.length) logger.info('No active services.');
    for (const svc of services) {
      const state = safe([svc.State, svc.Status].filter(Boolean).join(' · ') || 'Unknown');
      console.log(
        field(
          chalk.bold(safe(svc.Name || svc.Service || 'Container')),
          svc.State === 'running' ? chalk.green('● ' + state) : chalk.yellow(state)
        )
      );
      if (svc.Ports) console.log(chalk.dim('  ' + safe(svc.Ports)));
    }
    logger.info('Containers run independently of the DevSet terminal.');
  } else {
    if (result.stdout || result.stderr) console.log(result.stdout || result.stderr);
    logger.success('Compose ' + action + ' completed');
  }
}
