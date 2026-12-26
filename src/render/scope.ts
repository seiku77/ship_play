import * as THREE from 'three';
import { Label } from '../ui/panel';

const RADIUS = 0.17;

/** 双眼望遠鏡の見え方。別のカメラで描いた像を、望遠鏡の上の丸い窓に映す */
export class Scope {
  readonly group = new THREE.Group();
  readonly camera: THREE.PerspectiveCamera;
  private target = new THREE.WebGLRenderTarget(640, 640, { type: THREE.HalfFloatType, samples: 2 });
  private reticle: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private label = new Label(640, 90, 0.3);
  private drawn = -1;

  /** fov は視野の角度。6 度で約 12 倍の見え方 */
  constructor(fov = 6) {
    this.camera = new THREE.PerspectiveCamera(fov, 1, 8, 20000);
    if (fov === 6) this.camera.near = 2;
    this.camera.updateProjectionMatrix();
    const view = new THREE.Mesh(new THREE.CircleGeometry(RADIUS, 48), // 画面の海と空はトーンマップしないので、窓でも掛けない
      new THREE.MeshBasicMaterial({ map: this.target.texture, toneMapped: false }));
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    this.reticle = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const cross = new THREE.Mesh(new THREE.CircleGeometry(RADIUS * 1.06, 48), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false }));
    cross.position.z = 0.001;
    this.label.mesh.position.set(0, -RADIUS - 0.035, 0.002);
    this.group.add(view, cross, this.label.mesh);
    this.group.visible = false;
    this.draw(0);
  }

  private draw(progress: number): void {
    const step = Math.round(progress * 30);
    if (step === this.drawn) return;
    this.drawn = step;
    const g = this.reticle;
    g.clearRect(0, 0, 512, 512);
    g.strokeStyle = '#0b0d0e';
    g.lineWidth = 16;
    g.beginPath(); g.arc(256, 256, 244, 0, 7); g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(10,12,14,0.85)';
    g.beginPath();
    // 中央は目標を隠さないように空ける
    g.moveTo(20, 256); g.lineTo(180, 256); g.moveTo(332, 256); g.lineTo(492, 256);
    g.moveTo(256, 312); g.lineTo(256, 372);
    for (let x = 60; x <= 180; x += 40) { g.moveTo(x, 248); g.lineTo(x, 264); g.moveTo(512 - x, 248); g.lineTo(512 - x, 264); }
    g.stroke();
    if (progress > 0) {
      g.strokeStyle = '#f3c04a';
      g.lineWidth = 8;
      g.beginPath(); g.arc(256, 256, 44, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2); g.stroke();
    }
    this.tex.needsUpdate = true;
  }

  set(text: string, progress: number): void {
    this.label.set(text ? [{ text, px: 46 }] : []);
    this.draw(progress);
  }

  /** XR の最中でも描けるように、一時的に XR を切る */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const xr = renderer.xr.enabled;
    const before = renderer.getRenderTarget();
    renderer.xr.enabled = false;
    this.group.visible = false;
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.xr.enabled = xr;
    this.group.visible = true;
  }
}
