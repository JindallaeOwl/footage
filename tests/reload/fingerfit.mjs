// Fits support-hand finger angles (and optionally a gun-space shift of the hand) at chosen reload moments so the glove
// does not go into the firing hand or the pistol, staying as close as possible to the current pose.
// Real surfaces: left glove vertices, right glove hashed surface, pistol outlines.
// usage: node reload/fingerfit.mjs <html> <opts.json>
//   opts: { type, times: [..], pose: 'holdMag', fingers: ['thumb','index'], shift: false|[range mm], step: 0.1 }
import { chromium } from 'file:///D:/Owl/footage/tests/node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, optFile] = process.argv.slice(2);
const opts = JSON.parse(fs.readFileSync(optFile, 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(900000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const res = await page.evaluate((opts) => {
  const g = window.__game, w = g.weapon, T = g.__THREE;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const step = w.update.bind(w); w.update = () => {};
  const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = opts.type === 'tactical' ? 5 : 0;
  for (let i = 0; i < 30; i++) step(1 / 60, 0, 0, 0, gait, false, 0, 0, 0, audio);
  w.startReload(audio);
  // record, per sample time: left hand transform (gun space), finger pose, slide offset
  const snaps = [];
  let t = 0;
  const times = opts.times.slice().sort((a, b) => a - b);
  for (const ts of times) {
    while (t < ts - 1e-6) { step(1 / 60, t, 0, 0, gait, false, 0, 0, 0, audio); t += 1 / 60; }
    const seg = w._seg;
    snaps.push({ t: +t.toFixed(3), pos: w.leftHand.position.clone(), quat: w.leftHand.quaternion.clone(), slide: w.slideOffset, a: seg.a, b: seg.b, e: seg.e });
  }
  const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
  const inv = new T.Matrix4().copy(gun.matrixWorld).invert();
  // pistol SDF (mm)
  const sd2 = (pts, u, y) => { let d = Infinity, s = 1; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, ay] = pts[j], [bx, by] = pts[i]; const ex = bx - ax, ey = by - ay, wx = u - ax, wy = y - ay; const tt = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))); const dx = wx - ex * tt, dy = wy - ey * tt; d = Math.min(d, dx * dx + dy * dy); const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s; } return s * Math.sqrt(d); };
  const ext = (pts, hw, r) => { const P = pts.map(([u, y]) => [u * 1000, y * 1000]); return (x, y, u) => { const a = sd2(P, u, y) + r, b = Math.abs(x) - hw + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; }; };
  const frame = ext([[0.149, -0.0005], [0.151, -0.020], [0.079, -0.021], [0.077, -0.044], [0.071, -0.050], [0.036, -0.0505], [0.024, -0.042], [0.020, -0.040], [0.0000, -0.0976], [-0.0472, -0.0812], [-0.0425, -0.063], [-0.0295, -0.030], [-0.0335, -0.019], [-0.038, -0.011], [-0.032, -0.004], [-0.022, -0.0005]], 11.75, 1.8);
  const hole = ext([[0.0705, -0.025], [0.0705, -0.0415], [0.064, -0.0455], [0.037, -0.0455], [0.0285, -0.038], [0.0305, -0.025]], 30, 0);
  const grip = ext([[0.0175, -0.0385], [-0.0005, -0.0945], [-0.0432, -0.0795], [-0.0395, -0.063], [-0.0262, -0.0315], [-0.012, -0.024], [0.006, -0.0255]], 15.25, 4.5);
  const slideS = ext([[-0.026, 0.0], [0.150, 0.0], [0.1605, 0.0105], [0.1605, 0.0215], [0.1565, 0.026], [-0.023, 0.026], [-0.026, 0.0225]], 12.75, 2.7);
  const light = ext([[0.083, -0.0212], [0.144, -0.0212], [0.144, -0.0425], [0.095, -0.0425], [0.082, -0.033]], 12.75, 2.5);
  // right glove surface grid (static in gun space once the reload has started)
  const rgrid = new Map(), CELL = 6;
  {
    const rm = w.handR.mesh; rm.updateMatrixWorld(true);
    const pa = rm.geometry.attributes.position, n = pa.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), idx = rm.geometry.index, vt = new T.Vector3();
    for (let i = 0; i < n; i++) { rm.getVertexPosition(i, vt); vt.applyMatrix4(rm.matrixWorld).applyMatrix4(inv); P[i * 3] = vt.x * 1000; P[i * 3 + 1] = vt.y * 1000; P[i * 3 + 2] = -vt.z * 1000; }
    const tri = idx ? idx.count / 3 : n / 3;
    for (let k = 0; k < tri; k++) {
      const a = idx ? idx.getX(k * 3) : k * 3, b = idx ? idx.getX(k * 3 + 1) : k * 3 + 1, c = idx ? idx.getX(k * 3 + 2) : k * 3 + 2;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
      const nx = -(uy * wz - uz * wy), ny = -(uz * wx - ux * wz), nz = -(ux * wy - uy * wx);
      for (const q of [a, b, c]) { N[q * 3] += nx; N[q * 3 + 1] += ny; N[q * 3 + 2] += nz; }
    }
    for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; const e = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3] / l, N[i * 3 + 1] / l, N[i * 3 + 2] / l]; const k = `${Math.floor(e[0] / CELL)},${Math.floor(e[1] / CELL)},${Math.floor(e[2] / CELL)}`; if (!rgrid.has(k)) rgrid.set(k, []); rgrid.get(k).push(e); }
  }
  const handSD = (q) => { const cx = Math.floor(q[0] / CELL), cy = Math.floor(q[1] / CELL), cz = Math.floor(q[2] / CELL); let best = Infinity, be = null; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const L = rgrid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!L) continue; for (const e of L) { const d2 = (q[0] - e[0]) ** 2 + (q[1] - e[1]) ** 2 + (q[2] - e[2]) ** 2; if (d2 < best) { best = d2, be = e; } } } if (!be) return 6; const al = (q[0] - be[0]) * be[3] + (q[1] - be[1]) * be[4] + (q[2] - be[2]) * be[5]; return al < 0 ? al : Math.sqrt(best); };
  // left glove vertices by part
  const gm = w.handL.mesh, ga = gm.geometry, gsi = ga.attributes.skinIndex, gsw = ga.attributes.skinWeight;
  const PART = (b) => (b <= 1 ? 'palm' : b === 2 ? 'cuff' : ['index', 'middle', 'ring', 'pinky', 'thumb'][Math.floor((b - 3) / 3)]);
  const parts = {};
  for (let i = 0; i < gsi.count; i += 2) { let bb = 0, bw = -1; for (let k = 0; k < 4; k++) if (gsw.getComponent(i, k) > bw) { bw = gsw.getComponent(i, k); bb = gsi.getComponent(i, k); } (parts[PART(bb)] || (parts[PART(bb)] = [])).push(i); }
  const vv = new T.Vector3();
  const vloc = (i) => { gm.getVertexPosition(i, vv); vv.applyMatrix4(gm.matrixWorld).applyMatrix4(inv); return [vv.x * 1000, vv.y * 1000, -vv.z * 1000]; };
  const pens = (snap, which) => {
    const out = {};
    for (const part of which) {
      let pg = 0, ph = 0, deepG = 0, deepH = 0;
      for (const i of parts[part] || []) {
        const q = vloc(i);
        const dg = Math.min(Math.max(frame(...q), -hole(...q)), grip(...q), light(...q), slideS(q[0], q[1], q[2] + snap.slide * 1000));
        const dh = handSD(q);
        if (dg < 0) { pg += dg * dg; deepG = Math.min(deepG, dg); }
        if (dh < 0) { ph += dh * dh; deepH = Math.min(deepH, dh); }
      }
      out[part] = { pg, ph, deepG, deepH };
    }
    return out;
  };
  const poseAt = (snap, cand) => {
    const base = opts.pose ? w.fingerPoses[opts.pose] : null;
    const pa = snap.a.fl === 'grip' ? w.grip.fingersL : w.fingerPoses[snap.a.fl], pb = snap.b.fl === 'grip' ? w.grip.fingersL : w.fingerPoses[snap.b.fl];
    const pose = { cup: 0 };
    for (const n of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      pose[n] = [0, 1, 2, 3, 4].map((j) => (pa[n][j] || 0) + ((pb[n][j] || 0) - (pa[n][j] || 0)) * snap.e);
      if (cand.fingers && cand.fingers[n]) {
        // replace the fitted pose's share: weight = how much of this moment's pose comes from opts.pose
        const wa = snap.a.fl === opts.pose ? 1 - snap.e : 0, wb = snap.b.fl === opts.pose ? snap.e : 0;
        for (let j = 0; j < 5; j++) pose[n][j] += (cand.fingers[n][j] - ((base[n][j]) || 0)) * (wa + wb);
      }
    }
    return pose;
  };
  const place = (snap, shift) => {
    w.leftHand.position.copy(snap.pos);
    if (shift) w.leftHand.position.add(new T.Vector3(shift[0], shift[1], -shift[2]).multiplyScalar(0.001));
    w.leftHand.quaternion.copy(snap.quat);
    w.leftHand.updateMatrixWorld(true);
  };
  const evalCand = (cand, which) => {
    let s = 0; const rep = [];
    for (const snap of snaps) {
      place(snap, cand.shift);
      w.poseSupportFingers(poseAt(snap, cand)); w.leftHand.updateMatrixWorld(true);
      const p = pens(snap, which);
      for (const k in p) s += p[k].pg + p[k].ph;
      rep.push([snap.t, Object.fromEntries(Object.entries(p).map(([k, v]) => [k, [+v.deepG.toFixed(1), +v.deepH.toFixed(1)]]))]);
    }
    return { s, rep };
  };
  const which = opts.check || ['palm', 'index', 'middle', 'ring', 'pinky', 'thumb'];
  const base = opts.pose ? JSON.parse(JSON.stringify(w.fingerPoses[opts.pose])) : {};
  const before = evalCand({}, which);
  // coordinate search over chosen fingers' joints (and the shift), penalising distance from the original pose
  const cand = { fingers: {}, shift: opts.shift ? [0, 0, 0] : null };
  for (const n of opts.fingers || []) cand.fingers[n] = [0, 1, 2, 3, 4].map((j) => base[n][j] || 0);
  const params = [];
  for (const n of opts.fingers || []) for (let j = 0; j < (n === 'thumb' ? 5 : 3); j++) params.push(['f', n, j]);
  if (opts.shift) for (let j = 0; j < 3; j++) params.push(['s', j]);
  const get = (p) => (p[0] === 'f' ? cand.fingers[p[1]][p[2]] : cand.shift[p[1]]);
  const box = opts.shiftBox || [[-opts.shift, opts.shift], [-opts.shift, opts.shift], [-opts.shift, opts.shift]];
  const set = (p, v) => { if (p[0] === 'f') cand.fingers[p[1]][p[2]] = v; else cand.shift[p[1]] = Math.max(box[p[1]][0], Math.min(box[p[1]][1], v)); };
  const reg = () => { let r = 0; for (const n in cand.fingers) for (let j = 0; j < 5; j++) r += 40 * (cand.fingers[n][j] - (base[n][j] || 0)) ** 2; if (cand.shift) r += 0.3 * (cand.shift[0] ** 2 + cand.shift[1] ** 2 + cand.shift[2] ** 2); return r; };
  const total = () => evalCand(cand, which).s + reg();
  let best = total();
  const stepsz = params.map((p) => (p[0] === 'f' ? 0.2 : 4));
  for (let pass = 0; pass < 60; pass++) {
    let imp = false;
    params.forEach((p, i) => { for (const d of [1, -1]) { const o = get(p); set(p, o + d * stepsz[i]); const e = total(); if (e < best) { best = e; imp = true; return; } set(p, o); } });
    if (!imp) { for (let i = 0; i < stepsz.length; i++) stepsz[i] *= 0.5; if (stepsz[0] < 0.01) break; }
  }
  const after = evalCand(cand, which);
  const r2 = (x) => +x.toFixed(2);
  // the shift in the support hand's own frame (to move a magazine socket by): at the middle sample
  let shiftLocal = null;
  if (cand.shift) {
    const sn = snaps[Math.floor(snaps.length / 2)];
    place(sn, null);
    const q = new T.Quaternion(); w.handRootL.getWorldQuaternion(q);
    const gq = new T.Quaternion(); gun.getWorldQuaternion(gq);
    const local = new T.Vector3(cand.shift[0], cand.shift[1], -cand.shift[2]).multiplyScalar(0.001).applyQuaternion(gq).applyQuaternion(q.invert());
    shiftLocal = local.toArray().map((x) => +x.toFixed(4));
  }
  return { shiftLocal, before: before.rep, after: after.rep, fingers: Object.fromEntries(Object.entries(cand.fingers).map(([n, a]) => [n, a.map(r2)])), shift: cand.shift && cand.shift.map((x) => +x.toFixed(1)) };
}, opts);
const show = (rep) => rep.map(([t, p]) => `${t}: ` + Object.entries(p).filter(([, v]) => v[0] < -1 || v[1] < -1).map(([k, v]) => `${k} gun ${v[0]} hand ${v[1]}`).join(', ')).join('\n');
console.log('BEFORE (deepest mm into gun / firing hand, parts deeper than 1 mm)\n' + show(res.before));
console.log('AFTER\n' + show(res.after));
console.log('fingers', JSON.stringify(res.fingers), 'shift(mm x,y,u)', JSON.stringify(res.shift), 'hand-frame shift (m)', JSON.stringify(res.shiftLocal));
if (errors.length) console.log('ERRORS', errors);
await browser.close();
