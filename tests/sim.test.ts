import { describe, expect, it } from 'vitest';
import { DEG, KNOT, SHIP } from '../src/sim/constants';
import { CaptainAI, headingKana, HelmsmanAI } from '../src/sim/crew';
import { SPEED_ORDERS, speedOrder } from '../src/sim/orders';
import { angleDiff, createShipState, rpmForSpeed, stepShip } from '../src/sim/shipDynamics';
import { SEA_STATES, ShipMotion, WaveField } from '../src/sim/waves';

const DT = 1 / 60;
const run = (s: ReturnType<typeof createShipState>, sec: number, each?: () => void) => {
  for (let i = 0; i < sec / DT; i++) { each?.(); stepShip(s, DT); }
};

describe('推進', () => {
  it('35ノットの回転数が資料の 380rpm になる', () => {
    expect(rpmForSpeed(35)).toBeGreaterThan(376);
    expect(rpmForSpeed(35)).toBeLessThan(384);
  });
  it('号令の回転数は速い順に増える', () => {
    const r = SPEED_ORDERS.map((o) => o.rpm);
    expect([...r].sort((a, b) => a - b)).toEqual(r);
  });
  it('停止から原速までは分単位、全速までは数分かかる', () => {
    const s = createShipState(0);
    s.rpmOrderPort = s.rpmOrderStbd = speedOrder('standard').rpm;
    let t = 0;
    while (s.u < 11 * KNOT && t < 900) { stepShip(s, DT); t += DT; }
    console.log('0→11kn', t.toFixed(0), 's');
    expect(t).toBeGreaterThan(45);
    expect(t).toBeLessThan(240);
    s.rpmOrderPort = s.rpmOrderStbd = 380;
    while (s.u < 33 * KNOT && t < 1800) { stepShip(s, DT); t += DT; }
    console.log('→33kn', t.toFixed(0), 's');
    expect(t).toBeLessThan(900);
  });
  it('全速から後進一杯で止まる', () => {
    const s = createShipState(30);
    s.rpmOrderPort = s.rpmOrderStbd = speedOrder('astern_full').rpm;
    let t = 0;
    while (s.u > 0 && t < 900) { stepShip(s, DT); t += DT; }
    console.log('30kn crash stop', t.toFixed(0), 's', (-s.z).toFixed(0), 'm');
    expect(-s.z).toBeGreaterThan(300);
    expect(-s.z).toBeLessThan(1500);
  });
});

describe('旋回', () => {
  it('舵一杯の旋回径と速力低下が目安に収まる', () => {
    const s = createShipState(30);
    s.rudderOrder = SHIP.rudderMax;
    let minX = 0, maxX = 0;
    run(s, 300, () => { minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); });
    console.log('turn dia', (maxX - minX).toFixed(0), 'm speed', (s.u / KNOT).toFixed(1));
    expect(maxX - minX).toBeGreaterThan(550);
    expect(maxX - minX).toBeLessThan(950);
    expect(s.u / KNOT).toBeGreaterThan(18);
    expect(s.u / KNOT).toBeLessThan(26);
  });
  it('面舵で右へ、取舵で左へ回る', () => {
    const a = createShipState(12); a.rudderOrder = 15 * DEG; run(a, 30);
    expect(a.x).toBeGreaterThan(0); expect(a.r).toBeGreaterThan(0);
    const b = createShipState(12); b.rudderOrder = -15 * DEG; run(b, 30);
    expect(b.r).toBeLessThan(0);
  });
});

describe('乗組員', () => {
  it('操舵員は宜候で針路を保つ', () => {
    for (const kn of [6, 12, 30]) {
      const s = createShipState(kn);
      const h = new HelmsmanAI();
      s.r = 0.01;
      h.give({ kind: 'steady', heading: 20 * DEG });
      run(s, 240, () => h.step(s, DT, () => {}));
      expect(Math.abs(angleDiff(s.heading, 20 * DEG)) / DEG).toBeLessThan(1);
    }
  });
  it('AI の艦長の号令どおりに操舵すると目標の針路で落ち着く', () => {
    const s = createShipState(12);
    let seed = 7;
    const cap = new CaptainAI(() => ((seed = (seed * 16807) % 2147483647) / 2147483647));
    const helm = new HelmsmanAI();
    let tel = speedOrder('standard');
    cap.takeOver(s, tel, helm.order);
    let steady = 0, repeats = 0;
    run(s, 1500, () => {
      cap.step(s, tel, DT, {
        helm: (o, rep) => { if (rep) repeats++; helm.give(o); if (o.kind === 'steady' && !rep) { steady++; expect(Math.abs(angleDiff(o.heading, s.heading)) / DEG).toBeLessThan(12); } },
        speed: (o) => { tel = o; s.rpmOrderPort = s.rpmOrderStbd = o.rpm; },
      });
      helm.step(s, DT, () => {});
    });
    console.log('turns', steady, 'repeats', repeats);
    expect(steady).toBeGreaterThan(5);
    expect(repeats).toBeLessThan(6);
  });
  it('針路の読み', () => expect(headingKana(105)).toBe('ひとまるご'));
});

describe('揺れ', () => {
  it('荒れるほど大きく、転覆しない', () => {
    const peaks = SEA_STATES.map((sea) => {
      const f = new WaveField(sea, 300);
      const m = new ShipMotion();
      const s = createShipState(12);
      let r = 0, p = 0, h = 0;
      run(s, 400, () => {
        f.time += DT; m.step(f, s, DT);
        r = Math.max(r, Math.abs(m.roll)); p = Math.max(p, Math.abs(m.pitch)); h = Math.max(h, Math.abs(m.heave));
      });
      console.log(sea.name, 'roll', (r / DEG).toFixed(1), 'pitch', (p / DEG).toFixed(1), 'heave', h.toFixed(2));
      return r / DEG;
    });
    expect(peaks[0]).toBeLessThan(3);
    expect(peaks[3]).toBeGreaterThan(peaks[1]);
    expect(peaks[3]).toBeLessThan(35);
  });
});
