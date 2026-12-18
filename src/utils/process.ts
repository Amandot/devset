import { execa, type Options as ExecaOptions } from 'execa';
import { logger } from './logger.js';

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  success: boolean;
  durationMs: number;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal;
  captureOutput?: boolean;
  onStdout?: (data: string) => void;
  onStderr?: (data: string) => void;
}

const WINDOWS_BATCH_TOOLS = new Set(['npm', 'npx', 'yarn', 'pnpm', 'bun', 'mvn', 'gradle']);

// Characters interpreted by cmd.exe when shell: true is required for .cmd/.bat wrappers
const UNSAFE_SHELL_ARG_PATTERN = /[&\r\n\0|;><`^%]/;

/**
 * Determine if Windows shell wrapper is strictly needed (.cmd/.bat tools only).
 * Native .exe binaries (python, node, git, docker, etc.) run with shell: false.
 */
export function needsWindowsShell(executable: string): boolean {
  if (process.platform !== 'win32') return false;
  const lower = executable.toLowerCase();
  const base = lower.split(/[\\/]/).pop() || lower;
  const baseNoExt = base.replace(/\.(cmd|bat|exe)$/, '');
  if (lower.endsWith('.exe')) return false;
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) return true;
  return WINDOWS_BATCH_TOOLS.has(baseNoExt);
}

/**
 * Validate command and arguments against shell metacharacters when shell: true is used.
 */
export function assertSafeShellArgs(executable: string, args: string[]): void {
  if (UNSAFE_SHELL_ARG_PATTERN.test(executable)) {
    throw new Error(`Unsafe characters detected in executable: ${executable}`);
  }
  for (const arg of args) {
    if (UNSAFE_SHELL_ARG_PATTERN.test(arg)) {
      throw new Error(`Unsafe shell metacharacters detected in argument: ${arg}`);
    }
  }
}

/**
 * Resolve executable name for Windows if needed (e.g. npm -> npm.cmd)
 */
export function resolveExecutable(name: string): string {
  if (process.platform === 'win32') {
    const cmdTools = ['npm', 'npx', 'yarn', 'pnpm', 'bun', 'pip', 'poetry', 'mvn', 'gradle'];
    if (cmdTools.includes(name.toLowerCase())) {
      // execa on Windows handles PATH resolution with shell or direct binary
      return name;
    }
  }
  return name;
}

/**
 * Execute command with safe argument array
 */
export async function runProcess(
  file: string,
  args: string[] = [],
  options: RunOptions = {}
): Promise<CommandResult> {
  const startTime = Date.now();
  const cwd = options.cwd || process.cwd();

  const useShell = needsWindowsShell(file);
  if (useShell) {
    assertSafeShellArgs(file, args);
  } else if (args.some((a) => a.includes('\0')) || file.includes('\0')) {
    throw new Error('Null byte detected in command or arguments');
  }

  const execaOpts: ExecaOptions = {
    cwd,
    env: { ...process.env, ...options.env },
    timeout: options.timeoutMs ?? 300000, // 5 min default
    reject: false,
    cancelSignal: options.signal,
    shell: useShell, // Only enabled for .cmd/.bat wrappers on Windows
  };

  logger.debug(`Executing: ${file} ${args.join(' ')} in ${cwd}`);

  try {
    const subprocess = execa(file, args, execaOpts);

    if (options.onStdout && subprocess.stdout) {
      subprocess.stdout.on('data', (chunk: Buffer) => {
        options.onStdout?.(chunk.toString());
      });
    }

    if (options.onStderr && subprocess.stderr) {
      subprocess.stderr.on('data', (chunk: Buffer) => {
        options.onStderr?.(chunk.toString());
      });
    }

    const result = await subprocess;
    const durationMs = Date.now() - startTime;

    return {
      stdout: (result.stdout as string) || '',
      stderr: (result.stderr as string) || (result.failed ? result.shortMessage : '') || '',
      exitCode: result.exitCode ?? 1,
      success: !result.failed && result.exitCode === 0,
      durationMs,
    };
  } catch (cause) {
    const error = cause as Partial<CommandResult> & { message?: string };
    const durationMs = Date.now() - startTime;
    return {
      stdout: error.stdout || '',
      stderr: error.stderr || error.message || String(error),
      exitCode: error.exitCode ?? 1,
      success: false,
      durationMs,
    };
  }
}

/**
 * Check if an executable tool is installed and get its version
 */
export async function checkToolInstalled(
  tool: string,
  versionArgs: string[] = ['--version']
): Promise<{ installed: boolean; version?: string }> {
  try {
    const result = await runProcess(tool, versionArgs, { timeoutMs: 8000 });
    if (result.success) {
      const output = (result.stdout || result.stderr).trim().split('\n')[0];
      return { installed: true, version: output };
    }
    return { installed: false };
  } catch {
    return { installed: false };
  }
}
