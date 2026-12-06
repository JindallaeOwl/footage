// Fit the fist thumb by geometry (RIG_PLAN.md R2a), run from tests/: node hand/thumbfit.mjs <html>
// Capsules from the bench hand bones (hand space, metres); prints the thumb base, middle and tip angles of the best fit
// (env EVAL='[x, mid, tip, yaw, roll]' only measures that thumb)
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11'] });
const page = await browser.newPage();
await page.goto(pathToFileURL(process.argv[2]).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
const res = await page.evaluate((evalX) => {
  const g = window.__game, B = g.dev.bench, T = g.__THREE, H = B.hand;
  B.preset('주먹');
  const P = B.pose;
  const MCC = { index: [0, 0], middle: [-0.04, 0], ring: [-0.22, -0.08], pinky: [-0.42, -0.22] };
  const LEN = { index: [0.042, 0.025, 0.019], middle: [0.046, 0.028, 0.020], ring: [0.043, 0.027, 0.019], pinky: [0.033, 0.020, 0.017] };
  const R = { index: [0.0088, 0.0080, 0.0073, 0.0064], middle: [0.0091, 0.0083, 0.0075, 0.0066], ring: [0.0086, 0.0078, 0.0071, 0.0062], pinky: [0.0077, 0.0071, 0.0065, 0.0057] };
  const setRot = (b, x, y, z) => { const s = b.userData.base; b.rotation.set(s.x + x, s.y + y, s.z + z, 'YXZ'); };
  for (const n of ['index', 'middle', 'ring', 'pinky']) {
    const v = P[n], js = H.fingers[n];
    for (let k = 0; k < 3; k++) js[k].rotation.x = js[k].userData.base.x + v[k];
    js[0].rotation.y = js[0].userData.base.y + v[3];
    const b = H.mc[n]; b.rotation.x = b.userData.base.x + v[5] + MCC[n][0] * P.cup; b.rotation.z = b.userData.base.z + v[6] + MCC[n][1] * P.cup;
  }
  const inv = new T.Matrix4();
  const loc = (b, z = 0) => { H.mesh.updateMatrixWorld(true); return new T.Vector3(0, 0, z).applyMatrix4(b.matrixWorld).applyMatrix4(inv); };
  H.mesh.updateMatrixWorld(true); inv.copy(H.mesh.matrixWorld).invert();
  // finger + palm capsules (fixed)
  const caps = {};
  for (const n of ['index', 'middle', 'ring', 'pinky']) {
    const [a, b, c] = H.fingers[n];
    caps[n + '0'] = [loc(a), loc(b), (R[n][0] + R[n][1]) / 2];
    caps[n + '1'] = [loc(b), loc(c), (R[n][1] + R[n][2]) / 2];
    caps[n + '2'] = [loc(c), loc(c, -LEN[n][2]), (R[n][2] + R[n][3]) / 2];
    caps[n + 'P'] = [loc(H.mc[n]), loc(a), 0.0115];
  }
  const segDist = (p1, q1, p2, q2) => {
    const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), c = d1.dot(r), b = d1.dot(d2), den = a * e - b * b;
    let s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
    let t = (b * s + f) / e;
    if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    segDist.pa = p1.clone().addScaledVector(d1, s); segDist.pb = p2.clone().addScaledVector(d2, t);
    return segDist.pa.distanceTo(segDist.pb);
  };
  // dorsal (back) direction of a finger bone in hand space
  const dorsal = (b) => new T.Vector3(0, 1, 0).transformDirection(b.matrixWorld).transformDirection(inv).normalize();
  const side = (A, C, b) => { segDist(A[0], A[1], C[0], C[1]); const v = segDist.pa.clone().sub(segDist.pb).normalize(); return v.dot(dorsal(b)); };
  const [t0, t1, t2] = H.fingers.thumb;
  const thumbCaps = (x) => {
    setRot(t0, x[0], x[3], x[4]); t1.rotation.x = t1.userData.base.x + x[1]; t2.rotation.x = t2.userData.base.x + x[2];
    return [[loc(t0), loc(t1), 0.0129], [loc(t1), loc(t2), 0.0093], [loc(t2), loc(t2, -0.0156), 0.0081]];
  };
  const gap = (A, C) => (segDist(A[0], A[1], C[0], C[1]) - A[2] - C[2]) * 1000; // mm
  const dirDot = (A, C) => A[1].clone().sub(A[0]).normalize().dot(C[1].clone().sub(C[0]).normalize());
  const LO = [-0.8, -1.0, -1.4, -1.6, -0.6], HI = [0.9, 0.1, 0.2, 0.9, 2.4];
  const cost = (x) => {
    const tc = thumbCaps(x);
    let c = gap(tc[2], caps.middle1) ** 2;   // tip bone on the middle finger's middle bone (the middle one only must not pass through)
    c += 4 * dirDot(tc[2], caps.middle1) ** 2 * 25;                          // lies across, not along
    // on the outside (back) of those middle bones, not curled in under them
    { segDist(tc[2][0], tc[2][1], caps.middle1[0], caps.middle1[1]); const u = segDist.pb.distanceTo(caps.middle1[0]) / caps.middle1[0].distanceTo(caps.middle1[1]); c += 300 * Math.max(0, u - 0.3) ** 2; }
    for (const [A, C, b] of [[tc[2], caps.middle1, H.fingers.middle[1]]]) { const sd = side(A, C, b); if (sd < 0.6) c += 100 * (0.6 - sd) ** 2; }
    for (let i = 0; i < 3; i++) for (const [k, C] of Object.entries(caps)) {
      if (i === 0 && k.endsWith('P')) continue;                              // the base sits in the thenar
      const gg = gap(tc[i], C); if (gg < 0) c += 20 * gg * gg;
    }
    return c;
  };
  // many random starts, each polished by coordinate descent; keep the best
  const rnd = (a, b) => a + Math.random() * (b - a);
  const polish = (x) => {
    let c = cost(x), step = 0.2;
    while (step > 0.002) {
      let imp = false;
      for (let k = 0; k < 5; k++) for (const s of [step, -step]) {
        const y = x.slice(); y[k] = Math.min(HI[k], Math.max(LO[k], y[k] + s)); const cy = cost(y); if (cy < c) { c = cy; x = y; imp = true; }
      }
      if (!imp) step /= 2;
    }
    return [x, c];
  };
  let best = null, bc = Infinity;
  const seeds = [];
  for (let i = 0; i < 6000; i++) { const x = LO.map((l, k) => rnd(l, HI[k])); seeds.push([cost(x), x]); }
  seeds.sort((a, b) => a[0] - b[0]);
  if (evalX) { best = evalX; bc = cost(evalX); } else for (const [, x0] of seeds.slice(0, 40)) { const [x, c] = polish(x0); if (c < bc) { bc = c; best = x; } }
  const tc = thumbCaps(best);
  segDist(tc[2][0], tc[2][1], caps.middle1[0], caps.middle1[1]);
  const report = { u: segDist.pb.distanceTo(caps.middle1[0]) / caps.middle1[0].distanceTo(caps.middle1[1]), sideM: side(tc[2], caps.middle1, H.fingers.middle[1]), sideI: side(tc[1], caps.index1, H.fingers.index[1]), distalOnMiddle: gap(tc[2], caps.middle1), proxOnIndex: gap(tc[1], caps.index1), across: dirDot(tc[2], caps.middle1), worst: {} };
  for (let i = 0; i < 3; i++) for (const [k, C] of Object.entries(caps)) { if (i === 0 && k.endsWith('P')) continue; const gg = gap(tc[i], C); if (gg < 0.5) report.worst[`t${i}-${k}`] = +gg.toFixed(1); }
  return { best: best.map((v) => +v.toFixed(3)), cost: bc, report };
}, process.env.EVAL ? JSON.parse(process.env.EVAL) : null);
console.log(JSON.stringify(res, null, 1));
await browser.close();
