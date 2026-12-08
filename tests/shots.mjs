import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const tag = process.argv[3];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(process.argv[2]).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
await page.evaluate(() => {
  const g = window.__game;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.camPass.uniforms.uTime.value = 0;
});
const scenes = [
  ['corridor', [0, 1.56, (9 - 11) * 3.2], 0, true, false],
  ['room', [(3 - 5) * 3.2 + 1.2, 1.56, (7 - 11) * 3.2 + 1.3], 0.9, true, false],
  ['dark', [0, 1.56, (9 - 11) * 3.2], 0, false, false],
  ['shot', [(3 - 5) * 3.2 + 1.2, 1.56, (7 - 11) * 3.2 + 1.3], 0.9, true, true],
];
const lum = {};
for (const [name, p, yaw, torch, shoot] of scenes) {
  await page.evaluate(([p, yaw, torch]) => {
    const g = window.__game; g.resetPlayer();
    g.playerPos.set(...p); g.lookYaw = g.camYaw = yaw; g.weapon.setFlashlight(torch);
  }, [p, yaw, torch]);
  await page.waitForTimeout(1200);
  if (shoot) {
    await page.evaluate(() => { const g = window.__game; g.isPlaying = true; g.weapon.tryFire(g.audio, g.destruction, g.world, g.monster); g.isPlaying = false; });
    await page.waitForTimeout(16);
  }
  const buf = await page.screenshot({ path: `${tag}-${name}.png` });
  lum[name] = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data;
    let s = 0, dark = 0; for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; s += l; if (l < 12) dark++; }
    return { mean: +(s / (d.length / 4)).toFixed(1), nearBlackPct: +(100 * dark / (d.length / 4)).toFixed(0) };
  }, buf.toString('base64'));
}
console.log(tag, JSON.stringify(lum));
await browser.close();
