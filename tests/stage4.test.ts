import { describe, expect, it } from 'vitest';
import layout from '../public/models/layout.json';
import voiceJson from '../public/voice/voice.json';
import type { ShipAudio } from '../src/audio/audio';
import { BridgeCrew } from '../src/bridgeCrew';
import { floorAt, type Floor } from '../src/sim/floors';
import { LeverGrab, WheelGrab } from '../src/xr/grab';
import * as THREE from 'three';
import { DEG } from '../src/sim/constants';
import { elevationFor, fall, type GunEvent, Gunnery, inArc, mountInArc, wrapPi } from '../src/sim/gunnery';
import { createShipState, stepShip } from '../src/sim/shipDynamics';

const DT = 1 / 60;
const AUTO = { gun: true, load: true, torpedo: true };
function seeded() {
  let seed = 11;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}
function run(g: Gunnery, s: ReturnType<typeof createShipState>, sec: number, auto = AUTO, until?: (e: GunEvent) => boolean) {
  const events: GunEvent[] = [];
  for (let i = 0; i < sec / DT; i++) {
    stepShip(s, DT);
    const out = g.step(s, DT, auto);
    events.push(...out);
    if (until && out.some(until)) break;
  }
  return events;
}

describe('弾道', () => {
  it('仰角を解くと、その距離に落ちる', () => {
    for (const r of [1200, 2500, 4000]) {
      const e = elevationFor(r, 7.3);
      expect(Math.abs(fall(e.elev, 7.3).range - r)).toBeLessThan(10);
      expect(e.time).toBeGreaterThan(1);
      expect(e.time).toBeLessThan(8);
    }
  });
  it('遠いほど仰角が大きい', () => expect(elevationFor(4000, 7).elev).toBeGreaterThan(elevationFor(2000, 7).elev));
});

describe('射撃', () => {
  it('AI は弾着を直しながら的を沈める', () => {
    const s = createShipState(12);
    const g = new Gunnery(undefined, undefined, seeded());
    g.open = true;
    const events = run(g, s, 240, AUTO, (e) => e.type === 'sunk');
    const salvos = events.filter((e) => e.type === 'fire').length;
    const spots = events.filter((e) => e.type === 'spot');
    console.log('salvos', salvos, spots.map((e) => e.type === 'spot' && `${e.range}${e.hit ? '!' : ''}`).join(' '));
    expect(events.some((e) => e.type === 'sunk')).toBe(true);
    expect(salvos).toBeLessThan(20);
  });
  it('撃ち方始めの前は撃たない', () => {
    const s = createShipState(12);
    const g = new Gunnery(undefined, undefined, seeded());
    g.spawnTarget(s);
    expect(run(g, s, 30).some((e) => e.type === 'fire')).toBe(false);
  });
  it('装弾手は弾丸、装薬、レバーの順に込める', () => {
    const g = new Gunnery();
    const s = createShipState(0);
    g.spawnTarget(s, 90 * DEG);
    g.fire(s);
    expect(g.guns.some((x) => x.loaded)).toBe(false);
    expect(g.put(0, 'charge')).toBe(false);
    expect(g.ram(0)).toBe(false);
    expect(g.put(0, 'shell')).toBe(true);
    expect(g.put(0, 'charge')).toBe(true);
    expect(g.ram(0)).toBe(true);
    expect(g.guns[0].loaded).toBe(true);
  });
  it('向けられない砲塔は撃たない', () => {
    expect(inArc(0, 180 * DEG)).toBe(false);
    expect(inArc(1, 0)).toBe(false);
    expect(inArc(1, 90 * DEG) && inArc(0, -90 * DEG)).toBe(true);
    const g = new Gunnery();
    g.train = 180 * DEG;
    g.fire(createShipState(0));
    expect(g.shells.length).toBe(4);
    expect(g.guns.every((x) => x.loaded)).toBe(true);
  });
  it('撃った弾は狙った向きへ飛ぶ', () => {
    const s = createShipState(0);
    s.heading = 90 * DEG;
    const g = new Gunnery();
    g.train = 90 * DEG;
    g.elev = elevationFor(2000, 7.3).elev;
    g.fire(s);
    const splash = run(g, s, 10, { gun: false, load: false, torpedo: false }).filter((e) => e.type === 'splash');
    expect(splash.length).toBe(6);
    for (const e of splash) if (e.type === 'splash') {
      // 艦首が東を向いて右舷を撃つので、南へ落ちる
      expect(e.z - s.z).toBeGreaterThan(1900);
      expect(e.z - s.z).toBeLessThan(2150);
      expect(Math.abs(e.x - s.x)).toBeLessThan(80);
    }
  });
});

describe('魚雷', () => {
  it('AI は舷側へ向けて射ち、的に当てる', () => {
    const s = createShipState(12);
    const g = new Gunnery(undefined, undefined, seeded());
    g.spawnTarget(s, 85 * DEG, 1800);
    g.torpedoOrder = true;
    const events = run(g, s, 200, AUTO, (e) => e.type === 'sunk');
    expect(events.filter((e) => e.type === 'launch').length).toBe(8);
    expect(events.some((e) => e.type === 'hit' && e.torpedo)).toBe(true);
  });
  it('艦首や艦尾の方向へは射てず、射ったら次発装填を待つ', () => {
    const s = createShipState(0);
    const g = new Gunnery();
    g.mountTrain = 0;
    expect(mountInArc(g.mountTrain) || g.launch(s)).toBe(false);
    g.mountTrain = -90 * DEG;
    expect(g.launch(s)).toBe(true);
    expect(g.launch(s)).toBe(false);
    const events = run(g, s, 185);
    expect(events.some((e) => e.type === 'reloaded')).toBe(true);
    expect(g.mounts[0]).toMatchObject({ tubes: 4, spare: 0 });
    // 命令が無ければ、発射管は元の向きへ戻る
    expect(Math.abs(wrapPi(g.mountTrain))).toBeLessThan(1e-6);
  });
});

/** 声の代わりに、言ったことを記録する */
function makeCrew() {
  const said: string[] = [];
  const audio = { say: (x: { text: string; voice: string[] }) => {
    said.push(x.text);
    for (const v of x.voice) expect((voiceJson as Record<string, unknown>)[v], v).toBeDefined();
    return 0;
  }, bell: () => {} } as unknown as ShipAudio;
  const crew = new BridgeCrew(audio);
  const o = new THREE.Object3D();
  crew.bind(new WheelGrab(o, 0.5, () => {}), [new LeverGrab(o, 6, () => {}), new LeverGrab(o, 6, () => {})]);
  const run = (sec: number) => { for (let i = 0; i < sec / DT; i++) crew.step(DT); };
  return { crew, said, run };
}

describe('砲雷撃の号令', () => {
  it('砲の持ち場に憑依すると AI の艦長が撃ち方を命じ、戻ると止める', () => {
    const { crew, said, run } = makeCrew();
    crew.possess('loader');
    run(5);
    expect(crew.gunnery.open).toBe(true);
    expect(said.some((t) => t.endsWith('砲戦、撃ち方始め'))).toBe(true);
    expect(crew.guide).toMatch(/装填|弾丸/);
    crew.possess('captain');
    run(3);
    expect(crew.gunnery.open).toBe(false);
    expect(said).toContain('撃ち方やめ');
  });
  it('装弾手が込めるまで、AI の砲手は撃たない', () => {
    const { crew, run } = makeCrew();
    crew.possess('loader');
    let fired = 0;
    crew.onGun = (e) => { if (e.type === 'fire') fired++; };
    run(60);
    expect(fired).toBe(1);
    for (const i of [0, 1]) {
      expect(crew.gunnery.put(i, 'shell') && crew.gunnery.put(i, 'charge') && crew.gunnery.ram(i)).toBe(true);
    }
    run(8);
    expect(fired).toBe(2);
  });
  it('艦長の号令だけで的を沈められる', () => {
    const { crew, said, run } = makeCrew();
    crew.orderGun(true);
    run(150);
    expect(said).toContain('標的、撃沈');
  });
  it('魚雷員に憑依すると、手引きの順に撃てる', () => {
    const { crew, run } = makeCrew();
    crew.possess('torpedo');
    run(1);
    expect(crew.guide).toMatch(/発射管を/);
    crew.gunnery.mountTrain = crew.gunnery.torpedoSolution!;
    expect(crew.guide).toMatch(/照準よし|舷側/);
  });
});

describe('砲塔と発射指揮台', () => {
  const floors = layout.floors as unknown as Floor[];
  it('持ち場と扉の内外が床の上にある', () => {
    for (const k of ['gunner', 'loader', 'torpedo'] as const) {
      const p = layout.stations[k].pos;
      expect(floorAt(floors, p[0], p[2], p[1], 0.05)?.floor.name, k).toBe(k === 'torpedo' ? '上甲板' : '1番砲塔');
    }
    const door = layout.ladders.find((d) => 'door' in d)!;
    expect(floorAt(floors, door.top[0], door.top[2], door.top[1], 0.05)?.floor.name).toBe('1番砲塔');
    expect(floorAt(floors, door.bottom[0], door.bottom[2], door.bottom[1], 0.05)?.floor.name).toBe('船首楼甲板');
  });
});
