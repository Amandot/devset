import { parse } from 'yaml';
import path from 'node:path';
import type { ScannedFile } from '../scanner/file-scanner.js';
import type { DockerAnalysis } from '../types/project.js';
import { readFileSafe } from '../utils/filesystem.js';
import { checkToolInstalled } from '../utils/process.js';

export class DockerDetector {
  static async detect(rootDir: string, files: ScannedFile[], probe = false): Promise<DockerAnalysis> {
    const dockerfiles = files
      .filter((f) => f.fileName === 'Dockerfile' || f.fileName.startsWith('Dockerfile.'))
      .map((f) => f.relativePath);

    const composeCandidates = [
      'docker-compose.yml',
      'docker-compose.yaml',
      'compose.yml',
      'compose.yaml',
    ];

    const composeFiles = files
      .filter((f) => composeCandidates.includes(f.fileName))
      .map((f) => f.relativePath);

    const services: string[] = [];

    // Parse simple service names from compose files without requiring heavy yaml parser
    for (const compRel of composeFiles) {
      const full = path.join(rootDir, compRel);
      const content = readFileSafe(full);
      if (content) {
        const servicesMap = parse(content)?.services;
        if (servicesMap && typeof servicesMap === 'object') services.push(...Object.keys(servicesMap));
      }
    }

    const dockerCheck =
      probe && (dockerfiles.length || composeFiles.length)
        ? await checkToolInstalled('docker')
        : { installed: false };
    const composeCheck =
      probe && composeFiles.length
        ? await checkToolInstalled('docker', ['compose', 'version'])
        : { installed: false };

    return {
      hasDockerfile: dockerfiles.length > 0,
      hasCompose: composeFiles.length > 0,
      composeFiles,
      dockerfiles,
      services: Array.from(new Set(services)),
      isDockerInstalled: dockerCheck.installed,
      isComposeInstalled: composeCheck.installed,
    };
  }
}
