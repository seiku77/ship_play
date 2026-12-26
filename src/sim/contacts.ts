import { DEG } from './constants';
import type { Speech } from './crew';
import type { ShipState } from './shipDynamics';

/** 見張りで見つけるもの。訓練の航海なので敵はいない */
export type ContactKind = 'buoy' | 'boat' | 'wreck';
export const CONTACT_NAMES: Record<ContactKind, string> = { buoy: '浮標', boat: '漁船', wreck: '漂流物' };

export interface Contact {
  id: number;
  kind: ContactKind;
  /** 海上の位置。ShipState と同じ座標 */
  x: number;
  z: number;
  reported: boolean;
}

export const contactRange = (s: ShipState, c: Contact) => Math.hypot(c.x - s.x, c.z - s.z);
/** 艦首を 0 とする方位 [度]。右舷が正 */
export function relativeBearing(s: ShipState, c: Contact): number {
  const abs = Math.atan2(c.x - s.x, -(c.z - s.z));
  return ((((abs - s.heading) / DEG + 540) % 360) + 360) % 360 - 180;
}

/** 報告は 10 度と 500m の刻みで読み上げる */
export function reportSpeech(kind: ContactKind, bearing: number, range: number): Speech {
  const b = Math.min(180, Math.round(Math.abs(bearing) / 10) * 10);
  const r = Math.max(500, Math.min(4000, Math.round(range / 500) * 500));
  const side = b === 0 ? '正面' : `${bearing > 0 ? '右' : '左'}${b}度`;
  return {
    who: 'lookout',
    text: `${side}、${CONTACT_NAMES[kind]}見ゆ。距離${r}`,
    voice: [...(b === 0 ? ['shomen'] : [bearing > 0 ? 'migi' : 'hidari', `b${b}`]), `see_${kind}`, `r${r}`],
  };
}

export class Contacts {
  readonly list: Contact[] = [];
  private wait = 6;
  private next = 1;

  constructor(private rnd: () => number = Math.random) {}

  spawn(s: ShipState, bearing = (this.rnd() * 2 - 1) * 100, range = 1100 + this.rnd() * 1100): Contact {
    const a = s.heading + bearing * DEG;
    const kinds: ContactKind[] = ['buoy', 'boat', 'wreck'];
    const c = { id: this.next++, kind: kinds[Math.floor(this.rnd() * 3) % 3], x: s.x + Math.sin(a) * range, z: s.z - Math.cos(a) * range, reported: false };
    this.list.push(c);
    return c;
  }

  /** 未報告が無くなればしばらくして次を出し、遠ざかったものは消す */
  step(s: ShipState, dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = contactRange(s, this.list[i]);
      if (d > 3500 || (this.list[i].reported && d > 2500 && Math.abs(relativeBearing(s, this.list[i])) > 100)) this.list.splice(i, 1);
    }
    if (this.list.some((c) => !c.reported)) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 30 + this.rnd() * 45;
    this.spawn(s);
    if (this.list.length > 4) this.list.shift();
  }
}
