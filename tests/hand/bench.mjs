// Hand bench output (RIG_PLAN.md R1a), run from tests/:
//   node hand/bench.mjs <html> <label> [plan.json]
// Writes tests/hand/out/<label>/:
//   poses.png          every pose (rows) from six directions (columns): back, palm, thumb side, little-finger side,
//                      fingertips, three-quarter
//   <A>_<B>_<view>.gif  A -> B -> A at real speed (the game's blend), one per move and view   (for the user)
//   <A>_<B>_<view>.png  the same frames tiled, every 2nd frame                                (for Claude)
//   views.png          one pose as glove / wireframe / X-ray from three directions
//   gizmo.png          a real mouse drag on the gizmo ring of one joint: before / after, and the pose value it wrote
// plan.json (optional): { "poses": ["펴기", ...], "moves": [["펴기", "주먹", 0.6], ...], "views": [1, 3], "left": false,
//   "dist": 0.42, "colour": false, "viewsPose": "편하게", "gizmoJoint": "검지 밑마디", "custom": { "name": { pose } },
//   "customDrives": { "name": { drive } } (coupled poses: moves between them blend the drives) }. Pose names are the bench presets (dev.bench.presets).
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [file, label = 'now', planFile] = process.argv.slice(2);
const plan = Object.assign({
  poses: ['펴기', '주먹', '벌리기', '편하게', '권총 왼손', '탄창 쥐기', '슬라이드'],
  moves: [['펴기', '주먹', 0.6], ['펴기', '벌리기', 0.5]],
  views: [1, 3],
  left: false,
  dist: 0.42,
  custom: {}
}, planFile ? JSON.parse(fs.readFileSync(planFile, 'utf8')) : {});
const OUT = path.resolve(`hand/out/${label}`);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(`${OUT}/tmp`, { recursive: true });
const FONT = path.resolve('hand/malgun.ttf'); // Korean pose names
if (!fs.existsSync(FONT)) fs.copyFileSync('C:/Windows/Fonts/malgun.ttf', FONT);
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: OUT });
const VIEW_NAMES = { 1: 'back', 2: 'palm', 3: 'thumb', 4: 'pinky', 5: 'tips', 6: '3q' };

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href + '?dev&bench', { timeout: 180000 });
await page.waitForFunction(() => window.__game && window.__game.dev && window.__game.dev.bench.on);
await page.evaluate(([plan]) => {
  const d = window.__game.dev, B = d.bench;
  d.hud.style.display = 'none'; B.panel.style.display = 'none';
  Object.assign(B.presets, plan.custom);
  for (const [k, dr] of Object.entries(plan.customDrives || {})) { B.drives[k] = dr; B.setDrive(dr); B.presets[k] = B.copyPose(B.pose); }
  B.mirror = plan.left; B.applyScale();
  B.S.dist = plan.dist;
  d.S.colour = !!plan.colour; // flat-coloured hand: shading reads better than on the black glove
}, [plan]);
const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const set = (pose, view) => page.evaluate(([pose, view]) => {
  const d = window.__game.dev, B = d.bench;
  B.play = null;
  B.pose = B.copyPose(pose);
  [B.S.yaw, B.S.pitch] = d.benchViews[view]; B.S.pan.set(0, 0, 0);
}, [pose, view]);
const presets = await page.evaluate(() => window.__game.dev.bench.presets);
const shot = async (f) => { await frame(); await page.screenshot({ path: f }); };

// 1. pose sheet
const cells = [];
for (const name of plan.poses) {
  for (let v = 1; v <= 6; v++) {
    await set(presets[name], v);
    const f = `${OUT}/tmp/p_${cells.length}.png`;
    await shot(f);
    cells.push([f, `${name}  ${VIEW_NAMES[v]}`]);
  }
}
const sheet = (list0, cols, out, w = 320) => { const list = list0.map(([f, t]) => [f, t.replace(/[:']/g, ' ')]); while (list.length % cols) list.push([list0.at(-1)[0], '']); ff([...list.flatMap(([f]) => ['-i', f]), '-filter_complex',
  list.map(([, t], k) => `[${k}]scale=${w}:-1,drawtext=fontfile=../../malgun.ttf:text='${t}':x=6:y=6:fontsize=16:fontcolor=yellow[v${k}]`).join(';') + ';' +
  list.map((_, k) => `[v${k}]`).join('') + `xstack=inputs=${list.length}:grid=${cols}x${Math.ceil(list.length / cols)}:fill=black`, '-update', '1', out]); };
sheet(cells, 6, 'poses.png');
console.log('[bench] poses.png');

// 2. moves: A -> B -> A at real speed. Two coupled poses (bench drives) blend their drives through the coupling; any
// other pair blends every joint at the same rate, as the game does today
for (const [A, Bn, dur] of plan.moves) {
  for (const v of plan.views) {
    const n = Math.round(dur * 60), frames = [];
    for (let i = 0; i <= 2 * n; i++) {
      const u = i / n, w = u < 1 ? u : 2 - u;
      await page.evaluate(([A, Bn, w, view]) => {
        const d = window.__game.dev, B = d.bench, DA = B.drives[A], DB = B.drives[Bn];
        B.play = null;
        if (DA && DB) B.setDrive(B.blendDrive(DA, DB, w)); else B.pose = B.blend(B.presets[A], B.presets[Bn], w);
        [B.S.yaw, B.S.pitch] = d.benchViews[view]; B.S.pan.set(0, 0, 0);
      }, [A, Bn, w, v]);
      const f = `${OUT}/tmp/m_${i}.png`;
      await shot(f);
      frames.push(f);
    }
    const base = `${A}_${Bn}_${VIEW_NAMES[v]}`;
    const list = `${OUT}/tmp/list.txt`;
    fs.writeFileSync(list, frames.map((f) => `file '${f.split(path.sep).join('/')}'\nduration ${1 / 60}`).join('\n') + `\nfile '${frames.at(-1).split(path.sep).join('/')}'\nduration 0.5\n`);
    ff(['-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=30,scale=480:-1,split[a][b];[a]palettegen[p];[b][p]paletteuse', `${base}.gif`]);
    sheet(frames.filter((_, i) => i % 2 === 0).map((f, k) => [f, `${Math.round(k * 2000 / 60)} ms`]), 8, `${base}.png`, 240);
    console.log(`[bench] ${base}.gif`);
  }
}
// 3. views: glove / wireframe / X-ray
{
  const list = [];
  for (const mode of ['solid', 'wire', 'xray']) for (const v of [6, 3, 2]) {
    await set(presets[plan.viewsPose || '편하게'], v);
    await page.evaluate((m) => window.__game.dev.bench.setView(m), mode);
    const f = `${OUT}/tmp/v_${list.length}.png`;
    await shot(f);
    list.push([f, `${mode}  ${VIEW_NAMES[v]}`]);
  }
  await page.evaluate(() => window.__game.dev.bench.setView('solid'));
  sheet(list, 3, 'views.png');
  console.log('[bench] views.png');
}

// 4. gizmo: select a joint, find its X ring by hovering, drag it with the mouse
{
  const joint = plan.gizmoJoint || '검지 밑마디';
  await page.waitForFunction(() => window.__game.dev.bench.tc);
  await set(presets['펴기'], 3);
  const info = await page.evaluate((label) => {
    const B = window.__game.dev.bench, i = B.joints.findIndex((j) => j.label === label);
    B.setView('xray'); B.select(i);
    return { i, pose: JSON.parse(JSON.stringify(B.pose)) };
  }, joint);
  await frame();
  const before = `${OUT}/tmp/g0.png`; await page.screenshot({ path: before });
  const centre = await page.evaluate(() => {
    const d = window.__game.dev, B = d.bench, p = B.joints[B.sel].bone.getWorldPosition(new d.g.__THREE.Vector3()).project(d.cam);
    const r = d.g.renderer.domElement.getBoundingClientRect();
    return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
  });
  let hit = null;
  for (let rad = 20; rad <= 200 && !hit; rad += 6) {
    for (let a = 0; a < 360 && !hit; a += 10) {
      const x = centre[0] + rad * Math.cos(a * Math.PI / 180), y = centre[1] + rad * Math.sin(a * Math.PI / 180);
      await page.mouse.move(x, y);
      if (await page.evaluate(() => window.__game.dev.bench.tc.axis) === 'X') hit = [x, y];
    }
  }
  let after = null, wrote = null;
  if (hit) {
    await page.mouse.down();
    for (let k = 1; k <= 20; k++) await page.mouse.move(hit[0] + 4 * k, hit[1] - 12 * k);
    await page.mouse.up();
    await frame();
    after = `${OUT}/tmp/g1.png`; await page.screenshot({ path: after });
    await page.evaluate(() => window.__game.dev.bench.setView('solid')); await frame();
    await page.screenshot({ path: `${OUT}/tmp/g2.png` });
    wrote = await page.evaluate((i) => { const B = window.__game.dev.bench, j = B.joints[i]; return B.pose[j.finger]; }, info.i);
  }
  const was = info.pose[joint.startsWith('엄지') ? 'thumb' : ({ 검지: 'index', 중지: 'middle', 약지: 'ring', 새끼: 'pinky' })[joint.split(' ')[0]]];
  console.log(`[bench] gizmo ${joint}: ring ${hit ? 'found' : 'NOT found'}; pose before ${JSON.stringify(was)} after ${JSON.stringify(wrote)}`);
  if (after) sheet([[before, `${joint} 돌리기 전`], [after, `돌린 뒤 ${wrote.map((x) => x.toFixed(2)).join(' ')}`], [`${OUT}/tmp/g2.png`, '돌린 뒤 장갑 보기']], 3, 'gizmo.png', 480);
  await page.evaluate(() => { const B = window.__game.dev.bench; B.select(-1); B.setView('solid'); });
}

await browser.close();
fs.rmSync(`${OUT}/tmp`, { recursive: true, force: true });
console.log(`[bench] done: ${OUT}`);
