// Thumb base twist check (run from tests/): node hand/twist.mjs <html> [pose ...]
// For every vertex mostly on the thumb's bones (t0, t1, t2) and the thenar, compare its distance from the bone axis
// (segment to the next joint) in the rest pose and after skinning in each pose: a candy-wrapper twist shows as
// the cross-section shrinking. Also counts triangles of the thumb region whose facing flips.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const [file, ...poses] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11'] });
const page = await browser.newPage();
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
const out = await page.evaluate((poses) => {
  const g = window.__game, B = g.dev.bench, T = g.__THREE, H = B.hand, mesh = H.mesh, geo = mesh.geometry;
  const P = geo.attributes.position, SI = geo.attributes.skinIndex, SW = geo.attributes.skinWeight, idx = geo.index.array;
  const bones = mesh.skeleton.bones, th = [...H.fingers.thumb, ...(H.twist ? [H.twist] : [])].map((b) => bones.indexOf(b)); // with the twist helper
  const n = P.count, sel = [];
  for (let v = 0; v < n; v++) { let w = 0; for (let k = 0; k < 4; k++) if (th.includes(SI.getComponent(v, k))) w += SW.getComponent(v, k); if (w > 0.25) sel.push(v); }
  const selSet = new Set(sel);
  const segOf = () => { mesh.updateMatrixWorld(true); const inv = mesh.matrixWorld.clone().invert(); const j = H.fingers.thumb.map((b) => b.getWorldPosition(new T.Vector3()).applyMatrix4(inv)); const t2 = H.fingers.thumb[2]; j.push(new T.Vector3(0, 0, -0.0135).applyMatrix4(t2.matrixWorld).applyMatrix4(inv)); return j; };
  const segDist = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return [p.distanceTo(a.clone().addScaledVector(ab, t)), t]; };
  const radial = (pos, J) => sel.map((v) => { const p = pos(v); let best = [Infinity, 0, 0]; for (let s = 0; s < 3; s++) { const [d, t] = segDist(p, J[s], J[s + 1]); if (d < best[0]) best = [d, s, t]; } return best; });
  const skinned = (v) => { const p = new T.Vector3().fromBufferAttribute(P, v); mesh.applyBoneTransform(v, p); return p; };
  const triN = (pos) => { const o = []; for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; if (!selSet.has(a) || !selSet.has(b) || !selSet.has(c)) continue; const A = pos(a), Bv = pos(b), C = pos(c); o.push(Bv.sub(A).cross(C.sub(A))); } return o; };
  B.preset('펴기'); B.draw(g.renderer, g.dev.cam, false);
  const J0 = segOf(), r0 = radial(skinned, J0), n0 = triN(skinned);
  const res = { vertices: sel.length };
  for (const name of poses) {
    B.preset(name); B.draw(g.renderer, g.dev.cam, false);
    const J = segOf(), r = radial(skinned, J), nn = triN(skinned);
    // shrink per segment and along it (5 bands)
    const bands = {};
    r.forEach(([d, s, t], i) => { const [d0, s0, t0] = r0[i]; if (d0 < 0.004) return; const key = `t${s0}.${Math.min(4, Math.floor(t0 * 5))}`; (bands[key] ||= []).push(d / d0); });
    const summary = {};
    for (const [k, a] of Object.entries(bands).sort()) { a.sort((x, y) => x - y); summary[k] = { n: a.length, p10: +a[Math.floor(a.length * 0.1)].toFixed(2), med: +a[Math.floor(a.length / 2)].toFixed(2) }; }
    let flips = 0; nn.forEach((v, i) => { /* rest normals in rest frame, posed in posed frame: compare via local consistency */ });
    // flips: a triangle whose normal turns against its neighbours' average (crumpled skin)
    const adj = new Map();
    let ti = 0; for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; if (!selSet.has(a) || !selSet.has(b) || !selSet.has(c)) continue; for (const v of [a, b, c]) { if (!adj.has(v)) adj.set(v, new T.Vector3()); adj.get(v).add(nn[ti].clone().normalize()); } ti++; }
    ti = 0; for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; if (!selSet.has(a) || !selSet.has(b) || !selSet.has(c)) continue; const m = adj.get(a).clone().add(adj.get(b)).add(adj.get(c)); if (nn[ti].dot(m) < 0) flips++; ti++; }
    let flips0 = 0;
    res[name] = { flips, shrink: summary };
  }
  return res;
}, poses.length ? poses : ['주먹', '엄지 맞섬']);
console.log(JSON.stringify(out, null, 1));
await browser.close();
