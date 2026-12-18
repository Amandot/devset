import type { ScannedFile } from '../scanner/file-scanner.js';
import type { EnvironmentAnalysis } from '../types/project.js';
import { readFileSafe } from '../utils/filesystem.js';

export class EnvironmentDetector {
  /**
   * Safely parse variable names from an env file without storing or printing secret values
   */
  static parseEnvKeys(content: string, configured = false): Set<string> {
    const keys = new Set<string>();
    const lines = content.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim().replace(/^export\s+/, '');
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx > 0) {
        if (
          configured &&
          /^(?:['"]{0,2}|changeme|replace[_-]?me|<[^>]+>)$/i.test(line.slice(eqIdx + 1).trim())
        )
          continue;
        const key = line.slice(0, eqIdx).trim();
        if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) {
          keys.add(key);
        }
      }
    }
    return keys;
  }

  static detect(_componentDir: string, files: ScannedFile[]): EnvironmentAnalysis {
    const envFileNames = ['.env', '.env.local', '.env.development', '.env.production', '.env.test'];

    const exampleFileNames = [
      '.env.example',
      '.env.sample',
      '.env.template',
      '.env.dist',
      'env.example',
    ];

    const existingEnvFiles: string[] = [];
    const exampleEnvFiles: string[] = [];

    for (const f of files) {
      if (envFileNames.includes(f.fileName)) {
        existingEnvFiles.push(f.relativePath);
      } else if (exampleFileNames.includes(f.fileName)) {
        exampleEnvFiles.push(f.relativePath);
      }
    }

    const missing = new Set<string>();
    const templates = new Set<string>();
    for (const example of files.filter((f) => exampleFileNames.includes(f.fileName))) {
      templates.add(example.directory);
      const keys = this.parseEnvKeys(readFileSafe(example.absolutePath, example.sizeBytes) || '');
      const configured = new Set<string>();
      for (const env of files.filter(
        (f) =>
          f.directory === example.directory &&
          ['.env', '.env.local', '.env.development'].includes(f.fileName)
      )) {
        for (const k of this.parseEnvKeys(readFileSafe(env.absolutePath, env.sizeBytes) || '', true))
          configured.add(k);
      }
      for (const k of keys) if (!configured.has(k)) missing.add(k);
    }
    const missingVariables = [...missing];
    return {
      existingEnvFiles,
      exampleEnvFiles,
      missingVariables,
      hasEnvConflict: templates.size < exampleEnvFiles.length,
    };
  }
}
