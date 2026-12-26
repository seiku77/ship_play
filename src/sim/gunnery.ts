/**
 * 主砲と魚雷。海の座標は ShipState と同じ（x = 東、z = 南、y = 上）。
 * 方位盤が目標の先を読んで旋回角と仰角を示し、弾着を見て直す。
 */
import { DEG, G } from './constants';
import type { ShipState } from './shipDynamics';

export const MUZZLE_VELOCITY = 910; // m/s [推]
/** 空気抵抗の係数 [1/m]。減速度 = k v^2 [推] */
const DRAG = 1.2e-4;
export const TARGET_LENGTH = 30;
export const TARGET_HEIGHT = 5;
export const HITS_TO_SINK = 5;
export const TORPEDO_SPEED = 24.7; // 48ノット [推]
export const TORPEDO_RANGE = 5000;
export const RELOAD_SECONDS = 180; // 次発装填 [推]
/** 砲身の長さと俯仰軸の位置（砲塔の原点から） */
export const TRUNNION = { y: 1.42, z: 1.6, length: 5.7, spread: 0.62 };

export interface Vec { x: number; y: number; z: number }
export interface Mount { y: number; z: number }
export interface Target { x: number; z: number; course: number; speed: number; hits: number; sinking: number }
export interface Shell { p: Vec; v: Vec; salvo: number }
export interface Torpedo { x: number; z: number; az: number; run: number; salvo: number; delay: number; mount: number }
export interface Gun { shell: boolean; charge: boolean; loaded: boolean; timer: number }
export interface Solution { train: number; elev: number; range: number }

export type GunEvent =
  | { type: 'fire'; muzzles: { turret: number; side: number }[] }
  | { type: 'splash'; x: number; z: number }
  | { type: 'hit'; x: number; y: number; z: number; torpedo: boolean }
  | { type: 'spot'; range: -1 | 0 | 1; side: -1 | 0 | 1; hit: boolean }
  | { type: 'sunk' }
  | { type: 'launch'; x: number; z: number; mount: number }
  | { type: 'torpedo_miss' }
  | { type: 'loaded' }
  | { type: 'reloaded' };

export const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const approach = (from: number, to: number, max: number) => from + clamp(wrapPi(to - from), -max, max);

/** 仰角 elev で高さ h から撃ったときの着水距離と飛行時間 */
export function fall(elev: number, h: number): { range: number; time: number } {
  let x = 0, y = h, vx = MUZZLE_VELOCITY * Math.cos(elev), vy = MUZZLE_VELOCITY * Math.sin(elev), t = 0;
  const dt = 0.02;
  while (y > 0 && t < 60) {
    const k = DRAG * Math.hypot(vx, vy);
    vx -= vx * k * dt;
    vy -= (vy * k + G) * dt;
    x += vx * dt;
    y += vy * dt;
    t += dt;
  }
  return { range: x, time: t };
}
export function elevationFor(range: number, h: number): { elev: number; time: number } {
  let lo = -2 * DEG, hi = 20 * DEG;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (fall(mid, h).range > range) hi = mid;
    else lo = mid;
  }
  return { elev: lo, time: fall(lo, h).time };
}

/** 艦の座標（艦首が -z）の水平位置を海の座標へ */
export function toSea(s: ShipState, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(s.heading), n = Math.sin(s.heading);
  return { x: s.x + x * c - z * n, z: s.z + x * n + z * c };
}
/** 艦首を 0、右回りを正とする方位 */
export const bearingOf = (s: ShipState, x: number, z: number) => wrapPi(Math.atan2(x - s.x, -(z - s.z)) - s.heading);
export const rangeOf = (s: ShipState, x: number, z: number) => Math.hypot(x - s.x, z - s.z);

/** 砲塔ごとに撃てる向き。前の砲は後ろへ、後ろの砲は前へ向けられない */
export function inArc(turret: number, train: number): boolean {
  const b = Math.abs(wrapPi(train));
  return turret === 0 ? b <= 145 * DEG : b >= 35 * DEG;
}
export const mountInArc = (train: number) => {
  const b = Math.abs(wrapPi(train));
  return b >= 40 * DEG && b <= 140 * DEG;
};

export class Gunnery {
  /** 撃ち方始め */
  open = false;
  /** 魚雷の発射を命じられている */
  torpedoOrder = false;
  /** 発射管を舷側へ向けている */
  torpedoReady = false;
  target: Target | null = null;
  train = 0;
  elev = 0.5 * DEG;
  mountTrain = 0;
  readonly guns: Gun[] = [0, 1].map(() => ({ shell: false, charge: false, loaded: true, timer: 0 }));
  /** 後ろの砲塔の装填が終わるまでの時間 */
  private aft = [0, 0];
  readonly mounts = [0, 1].map(() => ({ tubes: 4, spare: 4, reload: 0 }));
  readonly shells: Shell[] = [];
  readonly torpedoes: Torpedo[] = [];
  solution: Solution | null = null;
  torpedoSolution: number | null = null;
  private error = { range: 0, train: 0 };
  private salvo = 0;
  private spotted = new Set<number>();
  private hitSalvos = new Set<number>();
  private events: GunEvent[] = [];
  private wait = 0;
  private cache = { range: -1, elev: 0, time: 0 };

  constructor(
    private turrets: Mount[] = [{ y: 5.85, z: -38.5 }, { y: 5.0, z: 34.2 }, { y: 3.0, z: 43.8 }],
    private tubes: Mount[] = [{ y: 3.5, z: -1.9 }, { y: 3.0, z: 19.2 }],
    private rnd: () => number = Math.random,
  ) {}

  private jitter(a: number): number {
    return (this.rnd() * 2 - 1) * a;
  }

  spawnTarget(s: ShipState, bearing = (this.rnd() < 0.5 ? -1 : 1) * (60 + this.rnd() * 50) * DEG, range = 1900 + this.rnd() * 1300): Target {
    const az = s.heading + bearing;
    // 曳航される布の的。こちらに面を向けて横へ進む
    this.target = {
      x: s.x + Math.sin(az) * range, z: s.z - Math.cos(az) * range, course: az + Math.PI / 2,
      speed: 2 + this.rnd() * 2, hits: 0, sinking: 0,
    };
    this.error = { range: (this.rnd() < 0.5 ? -1 : 1) * (340 + this.rnd() * 220), train: this.jitter(1.2 * DEG) };
    this.solution = null;
    return this.target;
  }

  /** 砲弾と魚雷を補充して、的を出し直す */
  reset(s: ShipState): void {
    this.mounts.forEach((m) => { m.tubes = 4; m.spare = 4; m.reload = 0; });
    this.shells.length = this.torpedoes.length = 0;
    this.spawnTarget(s);
  }

  private get engaged(): boolean {
    return this.open || this.torpedoOrder || this.torpedoReady;
  }

  // --- 装填 ---

  /** 装填台に弾丸か装薬を置く。置けたら true */
  put(i: number, kind: 'shell' | 'charge'): boolean {
    const g = this.guns[i];
    if (g.loaded || g[kind] || (kind === 'charge' && !g.shell)) return false;
    g[kind] = true;
    return true;
  }
  /** 装填レバー。弾丸と装薬がそろっていれば込める */
  ram(i: number): boolean {
    const g = this.guns[i];
    if (g.loaded || !g.shell || !g.charge) return false;
    g.loaded = true;
    g.shell = g.charge = false;
    if (this.guns.every((x) => x.loaded)) this.events.push({ type: 'loaded' });
    return true;
  }

  // --- 射撃 ---

  private muzzle(s: ShipState, turret: number, side: number, range: number): { p: Vec; dir: Vec } {
    const t = this.turrets[turret];
    // 砲塔ごとの高さの差は仰角で直す
    const elev = this.elev + (this.turrets[0].y - t.y) / range;
    const az = s.heading + this.train;
    const along = TRUNNION.z + TRUNNION.length * Math.cos(elev); // 俯仰軸は旋回軸より前
    const lat = side * TRUNNION.spread;
    const base = toSea(s, 0, t.z);
    const dir = { x: Math.sin(az) * Math.cos(elev), y: Math.sin(elev), z: -Math.cos(az) * Math.cos(elev) };
    return {
      p: {
        x: base.x + Math.sin(az) * along + Math.cos(az) * lat,
        y: t.y + TRUNNION.y + TRUNNION.length * Math.sin(elev),
        z: base.z - Math.cos(az) * along + Math.sin(az) * lat,
      },
      dir,
    };
  }

  /** 装填の済んだ砲をいっせいに撃つ */
  fire(s: ShipState): boolean {
    const muzzles: { turret: number; side: number }[] = [];
    if (inArc(0, this.train)) this.guns.forEach((g, i) => { if (g.loaded) { muzzles.push({ turret: 0, side: i ? 1 : -1 }); g.loaded = false; g.timer = 0; } });
    this.aft.forEach((t, k) => {
      if (t > 0 || !inArc(k + 1, this.train)) return;
      muzzles.push({ turret: k + 1, side: -1 }, { turret: k + 1, side: 1 });
      this.aft[k] = 6;
    });
    if (!muzzles.length) return false;
    this.salvo++;
    const range = Math.max(400, fall(this.elev, this.turrets[0].y + TRUNNION.y).range);
    for (const m of muzzles) {
      const { p, dir } = this.muzzle(s, m.turret, m.side, range);
      const v = MUZZLE_VELOCITY * (1 + this.jitter(0.0025));
      this.shells.push({ p, v: { x: (dir.x + this.jitter(0.0008)) * v, y: (dir.y + this.jitter(0.0008)) * v, z: (dir.z + this.jitter(0.0008)) * v }, salvo: this.salvo });
    }
    this.events.push({ type: 'fire', muzzles });
    return true;
  }

  private velocity(t: Target): { x: number; z: number } {
    return { x: Math.sin(t.course) * t.speed, z: -Math.cos(t.course) * t.speed };
  }

  private direct(s: ShipState): void {
    const t = this.target;
    if (!t || t.sinking) {
      this.solution = null;
      this.torpedoSolution = null;
      return;
    }
    const v = this.velocity(t);
    const gun = toSea(s, 0, this.turrets[0].z);
    const h = this.turrets[0].y + TRUNNION.y;
    let time = this.cache.time;
    const x = t.x + v.x * time, z = t.z + v.z * time;
    const range = Math.hypot(x - gun.x, z - gun.z);
    const set = range + this.error.range - TRUNNION.length - TRUNNION.z;
    if (Math.abs(set - this.cache.range) > 8) this.cache = { range: set, ...elevationFor(set, h) };
    time = this.cache.time;
    this.solution = { train: wrapPi(Math.atan2(x - gun.x, -(z - gun.z)) - s.heading + this.error.train), elev: this.cache.elev, range: Math.round(range) };

    // 魚雷: 目標と出会う向き。 |P + V t - O| = 速さ × t を解く
    const o = toSea(s, 0, this.tubes[0].z);
    const px = t.x - o.x, pz = t.z - o.z;
    const a = v.x * v.x + v.z * v.z - TORPEDO_SPEED ** 2;
    const b = 2 * (px * v.x + pz * v.z);
    const c = px * px + pz * pz;
    const tt = (-b - Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
    this.torpedoSolution = wrapPi(Math.atan2(px + v.x * tt, -(pz + v.z * tt)) - s.heading);
  }

  // --- 魚雷 ---

  /** 舷側へ向いていて魚雷があれば、順に射ち出す */
  launch(s: ShipState): boolean {
    if (!mountInArc(this.mountTrain) || !this.mounts.some((m) => m.tubes)) return false;
    this.salvo++;
    let n = 0;
    this.mounts.forEach((m, k) => {
      for (let i = 0; i < m.tubes; i++) {
        this.torpedoes.push({ x: 0, z: 0, az: s.heading + this.mountTrain + (i - 1.5) * 0.6 * DEG, run: 0, salvo: this.salvo, delay: 0.8 * n++ + 0.01, mount: k });
      }
      m.tubes = 0;
      if (m.spare) m.reload = RELOAD_SECONDS;
    });
    this.torpedoOrder = false;
    return true;
  }

  // --- 毎ステップ ---

  /** auto は AI が受け持つ持ち場 */
  step(s: ShipState, dt: number, auto: { gun: boolean; load: boolean; torpedo: boolean }): GunEvent[] {
    this.stepTarget(s, dt);
    this.direct(s);
    if (auto.load) {
      for (const g of this.guns) {
        if (g.loaded) continue;
        g.timer += dt;
        if (g.timer > 3) g.shell = true;
        if (g.timer > 4.5) g.charge = true;
        if (g.timer > 5.5) this.ram(this.guns.indexOf(g));
      }
    }
    this.aft = this.aft.map((t) => Math.max(0, t - dt));

    const sol = this.solution;
    if (auto.gun && sol && this.open) {
      this.train = approach(this.train, sol.train, 14 * DEG * dt);
      this.elev = approach(this.elev, sol.elev, 3 * DEG * dt);
      const aligned = Math.abs(wrapPi(this.train - sol.train)) < 0.3 * DEG && Math.abs(this.elev - sol.elev) < 0.05 * DEG;
      // 本人が装弾手のときは、込め終わるのを待って撃つ
      if (aligned && this.guns.every((g) => g.loaded)) this.fire(s);
    } else if (auto.gun && !this.open) {
      this.train = approach(this.train, 0, 14 * DEG * dt);
      this.elev = approach(this.elev, 0.5 * DEG, 3 * DEG * dt);
    }
    if (auto.torpedo && this.torpedoSolution !== null && this.torpedoOrder) {
      this.mountTrain = approach(this.mountTrain, this.torpedoSolution, 8 * DEG * dt);
      if (Math.abs(wrapPi(this.mountTrain - this.torpedoSolution)) < 0.3 * DEG) this.launch(s);
    } else if (auto.torpedo && !this.torpedoOrder && !this.torpedoReady) {
      this.mountTrain = approach(this.mountTrain, 0, 8 * DEG * dt);
    }

    this.stepShells(s, dt);
    this.stepTorpedoes(s, dt);
    for (const m of this.mounts) {
      if (m.reload <= 0) continue;
      m.reload -= dt;
      if (m.reload <= 0) {
        m.tubes = Math.min(4, m.spare);
        m.spare -= m.tubes;
        this.events.push({ type: 'reloaded' });
      }
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  private stepTarget(s: ShipState, dt: number): void {
    const t = this.target;
    if (!t) {
      if (!this.engaged) return;
      this.wait -= dt;
      if (this.wait <= 0) this.spawnTarget(s);
      return;
    }
    const v = this.velocity(t);
    t.x += v.x * dt;
    t.z += v.z * dt;
    if (t.sinking) t.sinking += dt;
    if (t.sinking > 14 || rangeOf(s, t.x, t.z) > 6000) {
      this.target = null;
      this.wait = 20;
    }
  }

  /** 目標の面を横切ったら、その点を返す */
  private cross(p0: Vec, p1: Vec): Vec | null {
    const t = this.target;
    if (!t || t.sinking) return null;
    const ax = Math.sin(t.course), az = -Math.cos(t.course);
    const nx = -az, nz = ax;
    const d0 = (p0.x - t.x) * nx + (p0.z - t.z) * nz;
    const d1 = (p1.x - t.x) * nx + (p1.z - t.z) * nz;
    if (d0 === d1 || d0 * d1 > 0) return null;
    const f = d0 / (d0 - d1);
    const q = { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f, z: p0.z + (p1.z - p0.z) * f };
    const u = (q.x - t.x) * ax + (q.z - t.z) * az;
    return Math.abs(u) <= TARGET_LENGTH / 2 && q.y <= TARGET_HEIGHT && q.y >= -0.5 ? q : null;
  }

  private damage(n: number): void {
    const t = this.target!;
    t.hits += n;
    if (t.hits >= HITS_TO_SINK && !t.sinking) {
      t.sinking = 0.001;
      this.events.push({ type: 'sunk' });
    }
  }

  /** 弾着を一斉射ごとに一度だけ知らせ、方位盤を直す */
  private spot(s: ShipState, salvo: number, x: number, z: number, hit: boolean): void {
    const t = this.target;
    if (this.spotted.has(salvo) || !t) return;
    this.spotted.add(salvo);
    const dr = rangeOf(s, x, z) - rangeOf(s, t.x, t.z);
    const db = wrapPi(bearingOf(s, x, z) - bearingOf(s, t.x, t.z));
    const range = hit || Math.abs(dr) < 40 ? 0 : dr > 0 ? 1 : -1;
    const side = hit || Math.abs(db) < 0.35 * DEG ? 0 : db > 0 ? 1 : -1;
    this.events.push({ type: 'spot', range, side, hit });
    this.error.range *= 0.35;
    this.error.train *= 0.35;
    this.cache.range = -1;
  }

  private stepShells(s: ShipState, dt: number): void {
    const sub = Math.ceil(dt / 0.02);
    const h = dt / sub;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      for (let k = 0; k < sub; k++) {
        const p0 = { ...sh.p };
        const drag = DRAG * Math.hypot(sh.v.x, sh.v.y, sh.v.z);
        sh.v.x -= sh.v.x * drag * h;
        sh.v.y -= (sh.v.y * drag + G) * h;
        sh.v.z -= sh.v.z * drag * h;
        sh.p.x += sh.v.x * h;
        sh.p.y += sh.v.y * h;
        sh.p.z += sh.v.z * h;
        const q = this.cross(p0, sh.p);
        if (q) {
          this.events.push({ type: 'hit', ...q, torpedo: false });
          this.spot(s, sh.salvo, q.x, q.z, true);
          this.hitSalvos.add(sh.salvo);
          this.damage(1);
          this.shells.splice(i, 1);
          break;
        }
        if (sh.p.y <= 0) {
          this.events.push({ type: 'splash', x: sh.p.x, z: sh.p.z });
          if (!this.hitSalvos.has(sh.salvo)) this.spot(s, sh.salvo, sh.p.x, sh.p.z, false);
          this.shells.splice(i, 1);
          break;
        }
      }
    }
  }

  private stepTorpedoes(s: ShipState, dt: number): void {
    for (let i = this.torpedoes.length - 1; i >= 0; i--) {
      const tp = this.torpedoes[i];
      if (tp.delay > 0) {
        tp.delay -= dt;
        if (tp.delay > 0) continue;
        const o = toSea(s, 0, this.tubes[tp.mount].z);
        tp.x = o.x + Math.sin(tp.az) * 7;
        tp.z = o.z - Math.cos(tp.az) * 7;
        this.events.push({ type: 'launch', x: tp.x, z: tp.z, mount: tp.mount });
        continue;
      }
      const p0 = { x: tp.x, y: 0, z: tp.z };
      tp.x += Math.sin(tp.az) * TORPEDO_SPEED * dt;
      tp.z -= Math.cos(tp.az) * TORPEDO_SPEED * dt;
      tp.run += TORPEDO_SPEED * dt;
      const q = this.cross(p0, { x: tp.x, y: 0, z: tp.z });
      if (q) {
        this.events.push({ type: 'hit', ...q, torpedo: true });
        this.hitSalvos.add(tp.salvo);
        this.damage(HITS_TO_SINK);
        this.torpedoes.splice(i, 1);
      } else if (tp.run > TORPEDO_RANGE) {
        this.torpedoes.splice(i, 1);
        if (!this.hitSalvos.has(tp.salvo) && !this.torpedoes.some((x) => x.salvo === tp.salvo)) this.events.push({ type: 'torpedo_miss' });
      }
    }
  }
}
