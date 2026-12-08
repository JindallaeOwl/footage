// How far each sleeve falls short of its glove's wrist, aimed and at rest (run from tests/grip):
//   node reach.mjs <html>
// Prints, per arm: shoulder-to-wrist distance, the arm's length (upper + forearm sleeve + cuffLen), how far the
// shoulder rolled forward, and the gap left between the sleeve's end and where it should be (cuffLen short of the wrist).
import { chromium } from '../node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
const [file] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 800, height: 450 } });
p.setDefaultTimeout(180000);
await p.goto(pathToFileURL(file).href, { timeout: 180000 });
await p.waitForFunction(() => window.__game);
const measure = () => p.evaluate(() => {
  const g = window.__game, w = g.weapon, T = g.__THREE;
  return w.arms.map((arm) => {
    const wb = arm.glove.wrist;
    wb.parent.updateWorldMatrix(true, false);
    const W = w.camera.worldToLocal(wb.parent.localToWorld(wb.position.clone()));
    const k = w.aimPose || 0;
    const S = new T.Vector3().lerpVectors(arm.shoulders[0], arm.shoulders[1], k);
    const reach = W.distanceTo(S), len = arm.upperLen + arm.foreLen + arm.cuffLen;
    const over = Math.max(0, reach - (len - 0.002)), roll = Math.min(over, 0.12);
    // where the forearm sleeve actually ends this frame (camera space), and how far that is from the wrist
    const end = arm.fore.position.clone().add(new T.Vector3(0, arm.foreLen, 0).applyQuaternion(arm.fore.quaternion));
    const r = (v) => v.toArray().map((x) => +x.toFixed(3));
    return { side: arm.side, reach: +reach.toFixed(3), arm: +len.toFixed(3), roll: +roll.toFixed(3), gap: +(over - roll).toFixed(3),
      wrist: r(W), sleeveEnd: r(end), endToWrist: +end.distanceTo(W).toFixed(3) };
  });
});
await p.evaluate(() => {
  const g = window.__game;
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden'));
  if (g.title && g.title.active) g.title.stop();
  g.resetPlayer();
});
await p.waitForTimeout(2500);
console.log('rest ', JSON.stringify(await measure()));
await p.evaluate(() => { window.__game.weapon.aiming = true; });
await p.waitForTimeout(2500);
console.log('aimed', JSON.stringify(await measure()));
await b.close();
