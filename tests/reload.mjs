// Renders the reload at sampled times (game view of the gun/hands layer, bright light), one screenshot each,
// then tiles them. usage: node reload.mjs <html> <out.png> <tactical|empty> [count] [tweak.js]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const [file, out, type = 'tactical', countArg = '12', tweakFile] = process.argv.slice(2);
const tweak = tweakFile ? fs.readFileSync(tweakFile, 'utf8') : '';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
await page.evaluate(([type, tweak]) => {
  document.querySelectorAll('.overlay, #hud-osd').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  const g = window.__game, w = g.weapon, THREE = g.__THREE;
  if (tweak) new Function('w', 'g', tweak)(w, g);
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  // the game's own loop must not advance the weapon while we step it by hand
  const real = w.update.bind(w);
  w.update = () => {};
  g.__step = real;
  g.__gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
  g.__audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = type === 'empty' ? 0 : 5;
  for (let i = 0; i < 30; i++) g.__step(1 / 60, 0, 0, 0, g.__gait, false, 0, 0, 0, g.__audio);
  w.startReload(g.__audio);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 2.0); hemi.layers.enableAll();
  const dir = new THREE.DirectionalLight(0xffffff, 1.4); dir.layers.enableAll(); dir.position.set(1, 3, 2);
  g.scene.add(hemi, dir);
  g.scene.background = new THREE.Color(0x6a6f72);
  g.__prev = 0;
}, [type, tweak]);
const end = await page.evaluate((type) => window.__game.weapon.reloadTimelines[type].end, type);
const N = +countArg;
const frames = [];
for (let i = 0; i < N; i++) {
  const t = +(i * end / (N - 1)).toFixed(3);
  await page.evaluate((t) => {
    const g = window.__game, w = g.weapon, THREE = g.__THREE, r = g.renderer;
    while (g.__prev < t - 1e-6) { const d = Math.min(1 / 60, t - g.__prev); g.__step(d, g.__prev, 0, 0, g.__gait, false, 0, 0, 0, g.__audio); g.__prev += d; }
    const c = g.camera.clone(); c.layers.set(1); c.fov = g.vmPass.vmCamera.fov; c.updateProjectionMatrix();
    g.camera.getWorldPosition(c.position); g.camera.getWorldQuaternion(c.quaternion); c.updateMatrixWorld(true);
    const fog = g.scene.fog; g.scene.fog = null;
    r.setRenderTarget(null); r.autoClear = true; r.render(g.scene, c);
    g.scene.fog = fog;
  }, t);
  const f = out.replace(/\.png$/, `_${String(i).padStart(2, '0')}.png`);
  await page.screenshot({ path: f, clip: { x: 160, y: 60, width: 640, height: 480 } });
  frames.push(f);
}
const info = await page.evaluate(() => { const w = window.__game.weapon; return { dropped: w.droppedMags.length, ammo: w.ammo, reloading: w.reloading }; });
await browser.close();
const cols = 4, rows = Math.ceil(N / cols);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', out.replace(/\.png$/, '_%02d.png'), '-vf', `scale=400:-1,tile=${cols}x${rows}`, '-frames:v', '1', out]);
for (const f of frames) fs.unlinkSync(f);
console.log(JSON.stringify({ end, ...info }), errors.length ? errors : '');
