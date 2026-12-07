// Neighbour drag check (RIG_PLAN.md R2c-1), run from tests/: node hand/drag.mjs <html>
// Repeats Häger-Ross & Schieber 2000's measurement on the bench hand: each finger in turn is driven from straight to
// full flex (knuckle and middle together) while the others are asked to stay at 0; each finger's position is
// normalised 0 (straight) .. 1 (as far as it flexes when it is the one moved), and the slope of each finger's position
// against the moved finger's is the drag. Prints the measured matrix next to the paper-derived targets and the
// individuation / stationarity indexes next to the paper's.
// Position is the finger's whole flex angle (metacarpal + base + middle + tip joint, about the flex axis), not the
// paper's fingertip point on a straight line: their fingers swung about mid-range, where the tip's arc and that line
// agree; from straight the arc runs across the line and the first degrees of a dragged finger barely register, which
// fitted drags twice too strong (a pointing index bent 25 degrees out of a fist).
// env FIT=1: the tip of a finger also moves with things other than its own drive (the palm's cup follows the ring and
// little fingers' base flex and swings their metacarpals; flex is not linear in fingertip travel), so the drive-level
// drag values that give the paper's fingertip slopes are found by iterating; prints the fitted COUPLE.drag line.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
const [file] = process.argv.slice(2);
const html = fs.readFileSync(file, 'utf8'), DRAG_RE = /drag: \[\[.*\]\]/;
if (!DRAG_RE.test(html)) throw new Error('COUPLE.drag line not found');
const tmpFile = path.join(path.dirname(path.resolve(file)), '_drag_tmp.html'); // beside the page so assets/ resolve
const F = ['index', 'middle', 'ring', 'pinky'];
const want = [[0, 0.059, 0.031, 0.007], [0.038, 0, 0.152, 0.032], [0.020, 0.154, 0, 0.186], [0.005, 0.032, 0.186, 0]];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
async function measure(drag) {
fs.writeFileSync(tmpFile, drag ? html.replace(DRAG_RE, 'drag: ' + JSON.stringify(drag)) : html);
await page.goto(pathToFileURL(tmpFile).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
const res = await page.evaluate(async () => {
  const g = window.__game, B = g.dev.bench, T = g.__THREE, H = B.hand, F = ['index', 'middle', 'ring', 'pinky'];
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  B.play = null;
  const flex = () => F.map((n) => [H.mc[n], ...H.fingers[n]].reduce((a, b) => a + b.rotation.x - b.userData.base.x, 0));
  const N = 21, runs = {};
  for (const j of F) {
    runs[j] = [];
    for (let k = 0; k < N; k++) { const x = k / (N - 1); B.setDrive({ [j]: [x, x, 0] }); await frame(); runs[j].push(flex()); }
  }
  return runs;
});
// per finger: its own instructed run gives the 0..1 range
const norm = F.map((n, i) => { const a = res[n][0][i], b = res[n][res[n].length - 1][i]; return (x) => (x - a) / (b - a); });
const slope = (xs, ys) => { const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  let sxy = 0, sxx = 0; xs.forEach((x, k) => { sxy += (x - mx) * (ys[k] - my); sxx += (x - mx) ** 2; }); return sxy / sxx; };
return F.map((_, i) => F.map((m, j) => { const xs = res[m].map((s) => norm[j](s[j])), ys = res[m].map((s) => norm[i](s[i])); return slope(xs, ys); }));
}
let S;
try {
  if (process.env.FIT) {
    let d = want.map((r) => r.slice());
    for (let it = 0; it < 20; it++) {
      S = await measure(d);
      const err = Math.max(...F.flatMap((_, i) => F.map((_, j) => i === j ? 0 : Math.abs(S[i][j] - want[i][j]))));
      console.log(`fit ${it}: worst slope error ${err.toFixed(4)}  drag ${JSON.stringify(d)}  slopes ${JSON.stringify(S.map((r) => r.map((x) => +x.toFixed(3))))}`);
      if (err < 0.003) break;
      d = d.map((r, i) => r.map((x, j) => i === j ? 0 : +(x + 0.5 * (want[i][j] - S[i][j])).toFixed(3)));
    }
    console.log('fitted: drag: ' + JSON.stringify(d));
  } else S = await measure(null);
} finally { fs.rmSync(tmpFile, { force: true }); await browser.close(); }
console.log('drag: row = finger dragged, column = finger moved      measured (target)');
F.forEach((n, i) => console.log(n.padEnd(7), F.map((_, j) => i === j ? '   -          ' : `${S[i][j].toFixed(3)} (${want[i][j].toFixed(3)})`).join('  ')));
// indexes over the four fingers (the paper's also had the thumb's near-zero entries in each sum, n = 5: same sums / 4)
const II = F.map((_, j) => 1 - F.reduce((a, _, i) => a + (i === j ? 0 : Math.abs(S[i][j])), 0) / 4);
const SI = F.map((_, i) => 1 - F.reduce((a, _, j) => a + (i === j ? 0 : Math.abs(S[i][j])), 0) / 4);
const pII = [0.982, 0.937, 0.907, 0.943], pSI = [0.967, 0.941, 0.908, 0.943], tII = [0.036, 0.016, 0.009, 0.007], tSI = [0.010, 0.007, 0.004, 0.003];
console.log('individuation (moved finger): ' + F.map((n, j) => `${n} ${(II[j] - tSI[j] / 4).toFixed(3)} (${pII[j]})`).join('  '));
console.log('stationarity (dragged finger): ' + F.map((n, i) => `${n} ${(SI[i] - tII[i] / 4).toFixed(3)} (${pSI[i]})`).join('  '));
