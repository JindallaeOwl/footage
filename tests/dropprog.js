const r = g.renderer;
g.resetPlayer();
const warm = () => { g.weapon.update(1 / 60, 0, 0, 0, { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, false, 0, 0, 0, g.audio); g.composer.render(); r.getContext().finish(); };
let warmWorst = 0;
for (let i = 0; i < 180; i++) { const t0 = performance.now(); warm(); if (i > 60) warmWorst = Math.max(warmWorst, performance.now() - t0); }
const before = r.info.programs.length;
const audio = g.audio;
g.weapon.ammo = 0;
g.weapon.startReload(audio);
let worst = 0;
for (let i = 0; i < 160; i++) {
  const t0 = performance.now();
  g.weapon.update(1 / 60, i / 60, 0, 0, { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, false, 0, 0, 0, audio);
  g.composer.render();
  r.getContext().finish();
  const dt = performance.now() - t0; if (dt > 20) (g.__spikes ||= []).push([i, +dt.toFixed(1), g.weapon.reloadTimer.toFixed(2)]); worst = Math.max(worst, dt);
}
return { warmWorst: +warmWorst.toFixed(1), spikes: g.__spikes, newPrograms: r.info.programs.length - before, worstFrameMs: +worst.toFixed(1), dropped: g.weapon.droppedMags.length, magOnFloorY: +g.weapon.droppedMags[0].mesh.position.y.toFixed(3), ammo: g.weapon.ammo };
