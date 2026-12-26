import type { Quality } from './render/shipModel';

export interface Settings {
  quality: Quality;
  /** 揺れの強さ。1 で実物相当 */
  motion: number;
  /** 現代語の説明 */
  notes: boolean;
  subtitles: boolean;
  voice: boolean;
  volume: number;
  sea: number;
  hour: number;
  windFrom: number;
}
const DEFAULTS: Settings = {
  quality: 'smooth', motion: 0.5, notes: true, subtitles: true, voice: true, volume: 0.8, sea: 1, hour: 9, windFrom: 300,
};
const KEY = 'ship_play.settings';

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}
export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 保存できない環境では、その回だけの設定になる
  }
}
