// For vm.mjs. Prefix before running, e.g. g.__T = 1.15; g.__TYPE = "tactical" (or "empty") — poses the reload at that time with tinted hands
const T3 = g.__THREE;
w.handR.mesh.material = new T3.MeshStandardMaterial({ color: 0xc04040, roughness: 0.7 });
w.handL.mesh.material = new T3.MeshStandardMaterial({ color: 0x4060c0, roughness: 0.7 });
const real = w.update.bind(w);
const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 };
const audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
w.ammo = g.__TYPE === 'empty' ? 0 : 5;
for (let i = 0; i < 30; i++) real(1 / 60, 0, 0, 0, gait, false, 0, 0, 0, audio);
if (g.__T > 0) {
  w.startReload(audio);
  let t = 0;
  while (t < g.__T - 1e-6) { const d = Math.min(1 / 60, g.__T - t); real(d, t, 0, 0, gait, false, 0, 0, 0, audio); t += d; }
}
w.update = () => {};
g.__cols = 2; g.__dist = 0.38; g.__target = [0, -0.06, 0.0];
g.__views = [['game', null], ['left-low', [-1, -0.45, 0.25]], ['front-left', [-0.6, -0.1, -1]], ['right-low', [1, -0.4, 0.2]]];
