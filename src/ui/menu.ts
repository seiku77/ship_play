import type { BridgeCrew } from '../bridgeCrew';
import type { Settings } from '../settings';
import { DEG } from '../sim/constants';
import { heading3, type RoleId, ROLES } from '../sim/crew';
import { HELM_ORDERS, SPEED_ORDERS, toHelmOrder } from '../sim/orders';
import { SEA_STATES } from '../sim/waves';
import { font, type PaintFn } from './panel';

export interface MenuHost {
  crew: BridgeCrew;
  settings: Settings;
  inXR: () => boolean;
  possess: (r: RoleId) => void;
  changed: (what: 'sea' | 'quality' | 'audio' | 'other') => void;
  recenter: () => void;
  eyeOffset: (d: number) => void;
  hoverNote: () => string;
}

const TABS = ['号令', '憑依', '海と空', '設定'] as const;

export function createMenu(h: MenuHost): PaintFn {
  let tab = 0;
  let course = 0;
  return (g, add) => {
    const { crew, settings: st } = h;
    TABS.forEach((t, i) => add({ x: 24 + i * 214, y: 24, w: 204, h: 84, label: t, active: tab === i, on: () => { tab = i; } }));
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    const text = (s: string, x: number, y: number, px = 32, color = '#cfd6d9') => {
      g.fillStyle = color;
      g.font = font(px, 500);
      g.fillText(s, x, y, 860 - x);
    };
    text(crew.status, 34, 146, 36, '#f3dfa6');

    if (tab === 0) {
      const mine = crew.role === 'captain';
      if (!mine) {
        text(`艦長の号令：${crew.orderText}`, 34, 206, 34);
        text(crew.guide, 34, 262, 38, '#f5f1e6');
        add({ x: 24, y: 310, w: 852, h: 100, label: '艦長に戻って自分で号令を出す', on: () => h.possess('captain') });
        text('乗組員に憑依中は、AIの艦長が号令を出します', 34, 460, 30);
      } else {
        const rows = [['port_full', 'port', 'stbd', 'stbd_full'], ['port_5', 'midships', 'steady', 'stbd_5']];
        rows.forEach((row, r) => row.forEach((id, c) => {
          const o = HELM_ORDERS.find((x) => x.id === id)!;
          add({
            x: 24 + c * 214, y: 186 + r * 108, w: 204, h: 96, label: o.label, note: o.note,
            color: id.startsWith('port') ? '#5b2b2b' : id.startsWith('stbd') ? '#26503a' : undefined,
            on: () => crew.orderHelm(toHelmOrder(id, crew.ship.heading)),
          });
        }));
        const step = (d: number) => () => { course = (course + d + 360) % 360; };
        [[-10, 24], [-1, 134], [1, 388], [10, 498]].forEach(([d, x]) =>
          add({ x, y: 416, w: 100, h: 88, label: d > 0 ? `+${d}` : String(d), size: 34, on: step(d) }));
        g.textAlign = 'center';
        text(heading3(course), 311, 462, 56, '#f5f1e6');
        g.textAlign = 'left';
        add({ x: 622, y: 416, w: 254, h: 88, label: 'この針路へ', note: '指定した針路まで回頭して、まっすぐ進む', on: () => crew.orderHelm({ kind: 'steady', heading: course * DEG }) });
        const order = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 2, 1, 0];
        order.forEach((k, i) => {
          const o = SPEED_ORDERS[k];
          add({
            x: 24 + (i % 4) * 214, y: 528 + Math.floor(i / 4) * 102, w: 204, h: 92, label: o.label, size: 34,
            note: `${o.note}（${Math.abs(o.kn)}ノット・毎分${Math.abs(o.rpm)}回転）`, active: crew.speed === o, on: () => crew.orderSpeed(o),
          });
        });
        const gn = crew.gunnery;
        add({ x: 24, y: 938, w: 276, h: 76, label: gn.open ? '撃ち方やめ' : '撃ち方始め', size: 34, active: gn.open, note: '訓練の的を主砲で撃つ。弾着を見て直していく', on: () => crew.orderGun(!gn.open) });
        add({ x: 312, y: 938, w: 276, h: 76, label: gn.torpedoReady ? '魚雷戦やめ' : '魚雷戦', size: 34, active: gn.torpedoReady, note: '発射管を舷側へ向け、的へ魚雷を放つ', on: () => crew.orderTorpedo(!gn.torpedoReady) });
        add({ x: 600, y: 938, w: 276, h: 76, label: '的を出し直す', size: 34, note: '新しい的を出し、魚雷を補充する', on: () => gn.reset(crew.ship) });
      }
    } else if (tab === 1) {
      // 艦内図。羅針艦橋の下が操舵室
      g.strokeStyle = '#7d8a92';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(40, 392); g.lineTo(200, 392); g.lineTo(215, 372); g.lineTo(215, 310); g.lineTo(300, 310); g.lineTo(300, 372);
      g.lineTo(330, 340); g.lineTo(395, 340); g.lineTo(400, 392); g.lineTo(500, 392); g.lineTo(510, 350); g.lineTo(560, 350); g.lineTo(565, 392);
      g.lineTo(850, 392); g.lineTo(840, 440); g.lineTo(80, 440); g.closePath();
      g.stroke();
      g.beginPath(); g.moveTo(215, 340); g.lineTo(300, 340); g.stroke();
      text('艦首', 34, 356, 26);
      text('羅針艦橋', 90, 324, 24);
      text('操舵室', 118, 354, 24);
      text('缶室', 370, 418, 24);
      g.strokeRect(128, 370, 56, 22);
      text('1番砲塔', 108, 418, 24);
      text('発射管', 420, 352, 24);
      text('機関室', 510, 418, 24);
      const spot: Record<RoleId, [number, number]> = { captain: [240, 325], helmsman: [238, 356], telegraph: [276, 356], lookout: [276, 325], boiler: [440, 418], engine: [600, 418], gunner: [144, 381], loader: [168, 381], torpedo: [455, 376] };
      for (const r of ROLES) {
        g.fillStyle = crew.role === r.id ? '#f3b63f' : '#dfe6ea';
        g.beginPath();
        g.arc(...spot[r.id], 8, 0, 7);
        g.fill();
      }
      ROLES.forEach((r, i) => add({ x: 24 + (i % 3) * 286, y: 466 + Math.floor(i / 3) * 100, w: 276, h: 90, size: 32, label: crew.role === r.id ? `${r.name}（憑依中）` : r.name, note: r.note, active: crew.role === r.id, on: () => h.possess(r.id) }));
      text('近くの乗組員は、指してトリガー（素手はつまむ）で憑依', 34, 206, 30);
      text('遠くの乗組員は、下の名前から選びます', 34, 248, 30);
    } else if (tab === 2) {
      text('海の荒れ方', 34, 206);
      SEA_STATES.forEach((s, i) => add({ x: 24 + i * 214, y: 232, w: 204, h: 96, label: s.name, note: `波の高さ 約${s.height}m・風速 ${s.wind}m/s`, active: st.sea === i, on: () => { st.sea = i; h.changed('sea'); } }));
      const hh = Math.floor(st.hour);
      text(`時刻　${String(hh).padStart(2, '0')}:${String(Math.floor((st.hour % 1) * 60)).padStart(2, '0')}`, 34, 380);
      const setHour = (v: number) => () => { st.hour = (v + 24) % 24; h.changed('sea'); };
      ([['夜明け', 5.9], ['朝', 9], ['昼', 12], ['夕', 17.6], ['夜', 21]] as [string, number][]).forEach(([n, v], i) => add({ x: 24 + i * 172, y: 408, w: 162, h: 96, label: n, on: setHour(v) }));
      add({ x: 24, y: 516, w: 421, h: 84, label: '1時間もどす', on: setHour(st.hour - 1) });
      add({ x: 455, y: 516, w: 421, h: 84, label: '1時間すすめる', on: setHour(st.hour + 1) });
      text(`風が吹いてくる方位　${heading3(st.windFrom)}`, 34, 656);
      add({ x: 24, y: 684, w: 421, h: 84, label: '左へ45度', on: () => { st.windFrom = (st.windFrom + 315) % 360; h.changed('sea'); } });
      add({ x: 455, y: 684, w: 421, h: 84, label: '右へ45度', on: () => { st.windFrom = (st.windFrom + 45) % 360; h.changed('sea'); } });
    } else {
      text('描画', 34, 200);
      const q = (v: Settings['quality']) => () => { st.quality = v; h.changed('quality'); };
      add({ x: 24, y: 222, w: 421, h: 88, label: '滑らかさ優先', note: '細部を減らして動きを滑らかにする', active: st.quality === 'smooth', on: q('smooth') });
      add({ x: 455, y: 222, w: 421, h: 88, label: '見た目優先', note: '海・影・材質を細かくする。解像度は次にVRを始めたときに変わる', active: st.quality === 'beauty', on: q('beauty') });
      text('艦の揺れ（酔いやすい人は弱く）', 34, 354);
      [0, 0.25, 0.5, 0.75, 1].forEach((v, i) => add({ x: 24 + i * 172, y: 376, w: 162, h: 88, label: v === 0 ? '揺れなし' : v === 1 ? '実物' : `${v * 100}%`, active: st.motion === v, on: () => { st.motion = v; h.changed('other'); } }));
      const flip = (k: 'notes' | 'subtitles' | 'voice') => () => { st[k] = !st[k]; h.changed('audio'); };
      ([['notes', '現代語の説明'], ['subtitles', '字幕'], ['voice', '乗組員の声']] as const).forEach(([k, n], i) => add({ x: 24 + i * 286, y: 490, w: 276, h: 88, label: `${n}：${st[k] ? '入' : '切'}`, size: 32, active: st[k], on: flip(k) }));
      text(`音量　${Math.round(st.volume * 100)}%`, 34, 650);
      const vol = (d: number) => () => { st.volume = Math.max(0, Math.min(1, Math.round((st.volume + d) * 10) / 10)); h.changed('audio'); };
      add({ x: 330, y: 606, w: 268, h: 84, label: '小さく', on: vol(-0.1) });
      add({ x: 608, y: 606, w: 268, h: 84, label: '大きく', on: vol(0.1) });
      text('目の高さ', 34, 752);
      add({ x: 330, y: 708, w: 268, h: 84, label: '低く', note: '座って遊ぶときは高くする', on: () => h.eyeOffset(-0.05) });
      add({ x: 608, y: 708, w: 268, h: 84, label: '高く', note: '座って遊ぶときは高くする', on: () => h.eyeOffset(0.05) });
      add({ x: 24, y: 818, w: 852, h: 88, label: '持ち場の位置に立ち直す', on: h.recenter });
    }
    if (st.notes) {
      const note = h.hoverNote();
      if (note) {
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(20, 1022, 860, 76);
        g.textAlign = 'left';
        text(note, 34, 1060, 30, '#ffe9b0');
      }
    }
  };
}
