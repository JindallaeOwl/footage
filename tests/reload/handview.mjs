// Close views centred on the support hand at a reload time, through the game's own dev view (?dev).
//   node reload/handview.mjs <html> <empty|tactical> <t> out.png [dist]
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, type, tArg, out, distArg = '0.22'] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 900, height: 700 } });
p.setDefaultTimeout(180000);
await p.goto(pathToFileURL(file).href + '?dev', { timeout: 180000 });
await p.waitForFunction(() => window.__game && window.__game.dev);
await p.keyboard.press('Backquote');
await p.evaluate(([type, T]) => {
  const g = window.__game, d = g.dev, w = g.weapon;
  w.reloadVarForce = { speed: 1, jitter: [0, 0, 0] };
  w.ammo = type === 'empty' ? 0 : 5;
  d.S.colour = true; d.S.hold = false;
  w.startReload(g.audio); d.run = false;
  d._left = Math.round(T * 60);
  const orig = d.gameDt.bind(d);
  d.gameDt = (f) => (d._left-- > 0 ? 1 / 60 : 0);
}, [type, +tArg]);
await p.waitForFunction(() => window.__game.dev._left < 0);
const shots = [];
for (const [yaw, pitch] of [[200, 25], [160, 20], [270, 10], [90, 10], [180, 80], [180, -60]]) {
  await p.evaluate(([yaw, pitch, dist]) => {
    const g = window.__game, d = g.dev, w = g.weapon, THREE = g.__THREE;
    d.grab();
    const hp = new THREE.Vector3(); w.handL.mesh.skeleton.bones[1].getWorldPosition(hp);
    d.S.pan.copy(hp).sub(d.fixT);
    Object.assign(d.S, { yaw, pitch, dist });
  }, [yaw, pitch, +distArg]);
  await p.waitForTimeout(250);
  shots.push(await p.screenshot());
}
const t = await p.evaluate(() => window.__game.weapon.reloadTimer.toFixed(3));
await b.close();
// tile 3x2 with ffmpeg
const dir = out + '_tmp'; fs.mkdirSync(dir, { recursive: true });
shots.forEach((s, i) => fs.writeFileSync(`${dir}/${i}.png`, s));
const { execFileSync } = await import('node:child_process');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/%d.png`, '-vf', 'scale=600:-1,tile=3x2', '-frames:v', '1', out]);
fs.rmSync(dir, { recursive: true });
console.log('t', t);
