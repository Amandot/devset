import path from 'node:path';
import os from 'node:os';
import rules from '../../src/detectors/node-install.json' with { type: 'json' };
import { scanDirectory, PackageManagerDetector } from '../../src/index.js';
import fs from 'node:fs';
import vm from 'node:vm';
import { it, expect } from 'vitest';
import { PlanGenerator, ProjectAnalyzer } from '../../src/index.js';

const demo = new vm.Script(
  fs.readFileSync('devset-site/simulator.js', 'utf8') + '\n;({P,buildPlan})'
).runInNewContext();
for (const [key, example] of [
  ['full', 'fullstack-react-django'],
  ['dj', 'django'],
]) {
  it('keeps demo commands aligned with ' + example, async () => {
    const project = await ProjectAnalyzer.analyze('examples/' + example);
    const expected = PlanGenerator.generate(project)
      .steps.map((s) => s.command)
      .filter(Boolean)
      .sort();
    const shown = demo.buildPlan(demo.P[key], { env: false, deps: false, venv: false });
    expect(
      shown
        .map((step: { c: string }) => step.c)
        .filter(Boolean)
        .sort()
    ).toEqual(expected);
    expect(demo.buildPlan(demo.P[key], { env: true, deps: true, venv: true })).toHaveLength(0);
  });
}

it('keeps browser and CLI lockfile commands aligned, including aliases', () => {
  const rows = new vm.Script(
    fs.readFileSync('devset-site/lockfiles.js', 'utf8') + ';locks'
  ).runInNewContext();
  expect(rows).toEqual(rules.map((rule) => [rule.files[0], rule.manager, rule.locked, rule.install]));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-locks-'));
  try {
    for (const rule of rules) {
      const dir = path.join(root, rule.manager);
      fs.mkdirSync(dir);
      fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ packageManager: rule.manager + '@1.0.0' })
      );
      const detect = () => PackageManagerDetector.detect(dir, scanDirectory(dir).files);
      expect(detect().installCommand).toBe(rule.install);
      for (const file of rule.files) {
        fs.writeFileSync(path.join(dir, file), '');
        expect(detect()).toMatchObject({
          primary: rule.manager,
          installCommand: rule.locked,
          hasConflict: false,
        });
        fs.unlinkSync(path.join(dir, file));
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
