// Renders gunshots offline in Chrome at several places on the map and measures them the way the
// reference was measured (10 ms RMS, dB relative to the peak).
//   node tests/sound.mjs <game.html> [wavOutDir]
// With wavOutDir, also writes each render as a 16-bit stereo WAV for listening.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const [file, wavDir] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.setDefaultTimeout(180000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);

// Grid cells to stand in (gx, gz) and the way to face
const PLACES = [
  { name: 'corridor', gx: 5, gz: 7, face: [0, -1] },     // central corridor, looking along it
  { name: 'longHall', gx: 5, gz: 10, face: [1, 0] },     // bottom corridor junction, looking down the long run
  { name: 'stub', gx: 1, gz: 7, face: [1, 0] },          // end of a short side passage
  { name: 'entrance', gx: 5, gz: 11, face: [0, -1] },    // the wider entrance area
];

const res = await page.evaluate(async (places) => {
  const g = window.__game;
  const out = [];
  for (const pl of places) {
    const p = g.world.gridToWorld(pl.gx, pl.gz);
    const space = g.world.probeAcoustics(p.x, p.z, pl.face[0], pl.face[1]);
    const takes = [];
    for (let k = 0; k < 3; k++) {
      const buf = await g.audio.renderGunshot(space, 2.0);
      const L = buf.getChannelData(0), R = buf.getChannelData(1);
      const w = 480, rms = [];
      let peak = 0;
      for (let i = 0; i + w <= L.length; i += w) {
        let a = 0;
        for (let j = 0; j < w; j++) { const v = 0.5 * (L[i + j] + R[i + j]); a += v * v; peak = Math.max(peak, Math.abs(L[i + j]), Math.abs(R[i + j])); }
        rms.push(Math.sqrt(a / w));
      }
      // interleaved 16-bit PCM for the WAV
      const pcm = new Int16Array(L.length * 2);
      for (let i = 0; i < L.length; i++) { pcm[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; pcm[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
      let bin = '';
      const u8 = new Uint8Array(pcm.buffer);
      for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      takes.push({ rms, peak, wav: k === 0 ? btoa(bin) : null });
    }
    out.push({ name: pl.name, space: { walls: space.walls.map((w) => +w.d.toFixed(2)), minW: +space.minW.toFixed(1), maxW: +space.maxW.toFixed(1), median: +space.median.toFixed(1) }, weights: g.audio.roomWeights(space), takes });
  }
  return out;
}, PLACES);

const dbAt = (rms, ms) => {
  const pk = Math.max(...rms), pi = rms.indexOf(pk);
  const i = pi + Math.round(ms / 10);
  // average of 3 bins to smooth flutter
  const v = (rms[i - 1] + rms[i] + rms[i + 1]) / 3;
  return 20 * Math.log10(v / pk);
};
const checks = [], clipChecks = [];
console.log('reference (5-min video, 51 s):  +0.3s -4 dB   +0.6s -10..-14 dB   +1.0s -20..-22 dB');
for (const r of res) {
  console.log(`\n${r.name}  walls(+x,-x,+z,-z)=${r.space.walls.join(',')}  minW=${r.space.minW} maxW=${r.space.maxW} median=${r.space.median}  rooms=${Object.entries(r.weights).map(([k, v]) => k + ':' + v.toFixed(2)).join(' ')}`);
  for (const t of r.takes) {
    const marks = [50, 100, 200, 300, 450, 600, 800, 1000, 1300].map((ms) => `${ms}:${dbAt(t.rms, ms).toFixed(0)}`);
    console.log(`  peak ${(20 * Math.log10(t.peak)).toFixed(1)} dBFS  ${marks.join('  ')}`);
    clipChecks.push(t.peak < 1.0);
  }
  if (wavDir) {
    fs.mkdirSync(wavDir, { recursive: true });
    const pcm = Buffer.from(r.takes[0].wav, 'base64');
    const h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
    h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(48000, 24);
    h.writeUInt32LE(48000 * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
    fs.writeFileSync(path.join(wavDir, `shot_${r.name}.wav`), Buffer.concat([h, pcm]));
  }
}
// ---- gun against a wall: louder and harsher, but no comb-filtered "pipe" sound ----
const wall = await page.evaluate(async () => {
  const g = window.__game;
  const fft = (re, im) => {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); const ur = re[i + k], ui = im[i + k]; const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s, vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c; re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; } }
  };
  const B = [20, 150, 400, 1000, 2500, 6000, 16000];
  const analyse = (x, s0) => {
    const n = 4096, re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (x[s0 + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    fft(re, im);
    const mag = []; for (let k = 0; k < n / 2; k++) mag.push(10 * Math.log10(re[k] ** 2 + im[k] ** 2 + 1e-20));
    const e = new Array(B.length - 1).fill(0);
    for (let k = 1; k < n / 2; k++) { const f = k * 48000 / n; for (let q = 0; q < e.length; q++) if (f >= B[q] && f < B[q + 1]) e[q] += 10 ** (mag[k] / 10); }
    const t = e.reduce((a, b) => a + b);
    // comb ripple: spread of the spectrum around its 1/3-octave average, 300 Hz - 6 kHz
    let s = 0, c = 0;
    for (let k = Math.round(300 * n / 48000); k < 6000 * n / 48000; k++) {
      const lo = Math.round(k / 1.122), hi = Math.round(k * 1.122);
      let m = 0; for (let j = lo; j <= hi; j++) m += mag[j]; m /= hi - lo + 1;
      s += (mag[k] - m) ** 2; c++;
    }
    return { bands: e.map((v) => 10 * Math.log10(v / t)), ripple: Math.sqrt(s / c) };
  };
  const p = g.world.gridToWorld(5, 7); // corridor 3.2 m wide: walls at x = +-1.6
  const spots = [['centre', 0], ['wall 0.35 m', 1.25], ['muzzle in wall', 1.58]];
  const out = [];
  for (const [name, dx] of spots) {
    const space = g.world.probeAcoustics(p.x + dx, p.z, 1, 0);
    let lvl = 0, rip = 0, bands = null;
    for (let k = 0; k < 4; k++) {
      const buf = await g.audio.renderGunshot(space, 1.0, false, 0);
      const x = buf.getChannelData(0), s0 = Math.floor(0.05 * 48000);
      let e = 0; for (let i = s0; i < s0 + 4800; i++) e += x[i] * x[i];
      lvl += 10 * Math.log10(e / 4800) / 4;
      const a = analyse(x, s0); rip += a.ripple / 4; bands = a.bands;
    }
    out.push({ name, wallD: space.walls[0].d, near: g.audio.nearWall(space).amount, lvl, rip, bands });
  }
  return out;
});
console.log('\nagainst a wall (take 0, first 100 ms): level, comb ripple (dB, lower = smoother), band shares');
for (const w of wall) console.log(`  ${w.name.padEnd(15)} wall ${w.wallD.toFixed(2)} m  near ${w.near.toFixed(2)}  ${w.lvl.toFixed(1)} dB  ripple ${w.rip.toFixed(1)}  [${w.bands.map((b) => b.toFixed(0)).join(' ')}]`);
const louder = wall[1].lvl - wall[0].lvl, ripUp = Math.max(wall[1].rip, wall[2].rip) - wall[0].rip;
const okWall = louder >= 1.5 && louder <= 6 && ripUp < 1.5;
checks.push(okWall);
console.log(`${okWall ? 'PASS' : 'FAIL'}  at a wall: ${louder.toFixed(1)} dB louder (1.5-6), ripple +${ripUp.toFixed(1)} dB over the centre (< 1.5)`);

// ---- shot-to-shot variation: each of the five takes in the same spot ----
const vari = await page.evaluate(async () => {
  const g = window.__game;
  const p = g.world.gridToWorld(5, 7);
  const space = g.world.probeAcoustics(p.x, p.z, 0, -1);
  const fft = (re, im) => {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); const ur = re[i + k], ui = im[i + k]; const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s, vi = re[i + k + len / 2] * s + im[i + k + len / 2] * c; re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; } }
  };
  const B = [20, 150, 400, 1000, 2500, 6000, 16000];
  const bands = (x, s0, n) => {
    const re = new Float64Array(n), im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = (x[s0 + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
    fft(re, im);
    const e = new Array(B.length - 1).fill(0);
    for (let k = 1; k < n / 2; k++) { const f = k * 48000 / n; for (let q = 0; q < e.length; q++) if (f >= B[q] && f < B[q + 1]) e[q] += re[k] ** 2 + im[k] ** 2; }
    const t = e.reduce((a, b) => a + b);
    return e.map((v) => 10 * Math.log10(v / t));
  };
  const out = [];
  for (let take = 0; take < 5; take++) {
    const buf = await g.audio.renderGunshot(space, 1.6, false, take);
    const x = buf.getChannelData(0);
    const s0 = Math.floor(0.05 * 48000);
    let e = 0; for (let i = s0; i < s0 + 4800; i++) e += x[i] * x[i];
    let e2 = 0; for (let i = s0 + 24000; i < s0 + 33600; i++) e2 += x[i] * x[i];
    out.push({ take, head: 10 * Math.log10(e / 4800), at600: 10 * Math.log10(e2 / 9600) - 10 * Math.log10(e / 4800), bands: bands(x, s0, 4096) });
  }
  // the take picker never repeats a take back to back
  let repeats = 0, prev = null;
  for (let i = 0; i < 300; i++) { const b = g.audio.shotPool.next(); if (b === prev) repeats++; prev = b; }
  return { out, repeats };
});
console.log('\nvariation (same spot, each take): first-100ms level, level 0.5-0.7 s after, band shares <150/-400/-1k/-2.5k/-6k/-16k');
for (const v of vari.out) console.log(`  take ${v.take}  ${v.head.toFixed(1)} dB  tail ${v.at600.toFixed(1)} dB  [${v.bands.map((b) => b.toFixed(0)).join(' ')}]`);
const spread = (f) => { const a = vari.out.map(f); return Math.max(...a) - Math.min(...a); };
const levelSpread = spread((v) => v.head), tailSpread = spread((v) => v.at600);
const bandSpread = Math.max(...[0, 1, 2, 3, 4, 5].map((k) => spread((v) => v.bands[k])));
console.log(`  spread: level ${levelSpread.toFixed(1)} dB, tail ${tailSpread.toFixed(1)} dB, widest band ${bandSpread.toFixed(1)} dB`);
checks.push(levelSpread <= 3, tailSpread <= 4, bandSpread <= 8);
console.log(`${levelSpread <= 3 && tailSpread <= 4 && bandSpread <= 8 ? 'PASS' : 'FAIL'}  takes stay close (level <= 3 dB, tail <= 4 dB, any band <= 8 dB)`);
console.log(`${vari.repeats === 0 ? 'PASS' : 'FAIL'}  no take plays twice in a row (300 picks, ${vari.repeats} repeats)`);
checks.push(vari.repeats === 0);

console.log(`\n${clipChecks.every(Boolean) ? 'PASS' : 'FAIL'}  no render clips`);
console.log(`${checks.every(Boolean) && clipChecks.every(Boolean) ? 'PASS' : 'FAIL'}  all sound checks`);
console.log(`${errors.length ? 'FAIL' : 'PASS'}  no page errors ${errors.join(' | ')}`);
await browser.close();
