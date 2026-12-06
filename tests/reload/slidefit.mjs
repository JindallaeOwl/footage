// Solves the overhand slide grab by contact: palm flat on the slide top, finger pads on the right flank, thumb on the
// left flank, no penetration into the slide, the frame or the firing hand, wrist close to in line with the forearm.
// Slide-local mm: x right, y up, u forward (u = -z). Prints slideGripPos / slideGripQuat / fingerPoses.slide.
// usage: node reload/slidefit.mjs <html> [t=1.12] [opts.json]   (run from tests/)
// Use {"mode":"hook", "thetas":[..], "kys":[..], "kus":[..]}: the hook grip built directly and checked against the real
// glove surfaces (left glove vertices, right glove as a hashed surface). The other modes (joint-angle descent, curl
// with capsules) got stuck or disagreed with the real surfaces by ~1 cm and are kept only for reference.
import { chromium } from 'file:///D:/Owl/footage/tests/node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, tArg = '1.12', optFile] = process.argv.slice(2);
const opts = optFile ? JSON.parse(fs.readFileSync(optFile, 'utf8')) : {};
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(900000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const res = await page.evaluate(([T0, opts]) => {
  const g = window.__game, w = g.weapon, T = g.__THREE;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const step = w.update.bind(w);
  w.update = () => {};
  const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
  const audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = 0;
  for (let i = 0; i < 30; i++) step(1 / 60, 0, 0, 0, gait, false, 0, 0, 0, audio);
  if (opts.gunPatch) for (const k of w.reloadTimelines.empty.keys) if (k.t >= 1.0 && k.t <= 1.32) { k.gun = k.gun.slice(); for (const [i, val] of Object.entries(opts.gunPatch)) k.gun[+i] = val; }
  w.startReload(audio);
  for (let t = 0; t < T0 - 1e-6; t += 1 / 60) step(1 / 60, t, 0, 0, gait, false, 0, 0, 0, audio);
  const gun = w.gunGroup;
  gun.updateWorldMatrix(true, true);
  const inv = new T.Matrix4().copy(gun.matrixWorld).invert();
  const off = w.slideOffset * 1000;

  // ---- signed distances (mm) ----
  const sd2 = (pts, u, y) => {
    let d = Infinity, s = 1;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [ax, ay] = pts[j], [bx, by] = pts[i];
      const ex = bx - ax, ey = by - ay, wx = u - ax, wy = y - ay;
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
      const dx = wx - ex * t, dy = wy - ey * t;
      d = Math.min(d, dx * dx + dy * dy);
      const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
  const poly = (pts) => pts.map(([u, y]) => [u * 1000, y * 1000]);
  const ext = (pts, hw, r) => (x, y, u) => { const a = sd2(pts, u, y) + r, b = Math.abs(x) - hw + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
  const frame = ext(poly([[0.149, -0.0005], [0.151, -0.020], [0.079, -0.021], [0.077, -0.044], [0.071, -0.050], [0.036, -0.0505], [0.024, -0.042], [0.020, -0.040], [0.0000, -0.0976], [-0.0472, -0.0812], [-0.0425, -0.063], [-0.0295, -0.030], [-0.0335, -0.019], [-0.038, -0.011], [-0.032, -0.004], [-0.022, -0.0005]]), 11.75, 1.8);
  const grip = ext(poly([[0.0175, -0.0385], [-0.0005, -0.0945], [-0.0432, -0.0795], [-0.0395, -0.063], [-0.0262, -0.0315], [-0.012, -0.024], [0.006, -0.0255]]), 15.25, 4.5);
  const light = ext(poly([[0.083, -0.0212], [0.144, -0.0212], [0.144, -0.0425], [0.095, -0.0425], [0.082, -0.033]]), 12.75, 2.5);
  const slideS = ext(poly([[-0.026, 0.0], [0.150, 0.0], [0.1605, 0.0105], [0.1605, 0.0215], [0.1565, 0.026], [-0.023, 0.026], [-0.026, 0.0225]]), 12.75, 2.7);
  const slideSD = (q) => slideS(q[0], q[1], q[2] + off);
  const frameSD = (q) => Math.min(frame(...q), grip(...q), light(...q));

  // ---- hand sampling (gun mm, u forward) ----
  const v = new T.Vector3();
  const loc = (obj, x, y, z) => { v.set(x, y, z).applyMatrix4(obj.matrixWorld).applyMatrix4(inv); return [v.x * 1000, v.y * 1000, -v.z * 1000]; };
  const names = ['index', 'middle', 'ring', 'pinky', 'thumb'];
  const lens = { index: 0.019, middle: 0.020, ring: 0.019, pinky: 0.017, thumb: 0.023 };
  const S = w.handL.mesh.parent.scale.y;
  const radii = Object.fromEntries(Object.entries({ index: [8.4, 7.6, 6.8], middle: [8.7, 7.9, 7.0], ring: [8.2, 7.4, 6.6], pinky: [7.4, 6.8, 6.1], thumb: [13.7, 9.1, 8.0] }).map(([k, a]) => [k, a.map((x) => x * S)]));
  const joints = (hand, n) => { const js = hand.fingers[n]; return [loc(js[0], 0, 0, 0), loc(js[1], 0, 0, 0), loc(js[2], 0, 0, 0), loc(js[2], 0, 0, -lens[n])]; };
  const palmPts = [];
  for (const x of [-0.026, 0, 0.026]) for (const z of [-0.075, -0.048, -0.022]) palmPts.push([x * (1 - 0.22 * ((z + 0.093) / 0.094)), -0.0108, z]);
  const segDist = (q, a, b) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], aq = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
    const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    const t = L2 > 1e-9 ? Math.max(0, Math.min(1, (aq[0] * ab[0] + aq[1] * ab[1] + aq[2] * ab[2]) / L2)) : 0;
    return Math.hypot(aq[0] - ab[0] * t, aq[1] - ab[1] * t, aq[2] - ab[2] * t);
  };
  // firing hand as an obstacle: finger capsules + palm spheres
  w.handR.mesh.updateMatrixWorld(true);
  const other = [];
  for (const n of names) { const p = joints(w.handR, n); for (let k = 0; k < 3; k++) other.push([p[k], p[k + 1], radii[n][k]]); }
  { const rb = w.handR.mesh.skeleton.bones[0]; for (const x of [-0.022, 0, 0.022]) for (const z of [-0.07, -0.045, -0.02, 0.005]) { const c = loc(rb, x, 0, z); other.push([c, c, 11 * S]); } }
  const handSDcaps = (q) => { let d = Infinity; for (const [a, b, r] of other) d = Math.min(d, segDist(q, a, b) - r); return d; };
  // firing hand's real skinned surface: vertices + normals hashed on a 6 mm grid, signed distance along the nearest normal
  const rgrid = new Map(), CELL = 6;
  {
    const rm = w.handR.mesh; rm.updateMatrixWorld(true);
    const pa = rm.geometry.attributes.position, n = pa.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), idx = rm.geometry.index;
    const vt = new T.Vector3();
    for (let i = 0; i < n; i++) { rm.getVertexPosition(i, vt); vt.applyMatrix4(rm.matrixWorld).applyMatrix4(inv); P[i * 3] = vt.x * 1000; P[i * 3 + 1] = vt.y * 1000; P[i * 3 + 2] = -vt.z * 1000; }
    const tri = idx ? idx.count / 3 : n / 3;
    for (let t = 0; t < tri; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3, b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
      // u axis flips handedness (u = -z): the cross product flips with it
      const nx = -(uy * wz - uz * wy), ny = -(uz * wx - ux * wz), nz = -(ux * wy - uy * wx);
      for (const k of [a, b, c]) { N[k * 3] += nx; N[k * 3 + 1] += ny; N[k * 3 + 2] += nz; }
    }
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
      const e = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3] / l, N[i * 3 + 1] / l, N[i * 3 + 2] / l];
      const k = `${Math.floor(e[0] / CELL)},${Math.floor(e[1] / CELL)},${Math.floor(e[2] / CELL)}`;
      if (!rgrid.has(k)) rgrid.set(k, []); rgrid.get(k).push(e);
    }
  }
  const handSD = (q) => {
    const cx = Math.floor(q[0] / CELL), cy = Math.floor(q[1] / CELL), cz = Math.floor(q[2] / CELL);
    let best = Infinity, be = null;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const L = rgrid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!L) continue;
      for (const e of L) { const d2 = (q[0] - e[0]) ** 2 + (q[1] - e[1]) ** 2 + (q[2] - e[2]) ** 2; if (d2 < best) { best = d2; be = e; } }
    }
    if (!be) return 6;
    const along = (q[0] - be[0]) * be[3] + (q[1] - be[1]) * be[4] + (q[2] - be[2]) * be[5];
    return along < 0 ? along : Math.sqrt(best);
  };
  if (opts.checkNormals) { // sanity: a point well outside is positive, the right palm centre is negative
    const rb = w.handR.mesh.skeleton.bones[0]; const c = loc(rb, 0, -0.004, -0.05);
    console.log('normal check centre', handSD(c));
  }
  const obst = (q) => Math.min(slideSD(q), frameSD(q), handSD(q));

  // ---- parameters: wrist position (gun m, slide at rest), rotation (euler on top of the current quat), fingers ----
  const Q0 = w.slideGripQuat.clone();
  const p = [w.slideGripPos.x, w.slideGripPos.y, w.slideGripPos.z, 0, 0, 0];
  // init: build the hand frame from a finger direction (gun space) with the back of the hand up (thumb +X, palm -Y,
  // fingers -Z in the root frame), and place the wrist so the palm centre lands on the slide top
  if (opts.init) {
    const f = new T.Vector3(...opts.init.f).normalize(), Z = f.clone().negate();
    const Y = new T.Vector3(...(opts.init.up || [0, 1, 0])); Y.addScaledVector(Z, -Y.dot(Z)).normalize();
    const X = new T.Vector3().crossVectors(Y, Z);
    Q0.setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, Z));
    const Sx = w.handL.mesh.parent.scale.y;
    const pcLocal = new T.Vector3(0, -0.0108 * Sx + (opts.init.lift ?? 0.012), -0.048 * Sx).applyQuaternion(Q0);
    const tgt = opts.init.palmC || [0, 26, -2];
    p[0] = tgt[0] / 1000 - pcLocal.x; p[1] = tgt[1] / 1000 - pcLocal.y; p[2] = -tgt[2] / 1000 - pcLocal.z;
  }
  const start = opts.start || {};
  if (start.pos) p.splice(0, 3, ...start.pos);
  if (start.rot) p.splice(3, 3, ...start.rot);
  const fp = JSON.parse(JSON.stringify(start.fingers || opts.fingers0 || w.fingerPoses.slide));
  const layout = [];
  for (const n of names) { const k = n === 'thumb' ? 5 : 4; layout.push([n, p.length, k]); for (let i = 0; i < k; i++) p.push((fp[n] || [])[i] || 0); }
  const LIM = { finger: [[-1.6, 0.1], [-1.9, 0.0], [-1.4, 0.0], [-0.25, 0.25]], thumb: [[-1.4, 0.9], [-0.6, 0.45], [-0.8, 0.35], [-1.0, 1.0], [-0.6, 1.1]] };
  const root = w.handRootL, l0Inv = new T.Matrix4().copy(root.matrix).invert();
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), pos = new T.Vector3(), one = new T.Vector3(1, 1, 1);
  const pose = {};
  const apply = () => {
    for (const [n, o, k] of layout) { const L = n === 'thumb' ? LIM.thumb : LIM.finger; for (let i = 0; i < k; i++) p[o + i] = Math.max(L[i][0], Math.min(L[i][1], p[o + i])); }
    q.copy(Q0).multiply(new T.Quaternion().setFromEuler(e.set(p[3], p[4], p[5])));
    pos.set(p[0], p[1], p[2] + w.slideOffset);
    m.compose(pos, q, one).multiply(l0Inv);
    m.decompose(w.leftHand.position, w.leftHand.quaternion, v);
    for (const [n, o, k] of layout) pose[n] = p.slice(o, o + k);
    pose.cup = 0;
    w.poseSupportFingers(pose);
    w.leftHand.updateMatrixWorld(true);
  };
  // forearm direction for the wrist term
  const arm = w.arms.find((a) => a.side < 0);
  const wristAngle = () => {
    w.solveArm(arm);
    arm.fore.updateMatrixWorld(true);
    const E = loc(arm.fore, 0, 0, 0), W = loc(root, 0, 0, 0), H = loc(root, 0, 0, 0.05);
    const d = [E[0] - W[0], E[1] - W[1], E[2] - W[2]], h = [H[0] - W[0], H[1] - W[1], H[2] - W[2]];
    const c = (d[0] * h[0] + d[1] * h[1] + d[2] * h[2]) / Math.hypot(...d) / Math.hypot(...h);
    return Math.acos(Math.max(-1, Math.min(1, c)));
  };
  // ---- fingers: each curls along its own path until a segment touches (slide, frame or firing hand) ----
  const CURL = opts.curl || {
    open: { index: [0.05, -0.1, -0.05, 0], middle: [0.05, -0.1, -0.05, 0], ring: [0.05, -0.1, -0.05, 0], pinky: [0.05, -0.1, -0.05, 0], thumb: [0.4, 0.1, 0, 0, 0.3] },
    shut: { index: [-1.5, -1.9, -1.3, 0], middle: [-1.5, -1.9, -1.3, 0], ring: [-1.5, -1.9, -1.3, 0], pinky: [-1.5, -1.9, -1.3, 0], thumb: [-0.9, -0.6, -0.8, 0, 0.7] }
  };
  // base knuckle leads (wraps an edge the way a hand closes on a narrow bar), middle and tip follow
  const LEAD = opts.lead ?? [2, 1, 0.9, 1, 1];
  const fingerAt = (n, s) => CURL.open[n].map((a, i) => a + (CURL.shut[n][i] - a) * Math.min(1, s * (LEAD[i] ?? 1)));
  const fingerMin = (n) => {
    const pts = joints(w.handL, n);
    let best = { d: Infinity };
    for (let k = 0; k < 3; k++) for (const t of [0.25, 0.6, 1]) {
      const qq = [0, 1, 2].map((i) => pts[k][i] + (pts[k + 1][i] - pts[k][i]) * t);
      const ds = slideSD(qq), df = frameSD(qq), dh = handSD(qq);
      const d = Math.min(ds, df, dh) - radii[n][k];
      if (d < best.d) best = { d, k, q: qq, on: ds <= df && ds <= dh ? 'slide' : df <= dh ? 'frame' : 'hand' };
    }
    return best;
  };
  const curlAll = () => {
    const out = {};
    for (const n of names) pose[n] = fingerAt(n, 0);
    pose.cup = 0;
    for (const n of names) {
      let lo = 0, hi = 1, hit = null;
      pose[n] = fingerAt(n, 0); w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
      const f0 = fingerMin(n);
      if (f0.d <= 0) { out[n] = { s: 0, ...f0 }; continue; } // already touching while open
      // march, then bisect the first touch
      let prev = 0;
      for (let s = 0.05; s <= 1.0001; s += 0.05) {
        pose[n] = fingerAt(n, s); w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
        const f = fingerMin(n);
        if (f.d <= 0) { lo = prev; hi = s; hit = f; break; }
        prev = s;
      }
      if (!hit) { pose[n] = fingerAt(n, 1); w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true); out[n] = { s: 1, ...fingerMin(n), free: true }; continue; }
      for (let it = 0; it < 7; it++) {
        const mid = (lo + hi) / 2;
        pose[n] = fingerAt(n, mid); w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
        if (fingerMin(n).d <= 0) hi = mid; else lo = mid;
      }
      pose[n] = fingerAt(n, hi); w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
      out[n] = { s: hi, ...fingerMin(n) };
    }
    return out;
  };
  const gq0 = gun.quaternion.clone();
  const placeGun = () => {
    gun.quaternion.copy(gq0).multiply(new T.Quaternion().setFromEuler(new T.Euler(p[8] || 0, p[7] || 0, p[6] || 0)));
    gun.updateWorldMatrix(true, true);
    inv.copy(gun.matrixWorld).invert();
  };
  const placeHand = () => {
    placeGun();
    q.copy(Q0).multiply(new T.Quaternion().setFromEuler(e.set(p[3], p[4], p[5])));
    pos.set(p[0], p[1], p[2] + w.slideOffset);
    m.compose(pos, q, one).multiply(l0Inv);
    m.decompose(w.leftHand.position, w.leftHand.quaternion, v);
    w.leftHand.updateMatrixWorld(true);
  };
  const evalPose = () => {
    placeHand();
    const c = curlAll();
    let pen = 0, gap = 0, where = 0, place = 0;
    // palm: no penetration into anything, its closest points on the slide top
    const pd = palmPts.map(([x, y, z]) => { const cc = loc(w.handL.mesh.skeleton.bones[0], x, y, z); return [slideSD(cc), Math.min(frameSD(cc), handSD(cc)), cc]; });
    for (const [ds, dother] of pd) { if (ds < 0) pen += ds * ds; if (dother < 0) pen += dother * dother; }
    const sorted = pd.map((a) => (opts.palmAny ? Math.min(a[0], a[1]) : a[0])).sort((x, y) => x - y);
    for (let i = 0; i < 2; i++) gap += sorted[i] > 0 ? sorted[i] ** 2 : 0;
    // knuckle row (finger bases) must not sink into the slide either
    for (const n of names) { const b0 = joints(w.handL, n)[0], d = obst(b0) - radii[n][0]; if (d < 0) pen += d * d; }
    // each finger: touches the slide (not the firing hand), on the proper flank, past its first segment
    for (const n of names) {
      const f = c[n];
      if (f.free) { gap += 400; continue; }
      if (f.s === 0) pen += 50; // the open finger already hits something: the hand sits too low or too far over
      if (f.on !== 'slide') {
        // touching the firing hand is fine when the middle segment already lies on the slide
        const pts = joints(w.handL, n);
        let dm = Infinity; for (const t of [0.2, 0.5, 0.8]) dm = Math.min(dm, slideSD([0, 1, 2].map((i) => pts[1][i] + (pts[2][i] - pts[1][i]) * t)) - radii[n][1]);
        where += Math.max(0, dm) ** 2 + (n === 'thumb' ? 0 : 20);
      }
      if (n === 'thumb') { if (f.q[0] > -10) where += (f.q[0] + 10) ** 2; }
      else { if (f.q[0] < 12) where += (12 - f.q[0]) ** 2; if (f.k === 0) where += 80; }
      { const us = f.q[2] + off; if (us < -20) where += (us + 20) ** 2; }
    }
    // knuckle row just over the right top edge, so the first finger segments go down the right flank
    if (opts.knuckleX != null) for (const n of ['index', 'middle', 'ring', 'pinky']) { const b0 = joints(w.handL, n)[0]; place += 3 * (b0[0] - opts.knuckleX) ** 2 + (b0[1] < 30 ? 0 : 0.5 * (b0[1] - 30) ** 2); }
    const pc = [0, 1, 2].map((i) => pd.reduce((s, a) => s + a[2][i], 0) / pd.length);
    const uS = pc[2] + off;
    if (opts.palmU != null) place += (uS - opts.palmU) ** 2;
    const wr = wristAngle();
    const gunDev = (p[6] || 0) ** 2 + (p[7] || 0) ** 2 + (p[8] || 0) ** 2;
    const sc = 200 * gunDev + 30 * pen + 6 * gap + 2 * where + 0.3 * place + 20000 * Math.max(0, wr - (opts.wristMax ?? 0.6)) ** 2;
    return { sc, pen, gap, where, place, wr, c, palm: sorted.slice(0, 3), palmC: [pc[0], pc[1], uS] };
  };
  if (opts.mode === 'hook') {
    // Hook grip built directly: palm facing +x against the slide's left flank, fingers up and tilted over the top by
    // theta, thumb toward the rear. For each theta and knuckle height the hand slides along +x until the palm touches,
    // then each finger's base and middle flex are searched on a grid (tip follows the middle at 0.65).
    const fingersN = ['index', 'middle', 'ring', 'pinky'];
    const setHand = (theta, yaw, kx, ky, ku) => {
      // f: finger direction; palm normal n = -Y_hand; thumb +X_hand
      const f = new T.Vector3(Math.sin(theta), Math.cos(theta), 0).applyAxisAngle(new T.Vector3(1, 0, 0), yaw).normalize();
      const Z = f.clone().negate();
      const Y = new T.Vector3(-Math.cos(theta), Math.sin(theta), 0); Y.addScaledVector(Z, -Y.dot(Z)).normalize();
      const X = new T.Vector3().crossVectors(Y, Z);
      if (X.z < 0) { /* thumb must point to the rear (+z) */ }
      q.setFromRotationMatrix(new T.Matrix4().makeBasis(X, Y, Z));
      // place the middle finger's base joint at (kx, ky, ku) slide-local mm
      pos.set(0, 0, 0); m.compose(pos, q, one).multiply(l0Inv); m.decompose(w.leftHand.position, w.leftHand.quaternion, v); w.leftHand.updateMatrixWorld(true);
      const b = joints(w.handL, 'middle')[0];
      const tgt = [kx, ky, ku - off];
      pos.set((tgt[0] - b[0]) / 1000, (tgt[1] - b[1]) / 1000, -(tgt[2] - b[2]) / 1000);
      m.compose(pos, q, one).multiply(l0Inv); m.decompose(w.leftHand.position, w.leftHand.quaternion, v); w.leftHand.updateMatrixWorld(true);
      return pos.clone();
    };
    // real glove surface: vertices grouped by their dominant bone
    const gm = w.handL.mesh, ga = gm.geometry, gsi = ga.attributes.skinIndex, gsw = ga.attributes.skinWeight;
    const BONE_OF = { index: [3, 4, 5], middle: [6, 7, 8], ring: [9, 10, 11], pinky: [12, 13, 14], thumb: [15, 16, 17], palm: [0, 1] };
    const groups = { palm: [], index: [[], [], []], middle: [[], [], []], ring: [[], [], []], pinky: [[], [], []], thumb: [[], [], []] };
    for (let i = 0; i < gsi.count; i += 2) {
      let bb = 0, bw = -1; for (let k = 0; k < 4; k++) if (gsw.getComponent(i, k) > bw) { bw = gsw.getComponent(i, k); bb = gsi.getComponent(i, k); }
      for (const [n, arr] of Object.entries(BONE_OF)) { const j = arr.indexOf(bb); if (j >= 0) { if (n === 'palm') groups.palm.push(i); else groups[n][j].push(i); } }
    }
    const vv = new T.Vector3();
    const vloc = (i) => { gm.getVertexPosition(i, vv); vv.applyMatrix4(gm.matrixWorld).applyMatrix4(inv); return [vv.x * 1000, vv.y * 1000, -vv.z * 1000]; };
    const palmMin = () => { let d = Infinity; for (const i of groups.palm) d = Math.min(d, opts.palmSlideOnly ? slideSD(vloc(i)) : obst(vloc(i))); return d; };
    const palmSlide = () => { let d = Infinity; for (const i of groups.palm) d = Math.min(d, slideSD(vloc(i))); return d; };
    const palmPen = () => { let pp = 0; for (const i of groups.palm) { const d = Math.min(frameSD(vloc(i)), handSD(vloc(i))); if (d < 0) pp += d * d / 10; } return pp; };
    const fingerScore = (n) => {
      let pen = 0, mid = Infinity, tip = Infinity, top = Infinity, mx = 0, mc = 0;
      for (let k = 0; k < 3; k++) for (const i of groups[n][k]) {
        const qq = vloc(i), ds = slideSD(qq), d = Math.min(ds, frameSD(qq), handSD(qq));
        if (d < 0) pen += d * d;
        if (k === 0) top = Math.min(top, ds);
        if (k === 1) { mid = Math.min(mid, ds); mx += qq[0]; mc++; }
        if (k === 2) tip = Math.min(tip, d);
      }
      pen /= 10;
      mx /= Math.max(1, mc);
      return { s: 40 * pen + 4 * Math.max(0, mid) ** 2 + 2 * Math.max(0, tip) ** 2 + 0.5 * Math.max(0, top) ** 2 + (mx < 12 ? (12 - mx) ** 2 : 0), pen, mid, tip, top };
    };
    const fingerScoreCaps = (n) => {
      const pts = joints(w.handL, n);
      let pen = 0, mid = Infinity, tip = Infinity, top = Infinity;
      for (let k = 0; k < 3; k++) for (const t of [0.15, 0.5, 0.85, 1]) {
        const qq = [0, 1, 2].map((i) => pts[k][i] + (pts[k + 1][i] - pts[k][i]) * t);
        const ds = slideSD(qq) - radii[n][k], d = Math.min(ds, frameSD(qq) - radii[n][k], handSD(qq) - radii[n][k]);
        if (d < 0) pen += d * d;
        if (k === 0) top = Math.min(top, ds);
        if (k === 1) mid = Math.min(mid, ds);
        if (k === 2) tip = Math.min(tip, d);
      }
      // middle segment on the right flank (x > slide half width), tip on anything, proximal resting on the top
      const mx = (pts[1][0] + pts[2][0]) / 2;
      return { s: 40 * pen + 4 * Math.max(0, mid) ** 2 + 2 * Math.max(0, tip) ** 2 + 0.5 * Math.max(0, top) ** 2 + (mx < 12 ? (12 - mx) ** 2 : 0), pen, mid, tip, top };
    };
    const fitFingers = () => {
      const out = {}; let tot = 0;
      for (const n of fingersN) pose[n] = [0, 0, 0, 0];
      pose.thumb = [0.3, 0.1, 0, 0, 0.3]; pose.cup = 0;
      for (const n of fingersN) {
        let best = null;
        for (let a = 0; a >= -1.6; a -= 0.1) for (let b = 0; b >= -1.9; b -= 0.1) {
          pose[n] = [a, b, b * 0.65, 0]; w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
          const sc = fingerScore(n);
          if (!best || sc.s < best.s) best = { ...sc, a, b };
        }
        // refine
        for (let a = best.a + 0.1; a >= best.a - 0.1; a -= 0.025) for (let b = best.b + 0.1; b >= best.b - 0.1; b -= 0.025) {
          pose[n] = [a, b, b * 0.65, 0]; w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
          const sc = fingerScore(n);
          if (sc.s < best.s) best = { ...sc, a, b };
        }
        // the tip joint on its own: straighter lets the middle segment lie on the flank with the tip past the edge
        for (const cf of [0.2, 0.4, 0.65, 0.9, 1.2]) {
          pose[n] = [best.a, best.b, best.b * cf, 0]; w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
          const sc = fingerScore(n);
          if (sc.s < best.s) best = { ...sc, a: best.a, b: best.b, cf };
        }
        best.cf = best.cf ?? 0.65;
        pose[n] = [best.a, best.b, best.b * best.cf, 0];
        out[n] = best; tot += best.s;
      }
      // thumb: lies back along the left flank or on the firing thumb, no penetration, as straight as it can
      let bt = null;
      for (let a = 0.6; a >= -1.0; a -= 0.2) for (let b = 0.4; b >= -0.6; b -= 0.2) for (let c = 0.3; c >= -0.8; c -= 0.22) {
        pose.thumb = [a, b, c, 0, 0.3]; w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
        let pen = 0, near = Infinity;
        for (let k = 0; k < 3; k++) for (let ii = 0; ii < groups.thumb[k].length; ii += 2) { const d = obst(vloc(groups.thumb[k][ii])); if (d < 0) pen += d * d / 10; if (k >= 1) near = Math.min(near, d); }
        const sc = 40 * pen + 2 * Math.max(0, near) ** 2;
        if (!bt || sc < bt.s) bt = { s: sc, a, b, c, pen, near };
      }
      pose.thumb = [bt.a, bt.b, bt.c, 0, 0.3]; w.poseSupportFingers(pose); w.leftHand.updateMatrixWorld(true);
      out.thumb = bt; tot += bt.s;
      return { out, tot };
    };
    const results = [];
    for (const theta of opts.thetas || [0.2, 0.4, 0.6]) for (const yaw of opts.yaws || [0]) for (const ky of opts.kys || [30, 36]) for (const ku of opts.kus || [-5]) {
      // slide the hand toward +x until the palm touches (bisection on the palm's signed distance)
      let lo = -80, hi = 10;
      for (let it = 0; it < 22; it++) {
        const mid = (lo + hi) / 2;
        for (const n of fingersN) pose[n] = [0, 0, 0, 0]; pose.thumb = [0.3, 0.1, 0, 0, 0.3]; pose.cup = 0; w.poseSupportFingers(pose);
        setHand(theta, yaw, mid, ky, ku);
        if (palmMin() > 0) lo = mid; else hi = mid;
      }
      const P = setHand(theta, yaw, lo, ky, ku);
      const F = fitFingers();
      const pp = palmPen(); F.tot += 40 * pp;
      const wr = wristAngle();
      results.push({ theta, yaw, ky, ku, kx: +lo.toFixed(1), tot: +F.tot.toFixed(1), wrist: +wr.toFixed(3), pos: [P.x, P.y, P.z - w.slideOffset].map((x) => +x.toFixed(4)), quat: q.toArray().map((x) => +x.toFixed(4)), palm: +palmMin().toFixed(1), palmToSlide: +palmSlide().toFixed(1), palmPen: +pp.toFixed(2),
        fingers: Object.fromEntries(Object.entries(F.out).map(([n, b]) => [n, n === 'thumb' ? { ang: [b.a, b.b, b.c, 0, 0.3].map((x) => +x.toFixed(2)), pen: +b.pen.toFixed(2), near: +b.near.toFixed(1) } : { ang: [b.a, b.b, b.b * b.cf, 0].map((x) => +x.toFixed(2)), pen: +b.pen.toFixed(2), mid: +b.mid.toFixed(1), tip: +b.tip.toFixed(1), top: +b.top.toFixed(1) }])) });
    }
    results.sort((a, b) => a.tot - b.tot);
    return results.slice(0, opts.keep || 3);
  }
  const P6 = p.slice(0, 6);
  p.length = 0; p.push(...P6, opts.gunRoll ?? 0, opts.gunYaw ?? 0, opts.gunPitch ?? 0);
  const NP = opts.lockGun ? 6 : 9;
  const steps6 = [0.006, 0.006, 0.006, 0.12, 0.12, 0.12, 0.1, 0.1, 0.1];
  let bestR = evalPose();
  for (let pass = 0; pass < (opts.passes ?? 300); pass++) {
    let improved = false;
    for (let i = 0; i < NP; i++) for (const d of [1, -1]) {
      const old = p[i]; p[i] = old + d * steps6[i];
      const r2 = evalPose();
      if (r2.sc < bestR.sc) { bestR = r2; improved = true; break; }
      p[i] = old;
    }
    if (!improved) { for (let i = 0; i < 9; i++) steps6[i] *= 0.6; if (steps6[0] < 0.0002) break; }
  }
  const R = evalPose();
  q.copy(Q0).multiply(new T.Quaternion().setFromEuler(e.set(p[3], p[4], p[5])));
  const rr = (x, n = 3) => +x.toFixed(n);
  const fingersOut = {};
  for (const n of names) fingersOut[n] = fingerAt(n, R.c[n].s).map((x) => rr(x, 3));
  return {
    gunExtra: { roll: rr(p[6], 3), yaw: rr(p[7], 3), pitch: rr(p[8], 3) },
    pos: p.slice(0, 3).map((x) => rr(x, 4)), quat: q.toArray().map((x) => rr(x, 4)), fingers: fingersOut,
    sc: rr(R.sc, 1), pen: rr(R.pen, 2), gap: rr(R.gap, 2), where: rr(R.where, 1), wrist: rr(R.wr, 3), palm: R.palm.map((x) => rr(x, 1)), palmC: R.palmC.map((x) => rr(x, 1)),
    contact: Object.fromEntries(names.map((n) => [n, `s ${rr(R.c[n].s, 2)} seg ${R.c[n].k} on ${R.c[n].on} at ${R.c[n].q ? R.c[n].q.map((x) => x.toFixed(0)).join(',') : ''}${R.c[n].free ? ' FREE' : ''}`])), slideOffset: rr(w.slideOffset, 4)
  };
  /* old joint-angle fit kept below for reference (unreachable) */
  const terms = () => {
    let pen = 0, gap = 0, side = 0, self = 0, place = 0;
    const segs = {};
    const rep = {};
    for (const n of names) {
      const pts = joints(w.handL, n);
      segs[n] = pts;
      const gs = [];
      for (let k = 0; k < 3; k++) {
        let best = Infinity, bestS = Infinity;
        for (const t of [0.2, 0.55, 0.9, 1]) {
          const qq = [0, 1, 2].map((i) => pts[k][i] + (pts[k + 1][i] - pts[k][i]) * t);
          const d = obst(qq) - radii[n][k];
          if (d < 0) pen += d * d;
          best = Math.min(best, d);
          bestS = Math.min(bestS, slideSD(qq) - radii[n][k]);
        }
        gs.push(bestS);
      }
      rep[n] = gs;
      // the outer two segments of each finger rest on the slide
      // the middle segment rests on the slide, the tip on the slide or the frame below it
      if (gs[1] > 0) gap += gs[1] * gs[1] * (n === 'thumb' ? 0.5 : 1);
      { let bt = Infinity; for (const t of [0.3, 0.7, 1]) { const qq = [0, 1, 2].map((i) => pts[2][i] + (pts[3][i] - pts[2][i]) * t); bt = Math.min(bt, Math.min(slideSD(qq), frameSD(qq)) - radii[n][2]); } if (bt > 0) gap += bt * bt * (n === 'thumb' ? 0.5 : 1); rep[n].push(bt); }
      // fingers on the right flank, thumb on the left flank, both within the slide's height
      const tip = pts[3], mid = pts[2];
      if (n !== 'thumb') {
        if (mid[0] < 15) side += (15 - mid[0]) ** 2;
        if (mid[1] > 24) side += (mid[1] - 24) ** 2;
        if (tip[0] < 12) side += (12 - tip[0]) ** 2;
        if (tip[1] < -18) side += (tip[1] + 18) ** 2;
      } else {
        if (tip[0] > -15) side += (tip[0] + 15) ** 2;
        if (tip[1] > 24) side += (tip[1] - 24) ** 2;
        if (tip[1] < 0) side += tip[1] ** 2;
      }
    }
    const pd = palmPts.map(([x, y, z]) => { const c = loc(w.handL.mesh.skeleton.bones[0], x, y, z); return [slideSD(c), c]; });
    const sorted = pd.map((a) => a[0]).sort((a, b) => a - b);
    for (const [d] of pd) if (d < 0) pen += d * d;
    for (let i = 0; i < 2; i++) if (sorted[i] > 0) gap += 2 * sorted[i] * sorted[i];
    // palm over the rear serrations, centred on the slide
    const pc = [0, 1, 2].map((i) => pd.reduce((s, a) => s + a[1][i], 0) / pd.length);
    const uS = pc[2] + off, uT = opts.palmU ?? -2;
    place += (opts.palmX != null ? (pc[0] - opts.palmX) ** 2 : 0) + (uS - uT) ** 2;
    const fn = ['index', 'middle', 'ring', 'pinky'];
    for (let a = 0; a < 3; a++) {
      const A = segs[fn[a]], B = segs[fn[a + 1]];
      for (let k = 0; k < 3; k++) {
        const mid = [0, 1, 2].map((i) => (A[k][i] + A[k + 1][i]) / 2);
        const d = segDist(mid, B[k], B[k + 1]) - radii[fn[a]][k] - radii[fn[a + 1]][k];
        if (d < 0) self += d * d;
      }
    }
    return { pen, gap, side, self, place, wrist: wristAngle(), rep, palm: sorted.slice(0, 4), palmC: [pc[0], pc[1], uS] };
  };
  const err = () => {
    apply();
    const t = terms();
    let s = 30 * t.pen + 6 * t.gap + 2 * t.side + 10 * t.self + 0.3 * t.place;
    s += 20000 * Math.max(0, t.wrist - (opts.wristMax ?? 0.45)) ** 2;
    const fl = ['index', 'middle', 'ring', 'pinky'].map((n) => layout.find((l) => l[0] === n)[1]);
    for (let a = 0; a < 3; a++) for (let j = 0; j < 3; j++) s += 60 * (p[fl[a] + j] - p[fl[a + 1] + j]) ** 2;
    for (const [n, o, k] of layout) s += 300 * p[o + 3] ** 2;
    return s;
  };
  const steps = p.map((_, i) => (i < 3 ? 0.004 : i < 6 ? 0.08 : 0.06));
  let best = err();
  for (let pass = 0; pass < (opts.passes ?? 700); pass++) {
    let improved = false;
    for (let i = 0; i < p.length; i++) {
      for (const d of [1, -1]) {
        const old = p[i];
        p[i] = old + d * steps[i];
        const e2 = err();
        if (e2 < best) { best = e2; improved = true; break; }
        p[i] = old;
      }
    }
    if (!improved) { for (let i = 0; i < steps.length; i++) steps[i] *= 0.6; if (steps[6] < 1e-4) break; }
  }
  err();
  const t = terms();
  q.copy(Q0).multiply(new T.Quaternion().setFromEuler(e.set(p[3], p[4], p[5])));
  const r = (x, n = 3) => +x.toFixed(n);
  const fingers = {};
  for (const [n, o, k] of layout) fingers[n] = p.slice(o, o + k).map((x) => r(x, 2));
  return {
    pos: p.slice(0, 3).map((x) => r(x, 4)), rot: p.slice(3, 6).map((x) => r(x, 3)), quat: q.toArray().map((x) => r(x, 4)), fingers,
    err: r(best, 1), pen: r(t.pen, 2), gap: r(t.gap, 2), side: r(t.side, 1), self: r(t.self, 2), wrist: r(t.wrist, 3),
    palm: t.palm.map((x) => r(x, 1)), palmC: t.palmC.map((x) => r(x, 1)),
    contact: Object.fromEntries(Object.entries(t.rep).map(([n, a]) => [n, a.map((x) => r(x, 1))])), slideOffset: r(w.slideOffset, 4)
  };
}, [Number(tArg), opts]);
console.log(JSON.stringify(res, null, 1));
if (errors.length) console.log('ERRORS', errors);
await browser.close();
