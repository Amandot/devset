import path from 'node:path';
import { createConnection } from 'node:net';
import { readFileSafe } from '../utils/filesystem.js';
import type { ProjectAnalysis } from '../types/project.js';

export function listening(port: number, host = '127.0.0.1') {
  return new Promise<boolean>((resolve) => {
    const socket = createConnection({ host, port });
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket
      .once('connect', () => finish(true))
      .once('error', () => finish(false))
      .setTimeout(750, () => finish(false));
  });
}

const defaults: Record<string, number> = {
  'postgres:': 5432,
  'postgresql:': 5432,
  'mysql:': 3306,
  'redis:': 6379,
  'mongodb:': 27017,
};
export async function localDatabases(analysis: ProjectAnalysis) {
  const targets = new Map<string, { name: string; port: number; host: string }>();
  for (const file of analysis.environment.existingEnvFiles) {
    if (!['.env', '.env.local', '.env.development'].includes(path.basename(file))) continue;
    const text = readFileSafe(path.join(analysis.projectRoot, file)) || '';
    for (const match of text.matchAll(
      /^\s*(?:export\s+)?([A-Z0-9_]*(?:URL|URI))\s*=\s*["']?([^"'\s]+)/gm
    )) {
      let url: URL;
      try {
        url = new URL(match[2]);
      } catch {
        continue;
      }
      const host = url.hostname === '[::1]' ? '::1' : url.hostname;
      if (!['localhost', '127.0.0.1', '::1'].includes(host) || !defaults[url.protocol]) continue;
      const port = Number(url.port || defaults[url.protocol]);
      if (port)
        targets.set(file + ' ' + match[1], {
          name: file + ' ' + match[1],
          port,
          host: host === 'localhost' ? '127.0.0.1' : host,
        });
    }
  }
  return Promise.all(
    [...targets.values()].map(async ({ name, host, port }) => ({
      name,
      port,
      reachable: await listening(port, host),
    }))
  );
}
