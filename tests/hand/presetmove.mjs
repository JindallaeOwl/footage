// Pose-button moves on the hand bench, run from tests/: node hand/presetmove.mjs <html> <out.gif> [steps.json]
// Clicks the real panel buttons with the clock frozen and stepped 1/30 s per frame, so every frame of the move is
// caught (a screenshot takes longer than a frame). steps.json: [["버튼 이름", seconds to watch after the click], ...];
// a step shorter than the move clicks the next button mid-way (the move must carry on from where the hand is).
// Also prints the largest jump of any joint between two frames, to catch a snap.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [file, out, stepsFile] = process.argv.slice(2);
const steps = stepsFile ? JSON.parse(fs.readFileSync(stepsFile, 'utf8')) : [['주먹', 0.7], ['펴기', 0.7], ['주먹', 0.2], ['펴기', 0.7], ['권총 왼손', 0.7], ['힘 뺀 자세', 0.7]];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 600 } });
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
await page.evaluate(() => {
  const B = window.__game.dev.bench;
  window.__clock = performance.now(); performance.now = () => window.__clock;
  B.preset('펴기'); B.S.yaw = 90; B.S.pitch = 10; B.S.dist = 0.36;
});
const tmp = path.resolve(path.dirname(out), '_pm');
fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const poseNow = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__game.dev.bench.pose)));
let k = 0, prev = null, worst = { d: 0 };
const shoot = async (label) => {
  await frame();
  const p = await poseNow();
  if (prev) for (const n of Object.keys(p)) { const a = [].concat(p[n]), b = [].concat(prev[n]); a.forEach((x, i) => { const d = Math.abs(x - b[i]); if (d > worst.d) worst = { d, at: label, joint: `${n}[${i}]` }; }); }
  prev = p;
  await page.screenshot({ path: path.join(tmp, `${String(k++).padStart(4, '0')}.png`), clip: { x: 0, y: 0, width: 770, height: 600 } });
};
await shoot('start');
for (const [name, secs] of steps) {
  await page.evaluate((name) => { [...document.querySelectorAll('button')].find((b) => b.textContent === name).click(); }, name);
  for (let t = 0; t < secs; t += 1 / 30) { await page.evaluate(() => { window.__clock += 1000 / 30; }); await shoot(`${name} +${t.toFixed(2)}s`); }
}
await browser.close();
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(tmp, '%04d.png'), '-vf', 'scale=540:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', path.resolve(out)]);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(tmp, '%04d.png'), '-vf', 'select=not(mod(n\\,2)),scale=240:-1,tile=10x' + Math.ceil(k / 20), '-frames:v', '1', path.resolve(out.replace(/\.gif$/, '.png'))]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`[presetmove] ${out}: ${k} frames, largest joint step between frames ${worst.d.toFixed(3)} rad at ${worst.at} (${worst.joint})`);
