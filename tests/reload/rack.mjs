// Renders the reload at sampled times (game view of the gun/hands layer, bright light), one screenshot each,
// then tiles them. usage: node reload.mjs <html> <out.png> <tactical|empty> [count] [tweak.js]
import { chromium } from 'file:///D:/Owl/footage/tests/node_modules/playwright-core/index.mjs';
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

const times = (process.env.TIMES || '1.45,1.5,1.55,1.6').split(',').map(Number);
const files = [];
for (const [i, t] of times.entries()) {
  await page.evaluate(([t, view]) => {
    const g = window.__game, w = g.weapon, THREE = g.__THREE, r = g.renderer;
    while (g.__prev < t - 1e-6) { const d = Math.min(1 / 60, t - g.__prev); g.__step(d, g.__prev, 0, 0, g.__gait, false, 0, 0, 0, g.__audio); g.__prev += d; }
    const W = r.domElement.width, H = r.domElement.height;
    const c = g.camera.clone(); c.layers.set(1); c.fov = g.vmPass.vmCamera.fov; c.aspect = (W / 2) / H; c.updateProjectionMatrix();
    g.camera.getWorldPosition(c.position); g.camera.getWorldQuaternion(c.quaternion); c.updateMatrixWorld(true);
    const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
    const tgt = gun.localToWorld(new THREE.Vector3(0, 0.0, 0.02));
    const d = new THREE.PerspectiveCamera(35, (W / 2) / H, 0.01, 10); d.layers.enableAll();
    d.position.copy(tgt).add(new THREE.Vector3(...view).normalize().transformDirection(gun.matrixWorld).multiplyScalar(0.38));
    d.up.set(0, 1, 0).transformDirection(gun.matrixWorld); d.lookAt(tgt); d.updateMatrixWorld(true);
    const fog = g.scene.fog; g.scene.fog = null;
    r.setRenderTarget(null); r.setScissorTest(true);
    for (const [k, cam] of [[0, c], [1, d]]) { r.setViewport(k * W / 2, 0, W / 2, H); r.setScissor(k * W / 2, 0, W / 2, H); r.render(g.scene, cam); }
    r.setScissorTest(false); r.setViewport(0, 0, W, H);
    g.scene.fog = fog;
  }, [t, process.env.VIEW ? JSON.parse(process.env.VIEW) : [-0.8, 0.35, 0.5]]);
  const info = await page.evaluate(() => {
    const g = window.__game, w = g.weapon, THREE = g.__THREE;
    const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(gun.matrixWorld).invert();
    const tip = (n, len) => { const js = w.handL.fingers[n]; js[2].updateWorldMatrix(true, false); return new THREE.Vector3(0, 0, -len).applyMatrix4(js[2].matrixWorld).applyMatrix4(inv).toArray().map((x) => +(x * 1000).toFixed(1)); };
    const wb = w.handRootL; wb.updateWorldMatrix(true, false);
    return { thumbTip: tip('thumb', 0.023), indexTip: tip('index', 0.019), slide: +w.slideOffset.toFixed(4) };
  });
  console.log(t, JSON.stringify(info));
  const f = out.replace(/\.png$/, `_${i}.png`);
  await page.screenshot({ path: f });
  files.push(f);
}
await browser.close();
execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}]`).join('')}vstack=${files.length},scale=960:-1`, out]);
for (const f of files) fs.unlinkSync(f);
