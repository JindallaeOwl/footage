// Fits the reload gun pose offsets (gp[0..5]) so the projected slide nose and slide top-edge angle match
// measurements from the reference. usage: node fit.mjs html meas.json out.json
import { chromium } from 'file:///D:/Owl/footage/tests/node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, measFile, outFile] = process.argv.slice(2);
const meas = JSON.parse(fs.readFileSync(measFile, 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(600000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const res = await page.evaluate(([meas, opt]) => {
  Object.assign(globalThis, opt);
  const g = window.__game, w = g.weapon, THREE = g.__THREE;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const real = w.update.bind(w); w.update = () => {};
  const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
  const audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  const step = (d, t) => real(d, t, 0, 0, gait, false, 0, 0, 0, audio);
  // phase 1: prior = what the current keyframes produce
  w.ammo = 0;
  for (let i = 0; i < 30; i++) step(1 / 60, 0);
  const last = [0, 0, 0, 0, 0, 0];
  w.reloadSpring.forEach((s, i) => { const o = s.step.bind(s); s.step = (dt, tg) => (last[i] = o(dt, tg)); });
  w.startReload(audio);
  const prior = {}; let T = 0; const times = meas.map((m) => m[0]);
  for (const t of times) { while (T < t - 1e-6) { const d = Math.min(1 / 60, t - T); step(d, 0); T += d; } prior[t] = last.slice(); }
  // phase 2: drive gp directly with the reload pose base (reloadW = 1)
  const gp = [0, 0, 0, 0, 0, 0];
  w.reloadSpring.forEach((s, i) => { s.step = () => gp[i]; });
  w.reloading = true; w.reloadType = 'empty'; w.updateReload = () => null;
  w.startReload = () => {};
  const settle = () => { w.reloadW = 1; w.reloading = true; w.aimW = 0; for (const c in w.kick) w.kick[c].reset && w.kick[c].reset(); };
  for (let i = 0; i < 120; i++) { settle(); step(1 / 60, 0); }
  const cam = g.camera.clone(); cam.fov = 72; cam.aspect = 16 / 9; cam.updateProjectionMatrix();
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  const proj = (p, slide) => {
    settle(); step(1 / 240, 0);
    w.gunGroup.updateWorldMatrix(true, false);
    g.camera.getWorldPosition(cam.position); g.camera.getWorldQuaternion(cam.quaternion); cam.updateMatrixWorld(true);
    A.set(0, 0.026, -0.158 + slide).applyMatrix4(w.gunGroup.matrixWorld).project(cam);
    B.set(0, 0.026, (globalThis.__rear ? 0.023 : 0.0) + slide).applyMatrix4(w.gunGroup.matrixWorld).project(cam);
    const ax = (A.x + 1) / 2, ay = (1 - A.y) / 2, bx = (B.x + 1) / 2, by = (1 - B.y) / 2;
    return { x: ax, y: ay, ang: Math.atan2((by - ay) * 9, (bx - ax) * 16) * 180 / Math.PI, bx, by, behind: A.z > 1 || B.z > 1 };
  };
  const sig = [0.06, 0.06, globalThis.__zsig || 0.012, 0.6, 0.6, 0.6];
  const out = [];
  let prev = null;
  const ZB = globalThis.__zbias || 0;
  for (const [t, mx, my, mang, rx, ry, extras] of meas) {
    globalThis.__rear = false;
    const slide = t < 1.057 ? 0.036 : 0;
    const pr = prior[t].slice(); pr[2] += ZB;
    const cost = (v) => {
      for (let i = 0; i < 6; i++) gp[i] = v[i];
      const p = proj(gp, slide);
      let c = ((p.x - mx) / 0.008) ** 2 + ((p.y - my) / 0.008) ** 2 + ((p.ang - mang) / 3) ** 2;
      if (extras) for (const [lx, ly, lz, sx, sy] of extras) { const E = new THREE.Vector3(lx, ly, lz).applyMatrix4(w.gunGroup.matrixWorld).project(cam); c += (((E.x + 1) / 2 - sx) / 0.01) ** 2 + (((1 - E.y) / 2 - sy) / 0.01) ** 2; }
      if (rx != null) { globalThis.__rear = true; const q = proj(gp, slide); globalThis.__rear = false; c += ((q.bx - rx) / 0.012) ** 2 + ((q.by - ry) / 0.012) ** 2; }
      for (let i = 0; i < 6; i++) c += ((v[i] - pr[i]) / sig[i]) ** 2;
      if (prev) for (let i = 0; i < 6; i++) c += 0.0 * ((v[i] - prev[i]) / sig[i]) ** 2;
      return c;
    };
    // Nelder-Mead
    const nm = (x0, sc) => {
      const n = 6, scale = sc || [0.02, 0.02, 0.01, 0.2, 0.05, 0.2];
      let S = [x0.slice()]; for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += scale[i]; S.push(x); }
      let F = S.map(cost);
      for (let it = 0; it < 3000; it++) {
        const idx = F.map((f, i) => i).sort((a, b) => F[a] - F[b]); S = idx.map((i) => S[i]); F = idx.map((i) => F[i]);
        const c = new Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
        const xr = c.map((v, j) => v + (v - S[n][j])), fr = cost(xr);
        if (fr < F[0]) { const xe = c.map((v, j) => v + 2 * (v - S[n][j])), fe = cost(xe); if (fe < fr) { S[n] = xe; F[n] = fe; } else { S[n] = xr; F[n] = fr; } }
        else if (fr < F[n - 1]) { S[n] = xr; F[n] = fr; }
        else { const xc = c.map((v, j) => v + 0.5 * (S[n][j] - v)), fc = cost(xc);
          if (fc < F[n]) { S[n] = xc; F[n] = fc; } else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); F[i] = cost(S[i]); } } }
        if (Math.max(...F) - Math.min(...F) < 1e-7) break;
      }
      return { x: S[0], f: F[0] };
    };
    let best = nm(pr.slice());
    if (prev) { const b2 = nm(prev.slice()); if (b2.f < best.f) best = b2; }
    best = nm(best.x, [0.005,0.005,0.003,0.05,0.02,0.05]); best = nm(best.x, [0.002,0.002,0.001,0.02,0.01,0.02]);
    for (let i = 0; i < 6; i++) gp[i] = best.x[i];
    const p = proj(gp, slide);
    for (let i = 0; i < 6; i++) gp[i] = pr[i];
    const p0 = proj(gp, slide);
    prev = best.x;
    out.push({ t, gp: best.x.map((v) => +v.toFixed(4)), prior: pr.map((v) => +v.toFixed(4)), got: [+p.x.toFixed(3), +p.y.toFixed(3), +p.ang.toFixed(1)], want: [mx, my, mang], gotRear: (()=>{ globalThis.__rear = true; for (let i = 0; i < 6; i++) gp[i] = best.x[i]; const q = proj(gp, slide); globalThis.__rear = false; return [+q.bx.toFixed(3), +q.by.toFixed(3)]; })(), priorGot: [+p0.x.toFixed(3), +p0.y.toFixed(3), +p0.ang.toFixed(1)] });
  }
  return out;
}, [meas, JSON.parse(process.env.OPT || '{}')]);
fs.writeFileSync(outFile, JSON.stringify(res, null, 0).replace(/\},\{/g, '},\n{'));
await browser.close();
for (const r of res) console.log(r.t, 'want', r.want.join(','), 'got', r.got.join(','), 'prior', r.priorGot.join(','));
