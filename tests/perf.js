// Draw calls, triangles and CPU time per frame for the normal corridor view
const r = g.renderer;
g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
g.resetPlayer();
r.info.autoReset = false;
const gl = r.getContext();
const frame = () => {
  r.info.reset();
  const t0 = performance.now();
  g.weapon.update(1 / 60, performance.now() / 1000, 0, 0, { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, false, 0, 0, 0, g.audio);
  const t1 = performance.now();
  g.composer.render();
  gl.finish();
  const t2 = performance.now();
  return [t1 - t0, t2 - t1, r.info.render.calls, r.info.render.triangles];
};
for (let i = 0; i < 30; i++) frame();
const acc = [0, 0, 0, 0];
const N = 200;
for (let i = 0; i < N; i++) frame().forEach((v, k) => (acc[k] += v));
r.info.autoReset = true;
const [upd, rend, calls, tris] = acc.map((v) => v / N);
return { weaponUpdateMs: +upd.toFixed(3), renderMs: +rend.toFixed(2), drawCalls: Math.round(calls), triangles: Math.round(tris) };
