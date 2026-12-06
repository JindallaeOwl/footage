// "How much of the dark viewmodel (gun, gloves) moves between frames": per frame, the share of the screen whose
// brightness changes by more than DIFF where one of the two frames is dark (gun and gloves are near black).
// The camera's own shake is taken out first: the top band of the frame (background only) is matched between frames
// and the second frame is shifted by that before differencing.
//   node reload/motion.mjs video <file> <start s> <dur s> out.json
//   node reload/motion.mjs frames <pattern e.g. dir/f_%d.png> out.json [stab]   (stab: take the camera shake out, for reference frames)
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [mode, ...a] = process.argv.slice(2);
const W = 480, H = 270, DIFF = 22, DARK = 70, BAND = Math.round(H * 0.3), SH = 6;
const args = mode === 'video'
  ? ['-v', 'error', '-ss', a[1], '-t', a[2], '-i', a[0], '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-']
  : ['-v', 'error', '-i', a[0], '-vf', `scale=${W}:${H},format=gray`, '-f', 'rawvideo', '-'];
const out = mode === 'video' ? a[3] : a[1];
const stab = mode === 'video' || a[2] === 'stab';
const ff = spawn('ffmpeg', args);
const frames = [];
let buf = Buffer.alloc(0);
ff.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= W * H) { frames.push(Uint8Array.from(buf.subarray(0, W * H))); buf = buf.subarray(W * H); } });
await new Promise((r) => ff.on('close', r));

const shiftOf = (A, B) => { // background shift of B against A from the top band
  let best = Infinity, sx = 0, sy = 0;
  for (let dy = -SH; dy <= SH; dy++) for (let dx = -SH; dx <= SH; dx++) {
    let s = 0;
    for (let y = SH; y < BAND; y += 2) for (let x = SH; x < W - SH; x += 2) { const d = A[y * W + x] - B[(y + dy) * W + x + dx]; s += d * d; }
    if (s < best) { best = s; sx = dx; sy = dy; }
  }
  return [sx, sy];
};
const res = [];
for (let f = 1; f < frames.length; f++) {
  const A = frames[f - 1], B = frames[f];
  const [sx, sy] = stab ? shiftOf(A, B) : [0, 0];
  let n = 0, tot = 0;
  for (let y = SH; y < H - SH; y++) for (let x = SH; x < W - SH; x++) {
    const p = A[y * W + x], q = B[(y + sy) * W + x + sx];
    tot++;
    if (Math.abs(p - q) > DIFF && Math.min(p, q) < DARK) n++;
  }
  res.push({ t: +(f / 60).toFixed(4), moving: +(100 * n / tot).toFixed(3), cam: [sx, sy] });
}
fs.writeFileSync(out, JSON.stringify(res));
console.log('frames', frames.length, 'peak %', Math.max(...res.map((r) => r.moving)).toFixed(2));
