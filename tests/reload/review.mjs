// One run, everything needed to judge a reload change against the reference (run from tests/):
//   node reload/review.mjs <html> <empty|tactical> <label> [tweak.js]
// Writes tests/reload/out/review_<label>/:
//   strip_N.png   reference (top) over ours (bottom) at the same times, every 2nd frame (30 fps), 16 per page (for Claude)
//   compare.gif   reference | ours side by side, real speed (30 fps)        (for the user)
//   compare_slow.gif  the same at 1/4 speed (every 60 fps frame)
//   motion.png    motion-amount graph, reference vs ours, our events marked
//   close_T.png   six close views centred on the support hand at contact moments
// Env: REF (reference start, s; default 27.28), CLOSE (comma list of close-view times; default the contact events),
//      SKIP_CLOSE=1 to leave the close views out.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [file, type = 'empty', label = 'now', tweakFile] = process.argv.slice(2);
const VIDEO = 'D:/Download/hitomi_downloader_GUI_test/hitomi_downloaded_youtube/[Gangging Theft Auto] ALL Handguns in BODYCAM - Every Pistol Showcased (Hx3tGOe3ITI).mp4';
const REF = +(process.env.REF || 27.28);
const OUT = path.resolve(`reload/out/review_${label}`);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(`${OUT}/ours`, { recursive: true }); fs.mkdirSync(`${OUT}/ref`, { recursive: true });
const FONT = path.resolve('reload/arial.ttf');
if (!fs.existsSync(FONT)) fs.copyFileSync('C:/Windows/Fonts/arial.ttf', FONT);
const ff = (args, cwd = OUT) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd });
const run = (args) => new Promise((res, rej) => { const p = spawn('node', args, { stdio: 'inherit' }); p.on('close', (c) => (c ? rej(new Error(args.join(' '))) : res())); });
const t0 = Date.now(), lap = (s) => console.log(`[review] ${s} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);

// 1. our reload, every 60 fps frame (game camera, gun/hands layer, fixed variation so runs compare)
const tweak = (tweakFile ? fs.readFileSync(tweakFile, 'utf8') : '') + '\nw.reloadVarForce = w.reloadVarForce || { speed: 1, jitter: [0, 0, 0] };';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const info = await page.evaluate(([type, tweak]) => {
  document.querySelectorAll('.overlay, #hud-osd').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  const g = window.__game, w = g.weapon;
  new Function('w', 'g', tweak)(w, g);
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const real = w.update.bind(w); w.update = () => {};
  g.__step = real; g.__gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
  g.__audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = type === 'empty' ? 0 : 5;
  for (let i = 0; i < 30; i++) g.__step(1 / 60, 0, 0, 0, g.__gait, false, 0, 0, 0, g.__audio);
  w.startReload(g.__audio);
  // bright, plain backdrop so shapes read (the same light as reload/full.mjs)
  const THREE = g.__THREE;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 2.0); hemi.layers.enableAll();
  const dir = new THREE.DirectionalLight(0xffffff, 1.4); dir.layers.enableAll(); dir.position.set(1, 3, 2);
  g.scene.add(hemi, dir);
  g.scene.background = new THREE.Color(0x6a6f72);
  g.__t = 0;
  const tl = w.reloadTimelines[w.reloadType];
  return { end: tl.end / w.reloadVar.speed, events: tl.events.map(([t, n]) => [t / w.reloadVar.speed, n]) };
}, [type, tweak]);
const N = Math.ceil(info.end * 60) + 1;
for (let i = 0; i < N; i++) {
  await page.evaluate((i) => {
    const g = window.__game, w = g.weapon, r = g.renderer;
    if (i > 0) { g.__step(1 / 60, g.__t, 0, 0, g.__gait, false, 0, 0, 0, g.__audio); g.__t += 1 / 60; }
    const W = r.domElement.width, H = r.domElement.height;
    const c = g.camera.clone(); c.layers.set(1); c.fov = g.vmPass.vmCamera.fov; c.aspect = W / H; c.updateProjectionMatrix();
    g.camera.getWorldPosition(c.position); g.camera.getWorldQuaternion(c.quaternion); c.updateMatrixWorld(true);
    const fog = g.scene.fog; g.scene.fog = null;
    r.setRenderTarget(null); r.render(g.scene, c);
    g.scene.fog = fog;
  }, i);
  await page.screenshot({ path: `${OUT}/ours/${i}.png` });
}
await browser.close();
fs.writeFileSync(`${OUT}/events.json`, JSON.stringify(info.events));
lap(`ours: ${N} frames`);

// 2. the reference over the same span
ff(['-ss', String(REF), '-t', String(N / 60 + 0.02), '-i', VIDEO, '-vf', 'scale=960:540', '-frames:v', String(N), '-start_number', '0', 'ref/%d.png']);
lap('reference frames');

// 3. strips for Claude: reference over ours, every 2nd frame, 16 per page
const cell = (src, t, tag, out) => ff(['-i', src, '-vf', `scale=320:180,drawtext=fontfile='${FONT.replace(/\\/g, '/').replace(':', '\\:')}':text='${tag} ${t.toFixed(3)}':x=3:y=3:fontsize=16:fontcolor=yellow:box=1:boxcolor=black@0.6`, out]);
const idx = []; for (let i = 0; i < N; i += 2) idx.push(i);
fs.mkdirSync(`${OUT}/cells`, { recursive: true });
for (const i of idx) {
  cell(`ref/${i}.png`, i / 60, 'ref', `cells/r${i}.png`);
  cell(`ours/${i}.png`, i / 60, 'ours', `cells/o${i}.png`);
}
const per = 16, cols = 8;
for (let p = 0; p * per < idx.length; p++) {
  const page = idx.slice(p * per, (p + 1) * per);
  const inputs = [], lay = [];
  page.forEach((i, k) => {
    const x = (k % cols) * 320, y = Math.floor(k / cols) * 360;
    inputs.push('-i', `cells/r${i}.png`); lay.push(`${x}_${y}`);
    inputs.push('-i', `cells/o${i}.png`); lay.push(`${x}_${y + 180}`);
  });
  ff([...inputs, '-filter_complex', `xstack=inputs=${page.length * 2}:layout=${lay.join('|')}:fill=black`, `strip_${p}.png`]);
}
fs.rmSync(`${OUT}/cells`, { recursive: true });
lap('strips');

// 4. GIFs for the user: reference | ours
const pair = `[0]scale=480:270,drawtext=fontfile='${FONT.replace(/\\/g, '/').replace(':', '\\:')}':text='reference':x=6:y=6:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.5[a];` +
  `[1]scale=480:270,drawtext=fontfile='${FONT.replace(/\\/g, '/').replace(':', '\\:')}':text='ours %{eif\\:n/60*1000\\:d} ms':x=6:y=6:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.5[b];[a][b]hstack`;
ff(['-framerate', '60', '-i', 'ref/%d.png', '-framerate', '60', '-i', 'ours/%d.png', '-filter_complex', `${pair},split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer`, '-r', '30', 'compare.gif']);
ff(['-framerate', '15', '-i', 'ref/%d.png', '-framerate', '15', '-i', 'ours/%d.png', '-filter_complex', `${pair},split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer`, 'compare_slow.gif']);
lap('gifs');

// 5. motion graph
await run(['reload/motion.mjs', 'frames', `${OUT}/ref/%d.png`, `${OUT}/motion_ref.json`, 'stab']);
await run(['reload/motion.mjs', 'frames', `${OUT}/ours/%d.png`, `${OUT}/motion_ours.json`]);
await run(['reload/chart.mjs', `${OUT}/motion_ref.json`, `${OUT}/motion_ours.json`, `${OUT}/motion.png`, '0', `${OUT}/events.json`]);
lap('motion graph');

// 6. close views at the contact moments
if (!process.env.SKIP_CLOSE) {
  const contact = { empty: [0.40, 0.69, 1.12, 1.19], tactical: [0.40, 0.69] };
  const times = process.env.CLOSE ? process.env.CLOSE.split(',').map(Number) : contact[type];
  for (const t of times) await run(['reload/handview.mjs', file, type, String(t), `${OUT}/close_${t.toFixed(2)}.png`, '0.4']);
  lap('close views');
}
console.log(`[review] done: ${OUT}`);
