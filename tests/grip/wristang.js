const T = g.__THREE;
const out = {};
w.arms.forEach((a, i) => {
  const fdir = new T.Vector3(0, 1, 0).applyQuaternion(a.fore.quaternion); // elbow -> wrist, camera space
  const camInv = g.camera.matrixWorldInverse;
  const h = new T.Vector3(0, 0, 1).transformDirection(a.hand.matrixWorld).transformDirection(camInv);
  out[i ? 'L' : 'R'] = +(Math.acos(Math.max(-1, Math.min(1, h.dot(fdir.clone().negate())))) * 57.3).toFixed(1);
});
return out;
