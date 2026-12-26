import { describe, expect, it } from 'vitest';
import layout from '../public/models/layout.json';
import voiceJson from '../public/voice/voice.json';
import { floorAt, type Floor } from '../src/sim/floors';
import { BURNERS, burnersFor, Machinery, RATED_PRESSURE, steamDemand } from '../src/sim/machinery';
import { SPEED_ORDERS, speedOrder } from '../src/sim/orders';
import { createShipState, stepShip } from '../src/sim/shipDynamics';

const DT = 1 / 20;
const index = (id: string) => SPEED_ORDERS.indexOf(speedOrder(id));
function run(m: Machinery, s: ReturnType<typeof createShipState>, order: number, sec: number, auto = { engine: true, boiler: true }) {
  const o: [number, number] = [order, order];
  let low = m.pressure;
  for (let t = 0; t < sec; t += DT) {
    if (auto.engine) m.runEngine(o, DT);
    if (auto.boiler) m.runBoiler(o, s, DT);
    m.step(DT, s);
    stepShip(s, DT);
    low = Math.min(low, m.pressure);
  }
  return low;
}

describe('缶と主機', () => {
  it('どの速力でも AI が蒸気圧と回転数を保つ', () => {
    for (const o of SPEED_ORDERS) {
      const s = createShipState(12);
      const m = new Machinery(s);
      const i = SPEED_ORDERS.indexOf(o);
      run(m, s, i, 500);
      expect(m.pressure, o.label).toBeGreaterThan(26);
      expect(Math.abs(s.rpmPort - o.rpm), o.label).toBeLessThan(12);
      expect(m.smoke, o.label).toBe(0);
    }
  });
  it('急な増速でも AI の缶員は大きく圧を落とさない', () => {
    const s = createShipState(12);
    const m = new Machinery(s);
    const low = run(m, s, index('flank'), 300);
    console.log('lowest pressure', low.toFixed(1));
    expect(low).toBeGreaterThan(22);
  });
  it('噴燃器を増やさずに弁を開けると、蒸気が下がって回転が伸びない', () => {
    const s = createShipState(12);
    const m = new Machinery(s);
    run(m, s, index('battle5'), 120, { engine: true, boiler: false });
    expect(m.pressure).toBeLessThan(RATED_PRESSURE - 5);
    expect(s.rpmPort).toBeLessThan(speedOrder('battle5').rpm - 20);
  });
  it('送風が足りなければ黒煙、多すぎれば白煙', () => {
    const s = createShipState(12);
    const m = new Machinery(s);
    m.burners.fill(true);
    m.step(DT, s);
    expect(m.smoke).toBeGreaterThan(0);
    m.burners.fill(false, 1);
    m.fan = 1;
    m.step(DT, s);
    expect(m.smoke).toBeLessThan(0);
  });
  it('焚きすぎると安全弁が吹く', () => {
    const s = createShipState(0);
    const m = new Machinery(s);
    m.burners.fill(true);
    m.fan = 1;
    run(m, s, index('stop'), 120, { engine: true, boiler: false });
    expect(m.blowing || m.pressure > 30).toBe(true);
    expect(m.pressure).toBeLessThanOrEqual(33);
  });
  it('必要な本数は速いほど多い', () => {
    const n = ['standard', 'battle1', 'battle3', 'full'].map((i) => burnersFor(steamDemand(speedOrder(i).rpm, speedOrder(i).rpm)));
    expect(n).toEqual([...n].sort((a, b) => a - b));
    expect(n[3]).toBeGreaterThanOrEqual(BURNERS - 1);
    console.log('burners', n.join(' '), 'full rpm', speedOrder('full').rpm);
  });
});

describe('缶室と機関室', () => {
  const floors = layout.floors as unknown as Floor[];
  it('操縦台から歩いてタービンの前まで行ける', () => {
    const y = -2.2;
    const seen = new Set<string>();
    const queue = [[0, 80]];
    let minZ = Infinity;
    while (queue.length) {
      const [i, j] = queue.pop()!;
      if (seen.has(`${i},${j}`)) continue;
      seen.add(`${i},${j}`);
      const x = i / 4, z = j / 4 + 0.2;
      if (!floorAt(floors, x, z, y, 0.1)) continue;
      minZ = Math.min(minZ, z);
      queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
    }
    expect(minZ).toBeLessThan(14);
  });
  it('注意の声がそろっている', () => {
    for (const k of ['steam_low', 'smoke_black', 'safety', 'no_reply', 'rpm_wrong']) expect((voiceJson as Record<string, unknown>)[k], k).toBeDefined();
  });
});
