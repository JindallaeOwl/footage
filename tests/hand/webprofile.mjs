// Finger web profile, run from tests/: node hand/webprofile.mjs <html>
// Cuts the rest-pose glove mesh down the line halfway between two neighbouring fingers' axes and prints, every 2 mm
// out from their knuckles, the top (back) and bottom (palm side) of the glove there, and how far that is below the
// fingers' own back and above their palm side. The web is what still joins them: on a real hand it runs from the
// knuckle heads on the back, sloping ~45 degrees, to about the middle of the base phalanx on the palm side.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
const [file] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
const res = await page.evaluate(() => {
  const g = window.__game, T = g.__THREE, geo = g.dev.bench.hand.mesh.geometry;
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  mesh.updateMatrixWorld(true);
  const rc = new T.Raycaster();
  // fingers' rest axes (GLOVE_FINGERS: knuckle point and splay about y)
  const F = {
    index: [[-0.028, 0.001, -0.088], 0.06, 0.042], middle: [[-0.009, 0.0015, -0.093], 0.0, 0.046],
    ring: [[0.010, 0.001, -0.090], -0.05, 0.043], pinky: [[0.027, -0.001, -0.080], -0.12, 0.033]
  };
  const axisAt = ([a, s], t) => [a[0] - Math.sin(s) * t, a[1], a[2] - Math.cos(s) * t];
  const section = (x, z) => {   // y of every surface crossing on a vertical line
    rc.set(new T.Vector3(x, 0.06, z), new T.Vector3(0, -1, 0));
    return rc.intersectObject(mesh).map((h) => h.point.y);
  };
  const out = {};
  for (const [a, b] of [['index', 'middle'], ['middle', 'ring'], ['ring', 'pinky']]) {
    const rows = [];
    for (let t = -0.010; t <= 0.040 + 1e-9; t += 0.002) {
      const pa = axisAt(F[a], t), pb = axisAt(F[b], t);
      const mid = section((pa[0] + pb[0]) / 2, (pa[2] + pb[2]) / 2);
      const fa = section(pa[0], pa[2]);
      rows.push({ t, mid: mid.length ? [mid[0], mid[mid.length - 1]] : null, fin: fa.length ? [fa[0], fa[fa.length - 1]] : null, gap: Math.hypot(pa[0] - pb[0], pa[2] - pb[2]) });
    }
    out[a + '-' + b] = { len0: F[a][2], rows };
  }
  return out;
});
await browser.close();
const mm = (v) => (v * 1000).toFixed(1).padStart(6);
for (const [pair, { len0, rows }] of Object.entries(res)) {
  console.log(`\n${pair} (base phalanx ${mm(len0)} mm; columns mm: out from knuckles, web top, web bottom, finger top, finger bottom, web top below finger top, web thickness)`);
  for (const r of rows) {
    if (!r.mid) { console.log(`${mm(r.t)}   split`); continue; }
    const [wt, wb] = r.mid, [ft, fb] = r.fin || [NaN, NaN];
    console.log(`${mm(r.t)} ${mm(wt)} ${mm(wb)} ${mm(ft)} ${mm(fb)} ${mm(ft - wt)} ${mm(wt - wb)}`);
  }
}
