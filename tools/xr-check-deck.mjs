// 甲板の移動と見張員の操作を通しで確かめる（コントローラー）。
// 使い方: npm run dev を動かしたまま node tools/xr-check-deck.mjs [画面の保存先]
import { p, S, ev, wait, ok, done } from './xr-env.mjs';
await ev(()=>{xrd.primaryInputMode='controller'; xrd.position.set(0,1.62,0);
  xrd.controllers.left.position.set(-0.25,1.1,-0.3); xrd.controllers.right.position.set(0.25,1.1,-0.3);
  window.V=()=>app.camera.position.clone();
  window.hand=(s)=>app.hands.states.find(h=>h.side===s);
  window.aimAt=(s,t)=>{const h=hand(s); const to=V().set(...t).sub(h.rayOrigin).normalize(); const inv=app.rig.quaternion.clone().invert();
    const from=h.rayDir.clone().applyQuaternion(inv); to.applyQuaternion(inv);
    const q=app.camera.quaternion.clone().setFromUnitVectors(from,to); const c=q.clone().set(...xrd.controllers[s].quaternion.quat); q.multiply(c); xrd.controllers[s].quaternion.set(q.x,q.y,q.z,q.w);};
  window.moveTo=(s,t)=>{const d=V().set(...t).sub(hand(s).grip).applyQuaternion(app.rig.quaternion.clone().invert()); const q=xrd.controllers[s].position; q.set(q.x+d.x,q.y+d.y,q.z+d.z);};
  window.head=()=>app.camera.getWorldPosition(V()).toArray();
});
await p.click('#vr'); await wait(2500);
await ev(()=>{app.settings.motion=0;});
const btn=async(s,id,v,ms=250)=>{await ev(([s,id,v])=>xrd.controllers[s].updateButtonValue(id,v),[s,id,v]);await wait(ms);};
const point=async(s,t)=>{for(let i=0;i<3;i++){await ev(([s,t])=>aimAt(s,t),[s,t]);await wait(150);}};
const go=async(t,ms=900)=>{await point('right',t);await btn('right','trigger',1);await point('right',t);await btn('right','trigger',0,ms);};
const feet=()=>ev(()=>({floor:app.floorY,rig:app.rig.position.y,h:head()}));
const look=async(yaw,pitch)=>{await ev(([y,x])=>{const q=app.camera.quaternion.clone().setFromEuler(app.camera.rotation.clone().set(x,y,0,'YXZ'));xrd.quaternion.set(q.x,q.y,q.z,q.w)},[yaw,pitch]);await wait(400);};

// 艦橋から信号所、甲板へ
await ev(()=>app.placeAt(V().set(2.6,9.8,-20.6))); await wait(400);
await go([2.95,10.3,-20.6]);
let f=await feet(); ok('信号所から梯子を指して甲板へ下りる', Math.abs(f.floor-5.16)<.1&&f.h[0]>3.3, JSON.stringify(f));
await p.screenshot({path:S+'/d_fc.png'});
await go([3.6,6.0,-13.85]);
f=await feet(); ok('船首楼から上甲板へ下りる', f.floor<3.2&&f.h[2]>-14, JSON.stringify(f));
await look(Math.PI,-0.15); await p.screenshot({path:S+'/d_md.png'});
// 左スティックで艦尾へ歩き続ける（通路に沿って）
const walkTo=async(pts)=>{for(const [x,z] of pts){await ev(([x,z])=>{for(let i=0;i<800;i++){const h=head();const dx=x-h[0],dz=z-h[2];if(Math.hypot(dx,dz)<0.15)break;const face=V().set(0,0,-1).applyQuaternion(app.camera.quaternion);const y=app.rig.rotation.y+Math.atan2(-face.x,-face.z);app.walk(-Math.sin(y)*dx-Math.cos(y)*dz, Math.cos(y)*dx-Math.sin(y)*dz, 1/40/Math.max(0.3,Math.hypot(dx,dz)));app.rig.updateMatrixWorld(true);}},[x,z]);await wait(120);}};
await walkTo([[4.3,-5.6],[2.65,-4],[2.65,36],[2.25,41],[2.25,45],[1.25,47.5],[1.2,49],[0.25,51.5],[0.25,57]]);
await wait(600);
f=await feet(); ok('歩いて艦尾まで行ける', f.h[2]>55&&Math.abs(f.rig-f.floor)<.05, JSON.stringify(f));
await look(0,0); await p.screenshot({path:S+'/d_aft.png'});
// 艦首
await ev(()=>app.placeAt(V().set(3.6,5.16,-20.6))); await wait(300);
await walkTo([[3.6,-22],[3.3,-28],[2.45,-37],[2.25,-42.8],[0.9,-46.5],[0.15,-48.5],[0.15,-54]]);
f=await feet(); ok('歩いて艦首まで行ける', f.h[2]<-52&&f.floor>6, JSON.stringify(f));
await look(Math.PI,-0.1); await p.screenshot({path:S+'/d_bow.png'});
await look(0,0);

// 梯子を握って上がる
await ev(()=>app.placeAt(V().set(3.6,5.16,-20.6))); await wait(300);
await ev(()=>moveTo('right',[2.95,6.3,-20.6])); await wait(200); await ev(()=>moveTo('right',[2.95,6.3,-20.6])); await wait(200);
await btn('right','squeeze',1); const y0=await ev(()=>app.rig.position.y);
for(let i=0;i<12;i++){await ev(()=>{xrd.controllers.right.position.y-=0.07});await wait(150);}
const y1=await ev(()=>app.rig.position.y); ok('甲板の梯子を引くと体が上がる', y1-y0>.5, (y1-y0).toFixed(2)+'m');
await btn('right','squeeze',0,900); f=await feet(); ok('離すと床に降りる', Math.abs(f.rig-f.floor)<.05, JSON.stringify(f));
await ev(()=>{xrd.controllers.right.position.set(0.25,1.1,-0.3)});

// 見張員に憑依して、望遠鏡で見つける
await ev(()=>app.possess('lookout')); await wait(1500);
ok('見張員に憑依', await ev(()=>app.crew.role==='lookout'&&!app.model.crew.lookout.visible));
await ev(()=>{const s=app.crew.ship; app.crew.contacts.list.length=0; window.c=app.crew.contacts.spawn(s,40,1500);}); 
const B=await ev(()=>app.model.binoculars[1].position.toArray());
await ev((B)=>moveTo('right',[B[0]+Math.sin(app.lookout.binoculars[1].yaw)*.24,B[1]-.06,B[2]+Math.cos(app.lookout.binoculars[1].yaw)*.24]),B); await wait(250);
await btn('right','squeeze',1); ok('望遠鏡を握る', await ev(()=>app.lookout.binoculars[1].held&&app.lookout.using===1));
await look(-0.5,-0.25);
// 手を少しずつ回して、右40度に合わせる
for(let i=0;i<60;i++){const r=await ev((B)=>{const b=app.lookout.binoculars[1];if(app.crew.contacts.list[0]?.reported)return 'done';
  const s=app.crew.ship;const c=window.c;const abs=Math.atan2(c.x-s.x,-(c.z-s.z));let rel=abs-s.heading;rel=Math.atan2(Math.sin(rel),Math.cos(rel));
  let d=-rel-b.yaw; d=Math.atan2(Math.sin(d),Math.cos(d));
  if(Math.abs(d)>0.008){const g=hand('right').grip;const a=Math.atan2(g.x-B[0],g.z-B[2])+Math.max(-0.12,Math.min(0.12,d/0.7));const R=Math.hypot(g.x-B[0],g.z-B[2]);moveTo('right',[B[0]+Math.sin(a)*R,g.y,B[2]+Math.cos(a)*R]);}
  return (d*57.3).toFixed(1);},B);
  if(r==='done')break; await wait(200); if(i===12) await p.screenshot({path:S+'/d_scope.png'});}
await p.screenshot({path:S+'/d_report.png'});
ok('中央にとらえると報告する', await ev(()=>window.c.reported), await ev(()=>app.crew.caption?.text??''));
await btn('right','squeeze',0);
// 艦長に戻ると AI の見張りが報告する
await ev(()=>app.possess('captain')); await wait(1500);
await ev(()=>{app.crew.contacts.list.length=0; window.c=app.crew.contacts.spawn(app.crew.ship,-30,1500);});
await p.waitForFunction(()=>window.c.reported,null,{timeout:40000}).catch(()=>{}); ok('AIの見張員が自分で報告する', await ev(()=>window.c.reported), await ev(()=>app.crew.caption?.text??''));
console.log(JSON.stringify(await ev(()=>({calls:app.renderer.info.render.calls,tris:app.renderer.info.render.triangles}))));
await done();
