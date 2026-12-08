// Hand-pose sketching: opens the page once in the aimed pose (bright), then for each tweak file restores the
// committed grip, runs the tweak as fn(w, g, THREE, H) and screenshots the view next to the reference (yt_9.png).
// H holds helpers: H.hand(side, {wrist, fwd, back}) sets a hand frame directly (gun space: x right, y up, z back),
// H.frames() reports the current frames and the camera in gun space.
// usage (from tests/grip): node pose.mjs <html> <outPrefix> a.js [b.js ...]   -> <outPrefix>_a.png ...
// A tweak may return a value; it is printed. VIEWS=1 adds coloured-hand side views, ZOOM=<render script> a close-up.
import { chromium } from '../node_modules/playwright-core/index.mjs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const [file, prefix, ...tweaks] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1180, height: 664 } });
p.setDefaultTimeout(180000);
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(pathToFileURL(file).href, { timeout: 180000 });
await p.waitForFunction(() => window.__game);
const fitSrc = fs.readFileSync(fileURLToPath(new URL('../gripfit.js', import.meta.url)), 'utf8');
await p.evaluate((fitSrc) => {
  const g = window.__game, THREE = g.__THREE, w = g.weapon;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.resetPlayer();
  g.playerPos.set(0, 1.56, (9 - 11) * 3.2);
  const h = new THREE.HemisphereLight(0xffffff, 0x666666, 2.4); h.layers.enableAll(); g.scene.add(h);
  g.scene.fog = null;
  w.aiming = true;
  g.__grip0 = JSON.stringify(w.grip);
  const V = (a) => new THREE.Vector3().fromArray(a).normalize();
  const r3 = (v) => v.toArray().map((x) => +x.toFixed(3));
  g.__H = {
    // fwd = wrist -> knuckles, back = back of the hand; the knuckle line follows from them
    hand(side, c) {
      const G = w.grip[side];
      if (c.wrist) G.wrist = c.wrist;
      if (c.fwd && c.back) {
        const F = V(c.fwd), B = V(c.back);
        B.addScaledVector(F, -B.dot(F)).normalize();
        const K = side === 'R' ? new THREE.Vector3().crossVectors(F, B) : new THREE.Vector3().crossVectors(B, F);
        G.knuckles = r3(K); G.back = r3(B); G.rot = [0, 0, 0];
      }
      // anchor: [canonical right-hand point (root-local, metres), gun-space point] -> solves the wrist position
      if (c.anchor) {
        w.applyGrip();
        const root = side === 'R' ? w.handRootR : w.handRootL;
        const lp = new THREE.Vector3().fromArray(c.anchor[0]);
        if (side === 'L') lp.x = -lp.x;
        lp.applyQuaternion(root.quaternion);
        G.wrist = new THREE.Vector3().fromArray(c.anchor[1]).sub(lp).toArray().map((x) => +x.toFixed(4));
      }
    },
    // three points: wrist, index knuckle, little-finger knuckle (gun space); the knuckle line is squared to the palm
    pts(side, c) {
      const W = new THREE.Vector3().fromArray(c.wrist), I = new THREE.Vector3().fromArray(c.mcpI), P = new THREE.Vector3().fromArray(c.mcpP);
      const F = I.clone().add(P).multiplyScalar(0.5).sub(W).normalize();
      const K = P.clone().sub(I); K.addScaledVector(F, -K.dot(F)).normalize();
      const B = side === 'R' ? new THREE.Vector3().crossVectors(K, F) : new THREE.Vector3().crossVectors(F, K);
      this.hand(side, { wrist: c.wrist, fwd: F.toArray(), back: B.toArray() });
    },
    // finger fit only (wrist and hand frame stay as set): flags as in gripfit.js, e.g. { __sides: ['R'] }
    fit(opts = {}) {
      const flags = { __lockWrist: 1, __lockRot: 1, __noPts: 1, __keepPts: ['thumb'], ...opts };
      Object.assign(g, flags);
      const r = new Function('w', 'g', fitSrc)(w, g);
      for (const k of Object.keys(flags)) delete g[k];
      const out = {};
      for (const k of Object.keys(r)) out[k] = { fingers: r[k].fingers, contact: r[k].contact, terms: r[k].terms, miss: r[k].miss, wrist: r[k].wrist, rot: r[k].rot };
      return out;
    },
    frames() {
      w.applyGrip();
      w.gunGroup.updateWorldMatrix(true, true);
      const inv = new THREE.Matrix4().copy(w.gunGroup.matrixWorld).invert();
      const out = {};
      for (const [k, root] of [['R', w.handRootR], ['L', w.handRootL]]) {
        const m = new THREE.Matrix4().multiplyMatrices(inv, root.matrixWorld);
        const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3();
        m.extractBasis(x, y, z);
        out[k] = { wrist: r3(new THREE.Vector3().setFromMatrixPosition(m)), fwd: r3(z.negate()), back: r3(y), knuckles: r3(k === 'R' ? x : x.negate()) };
      }
      out.cam = r3(new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().multiplyMatrices(inv, g.camera.matrixWorld)));
      return out;
    }
  };
}, fitSrc);
await p.waitForTimeout(5000);
const ref = fileURLToPath(new URL('./yt_9.png', import.meta.url));
for (const tw of tweaks.length ? tweaks : [null]) {
  const src = tw ? fs.readFileSync(tw, 'utf8') : 'return H.frames();';
  const res = await p.evaluate((src) => {
    const g = window.__game, w = g.weapon;
    const g0 = JSON.parse(g.__grip0);
    for (const k of Object.keys(g0)) w.grip[k] = g0[k];
    const r = new Function('w', 'g', 'THREE', 'H', src)(w, g, g.__THREE, g.__H);
    w.applyGrip();
    return r === undefined ? null : r;
  }, src);
  await p.waitForTimeout(700);
  const wa = await p.evaluate((src) => new Function('w', 'g', src)(window.__game.weapon, window.__game), fs.readFileSync(fileURLToPath(new URL('./wristang.js', import.meta.url)), 'utf8'));
  const name = tw ? path.basename(tw, '.js') : 'base';
  console.log(name, 'wrist bend deg', JSON.stringify(wa));
  const full = `${prefix}_${name}_full.png`, out = `${prefix}_${name}.png`;
  await p.screenshot({ path: full });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', ref, '-i', full, '-filter_complex', '[0]scale=1180:664[a];[a][1]hstack', out]);
  if (process.env.VIEWS) {
    // colored hands (right red, left blue) from the game camera and three sides
    await p.evaluate(() => {
      const g = window.__game, w = g.weapon, THREE = g.__THREE, r = g.renderer, scene = g.scene, cam = g.camera;
      g.__cr = g.__cr || g.composer.render; g.composer.render = () => {};
      const mR = w.handR.mesh.material, mL = w.handL.mesh.material;
      w.handR.mesh.material = new THREE.MeshStandardMaterial({ color: 0xc04040, roughness: 0.7 });
      w.handL.mesh.material = new THREE.MeshStandardMaterial({ color: 0x4060c0, roughness: 0.7 });
      const dbg = new THREE.PerspectiveCamera(30, 1, 0.01, 10); dbg.layers.enableAll();
      const dir = new THREE.DirectionalLight(0xffffff, 1.6); dir.layers.enableAll(); scene.add(dir, dir.target);
      const bg = scene.background; scene.background = new THREE.Color(0x6a6f72);
      const W = r.domElement.width, H = r.domElement.height, cw = W / 2, ch = H / 2;
      const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
      const target = gun.localToWorld(new THREE.Vector3(0.01, -0.06, 0.03));
      const views = [null, [0.15, 0.55, 1], [1, 0.25, 0.25], [-0.9, 0.2, 0.5]];
      r.setScissorTest(true);
      views.forEach((off, i) => {
        const x = (i % 2) * cw, y = (1 - Math.floor(i / 2)) * ch;
        r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch);
        let c;
        if (!off) {
          c = cam.clone(); c.layers.set(1); c.fov = g.vmPass.vmCamera.fov; c.aspect = cw / ch; c.updateProjectionMatrix();
          cam.getWorldPosition(c.position); cam.getWorldQuaternion(c.quaternion); c.updateMatrixWorld(true);
        } else {
          c = dbg; c.aspect = cw / ch; c.updateProjectionMatrix();
          c.position.copy(target).add(new THREE.Vector3(...off).normalize().transformDirection(gun.matrixWorld).multiplyScalar(0.42));
          c.up.set(0, 1, 0).transformDirection(gun.matrixWorld); c.lookAt(target); c.updateMatrixWorld(true);
        }
        dir.position.copy(c.position).add(new THREE.Vector3(0.3, 0.5, 0.2)); dir.target.position.copy(target); dir.target.updateMatrixWorld();
        r.render(scene, c);
      });
      r.setScissorTest(false); r.setViewport(0, 0, W, H);
      scene.remove(dir, dir.target); scene.background = bg;
      w.handR.mesh.material = mR; w.handL.mesh.material = mL;
    });
    await p.screenshot({ path: `${prefix}_${name}_views.png` });
    await p.evaluate(() => { const g = window.__game; g.composer.render = g.__cr; });
  }
  if (process.env.ZOOM) {
    // real materials up close: ZOOM=<file> runs a render script (w, g, THREE) right before the screenshot
    await p.evaluate((src) => new Function('w', 'g', 'THREE', src)(window.__game.weapon, window.__game, window.__game.__THREE), fs.readFileSync(process.env.ZOOM, 'utf8'));
    await p.screenshot({ path: `${prefix}_${name}_zoom.png` });
    // a render script may leave numbers in g.__report (e.g. pixel counts); they are printed
    const rep = await p.evaluate(() => { const g = window.__game, r = g.__report; delete g.__report; return r || null; });
    if (rep) console.log(name, 'report', JSON.stringify(rep));
    await p.evaluate(() => { const g = window.__game; if (g.__cr) g.composer.render = g.__cr; });
  }
  console.log(name, res === null ? '' : JSON.stringify(res));
}
if (errs.length) console.log('ERR', errs);
await b.close();
