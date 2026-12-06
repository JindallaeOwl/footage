// Draws the motion comparison (reload/motion.mjs outputs) as a PNG: reference in blue, ours in red, our events dashed.
//   node reload/chart.mjs ref.json ours.json out.png [refShift s] [events.json]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [refF, oursF, out, shiftS = '0', evF] = process.argv.slice(2);
const shift = +shiftS;
const ref = JSON.parse(fs.readFileSync(refF)).map((p) => [p.t - shift, p.moving]).filter((p) => p[0] >= 0);
const ours = JSON.parse(fs.readFileSync(oursF)).map((p) => [p.t, p.moving]);
const NAMES = { press: '걸쇠', drop: '탄창 빠짐', catch: '입구 걸림', in: '꽂힘', tap: '두번째 탁', grab: '슬라이드 잡음', release: '놓음', home: '닫힘' };
const ev = evF ? JSON.parse(fs.readFileSync(evF)).map(([t, n]) => [t, NAMES[n] || n]) : [];
const tMax = Math.max(ref.at(-1)?.[0] || 0, ours.at(-1)[0]) + 0.05;
const vMax = Math.ceil(Math.max(...ref.map((p) => p[1]), ...ours.map((p) => p[1])) + 0.5);
const html = `<html><body style="margin:0;background:#fff"><canvas id=c width=1600 height=560></canvas><script>
const ref=${JSON.stringify(ref)}, ours=${JSON.stringify(ours)}, ev=${JSON.stringify(ev)}, tMax=${tMax}, vMax=${vMax};
const c=document.getElementById('c').getContext('2d');
const L=70,R=1570,T=50,B=480, tx=t=>L+(t/tMax)*(R-L), ty=v=>B-(v/vMax)*(B-T);
c.font='18px sans-serif'; c.fillStyle='#222';
c.fillText('재장전 중 총·손이 움직인 양 (프레임마다 바뀐 어두운 화면 비율 %, 60fps) — 0초 = 재장전 시작',L,30);
c.strokeStyle='#ddd'; c.lineWidth=1; c.font='13px sans-serif';
const vs=Math.max(1,Math.round(vMax/10));
for(let v=0;v<=vMax;v+=vs){c.beginPath();c.moveTo(L,ty(v));c.lineTo(R,ty(v));c.stroke(); c.fillStyle='#888'; c.fillText(v,L-25,ty(v)+4);}
for(let t=0;t<=tMax;t+=0.1){c.beginPath();c.moveTo(tx(t),T);c.lineTo(tx(t),B);c.stroke(); c.fillText(t.toFixed(1)+'s',tx(t)-12,B+20);}
c.strokeStyle='#e8a33d'; c.setLineDash([4,4]); c.fillStyle='#b0701a';
ev.forEach(([t,n],i)=>{c.beginPath();c.moveTo(tx(t),T);c.lineTo(tx(t),B);c.stroke(); c.fillText(n,tx(t)+3,T+14+(i%2)*16);});
c.setLineDash([]);
const line=(d,col)=>{c.strokeStyle=col;c.lineWidth=2.5;c.beginPath();d.forEach(([t,v],i)=>i?c.lineTo(tx(t),ty(v)):c.moveTo(tx(t),ty(v)));c.stroke(); c.fillStyle=col; d.forEach(([t,v])=>{c.beginPath();c.arc(tx(t),ty(v),2.5,0,7);c.fill();});};
line(ref,'#1f6feb'); line(ours,'#d1242f');
c.font='17px sans-serif'; c.fillStyle='#1f6feb'; c.fillText('● 레퍼런스',L+10,B+50);
c.fillStyle='#d1242f'; c.fillText('● 우리 게임 (주황 점선 = 우리 이벤트)',L+160,B+50);
</script></body></html>`;
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 1600, height: 560 } });
await p.setContent(html); await p.waitForTimeout(300); await p.screenshot({ path: out }); await b.close();
