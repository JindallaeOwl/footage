// node mag-collision.mjs ../footage_04_bodycam_horror_fps.html
// Exercises the real dropped-magazine update at multiple frame rates, with actual magazine geometry.
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(pathToFileURL(process.argv[2]).href);
  await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
  const results = await page.evaluate(() => {
    const g = window.__game, w = g.weapon, world = g.world, T = g.__THREE;
    const update = w.update.bind(w);
    w.update = () => {}; g.composer.render = () => {};
    const originalBoxes = world.magazineColliders;
    const checks = [], audio = { playMagDrop() {}, playReloadStage() {}, playClick() {} };
    const check = (name, pass, detail) => checks.push({ name, pass: !!pass, detail });
    const box = (x = 0, z = 0, angle = 0, halfW = 0.035, halfD = 2) =>
      ({ x, y: 1.175, z, halfW, halfH: 1.175, halfD, cos: Math.cos(angle), sin: Math.sin(angle) });
    const drop = (pos, vel, spin = [0, 0, 0], loaded = false) => {
      w.reset(); w.ammo = loaded ? 5 : 0;
      g.scene.updateMatrixWorld(true);
      w.startEjectingMag(); const d = w.ejectingMag;
      d.sliding = false; w.ejectingMag = null; d.vm = false; d.mesh.layers.set(0);
      d.mesh.position.fromArray(pos); d.mesh.quaternion.identity();
      d.vel.fromArray(vel); d.ang.fromArray(spin);
      return d;
    };
    // Independent geometry check: all eight magazine bounds corners remain on the incoming side.
    const maxLocalX = (d, b) => {
      let max = -Infinity;
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
        const p = new T.Vector3(x * d.boundsHalf.x, y * d.boundsHalf.y, z * d.boundsHalf.z)
          .add(d.boundsCenter).applyQuaternion(d.mesh.quaternion).add(d.mesh.position);
        max = Math.max(max, (p.x - b.x) * b.cos - (p.z - b.z) * b.sin);
      }
      return max;
    };
    for (const hz of [30, 60, 144]) for (const angle of [0, 0.65, Math.PI / 2]) {
      const b = box(0, 0, angle), c = b.cos, s = b.sin;
      world.magazineColliders = [b];
      const d = drop([-0.3 * c, 1.3, 0.3 * s], [9 * c, 0, -9 * s], [7, 13, 4], hz === 144);
      let crossed = false, bounced = false;
      for (let i = 0; i < Math.ceil(hz * 0.15); i++) {
        w.updateDroppedMags(1 / hz, audio);
        crossed ||= maxLocalX(d, b) > -b.halfW + 0.0002;
        bounced ||= d.vel.x * c - d.vel.z * s < 0;
      }
      check(`rotated thin door ${angle.toFixed(2)} at ${hz} fps`, !crossed && bounced);
    }
    world.magazineColliders = [box()];
    let d = drop([-0.4, 1.3, 0], [40, 0, 0], [20, 40, 10]);
    w.updateDroppedMags(0.1, audio);
    check('40 m/s magazine cannot tunnel during a 100 ms frame', maxLocalX(d, world.magazineColliders[0]) < -0.035 && d.vel.x < 0);

    const bx = box(0, 0, 0, 0.035, 3), bz = box(0, 0, -Math.PI / 2, 0.035, 3);
    world.magazineColliders = [bx, bz];
    d = drop([-0.3, 1.3, -0.3], [4, 0, 4], [8, 15, 5]);
    let cornerClear = true;
    for (let i = 0; i < 180; i++) {
      w.updateDroppedMags(1 / 60, audio);
      cornerClear &&= maxLocalX(d, bx) <= -0.0348 && maxLocalX(d, bz) <= -0.0348;
    }
    check('corner collision and settling stay outside both walls', cornerClear && d.rest);

    world.magazineColliders = [box()];
    d = drop([-0.04, 1.2, 0], [-1, 0, 0]);
    w.updateDroppedMags(1 / 60, audio);
    check('initial overlap is expelled without reversing an outgoing velocity', maxLocalX(d, world.magazineColliders[0]) <= -0.0348 && d.vel.x < 0);
    d = drop([-0.3, 3, 0], [9, 0, 0]);
    w.updateDroppedMags(0.1, audio);
    check('space above a door remains open', d.mesh.position.x > 0.5 && d.vel.x > 0);

    // Use the real window wall pieces, not the player's solid whole-cell collision boxes.
    world.magazineColliders = originalBoxes;
    const center = world.gridToWorld(...world.windowCells[0]);
    d = drop([center.x - 1.85, 1.6, center.z], [8, 0, 0]);
    for (let i = 0; i < 15; i++) w.updateDroppedMags(1 / 60, audio);
    check('window aperture has no invisible whole-cell wall', d.mesh.position.x > center.x && d.vel.x > 0);
    d = drop([center.x - 1.85, 0.65, center.z], [8, 0, 0]);
    for (let i = 0; i < 8; i++) w.updateDroppedMags(1 / 60, audio);
    check('solid sill below the window stops the magazine', d.mesh.position.x < center.x - 1.6 && d.vel.x < 0);

    world.magazineColliders = [];
    d = drop([0, 1.3, 0], [0.5, 0, 0.2], [2, 1, 3]);
    let sounds = 0;
    for (let i = 0; i < 300; i++) w.updateDroppedMags(1 / 60, { playMagDrop() { sounds++; } });
    check('floor bounce still makes sound and settles', d.rest && d.mesh.position.y >= 0.012 && sounds > 0);
    d = drop([0, 1.3, 0], [1, -2, 0]);
    const before = d.mesh.position.clone();
    w.updateDroppedMags(0, audio);
    check('zero delta leaves magazine stationary', d.mesh.position.equals(before));
    d.vm = true; d.mesh.position.set(0, 0.03, 0);
    w.updateDroppedMags(1 / 60, audio);
    check('viewmodel hands off to world rendering near floor', !d.vm && d.mesh.layers.mask === 1);

    world.magazineColliders = originalBoxes;
    const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
    for (const type of ['empty', 'tactical']) {
      w.reset(); w.ammo = type === 'empty' ? 0 : 5;
      w.reloadVarForce = { speed: 1, jitter: [0, 0, 0] };
      for (let i = 0; i < 30; i++) update(1 / 60, i / 60, 0, 0, gait, false, 0, 0, 0, audio);
      w.startReload(audio);
      for (let i = 0; i < 180; i++) update(1 / 60, i / 60, 0, 0, gait, false, 0, 0, 0, audio);
      check(`${type} reload ejects, falls and completes`, !w.reloading && w.ammo === w.magSize + (type === 'tactical' ? 1 : 0) &&
        w.droppedMags.length === 1 && !w.droppedMags[0].sliding && w.droppedMags[0].rest);
    }
    w.reset();
    check('reset removes dropped magazines', w.droppedMags.length === 0 && !w.ejectingMag);
    return checks;
  });
  results.push({ name: 'no browser errors', pass: errors.length === 0, detail: errors });
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.name}${r.detail ? ' ' + JSON.stringify(r.detail) : ''}`);
  console.log(`${results.filter(r => r.pass).length}/${results.length} passed`);
  fs.mkdirSync('reload/out/mag-collision', { recursive: true });
  fs.writeFileSync('reload/out/mag-collision/results.json', JSON.stringify(results, null, 2));
  if (results.some(r => !r.pass)) process.exitCode = 1;
  if (!process.exitCode) {
    const frames = await page.evaluate(() => {
      const g = window.__game, w = g.weapon, world = g.world, T = g.__THREE;
      w.reset(); w.ammo = 0; w.startEjectingMag();
      const d = w.ejectingMag; d.sliding = false; d.vm = false; w.ejectingMag = null;
      d.mesh.position.set(-0.3, 1.3, 0); d.mesh.quaternion.identity(); d.mesh.layers.set(0);
      d.vel.set(2, 0, 0); d.ang.set(0, 4, 0);
      world.magazineColliders = [{ x: 0, y: 1.175, z: 0, halfW: 0.035, halfH: 1.175, halfD: 1, cos: 1, sin: 0 }];
      const scene = new T.Scene(); scene.background = new T.Color(0xadb5bd);
      scene.add(d.mesh);
      const wall = new T.Mesh(new T.BoxGeometry(0.07, 2.35, 2), new T.MeshStandardMaterial({ color: 0x88816c, roughness: 0.9 }));
      wall.position.y = 1.175; scene.add(wall);
      scene.add(new T.HemisphereLight(0xffffff, 0x444444, 3));
      const sun = new T.DirectionalLight(0xffffff, 3); sun.position.set(-2, 3, 3); scene.add(sun);
      const camera = new T.PerspectiveCamera(45, 16 / 9, 0.01, 10);
      camera.position.set(-0.65, 1.6, 0.6); camera.lookAt(-0.12, 1.14, 0);
      const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setSize(640, 360);
      const frames = []; let time = 0;
      for (const target of [0, 0.08, 0.12, 0.16, 0.22, 0.3]) {
        while (time < target - 1e-8) { const dt = Math.min(1 / 240, target - time); w.updateDroppedMags(dt, { playMagDrop() {} }); time += dt; }
        renderer.render(scene, camera); frames.push(renderer.domElement.toDataURL('image/png').split(',')[1]);
      }
      renderer.dispose();
      return frames;
    });
    const dir = 'reload/out/mag-collision';
    frames.forEach((data, i) => fs.writeFileSync(`${dir}/frame-${i}.png`, Buffer.from(data, 'base64')));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/frame-%d.png`, '-vf', 'tile=3x2', '-frames:v', '1', `${dir}/contact-sheet.png`]);
    console.log(`Visual check: ${dir}/contact-sheet.png (0, 80, 120, 160, 220, 300 ms)`);
  }
} finally { await browser.close(); }
