// Builds the recorded sound effects and embeds them in the game HTML.
//
//   node tools/sfx.mjs <download-dir>
//
// Every source is a CC0 recording on Freesound (see assets/sfx/CREDITS.md). The script downloads the
// high-quality previews into <download-dir> (use an empty folder outside the repo), cuts the takes listed
// below, encodes them to Ogg Opus in assets/sfx/, and rewrites the <script id="sfx-data"> block in the HTML.
// Needs ffmpeg (with libopus) on PATH.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = path.join(root, 'footage_04_bodycam_horror_fps.html');
const outDir = path.join(root, 'assets', 'sfx');
const dlDir = process.argv[2];
if (!dlDir) { console.error('usage: node tools/sfx.mjs <download-dir>'); process.exit(1); }
fs.mkdirSync(dlDir, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const SR = 48000;

// Freesound previews: id -> preview path
const SOURCES = {
  731942: '731/731942_15161028', // 9mm Pistol Gunshots, DledeSOUND
  589849: '589/589849_3670066', // Taurus G2c Slide Racking, NoonerBear
  854460: '854/854460_7157894', // Glock magazine removed and re-inserted, seroutonin//deprived
  318964: '318/318964_5421667', // Bouncing Shell Casings (Various Sizes), GryffDavid
  842748: '842/842748_71257', // Glock 17 Trigger Pull, qubodup
  192295: '192/192295_3276562', // Bathroom - 1 - Flattened (IR), Ligidium
  537649: '537/537649_4838691', // IR_ST_Hallway_01, Tim_Verberne
  537675: '537/537675_4838691', // IR_ST_Parking_Garage_01, Tim_Verberne
};

// Takes: [name, source id, approximate start (s), length (s), options]
//   pre:   seconds kept before the refined onset
//   fade:  fade-out length at the end
//   peak:  align to the loudest point after `at` instead of the first onset (start = peak - pre)
//   ir:    impulse response: cut at the direct sound, keep stereo, fade the first `irFade` seconds in
const TAKES = [
  // Gunshot body: five shots of the same 9mm from one session
  ...[0.81, 3.73, 5.596, 8.195, 9.397].map((t, i) => [`shot${i}`, 731942, t, 0.8, { pre: 0.004, fade: 0.32, kbps: 128, headRms: -16.5 }]),
  // Slide slamming home (slide release), three takes of the same pistol
  ...[1.86, 6.565, 18.68].map((t, i) => [`slam${i}`, 589849, t, 0.3, { pre: 0.006, fade: 0.12 }]),
  // Hand taking the locked-back slide: only the first contact of a rack
  ['grab0', 589849, 3.205, 0.14, { pre: 0.01, fade: 0.05 }],
  ['grab1', 589849, 0.075, 0.14, { pre: 0.01, fade: 0.05 }],
  // Magazine release press + magazine sliding out
  ['magOut0', 854460, 0.275, 0.24, { pre: 0.01, fade: 0.08 }],
  ['magOut1', 854460, 3.51, 0.2, { pre: 0.01, fade: 0.07 }],
  ['magOut2', 854460, 7.495, 0.24, { pre: 0.01, fade: 0.08 }],
  // Magazine seating click (aligned on the loudest hit)
  ['magIn0', 854460, 1.74, 0.26, { peak: true, pre: 0.05, fade: 0.1 }],
  ['magIn1', 854460, 4.7, 0.26, { peak: true, pre: 0.05, fade: 0.1 }],
  ['magIn2', 854460, 8.015, 0.26, { peak: true, pre: 0.05, fade: 0.1 }],
  // Magazine tip entering the magwell (the scrape before the seat)
  ['magEnter0', 854460, 1.74, 0.2, { pre: 0.005, fade: 0.06 }],
  ['magEnter1', 854460, 4.395, 0.2, { pre: 0.005, fade: 0.06 }],
  // 9mm-size casings on a tiled floor (the highest-ringing group of the recording), bounce and roll
  ...[6.955, 8.495, 11.185, 13.09, 15.33, 35.735, 2.64, 34.345].map((t, i) => [`casing${i}`, 318964, t, 0.75, { pre: 0.004, fade: 0.25 }]),
  // Dry trigger pull (empty gun)
  ['dry0', 842748, 0.0, 0.25, { pre: 0.004, fade: 0.06 }],
  // Rooms
  ['irSmall', 192295, 0, 1.1, { ir: true, irFade: 0.02, fade: 0.4, kbps: 96 }],
  ['irHall', 537649, 0, 2.4, { ir: true, irFade: 0.025, fade: 0.8, kbps: 96 }],
  ['irLarge', 537675, 0, 3.6, { ir: true, irFade: 0.03, fade: 1.2, kbps: 96 }],
];

function download(id) {
  const file = path.join(dlDir, `${id}.ogg`);
  if (!fs.existsSync(file)) {
    const url = `https://cdn.freesound.org/previews/${SOURCES[id]}-hq.ogg`;
    execFileSync('curl', ['-s', '-f', '-A', 'Mozilla/5.0', '-o', file, url]);
  }
  return file;
}

function decode(file, channels) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', String(channels), '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const ch = [];
  for (let c = 0; c < channels; c++) {
    const a = new Float32Array(all.length / channels);
    for (let i = 0; i < a.length; i++) a[i] = all[i * channels + c];
    ch.push(a);
  }
  return ch;
}

function cut(name, id, at, len, o) {
  const channels = o.ir ? 2 : 1;
  const ch = decode(download(id), channels);
  const mono = ch.length === 1 ? ch[0] : ch[0].map((v, i) => 0.5 * (v + ch[1][i]));
  const a = Math.floor(at * SR);
  const b = Math.min(mono.length, a + Math.floor(0.45 * SR));
  let pk = 0, pi = a;
  for (let i = a; i < b; i++) if (Math.abs(mono[i]) > pk) { pk = Math.abs(mono[i]); pi = i; }
  let start;
  if (o.ir || o.peak) start = pi;
  else { start = pi; for (let i = Math.max(0, a - Math.floor(0.03 * SR)); i < pi; i++) if (Math.abs(mono[i]) > pk * 0.25) { start = i; break; } }
  start = Math.max(0, start - Math.floor((o.pre || 0) * SR));
  const n = Math.min(Math.floor(len * SR), mono.length - start);
  const fadeN = Math.floor((o.fade || 0) * SR), inN = Math.floor((o.irFade || 0.001) * SR);
  const out = ch.map((c) => {
    const s = c.slice(start, start + n);
    for (let i = 0; i < n; i++) {
      let g = 1;
      if (i < inN) g *= o.ir ? (i / inN) ** 2 : i / inN; // the IR's own direct sound and first reflections are left to the game
      if (i > n - fadeN) g *= ((n - i) / fadeN) ** 2;
      s[i] *= g;
    }
    return s;
  });
  // Peak-normalise to -1 dBFS (IRs: normalise energy so the rooms can be mixed by weight)
  if (o.ir) {
    let e = 0; for (const s of out) for (const v of s) e += v * v;
    const g = 1 / Math.sqrt(e / out.length / SR * 8);
    for (const s of out) for (let i = 0; i < s.length; i++) s[i] *= g;
  } else {
    let m = 0; for (const s of out) for (const v of s) m = Math.max(m, Math.abs(v));
    let g = 0.891 / m;
    if (o.headRms) {
      // Same loudness over the first 100 ms for every take (peaks differ from take to take)
      let e = 0; const hn = Math.min(n, Math.floor(0.1 * SR));
      for (let i = 0; i < hn; i++) e += out[0][i] * out[0][i];
      g = Math.min(g, 10 ** (o.headRms / 20) / Math.sqrt(e / hn));
    }
    for (const s of out) for (let i = 0; i < s.length; i++) s[i] *= g;
  }
  const inter = new Float32Array(n * channels);
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) inter[i * channels + c] = out[c][i];
  const dest = path.join(outDir, `${name}.opus`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', String(channels), '-i', '-',
    '-c:a', 'libopus', '-b:a', `${o.kbps || 96}k`, '-application', 'audio', dest], { input: Buffer.from(inter.buffer) });
  return dest;
}

const data = {};
for (const [name, id, at, len, o] of TAKES) {
  const f = cut(name, id, at, len, o);
  data[name] = fs.readFileSync(f).toString('base64');
  console.log(`${name.padEnd(10)} ${String(fs.statSync(f).size).padStart(6)} B`);
}

const block = `<script type="application/json" id="sfx-data">${JSON.stringify(data)}</script>`;
let src = fs.readFileSync(html, 'utf8');
const re = /<script type="application\/json" id="sfx-data">[^<]*<\/script>/;
if (re.test(src)) src = src.replace(re, block);
else src = src.replace('  <script type="module">', `  <!-- Recorded sound effects (Ogg Opus, base64). Generated by tools/sfx.mjs; sources in assets/sfx/CREDITS.md -->\n  ${block}\n\n  <script type="module">`);
fs.writeFileSync(html, src);
console.log(`embedded ${Object.keys(data).length} sounds, ${(block.length / 1024).toFixed(0)} KB`);
