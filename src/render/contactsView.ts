import * as THREE from 'three';
import { type Contact, contactRange, type ContactKind } from '../sim/contacts';
import type { ShipState } from '../sim/shipDynamics';
import type { WaveField } from '../sim/waves';

const mat = (color: number) => new THREE.MeshLambertMaterial({ color });
function part(g: THREE.Group, geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number): void {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z);
  g.add(m);
}

/** 遠くからでも形の違いが分かる簡単な模型。原点は水面 */
function build(kind: ContactKind): THREE.Group {
  const g = new THREE.Group();
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  if (kind === 'buoy') {
    part(g, new THREE.CylinderGeometry(1.1, 1.3, 1.4, 12), 0xb8352a, 0, 0.5, 0);
    part(g, new THREE.CylinderGeometry(0.25, 0.25, 3, 6), 0xe6e2d6, 0, 2.6, 0);
    part(g, new THREE.ConeGeometry(0.8, 1.3, 10), 0xb8352a, 0, 4.6, 0);
  } else if (kind === 'boat') {
    part(g, box(3.2, 1.4, 12), 0x5a3f2a, 0, 0.5, 0);
    part(g, box(2.2, 1.6, 3), 0xd8d2c0, 0, 2.0, 2.5);
    part(g, new THREE.CylinderGeometry(0.15, 0.15, 6, 6), 0x3a2a1c, 0, 4.2, -2);
    part(g, box(0.1, 2.8, 2.6), 0xcfc4a4, 0, 4.4, -0.6);
  } else {
    part(g, box(3.4, 0.9, 2.2), 0x8a6a42, 0, 0.25, 0);
    part(g, box(1.4, 1.2, 1.4), 0x9c7b50, 0.5, 1.0, 0.2);
    part(g, new THREE.CylinderGeometry(0.3, 0.3, 7, 8).rotateZ(Math.PI / 2 - 0.15), 0x6b4c30, -0.5, 0.5, 1.6);
  }
  return g;
}

/** 海の group（艦が原点、北が -z）の中に置く */
export class ContactsView {
  readonly group = new THREE.Group();
  private objects = new Map<number, THREE.Group>();

  update(list: Contact[], s: ShipState, waves: WaveField): void {
    for (const c of list) {
      let o = this.objects.get(c.id);
      if (!o) {
        o = build(c.kind);
        // 望遠鏡で見分けられるよう、やや大きめに作る
        o.scale.setScalar(1.5);
        o.rotation.y = c.id * 2.4;
        this.objects.set(c.id, o);
        this.group.add(o);
      }
      // 遠くの海面は平らに描いているので、遠いものは波に乗せない
      const near = THREE.MathUtils.clamp(1 - contactRange(s, c) / 500, 0, 1);
      o.position.set(c.x - s.x, waves.height(c.x, c.z) * near, c.z - s.z);
    }
    for (const [id, o] of this.objects) {
      if (list.some((c) => c.id === id)) continue;
      this.group.remove(o);
      o.traverse((m) => { if (m instanceof THREE.Mesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
      this.objects.delete(id);
    }
  }
}
