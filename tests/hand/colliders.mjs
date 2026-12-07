// Draws the glove's contact capsules (buildGloveColliders, used by the reload contact) over the bench hand
// (run from tests/): node hand/colliders.mjs <html> <out.png>
// Shots: open hand, fist, and the open hand with the wrist bent down and up (the cuff capsule must follow the cuff).
// Each capsule rides the bone it is stored on, so a capsule on the wrong bone shows up off the glove.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [file, out] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 600 } });
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on, null, { timeout: 180000 });
const info = await page.evaluate(() => {
  const g = window.__game, d = g.dev, B = d.bench, T = g.__THREE, w = g.weapon;
  w.resolveSupportContact(0);                       // builds the capsules (strength 0 pushes nothing)
  const cols = w._contact.cols, bones = B.hand.mesh.skeleton.bones;
  const cuffBone = cols.at(-1)[0];
  for (const c of cols) {
    const a = new T.Vector3(c[1], c[2], c[3]), b = new T.Vector3(c[4], c[5], c[6]), len = a.distanceTo(b);
    const cuff = c === cols.at(-1);
    const m = new T.Mesh(new T.CapsuleGeometry(c[7], len, 6, 16), new T.MeshBasicMaterial({ color: cuff ? 0xff3030 : 0x30c0ff, wireframe: true, transparent: true, opacity: 0.55, depthTest: false }));
    m.renderOrder = 20;
    m.position.copy(a).add(b).multiplyScalar(0.5);
    if (len > 1e-6) m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    bones[c[0]].add(m);
  }
  d.mats.R = new T.MeshStandardMaterial({ color: 0xc8b49a, roughness: 0.75, transparent: true, opacity: 0.5 });
  B.panel.style.display = 'none'; d.hud.style.visibility = 'hidden';
  return { n: cols.length, cuffBone, cuffBoneIsWrist: bones[cuffBone] === B.hand.wrist };
});
console.log(info);
const shots = [['펴기', '펴기', 0], ['주먹', '주먹', 0], ['손목 아래로', '펴기', -0.7], ['손목 위로', '펴기', 0.6]];
const tmp = path.resolve(path.dirname(out), '_col'); fs.mkdirSync(tmp, { recursive: true });
fs.copyFileSync(path.resolve('hand/malgun.ttf'), path.join(tmp, 'malgun.ttf'));
const files = [];
for (const [i, [label, pose, wr]] of shots.entries()) {
  await page.evaluate(([pose, wr]) => {
    const B = window.__game.dev.bench; B.preset(pose); B.hand.wrist.rotation.x = wr;
    B.S.yaw = -90; B.S.pitch = 10; B.S.dist = 0.62; B.S.pan.set(0, 0, 0.06);
  }, [pose, wr]);
  await page.waitForTimeout(400);
  const f = path.join(tmp, `${i}.png`), l = path.join(tmp, `${i}_l.png`);
  await page.screenshot({ path: f, clip: { x: 250, y: 0, width: 600, height: 600 } });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', f, '-vf', `drawtext=fontfile=malgun.ttf:text='${label}':x=10:y=10:fontsize=28:fontcolor=yellow`, l], { cwd: tmp });
  files.push(l);
}
execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `hstack=inputs=${files.length}`, path.resolve(out)]);
fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
