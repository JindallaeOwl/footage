// Records the game's real-time audio output while firing, dry-firing and reloading, then reports the
// level over time (10 ms RMS) so the live path (not just the offline render) is checked.
//   node tests/soundlive.mjs <game.html> [out.webm]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const [file, outFile] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.setDefaultTimeout(180000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);

const res = await page.evaluate(async () => {
  const g = window.__game, a = g.audio;
  a.init(g.world.fluorescentPos);
  await a.ctx.resume();
  await new Promise((r) => setTimeout(r, 600)); // rooms load
  const rooms = Object.fromEntries(Object.entries(a.weaponBus.rooms).map(([k, v]) => [k, !!v.buffer]));
  const tap = a.ctx.createMediaStreamDestination();
  a.limiter.connect(tap);
  const rec = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.start();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const marks = {};
  const t0 = performance.now();
  const mark = (k) => { marks[k] = +((performance.now() - t0) / 1000).toFixed(2); };
  g.isPlaying = true;
  await wait(500);
  const w = g.weapon;
  // two single shots 1.6 s apart, then a quick double tap, then the last round, a dry fire and an empty reload
  w.ammo = 4;
  for (const gap of [1600, 1600, 180, 1600]) {
    w.fireCooldown = 0; w.sprintW = 0; w.reloading = false;
    w.tryFire(a, g.destruction, g.world, g.monster);
    mark('shot' + Object.keys(marks).length);
    const until = performance.now() + gap;
    while (performance.now() < until) { g.destruction.update(1 / 60, g.camera, a); await wait(16); }
  }
  w.fireCooldown = 0; w.tryFire(a, g.destruction, g.world, g.monster); mark('dry');
  await wait(600);
  w.startReload(a); mark('reload');
  const until = performance.now() + 3000;
  while (performance.now() < until) { w.update(1 / 60, g.elapsed, 0, 0, { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, false, 0, 0, 0, a); await wait(16); }
  rec.stop();
  await new Promise((r) => { rec.onstop = r; });
  const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { rooms, marks, webm: btoa(bin), rate: a.ctx.sampleRate };
});

const webm = outFile || 'soundlive.webm';
fs.writeFileSync(webm, Buffer.from(res.webm, 'base64'));
const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', webm, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
const w = 4800, env = [];
for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let j = 0; j < w; j++) s += x[i + j] ** 2; env.push(10 * Math.log10(s / w + 1e-12)); }
console.log('rooms loaded:', JSON.stringify(res.rooms), ' context rate', res.rate);
console.log('events (s):', JSON.stringify(res.marks));
console.log('100 ms RMS dBFS:');
for (let i = 0; i < env.length; i += 20) console.log(`  ${(i / 10).toFixed(1).padStart(4)}s  ${env.slice(i, i + 20).map((v) => v.toFixed(0).padStart(4)).join('')}`);
const zeroRuns = env.filter((v) => v < -100).length;
const ok = Object.values(res.rooms).every(Boolean);
console.log(`${ok ? 'PASS' : 'FAIL'}  all three rooms loaded in the live context`);
console.log(`${errors.length ? 'FAIL' : 'PASS'}  no page errors or warnings ${errors.join(' | ')}`);
console.log(`info  ${zeroRuns} fully silent 100 ms blocks`);
await browser.close();
