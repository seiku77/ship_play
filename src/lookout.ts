import * as THREE from 'three';
import type { BridgeCrew } from './bridgeCrew';
import { ContactsView } from './render/contactsView';
import { Scope } from './render/scope';
import { type ShipModel } from './render/shipModel';
import { contactRange, relativeBearing } from './sim/contacts';
import { DEG } from './sim/constants';
import { heading3 } from './sim/crew';
import type { WaveField } from './sim/waves';
import { BinocularGrab } from './xr/grab';

/** 中央にとらえてから報告するまでの時間 [s] */
const DWELL = 1.2;
const CATCH_ANGLE = 1.5 * DEG;

/** 双眼望遠鏡と、そこから見えるもの */
export class Lookout {
  readonly binoculars: BinocularGrab[];
  readonly view = new ContactsView();
  readonly scope = new Scope();
  /** いま覗いている望遠鏡。覗いていなければ null */
  using: number | null = null;
  private dwell = 0;
  private odd = false;
  private eye = new THREE.Vector3();

  constructor(private crew: BridgeCrew, private model: ShipModel, onGrab: () => void) {
    this.binoculars = model.layout.parts.binoculars.map((b) => new BinocularGrab(new THREE.Vector3(...b.pos), b.yaw, onGrab));
  }

  update(dt: number, head: THREE.Vector3, seaQuat: THREE.Quaternion, waves: WaveField, onCaught: () => void): void {
    const s = this.crew.ship;
    this.view.update(this.crew.contacts.list, s, waves);
    this.model.binoculars.forEach((g, i) => {
      g.rotation.y = this.binoculars[i].yaw;
      g.rotation.x = this.binoculars[i].pitch;
    });
    let i = this.binoculars.findIndex((b) => b.held);
    if (i < 0) i = this.binoculars.findIndex((b) => b.eyepiece(this.eye).distanceTo(head) < 0.3);
    this.using = i < 0 ? null : i;
    this.scope.group.visible = i >= 0;
    if (i < 0) {
      this.dwell = 0;
      return;
    }
    const b = this.binoculars[i];
    const pivot = this.model.binoculars[i].position;
    // 艦の揺れは打ち消し、水平線が視野から逃げないようにする
    const rel = -b.yaw / DEG;
    const bearing = s.heading - b.yaw;
    const el = b.pitch - 0.006;
    const dir = new THREE.Vector3(Math.sin(bearing) * Math.cos(el), Math.sin(el), -Math.cos(bearing) * Math.cos(el)).applyQuaternion(seaQuat);
    const cam = this.scope.camera;
    cam.position.set(-Math.sin(b.yaw) * 0.45, 0.02, -Math.cos(b.yaw) * 0.45).add(pivot);
    cam.up.set(0, 1, 0).applyQuaternion(seaQuat);
    cam.lookAt(cam.position.clone().add(dir));

    const m = this.scope.group;
    m.position.set(-Math.sin(b.yaw) * 0.05, 0.27, -Math.cos(b.yaw) * 0.05).add(pivot);
    m.lookAt(head);

    let caught = null;
    if (this.crew.role === 'lookout') {
      for (const c of this.crew.contacts.list) {
        if (c.reported) continue;
        // 方位は水平の角度だけで比べる。上下は水平線に合わせてある
        const off = Math.abs(((relativeBearing(s, c) - rel + 540) % 360) - 180) * DEG;
        const down = Math.atan2(pivot.y + 3, contactRange(s, c));
        if (off < CATCH_ANGLE && Math.abs(el + down) < 4 * DEG) caught = c;
      }
    }
    this.dwell = caught ? this.dwell + dt : 0;
    if (caught && this.dwell >= DWELL) {
      this.dwell = 0;
      this.crew.report(caught);
      onCaught();
    }
    const side = Math.abs(rel) < 0.5 ? '正面' : `${rel > 0 ? '右' : '左'}${Math.round(Math.abs(((rel + 540) % 360) - 180))}度`;
    this.scope.set(`${side}　方位${heading3(bearing / DEG)}`, this.dwell / DWELL);
  }

  /** 2 コマに 1 回だけ描いて負荷を抑える */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    this.odd = !this.odd;
    if (this.using !== null && this.odd) this.scope.render(renderer, scene);
  }
}
