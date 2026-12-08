import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(180000);
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(pathToFileURL(process.argv[2]).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const r = await page.evaluate(() => {
  const g = window.__game;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.isPlaying = true;
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.pauseOverlay.classList.add('hidden');
  g.clock.getDelta = () => 1 / 60;
  const step = (n) => { for (let i = 0; i < n; i++) g.animate(); };
  const out = {};
  // 1) a sudden mouse flick: camera should start turning immediately and settle on the target
  window.dispatchEvent(new MouseEvent('mousemove', { movementX: -100, movementY: 0 }));
  const target = g.lookYaw, track = [];
  for (let i = 0; i < 30; i++) { step(1); track.push(+(g.camYaw / target).toFixed(2)); }
  out.flick = { target: +target.toFixed(3), frac: track.filter((_, i) => [0, 2, 5, 10, 20, 29].includes(i)), gunLeadFrame1: null };
  // 2) walking: camera height per frame, footfall depth variation, then stop
  g.lookYaw = g.camYaw = 0; g.playerPos.set(0, 1.56, -10);
  g.keys.w = true; const ys = [], rolls = [];
  for (let i = 0; i < 240; i++) { g.playerPos.z = -10; step(1); ys.push(g.camera.position.y); rolls.push(g.camera.rotation.z); }
  g.keys.w = false; const stopYs = [];
  for (let i = 0; i < 90; i++) { step(1); stopYs.push(g.camera.position.y); }
  const mins = []; for (let i = 1; i < ys.length - 1; i++) if (ys[i] < ys[i - 1] && ys[i] <= ys[i + 1]) mins.push(+(ys[i] - 1.56).toFixed(4));
  const maxJump = Math.max(...ys.slice(1).map((y, i) => Math.abs(y - ys[i])), ...stopYs.map((y, i) => Math.abs(y - (i ? stopYs[i - 1] : ys[ys.length - 1]))));
  out.walk = { range: +(Math.max(...ys) - Math.min(...ys)).toFixed(4), dips: mins.slice(0, 10), rollRange: +(Math.max(...rolls) - Math.min(...rolls)).toFixed(4), maxFrameJump: +maxJump.toFixed(4), settledBlend: +g.gait.blend.toFixed(3) };
  g.clock.getDelta = () => 0.016;
  g.lookYaw = g.camYaw = 0; g.playerPos.set(0, 1.56, (8 - 11) * 3.2 + 1.6);
  return out;
});
console.log(JSON.stringify(r, null, 1));
await page.waitForTimeout(1500);
await page.screenshot({ path: 'gun.png' });
console.log('errors', errors);
await browser.close();
