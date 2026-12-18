#!/usr/bin/env node
import { createProgram } from './program.js';
createProgram()
  .parseAsync(process.argv)
  .catch((err) => {
    if (process.argv.includes('--json')) console.log(JSON.stringify({ error: err.message }));
    else console.error('\nFatal error:', err.message);
    process.exitCode = err.name === 'ExitPromptError' ? 130 : 1;
  });
