/**
 * 雪風（陽炎型・1940年竣工時）の諸元。
 * [確] = 資料に数値がある / [推] = 推定。根拠は docs/SOURCES.md を参照。
 */
export const KNOT = 0.514444;
export const DEG = Math.PI / 180;
export const G = 9.81;

export const SHIP = {
  lengthOverall: 118.5, // m [確]
  lengthWaterline: 116.2, // m [確]
  beam: 10.8, // m [確]
  draft: 3.755, // m 公試平均 [確]
  depth: 6.46, // m [確]
  mass: 2.5e6, // kg 公試排水量 [確]
  maxRpm: 380, // [確]
  propDiameter: 3.3, // m [確]
  propPitch: 3.545, // m [確]
  shafts: 2, // [確]
  maxSpeedKn: 35, // [確]
  rudderMax: 35 * DEG, // [推]
  rudderRate: 2.5 * DEG, // rad/s 操舵機の速さ [推]
  tacticalDiameter: 700, // m 全速・舵一杯 [推]
  rollPeriod: 8.5, // s [推]
  pitchPeriod: 5.2, // s [推]
} as const;

/** 舵輪の回転角と舵角の比。舵輪 1.25 回転で舵 35 度 [推] */
export const WHEEL_TURNS_TO_MAX = 1.25;
