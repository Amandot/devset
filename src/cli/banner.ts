import chalk from 'chalk';
import { stripVTControlCharacters } from 'node:util';
import stringWidth from 'string-width';
import { PACKAGE_VERSION } from '../utils/version.js';
import type { ProjectAnalysis, ComponentService } from '../types/project.js';

export const orange = chalk.hex('#ffa46b');
export const safe = (s: string) => stripVTControlCharacters(s).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
export const rule = (width = process.stdout.columns || 80) =>
  chalk.dim('─'.repeat(Math.min(width, 108)));
export function pair(left: string, right: string, width: number) {
  const gap = width - stringWidth(left) - stringWidth(right);
  return gap >= 2 ? left + ' '.repeat(gap) + right : left;
}
export function heading(label: string, width = process.stdout.columns || 80, colors = true) {
  const brand = colors
    ? orange.bold('DevSet') + ' ' + chalk.dim('v' + PACKAGE_VERSION)
    : 'DevSet v' + PACKAGE_VERSION;
  return pair(brand, label, Math.min(width, 108));
}
export function banner(label: string) {
  return ['', heading(chalk.dim(label)), chalk.dim('One command. Complete setup.'), rule()].join('\n');
}
export function showBanner(label: string) {
  console.log(banner(label));
}
export function field(label: string, value: string) {
  const gap = Math.max(2, 18 - stringWidth(label));
  return label + ' '.repeat(gap) + value;
}
export function projectSummary(analysis: ProjectAnalysis) {
  console.log(
    '\n' +
      chalk.bold(safe(analysis.projectName)) +
      '  ' +
      chalk.green(analysis.projectType.toUpperCase())
  );
  for (const [i, c] of analysis.components.entries()) {
    const paint =
      c.type === 'frontend'
        ? chalk.cyan
        : c.type === 'backend'
          ? chalk.magenta
          : i % 2
            ? chalk.magenta
            : chalk.cyan;
    const stack = [
      ...new Set(
        [
          c.primaryFramework,
          ...c.frameworks.filter((t) => t.confidence === 'confirmed').map((t) => t.name),
          c.primaryLanguage,
          c.primaryPackageManager,
        ].filter(Boolean)
      ),
    ];
    console.log(
      field(
        paint.bold(safe(c.name === analysis.projectName && c.path === '.' ? c.type : c.name)),
        safe(stack.join(' · ')) + (c.path === '.' ? '' : chalk.dim('  ' + safe(c.path)))
      )
    );
  }
}
export function serviceList(services: ComponentService[]) {
  if (!services.length) return;
  console.log('\n' + chalk.dim.bold('START COMMANDS'));
  for (const svc of services)
    console.log(
      field(chalk.cyan(safe(svc.directory)), safe([svc.command, ...(svc.args || [])].join(' ')))
    );
}
