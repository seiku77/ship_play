// コントローラーの操作を通しで確かめる。
// 使い方: npm run dev を動かしたまま node tools/xr-check-controller.mjs [画面の保存先]
import { p, S, ev, wait, ok, done } from './xr-env.mjs';
await ev(()=>{xrd.primaryInputMode='controller'; xrd.position.set(0,1.62,0);
  xrd.controllers.left.position.set(-0.25,1.1,-0.3); xrd.controllers.right.position.set(0.25,1.1,-0.3);
  window.V=()=>app.camera.position.clone();
  window.hand=(s)=>app.hands.states.find(h=>h.side===s);
  // 光線が目標を向くようにコントローラーを回す
  window.aimAt=(s,t)=>{const h=hand(s); const to=V().set(...t).sub(h.rayOrigin).normalize(); const inv=app.rig.quaternion.clone().invert();
    const from=h.rayDir.clone().applyQuaternion(inv); to.applyQuaternion(inv);
    const q=app.camera.quaternion.clone().setFromUnitVectors(from,to); const c=q.clone().set(...xrd.controllers[s].quaternion.quat); q.multiply(c); xrd.controllers[s].quaternion.set(q.x,q.y,q.z,q.w);};
  window.moveTo=(s,t)=>{const d=V().set(...t).sub(hand(s).grip).applyQuaternion(app.rig.quaternion.clone().invert()); const q=xrd.controllers[s].position; q.set(q.x+d.x,q.y+d.y,q.z+d.z);};
  window.head=()=>app.camera.getWorldPosition(V()).toArray();
});
await p.click('#vr'); await wait(2500);
await ev(()=>{app.settings.motion=0; window.pulses=0; for(const h of app.hands.states){const f=h.pulse;h.pulse=(a,b)=>{pulses++;f(a,b)}}});
const btn=async(s,id,v,ms=220)=>{await ev(([s,id,v])=>xrd.controllers[s].updateButtonValue(id,v),[s,id,v]);await wait(ms);};
const stick=async(s,x,y,ms)=>{await ev(([s,x,y])=>xrd.controllers[s].updateAxes('thumbstick',x,y),[s,x,y]);await wait(ms);};
const put=async(s,t)=>{for(let i=0;i<2;i++){await ev(([s,t])=>moveTo(s,t),[s,t]);await wait(150);}};
const point=async(s,t)=>{for(let i=0;i<3;i++){await ev(([s,t])=>aimAt(s,t),[s,t]);await wait(130);}};
const onPanel=(x,y)=>ev(([x,y])=>{const v=V().set((x/900-.5)*.33,(.5-y/1120)*app.panel.height,0);return app.panel.mesh.localToWorld(v).toArray();},[x,y]);
ok('コントローラーを認識', await ev(()=>app.hands.states.every(h=>h.controller&&h.tracked)));
ok('コントローラーの形を表示', await ev(()=>app.hands.grips.every(g=>g.children[0].children.length===1)));

await btn('right','a-button',1); await btn('right','a-button',0);
ok('Aボタンでパネルが開く', await ev(()=>app.panel.mesh.visible));
await point('right',await onPanel(772,234)); 
ok('光線がパネルに当たる', await ev(()=>app.pointing.size===1&&app.beam.visible));
await p.screenshot({path:S+'/c1.png'});
await btn('right','trigger',1); await btn('right','trigger',0);
ok('トリガーで面舵一杯', await ev(()=>app.crew.helmOrder.kind==='rudder'&&app.crew.helmOrder.angle>.4), JSON.stringify(await ev(()=>app.crew.helmOrder)));
ok('パネル操作で移動しない', await ev(()=>app.floorY===9.8&&!app.fadeState.run));
await btn('left','y-button',1); await btn('left','y-button',0);
ok('Yボタンで閉じる', await ev(()=>!app.panel.mesh.visible&&!app.beam.visible));

const h0=await ev(()=>head()); const r0=await ev(()=>app.rig.rotation.y);
await stick('right',1,0,500); const r1=await ev(()=>app.rig.rotation.y); await stick('right',0,0,150); const h1=await ev(()=>head());
ok('右スティックで30度だけ右を向く', Math.abs(r0-r1-Math.PI/6)<.01&&Math.hypot(h1[0]-h0[0],h1[2]-h0[2])<.01, ((r0-r1)*57.3).toFixed(1)+'度');
await stick('right',-1,0,300); await stick('right',0,0,150);
await stick('left',0,1,900); await stick('left',0,0,150); const h2=await ev(()=>head());
ok('左スティックを手前に倒すと後ろへ歩く', h2[2]-h1[2]>.3&&Math.abs(h2[0]-h1[0])<.15, (h2[2]-h1[2]).toFixed(2)+'m');
await stick('left',0,-1,6000); await stick('left',0,0,100); 
ok('歩いて床の外へ出ない', await ev(()=>{const h=head();return !!app.walkable(h[0],h[2],9.8)}), JSON.stringify((await ev(()=>head())).map(v=>+v.toFixed(2))));

await ev(()=>app.goToStation('captain')); await wait(200);
const f=await ev(()=>{const h=head();return [h[0]+.6,9.8,h[2]+1.5]});
await point('right',f); await btn('right','trigger',1); await point('right',f); await btn('right','trigger',0,700);
const h3=await ev(()=>head()); ok('トリガーで指した床へ移動', Math.hypot(h3[0]-f[0],h3[2]-f[2])<.08, JSON.stringify([f,h3].map(a=>a.map(v=>+v.toFixed(2)))));

await ev(()=>app.possess('helmsman')); await wait(1200);
// 先の面舵一杯で AI が回した分を戻してから測る
const W=await ev(()=>{app.wheel.angle=0;return app.model.wheel.position.toArray()});
await put('right',[W[0],W[1]+.36,W[2]+.02]); const n0=await ev(()=>pulses); await btn('right','squeeze',1);
ok('グリップで舵輪を握る', await ev(()=>app.wheel.held));
for(let a=8;a<=90;a+=8){const r=a*Math.PI/180; await ev((t)=>moveTo('right',t),[W[0]+Math.sin(r)*.36,W[1]+Math.cos(r)*.36,W[2]+.02]); await wait(70);}
await p.screenshot({path:S+'/c2.png'});
const an=await ev(()=>({w:app.wheel.angle*57.3,o:app.crew.ship.rudderOrder*57.3,n:pulses}));
ok('右へ回すと面舵', an.w>60&&an.w<110&&an.o>4, JSON.stringify(an)); ok('手応えの振動', an.n-n0>=4, an.n-n0+'回');
await stick('left',0,-1,400); await stick('left',0,0,100); ok('握っている間は歩かない', await ev(()=>app.wheel.held));
await btn('right','squeeze',0); ok('離しても舵角を保つ', await ev(()=>!app.wheel.held&&app.crew.ship.rudderOrder*57.3>4));

// 速力通信器の把手
const L=await ev(()=>{const l=app.levers[1];const o=app.model.levers[1];return {i:l.index,p:[...Array(3)].map((_,k)=>{const a=-o.rotation.z+k*22*Math.PI/180;return o.parent.localToWorld(V().set(Math.sin(a)*.185,Math.cos(a)*.185,.06)).toArray()})}});
await put('right',L.p[0]); await btn('right','trigger',1); await put('right',L.p[1]); await put('right',L.p[2]); await btn('right','trigger',0);
ok('トリガーでも把手を動かせる', await ev((i)=>app.levers[1].index-i,L.i)===2);

await ev(()=>app.placeAt(V().set(2.3,7.5,-23.95))); await wait(300);
await put('right',[2.35,9.0,-23.44]); await btn('right','squeeze',1); const y0=await ev(()=>app.rig.position.y);
for(let i=0;i<10;i++){await ev(()=>{xrd.controllers.right.position.y-=0.05});await wait(140);}
const y1=await ev(()=>app.rig.position.y); ok('梯子を引くと体が上がる', y1-y0>.35, (y1-y0).toFixed(2)+'m');
await btn('right','squeeze',0); await wait(700);

await btn('left','x-button',1); await btn('left','x-button',0); const op=await ev(()=>app.panel.mesh.visible);
await ev(()=>{xrd.primaryInputMode='hand'}); await wait(900);
ok('素手に持ち替えるとパネルを閉じ、手に切り替わる', op&&await ev(()=>!app.panel.mesh.visible&&app.hands.states.every(h=>!h.controller&&h.tracked)&&app.hands.grips.every(g=>!g.children[0].children.length)));
await done();
