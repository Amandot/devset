import { recordProgress, track } from '../utils/artifacts.js';
import { validateSetup, verifyRuntime } from '../validators/setup.js';
import fs from 'node:fs';
import path from 'node:path';
import type { SetupPlan, ExecutionResult } from '../types/setup-plan.js';
import type { BaseInstaller, InstallContext } from '../installers/base-installer.js';
import { NpmInstaller } from '../installers/npm-installer.js';
import { PythonInstaller } from '../installers/python-installer.js';
import { JavaInstaller } from '../installers/java-installer.js';
import { DockerInstaller } from '../installers/docker-installer.js';

import { fileExists, isSymlink, resolveWithinRoot } from '../utils/filesystem.js';

export interface ExecutionOptions {
  json?: boolean;
  signal?: AbortSignal;
  onStep?: (
    step: SetupPlan['steps'][number],
    status: 'running' | 'completed' | 'failed',
    error?: string
  ) => void;
  onOutput?: (stream: 'stdout' | 'stderr', data: string) => void;
  retries?: number;
  dryRun?: boolean;
  verbose?: boolean;
  stopOnError?: boolean;
  ignoreScripts?: boolean;
}

export class ExecutionEngine {
  private installers: BaseInstaller[];

  constructor(installers?: BaseInstaller[]) {
    this.installers = installers ?? [
      new NpmInstaller(),
      new PythonInstaller(),
      new JavaInstaller(),
      new DockerInstaller(),
    ];
  }

  async executePlan(plan: SetupPlan, options: ExecutionOptions = {}): Promise<ExecutionResult> {
    const startTime = Date.now();
    const dryRun = !!options.dryRun;
    const verbose = !!options.verbose;
    const stopOnError = options.stopOnError ?? true;

    const stepResults: ExecutionResult['stepResults'] = [];
    let completedSteps = 0;
    let failedSteps = 0;
    let requiredFailed = false;
    let skippedSteps = 0;

    const context: InstallContext = {
      projectRoot: plan.projectRoot,
      signal: options.signal,
      onOutput: options.onOutput,
      dryRun,
      verbose,
      ignoreScripts: !!options.ignoreScripts,
    };

    if (plan.errors?.length) throw new Error(plan.errors.join('\n'));
    if (plan.steps.length === 0) {
      if (!dryRun && plan.components) {
        if (!plan.runtimeChecks?.length) throw new Error('No supported setup detected');
        for (const runtime of plan.runtimeChecks || []) await verifyRuntime(runtime, plan);
        await validateSetup(plan);
      }
      return {
        success: true,
        totalSteps: 0,
        completedSteps: 0,
        failedSteps: 0,
        skippedSteps: 0,
        stepResults: [],
        summary: dryRun
          ? 'Preview only. No installation planned.'
          : 'No setup changes required. Project is already configured!',
      };
    }

    for (const step of plan.steps) {
      if (dryRun) {
        completedSteps++;
        stepResults.push({ stepId: step.id, title: step.title, status: 'simulated', durationMs: 0 });
        continue;
      }
      recordProgress(plan.projectRoot, plan.id, step.id, 'running');
      options.onStep?.(step, 'running');
      const stepStart = Date.now();

      try {
        options.signal?.throwIfAborted();
        let success = true;
        let errorMsg: string | undefined;

        if (step.category === 'runtime-check') {
          await verifyRuntime(step.runtimeRequired?.name || '', plan);
        } else if (step.category === 'environment') {
          const directory = resolveWithinRoot(plan.projectRoot, step.directory);
          if (!directory) throw new Error('Invalid environment directory');
          const envPath = path.join(directory, '.env');
          if (!fileExists(envPath)) {
            const src = resolveWithinRoot(
              plan.projectRoot,
              step.template || plan.environmentSummary.exampleFiles[0]
            );
            if (!src || !fileExists(src) || isSymlink(src))
              throw new Error('Missing environment template');
            fs.writeFileSync(envPath, fs.readFileSync(src), { flag: 'wx', mode: 0o600 });
          }
        } else if (step.category === 'validation') {
          await validateSetup(plan);
        } else {
          const target = path.resolve(plan.projectRoot, step.directory, '.venv');
          const creating = step.category === 'virtual-environment' && !fs.existsSync(target);
          const installer = this.installers.find((i) => i.canHandle(step));
          if (installer) {
            let cmdRes = await installer.execute(step, context);
            for (let retry = 0; retry < Math.min(options.retries || 0, 3); retry++) {
              if (
                cmdRes.success ||
                step.category !== 'dependency-install' ||
                !/\b(ECONNRESET|EAI_AGAIN|ETIMEDOUT)\b/.test(cmdRes.stderr)
              )
                break;
              await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** retry));
              options.signal?.throwIfAborted();
              cmdRes = await installer.execute(step, context);
            }
            success = cmdRes.success;
            if (success && creating && fs.existsSync(target)) track(plan.projectRoot, target, true);
            if (!cmdRes.success) {
              errorMsg = cmdRes.stderr || `Command exited with code ${cmdRes.exitCode}`;
            }
          } else {
            errorMsg = `No compatible installer found for step: ${step.title}`;
            success = false;
          }
        }

        const durationMs = Date.now() - stepStart;

        if (success) {
          if (!dryRun) options.onStep?.(step, 'completed');
          completedSteps++;
          stepResults.push({
            stepId: step.id,
            title: step.title,
            status: 'completed',
            durationMs,
          });
        } else {
          options.onStep?.(step, 'failed', errorMsg);
          failedSteps++;
          if (!step.isOptional) requiredFailed = true;
          stepResults.push({
            stepId: step.id,
            title: step.title,
            status: 'failed',
            durationMs,
            code: options.signal?.aborted ? 'CANCELLED' : 'INSTALL_FAILED',
            error: errorMsg,
          });

          if (stopOnError && !step.isOptional) {
            break;
          }
        }
      } catch (cause) {
        const err = cause instanceof Error ? cause : new Error(String(cause));
        options.onStep?.(step, 'failed', err.message);
        failedSteps++;
        if (!step.isOptional) requiredFailed = true;
        stepResults.push({
          stepId: step.id,
          title: step.title,
          status: 'failed',
          durationMs: Date.now() - stepStart,
          code: options.signal?.aborted
            ? 'CANCELLED'
            : step.category === 'runtime-check'
              ? 'RUNTIME_MISSING'
              : step.category === 'validation'
                ? 'VALIDATION_FAILED'
                : 'STEP_FAILED',
          error: err.message,
        });

        if (stopOnError && !step.isOptional) {
          break;
        }
      } finally {
        if (!dryRun)
          recordProgress(plan.projectRoot, plan.id, step.id, stepResults.at(-1)?.status || 'failed');
      }
    }

    skippedSteps = plan.steps.length - (completedSteps + failedSteps);

    const totalDuration = ((Date.now() - startTime) / 1000).toFixed(1);
    for (const step of plan.steps.slice(stepResults.length))
      stepResults.push({ stepId: step.id, title: step.title, status: 'skipped', durationMs: 0 });
    const overallSuccess = !requiredFailed;

    return {
      success: overallSuccess,
      totalSteps: plan.steps.length,
      completedSteps: dryRun ? 0 : completedSteps,
      simulatedSteps: dryRun ? completedSteps : 0,
      failedSteps,
      skippedSteps,
      stepResults,
      summary: dryRun
        ? 'Preview complete. No commands were run.'
        : overallSuccess
          ? `Setup completed successfully in ${totalDuration}s (${completedSteps}/${plan.steps.length} steps).`
          : `Setup finished with errors in ${totalDuration}s (${completedSteps} completed, ${failedSteps} failed).`,
    };
  }
}
