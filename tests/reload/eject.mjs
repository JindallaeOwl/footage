// Old magazine leaving the gun, frame by frame (run from tests/):
//   node reload/eject.mjs <html> [empty|tactical] [out.png]
// With out.png, also a bright outside view of the magwell (from the front left, a little below; gun-relative) at
// every 60 fps frame from 0.05 to 0.37 s, tiled with the game view beside each.
// Prints time, slide distance along the magwell (mm), sliding/free, layer, screen position through the viewmodel lens
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const [file, type = 'empty', outPng] = process.argv.slice(2);
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const rows = await page.evaluate(([type, shoot]) => {
  document.querySelectorAll('.overlay, #hud-osd').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  const g = window.__game, w = g.weapon;
  w.reloadVarForce = { speed: 1, jitter: [0, 0, 0] };
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const step = w.update.bind(w); w.update = () => {};
  const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = type === 'empty' ? 0 : 5;
  for (let i = 0; i < 30; i++) step(1 / 60, 0, 0, 0, gait, false, 0, 0, 0, audio);
  w.startReload(audio);
  const THREE = g.__THREE, vc = g.camera.clone(); vc.fov = g.vmPass.vmCamera.fov;
  const out = [];
  let mag = null;
  window.__eject = { step, gait, audio, mag: null };
  if (shoot) {
    const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 2.0); hemi.layers.enableAll();
    const dir = new THREE.DirectionalLight(0xffffff, 1.4); dir.layers.enableAll(); dir.position.set(1, 3, 2);
    g.scene.add(hemi, dir); g.scene.background = new THREE.Color(0x6a6f72);
    return [];
  }
  for (let i = 1; i <= 50; i++) {
    step(1 / 60, i / 60, 0, 0, gait, false, 0, 0, 0, audio);
    if (!mag && w.droppedMags.length) mag = w.droppedMags[w.droppedMags.length - 1];
    if (!mag) { out.push([i / 60, '-']); continue; }
    g.camera.getWorldPosition(vc.position); g.camera.getWorldQuaternion(vc.quaternion); vc.aspect = 16 / 9; vc.updateProjectionMatrix(); vc.updateMatrixWorld(true);
    const p = mag.mesh.position.clone().project(vc);
    out.push([i / 60, (mag.d * 1000).toFixed(1), mag.sliding ? 'slide' : 'free', mag.vm ? 'vm' : 'world', p.x.toFixed(2), p.y.toFixed(2), mag.vel ? mag.vel.length().toFixed(2) : '', mag.ang ? mag.ang.length().toFixed(1) : '']);
  }
  return out;
}, [type, !!outPng]);
if (outPng) {
  const files = [];
  for (let i = 1; i <= 22; i++) {
    await page.evaluate(([i, view]) => {
      const g = window.__game, w = g.weapon, E = window.__eject, THREE = g.__THREE, r = g.renderer;
      E.step(1 / 60, i / 60, 0, 0, E.gait, false, 0, 0, 0, E.audio);
      const W = r.domElement.width, H = r.domElement.height;
      const c = g.camera.clone(); c.layers.set(1); c.fov = g.vmPass.vmCamera.fov; c.aspect = (W / 2) / H; c.updateProjectionMatrix();
      g.camera.getWorldPosition(c.position); g.camera.getWorldQuaternion(c.quaternion); c.updateMatrixWorld(true);
      const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
      const tgt = gun.localToWorld(new THREE.Vector3(0, -0.11, 0.03));
      const d = new THREE.PerspectiveCamera(40, (W / 2) / H, 0.01, 10); d.layers.enableAll();
      d.position.copy(tgt).add(new THREE.Vector3(...view).normalize().transformDirection(gun.matrixWorld).multiplyScalar(0.55));
      d.up.set(0, 1, 0).transformDirection(gun.matrixWorld); d.lookAt(tgt); d.updateMatrixWorld(true);
      const fog = g.scene.fog; g.scene.fog = null;
      r.setRenderTarget(null); r.setScissorTest(true);
      for (const [k, cam] of [[0, c], [1, d]]) { r.setViewport(k * W / 2, 0, W / 2, H); r.setScissor(k * W / 2, 0, W / 2, H); r.render(g.scene, cam); }
      r.setScissorTest(false); r.setViewport(0, 0, W, H);
      g.scene.fog = fog;
    }, [i, process.env.VIEW ? JSON.parse(process.env.VIEW) : [-0.75, -0.25, -0.6]]);
    if (i < 3) continue;
    const f = outPng.replace(/\.png$/, `_${i}.png`);
    await page.screenshot({ path: f });
    files.push(f);
  }
  const font = 'reload/arial.ttf';
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex',
    files.map((_, k) => `[${k}]drawtext=fontfile=${font}:text='${Math.round((k + 3) * 1000 / 60)} ms':x=8:y=8:fontsize=28:fontcolor=yellow[v${k}]`).join(';') + ';' +
    files.map((_, k) => `[v${k}]`).join('') + `xstack=inputs=${files.length}:grid=5x${Math.ceil(files.length / 5)}:fill=black,scale=1920:-1`, '-update', '1', outPng]);
  // the same frames as a GIF at 1/4 speed (for the user)
  const list = outPng.replace(/\.png$/, '_list.txt');
  const fwd = (f) => path.resolve(f).split(path.sep).join('/');
  fs.writeFileSync(list, files.map((f) => `file '${fwd(f)}'\nduration ${4 / 60}`).join('\n') + `\nfile '${fwd(files.at(-1))}'\nduration 0.8\n`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'scale=960:-1,split[a][b];[a]palettegen[p];[b][p]paletteuse', outPng.replace(/\.png$/, '.gif')]);
  fs.unlinkSync(list);
  for (const f of files) fs.unlinkSync(f);
}
await browser.close();
for (const r of rows) console.log(r.map((v, j) => (j === 0 ? v.toFixed(3) : v)).join('\t'));
