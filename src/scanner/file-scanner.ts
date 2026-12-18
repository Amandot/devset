import ignore from 'ignore';
import picomatch from 'picomatch';
import { DEFAULT_IGNORE_PATTERNS } from './ignore-rules.js';
import { readFileSafe } from '../utils/filesystem.js';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_IGNORE_DIRECTORIES, isIgnoredPath } from './ignore-rules.js';
import { normalizePath } from '../utils/filesystem.js';

export interface ScannedFile {
  relativePath: string;
  absolutePath: string;
  fileName: string;
  extension: string;
  directory: string; // relative dir
  sizeBytes: number;
}

export interface ScannerOptions {
  maxDepth?: number;
  maxFiles?: number;
  filter?: string;
  includeExamples?: boolean;
  ignoreDirs?: string[];
}

export interface ScanResult {
  files: ScannedFile[];
  directories: string[];
  totalFiles: number;
  totalDirectories: number;
  durationMs: number;
  truncated: boolean;
  warnings: string[];
}

function* traverse(rootDir: string, options: ScannerOptions): Generator<void, ScanResult> {
  const startTime = Date.now();
  rootDir = path.resolve(rootDir);
  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory())
    throw new Error('Project directory does not exist or is not a directory: ' + rootDir);
  const warnings: string[] = [];

  const skip = picomatch(DEFAULT_IGNORE_PATTERNS, { dot: true });
  const maxDepth = options.maxDepth ?? 32;
  const maxFiles = options.maxFiles ?? 50000;
  const ignoreDirs = new Set([...DEFAULT_IGNORE_DIRECTORIES, ...(options.ignoreDirs || [])]);

  const files: ScannedFile[] = [];
  const directories: string[] = [];
  let truncated = false;

  type Rule = { dir: string; matcher: ReturnType<typeof ignore> };
  let visited = 0;
  function* walk(currentDir: string, depth: number, inherited: Rule[]): Generator<void> {
    const content = readFileSafe(path.join(currentDir, '.gitignore'));
    const rules = content
      ? [...inherited, { dir: currentDir, matcher: ignore().add(content) }]
      : inherited;
    if (depth > maxDepth || files.length >= maxFiles) {
      truncated = true;
      return;
    }

    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      if (depth === 0) throw new Error('Cannot read ' + currentDir);
      warnings.push('Cannot read ' + currentDir);
      return;
    }

    for (const entry of entries) {
      if (++visited % 128 === 0) yield;
      if (files.length >= maxFiles) {
        truncated = true;
        break;
      }

      const fullPath = path.join(currentDir, entry.name);
      const relativePath = normalizePath(path.relative(rootDir, fullPath));

      const envFile = /^\.env(?:\.|$)/.test(entry.name);
      if (
        !options.includeExamples &&
        entry.isDirectory() &&
        ['examples', 'fixtures', '__fixtures__'].includes(entry.name)
      )
        continue;
      if (
        isIgnoredPath(relativePath) ||
        skip(relativePath) ||
        (!envFile &&
          rules.reduce((ignored, { dir, matcher }) => {
            const match = matcher.test(
              normalizePath(path.relative(dir, fullPath)) + (entry.isDirectory() ? '/' : '')
            );
            return match.unignored ? false : match.ignored || ignored;
          }, false))
      ) {
        continue;
      }

      if (entry.isSymbolicLink()) {
        // Avoid following symlinks indefinitely
        continue;
      }

      if (entry.isDirectory()) {
        if (!ignoreDirs.has(entry.name)) {
          directories.push(relativePath);
          yield* walk(fullPath, depth + 1, rules);
        }
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          const ext = path.extname(entry.name).toLowerCase();
          files.push({
            relativePath,
            absolutePath: fullPath,
            fileName: entry.name,
            extension: ext,
            directory: normalizePath(path.dirname(relativePath)),
            sizeBytes: stat.size,
          });
        } catch {
          warnings.push('Cannot inspect ' + relativePath);
        }
      }
    }
  }

  yield* walk(rootDir, 0, []);

  return {
    files,
    directories,
    totalFiles: files.length,
    totalDirectories: directories.length,
    durationMs: Date.now() - startTime,
    truncated,
    warnings,
  };
}

export function scanDirectory(rootDir: string, options: ScannerOptions = {}): ScanResult {
  const scan = traverse(rootDir, options);
  for (;;) {
    const result = scan.next();
    if (result.done) return result.value;
  }
}

// Share traversal and limit behavior with the synchronous API, yielding between batches.
export async function scanDirectoryAsync(
  rootDir: string,
  options: ScannerOptions = {}
): Promise<ScanResult> {
  const scan = traverse(rootDir, options);
  for (;;) {
    const result = scan.next();
    if (result.done) return result.value;
    await new Promise<void>((resume) => setImmediate(resume));
  }
}
