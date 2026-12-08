// Big, bright close-ups of bench poses for comparing with reference photos (run from tests/):
//   node hand/closeup.mjs <html> <out.png> <shots.json>
// shots.json: [{ "label": "...", "pose": "<preset name>" | { raw pose } | { "drive": { ... } }, "yaw": 0, "pitch": 10,
//   "dist": 0.26, "rot": 0, "view": "solid" | "wire" | "xray", "real": false, "pan": [x, y, z] (world metres off the bench centre) }]  (rot: image turn in quarter turns clockwise, so the forearm can point down as in a photo)
// The glove is drawn light (tan) so folds and contact read (real: true keeps the game's glove material); cells tiled 3 across.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [file, out, shotsFile] = process.argv.slice(2);
const shots = JSON.parse(fs.readFileSync(shotsFile, 'utf8'));
const FONT = path.resolve('hand/malgun.ttf');
if (!fs.existsSync(FONT)) fs.copyFileSync('C:/Windows/Fonts/malgun.ttf', FONT);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 600 } });
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
await page.evaluate(() => {
  const d = window.__game.dev, T = window.__game.__THREE;
  d._realR = d.mats.R; d._tanR = new T.MeshStandardMaterial({ color: 0xc8b49a, roughness: 0.75 });
  d.bench.panel.style.display = 'none'; d.hud.style.visibility = 'hidden';
  document.querySelectorAll('.overlay, #hud-osd').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
});
const tmp = path.resolve(path.dirname(out), '_cu');
fs.mkdirSync(tmp, { recursive: true });
fs.copyFileSync(FONT, path.join(tmp, 'malgun.ttf')); // ffmpeg filter paths cannot hold a drive colon: keep it relative
const files = [];
for (const [i, s] of shots.entries()) {
  await page.evaluate((s) => {
    const d = window.__game.dev, B = d.bench;
    d.mats.R = s.real ? d._realR : d._tanR;
    B.play = null; B.setView(s.view || 'solid');
    if (typeof s.pose === 'string') B.preset(s.pose); else if (s.pose.drive) B.setDrive(s.pose.drive); else B.setPose(s.pose);
    B.S.yaw = s.yaw ?? 0; B.S.pitch = s.pitch ?? 10; B.S.dist = s.dist ?? 0.26; B.S.pan.set(...(s.pan || [0, 0, 0]));
  }, s);
  await page.waitForTimeout(400);
  const f = path.join(tmp, `${i}.png`);
  await page.screenshot({ path: f, clip: { x: 250, y: 0, width: 600, height: 600 } });
  const g = path.join(tmp, `${i}_l.png`);
  const turn = ['', 'transpose=1,', 'transpose=1,transpose=1,', 'transpose=2,'][((s.rot || 0) % 4 + 4) % 4];
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-vf', `${turn}drawtext=fontfile=malgun.ttf:text='${String(s.label).replace(/[:']/g, ' ')}':x=10:y=10:fontsize=28:fontcolor=yellow`, g], { cwd: tmp });
  files.push(g);
}
const cols = Math.min(+(process.env.COLS || 3), files.length), rows = Math.ceil(files.length / cols);
while (files.length < cols * rows) files.push(files[0]);
const lay = files.map((_, k) => `${(k % cols) * 600}_${Math.floor(k / cols) * 600}`).join('|');
execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', files.length > 1 ? `xstack=inputs=${files.length}:layout=${lay}` : 'null', path.resolve(out)]);
fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
console.log('[closeup]', out);
