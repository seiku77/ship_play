import * as THREE from 'three';
import { XRHandMeshModel } from 'three/examples/jsm/webxr/XRHandMeshModel.js';

const V = () => new THREE.Vector3();
type JointName = 'wrist' | 'thumb-tip' | 'index-finger-tip' | 'index-finger-phalanx-proximal' | 'middle-finger-phalanx-proximal'
  | 'middle-finger-tip' | 'ring-finger-tip' | 'pinky-finger-tip' | 'pinky-finger-phalanx-proximal';

/** 1 つの手（または PC のマウスを手に見立てたもの）の、艦の座標での状態 */
export interface HandState {
  id: number;
  side: 'left' | 'right';
  tracked: boolean;
  /** 握っているか、つまんでいる */
  closed: boolean;
  pinching: boolean;
  /** 握る位置 */
  grip: THREE.Vector3;
  indexTip: THREE.Vector3;
  wrist: THREE.Vector3;
  /** 手のひらの向き */
  palm: THREE.Vector3;
  rayOrigin: THREE.Vector3;
  rayDir: THREE.Vector3;
  /** マウス。つかんだ部品の面上で動かす */
  virtual: boolean;
}

export function createHandState(id: number, side: 'left' | 'right', virtual = false): HandState {
  return {
    id, side, tracked: false, closed: false, pinching: false, grip: V(), indexTip: V(), wrist: V(), palm: V(),
    rayOrigin: V(), rayDir: V(), virtual,
  };
}

interface Joint extends THREE.Object3D { jointRadius?: number }
type HandSpace = THREE.Group & { joints?: Record<string, Joint> };

/** WebXR のハンドトラッキングを読み、握り・つまみ・手のひらの向きに直す */
export class XRHands {
  readonly states: HandState[] = [createHandState(0, 'left'), createHandState(1, 'right')];
  private spaces: HandSpace[] = [];
  private rays: THREE.Group[] = [];
  private models: { mesh?: XRHandMeshModel; root: THREE.Group }[] = [];
  private selecting = [false, false];
  private lostFor = [0, 0];
  private a = V();
  private b = V();
  private q = new THREE.Quaternion();

  constructor(renderer: THREE.WebGLRenderer, private rig: THREE.Object3D, base: string) {
    for (let i = 0; i < 2; i++) {
      const hand = renderer.xr.getHand(i) as unknown as HandSpace;
      const ray = renderer.xr.getController(i);
      rig.add(hand, ray);
      this.spaces.push(hand);
      this.rays.push(ray);
      const root = new THREE.Group();
      rig.add(root);
      this.models.push({ root });
      const on = (type: string, fn: (e: { data?: XRInputSource }) => void) =>
        (ray.addEventListener as (t: string, f: (e: { data?: XRInputSource }) => void) => void)(type, fn);
      on('connected', (e) => {
        const src = e.data;
        if (!src) return;
        if (src.handedness === 'left' || src.handedness === 'right') this.states[i].side = src.handedness;
        if (src.hand) {
          root.clear();
          this.models[i].mesh = new XRHandMeshModel(root as never, hand as never, `${base}hands/`, this.states[i].side, null,
            (o: THREE.Object3D) => o.traverse((c) => {
              if (c instanceof THREE.Mesh) {
                c.material = new THREE.MeshLambertMaterial({ color: 0xb98864 });
                c.castShadow = false;
              }
            }));
        }
      });
      on('disconnected', () => {
        this.states[i].tracked = false;
        this.selecting[i] = false;
      });
      on('selectstart', () => { this.selecting[i] = true; });
      on('selectend', () => { this.selecting[i] = false; });
    }
  }

  update(dt: number): void {
    this.rig.updateMatrixWorld();
    for (let i = 0; i < 2; i++) {
      const st = this.states[i];
      const joints = this.spaces[i].joints;
      const get = (n: JointName) => joints?.[n];
      const wrist = get('wrist');
      const seen = !!wrist && wrist.visible && this.spaces[i].visible;
      const model = this.models[i];
      model.root.visible = seen;
      if (seen) model.mesh?.updateMesh();
      if (!seen) {
        // 一瞬の見失いでは離したことにしない
        this.lostFor[i] += dt;
        if (this.lostFor[i] > 0.45) {
          st.tracked = false;
          st.closed = st.pinching = false;
        }
        continue;
      }
      this.lostFor[i] = 0;
      st.tracked = true;
      const pos = (n: JointName, out: THREE.Vector3) => get(n)!.getWorldPosition(out);
      wrist.getWorldPosition(st.wrist);
      wrist.getWorldQuaternion(this.q);
      st.palm.set(0, -1, 0).applyQuaternion(this.q);
      pos('index-finger-tip', st.indexTip);
      const knuckle = pos('middle-finger-phalanx-proximal', this.a);
      const palmLen = knuckle.distanceTo(st.wrist);
      let curl = 0;
      for (const n of ['middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'] as JointName[]) curl += pos(n, this.b).distanceTo(st.wrist) / palmLen / 3;
      const pinchGap = pos('thumb-tip', this.b).distanceTo(st.indexTip);
      st.pinching = this.selecting[i] || pinchGap < (st.pinching ? 0.032 : 0.018);
      // 開いた手で約 1.9、握ると約 1。境目に幅を持たせてばたつきを防ぐ
      const fist = curl < (st.closed ? 1.52 : 1.32);
      st.closed = fist || st.pinching;
      if (st.pinching && !fist) st.grip.copy(this.b).add(st.indexTip).multiplyScalar(0.5);
      else st.grip.copy(knuckle).addScaledVector(st.palm, 0.03);
      this.rays[i].getWorldPosition(st.rayOrigin);
      this.rays[i].getWorldDirection(st.rayDir).negate();
    }
  }
}
