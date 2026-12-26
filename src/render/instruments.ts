import * as THREE from 'three';
import { DEG, KNOT } from '../sim/constants';
import { SPEED_ORDERS } from '../sim/orders';
import type { ShipState } from '../sim/shipDynamics';
import type { Layout } from './shipModel';

export interface DialInfo { title: string; note: string }
export const DIAL_INFO: Record<string, DialInfo> = {
  gyro: { title: '転輪羅針儀（受信器）', note: 'いま艦が向いている方位。000が北、090が東' },
  compass: { title: '磁気羅針儀', note: '磁石で方位を知る羅針儀。停電しても使える' },
  rudder: { title: '舵角受信器', note: '舵が実際に切れている角度。右が面舵、左が取舵' },
  rpm_port: { title: '左舷 推進軸回転計', note: '左のスクリューの毎分回転数' },
  rpm_stbd: { title: '右舷 推進軸回転計', note: '右のスクリューの毎分回転数' },
  log: { title: '測程儀（速力）', note: '艦の速さ。単位はノット（1ノットは時速約1.85km）' },
  clock: { title: '時計', note: '艦内の時刻' },
  clino: { title: '傾斜計', note: '艦の横の傾き' },
  telegraph_port: { title: '速力通信器（左舷機）', note: '機関室へ速力を伝える。把手を号令の位置へ回す' },
  telegraph_stbd: { title: '速力通信器（右舷機）', note: '機関室へ速力を伝える。把手を号令の位置へ回す' },
  order_port: { title: '応答器（左舷機）', note: '赤い針が艦橋の号令。把手を同じ位置へ回して応答する' },
  order_stbd: { title: '応答器（右舷機）', note: '赤い針が艦橋の号令。把手を同じ位置へ回して応答する' },
  train: { title: '旋回の基針', note: '赤い針は方位盤の指示とのずれ。針の向いた方へ輪を回し、中央に合わせる' },
  elev: { title: '仰角の基針', note: '赤い針は方位盤の指示とのずれ。右に傾いたら輪を右へ回す' },
  torpedo: { title: '発射管の照準', note: '赤い針は狙う向きとのずれ。針の向いた方へ輪を回し、中央に合わせる' },
  steam: { title: '蒸気圧力計', note: '缶の蒸気の圧力。定格は 30。下がると回転が伸びず、上がりすぎると安全弁が吹く' },
  fan: { title: '送風圧力計', note: '火炉へ送る空気の強さ。噴燃器の本数に合わせる' },
  oil: { title: '噴燃器の本数', note: '火を点けている噴燃器の数。多いほど蒸気を多く作る' },
};

export const TELEGRAPH_STEP = 22 * DEG;
const STOP = SPEED_ORDERS.findIndex((o) => o.id === 'stop');
export const telegraphAngle = (i: number) => (i - STOP) * TELEGRAPH_STEP;

const S = 512;
const FONT = '"Hiragino Mincho ProN","Noto Serif CJK JP","Noto Serif JP","IPAMincho","IPAGothic",serif';
type Draw = (g: CanvasRenderingContext2D) => void;

function face(draw: Draw): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.translate(S / 2, S / 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const R = S / 2;
function plate(g: CanvasRenderingContext2D, bg: string) {
  g.fillStyle = bg;
  g.beginPath();
  g.arc(0, 0, R, 0, 7);
  g.fill();
}
function tick(g: CanvasRenderingContext2D, a: number, r0: number, r1: number, w: number) {
  g.lineWidth = w;
  g.beginPath();
  g.moveTo(Math.sin(a) * r0 * R, -Math.cos(a) * r0 * R);
  g.lineTo(Math.sin(a) * r1 * R, -Math.cos(a) * r1 * R);
  g.stroke();
}
function label(g: CanvasRenderingContext2D, s: string, a: number, r: number, px: number, spin = false) {
  g.save();
  g.font = `600 ${px}px ${FONT}`;
  g.translate(Math.sin(a) * r * R, -Math.cos(a) * r * R);
  if (spin) g.rotate(a);
  g.fillText(s, 0, 0);
  g.restore();
}
const INK = '#17150f';
const CREAM = '#efe8d2';

/** 文字盤と、針の最大値・角度の範囲 */
function gauge(title: string, max: number, step: number, sub: number, from: number, to: number, neg = 0): Draw {
  return (g) => {
    plate(g, CREAM);
    g.strokeStyle = g.fillStyle = INK;
    const ang = (v: number) => from + ((v + neg) / (max + neg)) * (to - from);
    for (let v = -neg; v <= max + 1e-6; v += sub) {
      const big = Math.abs(v / step - Math.round(v / step)) < 1e-6;
      tick(g, ang(v), big ? 0.8 : 0.87, 0.94, big ? 7 : 3);
      if (big) label(g, String(Math.abs(Math.round(v))), ang(v), 0.64, 46);
    }
    g.font = `600 38px ${FONT}`;
    g.fillText(title, 0, R * 0.5);
  };
}

const KANJI = ['北', '', '北東', '', '東', '', '南東', '', '南', '', '南西', '', '西', '', '北西', ''];
const card = (dark: boolean): Draw => (g) => {
  plate(g, dark ? '#14181b' : CREAM);
  g.strokeStyle = g.fillStyle = dark ? '#f1ead2' : INK;
  for (let d = 0; d < 360; d += 5) tick(g, d * DEG, d % 10 ? 0.9 : 0.85, 0.97, d % 10 ? 3 : 5);
  for (let d = 0; d < 360; d += 30) label(g, String(d).padStart(3, '0'), d * DEG, 0.74, 42, true);
  KANJI.forEach((k, i) => k && label(g, k, i * 22.5 * DEG, 0.52, i % 4 ? 36 : 58, true));
  g.fillStyle = '#b03023';
  g.beginPath();
  g.moveTo(0, -R * 0.4);
  g.lineTo(R * 0.06, 0);
  g.lineTo(-R * 0.06, 0);
  g.fill();
};

const telegraphFace = (side: string): Draw => (g) => {
  plate(g, CREAM);
  SPEED_ORDERS.forEach((o, i) => {
    const a = telegraphAngle(i);
    g.fillStyle = i < STOP ? '#b9423a' : i === STOP ? '#2c2a26' : i > STOP + 4 ? '#294a78' : '#3c6e58';
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, R * 0.985, a - TELEGRAPH_STEP / 2 - Math.PI / 2 + 0.012, a + TELEGRAPH_STEP / 2 - Math.PI / 2 - 0.012);
    g.fill();
    // 号令を中心から外へ向けて縦に並べる
    g.fillStyle = '#fbf6e6';
    const t = o.label.replace('前進', '');
    [...t].forEach((ch, k) => label(g, ch, a, 0.9 - k * 0.135, t.length > 4 ? 30 : 34, true));
  });
  g.fillStyle = CREAM;
  g.beginPath();
  g.arc(0, 0, R * 0.36, 0, 7);
  g.fill();
  g.fillStyle = INK;
  g.font = `600 34px ${FONT}`;
  g.fillText(side, 0, R * 0.19);
};

const clockFace: Draw = (g) => {
  plate(g, CREAM);
  g.strokeStyle = g.fillStyle = INK;
  for (let i = 0; i < 60; i++) tick(g, i * 6 * DEG, i % 5 ? 0.9 : 0.84, 0.95, i % 5 ? 3 : 8);
  for (let i = 1; i <= 12; i++) label(g, String(i), i * 30 * DEG, 0.68, 58);
};
const clinoFace: Draw = (g) => {
  plate(g, CREAM);
  g.strokeStyle = g.fillStyle = INK;
  for (let d = -40; d <= 40; d += 5) {
    const a = Math.PI + d * 1.6 * DEG;
    tick(g, a, d % 10 ? 0.84 : 0.78, 0.92, d % 10 ? 4 : 7);
    if (d % 10 === 0) label(g, String(Math.abs(d)), a, 0.64, 40);
  }
  g.font = `600 40px ${FONT}`;
  g.fillText('傾斜', 0, -R * 0.35);
};

const A = 135 * DEG;
const rudderDraw: Draw = (g) => {
  gauge('', 40, 10, 5, -110 * DEG, 110 * DEG, 40)(g);
  g.font = `600 44px ${FONT}`;
  g.fillText('取舵', -R * 0.42, R * 0.52);
  g.fillText('面舵', R * 0.42, R * 0.52);
};
/** ずれを示す文字盤。針が真上なら指示どおり */
const followFace = (title: string): Draw => (g) => {
  plate(g, CREAM);
  g.strokeStyle = g.fillStyle = INK;
  for (let a = -135; a <= 135; a += 15) tick(g, a * DEG, a ? 0.86 : 0.72, 0.95, a ? 4 : 16);
  label(g, '左', -135 * DEG, 0.66, 54);
  label(g, '右', 135 * DEG, 0.66, 54);
  g.font = `600 46px ${FONT}`;
  g.fillText(title, 0, R * 0.5);
};

const FACES: Record<string, Draw> = {
  train: followFace('旋回'), elev: followFace('仰角'), torpedo: followFace('射角'),
  rudder: rudderDraw,
  rpm_port: gauge('左舷 回転', 400, 100, 20, -A, A, 200), rpm_stbd: gauge('右舷 回転', 400, 100, 20, -A, A, 200),
  log: gauge('速力 節', 40, 10, 2, -A, A), clock: clockFace, clino: clinoFace,
  telegraph_port: telegraphFace('左舷機'), telegraph_stbd: telegraphFace('右舷機'),
  order_port: telegraphFace('左舷機'), order_stbd: telegraphFace('右舷機'),
  steam: gauge('蒸気 kg/cm²', 40, 10, 2, -A, A), fan: gauge('送風', 10, 2, 1, -A, A), oil: gauge('噴燃器', 8, 1, 1, -A, A),
};

function needleGeo(len: number, w: number, tail = 0.18): THREE.BufferGeometry {
  const s = new THREE.Shape([[-w, -len * tail], [w, -len * tail], [w * 0.35, len], [-w * 0.35, len]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ShapeGeometry(s);
}

export interface Dial { kind: string; group: THREE.Group; size: number; y: number }

/** 文字盤と針。針の角度を毎フレーム艦の状態に合わせる */
export class Instruments {
  readonly dials: Dial[] = [];
  private needles: { kind: string; obj: THREE.Object3D }[] = [];
  private mats: THREE.MeshLambertMaterial[] = [];

  constructor(parent: THREE.Object3D, layout: Layout) {
    const tex: Record<string, THREE.Texture> = {};
    const mat = (key: string, draw: Draw) => {
      const map = (tex[key] ??= face(draw));
      const m = new THREE.MeshLambertMaterial({ map, emissiveMap: map, emissive: 0xffd9a0, emissiveIntensity: 0 });
      this.mats.push(m);
      return m;
    };
    const ink = new THREE.MeshLambertMaterial({ color: 0x15130f, side: THREE.DoubleSide });
    const red = new THREE.MeshLambertMaterial({ color: 0xb3261c, side: THREE.DoubleSide, emissive: 0x300000 });
    const white = new THREE.MeshBasicMaterial({ color: 0xe33a22, side: THREE.DoubleSide });
    for (const d of layout.dials) {
      const g = new THREE.Group();
      g.position.set(...d.pos);
      g.rotation.order = 'YXZ';
      g.rotation.set(-d.pitch * DEG, d.yaw * DEG, 0);
      parent.add(g);
      const r = d.size / 2;
      const disc = new THREE.CircleGeometry(r, 40);
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, z: number, kind?: string) => {
        const o = new THREE.Mesh(geo, m);
        o.position.z = z;
        g.add(o);
        if (kind) this.needles.push({ kind, obj: o });
        return o;
      };
      if (d.kind === 'gyro' || d.kind === 'compass') {
        add(disc, mat(d.kind, card(d.kind === 'compass')), 0.001, 'card');
        // 船首線（固定の指標）
        const m = add(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-r * 0.05, r * 1.0), new THREE.Vector2(r * 0.05, r * 1.0), new THREE.Vector2(0, r * 0.82)])), white, 0.003);
        m.renderOrder = 1;
      } else {
        add(disc, mat(d.kind, FACES[d.kind]), 0.001);
        if (d.kind === 'clock') {
          add(needleGeo(r * 0.5, r * 0.05), ink, 0.004, 'hour');
          add(needleGeo(r * 0.78, r * 0.035), ink, 0.006, 'minute');
        } else if (d.kind.startsWith('telegraph')) {
          // 機関室からの応答針
          add(needleGeo(r * 0.5, r * 0.03), red, 0.004, `reply_${d.kind.slice(10)}`);
        } else if (d.kind.startsWith('order')) {
          // 艦橋から届いた号令の針。把手に隠れないよう長くする
          add(needleGeo(r * 0.62, r * 0.045), red, 0.004, d.kind);
        } else add(needleGeo(r * (d.kind === 'clino' ? 0.8 : 0.78), r * 0.035), d.kind === 'rudder' ? red : ink, 0.004, d.kind);
      }
      this.dials.push({ kind: d.kind, group: g, size: d.size, y: d.pos[1] });
    }
  }

  setGlow(night: number): void {
    for (const m of this.mats) m.emissiveIntensity = night * 0.32;
  }

  update(s: ShipState, roll: number, hour: number, reply: [number, number], plant: { pressure: number; fan: number; lit: number; order: [number, number] }, aim: { train: number; elev: number; torpedo: number }): void {
    const span = 2 * A;
    // 小さなずれほど大きく振れるようにする
    const follow = (e: number, full: number) => -Math.sign(e) * Math.sqrt(Math.min(1, Math.abs(e) / full)) * A;
    const clampRpm = (v: number) => -(-A + ((Math.max(-200, Math.min(400, v)) + 200) / 600) * span);
    for (const { kind, obj } of this.needles) {
      let a = 0;
      if (kind === 'card') a = s.heading;
      else if (kind === 'rudder') a = -(s.rudder / (40 * DEG)) * 110 * DEG;
      else if (kind === 'rpm_port') a = clampRpm(s.rpmPort);
      else if (kind === 'rpm_stbd') a = clampRpm(s.rpmStbd);
      else if (kind === 'log') a = -(-A + (Math.min(40, Math.abs(s.u) / KNOT) / 40) * span);
      else if (kind === 'hour') a = -((hour % 12) / 12) * Math.PI * 2;
      else if (kind === 'minute') a = -(hour % 1) * Math.PI * 2;
      // 重りの付いた針は鉛直を指す。目盛りは実角の 1.6 倍で刻んである
      else if (kind === 'clino') a = Math.PI + roll * 1.6;
      else if (kind === 'reply_port') a = -reply[0];
      else if (kind === 'reply_stbd') a = -reply[1];
      else if (kind === 'order_port') a = -telegraphAngle(plant.order[0]);
      else if (kind === 'order_stbd') a = -telegraphAngle(plant.order[1]);
      else if (kind === 'steam') a = -(-A + (plant.pressure / 40) * span);
      else if (kind === 'fan') a = -(-A + plant.fan * span);
      else if (kind === 'oil') a = -(-A + (plant.lit / 8) * span);
      else if (kind === 'train') a = follow(aim.train, 20 * DEG);
      else if (kind === 'elev') a = follow(aim.elev, 4 * DEG);
      else if (kind === 'torpedo') a = follow(aim.torpedo, 20 * DEG);
      obj.rotation.z = a;
    }
  }
}
