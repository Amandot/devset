import path from 'node:path';
import { z } from 'zod';
import type { ComponentService } from '../types/project.js';
import { readJsonSafe, writeFileSafe, fileExists } from '../utils/filesystem.js';
import { logger } from '../utils/logger.js';
import { PACKAGE_VERSION } from '../utils/version.js';

const ALLOWED_SERVICE_COMMANDS = new Set([
  'npm',
  'yarn',
  'pnpm',
  'bun',
  'npx',
  'python',
  'python3',
  'node',
  'uvicorn',
  'streamlit',
  'flask',
  'gunicorn',
]);

const BLOCKED_ENV_KEYS = new Set([
  'NODE_OPTIONS',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'DYLD_LIBRARY_PATH',
  'COMSPEC',
  'SHELL',
  'PATH',
  'PYTHONPATH',
  'PYTHONHOME',
]);

const ComponentServiceSchema = z.object({
  name: z.string().min(1).max(100),
  command: z.string().refine(cmd => ALLOWED_SERVICE_COMMANDS.has(cmd.toLowerCase()), {
    message: 'Disallowed service command in devset.config.json',
  }),
  args: z
    .array(z.string().refine(a => !/[&\r\n\0|;><`^%]/.test(a), { message: 'Unsafe characters in service args' }))
    .max(32)
    .optional(),
  directory: z.string().min(1).refine(d => !path.isAbsolute(d) && !d.split(/[\\/]/).includes('..'), {
    message: 'Service directory must be a relative path within the project root',
  }),
  port: z.number().int().min(1).max(65535).optional(),
  framework: z.string().max(64).optional(),
  env: z
    .record(z.string(), z.string())
    .transform(env => {
      const sanitized: Record<string, string> = {};
      for (const [k, v] of Object.entries(env)) {
        if (!BLOCKED_ENV_KEYS.has(k.toUpperCase())) {
          sanitized[k] = v;
        }
      }
      return sanitized;
    })
    .optional(),
});

const DevSetConfigSchema = z.object({
  version: z.string(),
  projectName: z.string(),
  services: z.array(ComponentServiceSchema).max(32),
});

export interface DevSetConfigFile {
  version: string;
  projectName: string;
  services: ComponentService[];
}

export class ServiceRunner {
  static readonly CONFIG_FILE = 'devset.config.json';

  static saveConfig(
    projectRoot: string,
    projectName: string,
    services: ComponentService[]
  ): boolean {
    const configPath = path.join(projectRoot, this.CONFIG_FILE);
    const data: DevSetConfigFile = {
      version: PACKAGE_VERSION,
      projectName,
      services,
    };
    return writeFileSafe(configPath, JSON.stringify(data, null, 2));
  }

  static loadConfig(projectRoot: string): DevSetConfigFile | null {
    const configPath = path.join(projectRoot, this.CONFIG_FILE);
    const raw = readJsonSafe<unknown>(configPath);
    if (!raw) return null;

    const parsed = DevSetConfigSchema.safeParse(raw);
    if (!parsed.success) {
      logger.warn(
        `Ignoring invalid or unsafe ${this.CONFIG_FILE}: ${parsed.error.issues.map(i => i.message).join('; ')}`
      );
      return null;
    }
    return parsed.data as DevSetConfigFile;
  }

  static hasDevAllScript(projectRoot: string): boolean {
    const pkgPath = path.join(projectRoot, 'package.json');
    if (!fileExists(pkgPath)) return false;
    const pkg = readJsonSafe<any>(pkgPath);
    return Boolean(pkg?.scripts?.['dev:all']);
  }

  static addScriptToPackageJson(projectRoot: string): boolean {
    const pkgPath = path.join(projectRoot, 'package.json');
    if (!fileExists(pkgPath)) return false;

    const pkg = readJsonSafe<any>(pkgPath);
    if (!pkg) return false;

    pkg.scripts = pkg.scripts || {};
    if (pkg.scripts['dev:all']) {
      logger.info('Script "dev:all" already exists in package.json.');
      return true;
    }

    pkg.scripts['dev:all'] = 'npx devset run';
    const saved = writeFileSafe(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    if (saved) {
      logger.success('Added "dev:all": "npx devset run" to package.json');
    }
    return saved;
  }
}
