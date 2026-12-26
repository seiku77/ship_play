import layout from '../public/models/layout.json';
import voiceJson from '../public/voice/voice.json';
import { describe, expect, it } from 'vitest';
import { contactRange, Contacts, relativeBearing, reportSpeech } from '../src/sim/contacts';
import { DEG } from '../src/sim/constants';
import { floorAt, floorHeight, type Floor } from '../src/sim/floors';
import { createShipState } from '../src/sim/shipDynamics';

const floors = layout.floors as unknown as Floor[];
const voice = voiceJson as unknown as Record<string, [number, number]>;

describe('甲板', () => {
  it('艦首から艦尾まで床がつながっている', () => {
    // 0.25m 刻みの格子を、梯子を使わずに歩いて塗りつぶす
    const reach = (x0: number, z0: number) => {
      const start = floorAt(floors, x0, z0, floorHeight(floors.find((f) => f.name === '上甲板')!, z0));
      const seen = new Set<string>();
      let lo = Infinity, hi = -Infinity;
      const queue = [{ x: x0, z: z0, y: start!.y }];
      while (queue.length) {
        const p = queue.pop()!;
        const key = `${Math.round(p.x * 4)},${Math.round(p.z * 4)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        lo = Math.min(lo, p.z);
        hi = Math.max(hi, p.z);
        for (const [dx, dz] of [[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) {
          const f = floorAt(floors, p.x + dx, p.z + dz, p.y);
          if (f) queue.push({ x: p.x + dx, z: p.z + dz, y: f.y });
        }
      }
      return [lo, hi];
    };
    const [lo, hi] = reach(4.5, -13.5);
    expect(lo).toBeLessThan(-13);
    expect(hi).toBeGreaterThan(56);
  });
  it('梯子の上下はどれも床の上にある', () => {
    for (const d of layout.ladders) {
      for (const p of [d.bottom, d.top]) {
        expect(floorAt(floors, p[0], p[2], p[1], 0.1), JSON.stringify(p)).not.toBeNull();
      }
    }
  });
  it('持ち場は床の上にある', () => {
    for (const s of Object.values<{ pos: number[] }>(layout.stations)) {
      expect(floorAt(floors, s.pos[0], s.pos[2], s.pos[1], 0.1)).not.toBeNull();
    }
  });
});

describe('見張り', () => {
  it('方位は艦首が 0、右舷が正', () => {
    const s = createShipState(0);
    s.heading = 90 * DEG;
    const c = new Contacts(() => 0.5).spawn(s, 30, 1500);
    expect(relativeBearing(s, c)).toBeCloseTo(30);
    expect(contactRange(s, c)).toBeCloseTo(1500);
  });
  it('未報告は一度に一つ', () => {
    const s = createShipState(12);
    const c = new Contacts();
    for (let i = 0; i < 600; i++) c.step(s, 1);
    expect(c.list.filter((x) => !x.reported).length).toBeLessThanOrEqual(1);
  });
  it('どの報告も音声がそろっている', () => {
    for (const kind of ['buoy', 'boat', 'wreck'] as const) {
      for (let b = -180; b <= 180; b += 5) {
        for (const r of [200, 1500, 3000, 5000]) {
          for (const k of reportSpeech(kind, b, r).voice) expect(voice[k], k).toBeDefined();
        }
      }
    }
  });
});
