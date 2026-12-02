// Fits both hands to the pistol so they GRIP it: every finger segment and the palm rest on the surface
// (gap 0, penetration punished), the support hand rests on the gun and on the firing hand, and a few
// landmarks place the grip (high grip, thumbs forward on the left side). Gun space, mm: x right, y up, u forward.
//   node run.mjs <html> gripfit.js      -> prints grip values to paste into WeaponSystem.grip, plus residuals
const T = g.__THREE;
if (g.__back) { w.grip.R.back = g.__back.R; w.grip.L.back = g.__back.L; }
const gun = w.gunGroup;
gun.updateWorldMatrix(true, true);
const inv = new T.Matrix4().copy(gun.matrixWorld).invert();
const SA = Math.sin(0.335), CA = Math.cos(0.335);
// grip frame: a = down the front strap from (u 20, y -40), f = forward of the strap surface, x = right
const G = (x, a, f) => [x, -40 - a * CA - f * SA, 20 - a * SA + f * CA];
const P = (x, y, u) => [x, y, u];

// ---- Signed distance to the gun (mm). Parts are extruded (u, y) profiles, matching the model's outlines ----
const poly = (pts) => pts.map(([u, y]) => [u * 1000, y * 1000]);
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
// extrusion of half-width hw with edges rounded by r
const ext = (pts, hw, r) => (x, y, u) => {
  const a = sd2(pts, u, y) + r, b = Math.abs(x) - hw + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r;
};
const frame = ext(poly([[0.149, -0.0005], [0.151, -0.020], [0.079, -0.021], [0.077, -0.044], [0.071, -0.050], [0.036, -0.0505], [0.024, -0.042], [0.020, -0.040], [-0.0063, -0.1156], [-0.0535, -0.0992], [-0.0425, -0.063], [-0.0295, -0.030], [-0.0335, -0.019], [-0.038, -0.011], [-0.032, -0.004], [-0.022, -0.0005]]), 11.75, 1.8);
const guardHole = ext(poly([[0.0705, -0.025], [0.0705, -0.0415], [0.064, -0.0455], [0.037, -0.0455], [0.0285, -0.038], [0.0305, -0.025]]), 30, 0);
const grip = ext(poly([[0.0175, -0.0385], [-0.0068, -0.1125], [-0.0495, -0.0975], [-0.0395, -0.063], [-0.0262, -0.0315], [-0.012, -0.024], [0.006, -0.0255]]), 15.25, 4.5);
const slide = ext(poly([[-0.026, 0.0], [0.150, 0.0], [0.1605, 0.0105], [0.1605, 0.0245], [0.1565, 0.029], [-0.023, 0.029], [-0.026, 0.0255]]), 12.75, 2.7);
const light = ext(poly([[0.083, -0.0212], [0.144, -0.0212], [0.144, -0.0425], [0.095, -0.0425], [0.082, -0.033]]), 12.75, 2.5);
const trig = (x, y, u) => Math.hypot(Math.max(Math.abs(x) - 3.1, 0), Math.max(Math.abs(y + 30) - 11, 0), Math.max(Math.abs(u - 47) - 3, 0)) - 0.5;
const gunSD = (x, y, u) => Math.min(Math.max(frame(x, y, u), -guardHole(x, y, u)), grip(x, y, u), slide(x, y, u), light(x, y, u), trig(x, y, u));

// ---- Hand sampling ----
const lens = { index: 0.019, middle: 0.020, ring: 0.019, pinky: 0.017, thumb: 0.023 };
const radii = { index: [8.4, 7.6, 6.8], middle: [8.7, 7.9, 7.0], ring: [8.2, 7.4, 6.6], pinky: [7.4, 6.8, 6.1], thumb: [13.7, 9.1, 8.0] };
const names = ['index', 'middle', 'ring', 'pinky', 'thumb'];
const v = new T.Vector3();
const loc = (obj, x, y, z) => { v.set(x, y, z).applyMatrix4(obj.matrixWorld).applyMatrix4(inv); return [v.x * 1000, v.y * 1000, -v.z * 1000]; };
const joints = (hand, n) => { const js = hand.fingers[n]; return [loc(js[0], 0, 0, 0), loc(js[1], 0, 0, 0), loc(js[2], 0, 0, 0), loc(js[2], 0, 0, -lens[n])]; };
// palm face points (root-local, metres): the palm side of the hand is -Y
const palmPts = [];
for (const x of [-0.026, 0, 0.026]) for (const z of [-0.075, -0.048, -0.022]) palmPts.push([x * (1 - 0.22 * ((z + 0.093) / 0.094)), -0.0108, z]);
const segDist = (q, a, b) => {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], aq = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
  const L2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = L2 > 1e-9 ? Math.max(0, Math.min(1, (aq[0] * ab[0] + aq[1] * ab[1] + aq[2] * ab[2]) / L2)) : 0;
  return Math.hypot(aq[0] - ab[0] * t, aq[1] - ab[1] * t, aq[2] - ab[2] * t);
};
const capsulesOf = (hand) => {
  const caps = [];
  for (const n of names) { const p = joints(hand, n); for (let k = 0; k < 3; k++) caps.push([p[k], p[k + 1], radii[n][k], n]); }
  return caps;
};

// Grip coordinates of a point: a = distance down the front strap, f = forward of the strap surface
const gripAF = (q) => [-((q[1] + 40) * CA + (q[2] - 20) * SA), -(q[1] + 40) * SA + (q[2] - 20) * CA];
// Landmarks only where the grip is defined by technique; contact places everything else.
//   base: finger knuckle height on the grip (a, mm); tipX: the tip must reach round to this side (x sign)
//   pts: [finger, joint index (0 base .. 3 tip), target] point targets
// Joint targets from the original hand-authored grip (tests/solve.js), which wraps the grip well; the support hand's
// middle joints are left to the contact term (their old targets floated ~10 mm off the firing fingers).
const J = (fn, arr) => arr.map((q, j) => (q ? [fn, j, q] : null)).filter(Boolean);
const targets = {
  R: {
    base: {}, tipX: {},
    pts: [
      ...J('index', [P(27, -33, 10), P(26, -38, 47), P(7, -36, 57), P(-10, -35, 55)]),
      ...J('middle', [G(26, 16, -12), G(-9, 16, 9), G(-22, 16, -11), G(-22, 16, -30)]),
      ...J('ring', [G(26, 35, -14), G(-9, 35, 7), G(-21, 35, -11), G(-21, 35, -29)]),
      ...J('pinky', [G(24, 54, -22), G(2, 54, -2), G(-15, 54, 1), G(-21, 54, -12)]),
      ...J('thumb', [null, P(-15, -17, -34), P(-23, -15, -9), P(-24, -14, 13)]),
    ],
  },
  L: {
    base: {}, tipX: {},
    pts: [
      ...J('index', [G(-29, 12, 8), null, null, G(27, 12, 3)]),
      ...J('middle', [G(-31, 30, 8), null, null, G(27, 30, 3)]),
      ...J('ring', [G(-30, 46, 4), null, null, G(25, 46, 1)]),
      ...J('pinky', [G(-28, 60, -4), null, null, G(20, 60, 0)]),
      ...J('thumb', [null, P(-33, -40, -2), P(-25, -24, 30), P(-22, -18, 53)]),
    ],
  },
};

// Arms: shoulders beside and a little above the chest camera, elbows down and out (camera space, metres).
// The wrist stays straight: the hand points along the forearm, so the forearms come in from the lower corners.
const ARMS = {
  R: { shoulder: [0.22, -0.30, 0.25], pole: [0.7, -0.7, 0.0] },
  L: { shoulder: [-0.22, -0.30, 0.25], pole: [-0.7, -0.7, 0.0] },
};
if (g.__arms) Object.assign(ARMS, g.__arms);
const UPPER = 0.29, FORE = 0.27;
// Evaluate in the aimed pose
{
  const cam = g.camera;
  // matches the aimed offsets in WeaponSystem.update (AIM_RAISE 0.110, AIM_PULL 0.008, pitch +0.01)
  w.pivot.position.set(w.basePos.x, w.basePos.y - 0.012 + 0.110, w.basePos.z + 0.005 + 0.008);
  w.pivot.rotation.set(0.01, 0, 0);
  cam.updateMatrixWorld(true);
  gun.updateWorldMatrix(true, true);
  inv.copy(gun.matrixWorld).invert();
  const c2g = new T.Matrix4().multiplyMatrices(inv, cam.matrixWorld);
  for (const k of ['R', 'L']) {
    const A = ARMS[k];
    A.S = new T.Vector3(...A.shoulder).applyMatrix4(c2g);
    A.P = new T.Vector3(...A.pole).normalize().transformDirection(c2g);
  }
}
const handQuaternionOf = (c, mirrored) => {
  const x = new T.Vector3().fromArray(c.knuckles).normalize();
  if (mirrored) x.negate();
  const b = new T.Vector3().fromArray(c.back);
  const y = b.addScaledVector(x, -b.dot(x)).normalize();
  const z = new T.Vector3().crossVectors(x, y);
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z));
};
const elbowOf = (A, W) => {
  const dir = new T.Vector3().subVectors(W, A.S);
  const len = Math.min(Math.max(dir.length(), Math.abs(UPPER - FORE) + 1e-3), UPPER + FORE - 1e-3);
  dir.normalize();
  const cosA = (UPPER * UPPER + len * len - FORE * FORE) / (2 * UPPER * len), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const bend = A.P.clone().addScaledVector(dir, -A.P.dot(dir)).normalize();
  return A.S.clone().addScaledVector(dir, UPPER * cosA).addScaledVector(bend, UPPER * sinA);
};

function fit(side) {
  const hand = side === 'R' ? w.handR : w.handL;
  const root = side === 'R' ? w.handRootR : w.handRootL;
  const cfg = w.grip[side];
  const fp = side === 'R' ? w.grip.fingersR : w.grip.fingersL;
  const p = [...cfg.wrist, ...(cfg.rot || [0, 0, 0])];
  const layout = [];
  for (const n of names) {
    const k = n === 'thumb' ? 5 : 4, vals = fp[n] || [];
    layout.push([n, p.length, k]);
    for (let i = 0; i < k; i++) p.push(vals[i] || 0);
  }
  const other = side === 'L' ? capsulesOf(w.handR) : [];
  if (side === 'L') {
    const rb = w.handR.mesh.skeleton.bones[0];
    for (const x of [-0.022, 0, 0.022]) for (const z of [-0.07, -0.045, -0.02]) { const c = loc(rb, x, 0, z); other.push([c, c, 10.5]); }
  }
  const A = ARMS[side];
  const wv = new T.Vector3(), hv = new T.Vector3();
  const wristAngle = () => {
    wv.set(0, 0, 0.034).applyMatrix4(root.matrixWorld).applyMatrix4(inv);
    const E = elbowOf(A, wv);
    const d = E.sub(wv).normalize();
    hv.set(0, 0, 1).transformDirection(root.matrixWorld).transformDirection(inv);
    return Math.acos(Math.max(-1, Math.min(1, hv.dot(d))));
  };
  const LIM = {
    finger: [[-1.6, 0.0], [-1.9, 0.0], [-1.4, 0.0], [-0.2, 0.2]],
    thumb: [[-0.9, 0.5], [-0.6, 0.45], [-0.8, 0.35], [-0.6, 0.3], [-0.6, 1.1]],
  };
  const clampP = () => {
    for (const [n, o, k] of layout) {
      const L = n === 'thumb' ? LIM.thumb : LIM.finger;
      for (let i = 0; i < k; i++) p[o + i] = Math.max(L[i][0], Math.min(L[i][1], p[o + i]));
    }
  };
  const apply = () => {
    clampP();
    cfg.wrist = p.slice(0, 3);
    cfg.rot = p.slice(3, 6);
    for (const [n, o, k] of layout) fp[n] = p.slice(o, o + k);
    w.applyGrip();
    root.updateMatrixWorld(true);
  };
  const surf = (q) => { let d = gunSD(q[0], q[1], q[2]); for (const [a, b, r] of other) d = Math.min(d, segDist(q, a, b) - r); return d; };
  const terms = () => {
    let tgt = 0, pen = 0, gap = 0, self = 0;
    const segs = {};
    for (const n of names) {
      const pts = joints(hand, n), tg = targets[side];
      if (tg.base[n] !== undefined) tgt += (gripAF(pts[0])[0] - tg.base[n]) ** 2;
      if (tg.tipX[n] !== undefined) { const e = side === 'R' ? pts[3][0] - tg.tipX[n] : tg.tipX[n] - pts[3][0]; if (e > 0) tgt += e * e; }
      for (const [fn, j, q] of tg.pts) if (fn === n) tgt += (pts[j][0] - q[0]) ** 2 + (pts[j][1] - q[1]) ** 2 + (pts[j][2] - q[2]) ** 2;
      segs[n] = pts;
      for (let k = 0; k < 3; k++) {
        let best = Infinity;
        for (const t of [0.2, 0.55, 0.9]) {
          const q = [0, 1, 2].map((i) => pts[k][i] + (pts[k + 1][i] - pts[k][i]) * t);
          const d = surf(q) - radii[n][k];
          if (d < 0) pen += d * d;
          best = Math.min(best, d);
        }
        if (best > 0) gap += best * best; // each segment should touch somewhere along its length
      }
    }
    // palm face: no penetration, and the closest third of it touching
    const pd = palmPts.map(([x, y, z]) => surf(loc(hand.mesh.skeleton.bones[0], x, y, z))).sort((a, b) => a - b);
    for (const d of pd) if (d < 0) pen += d * d;
    for (let i = 0; i < 3; i++) if (pd[i] > 0) gap += pd[i] * pd[i];
    // fingers of the same hand side by side, not through each other
    const fn = ['index', 'middle', 'ring', 'pinky'];
    for (let a = 0; a < 3; a++) {
      const A = segs[fn[a]], B = segs[fn[a + 1]];
      for (let k = 0; k < 3; k++) {
        const mid = [0, 1, 2].map((i) => (A[k][i] + A[k + 1][i]) / 2);
        const d = segDist(mid, B[k], B[k + 1]) - radii[fn[a]][k] - radii[fn[a + 1]][k];
        if (d < 0) self += d * d;
      }
    }
    // palm landmarks: [root-local point (m), gun-space target (mm)]
    for (const [lp, q] of (g.__palm && g.__palm[side]) || []) {
      const h = loc(hand.mesh.skeleton.bones[0], lp[0], lp[1], lp[2]);
      tgt += 2 * ((h[0] - q[0]) ** 2 + (h[1] - q[1]) ** 2 + (h[2] - q[2]) ** 2);
    }
    const wa = wristAngle();
    return { tgt, pen, gap, self, wrist: wa };
  };
  const err = () => {
    apply();
    const t = terms();
    let s = t.tgt + 25 * t.pen + 6 * t.gap + 10 * t.self;
    // neighbouring fingers curl alike (a real grip), so no single finger sticks out
    const fl = ['index', 'middle', 'ring', 'pinky'].map((n) => layout.find((l) => l[0] === n)[1]);
    for (let a = 1; a < 3; a++) for (let j = 0; j < 3; j++) s += 150 * (p[fl[a] + j] - p[fl[a + 1] + j]) ** 2;
    s += 30000 * Math.max(0, t.wrist - (g.__wristMax ?? 0.2)) ** 2;
    if (g.__rot0) s += 200 * ((p[3] - g.__rot0[side][0]) ** 2 + (p[4] - g.__rot0[side][1]) ** 2 + (p[5] - g.__rot0[side][2]) ** 2);
    for (const [n, o, k] of layout) {
      for (let i = 0; i < 3; i++) { const f = p[o + i]; if (f > 0.1) s += 4000 * (f - 0.1) ** 2; if (f < -1.9) s += 4000 * (f + 1.9) ** 2; }
      s += 300 * p[o + 3] ** 2;
      if (k === 5) s += 50 * p[o + 4] ** 2;
    }
    return s;
  };
  if (g.__align) {
    // rotate the hand about the wrist so it points along the forearm (straight wrist), then let the fit close the gaps
    apply();
    wv.set(0, 0, 0.034).applyMatrix4(root.matrixWorld).applyMatrix4(inv);
    const d = elbowOf(A, wv).sub(wv).normalize();
    hv.set(0, 0, 1).transformDirection(root.matrixWorld).transformDirection(inv);
    const qg = new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(hv.clone(), d), g.__alignFrac ?? 1);
    const base = handQuaternionOf(cfg, side === 'L');
    const cur = base.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(p[3], p[4], p[5], 'XYZ')));
    const next = qg.multiply(cur);
    const e = new T.Euler().setFromQuaternion(base.clone().invert().multiply(next), 'XYZ');
    p[3] = e.x; p[4] = e.y; p[5] = e.z;
    g.__rot0 = g.__rot0 || {};
    g.__rot0[side] = [e.x, e.y, e.z];
  }
  const steps = p.map((_, i) => (i < 3 ? 0.004 : i < 6 ? 0.1 : 0.06));
  let best = err();
  for (let pass = 0; pass < (g.__passes ?? 900); pass++) {
    let improved = false;
    for (let i = 0; i < p.length; i++) {
      if (g.__lockRot && i >= 3 && i < 6) continue;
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
  const r = (x, n = 4) => +x.toFixed(n);
  const out = { wrist: p.slice(0, 3).map((x) => r(x)), rot: p.slice(3, 6).map((x) => r(x, 3)), back: cfg.back, fingers: {} };
  for (const [n, o, k] of layout) out.fingers[n] = p.slice(o, o + k).map((x) => r(x, 2));
  const t = terms();
  out.terms = Object.fromEntries(Object.entries(t).map(([k, x]) => [k, r(x, 2)]));
  out.arm = ARMS[side].shoulder.concat(ARMS[side].pole);
  // per-segment contact: min gap along each segment (mm, negative = inside)
  const rep = [];
  for (const n of names) {
    const pts = joints(hand, n);
    const gs = [0, 1, 2].map((k) => Math.min(...[0.2, 0.55, 0.9].map((tt) => surf([0, 1, 2].map((i) => pts[k][i] + (pts[k + 1][i] - pts[k][i]) * tt)) - radii[n][k])).toFixed(1));
    rep.push(`${n} ${gs.join('/')}`);
  }
  out.contact = rep.join('  ');
  return out;
}
return { R: fit('R'), L: fit('L') };
