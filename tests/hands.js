const T = g.__THREE;
w.handR.mesh.material = new T.MeshStandardMaterial({ color: 0xc04040, roughness: 0.7 });
w.handL.mesh.material = new T.MeshStandardMaterial({ color: 0x4060c0, roughness: 0.7 });
g.__cols = 2; g.__dist = 0.42;
g.__views = [['right', [1, 0.1, 0.05]], ['left', [-1, 0.1, 0.05]], ['back-top', [0.15, 0.7, 1]], ['front-low', [-0.5, -0.35, -1]]];
