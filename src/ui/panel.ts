import * as THREE from 'three';

export interface Button {
  x: number; y: number; w: number; h: number;
  label: string;
  on: () => void;
  active?: boolean;
  disabled?: boolean;
  note?: string;
  color?: string;
  size?: number;
}
export type PaintFn = (g: CanvasRenderingContext2D, add: (b: Button) => void) => void;

const FONT = '"Hiragino Sans","Noto Sans CJK JP","Noto Sans JP","IPAGothic",sans-serif';
export const font = (px: number, weight = 600) => `${weight} ${px}px ${FONT}`;

/** キャンバスに描く操作パネル。指で押す・光線で選ぶ・マウスで押すのどれにも対応する */
export class Panel {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private buttons: Button[] = [];
  private hover: Button | null = null;
  private dirty = true;
  private touch = new Map<number, boolean>();
  private inv = new THREE.Matrix4();
  private p = new THREE.Vector3();

  constructor(readonly w: number, readonly h: number, readonly width: number, private paint: PaintFn, private onPress: () => void) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    this.ctx = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, (width * h) / w),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false }),
    );
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }
  get height(): number {
    return (this.width * this.h) / this.w;
  }
  invalidate(): void {
    this.dirty = true;
  }

  render(): void {
    if (!this.dirty || !this.mesh.visible) return;
    this.dirty = false;
    const g = this.ctx;
    g.clearRect(0, 0, this.w, this.h);
    g.fillStyle = 'rgba(17,23,28,0.95)';
    g.beginPath();
    g.roundRect(4, 4, this.w - 8, this.h - 8, 28);
    g.fill();
    g.strokeStyle = '#8c7a4b';
    g.lineWidth = 4;
    g.stroke();
    this.buttons = [];
    this.paint(g, (b) => this.buttons.push(b));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const b of this.buttons) {
      const hot = this.hover?.label === b.label && this.hover.x === b.x && this.hover.y === b.y;
      g.fillStyle = b.disabled ? '#20272c' : b.active ? '#b98a32' : hot ? '#44535d' : (b.color ?? '#2c373f');
      g.beginPath();
      g.roundRect(b.x, b.y, b.w, b.h, 14);
      g.fill();
      g.strokeStyle = hot && !b.disabled ? '#f3dfa6' : 'rgba(255,255,255,0.12)';
      g.lineWidth = hot ? 4 : 2;
      g.stroke();
      g.fillStyle = b.disabled ? '#6d7880' : b.active ? '#15100a' : '#f3efe4';
      let px = b.size ?? 38;
      g.font = font(px);
      while (g.measureText(b.label).width > b.w - 14 && px > 16) g.font = font(--px);
      g.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 2);
    }
    this.tex.needsUpdate = true;
  }
  /** いま指しているボタンの説明 */
  get hoverNote(): string {
    return this.hover?.note ?? '';
  }

  private at(local: THREE.Vector3): Button | null {
    const x = (local.x / this.width + 0.5) * this.w;
    const y = (0.5 - local.y / this.height) * this.h;
    return this.buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) ?? null;
  }
  private setHover(b: Button | null): void {
    if (b?.label !== this.hover?.label || b?.x !== this.hover?.x || b?.y !== this.hover?.y) {
      this.hover = b;
      this.dirty = true;
    }
  }
  private press(b: Button | null): void {
    if (!b || b.disabled) return;
    this.onPress();
    b.on();
    this.dirty = true;
  }

  /** 指先で押す。表から面を通り抜けた瞬間に 1 回だけ反応する */
  poke(id: number, tip: THREE.Vector3): boolean {
    this.mesh.updateWorldMatrix(true, false);
    const l = this.p.copy(tip).applyMatrix4(this.inv.copy(this.mesh.matrixWorld).invert());
    const inside = Math.abs(l.x) < this.width / 2 + 0.02 && Math.abs(l.y) < this.height / 2 + 0.02;
    if (!inside || l.z > 0.09 || l.z < -0.07) {
      this.touch.set(id, false);
      return false;
    }
    const b = this.at(l);
    this.setHover(b);
    const was = this.touch.get(id);
    if (l.z < 0.006 && was === false) {
      this.touch.set(id, true);
      this.press(b);
    } else if (l.z > 0.016) this.touch.set(id, false);
    return true;
  }

  /** 光線が当たっている距離。click なら押す */
  ray(ray: THREE.Ray, click: boolean): number | null {
    if (!this.mesh.visible) return null;
    this.mesh.updateWorldMatrix(true, false);
    this.inv.copy(this.mesh.matrixWorld).invert();
    const r = ray.clone().applyMatrix4(this.inv);
    if (Math.abs(r.direction.z) < 1e-5) return null;
    const t = -r.origin.z / r.direction.z;
    if (t < 0) return null;
    r.at(t, this.p);
    if (Math.abs(this.p.x) > this.width / 2 || Math.abs(this.p.y) > this.height / 2) return null;
    const b = this.at(this.p);
    this.setHover(b);
    if (click) this.press(b);
    return t;
  }
  clearHover(): void {
    this.setHover(null);
  }
}

/** 字幕や説明の札 */
export class Label {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private text = '';

  constructor(private w: number, private h: number, width: number) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    this.ctx = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, (width * h) / w),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false, depthTest: false, depthWrite: false }),
    );
    this.mesh.renderOrder = 30;
    this.mesh.visible = false;
  }
  /** 1 行目を大きく、2 行目以降を小さく描く */
  set(lines: { text: string; color?: string; px?: number }[]): void {
    const key = lines.map((l) => l.text + l.color).join('\n');
    this.mesh.visible = lines.length > 0;
    if (key === this.text || !lines.length) return;
    this.text = key;
    const g = this.ctx;
    g.clearRect(0, 0, this.w, this.h);
    const total = lines.reduce((t, l) => t + (l.px ?? 44) * 1.35, 0);
    let widest = 0;
    for (const l of lines) {
      g.font = font(l.px ?? 44);
      widest = Math.max(widest, g.measureText(l.text).width);
    }
    const bw = Math.min(this.w, widest + 60);
    g.fillStyle = 'rgba(10,14,18,0.78)';
    g.beginPath();
    g.roundRect((this.w - bw) / 2, (this.h - total) / 2 - 12, bw, total + 24, 18);
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let y = (this.h - total) / 2;
    for (const l of lines) {
      const px = l.px ?? 44;
      g.font = font(px);
      g.fillStyle = l.color ?? '#f5f1e6';
      g.fillText(l.text, this.w / 2, y + px * 0.68, this.w - 40);
      y += px * 1.35;
    }
    this.tex.needsUpdate = true;
  }
}
