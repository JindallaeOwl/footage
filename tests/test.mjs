import { chromium } from 'playwright-core';
import { pathToFileURL, fileURLToPath } from 'node:url';

const file = process.argv[2];
const shots = fileURLToPath(new URL('.', import.meta.url));
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'],
});
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${info}`); };

// ---- load failure notice ----
{
  const page = await browser.newPage();
  await page.route(/unpkg\.com/, (r) => r.abort());
  await page.goto(pathToFileURL(file).href);
  await page.waitForTimeout(800);
  const text = await page.textContent('#start-action');
  check('CDN blocked shows failure notice', text === 'FEED INITIALIZATION FAILED', text);
  await page.close();
}

const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
// Replace pointer lock with a controllable fake
await page.addInitScript(() => {
  let locked = null;
  window.__lockFails = false;
  Object.defineProperty(Document.prototype, 'pointerLockElement', { get: () => locked });
  HTMLCanvasElement.prototype.requestPointerLock = function () {
    if (window.__lockFails) return Promise.reject(new Error('fake failure'));
    locked = this; document.dispatchEvent(new Event('pointerlockchange'));
  };
  document.exitPointerLock = () => { locked = null; document.dispatchEvent(new Event('pointerlockchange')); };
});
page.setDefaultTimeout(180000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game, null, { timeout: 90000 });
check('game initialises, start button enabled', (await page.textContent('#start-action')).trim() === '▸ START' && await page.isEnabled('#start-action'));

// ---- windows ----
// Fire at each window from the corridor using the real weapon code
const winShot = await page.evaluate(() => {
  const g = window.__game;
  const panes = [...g.world.breakables.values()].filter((b) => b.type === 'glass_window');
  return panes.map((p) => {
    g.world.reset(); g.weapon.reset(); g.monster.root.position.set(0, -50, 0);
    g.monster.root.updateMatrixWorld(true);
    const m = p.mesh.position, side = Math.sign(m.x);
    g.camera.position.set(0, 1.56, m.z);
    g.camera.rotation.set(0, -side * Math.PI / 2, 0);
    g.weapon.pivot.position.copy(g.weapon.basePos);
    g.weapon.pivot.rotation.set(0, 0, 0);
    g.scene.updateMatrixWorld(true);
    g.weapon.tryFire(g.audio, g.destruction, g.world, g.monster);
    return p.broken;
  });
});
check('all 4 windows can be shot and broken', winShot.length === 4 && winShot.every(Boolean), JSON.stringify(winShot));

// ---- point-blank wall shot ----
const wall = await page.evaluate(() => {
  const g = window.__game;
  g.world.reset(); g.weapon.reset(); g.destruction.reset();
  // gz=5 has solid wall at gx=4; stand against its corridor face looking into it
  const z = (5 - 11) * 3.2;
  g.camera.position.set(-1.6 + 0.0125 + 0.34, 1.56, z);
  g.camera.rotation.set(0, Math.PI / 2, 0);
  g.weapon.pivot.position.copy(g.weapon.basePos);
  g.weapon.pivot.rotation.set(0, 0, 0);
  g.scene.updateMatrixWorld(true);
  const muzzle = g.weapon.muzzleAnchor.getWorldPosition(g.playerPos.clone());
  g.weapon.tryFire(g.audio, g.destruction, g.world, g.monster);
  const e = g.destruction.decalMesh.instanceMatrix.array;
  return { muzzleX: muzzle.x, decals: g.destruction.decalMesh.count, decalX: e[12] };
});
check('point-blank shot stops on the near wall face', wall.muzzleX < -1.6 && wall.decals === 1 && Math.abs(wall.decalX + 1.6) < 0.05,
  `muzzle x=${wall.muzzleX.toFixed(3)} (face -1.6), decal x=${wall.decalX.toFixed(3)}`);

// ---- doors block the player ----
const door = await page.evaluate(() => {
  const g = window.__game, w = g.world;
  return w.colliders.filter((c) => c.halfW === 0.035).map((c) => {
    // walk straight through the door along its normal, in 60fps steps
    const p = g.playerPos.clone().set(c.x - c.cos * 0.8, 1.56, c.z + c.sin * 0.8);
    for (let i = 0; i < 60; i++) {
      p.x += c.cos * 2.35 / 60; p.z -= c.sin * 2.35 / 60;
      w.resolveCollision(p, 0.34);
      const lx = (p.x - c.x) * c.cos - (p.z - c.z) * c.sin;
      const lz = (p.x - c.x) * c.sin + (p.z - c.z) * c.cos;
      if (lx > 0 && Math.abs(lz) < c.halfD) return false;
    }
    return true;
  });
});
check('4 doors block walking through', door.length === 4 && door.every(Boolean), JSON.stringify(door));

// ---- monster navigation: random chases ----
const chase = await page.evaluate(() => {
  const g = window.__game, w = g.world, m = g.monster;
  w.reset();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spot = (r) => {
    for (;;) {
      const x = -16 + rnd() * 32, z = -35 + rnd() * 38;
      const gx = Math.round(x / 3.2 + 5), gz = Math.round(z / 3.2 + 11);
      if (w.isWalkable(gx, gz) && w.colliders.every((c) => w.colliderDistanceSq(c, x, z) > r * r)) return [x, z];
    }
  };
  const fails = []; let minClear = 9, hits = 0, through = 0, worst = 0, ms = 0, calls = 0;
  const orig = w.findPath.bind(w);
  w.findPath = (a, b) => { const t = performance.now(); const r = orig(a, b); ms += performance.now() - t; calls++; return r; };
  for (let trial = 0; trial < 1500; trial++) {
    m.reset();
    const [mx, mz] = spot(0.3), [px, pz] = spot(0.35);
    m.root.position.set(mx, 0, mz);
    const player = g.playerPos.clone().set(px, 1.56, pz);
    let hit = false, t = 0;
    for (; t < 60 && !hit; t += 1 / 60) {
      m.update(1 / 60, t, player, player, player.clone().set(0, 0, -1), false, g.audio, () => {
        hit = true; if (w.hasSolidBetween(m.root.position, player)) through++;
      });
      for (const c of w.colliders) minClear = Math.min(minClear, Math.sqrt(w.colliderDistanceSq(c, m.root.position.x, m.root.position.z)));
    }
    if (hit) { hits++; worst = Math.max(worst, t); } else fails.push({ mx, mz, px, pz, end: [m.root.position.x, m.root.position.z], state: m.state });
  }
  w.findPath = orig; m.reset();
  return { hits, fails: fails.slice(0, 5), minClear, through, worst, avgMs: ms / Math.max(1, calls), calls };
});
check('monster reaches the player in every trial', chase.hits === 1500, `${chase.hits}/1500, slowest ${chase.worst.toFixed(1)}s ${JSON.stringify(chase.fails)}`);
check('monster never overlaps walls/props/doors', chase.minClear > 0.19, `min clearance ${chase.minClear.toFixed(3)}`);
check('no attack through a wall or door', chase.through === 0);
console.log(`      path search average ${chase.avgMs.toFixed(2)} ms over ${chase.calls} calls`);

// ---- start, pause, death, restart ----
await page.evaluate(() => { window.__game.resetPlayer(); });
await page.click('#start-action');
await page.waitForTimeout(600);
check('start click locks and plays', await page.evaluate(() => window.__game.isPlaying));
await page.screenshot({ path: shots + 'play.png' });

const before = await page.evaluate(() => {
  const g = window.__game; g.weapon.ammo = 3; g.weapon.startReload(g.audio); document.exitPointerLock();
  return { t: g.weapon.reloadTimer, e: g.elapsed, m: g.monster.root.position.x };
});
await page.waitForTimeout(2500);
const after = await page.evaluate(() => { const g = window.__game; return { t: g.weapon.reloadTimer, e: g.elapsed, r: g.weapon.reloading, a: g.audio.ctx?.state }; });
check('pause freezes reload and simulation, suspends audio', after.r && after.t === before.t && after.e === before.e && after.a === 'suspended', JSON.stringify(after));
await page.click('#pause-overlay');
await page.waitForTimeout(500);
check('resume continues and restarts audio', await page.evaluate((t) => window.__game.weapon.reloadTimer > t && window.__game.audio.ctx.state === 'running', before.t));

await page.evaluate(() => {
  const g = window.__game;
  for (const b of g.world.breakables.values()) g.world.handleBreakableHit(b.mesh, b.mesh.position, g.camera.position.clone().set(1, 0, 0), g.destruction, g.audio);
  g.weapon.toggleFlashlight(g.audio); g.toggleCamMode();
  g.onPlayerDamaged(500);
});
await page.waitForTimeout(900);
await page.evaluate(() => { window.__lockFails = true; });
await page.click('#death-overlay');
await page.waitForTimeout(300);
check('failed lock keeps death screen for retry', await page.evaluate(() => !document.getElementById('death-overlay').classList.contains('hidden') && window.__game.isDead));
await page.evaluate(() => { window.__lockFails = false; });
await page.click('#death-overlay');
await page.waitForTimeout(300);
const r = await page.evaluate(() => {
  const g = window.__game, b = [...g.world.breakables.values()];
  return {
    alive: !g.isDead && g.isPlaying && g.playerHP === 100,
    props: b.every((x) => !x.broken && x.mesh.visible && g.world.shootables.filter((s) => s === x.mesh).length === 1),
    light: g.world.fluorescentAlive,
    torch: g.weapon.flashlightOn && g.weapon.flashlight.intensity > 0,
    cam: !g.vhsMode && !document.getElementById('hud-osd').classList.contains('vhs-mode'),
    hidden: document.getElementById('death-overlay').classList.contains('hidden'),
  };
});
check('retry restarts with props, flashlight and camera mode reset', Object.values(r).every(Boolean), JSON.stringify(r));

// ---- listener fallback for browsers without AudioListener params ----
check('legacy audio listener path is called', await page.evaluate(() => {
  const g = window.__game, real = g.audio.ctx, got = [];
  g.audio.ctx = { currentTime: 0, listener: { setPosition: () => got.push('p'), setOrientation: () => got.push('o') } };
  g.audio.updateListener(g.camera.position, g.camera.position, g.camera.position);
  g.audio.ctx = real;
  return got.join('') === 'po';
}));

// ---- screenshots of a window from the corridor ----
for (const [name, yaw] of [['window-left', Math.PI / 2 - 0.55], ['window-right', -Math.PI / 2 + 0.55]]) {
  await page.evaluate((yaw) => {
    const g = window.__game; g.resetPlayer();
    g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
    g.playerPos.set(yaw > 0 ? 0.7 : -0.7, 1.56, (6 - 11) * 3.2 + 1.2); g.camYaw = yaw; g.lookYaw = yaw;
  }, yaw);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shots + name + '.png' });
}

check('no page or console errors', errors.every((e) => /fake failure/.test(e)), JSON.stringify(errors.slice(0, 5)));
await browser.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
if (results.some(ok => !ok)) process.exitCode = 1;
