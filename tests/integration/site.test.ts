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
