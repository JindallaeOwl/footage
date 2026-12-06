// Splits a track.mjs output into frequency bands (FFT of the detrended track, Hann window) and reports RMS per band in mm.
//   node reload/bands.mjs track.json mmPerPx [first last]
import fs from 'node:fs';
const [file, mmS, a0 = '0', a1] = process.argv.slice(2);
const r = JSON.parse(fs.readFileSync(file, 'utf8')), mm = +mmS;
const tr = r.track.slice(+a0, a1 ? +a1 : undefined), n = tr.length, fps = 60;
const bands = [[0, 1.5], [1.5, 4], [4, 7], [7, 13], [13, 30]];
const out = { frames: n, seconds: +(n / fps).toFixed(2) };
for (const [ax, k] of [['x', 0], ['y', 1]]) {
  const v = tr.map((t) => t[k] * mm);
  // remove the straight line through the ends so the drift does not leak into every band
  const lin = v.map((_, i) => v[0] + (v[n - 1] - v[0]) * i / (n - 1));
  const d = v.map((x, i) => x - lin[i]);
  const N = 1024, re = new Float64Array(N), im = new Float64Array(N);
  // zero-padded DFT of the plain detrended signal (no window: we want band energy, Parseval)
  for (let f = 0; f < N; f++) { let a = 0, b = 0; for (let i = 0; i < n; i++) { a += d[i] * Math.cos(2 * Math.PI * f * i / N); b -= d[i] * Math.sin(2 * Math.PI * f * i / N); } re[f] = a; im[f] = b; }
  const res = {};
  for (const [lo, hi] of bands) {
    let e = 0;
    for (let f = 1; f < N / 2; f++) { const hz = f * fps / N; if (hz >= lo && hz < hi) e += 2 * (re[f] ** 2 + im[f] ** 2); }
    if (lo === 0) e += re[0] ** 2;
    res[`${lo}-${hi}Hz`] = +Math.sqrt(e / (N * n)).toFixed(3);
  }
  // peak frequency above 4 Hz
  let pk = 0, pf = 0; for (let f = 1; f < N / 2; f++) { const hz = f * fps / N; const m = re[f] ** 2 + im[f] ** 2; if (hz > 4 && m > pk) { pk = m; pf = hz; } }
  out[ax] = { driftMm: +(v[n - 1] - v[0]).toFixed(2), bandRmsMm: res, peakAbove4Hz: +pf.toFixed(1) };
  // frame-to-frame step RMS (mm/frame): what the eye sees as jitter
  let s = 0; for (let i = 1; i < n; i++) s += (d[i] - d[i - 1]) ** 2;
  out[ax].stepRmsMm = +Math.sqrt(s / (n - 1)).toFixed(3);
}
console.log(JSON.stringify(out, null, 1));
