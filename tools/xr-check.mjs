// Quest 3 を模した環境（IWER）で、素手の操作を通しで確かめる。
// 使い方: npm run dev を動かしたまま node tools/xr-check.mjs [画面の保存先]
// playwright が / から読める環境（Claude Code のクラウド環境など）で動かす。
import { createRequire } from 'module';
import fs from 'fs';
const { chromium } = createRequire('/')('playwright');
const S = process.argv[2] ?? '.';
const iwer = new URL('../node_modules/iwer/build/iwer.js', import.meta.url);
let failed = 0;
const b = await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p = await b.newPage({viewport:{width:900,height:480}});
p.on('console',m=>['error','warning'].includes(m.type())&&!m.text().includes('Driver')&&console.log('['+m.type()+']',m.text().slice(0,500)));
p.on('pageerror',e=>console.log('PAGEERR',e.message));
await p.addInitScript({content: fs.readFileSync(iwer,'utf8') + `
;window.xrd = new IWER.XRDevice(IWER.metaQuest3); xrd.installRuntime({forceInstall:true}); xrd.stereoEnabled=false; xrd.ipd=0.063;`});
await p.goto('http://localhost:5173/?debug');
await p.waitForFunction(()=>!document.getElementById('vr').disabled,null,{timeout:20000});
await p.evaluate(()=>{xrd.primaryInputMode='hand'; xrd.position.set(0,1.62,0); 
  xrd.hands.left.position.set(-0.25,1.0,-0.2); xrd.hands.right.position.set(0.25,1.0,-0.2);});
await p.click('#vr');
await p.waitForTimeout(2500);
const ev=(f,...a)=>p.evaluate(f,...a);
const wait=(ms)=>p.waitForTimeout(ms);
const ok=(n,c,d='')=>{ if(!c) failed++; console.log((c?'OK   ':'FAIL ')+n,d); };
// 握る位置が目標に来るまで手を動かす
const put=async(side,t,key='grip')=>{ for(let i=0;i<3;i++){ await ev(([side,t,key])=>{const i=app.hands.states.findIndex(h=>h.side===side);const h=app.hands.states[i];const q=xrd.hands[side].position; q.set(q.x+t[0]-h[key].x,q.y+t[1]-h[key].y,q.z+t[2]-h[key].z);},[side,t,key]); await wait(160);} };
const pinch=async(side,v)=>{await ev(([s,v])=>{xrd.hands[s].poseId=v?'pinch':'default';xrd.hands[s].updatePinchValue(v)},[side,v]);await wait(260);};
await ev(()=>{app.settings.motion=0});
// 操舵員に憑依
await ev(()=>app.possess('helmsman')); await wait(1200);
ok('操舵員に憑依', await ev(()=>app.crew.role==='helmsman'&&Math.abs(app.floorY-7.5)<.01));
const W=await ev(()=>app.model.wheel.position.toArray());
await pinch('right',1); await put('right',[W[0],W[1]+.6,W[2]+.3]); await pinch('right',0);
await pinch('right',0); await put('right',[W[0],W[1]+.36,W[2]+.02]);
await pinch('right',1);
ok('舵輪を握る', await ev(()=>app.wheel.held), JSON.stringify(await ev(()=>app.hands.states[1].grip.toArray().map(v=>+v.toFixed(2)))));
for(let a=8;a<=90;a+=8){const r=a*Math.PI/180; await ev(([x,y,z])=>{const h=app.hands.states[1];const q=xrd.hands.right.position;q.set(q.x+x-h.grip.x,q.y+y-h.grip.y,q.z+z-h.grip.z)},[W[0]+Math.sin(r)*.36,W[1]+Math.cos(r)*.36,W[2]+.02]); await wait(70);}
await p.screenshot({path:S+'/x2.png'});
const an=await ev(()=>({w:app.wheel.angle*57.3,o:app.crew.ship.rudderOrder*57.3}));
ok('右へ回すと面舵', an.w>60&&an.w<110&&an.o>4, JSON.stringify(an));
await pinch('right',0);
ok('離しても舵角を保つ', await ev(()=>!app.wheel.held&&app.crew.ship.rudderOrder*57.3>4));
await ev(()=>{for(let i=0;i<1200;i++)app.crew.step(1/60)});
ok('20秒後に艦が右へ回頭', await ev(()=>app.crew.ship.r>0.001&&app.crew.ship.heading>0.02), 'r='+await ev(()=>(app.crew.ship.r*57.3).toFixed(3)+'°/s'));
// 手首のパネル
await put('left',[W[0]-.35,W[1]+.35,W[2]+.35],'wrist');
const face=()=>ev(()=>{const h=app.hands.states[0];const V=app.camera.position; const to=app.camera.getWorldPosition(V.clone()).sub(h.wrist).normalize(); const q=app.camera.quaternion.clone().setFromUnitVectors(h.palm.clone().normalize(),to); const c=q.clone().set(...xrd.hands.left.quaternion.quat); q.multiply(c); xrd.hands.left.quaternion.set(q.x,q.y,q.z,q.w);});
for(let i=0;i<3;i++){await put('left',[W[0]-.28,W[1]+.3,W[2]+.2],'wrist');await face();await wait(250);} await wait(700);
let open=await ev(()=>app.panel.mesh.visible);
ok('手のひらを向けるとパネルが開く', open, JSON.stringify(await ev(()=>app.hands.states[0].palm.toArray().map(v=>+v.toFixed(2)))));
await wait(500); await p.screenshot({path:S+'/x3.png'});
// 「艦長に戻って…」を指で押す
const at=(x,y,d)=>ev(([x,y,d])=>{const m=app.panel.mesh; const v=m.position.clone().set((x/900-.5)*.33,(.5-y/1120)*app.panel.height,d); return m.localToWorld(v).toArray();},[x,y,d]);
await put('right',await at(450,360,.06),'indexTip'); await put('right',await at(450,360,-.01),'indexTip'); await wait(900);
ok('パネルを指で押して艦長に戻る', await ev(()=>app.crew.role==='captain'), JSON.stringify(await ev(()=>({f:app.floorY}))));
await ev(()=>xrd.hands.left.quaternion.set(0,0,0,1)); await wait(900);
ok('手を返すとパネルが閉じる', await ev(()=>!app.panel.mesh.visible));
// 指さしてテレポート
const before=await ev(()=>app.camera.getWorldPosition(app.camera.position.clone()).toArray());
await put('right',[before[0]+.2,before[1]-.35,before[2]-.3]); 
await ev(()=>{const a=-0.7,y=Math.PI; const h=xrd.hands.right.quaternion; const cy=Math.cos(y/2),sy=Math.sin(y/2),cx=Math.cos(a/2),sx=Math.sin(a/2); h.set(cy*sx,sy*cx,-sy*sx,cy*cx);}); await wait(300);
await pinch('right',1); await p.screenshot({path:S+'/x4.png'});
const aim=await ev(()=>({m:app.marker.visible,p:app.marker.position.toArray().map(v=>+v.toFixed(2)),d:app.hands.states[1].rayDir.toArray().map(v=>+v.toFixed(2))}));
await pinch('right',0); await wait(700);
const after=await ev(()=>app.camera.getWorldPosition(app.camera.position.clone()).toArray());
ok('つまんで離すと移動', aim.m&&Math.hypot(after[0]-aim.p[0],after[2]-aim.p[2])<.05, JSON.stringify({aim,after:after.map(v=>+v.toFixed(2))}));
// 梯子をつかんで体を引き上げる
await ev(()=>{app.placeAt(app.camera.position.clone().set(2.3,7.5,-23.95));xrd.hands.right.quaternion.set(0,0,0,1)}); await wait(400);
await put('right',[2.35,9.0,-23.44]); await pinch('right',1);
const y0=await ev(()=>app.rig.position.y); 
for(let i=0;i<10;i++){await ev(()=>{xrd.hands.right.position.y-=0.05});await wait(150);}
const y1=await ev(()=>app.rig.position.y); ok('梯子を引くと体が上がる', y1-y0>.35, (y1-y0).toFixed(2)+'m'); 
await pinch('right',0); await wait(900); ok('離すと床へ戻る', Math.abs(await ev(()=>app.rig.position.y)-7.5)<.03);
await b.close();
process.exit(failed ? 1 : 0);
