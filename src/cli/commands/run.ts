import { showBanner } from '../banner.js';
import { supportsTabs } from '../../runner/dashboard.js';
import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { owned } from '../../utils/artifacts.js';
import { ServiceRunner } from '../../runner/service-runner.js';
import { ProcessManager } from '../../runner/process-manager.js';
import { PlanGenerator } from '../../core/plan-generator.js';
import { ProjectAnalyzer } from '../../analyzers/project-analyzer.js';
import { logger } from '../../utils/logger.js';
import type { GlobalCliOptions } from '../options.js';

export async function runCommand(options: GlobalCliOptions & { plain?: boolean } = {}): Promise<void> {
  const projectRoot = process.cwd();
  if (options.verbose) logger.setLevel('verbose');

  if (!options.json) showBanner('Run');
  // Try loading saved config first
  const config = ServiceRunner.loadConfig(projectRoot);
  if (!config && fs.existsSync(path.join(projectRoot, ServiceRunner.CONFIG_FILE)))
    throw new Error('Invalid devset.config.json. Fix it before starting services.');
  let services = config?.services || [];

  if (services.length === 0 || owned(projectRoot).some((entry) => !entry.dir)) {
    logger.info('Analyzing project to detect runnable services...');
    const analysis = await ProjectAnalyzer.analyze(projectRoot, { ...options, filter: undefined });
    if (analysis.errors?.length) throw new Error(analysis.errors.join(', '));
    const discovered = PlanGenerator.generate(analysis).runCommands;
    if (discovered.length === 0) {
      logger.error('No runnable development services detected in this project.');
      logger.info(
        'Ensure your components define dev/start scripts in package.json or manage.py / app.py.'
      );
      process.exitCode = 1;
      return;
    }
    if (services.length && !isDeepStrictEqual(JSON.parse(JSON.stringify(discovered)), services))
      logger.warn('Generated configuration is stale. Using the current project scripts.');
    // Decorate only the runtime copy. Generated service configs stay unchanged.
    const components = new Map(analysis.components.map((c) => [c.path, c]));
    services = discovered.map((svc) => {
      if (svc.framework) return svc;
      const comp = components.get(svc.directory);
      const frameworks = comp?.frameworks.filter((f) => f.confidence === 'confirmed').map((f) => f.name);
      return { ...svc, framework: frameworks?.join(' + ') || comp?.primaryFramework };
    });
  }

  if (options.filter) {
    const selected = new Set(
      services.filter((s) => s.name === options.filter || s.directory === options.filter)
    );
    for (const svc of selected)
      for (const dep of svc.dependsOn || []) {
        const parent = services.find((s) => s.name === dep);
        if (parent) selected.add(parent);
      }
    services = [...selected];
  }
  if (!services.length) throw new Error('No matching services');
  if (options.dryRun) {
    for (const s of services) {
      const hint = s.port ? ' (' + (s.inferredPort ? 'default port ' : 'port ') + s.port + ')' : '';
      logger.info(s.name + ' ' + s.command + ' ' + (s.args || []).join(' ') + hint);
    }
    return;
  }
  const manager = new ProcessManager(
    services,
    !options.plain && !options.json && supportsTabs()
      ? { input: process.stdin, output: process.stdout }
      : undefined
  );
  await manager.startAll(projectRoot);
  if (manager.interrupted) process.exitCode = 130;
}
