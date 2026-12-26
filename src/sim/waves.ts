import { DEG, G, SHIP } from './constants';
import type { ShipState } from './shipDynamics';

/** 描画（GLSL）と揺れの計算で共有する波。ゲルストナー波の重ね合わせ */
export interface Wave {
  /** 進む向きの単位ベクトル（x = 東、z = 南） */
  dx: number;
  dz: number;
  k: number; // 波数
  omega: number;
  amp: number;
  steep: number;
  phase: number;
}

export const WAVE_COUNT = 8;

export interface SeaState {
  name: string;
  /** 有義波高 [m] */
  height: number;
  /** 主なうねりの波長 [m] */
  length: number;
  wind: number; // m/s
  cloud: number; // 0..1
  haze: number; // 0..1
}

export const SEA_STATES: SeaState[] = [
  { name: '凪', height: 0.25, length: 45, wind: 2, cloud: 0.15, haze: 0.15 },
  { name: '並', height: 1.0, length: 70, wind: 7, cloud: 0.4, haze: 0.25 },
  { name: 'やや荒れ', height: 2.4, length: 105, wind: 12, cloud: 0.7, haze: 0.45 },
  { name: '時化', height: 4.5, length: 150, wind: 19, cloud: 0.98, haze: 0.8 },
];

// 乱数は固定。端末間で同じ海になる
const SPREAD = [0, 24, -31, 12, -52, 47, -14, 68];
const LEN = [1, 0.72, 0.55, 0.41, 0.3, 0.21, 0.15, 0.1];
const REL = [1, 0.72, 0.55, 0.42, 0.32, 0.23, 0.17, 0.12];
const PHASE = [0.3, 2.1, 4.4, 1.2, 5.7, 3.3, 0.9, 2.8];

export class WaveField {
  waves: Wave[] = [];
  time = 0;

  constructor(sea: SeaState = SEA_STATES[1], windFromDeg = 300) {
    this.set(sea, windFromDeg);
  }

  set(sea: SeaState, windFromDeg: number): void {
    // Σ a²/2 = (Hs/4)²
    const sum = REL.reduce((t, a) => t + (a * a) / 2, 0);
    const scale = sea.height / 4 / Math.sqrt(sum);
    const toward = (windFromDeg + 180) * DEG;
    this.waves = REL.map((rel, i) => {
      const dir = toward + SPREAD[i] * DEG;
      const k = (2 * Math.PI) / (sea.length * LEN[i]);
      const amp = rel * scale;
      return {
        dx: Math.sin(dir), dz: -Math.cos(dir), k, omega: Math.sqrt(G * k), amp,
        steep: Math.min(0.7, 0.8 / (k * amp * WAVE_COUNT + 1e-6)), phase: PHASE[i],
      };
    });
  }

  /** 静止座標での水面の高さ。水平変位は無視した近似 */
  height(x: number, z: number): number {
    let y = 0;
    for (const w of this.waves) {
      y += w.amp * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * this.time + w.phase);
    }
    return y;
  }
}

/** 波と旋回による船体の揺れ。上下・横・縦の3つを固有周期を持つ振動として解く */
export class ShipMotion {
  heave = 0;
  /** 右舷が下がる向きが正 [rad] */
  roll = 0;
  /** 船首が上がる向きが正 [rad] */
  pitch = 0;
  private vh = 0;
  private vr = 0;
  private vp = 0;

  step(field: WaveField, s: ShipState, dt: number): void {
    const sh = Math.sin(s.heading);
    const ch = Math.cos(s.heading);
    // 船体に沿った7断面で水面を平均する。短い波は船体の長さで打ち消される
    let sumH = 0;
    let sumP = 0;
    let sumI = 0;
    let sumR = 0;
    const n = 7;
    const half = SHIP.lengthWaterline * 0.45;
    const b = SHIP.beam * 0.42;
    for (let i = 0; i < n; i++) {
      const l = (i / (n - 1)) * 2 - 1;
      const w = 1 - 0.45 * l * l;
      const f = l * half;
      const cx = s.x + sh * f;
      const cz = s.z - ch * f;
      const right = field.height(cx + ch * b, cz + sh * b);
      const left = field.height(cx - ch * b, cz - sh * b);
      const h = (right + left) / 2;
      sumH += (w * h) / n;
      sumP += w * h * f;
      sumI += w * f * f;
      sumR += (left - right) / (2 * b) / n;
    }
    // 旋回による外側への傾斜。遠心加速度に比例 [推]
    const heel = -(s.u * s.r) / G * 0.95;
    const wr = (2 * Math.PI) / SHIP.rollPeriod;
    const wp = (2 * Math.PI) / SHIP.pitchPeriod;
    const wh = wp * 1.05;
    this.vr += ((sumR * 0.9 + heel - this.roll) * wr * wr - 2 * 0.1 * wr * this.vr) * dt;
    this.vp += ((sumP / sumI - this.pitch) * wp * wp - 2 * 0.35 * wp * this.vp) * dt;
    this.vh += ((sumH - this.heave) * wh * wh - 2 * 0.4 * wh * this.vh) * dt;
    this.roll += this.vr * dt;
    this.pitch += this.vp * dt;
    this.heave += this.vh * dt;
  }
}
