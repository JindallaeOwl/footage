// Renders the viewmodel from six angles with bright debug lighting.
// usage: node vm.mjs <html> <out.png> [tweak.js]  (tweak.js runs in the page with `w` = weapon before rendering)
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, out, tweakFile] = process.argv.slice(2);
const tweak = tweakFile ? fs.readFileSync(tweakFile, 'utf8') : '';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game || document.getElementById('start-action').textContent.includes('FAILED'));
if (errors.length) console.log('ERRORS', errors);
const ok = await page.evaluate(() => !!window.__game);
if (!ok) { console.log('game failed to init'); await browser.close(); process.exit(1); }
await page.evaluate(() => {
  const g = window.__game;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay, #hud-osd').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
});
await page.waitForTimeout(600);
const stats = await page.evaluate((tweak) => {
  const g = window.__game, w = g.weapon, THREE = g.__THREE;
  if (tweak) new Function('w', 'g', tweak)(w, g);
  g.composer.render = () => {};
  w.update(0, 0, 0, 0, { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, false, 0, 0, 0, g.audio);
  const r = g.renderer;
  const scene = g.scene;
  const cam = g.camera;
  const dbg = new THREE.PerspectiveCamera(28, 400 / 400, 0.01, 10);
  dbg.layers.enableAll();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 2.2);
  const dir = new THREE.DirectionalLight(0xffffff, 1.6);
  hemi.layers.enableAll(); dir.layers.enableAll();
  scene.add(hemi, dir, dir.target);
  const bg = scene.background, fog = scene.fog;
  scene.background = new THREE.Color(0x6a6f72); scene.fog = null;
  const W = r.domElement.width, H = r.domElement.height;
  r.setRenderTarget(null);
  r.setScissorTest(true);
  const gun = w.gunGroup;
  gun.updateWorldMatrix(true, true);
  const target = gun.localToWorld(new THREE.Vector3(...(g.__target || [0, -0.05, 0.02])));
  const views = g.__views || [
    ['game', null],
    ['right', [1, 0.1, 0.05]],
    ['left', [-1, 0.1, 0.05]],
    ['back-top', [0.15, 0.7, 1]],
    ['front-low', [-0.5, -0.35, -1]],
    ['under-right', [0.6, -0.8, 0.3]],
  ];
  const cols = g.__cols || 3, rows = Math.ceil(views.length / cols); const cw = W / cols, ch = H / rows;
  views.forEach(([name, off], i) => {
    const x = (i % cols) * cw, y = (rows - 1 - Math.floor(i / cols)) * ch;
    r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch);
    let c;
    if (!off) {
      c = cam.clone(); c.layers.set(1); c.fov = g.vmPass ? g.vmPass.vmCamera.fov : c.fov; c.aspect = cw / ch; c.updateProjectionMatrix();
      cam.getWorldPosition(c.position); cam.getWorldQuaternion(c.quaternion);
      c.updateMatrixWorld(true);
    } else {
      c = dbg; c.aspect = cw / ch; c.updateProjectionMatrix();
      const o = new THREE.Vector3(...off).normalize().transformDirection(gun.matrixWorld).multiplyScalar(g.__dist || 0.62);
      c.position.copy(target).add(o);
      c.up.set(0, 1, 0).transformDirection(gun.matrixWorld);
      c.lookAt(target);
      c.updateMatrixWorld(true);
    }
    dir.position.copy(c.position).add(new THREE.Vector3(0.3, 0.5, 0.2)); dir.target.position.copy(target);
    dir.target.updateMatrixWorld();
    r.autoClear = true;
    r.render(scene, c);
  });
  r.setScissorTest(false); r.setViewport(0, 0, W, H);
  scene.remove(hemi, dir, dir.target);
  scene.background = bg; scene.fog = fog;
  return { calls: r.info.render.calls, tris: r.info.render.triangles };
}, tweak);
await page.screenshot({ path: out });
console.log(JSON.stringify(stats), errors.length ? errors : '');
await browser.close();
