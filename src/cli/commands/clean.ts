import fs from 'node:fs';
import path from 'node:path';
import inquirer from 'inquirer';
import chalk from 'chalk';
import { owned } from '../../utils/artifacts.js';
import { logger } from '../../utils/logger.js';
import { showBanner, field, safe } from '../banner.js';
import type { GlobalCliOptions } from '../options.js';

export async function cleanCommand(options: GlobalCliOptions = {}): Promise<void> {
  const projectRoot = process.cwd();
  showBanner('Clean');
  logger.info('Scanning for DevSet artifacts and generated virtual environments...');

  const targets = owned(projectRoot).map(({ file, dir }) => ({
    path: file,
    label: path.relative(projectRoot, file),
    isDir: dir,
  }));
  if (targets.length === 0) {
    logger.info('No DevSet-generated virtual environments or configuration files found to clean.');
    return;
  }

  logger.section('Generated files');
  for (const t of targets) {
    console.log(field(chalk.yellow(options.dryRun ? 'Would remove' : 'Remove'), safe(t.label)));
  }
  console.log();

  if (options.dryRun) {
    logger.info('Preview only. Nothing removed.');
    return;
  }
  if (!options.yes && !process.stdin.isTTY)
    throw new Error('Use --yes or --dry-run for noninteractive cleanup');
  let confirmed = options.yes;
  if (!confirmed) {
    const answer = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirmClean',
        message: 'Do you want to safely remove these generated files/environments?',
        default: false,
      },
    ]);
    confirmed = answer.confirmClean;
  }

  if (!confirmed) {
    logger.info('Clean cancelled by user.');
    return;
  }

  for (const t of targets) {
    try {
      const safePath = t.path;
      if (!owned(projectRoot).some((item) => item.file === safePath))
        throw new Error('Ownership changed');
      if (t.isDir) {
        fs.rmSync(safePath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(safePath);
      }
      logger.success(`Removed: ${t.label}`);
    } catch (err: any) {
      process.exitCode = 1;
      logger.error(`Failed to remove ${t.path}: ${err.message}`);
    }
  }

  if (!process.exitCode) logger.success('Cleanup completed.');
}
