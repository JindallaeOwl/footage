// Steps the real game loop (composer + bodycam shader) at a fixed rate and captures a frame sequence, then tiles it.
// usage: node seq.mjs <html> <out.png> <fire|walk|sprint|idle|turn> [frames=24] [fps=30] [bright=1] [mp4=0]
//   fire:   three shots, 0.25s apart, standing
//   walk:   walking forward;  sprint: sprinting forward, then releasing shift
//   idle:   standing still (sampled every 4th frame to show slow drift)
//   turn:   mouse sweep right then stop
// With mp4=1 the frames are also written to <out>.mp4 at the capture rate.
// TWEAK=<file.js> runs that file in the page as fn(w, g) after the player reset (to try values without editing the game).
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const [file, out, scenario = 'fire', framesArg = '24', fpsArg = '30', bright = '1', mp4 = '0'] = process.argv.slice(2);
const N = +framesArg, FPS = +fpsArg;
const tweak = process.env.TWEAK ? fs.readFileSync(process.env.TWEAK, 'utf8') : '';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
await page.evaluate(([bright, FPS, tweak]) => {
  const g = window.__game, THREE = g.__THREE;
  window.requestAnimationFrame = () => 0; // stop the real loop; we drive animate() by hand
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.audio.init(g.world.fluorescentPos);
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.resetPlayer();
  g.playerPos.set(0, 1.56, (9 - 11) * 3.2);
  g.isPlaying = true;
  if (tweak) new Function('w', 'g', tweak)(g.weapon, g); // after the reset, so it sticks
  let fixed = 1 / FPS;
  g.clock.getDelta = () => fixed;
  g.__setDt = (d) => { fixed = d; };
  if (bright === '1') {
    const h = new THREE.HemisphereLight(0xffffff, 0x666666, 2.4); h.layers.enableAll(); g.scene.add(h);
    g.scene.fog = null;
  }
  // settle at 60 Hz
  g.__setDt(1 / 60);
  for (let i = 0; i < 90; i++) g.animate();
  g.__setDt(1 / FPS);
}, [bright, FPS, tweak]);

const frames = [];
const tmp = out.replace(/\.png$/, '');
const sub = scenario === 'idle' ? 4 : 1; // idle: sub-steps between captures
for (let i = 0; i < N; i++) {
  await page.evaluate(([scenario, i, FPS, sub]) => {
    const g = window.__game;
    const t = i / FPS;
    const k = g.keys;
    if (scenario === 'fire') {
      if (i === 2 || i === Math.round(2 + 0.25 * FPS) || i === Math.round(2 + 0.5 * FPS)) {
        window.dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
      }
    } else if (scenario === 'walk') {
      k.w = true;
    } else if (scenario === 'sprint') {
      k.w = true;
      k.shift = t < 0.8; // sprint, then drop back to a walk
    } else if (scenario === 'turn') {
      if (i < 8) window.dispatchEvent(new MouseEvent('mousemove', { movementX: 60, movementY: 0 }));
    }
    for (let s = 0; s < sub; s++) g.animate();
  }, [scenario, i, FPS, sub]);
  const f = `${tmp}_${String(i).padStart(3, '0')}.png`;
  await page.screenshot({ path: f });
  frames.push(f);
}
await browser.close();
if (errors.length) console.log('ERRORS', errors);
const cols = +(process.env.TILE_COLS || 6), rows = Math.ceil(N / cols);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', `${tmp}_%03d.png`, '-vf', `scale=${process.env.TILE_W || 320}:-1,tile=${cols}x${rows}`, '-frames:v', '1', out]);
if (mp4 === '1') execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS / sub), '-i', `${tmp}_%03d.png`, '-pix_fmt', 'yuv420p', `${tmp}.mp4`]);
for (const f of frames) fs.unlinkSync(f);
console.log('wrote', out);
