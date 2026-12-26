import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { XRHandMeshModel } from 'three/examples/jsm/webxr/XRHandMeshModel.js';

const V = () => new THREE.Vector3();
type JointName = 'wrist' | 'thumb-tip' | 'index-finger-tip' | 'index-finger-phalanx-proximal' | 'middle-finger-phalanx-proximal'
  | 'middle-finger-tip' | 'ring-finger-tip' | 'pinky-finger-tip' | 'pinky-finger-phalanx-proximal';

/** 1 つの手（素手・コントローラー、または PC のマウスを手に見立てたもの）の、艦の座標での状態 */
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
  /** コントローラーを持っている */
  controller: boolean;
  /** スティック。右と手前が正 */
  stick: { x: number; y: number };
  /** A / B / X / Y を押した瞬間だけ true */
  menu: boolean;
  /** 振動。素手では何もしない */
  pulse: (strength: number, ms: number) => void;
}

export function createHandState(id: number, side: 'left' | 'right', virtual = false): HandState {
  return {
    id, side, tracked: false, closed: false, pinching: false, grip: V(), indexTip: V(), wrist: V(), palm: V(),
    rayOrigin: V(), rayDir: V(), virtual,
    controller: false, stick: { x: 0, y: 0 }, menu: false, pulse: () => {},
  };
}

interface Joint extends THREE.Object3D { jointRadius?: number }
type HandSpace = THREE.Group & { joints?: Record<string, Joint> };

/** WebXR の素手とコントローラーを読み、握り・つまみ・手のひらの向きに直す。持ち替えは自動で切り替わる */
export class XRHands {
  readonly states: HandState[] = [createHandState(0, 'left'), createHandState(1, 'right')];
  private spaces: HandSpace[] = [];
  private rays: THREE.Group[] = [];
  private grips: THREE.Group[] = [];
  private sources: (XRInputSource | null)[] = [null, null];
  private menuDown = [false, false];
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
      const grip = renderer.xr.getControllerGrip(i);
      const pad = new THREE.Group(); // コントローラーの形
      grip.add(pad);
      rig.add(hand, ray, grip);
      this.grips.push(grip);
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
        const st = this.states[i];
        st.controller = !src.hand && !!src.gamepad;
        this.sources[i] = src;
        // 押したまま持ち替えても、つかんだことにしない
        st.closed = st.pinching = this.selecting[i] = false;
        this.menuDown[i] = true;
        pad.clear();
        root.clear();
        if (st.controller) {
          st.pulse = (strength, ms) => { void src.gamepad?.hapticActuators?.[0]?.pulse(strength, ms); };
          void this.loadPad(`${base}controllers/${st.side}.glb`).then((m) => {
            if (this.sources[i] === src) pad.add(m);
          }).catch((e) => console.warn('コントローラーの形を読み込めませんでした', e));
        } else st.pulse = () => {};
        if (src.hand) {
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
        const st = this.states[i];
        st.tracked = st.menu = false;
        st.stick.x = st.stick.y = 0;
        this.sources[i] = null;
        this.selecting[i] = false;
        pad.clear();
      });
      on('selectstart', () => { this.selecting[i] = true; });
      on('selectend', () => { this.selecting[i] = false; });
    }
  }

  private async loadPad(url: string): Promise<THREE.Object3D> {
    const { scene } = await new GLTFLoader().loadAsync(url);
    scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      o.material = new THREE.MeshLambertMaterial({ map: m.map, color: m.color });
      o.castShadow = false;
    });
    return scene;
  }

  /** コントローラー。見えていれば true */
  private readPad(i: number): boolean {
    const st = this.states[i];
    const pad = this.sources[i]?.gamepad;
    st.menu = false;
    if (!pad || !this.grips[i].visible) {
      st.stick.x = st.stick.y = 0;
      return false;
    }
    const value = (n: number) => pad.buttons[n]?.value ?? 0;
    st.pinching = value(0) > (st.pinching ? 0.35 : 0.6);
    st.closed = st.pinching || value(1) > (st.closed ? 0.35 : 0.6);
    const down = !!(pad.buttons[4]?.pressed || pad.buttons[5]?.pressed);
    st.menu = down && !this.menuDown[i];
    this.menuDown[i] = down;
    const dead = (v = 0) => (Math.abs(v) < 0.18 ? 0 : v);
    st.stick.x = dead(pad.axes[2]);
    st.stick.y = dead(pad.axes[3]);
    this.grips[i].getWorldPosition(st.grip);
    st.wrist.copy(st.grip);
    st.indexTip.copy(st.grip);
    this.rays[i].getWorldPosition(st.rayOrigin);
    this.rays[i].getWorldDirection(st.rayDir).negate();
    return true;
  }

  update(dt: number): void {
    this.rig.updateMatrixWorld();
    for (let i = 0; i < 2; i++) {
      const st = this.states[i];
      const joints = this.spaces[i].joints;
      const get = (n: JointName) => joints?.[n];
      const wrist = get('wrist');
      const handSeen = !st.controller && !!wrist && wrist.visible && this.spaces[i].visible;
      const seen = st.controller ? this.readPad(i) : handSeen;
      const model = this.models[i];
      model.root.visible = handSeen;
      if (handSeen) model.mesh?.updateMesh();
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
      if (!handSeen || !wrist) continue;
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
