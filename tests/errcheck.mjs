// Page errors in the game, ?dev and ?dev&bench (every bench preset and a pose move), run from tests/: node errcheck.mjs <html>
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const file = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
for (const q of ['', '?dev', '?dev&bench']) {
  const page = await browser.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto(pathToFileURL(file).href + q, { timeout: 180000 });
  await page.waitForFunction(() => window.__game, null, { timeout: 180000 });
  if (q.includes('bench')) await page.evaluate(() => { const B = window.__game.dev.bench; for (const k of Object.keys(B.presets)) B.preset(k); B.startPlay('펴기', '주먹'); });
  await page.waitForTimeout(1500);
  console.log(q || '(game)', errs.length ? errs : 'no errors');
  await page.close();
}
await browser.close();
