import * as THREE from 'three';
import type { BridgeCrew } from './bridgeCrew';
import { handwheel } from './machineryRoom';
import { Scope } from './render/scope';
import type { ShipModel, XYZ, Zone } from './render/shipModel';
import { DEG } from './sim/constants';
import { heading3 } from './sim/crew';
import { wrapPi } from './sim/gunnery';
import { CarryGrab, CockGrab, type Grabbable, WheelGrab } from './xr/grab';

/** 輪 1 回転で動く角度 */
const TRAIN_TURN = 20 * DEG;
const ELEV_TURN = 1.5 * DEG;
const wheelAngle = (a: number, turn: number) => (a / turn) * Math.PI * 2;

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });

/** 弾丸と装薬。長手は z */
function shellMesh(): THREE.Group {
  const g = new THREE.Group();
  const steel = lambert(0x6d7275);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.3, 16).rotateX(Math.PI / 2), steel);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.064, 0.14, 16).rotateX(-Math.PI / 2), steel);
  nose.position.z = -0.22;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 16).rotateX(Math.PI / 2), lambert(0xb87333));
  band.position.z = 0.1;
  g.add(body, nose, band);
  return g;
}
function chargeMesh(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.42, 16).rotateX(Math.PI / 2), lambert(0xc4b48a)));
  for (const z of [-0.14, 0.14]) {
    const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.025, 16).rotateX(Math.PI / 2), lambert(0x8a2f27));
    tie.position.z = z;
    g.add(tie);
  }
  return g;
}
/** 下の根元を支点に前後へ倒れる梃 */
function lever(color: number): THREE.Group {
  const g = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), lambert(0xc39a4a));
  bar.position.y = -0.06;
  const grip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 10), lambert(color));
  grip.position.y = 0.03;
  g.add(bar, grip);
  return g;
}

interface Events {
  click: (g: Grabbable, strength: number) => void;
}

/** 1番砲塔の中と、発射指揮台。砲手・装弾手・魚雷員の手の操作 */
export class GunneryRoom {
  readonly grabbables: Grabbable[] = [];
  readonly train: WheelGrab;
  readonly elev: WheelGrab;
  readonly tubes: WheelGrab;
  /** 砲手の照準望遠鏡 */
  readonly sight = new Scope(9);
  private trainObj: THREE.Group;
  private elevObj: THREE.Group;
  private tubesObj: THREE.Group;
  private guns: { block: THREE.Object3D; shell: THREE.Object3D; charge: THREE.Object3D; ram: THREE.Group; y: number; rammed: number }[] = [];
  private trigger = lever(0x8a2f27);
  private fireLever = lever(0xb3261c);
  private pulled = [0, 0];
  private odd = false;

  constructor(private crew: BridgeCrew, private model: ShipModel, events: Events) {
    const parts = model.layout.parts;
    const room = model.zones.turret;
    const deck = model.zones.deck;
    const p = parts.gunroom;
    const v = (a: XYZ) => new THREE.Vector3(...a);
    const g = crew.gunnery;

    const wheel = (parent: THREE.Object3D, at: XYZ, r: number, rim: number, min: number, max: number) => {
      const obj = handwheel(r, rim);
      obj.position.set(...at);
      parent.add(obj);
      const grab: WheelGrab = new WheelGrab(obj, r, () => events.click(grab, 0.25), min, max);
      this.grabbables.push(grab);
      return { obj, grab };
    };
    const t = wheel(room, p.train.pos, p.train.r, 0x2c3033, -wheelAngle(Math.PI, TRAIN_TURN), wheelAngle(Math.PI, TRAIN_TURN));
    const e = wheel(room, p.elev.pos, p.elev.r, 0x2f5b46, wheelAngle(-2 * DEG, ELEV_TURN), wheelAngle(20 * DEG, ELEV_TURN));
    const s = wheel(deck, parts.torpedo_stand.wheel.pos, parts.torpedo_stand.wheel.r, 0x2c3033, -wheelAngle(Math.PI, TRAIN_TURN), wheelAngle(Math.PI, TRAIN_TURN));
    this.train = t.grab; this.trainObj = t.obj;
    this.elev = e.grab; this.elevObj = e.obj;
    this.tubes = s.grab; this.tubesObj = s.obj;

    const pull = (parent: THREE.Object3D, obj: THREE.Group, at: XYZ, run: (grab: CockGrab) => void) => {
      obj.position.set(...at);
      parent.add(obj);
      const grab: CockGrab = new CockGrab(v(at).add(new THREE.Vector3(0, 0.03, 0)), () => run(grab));
      this.grabbables.push(grab);
    };
    pull(room, this.trigger, p.trigger, (grab) => {
      if (crew.role !== 'gunner') return;
      this.pulled[0] = 1;
      events.click(grab, crew.fireGuns() ? 1 : 0.2);
    });
    pull(deck, this.fireLever, parts.torpedo_stand.lever, (grab) => {
      if (crew.role !== 'torpedo') return;
      this.pulled[1] = 1;
      events.click(grab, g.launch(crew.ship) ? 1 : 0.2);
    });

    const trays: THREE.Vector3[] = [];
    p.breech.forEach((b, i) => {
      const side = i ? 1 : -1;
      const at = v(b);
      const block = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.09, 24).rotateX(Math.PI / 2), lambert(0x565c5e));
      block.position.copy(at).add(new THREE.Vector3(0, 0, -0.12));
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.03, 0.42), lambert(0x3c4144));
      tray.position.copy(at).add(new THREE.Vector3(0, -0.11, 0.06));
      const shell = shellMesh();
      shell.position.copy(at).add(new THREE.Vector3(0, -0.03, -0.02));
      const charge = chargeMesh();
      charge.position.copy(at).add(new THREE.Vector3(0, -0.02, 0.3));
      room.add(block, tray, shell, charge);
      trays.push(at.clone().add(new THREE.Vector3(0, 0, 0.1)));
      const ram = lever(0xd8a82a);
      const ramAt: XYZ = [b[0] - side * 0.27, b[1] + 0.14, b[2] + 0.04];
      pull(room, ram, ramAt, (grab) => {
        if (crew.role !== 'loader' || !g.ram(i)) return;
        this.guns[i].rammed = 1;
        events.click(grab, 1);
      });
      this.guns.push({ block, shell, charge, ram, y: block.position.y, rammed: 0 });
    });

    const carry = (kind: 'shell' | 'charge', obj: THREE.Group, home: XYZ) => {
      room.add(obj);
      const grab: CarryGrab = new CarryGrab(obj, v(home), p.breech[0][1], () => crew.role === 'loader' && g.guns.some((x) => !x.loaded && !x[kind]), (at) => {
        // 空いた装填台の近くで離せば置ける
        const i = trays.findIndex((tr) => tr.distanceTo(at) < 0.32);
        if (i >= 0 && g.put(i, kind)) events.click(grab, 0.8);
      });
      this.grabbables.push(grab);
    };
    carry('shell', shellMesh(), p.shell);
    carry('charge', chargeMesh(), p.charge);

    this.sight.group.position.set(...p.sight);
  }

  update(dt: number, head: THREE.Vector3, seaQuat: THREE.Quaternion, zone: Zone): void {
    const g = this.crew.gunnery;
    const role = this.crew.role;
    if (role === 'gunner') {
      g.train = (this.train.angle / (Math.PI * 2)) * TRAIN_TURN;
      g.elev = (this.elev.angle / (Math.PI * 2)) * ELEV_TURN;
    } else {
      this.train.angle = wheelAngle(g.train, TRAIN_TURN);
      this.elev.angle = wheelAngle(g.elev, ELEV_TURN);
    }
    if (role === 'torpedo') g.mountTrain = (this.tubes.angle / (Math.PI * 2)) * TRAIN_TURN;
    else this.tubes.angle = wheelAngle(g.mountTrain, TRAIN_TURN);
    this.trainObj.rotation.z = -this.train.angle;
    this.elevObj.rotation.z = -this.elev.angle;
    this.tubesObj.rotation.z = -this.tubes.angle;

    this.guns.forEach((x, i) => {
      const gun = g.guns[i];
      x.shell.visible = gun.shell;
      x.charge.visible = gun.charge;
      // 尾栓は装填中は下へ開いている
      x.block.position.y += ((gun.loaded ? x.y : x.y - 0.24) - x.block.position.y) * (1 - Math.exp(-dt * 12));
      x.rammed = Math.max(0, x.rammed - dt * 2.5);
      x.ram.rotation.x = -0.9 * x.rammed;
    });
    this.pulled = this.pulled.map((x) => Math.max(0, x - dt * 3));
    this.trigger.rotation.x = 0.7 * this.pulled[0];
    this.fireLever.rotation.x = 0.7 * this.pulled[1];

    this.sight.group.visible = zone === 'turret';
    if (zone !== 'turret') return;
    this.sight.group.lookAt(head);
    const t = this.model.turrets[0];
    const cam = this.sight.camera;
    cam.position.set(0, 3.4, 0).add(t.swing.position);
    const range = g.solution?.range ?? 2500;
    const bearing = this.crew.ship.heading + g.train;
    const el = -Math.atan2(cam.position.y + 2, range);
    const dir = new THREE.Vector3(Math.sin(bearing) * Math.cos(el), Math.sin(el), -Math.cos(bearing) * Math.cos(el)).applyQuaternion(seaQuat);
    cam.up.set(0, 1, 0).applyQuaternion(seaQuat);
    cam.lookAt(dir.add(cam.position));
    const off = g.solution ? Math.round(wrapPi(g.solution.train - g.train) / DEG) : 0;
    const loaded = g.guns.filter((x) => x.loaded).length;
    this.sight.set(`方位${heading3(bearing / DEG)}　距離${g.solution ? g.solution.range : '---'}　装填${loaded}/2${off ? `　${off > 0 ? '右' : '左'}${Math.abs(off)}度` : ''}`, 0);
  }

  /** 照準の像は 2 コマに 1 回だけ描く。描く番なら true */
  get sightDue(): boolean {
    this.odd = !this.odd;
    return this.sight.group.visible && this.odd;
  }
}
