// Interactive hand-pose viewer: opens the game in a visible Chrome window, holds the aimed pose and replaces the
// game camera with an orbit camera around the gun. The game file is not changed.
// usage (from tests/grip): node orbit.mjs [html]   (default: ../../footage_04_bodycam_horror_fps.html)
//   left drag: rotate   right drag: pan   wheel: zoom
//   C: real / coloured hands (right red, left blue)   V: game camera view on/off   G: gun on/off
//   A: aimed / low ready   1-6: front, back, right, left, top, bottom   R: reset   P: print the view to the console
//   F or Space: fire   L: reload   I: infinite ammo on/off   K: camera held still after a shot (default, shows the recoil) / rigidly on the gun
import { chromium } from '../node_modules/playwright-core/index.mjs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const file = process.argv[2] || path.resolve(fileURLToPath(new URL('../../footage_04_bodycam_horror_fps.html', import.meta.url)));
const b = await chromium.launch({ channel: 'chrome', headless: !!process.env.SHOT, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--start-maximized'] });
const p = await b.newPage({ viewport: null });
p.setDefaultTimeout(180000);
p.on('pageerror', (e) => console.log('page error:', e.message));
p.on('console', (m) => { if (m.text().startsWith('[orbit]')) console.log(m.text()); });
await p.goto(pathToFileURL(file).href, { timeout: 180000 });
await p.waitForFunction(() => window.__game);
await p.evaluate(() => {
  const g = window.__game, THREE = g.__THREE, w = g.weapon, r = g.renderer, scene = g.scene;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  document.querySelectorAll('.overlay').forEach((e) => e.classList.add('hidden')); if (window.__game && window.__game.title && window.__game.title.active) window.__game.title.stop(); // the title scene hides the viewmodel
  g.resetPlayer();
  g.playerPos.set(0, 1.56, (9 - 11) * 3.2);
  scene.fog = null;
  w.aiming = true;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x666666, 2.4); hemi.layers.enableAll(); scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffffff, 1.4); dir.layers.enableAll(); scene.add(dir, dir.target);

  // the game keeps running (pose, sway); only its final draw is replaced
  const gameRender = g.composer.render.bind(g.composer);
  g.composer.render = () => {};
  const cam = new THREE.PerspectiveCamera(30, 1, 0.005, 20); cam.layers.enableAll();
  const S = { yaw: 200, pitch: 25, dist: 0.45, pan: new THREE.Vector3(), colour: false, game: false, gun: true, inf: true, fixed: true };
  const reset = () => Object.assign(S, { yaw: 200, pitch: 25, dist: 0.45, pan: new THREE.Vector3() });
  const presets = { 1: [0, 5], 2: [180, 5], 3: [90, 5], 4: [-90, 5], 5: [180, 85], 6: [180, -85] };
  const mats = { R: w.handR.mesh.material, L: w.handL.mesh.material };
  const flat = { R: new THREE.MeshStandardMaterial({ color: 0xc04040, roughness: 0.7 }), L: new THREE.MeshStandardMaterial({ color: 0x4060c0, roughness: 0.7 }) };
  const bg0 = scene.background, grey = new THREE.Color(0x6a6f72);

  const hud = document.createElement('div');
  hud.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99999;color:#fff;font:13px/1.5 monospace;background:rgba(0,0,0,.55);padding:8px 10px;pointer-events:none;white-space:pre';
  const pad = document.createElement('div');
  pad.style.cssText = 'position:fixed;inset:0;z-index:99998;cursor:grab';
  document.body.append(pad, hud);
  const showHud = () => {
    hud.textContent = `왼쪽 드래그: 회전   오른쪽 드래그: 이동   휠: 확대/축소\n` +
      `C: 색칠 손 ${S.colour ? 'ON' : 'off'}   V: 게임 카메라 ${S.game ? 'ON' : 'off'}   G: 총 ${S.gun ? 'ON' : 'off'}   A: ${w.aiming ? '조준' : '낮은 자세'}\n` +
      `1 앞  2 뒤  3 오른쪽  4 왼쪽  5 위  6 아래   R: 처음 시점   P: 시점 값 출력\n` +
      `F/Space: 발사   L: 재장전   I: 무한 탄약 ${S.inf ? 'ON' : 'off'}   K: 카메라 ${S.fixed ? '고정' : '총 따라감'}   탄약 ${w.ammo}\n` +
      `yaw ${S.yaw.toFixed(0)}  pitch ${S.pitch.toFixed(0)}  거리 ${(S.dist * 100).toFixed(1)}cm`;
  };
  showHud();

  let drag = null;
  pad.addEventListener('contextmenu', (e) => e.preventDefault());
  pad.addEventListener('pointerdown', (e) => { drag = { b: e.button, x: e.clientX, y: e.clientY }; pad.setPointerCapture(e.pointerId); pad.style.cursor = 'grabbing'; e.stopPropagation(); });
  pad.addEventListener('pointerup', (e) => { drag = null; pad.style.cursor = 'grab'; e.stopPropagation(); });
  pad.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.b === 0) { S.yaw -= dx * 0.4; S.pitch = Math.max(-89, Math.min(89, S.pitch + dy * 0.4)); }
    else { const k = S.dist * 0.0015; const rgt = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
      S.pan.addScaledVector(rgt, -dx * k).addScaledVector(up, dy * k); }
    showHud(); e.stopPropagation();
  });
  pad.addEventListener('wheel', (e) => { S.dist = Math.max(0.04, Math.min(2, S.dist * Math.exp(e.deltaY * 0.001))); showHud(); e.preventDefault(); e.stopPropagation(); }, { passive: false });
  const keys = (e) => {
    const k = e.key.toLowerCase();
    if (k === 'c') S.colour = !S.colour;
    else if (k === 'v') S.game = !S.game;
    else if (k === 'g') S.gun = !S.gun;
    else if (k === 'a') { w.aiming = !w.aiming; setTimeout(grabFix, 1200); }
    else if (k === 'r') { reset(); grabFix(); }
    else if (k === 'f' || k === ' ') fire();
    else if (k === 'l') w.startReload(g.audio);
    else if (k === 'i') S.inf = !S.inf;
    else if (k === 'k') { S.fixed = !S.fixed; if (S.fixed) grabFix(); }
    else if (k === 'p') console.log('[orbit] ' + JSON.stringify({ yaw: +S.yaw.toFixed(1), pitch: +S.pitch.toFixed(1), dist: +S.dist.toFixed(3), pan: S.pan.toArray().map((v) => +v.toFixed(4)) }));
    else if (presets[k]) { [S.yaw, S.pitch] = presets[k]; S.pan.set(0, 0, 0); }
    else return;
    showHud(); e.preventDefault(); e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', keys, true);
  window.addEventListener('keyup', (e) => { if ('cvgarp123456flik '.includes(e.key.toLowerCase())) e.stopImmediatePropagation(); }, true);

  const gunMeshes = [];
  w.gunGroup.traverse((o) => { if (o.isMesh) gunMeshes.push(o); });
  const tgt = new THREE.Vector3(), q = new THREE.Quaternion(), off = new THREE.Vector3();
  // fire through the game's own path (recoil, sound, casing, impacts); the body kick of the mouse handler is left out
  function fire() {
    if (S.inf && w.ammo <= 0 && !w.reloading) w.ammo = w.magSize + 1;
    const was = g.isPlaying; g.isPlaying = true;
    if (w.tryFire(g.audio, g.destruction, g.world, g.monster)) lastShot = performance.now();
    g.isPlaying = was;
  }
  // fixed mode (default): the camera follows the gun smoothly while idle and holds still for 1.5 s after a shot
  // (and during a reload), so the recoil is seen against a still camera. K switches to following the gun rigidly.
  let lastShot = -1e9;
  const fixT = new THREE.Vector3(), fixQ = new THREE.Quaternion(), gT = new THREE.Vector3(), gQ = new THREE.Quaternion();
  function grabFix() {
    const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
    fixT.copy(gun.localToWorld(new THREE.Vector3(0.01, -0.06, 0.03))); gun.getWorldQuaternion(fixQ);
  }
  function followFix(k) {
    const gun = w.gunGroup;
    gT.copy(gun.localToWorld(new THREE.Vector3(0.01, -0.06, 0.03))); gun.getWorldQuaternion(gQ);
    fixT.lerp(gT, k); fixQ.slerp(gQ, k);
  }
  grabFix();
  setInterval(showHud, 250);
  const frame = () => {
    requestAnimationFrame(frame);
    w.handR.mesh.material = S.colour ? flat.R : mats.R;
    w.handL.mesh.material = S.colour ? flat.L : mats.L;
    for (const m of gunMeshes) m.visible = S.gun;
    if (S.game) { scene.background = bg0; gameRender(); w.handR.mesh.material = mats.R; w.handL.mesh.material = mats.L; return; }
    scene.background = grey;
    const gun = w.gunGroup; gun.updateWorldMatrix(true, true);
    if (S.fixed) {
      if (performance.now() - lastShot > 1500 && !w.reloading) followFix(0.08);
      q.copy(fixQ);
      tgt.copy(fixT).add(S.pan);
    } else {
      gun.getWorldQuaternion(q);
      tgt.copy(gun.localToWorld(new THREE.Vector3(0.01, -0.06, 0.03))).add(S.pan);
    }
    // yaw 0 = looking at the muzzle end, 180 = from behind (the shooter's side), gun axes
    const y = S.yaw * Math.PI / 180, pt = S.pitch * Math.PI / 180;
    off.set(Math.sin(y) * Math.cos(pt), Math.sin(pt), -Math.cos(y) * Math.cos(pt)).applyQuaternion(q).multiplyScalar(S.dist);
    cam.position.copy(tgt).add(off);
    cam.up.set(0, 1, 0).applyQuaternion(q);
    cam.lookAt(tgt);
    const W = r.domElement.clientWidth, H = r.domElement.clientHeight;
    cam.aspect = W / H; cam.updateProjectionMatrix();
    dir.position.copy(cam.position).add(new THREE.Vector3(0.3, 0.5, 0.2)); dir.target.position.copy(tgt); dir.target.updateMatrixWorld();
    r.setRenderTarget(null);
    r.render(scene, cam);
  };
  frame();
});
if (process.env.SHOT) {
  // self-check: a few views saved as <SHOT>_n.png, then exit
  await p.setViewportSize({ width: 1180, height: 664 });
  await p.waitForTimeout(4000);
  if (process.env.FIRE) {
    // fire self-check: body camera from the right, before / just after / after a shot
    for (const k of ['3']) await p.keyboard.press(k);
    await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOT}_f0.png` });
    const a0 = await p.evaluate(() => window.__game.weapon.ammo);
    await p.keyboard.press('f'); await p.waitForTimeout(60); await p.screenshot({ path: `${process.env.SHOT}_f1.png` });
    await p.waitForTimeout(800); await p.screenshot({ path: `${process.env.SHOT}_f2.png` });
    console.log('ammo', a0, '->', await p.evaluate(() => window.__game.weapon.ammo));
    await b.close(); process.exit(0);
  }
  const steps = [[], ['c'], ['3'], ['4', 'c'], ['5'], ['v']];
  for (let i = 0; i < steps.length; i++) { for (const k of steps[i]) await p.keyboard.press(k); await p.waitForTimeout(600); await p.screenshot({ path: `${process.env.SHOT}_${i}.png` }); }
  await p.mouse.move(600, 300); await p.mouse.down(); await p.mouse.move(700, 340, { steps: 5 }); await p.mouse.up(); await p.keyboard.press('v');
  await p.mouse.wheel(0, -600); await p.waitForTimeout(600); await p.screenshot({ path: `${process.env.SHOT}_drag.png` });
  await b.close(); process.exit(0);
}
console.log('뷰어가 열렸습니다. 창을 닫으면 끝납니다.');
await p.waitForEvent('close', { timeout: 0 }).catch(() => {});
await b.close().catch(() => {});
