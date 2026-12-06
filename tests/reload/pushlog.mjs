// Logs the support-hand contact push per frame (debug for WeaponSystem.resolveSupportContact)
// usage: node reload/pushlog.mjs <html> [empty|tactical] [from] [to]
import { chromium } from 'file:///D:/Owl/footage/tests/node_modules/playwright-core/index.mjs';
import { pathToFileURL } from 'node:url';
const [file, type = 'empty', from = '0', to = '2'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.setDefaultTimeout(300000);
await page.goto(pathToFileURL(file).href, { timeout: 180000 });
await page.waitForFunction(() => window.__game);
const out = await page.evaluate(([type, from, to]) => {
  const g = window.__game, w = g.weapon;
  g.monster.update = () => ({ proximity: 0, glitch: 0, illuminated: false, dist: 20 });
  g.composer.render = () => {};
  const step = w.update.bind(w); w.update = () => {};
  const gait = { phase: 0, blend: 0, amp: 0, kickVelY: 0 }, audio = { playClick() {}, playReloadStage() {}, playMagDrop() {} };
  w.ammo = type === 'empty' ? 0 : 5;
  for (let i = 0; i < 30; i++) step(1 / 60, 0, 0, 0, gait, false, 0, 0, 0, audio);
  const real = w.resolveSupportContact.bind(w), log = [];
  w.resolveSupportContact = (s) => { real(s); const C = w._contact; log.push([+w.reloadTimer.toFixed(3), +s.toFixed(2), +(C.push.length() * 1000).toFixed(1), +(C.held.length() * 1000).toFixed(1)]); };
  w.startReload(audio);
  let t = 0; while (w.reloading) { step(1 / 60, t, 0, 0, gait, false, 0, 0, 0, audio); t += 1 / 60; }
  return log.filter((r) => r[0] >= from && r[0] <= to);
}, [type, +from, +to]);
for (const r of out) console.log(r.join('\t'));
await browser.close();
