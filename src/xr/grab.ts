import * as THREE from 'three';
import { DEG, SHIP, WHEEL_TURNS_TO_MAX } from '../sim/constants';
import { TELEGRAPH_STEP, telegraphAngle } from '../render/instruments';
import { SPEED_ORDERS } from '../sim/orders';
import type { HandState } from './hands';

/** 手でつかめる部品 */
export interface Grabbable {
  /** p からつかめる距離なら、その遠さを返す */
  reach(p: THREE.Vector3): number | null;
  /** マウスの光線を、部品を動かす面へ写す */
  project(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null;
  start(h: HandState): void;
  move(h: HandState): boolean; // false で手が外れる
  end(h: HandState): void;
}

export const WHEEL_RATIO = (WHEEL_TURNS_TO_MAX * Math.PI * 2) / SHIP.rudderMax;

export class WheelGrab implements Grabbable {
  private last = new Map<number, number>();
  private local = new THREE.Vector3();
  private plane = new THREE.Plane();
  private clickAt = 0;
  /** 舵輪の角度。右回し（面舵）が正 */
  angle = 0;

  constructor(
    private obj: THREE.Object3D, private radius: number, private onClick: () => void,
    private min = -SHIP.rudderMax * WHEEL_RATIO, private max = SHIP.rudderMax * WHEEL_RATIO,
  ) {}

  get held(): boolean {
    return this.last.size > 0;
  }
  private toLocal(p: THREE.Vector3): THREE.Vector3 {
    return this.local.copy(p).sub(this.obj.position);
  }
  private polar(p: THREE.Vector3): number {
    const l = this.toLocal(p);
    return Math.atan2(l.x, l.y);
  }
  reach(p: THREE.Vector3): number | null {
    const l = this.toLocal(p);
    const r = Math.hypot(l.x, l.y);
    // 輪だけでなく、外へ出た把手も握れる
    const dr = r < this.radius ? this.radius - r : Math.max(0, r - this.radius - 0.13);
    const d = Math.hypot(dr, l.z);
    return d < 0.11 ? d : null;
  }
  project(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
    this.plane.set(new THREE.Vector3(0, 0, 1), -this.obj.position.z);
    return ray.intersectPlane(this.plane, out);
  }
  start(h: HandState): void {
    this.last.set(h.id, this.polar(h.grip));
    this.onClick();
  }
  move(h: HandState): boolean {
    const l = this.toLocal(h.grip);
    const r = Math.hypot(l.x, l.y);
    if (!h.virtual && (Math.abs(l.z) > 0.26 || r > this.radius + 0.38 || r < 0.08)) return false;
    const a = Math.atan2(l.x, l.y);
    let d = a - this.last.get(h.id)!;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    this.last.set(h.id, a);
    // 両手で握っているときは平均の動きにする
    this.angle = THREE.MathUtils.clamp(this.angle + d / this.last.size, this.min, this.max);
    const notch = Math.round(this.angle / (15 * DEG));
    if (notch !== this.clickAt) {
      this.clickAt = notch;
      this.onClick();
    }
    return true;
  }
  end(h: HandState): void {
    this.last.delete(h.id);
  }
}

export class LeverGrab implements Grabbable {
  index: number;
  held = false;
  private inv = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private n = new THREE.Vector3();

  constructor(private obj: THREE.Object3D, start: number, private onChange: (i: number) => void) {
    this.index = start;
  }
  private local(p: THREE.Vector3): THREE.Vector3 {
    this.obj.parent!.updateWorldMatrix(true, false);
    return this.p.copy(p).applyMatrix4(this.inv.copy(this.obj.parent!.matrixWorld).invert());
  }
  reach(p: THREE.Vector3): number | null {
    const l = this.local(p);
    const a = telegraphAngle(this.index);
    const d = Math.hypot(l.x - Math.sin(a) * 0.185, l.y - Math.cos(a) * 0.185, l.z - 0.06);
    return d < 0.1 ? d : null;
  }
  project(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
    this.obj.parent!.updateWorldMatrix(true, false);
    const m = this.obj.parent!.matrixWorld;
    this.n.setFromMatrixColumn(m, 2).normalize();
    this.p.setFromMatrixPosition(m).addScaledVector(this.n, 0.06);
    return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(this.n, this.p), out);
  }
  start(): void {
    this.held = true;
  }
  move(h: HandState): boolean {
    const l = this.local(h.grip);
    if (!h.virtual && (Math.abs(l.z) > 0.25 || Math.hypot(l.x, l.y) > 0.42)) return false;
    if (Math.hypot(l.x, l.y) < 0.05) return true;
    // 目盛りの範囲は下側に切れ目があるので、いまの位置に近い側の角度で読む
    let a = Math.atan2(l.x, l.y);
    const now = telegraphAngle(this.index);
    while (a - now > Math.PI) a -= 2 * Math.PI;
    while (a - now < -Math.PI) a += 2 * Math.PI;
    const f = (a - telegraphAngle(0)) / TELEGRAPH_STEP;
    // 段の境目で行き来しないよう、0.62 段ずれてから移る
    if (Math.abs(f - this.index) > 0.62) {
      const i = THREE.MathUtils.clamp(Math.round(f), 0, SPEED_ORDERS.length - 1);
      if (i !== this.index) {
        this.index = i;
        this.onChange(i);
      }
    }
    return true;
  }
  end(): void {
    this.held = false;
  }
}

/** 手すりと梯子。握った手の動きの逆向きに体を動かす */
export class RailGrab implements Grabbable {
  private at = new Map<number, THREE.Vector3>();
  private seg = new THREE.Line3();
  private c = new THREE.Vector3();

  constructor(
    private lines: [THREE.Vector3, THREE.Vector3][], private radius: number,
    private pull: (delta: THREE.Vector3) => void, private release: () => void,
  ) {}
  reach(p: THREE.Vector3): number | null {
    let best = Infinity;
    for (const [a, b] of this.lines) {
      this.seg.set(a, b).closestPointToPoint(p, true, this.c);
      best = Math.min(best, this.c.distanceTo(p));
    }
    return best < this.radius ? best + 0.03 : null; // 舵輪などと重なったら譲る
  }
  project(): null {
    return null; // マウスでは使わない
  }
  start(h: HandState): void {
    this.at.clear(); // 後から握った手だけが体を引く
    this.at.set(h.id, h.grip.clone());
  }
  move(h: HandState): boolean {
    const p = this.at.get(h.id);
    if (!p) return true;
    // 体を動かすと手の位置も動くので、基準点は艦に対して固定したままでよい
    this.pull(this.c.copy(p).sub(h.grip));
    return true;
  }
  end(h: HandState): void {
    this.at.delete(h.id);
    if (!this.at.size) this.release();
  }
}

/** 双眼望遠鏡の旋回と俯仰。後ろの把手を左右上下に動かすと、筒の先は反対へ向く */
export class BinocularGrab implements Grabbable {
  yaw: number;
  pitch = 0;
  private last = new Map<number, { a: number; y: number }>();
  private plane = new THREE.Plane();
  private c = new THREE.Vector3();

  constructor(private pivot: THREE.Vector3, private rest: number, private onGrab: () => void) {
    this.yaw = rest;
  }
  get held(): boolean {
    return this.last.size > 0;
  }
  /** 覗く位置（接眼部のすぐ後ろ） */
  eyepiece(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.yaw) * 0.3, 0.12, Math.cos(this.yaw) * 0.3).add(this.pivot);
  }
  reach(p: THREE.Vector3): number | null {
    this.c.set(Math.sin(this.yaw) * 0.16, -0.03, Math.cos(this.yaw) * 0.16).add(this.pivot);
    const d = this.c.distanceTo(p);
    return d < 0.24 ? d * 0.5 : null;
  }
  project(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
    this.plane.set(new THREE.Vector3(0, 1, 0), -this.pivot.y);
    return ray.intersectPlane(this.plane, out);
  }
  private polar(p: THREE.Vector3) {
    return { a: Math.atan2(p.x - this.pivot.x, p.z - this.pivot.z), y: p.y };
  }
  start(h: HandState): void {
    this.last.clear(); // 後から握った手が動かす
    this.last.set(h.id, this.polar(h.grip));
    this.onGrab();
  }
  move(h: HandState): boolean {
    const from = this.last.get(h.id);
    if (!from) return true;
    if (!h.virtual && h.grip.distanceTo(this.pivot) > 0.9) return false;
    const now = this.polar(h.grip);
    if (Math.hypot(h.grip.x - this.pivot.x, h.grip.z - this.pivot.z) > 0.08) {
      let d = now.a - from.a;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      this.yaw = THREE.MathUtils.clamp(this.yaw + d * 0.7, this.rest - 1.75, this.rest + 1.75);
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch - (now.y - from.y) * 0.5, -0.12, 0.3);
    this.last.set(h.id, now);
    return true;
  }
  end(h: HandState): void {
    this.last.delete(h.id);
  }
}

/** 噴燃器のコック。握るたびに開け閉めする */
export class CockGrab implements Grabbable {
  constructor(private pos: THREE.Vector3, private onToggle: () => void) {}
  reach(p: THREE.Vector3): number | null {
    const d = this.pos.distanceTo(p);
    return d < 0.14 ? d : null;
  }
  project(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
    return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -this.pos.z), out);
  }
  start(): void {
    this.onToggle();
  }
  move(): boolean {
    return true;
  }
  end(): void {}
}

/** 手に持って運ぶもの。離した場所を知らせて、元の台へ戻る */
export class CarryGrab implements Grabbable {
  held = false;
  private plane = new THREE.Plane();

  constructor(
    private obj: THREE.Object3D, private home: THREE.Vector3, private dropY: number,
    private canTake: () => boolean, private onDrop: (at: THREE.Vector3) => void,
  ) {
    obj.position.copy(home);
  }
  reach(p: THREE.Vector3): number | null {
    const d = this.home.distanceTo(p);
    return d < 0.22 && this.canTake() ? d : null;
  }
  project(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
    this.plane.set(new THREE.Vector3(0, 1, 0), -(this.held ? this.dropY : this.home.y));
    return ray.intersectPlane(this.plane, out);
  }
  start(h: HandState): void {
    this.held = true;
    this.obj.position.copy(h.grip);
  }
  move(h: HandState): boolean {
    this.obj.position.copy(h.grip);
    return true;
  }
  end(): void {
    this.held = false;
    this.onDrop(this.obj.position);
    this.obj.position.copy(this.home);
  }
}
