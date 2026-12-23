#!/usr/bin/env node
import { safe } from './banner.js';
import { logger } from '../utils/logger.js';
import { createProgram } from './program.js';
createProgram()
  .parseAsync(process.argv)
  .catch((err) => {
    if (process.argv.includes('--json')) console.log(JSON.stringify({ error: err.message }));
    else if (err.name === 'ExitPromptError') logger.warn('Cancelled.');
    else logger.error(safe(err.message || String(err)));
    process.exitCode = err.name === 'ExitPromptError' ? 130 : 1;
  });
