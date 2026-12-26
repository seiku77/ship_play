import { DEG, KNOT } from './constants';
import { type HelmOrder, SPEED_ORDERS, type SpeedOrder, speedOrder } from './orders';
import { angleDiff, type ShipState } from './shipDynamics';

export type RoleId = 'captain' | 'helmsman' | 'telegraph' | 'lookout' | 'engine' | 'boiler' | 'gunner' | 'loader' | 'torpedo';
export interface Role {
  id: RoleId;
  name: string;
  note: string;
}
export const ROLES: Role[] = [
  { id: 'captain', name: '艦長', note: '羅針艦橋で針路と速力を決め、号令を出す' },
  { id: 'helmsman', name: '操舵員', note: '操舵室で舵輪を回し、号令どおりに舵を取る' },
  { id: 'telegraph', name: '速力通信員', note: '速力通信器を動かし、機関室へ速力を伝える' },
  { id: 'lookout', name: '見張員', note: '双眼望遠鏡で海を見張り、見つけたものを報告する' },
  { id: 'engine', name: '機関科員', note: '機関室で応答器と操縦弁を扱い、主機の回転を合わせる' },
  { id: 'boiler', name: '缶員', note: '缶室で噴燃器と送風を加減し、蒸気を保つ' },
  { id: 'gunner', name: '砲手', note: '1番砲塔で旋回と仰角の針を合わせ、撃つ' },
  { id: 'loader', name: '装弾手', note: '1番砲塔で弾丸と装薬を込める' },
  { id: 'torpedo', name: '魚雷員', note: '1番発射管を舷側へ向け、魚雷を発射する' },
];

/** 乗組員の発話。画面では字幕、音声では voice の連結で鳴らす */
export interface Speech {
  who: RoleId;
  text: string;
  voice: string[];
}
type Say = (s: Speech) => void;

const DIGIT = ['まる', 'ひと', 'ふた', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
export function headingVoice(deg: number): string[] {
  const d = ((Math.round(deg) % 360) + 360) % 360;
  return String(d).padStart(3, '0').split('').map((c) => `d${c}`);
}
export function headingKana(deg: number): string {
  return headingVoice(deg).map((v) => DIGIT[Number(v[1])]).join('');
}
export const heading3 = (deg: number) => String(((Math.round(deg) % 360) + 360) % 360).padStart(3, '0');

/** 操舵員の AI。舵輪を人の速さで回して号令に従う */
export class HelmsmanAI {
  order: HelmOrder = { kind: 'steady', heading: 0 };
  /** 復唱して手を動かすまでの遅れ [s] */
  private delay = 0;
  private reported = true;

  give(order: HelmOrder): void {
    this.order = order;
    this.delay = 1.6;
    this.reported = order.kind === 'steady';
  }

  wantedRudder(s: ShipState): number {
    if (this.order.kind === 'rudder') return this.order.angle;
    if (this.order.kind === 'midships') return 0;
    const err = angleDiff(this.order.heading, s.heading);
    const uAbs = Math.max(2, Math.abs(s.u));
    // 速いほど舵が効くので、当てる量を減らす
    const gain = Math.min(2.2, 14 / uAbs);
    const lead = 9;
    const want = gain * (err - s.r * lead) * (s.u < -0.5 ? -1 : 1);
    return Math.max(-20 * DEG, Math.min(20 * DEG, want));
  }

  step(s: ShipState, dt: number, say: Say): void {
    if (this.delay > 0) {
      this.delay -= dt;
      return;
    }
    const want = this.wantedRudder(s);
    const rate = 6 * DEG * dt;
    s.rudderOrder += Math.max(-rate, Math.min(rate, want - s.rudderOrder));
    if (!this.reported && Math.abs(s.rudder - want) < 0.5 * DEG) {
      this.reported = true;
      say(helmDone(this.order));
    }
  }
}

export function helmOrderSpeech(order: HelmOrder, who: RoleId): Speech {
  if (order.kind === 'midships') return { who, text: '戻せ', voice: ['modose'] };
  if (order.kind === 'steady') {
    const deg = Math.round(order.heading / DEG);
    return { who, text: `宜候 ${heading3(deg)}度`, voice: ['yosoro', ...headingVoice(deg), 'do'] };
  }
  const deg = Math.round(order.angle / DEG);
  const side = deg > 0 ? '面舵' : '取舵';
  const key = deg > 0 ? 'omokaji' : 'torikaji';
  const a = Math.abs(deg);
  if (a >= 30) return { who, text: `${side}一杯`, voice: [`${key}_ippai`] };
  if (a === 5) return { who, text: `${side}五度`, voice: [`${key}_5`] };
  return { who, text: side, voice: [key] };
}
function helmDone(order: HelmOrder): Speech {
  if (order.kind === 'midships') return { who: 'helmsman', text: '舵中央', voice: ['kaji_chuo'] };
  const base = helmOrderSpeech(order, 'helmsman');
  const deg = order.kind === 'rudder' ? Math.abs(Math.round(order.angle / DEG)) : 0;
  if (deg >= 30 || deg === 5) return base;
  return { who: 'helmsman', text: `${base.text}十五度`, voice: [`${base.voice[0]}_15`] };
}
export const speedOrderSpeech = (o: SpeedOrder, who: RoleId): Speech => ({
  who, text: o.label, voice: [`spd_${o.id}`],
});

/** 速力通信器が指している号令を、機関科が回転数に変える */
export function applySpeed(s: ShipState, port: SpeedOrder, stbd: SpeedOrder): void {
  s.rpmOrderPort = port.rpm;
  s.rpmOrderStbd = stbd.rpm;
}

/**
 * AI の艦長。プレイヤーが乗組員に憑依している間、号令を引き継ぐ。
 * 変針と変速をときどき命じ、舵が号令と違えば注意する。
 */
export class CaptainAI {
  helm: HelmOrder = { kind: 'steady', heading: 0 };
  speed: SpeedOrder = speedOrder('standard');
  private targetHeading: number | null = null;
  private timer = 20;
  private wrongFor = 0;
  private wrongSpeedFor = 0;
  private wanderSpeed = 0;

  constructor(private rnd: () => number = Math.random) {}

  /** 号令を引き継ぐ。いまの針路と速力から始める */
  takeOver(s: ShipState, speedNow: SpeedOrder, helmNow: HelmOrder): void {
    this.speed = speedNow;
    this.helm = helmNow.kind === 'steady' ? helmNow : { kind: 'steady', heading: s.heading };
    this.targetHeading = null;
    this.timer = 12;
    this.wrongFor = 0;
    this.wrongSpeedFor = 0;
  }

  step(
    s: ShipState, telegraph: SpeedOrder, dt: number,
    out: { helm: (o: HelmOrder, repeat: boolean) => void; speed: (o: SpeedOrder, repeat: boolean) => void },
  ): void {
    this.timer -= dt;
    if (this.targetHeading !== null) {
      const left = angleDiff(this.targetHeading, s.heading);
      const turning = Math.sign(left) === Math.sign(this.helm.kind === 'rudder' ? this.helm.angle : left);
      if (this.helm.kind === 'rudder') {
        // 惰性で回る分を見越して舵を戻させる
        const lead = Math.abs(s.r) * 16 + 2 * DEG;
        if (Math.abs(left) < lead || !turning) {
          this.helm = { kind: 'midships' };
          out.helm(this.helm, false);
          this.timer = 14;
        }
      } else if (this.helm.kind === 'midships' && (Math.abs(left) < 2 * DEG || this.timer < 0)) {
        this.helm = { kind: 'steady', heading: this.targetHeading };
        out.helm(this.helm, false);
        this.targetHeading = null;
        this.timer = 45 + this.rnd() * 50;
      }
    } else if (this.timer < 0) {
      if (this.wanderSpeed++ % 3 === 1) {
        const pool = ['standard', 'strong', 'battle1', 'battle2', 'battle3'].filter((i) => i !== this.speed.id);
        this.speed = speedOrder(pool[Math.floor(this.rnd() * pool.length)]);
        out.speed(this.speed, false);
        this.timer = 50 + this.rnd() * 40;
      } else {
        const turn = (30 + this.rnd() * 60) * (this.rnd() < 0.5 ? -1 : 1) * DEG;
        const deg = Math.round((s.heading + turn) / DEG / 5) * 5;
        this.targetHeading = (((deg % 360) + 360) % 360) * DEG;
        const big = Math.abs(turn) > 70 * DEG;
        this.helm = { kind: 'rudder', angle: Math.sign(turn) * (big ? 30 : 15) * DEG };
        out.helm(this.helm, false);
        this.timer = 60;
      }
    }

    const helmWrong =
      this.helm.kind === 'steady'
        ? Math.abs(angleDiff(this.helm.heading, s.heading)) > 6 * DEG
        : Math.abs(s.rudderOrder - (this.helm.kind === 'rudder' ? this.helm.angle : 0)) > 4 * DEG;
    this.wrongFor = helmWrong ? this.wrongFor + dt : 0;
    if (this.wrongFor > 11) {
      this.wrongFor = 0;
      out.helm(this.helm, true);
    }
    this.wrongSpeedFor = telegraph.id !== this.speed.id ? this.wrongSpeedFor + dt : 0;
    if (this.wrongSpeedFor > 11) {
      this.wrongSpeedFor = 0;
      out.speed(this.speed, true);
    }
  }
}

export const knots = (s: ShipState) => s.u / KNOT;
export const nearestSpeedIndex = (o: SpeedOrder) => SPEED_ORDERS.indexOf(o);
