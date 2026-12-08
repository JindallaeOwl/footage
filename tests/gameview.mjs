// Full game render (real composer + bodycam shader) with a bright light added, to compare framing with the reference
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const [file, out, bright = '1'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1180, height: 664 } });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
await page.evaluate((bright) => {
  const g = window.__game, THREE = g.__THREE;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.resetPlayer();
  g.playerPos.set(0, 1.56, (9 - 11) * 3.2);
  if (bright === '1') {
    const h = new THREE.HemisphereLight(0xffffff, 0x666666, 2.4); h.layers.enableAll(); g.scene.add(h);
    g.scene.fog = null;
  }
}, bright);
await page.waitForTimeout(1500);
await page.screenshot({ path: out });
await browser.close();
