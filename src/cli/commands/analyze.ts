import chalk from 'chalk';
import { ProjectAnalyzer } from '../../analyzers/project-analyzer.js';
import { logger } from '../../utils/logger.js';
import { showBanner, projectSummary, serviceList, field, safe } from '../banner.js';
import type { GlobalCliOptions } from '../options.js';

export async function analyzeCommand(
  targetDir: string = '.',
  options: GlobalCliOptions = {}
): Promise<void> {
  const rootDir = targetDir;
  if (options.verbose) logger.setLevel('verbose');

  if (!options.json) {
    showBanner('Analyze');
    logger.info(`Analyzing project at: ${chalk.bold(rootDir)}`);
  }

  const analysis = await ProjectAnalyzer.analyze(rootDir, options);

  if (analysis.errors?.length) process.exitCode = 1;
  if (options.json) {
    console.log(JSON.stringify(analysis, null, 2));
    return;
  }

  projectSummary(analysis);
  console.log(
    chalk.dim(analysis.stats.scannedFiles + ' files scanned in ' + analysis.stats.scanDurationMs + ' ms')
  );
  for (const error of analysis.errors || []) logger.error(error);
  serviceList(analysis.components.flatMap((c) => c.runCommands));
  logger.section('Technologies');
  for (const t of analysis.technologies) {
    const confidence =
      t.confidence === 'confirmed' ? chalk.green('✓ Confirmed') : chalk.yellow('? Possible');
    console.log(
      field(chalk.bold(safe(t.name)), confidence + '  ' + chalk.dim(t.category + ' · ' + t.score))
    );
    if (options.verbose) console.log(chalk.dim('  ' + safe(t.evidence.map((e) => e.source).join(', '))));
  }

  // Environment analysis
  logger.section('Environment & Configuration');
  if (analysis.environment.exampleEnvFiles.length > 0) {
    logger.info(`Example files: ${analysis.environment.exampleEnvFiles.join(', ')}`);
  }
  if (analysis.environment.existingEnvFiles.length > 0) {
    logger.success(`Configured env files: ${analysis.environment.existingEnvFiles.join(', ')}`);
  } else {
    logger.warn('No active .env file found.');
  }
  if (analysis.environment.missingVariables.length > 0) {
    logger.warn(
      `Missing required variables (${analysis.environment.missingVariables.length}): ${analysis.environment.missingVariables.join(', ')}`
    );
  }

  // Docker
  if (analysis.docker.hasDockerfile || analysis.docker.hasCompose) {
    logger.section('Docker Services');
    logger.info(`Docker Compose: ${analysis.docker.hasCompose ? chalk.green('Yes') : chalk.gray('No')}`);
    if (analysis.docker.services.length > 0) {
      logger.info(`Services: ${analysis.docker.services.join(', ')}`);
    }
  }

  // Warnings
  if (analysis.warnings.length > 0) {
    logger.section('Warnings & Advisories');
    for (const w of analysis.warnings) {
      logger.warn(w);
    }
  }

  // Unsupported ecosystems
  if (analysis.unsupportedEcosystems.length > 0) {
    logger.section('Unsupported Ecosystems');
    for (const uns of analysis.unsupportedEcosystems) {
      logger.info(`${uns}: Detected accurately, automated installation not yet supported in v1.`);
    }
  }

  console.log();
  if (!analysis.errors?.length)
    logger.info('Preview setup with ' + chalk.bold('devset setup --dry-run'));
}
