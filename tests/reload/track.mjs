// Tracks a patch of the reference video frame by frame (template matching, sub-pixel) and reports its motion:
// slow drift (sway, breathing) and the fast part left after removing a moving average (tremor), with spectra.
//   node reload/track.mjs <video> <start s> <dur s> <cx> <cy> [tw th search mmPerPx out.json]
// cx, cy: patch centre in source pixels; tw, th: patch size (source px); search: max shift per frame (source px).
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [video, ss, dur, cxS, cyS, twS = '240', thS = '200', srS = '60', mmS = '0', outFile] = process.argv.slice(2);
const cx = +cxS, cy = +cyS, tw = +twS, th = +thS, sr = +srS, mmPerPx = +mmS;
const W = tw + 2 * sr + 8, H = th + 2 * sr + 8, X0 = Math.round(cx - W / 2), Y0 = Math.round(cy - H / 2);
const ff = spawn('ffmpeg', ['-v', 'error', '-ss', ss, '-t', dur, '-i', video, '-vf', `crop=${W}:${H}:${X0}:${Y0},format=gray`, '-f', 'rawvideo', '-']);
const frames = [];
let buf = Buffer.alloc(0);
ff.stdout.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  while (buf.length >= W * H) { frames.push(new Float32Array(buf.subarray(0, W * H))); buf = buf.subarray(W * H); }
});
await new Promise((r) => ff.on('close', r));

const half = (f, w, h) => { const o = new Float32Array((w >> 1) * (h >> 1)); for (let y = 0; y < h >> 1; y++) for (let x = 0; x < w >> 1; x++) o[y * (w >> 1) + x] = (f[2 * y * w + 2 * x] + f[2 * y * w + 2 * x + 1] + f[(2 * y + 1) * w + 2 * x] + f[(2 * y + 1) * w + 2 * x + 1]) / 4; return o; };
// zero-mean SSD of template T (tw x th, at tx,ty in frame 0) against frame F at offset (dx,dy)
const cost = (F, Fw, T, Tw, Th, ox, oy) => {
  let s = 0, m = 0;
  for (let y = 0; y < Th; y++) { const r = (oy + y) * Fw + ox; for (let x = 0; x < Tw; x++) m += F[r + x] - T[y * Tw + x]; }
  m /= Tw * Th;
  for (let y = 0; y < Th; y++) { const r = (oy + y) * Fw + ox; for (let x = 0; x < Tw; x++) { const d = F[r + x] - T[y * Tw + x] - m; s += d * d; } }
  return s;
};
const cut = (F, Fw, x0, y0, w, h) => { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = F[(y0 + y) * Fw + x0 + x]; return o; };
const tx0 = sr + 4, ty0 = sr + 4;
const T = cut(frames[0], W, tx0, ty0, tw, th);
const Th2 = half(T, tw, th), tw2 = tw >> 1, th2 = th >> 1;
const track = [];
let px = 0, py = 0;
for (const F of frames) {
  const F2 = half(F, W, H), W2 = W >> 1;
  let best = Infinity, bx = 0, by = 0;
  const r2 = 6; // search around the last position at half res
  for (let dy = -r2; dy <= r2; dy++) for (let dx = -r2; dx <= r2; dx++) {
    const ox = ((tx0 + px) >> 1) + dx, oy = ((ty0 + py) >> 1) + dy;
    if (ox < 0 || oy < 0 || ox + tw2 > W2 || oy + th2 > (H >> 1)) continue;
    const c = cost(F2, W2, Th2, tw2, th2, ox, oy);
    if (c < best) { best = c; bx = ox * 2 - tx0; by = oy * 2 - ty0; }
  }
  // full-res refine, then a parabola through the neighbours for the sub-pixel part
  let fb = Infinity, fx = bx, fy = by; const C = {};
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const ox = tx0 + bx + dx, oy = ty0 + by + dy;
    if (ox < 0 || oy < 0 || ox + tw > W || oy + th > H) continue;
    const c = cost(F, W, T, tw, th, ox, oy); C[`${bx + dx},${by + dy}`] = c;
    if (c < fb) { fb = c; fx = bx + dx; fy = by + dy; }
  }
  const at = (x, y) => C[`${x},${y}`] ?? (() => { const ox = tx0 + x, oy = ty0 + y; return (ox < 0 || oy < 0 || ox + tw > W || oy + th > H) ? fb : cost(F, W, T, tw, th, ox, oy); })();
  const sub = (a, b, c) => { const d = a - 2 * b + c; return d > 0 ? 0.5 * (a - c) / d : 0; };
  const sx = fx + sub(at(fx - 1, fy), fb, at(fx + 1, fy)), sy = fy + sub(at(fx, fy - 1), fb, at(fx, fy + 1));
  track.push([sx, sy, fb / (tw * th)]);
  px = fx; py = fy;
}

const n = track.length, fps = 60;
const mov = (a, win) => a.map((_, i) => { let s = 0, k = 0; for (let j = Math.max(0, i - win); j <= Math.min(a.length - 1, i + win); j++) { s += a[j]; k++; } return s / k; });
const stats = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return { rms: Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length), pp: Math.max(...a) - Math.min(...a) }; };
const spectrum = (a) => { // magnitude per 0.5 Hz band from 0.5 to 30 Hz (Hann window)
  const m = a.reduce((s, v) => s + v, 0) / a.length, out = [];
  for (let f = 0.5; f <= 30; f += 0.5) { let re = 0, im = 0; for (let i = 0; i < a.length; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (a.length - 1)); re += (a[i] - m) * w * Math.cos(2 * Math.PI * f * i / fps); im += (a[i] - m) * w * Math.sin(2 * Math.PI * f * i / fps); } out.push([f, 4 * Math.hypot(re, im) / a.length]); }
  return out;
};
const res = { frames: n, mmPerPx, axes: {} };
for (const [ax, k] of [['x', 0], ['y', 1]]) {
  const a = track.map((t) => t[k]);
  const slow = mov(a, 15); // 0.5 s window
  const fast = a.map((v, i) => v - slow[i]);
  const sp = spectrum(fast), peak = sp.slice(2).reduce((b, v) => (v[1] > b[1] ? v : b));
  const spS = spectrum(slow), peakS = spS.reduce((b, v) => (v[1] > b[1] ? v : b));
  res.axes[ax] = { all: stats(a), slow: stats(slow), fast: stats(fast), fastPeakHz: peak[0], slowPeakHz: peakS[0],
    fastSpectrum: sp.filter((v) => v[0] % 1 === 0).map((v) => [v[0], +v[1].toFixed(3)]) };
}
res.matchCostMax = Math.max(...track.map((t) => t[2]));
const mm = (v) => (mmPerPx ? +(v * mmPerPx).toFixed(3) : undefined);
for (const ax of ['x', 'y']) for (const part of ['all', 'slow', 'fast']) { const s = res.axes[ax][part]; s.rmsPx = +s.rms.toFixed(3); s.ppPx = +s.pp.toFixed(2); s.rmsMm = mm(s.rms); s.ppMm = mm(s.pp); delete s.rms; delete s.pp; }
console.log(JSON.stringify({ ...res, axes: Object.fromEntries(Object.entries(res.axes).map(([k, v]) => [k, { ...v, fastSpectrum: undefined }])) }, null, 1));
for (const ax of ['x', 'y']) console.log(ax, 'fast spectrum px', res.axes[ax].fastSpectrum.map((v) => `${v[0]}:${v[1]}`).join(' '));
if (outFile) fs.writeFileSync(outFile, JSON.stringify({ ...res, track }));
