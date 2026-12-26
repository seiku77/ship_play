// 缶室と機関室の移動と操作を通しで確かめる（コントローラー）。
// 使い方: npm run dev を動かしたまま node tools/xr-check-room.mjs [画面の保存先]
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
const btn=async(s,id,v,ms=260)=>{await ev(([s,id,v])=>xrd.controllers[s].updateButtonValue(id,v),[s,id,v]);await wait(ms);};
const put=async(s,t)=>{for(let i=0;i<2;i++){await ev(([s,t])=>moveTo(s,t),[s,t]);await wait(170);}};
const point=async(s,t)=>{for(let i=0;i<3;i++){await ev(([s,t])=>aimAt(s,t),[s,t]);await wait(160);}};
const go=async(t,ms=1100)=>{await point('right',t);await btn('right','trigger',1);await point('right',t);await btn('right','trigger',0,ms);};
const look=async(yaw,pitch)=>{await ev(([y,x])=>{const q=app.camera.quaternion.clone().setFromEuler(app.camera.rotation.clone().set(x,y,0,'YXZ'));xrd.quaternion.set(q.x,q.y,q.z,q.w)},[yaw,pitch]);await wait(500);};
const state=()=>ev(()=>({zone:app.zone,floor:+app.floorY.toFixed(2),h:head().map(v=>+v.toFixed(2))}));
const park=()=>ev(()=>{xrd.controllers.right.position.set(0.25,1.1,-0.3)});
const until=(f,a)=>p.waitForFunction(f,a,{timeout:60000}).catch(()=>{});

await ev(()=>app.placeAt(V().set(4.4,2.75,-4.2))); await wait(500);
await p.screenshot({path:S+'/r_hatch.png'});
await go([3.2,3.2,-4.2]);
let s=await state(); ok('甲板の昇降口を指して缶室へ下りる', s.zone==='boiler'&&s.floor===-2, JSON.stringify(s));
ok('下では海と艦橋を描かない', await ev(()=>!app.ocean.group.visible&&!app.model.zones.deck.visible&&app.model.zones.boiler.visible));

await ev(()=>app.possess('boiler')); await wait(1600); await look(0,-0.1);
s=await state(); ok('缶員に憑依', s.zone==='boiler'&&await ev(()=>app.crew.role==='boiler'), JSON.stringify(s));
await p.screenshot({path:S+'/r_boiler.png'});
const n0=await ev(()=>app.crew.machinery.lit);
const cock=await ev(()=>{const i=app.crew.machinery.burners.indexOf(false);const p=app.model.layout.parts.burners[i];return [p[0],p[1]-0.15,p[2]+0.07]});
await put('right',cock); await btn('right','squeeze',1); await btn('right','squeeze',0);
ok('コックを握ると噴燃器に点火', await ev(()=>app.crew.machinery.lit)===n0+1, n0+'→'+await ev(()=>app.crew.machinery.lit));
const F=await ev(()=>app.model.layout.parts.fan.pos);
const turn=async(C,r,from,to)=>{await put('right',[C[0]+Math.sin(from)*r,C[1]+Math.cos(from)*r,C[2]]);await btn('right','squeeze',1);
  for(let i=1;i<=Math.round((to-from)/0.3);i++){const a=from+i*0.3;await ev((t)=>moveTo('right',t),[C[0]+Math.sin(a)*r,C[1]+Math.cos(a)*r,C[2]]);await wait(90);}
  await btn('right','squeeze',0);};
const f0=await ev(()=>app.crew.machinery.fan);
await turn(F,0.24,0,2.4); const f1=await ev(()=>app.crew.machinery.fan); ok('送風機のハンドルを右へ回すと送風が強まる', f1-f0>0.12, f0.toFixed(2)+'→'+f1.toFixed(2));
await look(0.1,0.05); await p.screenshot({path:S+'/r_boiler2.png'}); await park();

// 速力を上げて焚かずにいると蒸気が下がり、注意される
await ev(()=>{window.lines=[];const say=app.audio.say.bind(app.audio);app.audio.say=(x)=>{lines.push(x.text);return say(x)};app.crew.machinery.burners.fill(false);app.crew.machinery.pressure=26.5;});
await until(()=>lines.includes('蒸気圧が下がっているぞ')); ok('蒸気が下がると注意される', await ev(()=>lines.includes('蒸気圧が下がっているぞ')));

await ev(()=>app.possess('engine')); await wait(1600); await look(0,-0.2);
s=await state(); ok('機関科員に憑依', s.zone==='engine', JSON.stringify(s));
await p.screenshot({path:S+'/r_engine.png'});
ok('缶は AI が引き継ぐ', await ev(()=>app.crew.machinery.lit>=1&&app.crew.role==='engine'));
await ev(()=>{app.crew.machinery.pressure=30;});
// 艦橋の号令を左右 1 段上げる
await ev(()=>{app.crew.telegraphMoved(0,8);app.crew.telegraphMoved(1,8);}); await wait(600);
ok('応答するまで艦橋の応答針は動かない', await ev(()=>app.crew.answered(0)===6));
const R=await ev(()=>app.model.layout.parts.responders[0].pos);
const tip=(i,c)=>[c[0]+Math.sin((i-3)*22*Math.PI/180)*0.185,c[1]+Math.cos((i-3)*22*Math.PI/180)*0.185,c[2]+0.05];
await put('right',tip(6,R)); await btn('right','squeeze',1); await put('right',tip(7,R)); await put('right',tip(8,R)); await btn('right','squeeze',0);
ok('応答器を回すと応答になる', await ev(()=>app.crew.answered(0)===8), String(await ev(()=>app.crew.answered(0))));
const V0=await ev(()=>app.model.layout.parts.valves.find(v=>v.id==='port_ahead'));
const o0=await ev(()=>({r:app.crew.machinery.rpm(0),v:app.crew.machinery.valves[0].ahead}));
await turn(V0.pos,V0.r,0,3.0); const o1=await ev(()=>({r:app.crew.machinery.rpm(0),v:app.crew.machinery.valves[0].ahead,order:app.crew.ship.rpmOrderPort}));
ok('前進弁を開けると回転が上がる', o1.v-o0.v>0.15&&o1.order-o0.r>50, JSON.stringify([o0,o1]));
await park(); await look(0,-0.1); await p.screenshot({path:S+'/r_engine2.png'});
await until((r)=>app.crew.ship.rpmPort>r+20, o0.r); ok('推進軸の回転が追いつく', await ev((r)=>app.crew.ship.rpmPort>r+20, o0.r), (await ev(()=>app.crew.ship.rpmPort)).toFixed(0));

// 梯子で上甲板へ
await ev(()=>app.placeAt(V().set(2.4,-2.2,23.9))); await wait(500);
await go([3.0,-0.8,24.4]);
s=await state(); ok('機関室から梯子を指して上甲板へ上がる', s.zone==='deck'&&s.floor>2.5, JSON.stringify(s));
ok('甲板に戻ると海を描く', await ev(()=>app.ocean.group.visible&&app.model.zones.deck.visible&&!app.model.zones.engine.visible));
// 黒煙
await ev(()=>{app.possess('captain')}); await wait(1500);
await ev(()=>{app.placeAt(V().set(4.4,2.75,-2)); app.crew.machinery.runBoiler=()=>{}; app.crew.machinery.fan=0; app.crew.machinery.burners.fill(true);});
await look(Math.PI*0.85,0.5); await wait(9000); await p.screenshot({path:S+'/r_smoke.png'});
ok('送風が足りないと黒煙', await ev(()=>app.crew.machinery.smoke>0.5));
console.log(JSON.stringify(await ev(()=>({calls:app.renderer.info.render.calls,tris:app.renderer.info.render.triangles}))));
await done();
