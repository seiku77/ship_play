import * as THREE from 'three';
import type { BridgeCrew } from './bridgeCrew';
import type { ShipModel, XYZ } from './render/shipModel';
import { BURNERS } from './sim/machinery';
import { telegraphAngle } from './render/instruments';
import { CockGrab, type Grabbable, LeverGrab, WheelGrab } from './xr/grab';

/** 操縦弁と送風機のハンドルは 2 回転で全開 */
const TURNS = Math.PI * 4;

const brass = () => new THREE.MeshLambertMaterial({ color: 0xc39a4a });
const black = new THREE.MeshLambertMaterial({ color: 0x1c1d1f });

/** 軸が z 向きの輪ハンドル */
export function handwheel(r: number, rim: number): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ color: rim });
  g.add(new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.09, 8, 36), m));
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(r * 2, r * 0.08, r * 0.08), m);
    spoke.rotation.z = (i * Math.PI) / 3;
    g.add(spoke);
  }
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.18, r * 0.18, r * 0.3, 12).rotateX(Math.PI / 2), brass()));
  // 回した量が分かる握り
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.09, r * 0.09, r * 0.5, 10).rotateX(Math.PI / 2), brass());
  knob.position.set(0, r, r * 0.25);
  g.add(knob);
  return g;
}

interface Events {
  click: (g: Grabbable, strength: number) => void;
}

/** 缶室と機関室の動く部品。本人の持ち場なら手の操作を計算へ、ほかは計算を見た目へ写す */
export class MachineryRoom {
  readonly grabbables: Grabbable[] = [];
  /** 前進弁・後進弁（左、右の順） */
  readonly valves: { grab: WheelGrab; obj: THREE.Group; side: 0 | 1; kind: 'ahead' | 'astern' }[] = [];
  readonly fan: { grab: WheelGrab; obj: THREE.Group };
  readonly cocks: CockGrab[] = [];
  readonly responders: LeverGrab[] = [];
  private responderObjs: THREE.Object3D[] = [];
  private handles: THREE.Object3D[] = [];
  private flames: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  /** 火炉の明かり。缶室にいるときだけ点ける */
  readonly glow = new THREE.PointLight(0xff7a28, 0, 6, 1.6);
  private time = 0;

  constructor(private crew: BridgeCrew, model: ShipModel, events: Events) {
    const parts = model.layout.parts;
    const boiler = model.zones.boiler;
    const engine = model.zones.engine;
    const v = (p: XYZ) => new THREE.Vector3(...p);
    const m = crew.machinery;

    for (const d of parts.valves) {
      const [side, kind] = d.id.split('_') as ['port' | 'stbd', 'ahead' | 'astern'];
      const obj = handwheel(d.r, kind === 'ahead' ? 0x2c3033 : 0x8a2f27);
      obj.position.set(...d.pos);
      engine.add(obj);
      const grab: WheelGrab = new WheelGrab(obj, d.r, () => events.click(grab, 0.35), 0, TURNS);
      this.valves.push({ grab, obj, side: side === 'port' ? 0 : 1, kind });
      this.grabbables.push(grab);
    }
    const fanObj = handwheel(parts.fan.r, 0x2f5b46);
    fanObj.position.set(...parts.fan.pos);
    boiler.add(fanObj);
    const fan: WheelGrab = new WheelGrab(fanObj, parts.fan.r, () => events.click(fan, 0.35), 0, TURNS);
    this.fan = { grab: fan, obj: fanObj };
    this.grabbables.push(fan);

    parts.burners.forEach((p, i) => {
      const at = v(p);
      const flame = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16), new THREE.MeshBasicMaterial({ color: 0xffa23a }));
      flame.position.copy(at).add(new THREE.Vector3(0, 0.07, 0.005));
      boiler.add(flame);
      this.flames.push(flame);
      // コックの把手。下を向くと点火、横向きで消火
      const handle = new THREE.Group();
      handle.position.copy(at).add(new THREE.Vector3(0, -0.07, 0.05));
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 0.03), brass());
      bar.position.y = -0.055;
      const grip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), black);
      grip.position.y = -0.13;
      handle.add(bar, grip, new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10).rotateX(Math.PI / 2), brass()));
      boiler.add(handle);
      this.handles.push(handle);
      const cock: CockGrab = new CockGrab(handle.position.clone().add(new THREE.Vector3(0, -0.08, 0.02)), () => {
        if (this.crew.role !== 'boiler') return;
        m.burners[i] = !m.burners[i];
        events.click(cock, 0.8);
      });
      this.cocks.push(cock);
      this.grabbables.push(cock);
    });

    parts.responders.forEach((d, k) => {
      const g = new THREE.Group();
      g.position.set(...d.pos);
      g.rotation.x = -d.pitch * THREE.MathUtils.DEG2RAD;
      const arm = model.lever.clone();
      model.register(arm);
      g.add(arm);
      engine.add(g);
      this.responderObjs.push(arm);
      const grab: LeverGrab = new LeverGrab(arm, crew.answered(k as 0 | 1), (i) => {
        events.click(grab, 0.7);
        if (this.crew.role === 'engine') this.crew.answer(k as 0 | 1, i);
      });
      this.responders.push(grab);
      this.grabbables.push(grab);
    });

    this.glow.position.set(0, parts.burners[0][1] - 0.2, parts.burners[0][2] + 0.5);
    this.glow.visible = true;
    model.group.add(this.glow);
  }

  update(dt: number, inBoiler: boolean): void {
    this.time += dt;
    const m = this.crew.machinery;
    for (const w of this.valves) {
      const valve = m.valves[w.side];
      if (this.crew.role === 'engine') valve[w.kind] = w.grab.angle / TURNS;
      else w.grab.angle = valve[w.kind] * TURNS;
      w.obj.rotation.z = -w.grab.angle;
    }
    if (this.crew.role === 'boiler') m.fan = this.fan.grab.angle / TURNS;
    else this.fan.grab.angle = m.fan * TURNS;
    this.fan.obj.rotation.z = -this.fan.grab.angle;

    for (let i = 0; i < BURNERS; i++) {
      const on = m.burners[i];
      this.handles[i].rotation.z += ((on ? 0 : Math.PI / 2) - this.handles[i].rotation.z) * (1 - Math.exp(-dt * 14));
      const f = this.flames[i];
      const flicker = 0.85 + 0.15 * Math.sin(this.time * 17 + i * 2.3) * Math.sin(this.time * 7.3 + i);
      f.material.color.setHex(on ? 0xffa23a : 0x140d09);
      if (on) f.material.color.multiplyScalar(flicker);
      f.scale.setScalar(on ? 0.9 + 0.15 * flicker : 1);
    }
    this.glow.intensity = inBoiler ? (m.lit / BURNERS) * (1.6 + 0.25 * Math.sin(this.time * 13)) : 0;

    this.responders.forEach((r, k) => {
      if (this.crew.role !== 'engine') r.index = this.crew.answered(k as 0 | 1);
      const o = this.responderObjs[k];
      o.rotation.z += (-telegraphAngle(r.index) - o.rotation.z) * (1 - Math.exp(-dt * 12));
    });
  }
}
