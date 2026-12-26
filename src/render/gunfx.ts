/** 主砲と魚雷の見た目。砲塔と発射管の向き、発砲、弾、水柱、的、雷跡 */
import * as THREE from 'three';
import { DEG } from '../sim/constants';
import type { RoleId } from '../sim/crew';
import { type GunEvent, type Gunnery, inArc, TARGET_HEIGHT, TARGET_LENGTH, wrapPi } from '../sim/gunnery';
import type { ShipState } from '../sim/shipDynamics';
import type { ShipModel } from './shipModel';

function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

interface Puff { sprite: THREE.Sprite; age: number; life: number; w: [number, number]; h: [number, number]; drift: THREE.Vector3; alpha: number; sea?: { x: number; z: number; y: number } }

/** 使い回す粒 */
class Puffs {
  private list: Puff[] = [];
  private next = 0;
  constructor(readonly group: THREE.Object3D, map: THREE.Texture, count: number) {
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      sprite.visible = false;
      group.add(sprite);
      this.list.push({ sprite, age: 1, life: 0, w: [1, 1], h: [1, 1], drift: new THREE.Vector3(), alpha: 1 });
    }
  }
  add(color: number, life: number, w: [number, number], h: [number, number], at: THREE.Vector3, alpha = 1, anchor = 0.5): Puff {
    const p = this.list[this.next++ % this.list.length];
    p.sprite.material.color.setHex(color);
    p.sprite.center.set(0.5, anchor);
    p.sprite.position.copy(at);
    p.sprite.visible = true;
    p.age = 0;
    p.life = life;
    p.w = w;
    p.h = h;
    p.alpha = alpha;
    p.drift.set(0, 0, 0);
    p.sea = undefined;
    return p;
  }
  update(dt: number, s: ShipState): void {
    for (const p of this.list) {
      if (!p.sprite.visible) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        continue;
      }
      const k = p.age / p.life;
      const e = 1 - (1 - k) ** 3;
      p.sprite.scale.set(THREE.MathUtils.lerp(p.w[0], p.w[1], e), THREE.MathUtils.lerp(p.h[0], p.h[1], e), 1);
      p.sprite.material.opacity = p.alpha * (1 - k * k);
      if (p.sea) p.sprite.position.set(p.sea.x - s.x, p.sea.y, p.sea.z - s.z);
      else p.sprite.position.addScaledVector(p.drift, dt);
    }
  }
}

/** 曳航される布の的。長手は -z 向き */
function targetModel(): THREE.Group {
  const g = new THREE.Group();
  const part = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y, z);
    g.add(m);
  };
  const L = TARGET_LENGTH, H = TARGET_HEIGHT;
  part(3, 0.8, L, 0x4a3a2a, 0, 0.2, 0);
  part(0.15, H - 1.4, L - 2, 0xe4ded0, 0, 1 + (H - 1.4) / 2, 0);
  for (const z of [-L / 3, 0, L / 3]) part(0.2, H - 1.4, 2.2, 0x23262a, 0, 1 + (H - 1.4) / 2, z);
  for (const z of [-L / 2 + 1, L / 2 - 1]) part(0.3, H, 0.3, 0x3a2a1c, 0, H / 2, z);
  return g;
}

export class GunFx {
  /** 艦の座標に置くもの */
  readonly ship = new THREE.Group();
  /** 海の group（艦が原点、北が -z）に置くもの */
  readonly sea = new THREE.Group();
  private near: Puffs;
  private far: Puffs;
  private shells: THREE.Mesh[] = [];
  private fish: THREE.Mesh[] = [];
  private wake: Puffs;
  private target = targetModel();
  private recoil = [0, 0, 0];
  private wakeTimer = 0;

  constructor(private model: ShipModel) {
    const map = puffTexture();
    this.near = new Puffs(this.ship, map, 40);
    this.far = new Puffs(this.sea, map, 80);
    this.wake = new Puffs(this.sea, map, 260);
    const shell = new THREE.SphereGeometry(0.45, 8, 6);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffb060, toneMapped: false });
    for (let i = 0; i < 24; i++) this.shells.push(new THREE.Mesh(shell, glow));
    const body = new THREE.CylinderGeometry(0.3, 0.3, 8, 8).rotateX(Math.PI / 2);
    const dark = new THREE.MeshLambertMaterial({ color: 0x23282c });
    for (let i = 0; i < 16; i++) this.fish.push(new THREE.Mesh(body, dark));
    for (const o of [...this.shells, ...this.fish]) {
      o.visible = false;
      this.sea.add(o);
    }
    this.target.visible = false;
    this.sea.add(this.target);
  }

  event(e: GunEvent, s: ShipState): void {
    if (e.type === 'fire') {
      const at = new THREE.Vector3();
      for (const m of e.muzzles) {
        const t = this.model.turrets[m.turret];
        this.recoil[m.turret] = 1;
        t.cradle.updateWorldMatrix(true, false);
        at.set(m.side * 0.62, 0, -5.9).applyMatrix4(t.cradle.matrixWorld);
        this.near.add(0xffc860, 0.14, [2.2, 4.5], [2.2, 4.5], at).sprite.material.toneMapped = false;
        const p = this.near.add(0x9a968c, 2.6, [1, 7], [1, 6], at, 0.7);
        p.drift.set(0, 0.5, 0).add(new THREE.Vector3(0, 0, -1).applyQuaternion(t.cradle.getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(2));
      }
    } else if (e.type === 'splash') {
      const p = this.far.add(0xf2f6f8, 3.6, [7, 15], [6, 42], new THREE.Vector3(), 1, 0);
      p.sea = { x: e.x, z: e.z, y: -0.5 };
    } else if (e.type === 'hit') {
      const scale = e.torpedo ? 3 : 1;
      const at = new THREE.Vector3(e.x - s.x, Math.max(1, e.y), e.z - s.z);
      const f = this.far.add(0xffa030, 0.7, [3 * scale, 10 * scale], [3 * scale, 9 * scale], at);
      f.sea = { x: e.x, z: e.z, y: at.y };
      const smoke = this.far.add(0x35322e, 4, [3 * scale, 14 * scale], [3 * scale, 16 * scale], at, 0.85);
      smoke.sea = { x: e.x, z: e.z, y: at.y + 2 };
      if (e.torpedo) this.far.add(0xf2f6f8, 4, [8, 20], [6, 50], at, 0.95, 0).sea = { x: e.x, z: e.z, y: -0.5 };
    } else if (e.type === 'launch') {
      this.far.add(0xf2f6f8, 1.6, [1.5, 4], [1, 4], new THREE.Vector3(), 0.9, 0).sea = { x: e.x, z: e.z, y: -0.3 };
    }
  }

  update(dt: number, g: Gunnery, s: ShipState, role: RoleId): void {
    const k = 1 - Math.exp(-dt * 7);
    const turn = (o: THREE.Object3D, to: number, rate: number) => { o.rotation.y += wrapPi(to - o.rotation.y) * rate; };
    const manned = g.open || role === 'gunner';
    this.model.turrets.forEach((t, i) => {
      const aim = manned && inArc(i, g.train);
      turn(t.swing, aim ? -g.train : t.rest, aim && i === 0 ? k : 1 - Math.exp(-dt * 1.2));
      t.cradle.rotation.x += ((aim ? g.elev : 0) - t.cradle.rotation.x) * k;
      this.recoil[i] = Math.max(0, this.recoil[i] - dt * 2.2);
      t.barrels.position.z = 0.45 * this.recoil[i] ** 2;
    });
    const trained = Math.abs(g.mountTrain) > 1 * DEG;
    this.model.mounts.forEach((m) => turn(m.swing, trained ? -g.mountTrain : m.rest, 1 - Math.exp(-dt * 4)));

    const t = g.target;
    this.target.visible = !!t;
    if (t) {
      this.target.position.set(t.x - s.x, -t.sinking * 0.55, t.z - s.z);
      this.target.rotation.set(0, -t.course, Math.min(0.9, t.sinking * 0.11), 'YXZ');
    }
    this.shells.forEach((o, i) => {
      const sh = g.shells[i];
      o.visible = !!sh;
      if (sh) o.position.set(sh.p.x - s.x, sh.p.y, sh.p.z - s.z);
    });
    this.wakeTimer += dt;
    const drop = this.wakeTimer > 0.3;
    if (drop) this.wakeTimer = 0;
    let n = 0;
    for (const tp of g.torpedoes) {
      if (tp.delay > 0 || n >= this.fish.length) continue;
      const o = this.fish[n++];
      o.visible = true;
      o.position.set(tp.x - s.x, -0.1, tp.z - s.z);
      o.rotation.y = -tp.az;
      // 酸素魚雷の航跡は薄いが、追えるように少し残す
      if (drop) this.wake.add(0xe8f2f4, 7, [1.5, 4], [0.5, 1.2], new THREE.Vector3(), 0.45).sea = { x: tp.x, z: tp.z, y: 0.25 };
    }
    for (; n < this.fish.length; n++) this.fish[n].visible = false;
    this.near.update(dt, s);
    this.far.update(dt, s);
    this.wake.update(dt, s);
  }
}
