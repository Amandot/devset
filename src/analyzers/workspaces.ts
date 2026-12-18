import path from 'node:path';
import type { ProjectComponent } from '../types/project.js';
import { manifest } from '../validators/node.js';

// Dependencies between members that share an installer are resolved by that installer.
export function orderPackages(components: ProjectComponent[], errors: string[]) {
  const nodes = components.filter((c) =>
    ['npm', 'pnpm', 'bun', 'yarn'].includes(c.primaryPackageManager || '')
  );
  const byDir = new Map(nodes.map((c) => [c.absolutePath, c]));
  const packages = new Map(nodes.map((c) => [c, manifest(c.absolutePath)]));
  const names = new Map<string, ProjectComponent>();
  for (const [c, pkg] of packages) {
    if (!pkg?.name || !c.workspaceRoot) continue;
    const key = c.workspaceRoot + '|' + pkg.name;
    if (names.has(key)) errors.push('Duplicate workspace name ' + pkg.name);
    names.set(key, c);
  }
  const owner = (c: ProjectComponent) => byDir.get(c.workspaceRoot || '') || c;
  const prerequisites = new Map<ProjectComponent, Set<ProjectComponent>>();
  for (const [c, pkg] of packages) {
    const deps = new Set<ProjectComponent>();
    for (const [name, range] of Object.entries({ ...pkg?.dependencies, ...pkg?.devDependencies })) {
      const local = range.match(/^(?:file|link|portal):(.+)$/);
      const key = (c.workspaceRoot || c.absolutePath) + '|' + name;
      const dep = local ? byDir.get(path.resolve(c.absolutePath, local[1])) : names.get(key);
      if (!dep && range.startsWith('workspace:'))
        errors.push('Unknown workspace dependency ' + name + ' in ' + c.path);
      if (dep && dep !== c) deps.add(dep);
    }
    c.localDependencies = [...deps].map((d) => d.path);
    const group = owner(c);
    const earlier = prerequisites.get(group) || new Set<ProjectComponent>();
    for (const dep of deps) if (owner(dep) !== group) earlier.add(owner(dep));
    prerequisites.set(group, earlier);
  }
  const done = new Set<ProjectComponent>(),
    active = new Set<ProjectComponent>();
  const ordered: ProjectComponent[] = [];
  function visit(c: ProjectComponent) {
    if (done.has(c)) return;
    if (active.has(c)) {
      errors.push('Circular local install dependency in ' + c.path);
      return;
    }
    active.add(c);
    for (const dep of prerequisites.get(c) || []) visit(dep);
    active.delete(c);
    done.add(c);
    ordered.push(c);
  }
  components.forEach(visit);
  return ordered;
}
