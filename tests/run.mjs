// usage: node run.mjs <html> <script.js>  — runs script body in the page as fn(w, g) and prints the returned value
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, scriptFile] = process.argv.slice(2);
const body = fs.readFileSync(scriptFile, 'utf8');
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const res = await page.evaluate((body) => new Function('w', 'g', body)(window.__game.weapon, window.__game), body);
console.log(typeof res === 'string' ? res : JSON.stringify(res, null, 1));
if (errors.length) console.log('ERRORS', errors);
await browser.close();
