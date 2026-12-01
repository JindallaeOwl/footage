const T = g.__THREE;
const gun = w.gunGroup;
gun.updateWorldMatrix(true, true);
const inv = new T.Matrix4().copy(gun.matrixWorld).invert();
const loc = (obj, off = [0, 0, 0]) => {
  const v = new T.Vector3(...off).applyMatrix4(obj.matrixWorld).applyMatrix4(inv);
  return [v.x, v.y, -v.z].map((n) => +(n * 1000).toFixed(0)); // mm: x right, y up, u forward
};
const lens = { index: 0.020, middle: 0.021, ring: 0.020, pinky: 0.018, thumb: 0.024 };
const out = [];
for (const [side, hand, root] of [['R', w.handR, w.handRootR], ['L', w.handL, w.handRootL]]) {
  out.push(`${side} wrist ${loc(root)}`);
  for (const [name, js] of Object.entries(hand.fingers)) {
    out.push(`${side} ${name.padEnd(6)} base ${loc(js[0])}  mid ${loc(js[1])}  tip-joint ${loc(js[2])}  tip ${loc(js[2], [0, 0, -lens[name]])}`);
  }
}
return out.join('\n');
