import path from 'node:path';
import type { ComponentService } from '../types/project.js';
import type { ScannedFile } from '../scanner/file-scanner.js';
import { readJsonSafe, readFileSafe } from '../utils/filesystem.js';

export interface AnalyzedDependencies {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  engines?: Record<string, string>;
  runServices: ComponentService[];
}

export class DependencyAnalyzer {
  static analyzeNodeComponent(
    componentDir: string,
    componentName: string,
    relativeDir: string
  ): AnalyzedDependencies {
    const pkgPath = path.join(componentDir, 'package.json');
    const pkg =
      readJsonSafe<{
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        engines?: Record<string, string>;
      }>(pkgPath) || {};

    const scripts = pkg.scripts || {};
    const dependencies = pkg.dependencies || {};
    const devDependencies = pkg.devDependencies || {};
    const runServices: ComponentService[] = [];

    // Find dev or start command
    let devScriptKey: string | undefined;
    if (scripts['dev']) devScriptKey = 'dev';
    else if (scripts['start:dev']) devScriptKey = 'start:dev';
    else if (scripts['start']) devScriptKey = 'start';
    else if (scripts['serve']) devScriptKey = 'serve';

    const keys = devScriptKey
      ? [devScriptKey]
      : Object.keys(scripts).filter(
          (k) => /^dev:[a-z0-9_-]+$/i.test(k) && k !== 'dev:all' && scripts[k]
        );
    for (const devScriptKey of keys) {
      const scriptVal = scripts[devScriptKey];
      // A dependency can be tooling only (e.g. NestJS with Vite for tests).
      // Only infer defaults from an actual server command, never from the manifest.
      const portMatch = scriptVal.match(/(?:^|\s)(?:--port(?:=|\s+)|-p\s*|PORT=)(\d{1,5})(?=\s|$)/);
      const server = scriptVal.trim().replace(/^(?:npx|pnpm exec|yarn exec|bunx)\s+/, '');
      const defaultPort = /^vite(?:\s+(?:dev|serve))?(?:\s+-|$)/.test(server)
        ? 5173
        : /^next\s+(?:dev|start)(?:\s|$)/.test(server)
          ? 3000
          : undefined;
      const port = portMatch ? Number(portMatch[1]) : defaultPort;
      const inferred = !portMatch && defaultPort && !/(?:^|\s)--strictPort(?:\s|$)/.test(server);

      runServices.push({
        name: devScriptKey.startsWith('dev:')
          ? componentName + '-' + devScriptKey.slice(4)
          : componentName,
        command: 'npm',
        args: ['run', devScriptKey],
        directory: relativeDir,
        port: port && port <= 65535 ? port : undefined,
        ...(inferred ? { inferredPort: true } : {}),
      });
    }

    return {
      scripts,
      dependencies,
      devDependencies,
      engines: pkg.engines,
      runServices,
    };
  }

  static analyzePythonComponent(
    componentDir: string,
    componentName: string,
    relativeDir: string,
    files: ScannedFile[]
  ): ComponentService[] {
    const fileNames = new Set(files.map((f) => f.fileName));
    const runServices: ComponentService[] = [];

    // Check for manage.py (Django)
    if (fileNames.has('manage.py')) {
      runServices.push({
        name: componentName,
        command: 'python',
        args: ['manage.py', 'runserver'],
        directory: relativeDir,
        port: 8000,
        framework: 'Django',
      });
      return runServices;
    }

    // Check for FastAPI / Uvicorn
    const reqPath = path.join(componentDir, 'requirements.txt');
    const reqContent = [
      reqPath,
      path.join(componentDir, 'pyproject.toml'),
      path.join(componentDir, 'Pipfile'),
    ]
      .map((p) => readFileSafe(p) || '')
      .join('\n');

    // Discover modules even when the ASGI application has a nonstandard name.
    const candidates = files.filter(
      (f) => f.extension === '.py' && !/(^|\/)(tests?|migrations)\//.test(f.relativePath)
    );
    for (const f of candidates.slice(0, 100)) {
      const assignment = readFileSafe(f.absolutePath, 64000)?.match(
        /^(\w+)\s*(?::[^=\n]+)?=\s*(?:fastapi\.)?FastAPI\s*\(/m
      );
      if (!assignment) continue;
      const module = path
        .relative(componentDir, f.absolutePath)
        .replace(/\.py$/, '')
        .split(path.sep)
        .join('.');
      runServices.push({
        name: componentName,
        command: 'python',
        args: ['-m', 'uvicorn', module + ':' + assignment[1], '--reload'],
        directory: relativeDir,
        port: 8000,
        framework: 'FastAPI',
      });
      return runServices;
    }
    if (reqContent.toLowerCase().includes('fastapi')) {
      const file =
        candidates.find((f) => f.fileName === 'main.py') ||
        candidates.find((f) => f.fileName === 'app.py');
      if (file) {
        const folder = path.relative(componentDir, path.dirname(file.absolutePath)) || '.';
        runServices.push({
          name: componentName,
          command: 'python',
          args: [
            '-m',
            'uvicorn',
            path.basename(file.fileName, '.py') + ':app',
            '--app-dir',
            folder,
            '--reload',
          ],
          directory: relativeDir,
          port: 8000,
          framework: 'FastAPI',
        });
        return runServices;
      }
    }

    // Check for Streamlit
    if (
      reqContent.toLowerCase().includes('streamlit') ||
      files.some((f) => f.fileName.includes('streamlit'))
    ) {
      const entryFile = files.find((f) => f.fileName === 'app.py' || f.fileName === 'main.py');
      if (entryFile) {
        runServices.push({
          name: componentName,
          command: 'python',
          args: ['-m', 'streamlit', 'run', path.relative(componentDir, entryFile.absolutePath)],
          directory: relativeDir,
          port: 8501,
          framework: 'Streamlit',
        });
        return runServices;
      }
    }

    // Check for Flask
    if (reqContent.toLowerCase().includes('flask')) {
      const entryFile = fileNames.has('app.py')
        ? 'app.py'
        : fileNames.has('main.py')
          ? 'main.py'
          : undefined;
      if (entryFile) {
        runServices.push({
          name: componentName,
          command: 'python',
          args: [
            '-m',
            'flask',
            '--app',
            path.relative(componentDir, files.find((f) => f.fileName === entryFile)!.absolutePath),
            'run',
          ],
          directory: relativeDir,
          port: 5000,
          framework: 'Flask',
        });
        return runServices;
      }
    }

    return runServices;
  }
}
