// Fits hand placement + finger angles so joints land on hand-authored grip targets (mm, gun space: x right, y up, u forward)
const T = g.__THREE;
const gun = w.gunGroup;
gun.updateWorldMatrix(true, true);
const inv = new T.Matrix4().copy(gun.matrixWorld).invert();
const SA = Math.sin(0.335), CA = Math.cos(0.335);
// grip frame: a = down the front strap from (u 20, y -40), f = forward of the strap surface, x = right
const G = (x, a, f) => [x, -40 - a * CA - f * SA, 20 - a * SA + f * CA];
const P = (x, y, u) => [x, y, u];
const lens = { index: 0.019, middle: 0.020, ring: 0.019, pinky: 0.017, thumb: 0.023 };
const names = ['index', 'middle', 'ring', 'pinky', 'thumb'];

const targets = {
  R: {
    index: [P(27, -33, 10), P(26, -38, 47), P(7, -36, 57), P(-10, -35, 55)],
    middle: [G(26, 16, -12), G(-9, 16, 9), G(-22, 16, -11), G(-22, 16, -30)],
    ring: [G(26, 35, -14), G(-9, 35, 7), G(-21, 35, -11), G(-21, 35, -29)],
    pinky: [G(24, 54, -22), G(2, 54, -2), G(-15, 54, 1), G(-21, 54, -12)],
    thumb: [null, P(-15, -17, -34), P(-23, -15, -9), P(-24, -14, 13)],
  },
  L: {
    index: [G(-29, 12, 8), G(2, 12, 30), G(20, 12, 18), G(27, 12, 3)],
    middle: [G(-31, 30, 8), G(2, 30, 30), G(20, 30, 18), G(27, 30, 3)],
    ring: [G(-30, 46, 4), G(2, 46, 27), G(19, 46, 15), G(25, 46, 1)],
    pinky: [G(-28, 60, -4), G(-1, 60, 19), G(14, 60, 11), G(20, 60, 0)],
    thumb: [null, P(-33, -40, -2), P(-25, -24, 30), P(-22, -18, 53)],
  },
};

function solve(side) {
  const hand = side === 'R' ? w.handR : w.handL;
  const root = side === 'R' ? w.handRootR : w.handRootL;
  const cfg = w.grip[side];
  const base = new T.Quaternion();
  // params: wrist(3, metres), rot(3), then per finger [f0,f1,f2,splay(,roll)]
  const p = [...cfg.wrist, 0, 0, 0];
  const fp = side === 'R' ? w.grip.fingersR : w.grip.fingersL;
  const layout = [];
  for (const n of names) {
    const v = fp[n] || [];
    const k = n === 'thumb' ? 5 : 4;
    layout.push([n, p.length, k]);
    for (let i = 0; i < k; i++) p.push(v[i] || 0);
  }
  const e = new T.Euler(), q = new T.Quaternion(), v = new T.Vector3();
  const apply = () => {
    cfg.wrist = p.slice(0, 3);
    cfg.rot = p.slice(3, 6);
    for (const [n, o, k] of layout) fp[n] = p.slice(o, o + k);
    w.applyGrip();
    root.updateMatrixWorld(true);
  };
  const loc = (obj, off) => {
    v.set(0, 0, off).applyMatrix4(obj.matrixWorld).applyMatrix4(inv);
    return [v.x * 1000, v.y * 1000, -v.z * 1000];
  };
  const err = () => {
    apply();
    let s = 0;
    for (const n of names) {
      const js = hand.fingers[n], tg = targets[side][n];
      const pts = [loc(js[0], 0), loc(js[1], 0), loc(js[2], 0), loc(js[2], -lens[n])];
      for (let i = 0; i < 4; i++) {
        if (!tg[i]) continue;
        s += (pts[i][0] - tg[i][0]) ** 2 + (pts[i][1] - tg[i][1]) ** 2 + (pts[i][2] - tg[i][2]) ** 2;
      }
    }
    // keep orientation offsets and splay/roll modest
    s += 400 * (p[3] ** 2 + p[4] ** 2 + p[5] ** 2);
    for (const [n, o, k] of layout) {
      for (let i = 0; i < 3; i++) { const f = p[o + i]; if (f > 0.15) s += 4000 * (f - 0.15) ** 2; if (f < -1.9) s += 4000 * (f + 1.9) ** 2; }
      s += 200 * p[o + 3] ** 2;
      if (k === 5) s += 50 * p[o + 4] ** 2;
    }
    return s;
  };
  const steps = p.map((_, i) => (i < 3 ? 0.004 : 0.08));
  let best = err();
  for (let pass = 0; pass < 600; pass++) {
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
    if (!improved) { for (let i = 0; i < steps.length; i++) steps[i] *= 0.6; if (steps[3] < 1e-4) break; }
  }
  err();
  const r = (x, n = 4) => +x.toFixed(n);
  const out = { wrist: p.slice(0, 3).map((x) => r(x)), rot: p.slice(3, 6).map((x) => r(x, 3)), fingers: {} };
  for (const [n, o, k] of layout) out.fingers[n] = p.slice(o, o + k).map((x) => r(x, 2));
  // residual per joint
  const res = [];
  for (const n of names) {
    const js = hand.fingers[n], tg = targets[side][n];
    const pts = [loc(js[0], 0), loc(js[1], 0), loc(js[2], 0), loc(js[2], -lens[n])];
    res.push(n + ' ' + pts.map((pt, i) => tg[i] ? Math.hypot(pt[0] - tg[i][0], pt[1] - tg[i][1], pt[2] - tg[i][2]).toFixed(0) : '-').join('/'));
  }
  out.residual = res.join('  ');
  return out;
}
return { R: solve('R'), L: solve('L') };
