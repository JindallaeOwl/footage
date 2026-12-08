// Aimed pose: rear sight position in camera space and on screen (0..1, before the lens warp), hand width on screen
import { chromium } from '../node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [file, tw] = process.argv.slice(2);
const tweak = tw ? fs.readFileSync(tw, 'utf8') : '';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1180, height: 664 } });
await p.goto(pathToFileURL(file).href, { timeout: 180000 });
await p.waitForFunction(() => window.__game, null, { timeout: 180000 });
await p.evaluate((tweak) => {
  const g = window.__game, w = g.weapon;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.resetPlayer(); g.playerPos.set(0, 1.56, (9 - 11) * 3.2);
  w.aiming = true;
  new Function('w', 'g', 'THREE', tweak)(w, g, g.__THREE);
}, tweak);
await p.waitForTimeout(5000);
const r0 = await p.evaluate((src) => new Function('w','g', src)(window.__game.weapon, window.__game), fs.readFileSync(new URL('./wristang.js', import.meta.url),'utf8'));
console.log('wrist deg', JSON.stringify(r0));
const r = await p.evaluate(() => {
  const g = window.__game, w = g.weapon, T = g.__THREE, cam = g.camera;
  // the viewmodel may use its own camera/fov
  const vcam = (g.vmPass && g.vmPass.vmCamera) || cam; vcam.aspect = cam.aspect; vcam.updateProjectionMatrix(); vcam.matrixWorld.copy(cam.matrixWorld); vcam.matrixWorldInverse.copy(cam.matrixWorldInverse);
  w.gunGroup.updateWorldMatrix(true, true);
  const sight = new T.Vector3(0, 0.0343, 0.014).applyMatrix4(w.gunGroup.matrixWorld);
  const cs = sight.clone().applyMatrix4(cam.matrixWorldInverse);
  const ndc = sight.clone().project(vcam);
  let minX = 1, maxX = -1;
  for (const h of [w.handR.mesh, w.handL.mesh]) {
    h.skeleton.update();
    const pos = h.geometry.attributes.position, v = new T.Vector3();
    for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i); h.applyBoneTransform(i, v); v.applyMatrix4(h.matrixWorld).project(vcam); minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); }
  }
  return { camSpace: cs.toArray().map((x) => +x.toFixed(4)), screenY: +((1 - ndc.y) / 2).toFixed(3), screenX: +((ndc.x + 1) / 2).toFixed(3), handWidth: +((maxX - minX) / 2).toFixed(3), vcam: vcam === cam ? 'main' : 'vm', fov: vcam.fov };
});
console.log(JSON.stringify(r));
await p.screenshot({ path: 'aimpos.png' });
await b.close();
