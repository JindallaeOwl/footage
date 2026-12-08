// POV aim render (bright) beside the reference frame (yt_9.png). usage: node pov.mjs <html> <out.png> [tweak.js]
// Run from tests/grip. A tweak.js runs in the page as fn(w, g, THREE).
import { chromium } from '../node_modules/playwright-core/index.mjs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [file, out, tw] = process.argv.slice(2);
const tweak = tw ? fs.readFileSync(tw, 'utf8') : '';
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1180, height: 664 } });
p.setDefaultTimeout(180000);
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
await p.goto(pathToFileURL(file).href, { timeout: 180000 });
await p.waitForFunction(() => window.__game);
await p.evaluate((tweak) => {
  const g = window.__game, THREE = g.__THREE, w = g.weapon;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.resetPlayer();
  g.playerPos.set(0, 1.56, (9 - 11) * 3.2);
  const h = new THREE.HemisphereLight(0xffffff, 0x666666, 2.4); h.layers.enableAll(); g.scene.add(h);
  g.scene.fog = null;
  w.aiming = true;
  new Function('w', 'g', 'THREE', tweak)(w, g, THREE);
}, tweak);
await p.waitForTimeout(6000);
const full = out.replace(/\.png$/, '_full.png');
await p.screenshot({ path: full });
await b.close();
if (errs.length) console.log('ERR', errs);
const ref = fileURLToPath(new URL('./yt_9.png', import.meta.url));
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', ref, '-i', full, '-filter_complex',
  '[0]scale=1180:664[a];[a][1]hstack', out]);
console.log('ok', out);
