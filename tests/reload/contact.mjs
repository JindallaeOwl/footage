// Measures reload contacts frame by frame (no rendering): left glove vs slide (signed distance to the slide's box, mm),
// left hand slip on the slide while it holds it, and left glove/forearm penetration into the right glove/forearm
// (nearest right-surface vertex, sign from its normal).
// usage: node reload/contact.mjs <html> [empty|tactical] [fps] [tweak.js]   (run from tests/)
import { chromium } from 'file:///D:/Owl/footage/tests/node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, type = 'empty', fpsArg = '60', tweakFile] = process.argv.slice(2);
const tweak = tweakFile ? fs.readFileSync(tweakFile, 'utf8') : '';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(600000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const rows = await page.evaluate(([type, fps, tweak]) => {
  const g = window.__game, w = g.weapon, T = g.__THREE;
  if (tweak) new Function('w', 'g', tweak)(w, g);
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const step = w.update.bind(w);
  w.update = () => {};
  const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
  const audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = type === 'empty' ? 0 : 5;
  for (let i = 0; i < 30; i++) step(1 / 60, 0, 0, 0, gait, false, 0, 0, 0, audio);
  w.startReload(audio);

  // slide box (slide local)
  let slideMesh = null;
  w.slide.traverse((o) => { if (o.isMesh && !slideMesh) slideMesh = o; });
  slideMesh.geometry.computeBoundingBox();
  const SB = slideMesh.geometry.boundingBox.clone().applyMatrix4(slideMesh.matrix);
  const sdfBox = (p) => { // p in slide local; + outside, - inside
    const dx = Math.max(SB.min.x - p.x, p.x - SB.max.x), dy = Math.max(SB.min.y - p.y, p.y - SB.max.y), dz = Math.max(SB.min.z - p.z, p.z - SB.max.z);
    const o = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
    return o > 0 ? o : Math.max(dx, dy, dz);
  };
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
  const SLIDE_P = [[-26, 0], [150, 0], [160.5, 10.5], [160.5, 21.5], [156.5, 26], [-23, 26], [-26, 22.5]];
  const sdSlide = (p) => { const x = p.x * 1000, y = p.y * 1000, u = -p.z * 1000; const a = sd2(SLIDE_P, u, y) + 2.7, b = Math.abs(x) - 12.75 + 2.7; return (Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - 2.7) / 1000; };
  const polyM = (pts) => pts.map(([u, y]) => [u * 1000, y * 1000]);
  const ext = (pts, hw, r) => (x, y, u) => { const a = sd2(pts, u, y) + r, b = Math.abs(x) - hw + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
  const frame = ext(polyM([[0.149, -0.0005], [0.151, -0.020], [0.079, -0.021], [0.077, -0.044], [0.071, -0.050], [0.036, -0.0505], [0.024, -0.042], [0.020, -0.040], [0.0000, -0.0976], [-0.0472, -0.0812], [-0.0425, -0.063], [-0.0295, -0.030], [-0.0335, -0.019], [-0.038, -0.011], [-0.032, -0.004], [-0.022, -0.0005]]), 11.75, 1.8);
  const guardHole = ext(polyM([[0.0705, -0.025], [0.0705, -0.0415], [0.064, -0.0455], [0.037, -0.0455], [0.0285, -0.038], [0.0305, -0.025]]), 30, 0);
  const gripS = ext(polyM([[0.0175, -0.0385], [-0.0005, -0.0945], [-0.0432, -0.0795], [-0.0395, -0.063], [-0.0262, -0.0315], [-0.012, -0.024], [0.006, -0.0255]]), 15.25, 4.5);
  const lightS = ext(polyM([[0.083, -0.0212], [0.144, -0.0212], [0.144, -0.0425], [0.095, -0.0425], [0.082, -0.033]]), 12.75, 2.5);
  const frameSD = (p) => { const x = p.x * 1000, y = p.y * 1000, u = -p.z * 1000; return Math.min(Math.max(frame(x, y, u), -guardHole(x, y, u)), gripS(x, y, u), lightS(x, y, u)) / 1000; };
  const faceOf = (p) => { // nearest face name of the slide
    const d = { left: Math.abs(p.x + 0.01275), right: Math.abs(p.x - 0.01275), bottom: Math.abs(p.y), top: Math.abs(p.y - 0.026), front: Math.abs(p.z - SB.min.z), rear: Math.abs(p.z - SB.max.z) };
    return Object.entries(d).sort((a, b) => a[1] - b[1])[0][0];
  };

  // skinned vertex positions (world) and dominant bone per vertex
  const v = new T.Vector3();
  const skinned = (mesh) => {
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position, n = pos.count, out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v); // applies the bone transform for skinned meshes
      v.applyMatrix4(mesh.matrixWorld);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    return out;
  };
  const normalsOf = (P, geo, flip) => {
    const n = P.length / 3, N = new Float32Array(n * 3), idx = geo.index;
    const tri = idx ? idx.count / 3 : n / 3;
    for (let t = 0; t < tri; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3, b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      if (flip) nx = -nx, ny = -ny, nz = -nz;
      for (const k of [a, b, c]) { N[k * 3] += nx; N[k * 3 + 1] += ny; N[k * 3 + 2] += nz; }
    }
    for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
    return N;
  };
  const gl = w.handL.mesh.geometry, si = gl.attributes.skinIndex, sw = gl.attributes.skinWeight;
  const NAMES = ['palm', 'palm', 'cuff', 'index', 'index', 'indexTip', 'middle', 'middle', 'middleTip', 'ring', 'ring', 'ringTip', 'pinky', 'pinky', 'pinkyTip', 'thumb', 'thumb', 'thumbTip'];
  const region = [];
  for (let i = 0; i < si.count; i++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); best = si.getComponent(i, k); }
    region.push(NAMES[best] || 'b' + best);
  }
  const foreR = w.arms.find((a) => a.side > 0).fore, foreL = w.arms.find((a) => a.side < 0).fore;
  const meshPts = (m) => {
    m.updateMatrixWorld(true);
    const pos = m.geometry.attributes.position, n = pos.count, P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
    return P;
  };
  const flipR = w.handR.mesh.matrixWorld.determinant() < 0;

  const rc = new T.Raycaster(); rc.layers.enableAll();
  const DIRS = [[1, 0.2, 0.1], [-0.3, 1, 0.2], [0.1, -0.4, 1], [-1, -0.3, 0.4], [0.3, -1, -0.6]].map((a) => new T.Vector3(...a).normalize());
  w.handR.mesh.material.side = T.DoubleSide; foreR.material.side = T.DoubleSide;
  const tl = w.reloadTimelines[type], out = [];
  const inv = new T.Matrix4();
  let grabRef = null;
  const dt = 1 / fps;
  let t = 0;
  while (w.reloading) {
    step(dt, t, 0, 0, gait, false, 0, 0, 0, audio);
    t += dt;
    if (!w.reloading) break;
    w.gunGroup.updateWorldMatrix(true, true);
    w.camera.updateMatrixWorld(true);
    const L = skinned(w.handL.mesh);
    // left glove vs slide
    w.slide.updateWorldMatrix(true, false);
    inv.copy(w.slide.matrixWorld).invert();
    const per = {};
    let minAll = 1e9, minAllR = '', minF = 1e9, minFR = '';
    const ginv = new T.Matrix4().copy(w.gunGroup.matrixWorld).invert(), gv = new T.Vector3();
    for (let i = 0; i < L.length / 3; i++) {
      v.set(L[i * 3], L[i * 3 + 1], L[i * 3 + 2]).applyMatrix4(inv);
      const d = sdSlide(v), r = region[i];
      if (!per[r] || d < per[r].d) per[r] = { d, face: faceOf(v) };
      gv.set(L[i * 3], L[i * 3 + 1], L[i * 3 + 2]).applyMatrix4(ginv);
      const df = frameSD(gv);
      if (df < minF) minF = df, minFR = r + '@' + [gv.x, gv.y, -gv.z].map((x) => (x * 1000).toFixed(0)).join(',');
      if (d < minAll) minAll = d, minAllR = r + '@' + [v.x, v.y, -v.z].map((x) => (x * 1000).toFixed(0)).join(',');
    }
    // hand slip relative to the slide while L = 'slide'
    const seg = w._seg, key = seg && (seg.s < 0.5 ? seg.a : seg.b);
    w.handRootL.updateWorldMatrix(true, false);
    const hp = new T.Vector3().setFromMatrixPosition(w.handRootL.matrixWorld).applyMatrix4(inv);
    // penetration into right glove + right forearm
    const R = skinned(w.handR.mesh), RN = normalsOf(R, w.handR.mesh.geometry, flipR);
    const FR = meshPts(foreR);
    const FRN = (() => { const g2 = foreR.geometry; if (!g2.attributes.normal) g2.computeVertexNormals(); const nn = g2.attributes.normal, N = new Float32Array(nn.count * 3), nm = new T.Matrix3().getNormalMatrix(foreR.matrixWorld); for (let i = 0; i < nn.count; i++) { v.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize(); N[i * 3] = v.x; N[i * 3 + 1] = v.y; N[i * 3 + 2] = v.z; } return N; })();
    const targets = [['Rglove', R, RN], ['Rsleeve', FR, FRN]];
    const FL = meshPts(foreL);
    const sources = [['Lglove', L, 3], ['Lsleeve', FL, 1]];
    let pen = { d: 0 }, gap = { d: 1e9 };
    const cands = [];
    for (const [sn, S, stride] of sources) {
      for (let i = 0; i < S.length / 3; i += stride) {
        const px = S[i * 3], py = S[i * 3 + 1], pz = S[i * 3 + 2];
        for (const [tn, P, N] of targets) {
          let bd = 1e9, bj = -1;
          for (let j = 0; j < P.length / 3; j++) {
            const dx = px - P[j * 3], dy = py - P[j * 3 + 1], dz = pz - P[j * 3 + 2], d = dx * dx + dy * dy + dz * dz;
            if (d < bd) bd = d, bj = j;
          }
          const dist = Math.sqrt(bd), along = (px - P[bj * 3]) * N[bj * 3] + (py - P[bj * 3 + 1]) * N[bj * 3 + 1] + (pz - P[bj * 3 + 2]) * N[bj * 3 + 2];
          if (along < 0 && dist < 0.04) cands.push({ p: [px, py, pz], d: dist, tn, what: `${sn === 'Lglove' ? region[i] : sn}->${tn}` });
          else if (dist < gap.d) gap = { d: dist, what: `${sn === 'Lglove' ? region[i] : sn}->${tn}` };
        }
      }
    }
    // parity test: odd hits on most of 5 rays = inside
    w.handR.mesh.boundingSphere = null;
    cands.sort((a, b) => b.d - a.d);
    let tested = 0;
    for (const c of cands) {
      if (tested >= 25) break;
      tested++;
      const obj = c.tn === 'Rglove' ? w.handR.mesh : foreR;
      let odd = 0;
      for (const dir of DIRS) {
        rc.set(v.set(...c.p), dir);
        if (rc.intersectObject(obj, false).length % 2) odd++;
      }
      if (odd >= 3) { pen = c; break; }
    }
    const mm = (x) => +(x * 1000).toFixed(1);
    const row = { t: +t.toFixed(3), k: seg ? `${seg.a.t}->${seg.b.t}` : '', L: key ? (typeof key.L === 'string' ? key.L : 'cam') : '', slide: mm(w.slideOffset),
      slideMin: mm(minAll) + ' ' + minAllR, frameMin: mm(minF) + ' ' + minFR, penD: pen.d ? mm(pen.d) : 0, penW: pen.d ? pen.what : '',
      palm: per.palm ? mm(per.palm.d) + per.palm.face[0] : '', tips: ['thumbTip', 'indexTip', 'middleTip', 'ringTip', 'pinkyTip'].map((r) => per[r] ? mm(per[r].d) + per[r].face[0] : '').join(' '),
      hand: [hp.x, hp.y, hp.z].map(mm).join(','), pen: pen.d ? mm(pen.d) + ' ' + pen.what + ' @gun ' + (() => { const q = new T.Vector3(...pen.p).applyMatrix4(new T.Matrix4().copy(w.gunGroup.matrixWorld).invert()); return [q.x, q.y, q.z].map(mm).join(','); })() : 0, gapR: mm(gap.d) + ' ' + (gap.what || '') };
    out.push(row);
  }
  return { rows: out, box: [SB.min.toArray(), SB.max.toArray()].map((a) => a.map((x) => +(x * 1000).toFixed(1))), n: [gl.attributes.position.count, w.handR.mesh.geometry.attributes.position.count, foreR.geometry.attributes.position.count] };
}, [type, Number(fpsArg), tweak]);
console.log('slide box mm (slide local, min/max):', JSON.stringify(rows.box), 'verts L/R/sleeve', rows.n.join('/'));
console.log('faces: l r t(op) b(ottom) f(ront) r(ear); negative = inside the slide box; pen = depth into right glove/sleeve');
for (const r of rows.rows) console.log([r.t, r.k.padEnd(12), r.L.padEnd(5), 'slide', r.slide, '| min', r.slideMin.padEnd(30), '| frame', r.frameMin.padEnd(28), '| palm', r.palm.padEnd(7), '| tips T I M R P', r.tips.padEnd(34), '| hand', r.hand.padEnd(20), '| pen', String(r.pen).padEnd(48), '| gapR', r.gapR].join(' '));
// summary: worst penetrations per 0.1 s window (slide, frame/grip, firing hand), mm
console.log('\nSUMMARY window | slide min | frame min | right hand pen');
for (let a = 0; a < 2; a += 0.1) {
  const R = rows.rows.filter((r) => r.t >= a && r.t < a + 0.1); if (!R.length) continue;
  const worst = (f) => R.reduce((m, r) => (f(r) < f(m) ? r : m));
  const ws = worst((r) => parseFloat(r.slideMin)), wf = worst((r) => parseFloat(r.frameMin)), wp = worst((r) => -r.penD);
  console.log(`${a.toFixed(1)}-${(a + 0.1).toFixed(1)} | ${ws.slideMin} (${ws.t}) | ${wf.frameMin} (${wf.t}) | ${wp.penD} ${wp.penW} (${wp.t})`);
}
if (errors.length) console.log('ERRORS', errors);
await browser.close();
