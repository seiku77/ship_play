import { DEG } from './constants';
import { rpmForSpeed } from './shipDynamics';

/** 速力の号令。ノット数は原速 12 を基準とする区分 [推] */
export interface SpeedOrder {
  id: string;
  label: string;
  /** 現代語の説明 */
  note: string;
  kn: number;
  rpm: number;
}
const speed = (id: string, label: string, kn: number, note: string): SpeedOrder => ({
  id, label, kn, note, rpm: rpmForSpeed(kn),
});

export const SPEED_ORDERS: SpeedOrder[] = [
  speed('astern_full', '後進一杯', -12, '最大の力で後ろへ進む'),
  speed('astern_std', '後進原速', -8, '普通の速さで後ろへ進む'),
  speed('astern_slow', '後進微速', -4, 'ごく遅く後ろへ進む'),
  speed('stop', '停止', 0, 'スクリューを止める'),
  speed('dead_slow', '前進微速', 6, 'ごく遅く進む'),
  speed('slow', '前進半速', 9, '遅めに進む'),
  speed('standard', '前進原速', 12, '普段の速さで進む'),
  speed('strong', '前進強速', 15, '少し速く進む'),
  speed('battle1', '第一戦速', 18, '戦闘用の速さ・1段目'),
  speed('battle2', '第二戦速', 21, '戦闘用の速さ・2段目'),
  speed('battle3', '第三戦速', 24, '戦闘用の速さ・3段目'),
  speed('battle4', '第四戦速', 27, '戦闘用の速さ・4段目'),
  speed('battle5', '第五戦速', 30, '戦闘用の速さ・5段目'),
  speed('flank', '最大戦速', 33, '戦闘で出し続けられる最高の速さ'),
  speed('full', '前進一杯', 35, '機関の全力'),
];
export const speedOrder = (id: string) => SPEED_ORDERS.find((o) => o.id === id)!;

export type HelmOrder =
  | { kind: 'rudder'; angle: number } // 面舵が正 [rad]
  | { kind: 'midships' }
  | { kind: 'steady'; heading: number }; // その針路を保つ

export interface HelmOrderDef {
  id: string;
  label: string;
  note: string;
  angleDeg?: number;
}
export const HELM_ORDERS: HelmOrderDef[] = [
  { id: 'port_full', label: '取舵一杯', note: '舵を左いっぱい（30度）に取る', angleDeg: -30 },
  { id: 'port', label: '取舵', note: '舵を左へ15度取る', angleDeg: -15 },
  { id: 'port_5', label: '取舵五度', note: '舵を左へ5度取る', angleDeg: -5 },
  { id: 'midships', label: '戻せ', note: '舵を中央に戻す' },
  { id: 'steady', label: '宜候', note: 'いまの針路をまっすぐ保つ（ヨーソロー）' },
  { id: 'stbd_5', label: '面舵五度', note: '舵を右へ5度取る', angleDeg: 5 },
  { id: 'stbd', label: '面舵', note: '舵を右へ15度取る', angleDeg: 15 },
  { id: 'stbd_full', label: '面舵一杯', note: '舵を右いっぱい（30度）に取る', angleDeg: 30 },
];

export function toHelmOrder(id: string, heading: number): HelmOrder {
  const def = HELM_ORDERS.find((o) => o.id === id)!;
  if (def.angleDeg !== undefined) return { kind: 'rudder', angle: def.angleDeg * DEG };
  return def.id === 'midships' ? { kind: 'midships' } : { kind: 'steady', heading };
}
