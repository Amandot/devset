import { ProjectAnalyzer } from '../../analyzers/project-analyzer.js';
import { runProcess } from '../../utils/process.js';
import type { GlobalCliOptions } from '../options.js';
import inquirer from 'inquirer';

export async function composeCommand(action: string, options: GlobalCliOptions & { file?: string }) {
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
  if (options.json)
    console.log(
      JSON.stringify({
        file,
        action,
        services:
          action === 'status'
            ? result.stdout
                .trim()
                .split(/\r?\n/)
                .filter(Boolean)
                .flatMap((line) => JSON.parse(line))
            : [],
      })
    );
  else console.log(result.stdout || result.stderr || 'Compose ' + action + ' completed');
}
