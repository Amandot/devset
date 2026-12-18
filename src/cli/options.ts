import { Option } from 'commander';

export interface GlobalCliOptions {
  retries?: number;
  dryRun?: boolean;
  filter?: string;
  docker?: boolean;
  checkDatabases?: boolean;
  maxFiles?: number;
  maxDepth?: number;
  includeExamples?: boolean;
  verbose?: boolean;
  yes?: boolean;
  json?: boolean;
  ignoreScripts?: boolean;
}

export const dryRunOption = new Option(
  '--dry-run',
  'Simulate setup and output plan without executing commands'
);

export const verboseOption = new Option(
  '--verbose',
  'Display detailed debug output and process streams'
);

export const yesOption = new Option(
  '-y, --yes',
  'Skip interactive confirmation and proceed with defaults'
);

export const jsonOption = new Option('--json', 'Output results in JSON format');

export const ignoreScriptsOption = new Option(
  '--ignore-scripts',
  'Disable Node dependency install scripts'
);
