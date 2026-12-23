import { ProjectAnalyzer } from '../../analyzers/project-analyzer.js';
import { PlanGenerator } from '../../core/plan-generator.js';
import { verifyRuntime } from '../../validators/setup.js';
import { localDatabases } from '../../validators/connectivity.js';
import chalk from 'chalk';
import { RuntimeValidator } from '../../validators/runtime-validator.js';
import { logger } from '../../utils/logger.js';
import { showBanner, field, safe } from '../banner.js';
import type { GlobalCliOptions } from '../options.js';

export async function doctorCommand(options: GlobalCliOptions = {}): Promise<void> {
  if (options.verbose && !options.json) logger.setLevel('verbose');

  if (!options.json) {
    showBanner('Doctor');
    logger.info('Diagnosing installed runtimes and system tools...');
  }

  const analysis = await ProjectAnalyzer.analyze('.', options);
  const plan = PlanGenerator.generate(analysis);
  const results = await RuntimeValidator.checkAll();
  const problems = [...(plan.errors || [])];
  if (analysis.docker.hasCompose) {
    const { runProcess } = await import('../../utils/process.js');
    if (!results.find((r) => r.name === 'Docker Compose')?.installed)
      problems.push('Docker Compose missing');
    if (!(await runProcess('docker', ['info'], { timeoutMs: 5000 })).success)
      problems.push('Start Docker to use Compose');
  }
  for (const name of plan.runtimeChecks || []) {
    try {
      await verifyRuntime(name, plan);
    } catch (error) {
      problems.push(String(error));
    }
  }
  if (analysis.environment.missingVariables.length)
    problems.push('Configure ' + analysis.environment.missingVariables.join(', '));
  for (const c of analysis.components)
    if (
      c.installCommand &&
      !c.dependenciesInstalled &&
      ['npm', 'yarn', 'pnpm', 'bun', 'pip'].includes(c.primaryPackageManager || '')
    )
      problems.push('Check dependencies for ' + c.name + ' with devset --dry-run');
  const databases = options.checkDatabases ? await localDatabases(analysis) : [];
  for (const db of databases)
    if (!db.reachable) problems.push(db.name + ' is not listening on local port ' + db.port);
  if (problems.length) process.exitCode = 1;

  if (options.json) {
    console.log(JSON.stringify({ tools: results, problems, databases }, null, 2));
    return;
  }

  logger.section('System tools');
  for (const r of results) {
    console.log(
      field(
        chalk.bold(r.name),
        r.installed ? chalk.green('✓ ' + safe(r.version || 'Installed')) : chalk.dim('– Not found')
      )
    );
    if (r.notes) console.log(chalk.dim('  ' + safe(r.notes)));
  }
  if (options.checkDatabases) logger.section('Local databases');
  if (options.checkDatabases && !databases.length) logger.info('No local database URLs found');
  for (const db of databases)
    if (db.reachable) logger.success(db.name + ' accepts TCP connections on ' + db.port);
  if (problems.length) logger.section('Needs attention');
  for (const issue of problems) logger.error(issue);
  if (!problems.length) logger.success('No issues found in checked project requirements.');
}
