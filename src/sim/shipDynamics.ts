import { DEG, KNOT, SHIP } from './constants';

const RHO = 1025;
const ADDED_MASS_X = 1.05;
/** 推力係数 KT(J) = KT0 * (1 - J / J0) の直線近似 */
const J0 = (SHIP.propPitch / SHIP.propDiameter) * 1.045;
const WAKE = 0.03;
const THRUST_DEDUCTION = 0.05;

const D = SHIP.propDiameter;
const U_MAX = SHIP.maxSpeedKn * KNOT;

/** 抵抗 R = k * u^2.25。全速で推力とつり合うよう KT0 と合わせて決める */
const RESIST_EXP = 2.25;
/** 全速時の有効馬力。軸馬力 52,000 馬力（735.5W）に推進効率 0.62 を掛ける */
const RESIST_AT_MAX = (52000 * 735.5 * 0.62) / U_MAX;
const RESIST_K = RESIST_AT_MAX / U_MAX ** RESIST_EXP;

const KT0 = (() => {
  const n = SHIP.maxRpm / 60;
  const j = (U_MAX * (1 - WAKE)) / (n * D);
  const thrustPerShaft = RESIST_AT_MAX / (1 - THRUST_DEDUCTION) / SHIP.shafts;
  return thrustPerShaft / (RHO * n * n * D ** 4) / (1 - j / J0);
})();

/** 1軸の正味推力 [N]。後進回転では翼の効率が落ちる */
export function shaftThrust(rpm: number, u: number): number {
  const n = rpm / 60;
  const va = u * (1 - WAKE);
  // T = ρ D^4 KT0 (n|n| - |n| va / (D J0))。停止中の軸は遊転による抵抗だけ残す
  let t = RHO * D ** 4 * KT0 * (n * Math.abs(n) - (Math.abs(n) * va) / (D * J0));
  if (n < 0) t *= 0.7;
  t -= RHO * 0.12 * D * D * va * Math.abs(va) * Math.max(0, 1 - Math.abs(n) / 1.0);
  return t * (1 - THRUST_DEDUCTION);
}

export function hullResistance(u: number): number {
  return Math.sign(u) * RESIST_K * Math.abs(u) ** RESIST_EXP;
}

/** 直進で速力 kn を保つ回転数 */
export function rpmForSpeed(kn: number): number {
  if (kn === 0) return 0;
  const sign = Math.sign(kn);
  const u = kn * KNOT;
  let lo = 0;
  let hi = 450;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const net = 2 * shaftThrust(sign * mid, u) - hullResistance(u);
    if (net * sign > 0) hi = mid;
    else lo = mid;
  }
  return sign * Math.round((lo + hi) / 2);
}

/** 旋回定数（無次元）。舵一杯の定常旋回径が SHIP.tacticalDiameter になる値 */
const L = SHIP.lengthWaterline;
const K_TURN = L / (SHIP.tacticalDiameter / 2) / SHIP.rudderMax;
const T_TURN = 1.3;
/** 旋回中の抵抗増加（斜航と舵の抵抗）。舵一杯で速力が約7〜8割へ落ちるよう合わせた値 [推] */
const TURN_DRAG = 3.2;

export interface ShipState {
  /** 位置 [m]。x = 東、z = 南（Three.js の -Z を北とする） */
  x: number;
  z: number;
  /** 針路 [rad]。北 0、時計回り */
  heading: number;
  /** 前後方向の対水速力 [m/s] */
  u: number;
  /** 横方向の速力 [m/s]。右が正 */
  v: number;
  /** 回頭角速度 [rad/s]。右回頭が正 */
  r: number;
  /** 実際の舵角 [rad]。面舵（右）が正 */
  rudder: number;
  /** 舵輪が指示している舵角 [rad] */
  rudderOrder: number;
  rpmPort: number;
  rpmStbd: number;
  rpmOrderPort: number;
  rpmOrderStbd: number;
}

export function createShipState(kn = 0): ShipState {
  const rpm = rpmForSpeed(kn);
  return {
    x: 0, z: 0, heading: 0, u: kn * KNOT, v: 0, r: 0,
    rudder: 0, rudderOrder: 0,
    rpmPort: rpm, rpmStbd: rpm, rpmOrderPort: rpm, rpmOrderStbd: rpm,
  };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** 回転数の変化。低速域は速く、高速域は缶の追従に合わせて遅い [推] */
function slewRpm(rpm: number, target: number, dt: number): number {
  const a = Math.abs(rpm);
  const rising = Math.abs(target) > a && Math.sign(target) === Math.sign(rpm || target);
  const rate = rising ? (a < 150 ? 3.0 : a < 260 ? 1.5 : 0.7) : 4.5;
  return rpm + clamp(target - rpm, -rate * dt, rate * dt);
}

export function stepShip(s: ShipState, dt: number): void {
  s.rudderOrder = clamp(s.rudderOrder, -SHIP.rudderMax, SHIP.rudderMax);
  s.rudder += clamp(s.rudderOrder - s.rudder, -SHIP.rudderRate * dt, SHIP.rudderRate * dt);
  s.rpmPort = slewRpm(s.rpmPort, s.rpmOrderPort, dt);
  s.rpmStbd = slewRpm(s.rpmStbd, s.rpmOrderStbd, dt);

  const tp = shaftThrust(s.rpmPort, s.u);
  const ts = shaftThrust(s.rpmStbd, s.u);
  const m = SHIP.mass * ADDED_MASS_X;
  const turnDrag = TURN_DRAG * SHIP.mass * Math.abs(s.r * s.r) * L * 0.5 * Math.sign(s.u);
  s.u += ((tp + ts - hullResistance(s.u) - turnDrag) / m) * dt;

  // 一次遅れの回頭（野本モデル）。前進回転中は後流が舵に当たり、低速でも少し効く
  const slip = Math.max(0, ((s.rpmPort + s.rpmStbd) / 120) * SHIP.propPitch - Math.max(0, s.u));
  const uEff = s.u + 0.25 * slip;
  const uAbs = Math.max(Math.abs(uEff), 0.8);
  // 左右の軸の推力差による回頭（軸間隔を約 4.6m とする [推]）
  const diffYaw = ((tp - ts) * 2.3) / (SHIP.mass * L * L * 0.0625 * 1.8);
  const tau = (T_TURN * L) / uAbs;
  const rTarget = (K_TURN * s.rudder * uEff * (s.u < -0.3 ? 0.6 : 1)) / L;
  s.r += ((rTarget - s.r) / tau + diffYaw) * dt;

  // 旋回中は船尾が外へ流れる。転心は船体中央から約 0.3L 前方
  const vTarget = -0.3 * L * s.r * clamp(Math.abs(s.u) / 3, 0, 1);
  s.v += ((vTarget - s.v) / 6) * dt;

  s.heading = wrap2pi(s.heading + s.r * dt);
  const sh = Math.sin(s.heading);
  const ch = Math.cos(s.heading);
  s.x += (s.u * sh + s.v * ch) * dt;
  s.z += (-s.u * ch + s.v * sh) * dt;
}

export function wrap2pi(a: number): number {
  const t = a % (Math.PI * 2);
  return t < 0 ? t + Math.PI * 2 : t;
}
/** -π〜π に直した角度差 a - b */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export const headingDeg = (rad: number) => Math.round(rad / DEG) % 360;
