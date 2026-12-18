import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { scanDirectoryAsync } from '../dist/index.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devset-benchmark-'));
try {
  for (let i = 0; i < 100; i++) {
    const folder = path.join(root, 'package-' + i);
    fs.mkdirSync(folder);
    for (let j = 0; j < 100; j++) fs.writeFileSync(path.join(folder, j + '.ts'), 'export {};');
  }
  const timings = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    const result = await scanDirectoryAsync(root);
    timings.push(Math.round(performance.now() - start));
    assert.equal(result.totalFiles, 10000);
    assert.equal(result.truncated, false);
  }
  console.log(JSON.stringify({ platform: process.platform, files: 10000, scanMilliseconds: timings }));
} finally {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
