/**
 * 缶と主機。噴燃器の本数と送風で蒸気圧が決まり、操縦弁の開きと蒸気圧で回転数が決まる。
 * 3 基の缶は同じ操作に合わせる。数値は遊べる速さに合わせた推定。
 */
import { SHIP } from './constants';
import { SPEED_ORDERS } from './orders';
import { createShipState, type ShipState } from './shipDynamics';

export const BURNERS = 8;
export const RATED_PRESSURE = 30; // kg/cm² [確]
export const SAFETY_PRESSURE = 32.5;
export const ASTERN_RPM = 250;
/** 弁を全開にするまでに AI が回す速さ [全開/秒] */
const VALVE_RATE = 0.12;
/** 噴燃器 8 本で、全力の消費より少し多い蒸気を作る */
const SUPPLY = 1.1;

export type Side = 0 | 1;
export interface Valve { ahead: number; astern: number }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const pressureFactor = (p: number) => Math.sqrt(clamp(p / RATED_PRESSURE, 0.3, 1.02));

/** 回転数に見合う蒸気の消費。全速で 1。補機の分を含む */
export function steamDemand(rpmPort: number, rpmStbd: number): number {
  const shaft = (r: number) => (Math.min(SHIP.maxRpm, Math.abs(r)) / SHIP.maxRpm) ** 2.2;
  return 0.08 + 0.92 * ((shaft(rpmPort) + shaft(rpmStbd)) / 2);
}
export const burnersFor = (demand: number) => clamp(Math.round((demand / SUPPLY) * BURNERS), 1, BURNERS);

/** その回転数を出す弁の開き */
export function valveFor(rpm: number, pressure: number): Valve {
  const v = clamp(Math.abs(rpm) / ((rpm >= 0 ? SHIP.maxRpm : ASTERN_RPM) * pressureFactor(pressure)), 0, 1);
  return rpm >= 0 ? { ahead: v, astern: 0 } : { ahead: 0, astern: v };
}

export class Machinery {
  readonly valves: [Valve, Valve];
  readonly burners: boolean[];
  /** 送風機の調整。0〜1 */
  fan: number;
  pressure = RATED_PRESSURE;
  /** 火炉が実際に出している熱。噴燃器の操作より遅れる */
  fire: number;
  /** 煙の色。正は黒煙（空気が足りない）、負は白煙（空気が多すぎる） */
  smoke = 0;
  /** 安全弁が蒸気を吹いている */
  blowing = false;
  private manStoker = 0;

  constructor(s: ShipState = createShipState(12)) {
    this.valves = [valveFor(s.rpmOrderPort, RATED_PRESSURE), valveFor(s.rpmOrderStbd, RATED_PRESSURE)];
    const n = burnersFor(steamDemand(s.rpmPort, s.rpmStbd));
    this.burners = Array.from({ length: BURNERS }, (_, i) => i < n);
    this.fan = n / BURNERS;
    this.fire = (n / BURNERS) * SUPPLY;
  }

  get lit(): number {
    return this.burners.filter(Boolean).length;
  }
  /** いまの蒸気と弁で出る回転数。後進が負 */
  rpm(side: Side): number {
    const v = this.valves[side];
    return (v.ahead * SHIP.maxRpm - v.astern * ASTERN_RPM) * pressureFactor(this.pressure);
  }

  /** AI の機関科員。号令の回転数になるまで弁を回す */
  runEngine(order: [number, number], dt: number): void {
    order.forEach((i, side) => {
      const want = valveFor(SPEED_ORDERS[i].rpm, this.pressure);
      const v = this.valves[side];
      const d = VALVE_RATE * dt;
      // 反対の弁を閉め切ってから開ける
      for (const k of ['ahead', 'astern'] as const) {
        const other = k === 'ahead' ? v.astern : v.ahead;
        const target = other > 0.001 && want[k] > 0 ? 0 : want[k];
        v[k] += clamp(target - v[k], -d, d);
      }
    });
  }

  /** AI の缶員。号令の速力に先回りして噴燃器を増減し、送風を合わせる */
  runBoiler(order: [number, number], ship: ShipState, dt: number): void {
    this.fan += clamp(this.lit / BURNERS - this.fan, -0.25 * dt, 0.25 * dt);
    this.manStoker -= dt;
    if (this.manStoker > 0) return;
    this.manStoker = 2.5;
    const now = steamDemand(ship.rpmPort, ship.rpmStbd);
    const next = steamDemand(SPEED_ORDERS[order[0]].rpm, SPEED_ORDERS[order[1]].rpm);
    const want = burnersFor(Math.max(now, next) + (RATED_PRESSURE - this.pressure) * 0.04);
    if (want > this.lit) this.burners[this.burners.indexOf(false)] = true;
    else if (want < this.lit) this.burners[this.burners.lastIndexOf(true)] = false;
  }

  step(dt: number, ship: ShipState): void {
    const load = this.lit / BURNERS;
    const air = this.fan - load;
    this.smoke = air < -0.1 ? Math.min(1, (-air - 0.1) * 3) : air > 0.22 ? -Math.min(1, (air - 0.22) * 3) : 0;
    const efficiency = 1 - Math.min(0.35, Math.abs(this.smoke) * 0.35);
    this.fire += (load * SUPPLY * efficiency - this.fire) * (1 - Math.exp(-dt / 5));
    const demand = steamDemand(ship.rpmPort, ship.rpmStbd);
    // 余れば圧が上がり、足りなければ下がる。定格から離れるほど戻る力が働く（下がる側は弱い）
    const back = this.pressure > RATED_PRESSURE ? 0.02 : 0.008;
    this.pressure += ((this.fire - demand) * 0.8 - (this.pressure - RATED_PRESSURE) * back) * dt;
    this.blowing = this.pressure >= SAFETY_PRESSURE - (this.blowing ? 0.8 : 0);
    if (this.blowing) this.pressure -= 0.25 * dt;
    this.pressure = clamp(this.pressure, 14, SAFETY_PRESSURE + 0.3);
    ship.rpmOrderPort = this.rpm(0);
    ship.rpmOrderStbd = this.rpm(1);
  }
}
