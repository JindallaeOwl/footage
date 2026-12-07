// GPU cost of the glove material, run from tests/: node hand/glovecost.mjs <html> [variants.json] [width height]
// Draws the hand bench at the given size (default 1920x1080) with the hand filling much of the frame, with the glove
// material and with a plain MeshStandardMaterial in its place; the difference is what the glove's shader costs (both
// skin the same mesh). GPU time from EXT_disjoint_timer_query_webgl2 (the page must run on a GPU that has it).
// One run varies by +-0.1 ms from the next (clocks, the rest of the machine), so the materials take turns, round after
// round, and each round's difference to the plain material is taken; the median of those is printed with its spread.
// variants.json (optional): { "name": [["text in the glove's fragment shader", "what to put there"], ...], ... }, each
// a copy of the glove material with those replacements, timed in the same rounds: what a part of the shader costs.
// Also prints the share of the frame the hand covers and the mesh size.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const args = process.argv.slice(2), file = args[0];
const varFile = args[1] && args[1].endsWith('.json') ? args[1] : null;
const [W = '1920', H = '1080'] = args.slice(varFile ? 2 : 1);
const variants = varFile ? JSON.parse(fs.readFileSync(varFile, 'utf8')) : {};
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: +W, height: +H } });
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
const out = await page.evaluate(async (variants) => {
  const g = window.__game, d = g.dev, B = d.bench, T = g.__THREE, R = g.renderer, gl = R.getContext();
  d.bench.panel.style.display = 'none'; d.hud.style.visibility = 'hidden';
  B.play = null; B.preset('힘 뺀 자세'); B.S.yaw = -40; B.S.pitch = 55; B.S.dist = 0.30;
  const glove = d.mats.R, plain = new T.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.9 });
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { error: 'no EXT_disjoint_timer_query_webgl2' };
  const missing = [];
  const mats = { glove, plain };
  for (const [name, reps] of Object.entries(variants)) {
    const m = glove.clone(), ob = glove.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      ob(sh, r);
      for (const [a, b] of reps) { if (!sh.fragmentShader.includes(a)) missing.push(`${name}: ${a}`); sh.fragmentShader = sh.fragmentShader.split(a).join(b); }
    };
    m.customProgramCacheKey = () => 'glovecost-' + name;
    mats[name] = m;
  }
  const px = new Uint8Array(4);
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  // coverage: the hand drawn white on black
  const white = new T.MeshBasicMaterial({ color: 0xffffff }), bg = B.scene.background;
  d.mats.R = white; B.scene.background = new T.Color(0);
  B.draw(R, d.cam, false);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, buf = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  let cov = 0; for (let i = 0; i < buf.length; i += 4) if (buf[i] > 128) cov++;
  B.scene.background = bg;
  for (const m of Object.values(mats)) { d.mats.R = m; for (let i = 0; i < 20; i++) B.draw(R, d.cam, false); }   // compile, warm up
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  if (missing.length) return { error: 'not in the shader: ' + missing.join(' | ') };
  const time = async (mat, n) => {
    d.mats.R = mat;
    const qs = [];
    for (let i = 0; i < n; i++) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); B.draw(R, d.cam, false); gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); }
    let ns = 0, got = 0;
    for (let tries = 0; tries < 300 && got < qs.length; tries++) {
      await frame();
      for (const q of qs) if (!q.done && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { ns += gl.getQueryParameter(q, gl.QUERY_RESULT); q.done = true; got++; gl.deleteQuery(q); }
    }
    return ns / got / 1e6;
  };
  const ROUNDS = 12, N = 40, names = Object.keys(mats), rounds = [];
  for (let k = 0; k < ROUNDS; k++) {
    const r = {};
    for (const nm of (k % 2 ? names.slice().reverse() : names)) r[nm] = await time(mats[nm], N);
    rounds.push(r);
  }
  d.mats.R = glove;
  const geo = B.hand.mesh.geometry;
  return { w, h, cover: cov / (w * h), rounds, verts: geo.attributes.position.count, tris: geo.index.count / 3 };
}, variants);
await browser.close();
if (out.error) { console.error('[glovecost] ' + out.error); process.exit(1); }
const med = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const q = (a, f) => { const s = a.slice().sort((x, y) => x - y); return s[Math.round(f * (s.length - 1))]; };
const mpx = out.cover * out.w * out.h / 1e6;
console.log(`${out.w}x${out.h}, hand covers ${(out.cover * 100).toFixed(1)}% of the frame (${mpx.toFixed(2)} Mpx); mesh ${out.verts} vertices, ${out.tris} triangles; ${out.rounds.length} rounds`);
console.log(`plain material: whole bench frame ${med(out.rounds.map((r) => r.plain)).toFixed(3)} ms`);
for (const nm of Object.keys(out.rounds[0])) {
  if (nm === 'plain') continue;
  const diff = out.rounds.map((r) => r[nm] - r.plain);
  console.log(`${nm.padEnd(12)} adds ${med(diff).toFixed(3)} ms (middle half of rounds ${q(diff, 0.25).toFixed(3)}..${q(diff, 0.75).toFixed(3)}), ${(med(diff) / mpx).toFixed(3)} ms per million hand pixels`);
}
