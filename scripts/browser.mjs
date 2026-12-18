import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
const root = path.resolve('devset-site');
const site = createServer((req, res) => {
  const name = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (!/^[\w.-]+\.(?:js|html|css|png)$/.test(name) || !fs.existsSync(path.join(root, name))) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    'Content-Type',
    name.endsWith('.js')
      ? 'text/javascript'
      : name.endsWith('.html')
        ? 'text/html'
        : name.endsWith('.css')
          ? 'text/css'
          : 'image/png'
  );
  res.end(fs.readFileSync(path.join(root, name)));
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + site.address().port;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(origin + '/')
      ? route.continue()
      : route.abort()
  );
  await page.goto(origin);
  const theme = () => page.locator('html').getAttribute('data-theme');
  const original = await theme();
  await page.click('#themeToggle');
  assert.notEqual(await theme(), original);
  await page.reload();
  assert.notEqual(await theme(), original);
  await page.locator('#lockBox input').nth(0).check();
  assert.match(await page.innerText('#lockRes'), /npm ci/);
  await page.locator('#lockBox input').nth(1).check();
  assert.match(await page.innerText('#lockRes'), /Conflict/);
  assert.equal(await page.locator('#lockRes button').count(), 0);
  await page.selectOption('#proj', 'full');
  await page.check('#dry');
  await page.click('#run');
  await page.waitForFunction(
    () => document.querySelector('#out').innerText.includes('Dry run finished'),
    null,
    { timeout: 18000 }
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#chatbotToggle');
  await page.waitForSelector('#chatbotInput');
  await page.click('#chatbotClose');
  assert.deepEqual(errors, []);
  console.log('Chrome interactions passed');
} finally {
  await browser?.close();
  site.close();
}
