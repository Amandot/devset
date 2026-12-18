import fs from 'node:fs';
import path from 'node:path';

export function isSymlink(targetPath: string): boolean {
  try {
    return fs.lstatSync(targetPath).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Resolve a target path against rootDir and ensure it stays within rootDir
 * (preventing path traversal and symlink escapes).
 */
export function resolveWithinRoot(rootDir: string, targetPath: string): string | null {
  try {
    const resolvedRoot = path.resolve(rootDir);
    const resolvedTarget = path.resolve(resolvedRoot, targetPath);

    const isWin = process.platform === 'win32';
    const normRoot = isWin ? resolvedRoot.toLowerCase() : resolvedRoot;
    const normTarget = isWin ? resolvedTarget.toLowerCase() : resolvedTarget;

    if (normTarget !== normRoot && !normTarget.startsWith(normRoot + path.sep)) {
      return null;
    }

    // If both exist on disk, verify realpath containment to block symlink escapes
    if (fs.existsSync(resolvedRoot) && fs.existsSync(resolvedTarget)) {
      const realRoot = fs.realpathSync(resolvedRoot);
      const realTarget = fs.realpathSync(resolvedTarget);
      const normRealRoot = isWin ? realRoot.toLowerCase() : realRoot;
      const normRealTarget = isWin ? realTarget.toLowerCase() : realTarget;

      if (normRealTarget !== normRealRoot && !normRealTarget.startsWith(normRealRoot + path.sep)) {
        return null;
      }
    }

    return resolvedTarget;
  } catch {
    return null;
  }
}

export function fileExists(filePath: string): boolean {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function dirExists(dirPath: string): boolean {
  try {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

export function readFileSafe(filePath: string, maxLength: number = 250000): string | null {
  try {
    if (isSymlink(filePath)) return null;
    if (!fileExists(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (stat.size > maxLength) {
      // Read only head of large files
      const fd = fs.openSync(filePath, 'r');
      const buffer = Buffer.alloc(maxLength);
      fs.readSync(fd, buffer, 0, maxLength, 0);
      fs.closeSync(fd);
      return buffer.toString('utf-8');
    }
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

export function readJsonSafe<T = any>(filePath: string): T | null {
  const content = readFileSafe(filePath, 16 * 1024 * 1024);
  if (!content) return null;
  try {
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

export function writeFileSafe(filePath: string, content: string, mode?: number): boolean {
  try {
    if (isSymlink(filePath)) return false;
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, content, { encoding: 'utf-8', ...(mode !== undefined ? { mode } : {}) });
    return true;
  } catch {
    return false;
  }
}

export function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}
