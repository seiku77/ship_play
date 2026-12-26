import * as THREE from 'three';

const PER_FUNNEL = 40;
const LIFE = 7;

function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

interface Puff { sprite: THREE.Sprite; age: number; dark: number; white: number }

/** 煙突の煙。色で缶の焚き方が分かる */
export class FunnelSmoke {
  readonly group = new THREE.Group();
  private puffs: Puff[] = [];
  private next = 0;
  private timer = 0;

  constructor(private tops: THREE.Vector3[]) {
    const map = puffTexture();
    for (let i = 0; i < PER_FUNNEL * tops.length; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0 }));
      sprite.visible = false;
      this.group.add(sprite);
      this.puffs.push({ sprite, age: LIFE, dark: 0, white: 0 });
    }
  }

  /** wind は艦から見た風（艦の座標の速度 [m/s]）、smoke は正が黒、負が白 */
  update(dt: number, wind: THREE.Vector3, smoke: number, day: number): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = LIFE / PER_FUNNEL;
      for (const top of this.tops) {
        const p = this.puffs[this.next++ % this.puffs.length];
        p.age = 0;
        p.dark = Math.max(0, smoke);
        p.white = Math.max(0, -smoke);
        p.sprite.position.copy(top);
        p.sprite.position.x += (Math.random() - 0.5) * 0.8;
      }
    }
    for (const p of this.puffs) {
      p.age += dt;
      const s = p.sprite;
      s.visible = p.age < LIFE;
      if (!s.visible) continue;
      s.position.addScaledVector(wind, dt);
      s.position.y += (2.6 - p.age * 0.3) * dt;
      s.scale.setScalar(1.6 + p.age * 1.7);
      const fade = Math.min(1, p.age * 3) * (1 - p.age / LIFE);
      s.material.opacity = fade * (0.09 + 0.6 * p.dark + 0.4 * p.white);
      const base = 0.32 - 0.3 * Math.min(1, p.dark * 1.5) + 0.55 * p.white;
      s.material.color.setScalar(base * (0.25 + 0.75 * day));
    }
  }
}
