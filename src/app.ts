import * as THREE from 'three';
import { ShipAudio } from './audio/audio';
import { BridgeCrew } from './bridgeCrew';
import { GunneryRoom } from './gunneryRoom';
import { Lookout } from './lookout';
import { MachineryRoom } from './machineryRoom';
import { createSky, Environment, makeNoiseTexture } from './render/environment';
import { DIAL_INFO, Instruments, telegraphAngle } from './render/instruments';
import { GunFx } from './render/gunfx';
import { Ocean } from './render/ocean';
import { ShipModel, type XYZ, type Zone } from './render/shipModel';
import { FunnelSmoke } from './render/smoke';
import { loadSettings, saveSettings } from './settings';
import { type RoleId, ROLES } from './sim/crew';
import { floorAt, floorHeight } from './sim/floors';
import { SEA_STATES, ShipMotion, WaveField } from './sim/waves';
import { DEG } from './sim/constants';
import { type GunEvent, rangeOf, wrapPi } from './sim/gunnery';
import { createMenu } from './ui/menu';
import { Label, Panel } from './ui/panel';
import { type Grabbable, LeverGrab, RailGrab, WheelGrab } from './xr/grab';
import { createHandState, type HandState, XRHands } from './xr/hands';

const STEP = 1 / 60;
const HINT_MS = 21000;
const SNAP_TURN = Math.PI / 6;
const UP = new THREE.Vector3(0, 1, 0);

type Target =
  | { kind: 'crew'; role: RoleId; at: THREE.Vector3 }
  | { kind: 'floor'; at: THREE.Vector3; label: string; go: THREE.Vector3 };

export class App {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.05, 20000);
  readonly rig = new THREE.Group();
  readonly settings = loadSettings();
  readonly audio: ShipAudio;
  readonly crew: BridgeCrew;
  readonly panel: Panel;
  readonly hands: XRHands;
  /** PC のマウスを手に見立てたもの */
  readonly mouse = createHandState(9, 'right', true);
  readonly motion = new ShipMotion();
  readonly waves = new WaveField();
  model!: ShipModel;
  private env = new Environment();
  private sky: THREE.Mesh;
  private ocean: Ocean;
  private instruments!: Instruments;
  private sun = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 1);
  private subtitle = new Label(1200, 230, 0.95);
  private tip = new Label(900, 200, 0.36);
  private targetLabel = new Label(700, 120, 0.5);
  private marker = new THREE.Group();
  private beam: THREE.Line;
  private fade: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private fadeState: { t: number; run: (() => void) | null } = { t: 1, run: null };
  private grabbables: Grabbable[] = [];
  private wheel!: WheelGrab;
  private levers!: [LeverGrab, LeverGrab];
  private grabs = new Map<number, Grabbable>();
  private aiming = new Map<number, Target | null>();
  private wasPinching = new Map<number, boolean>();
  private wasClosed = new Map<number, boolean>();
  private panelHand: HandState | null = null;
  /** コントローラーのボタンで出したパネル。体に対する位置で持ち、移動しても付いてくる */
  private panelFloat: THREE.Matrix4 | null = null;
  /** パネルを指しているコントローラーと、当たっている点 */
  private pointing = new Map<number, THREE.Vector3>();
  private pointer = 1;
  private turned = false;
  private palmFor = 0;
  private acc = 0;
  private envTimer = 0;
  private shadowDir = new THREE.Vector3();
  private seaMatrix = new THREE.Matrix4();
  private clock = new THREE.Timer();
  private eye = 0;
  private floorY = 0;
  private climbing = false;
  private climbed = false;
  private gaze: { kind: string; t: number } = { kind: '', t: 0 };
  lookout!: Lookout;
  private seaQuat = new THREE.Quaternion();
  zone: Zone = 'deck';
  room!: MachineryRoom;
  gunroom!: GunneryRoom;
  private gunfx!: GunFx;
  /** 外の明るさ。下の部屋にいる間に、照準の像を描くために覚えておく */
  private outdoor = { sun: 0, hemi: 0, sky: new THREE.Color(), ground: new THREE.Color() };
  /** 煙突の上端（外形の寸法から） */
  private smoke = new FunnelSmoke([new THREE.Vector3(0, 13.8, -9.45), new THREE.Vector3(0, 12.8, 9.65)]);
  private wind = new THREE.Vector3();
  private hintUntil = 0;
  onFrame: ((dt: number) => void) | null = null;

  constructor(container: HTMLElement, readonly base: string) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    container.appendChild(this.renderer.domElement);
    addEventListener('resize', () => this.resize());
    this.audio = new ShipAudio(base);
    this.audio.volume = this.settings.volume;
    this.audio.voiceOn = this.settings.voice;
    this.crew = new BridgeCrew(this.audio);
    this.camera.position.y = 1.6;
    this.rig.add(this.camera);
    this.scene.add(this.rig);

    const noise = makeNoiseTexture();
    this.sky = createSky(this.env, noise);
    this.ocean = new Ocean(this.env, noise);
    for (const o of [this.sky, this.ocean.group]) {
      o.matrixAutoUpdate = false;
      this.scene.add(o);
    }
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -17;
    sc.right = sc.top = 17;
    sc.near = 5;
    sc.far = 95;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target, this.hemi);

    this.hands = new XRHands(this.renderer, this.rig, base);
    this.panel = new Panel(900, 1120, 0.33, createMenu({
      crew: this.crew, settings: this.settings, inXR: () => this.renderer.xr.isPresenting,
      possess: (r) => this.possess(r), recenter: () => this.goToStation(this.crew.role),
      eyeOffset: (d) => { this.eye = THREE.MathUtils.clamp(this.eye + d, -0.4, 0.7); this.rig.position.y = this.floorY + this.eye; },
      changed: (w) => this.applySettings(w), hoverNote: () => this.panel.hoverNote,
    }), () => {
      this.audio.tap();
      this.hands.states[this.pointer].pulse(0.35, 18);
    });
    this.scene.add(this.panel.mesh, this.subtitle.mesh, this.tip.mesh, this.targetLabel.mesh);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf3c04a, transparent: true, opacity: 0.9, depthTest: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.22, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    this.marker.add(ring);
    this.marker.visible = false;
    this.beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xf3c04a, transparent: true, opacity: 0.7 }));
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.scene.add(this.marker, this.beam);
    this.fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 1, side: THREE.BackSide, depthTest: false }));
    this.fade.renderOrder = 100;
    this.camera.add(this.fade);
    this.resize();
  }

  async load(onProgress: (f: number) => void): Promise<void> {
    const m = (this.model = await ShipModel.load(this.base, onProgress));
    this.scene.add(m.group);
    this.instruments = new Instruments(m.group, m.layout);
    const l = m.layout;
    this.wheel = new WheelGrab(m.wheel, l.parts.wheel.r, () => {
      this.audio.click();
      this.pulse(this.wheel, 0.3, 14);
    });
    const start = 6;
    this.levers = m.levers.map((g, i) => new LeverGrab(g, start, (n) => {
      this.audio.click(1.4);
      this.pulse(this.levers[i], 0.7, 35);
      this.crew.telegraphMoved(i as 0 | 1, n);
    })) as [LeverGrab, LeverGrab];
    this.crew.bind(this.wheel, this.levers);
    const v = (p: XYZ) => new THREE.Vector3(...p);
    const lines: [THREE.Vector3, THREE.Vector3][] = l.rails.map(([a, b]) => [v(a), v(b)]);
    for (const d of l.ladders) {
      if (d.door) continue;
      for (const s of [-1, 1]) lines.push([new THREE.Vector3(d.x + (s * d.w) / 2, d.y0, d.z), new THREE.Vector3(d.x + (s * d.w) / 2, d.y1, d.z)]);
      for (let y = d.y0 + 0.3; y < d.y1; y += 0.3) lines.push([new THREE.Vector3(d.x - d.w / 2, y, d.z), new THREE.Vector3(d.x + d.w / 2, y, d.z)]);
    }
    const rail = new RailGrab(lines, 0.085, (delta) => {
      this.climbing = true;
      // 一度に大きくは動かさない（手の見失いで飛ばされるのを防ぐ）
      this.rig.position.add(delta.clampLength(0, 0.12));
    }, () => { this.climbing = false; });
    this.lookout = new Lookout(this.crew, m, () => this.audio.click());
    this.ocean.group.add(this.lookout.view.group);
    this.scene.add(this.lookout.scope.group);
    this.room = new MachineryRoom(this.crew, m, { click: (g, k) => {
      this.audio.click(1.1);
      this.pulse(g, k, 30);
    } });
    this.scene.add(this.smoke.group);
    this.gunroom = new GunneryRoom(this.crew, m, { click: (g, k) => {
      this.audio.click(1.1);
      this.pulse(g, k, 35);
    } });
    this.scene.add(this.gunroom.sight.group);
    this.gunfx = new GunFx(m);
    this.scene.add(this.gunfx.ship);
    this.ocean.group.add(this.gunfx.sea);
    this.crew.onGun = (e) => this.onGun(e);
    this.grabbables = [this.wheel, ...this.levers, ...this.lookout.binoculars, ...this.room.grabbables, ...this.gunroom.grabbables, rail];
    this.applySettings('sea');
    this.applySettings('quality');
    this.goToStation('captain');
    this.syncCrewFigures();
  }

  start(): void {
    this.renderer.setAnimationLoop((t) => {
      this.clock.update(t);
      this.frame(Math.min(0.1, this.clock.getDelta()));
    });
  }

  resize(): void {
    if (this.renderer.xr.isPresenting) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  async enterXR(): Promise<void> {
    const beauty = this.settings.quality === 'beauty';
    this.renderer.xr.setFramebufferScaleFactor(beauty ? 1.2 : 0.9);
    const session = await navigator.xr!.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking'] });
    const rates = session.supportedFrameRates;
    if (rates?.includes(72)) void session.updateTargetFrameRate?.(72)?.catch(() => {});
    await this.renderer.xr.setSession(session);
    this.renderer.xr.setFoveation(beauty ? 0.4 : 1);
    this.panel.mesh.visible = false;
    this.panelFloat = null;
    this.camera.near = 0.05;
    // 頭の位置が取れるまで数フレーム待ってから、持ち場に立たせる
    let n = 0;
    const settle = (_: number) => {
      if (++n > 8) {
        this.goToStation(this.crew.role);
        this.hintUntil = performance.now() + HINT_MS;
      } else session.requestAnimationFrame(settle);
    };
    session.requestAnimationFrame(settle);
    session.addEventListener('end', () => {
      this.camera.position.set(0, 1.6, 0);
      this.camera.quaternion.identity();
      this.resize();
      this.goToStation(this.crew.role);
    });
  }

  applySettings(what: 'sea' | 'quality' | 'audio' | 'other'): void {
    const s = this.settings;
    const sea = SEA_STATES[s.sea];
    if (what === 'sea') {
      this.waves.set(sea, s.windFrom);
      this.refreshEnv();
    } else if (what === 'quality') {
      const beauty = s.quality === 'beauty';
      this.model.setQuality(s.quality);
      this.ocean.setDetail(beauty ? 'high' : 'low');
      const size = beauty ? 2048 : 1024;
      if (this.sun.shadow.mapSize.x !== size) {
        this.sun.shadow.mapSize.set(size, size);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
      this.shadowDir.set(0, 0, 0);
      if (this.renderer.xr.isPresenting) this.renderer.xr.setFoveation(beauty ? 0.4 : 1);
      this.refreshEnv();
    } else if (what === 'audio') {
      this.audio.voiceOn = s.voice;
      this.audio.setVolume(s.volume);
    }
    saveSettings(s);
    this.panel.invalidate();
  }

  private refreshEnv(): void {
    const e = this.env;
    e.set(this.settings.hour, SEA_STATES[this.settings.sea]);
    this.sun.color.copy(e.sunColor);
    this.sun.intensity = e.sunIntensity;
    this.hemi.color.copy(e.zenith).lerp(e.horizon, 0.65);
    const peak = Math.max(this.hemi.color.r, this.hemi.color.g, this.hemi.color.b, 0.001);
    // 壁や甲板からの照り返しを含むので、空そのものより白に寄せる
    this.hemi.color.multiplyScalar(1 / peak).lerp(new THREE.Color(1, 0.97, 0.9), 0.6);
    this.hemi.groundColor.copy(this.hemi.color).multiplyScalar(0.62);
    this.hemi.intensity = e.ambient * 2.5;
    this.instruments.setGlow(e.night);
    this.outdoor.sun = this.sun.intensity;
    this.outdoor.hemi = this.hemi.intensity;
    this.outdoor.sky.copy(this.hemi.color);
    this.outdoor.ground.copy(this.hemi.groundColor);
    if (this.zone !== 'deck') {
      // 下の部屋は日が差さず、電灯だけで照らす
      this.sun.intensity = 0;
      this.hemi.color.set(0xffe8c4);
      this.hemi.groundColor.set(0x8a7a60);
      this.hemi.intensity = 3.0;
      this.instruments.setGlow(0.4);
    }
    this.updateLamp();
  }
  private updateLamp(): void {
    const at = this.headPos();
    at.y = this.floorY + 2;
    const d = (p: XYZ) => at.distanceTo(new THREE.Vector3(...p));
    // 砲塔の中の灯りは、中にいるときだけ使う
    const lamps = this.model.layout.lamps.filter((p) => this.inTurret(p[0], p[2], p[1] - 2) === (this.zone === 'turret'));
    const lamp = lamps.reduce((a, b) => (d(b) < d(a) ? b : a));
    if (this.zone === 'deck') this.model.setLamp(this.env.night, lamp);
    else this.model.setLamp(1, lamp, 6);
  }
  private inTurret(x: number, z: number, y: number): boolean {
    const p = this.model.layout.parts.gunroom;
    return Math.abs(x) < 2 && z > p.front - 0.1 && z < p.front + 4.5 && Math.abs(y - p.floor) < 0.4;
  }
  private updateZone(): void {
    const head = this.headPos();
    const zone: Zone = this.floorY <= 0 ? (head.z > 6 ? 'engine' : 'boiler') : this.inTurret(head.x, head.z, this.floorY) ? 'turret' : 'deck';
    if (zone === this.zone) return;
    this.zone = zone;
    this.showZone(zone);
    this.shadowDir.set(0, 0, 0);
    this.refreshEnv();
  }
  private showZone(zone: Zone): void {
    for (const [name, g] of Object.entries(this.model.zones)) g.visible = name === zone;
    this.ocean.group.visible = this.sky.visible = this.smoke.group.visible = this.gunfx.ship.visible = zone === 'deck';
  }
  /** 砲塔の中から照準の像を描く間だけ、外を見える状態にする */
  private drawSight(): void {
    const sun = this.sun.intensity, hemi = this.hemi.intensity;
    const sky = this.hemi.color.clone(), ground = this.hemi.groundColor.clone();
    this.showZone('deck');
    this.sun.intensity = this.outdoor.sun;
    this.hemi.intensity = this.outdoor.hemi;
    this.hemi.color.copy(this.outdoor.sky);
    this.hemi.groundColor.copy(this.outdoor.ground);
    this.gunroom.sight.render(this.renderer, this.scene);
    this.showZone(this.zone);
    this.sun.intensity = sun;
    this.hemi.intensity = hemi;
    this.hemi.color.copy(sky);
    this.hemi.groundColor.copy(ground);
  }

  private onGun(e: GunEvent): void {
    this.gunfx.event(e, this.crew.ship);
    const inside = this.zone !== 'deck';
    if (e.type === 'fire') {
      this.audio.boom(inside ? 0.55 : 0.8, 0, inside);
      for (const h of this.hands.states) h.pulse(this.zone === 'turret' ? 1 : 0.35, 90);
    } else if (e.type === 'hit') {
      const d = rangeOf(this.crew.ship, e.x, e.z);
      this.audio.boom(e.torpedo ? 0.5 : 0.22, d / 340, true);
    }
  }

  // --- 移動と憑依 ---

  private headPos(out = new THREE.Vector3()): THREE.Vector3 {
    return this.camera.getWorldPosition(out);
  }
  /** 頭の水平位置が at、向きが yaw（省略時はそのまま）になるよう体を移す */
  placeAt(at: THREE.Vector3, yaw?: number): void {
    if (yaw !== undefined) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const head = Math.atan2(-f.x, -f.z);
      this.rig.rotation.y = this.renderer.xr.isPresenting ? yaw - head : yaw;
      if (!this.renderer.xr.isPresenting) this.look(0, -0.08);
    }
    const local = this.camera.position.clone().applyAxisAngle(UP, this.rig.rotation.y);
    this.floorY = at.y;
    this.rig.position.set(at.x - local.x, at.y + this.eye, at.z - local.z);
    this.rig.updateMatrixWorld(true);
    this.updateLamp();
  }
  goToStation(role: RoleId): void {
    const s = this.model.layout.stations[role];
    this.placeAt(new THREE.Vector3(...s.pos), s.yaw);
  }
  private blink(run: () => void): void {
    this.fadeState = { t: 0, run };
  }
  possess(role: RoleId): void {
    if (role === this.crew.role) return;
    for (const id of [...this.grabs.keys()]) this.drop(id);
    this.blink(() => {
      this.crew.possess(role);
      this.syncCrewFigures();
      this.goToStation(role);
      this.panel.invalidate();
    });
  }
  private syncCrewFigures(): void {
    for (const r of ROLES) this.model.crew[r.id].visible = r.id !== this.crew.role;
  }

  /** その場所に立てるか。艦の床の範囲と障害物で判定する */
  walkable(x: number, z: number, y: number): string | null {
    const l = this.model.layout;
    for (const o of l.obstacles) if (Math.abs(o.y - y) < 0.1 && Math.hypot(x - o.x, z - o.z) < o.r) return null;
    return floorAt(l.floors, x, z, y)?.floor.name ?? null;
  }

  private aim(ray: THREE.Ray): Target | null {
    const head = this.headPos();
    let best: Target | null = null;
    let bestT = Infinity;
    const a = new THREE.Vector3();
    for (const r of ROLES) {
      if (r.id === this.crew.role) continue;
      const p = this.model.layout.stations[r.id].pos;
      if (Math.abs(p[1] - this.floorY) > 0.5) continue;
      if (Math.hypot(p[0] - head.x, p[2] - head.z) > 6) continue;
      // 砲塔の壁越しには選べない
      if (this.inTurret(p[0], p[2], p[1]) !== (this.zone === 'turret')) continue;
      const d = Math.sqrt(ray.distanceSqToSegment(new THREE.Vector3(p[0], p[1] + 0.2, p[2]), new THREE.Vector3(p[0], p[1] + 1.65, p[2]), a));
      const t = a.sub(ray.origin).length();
      if (d < 0.27 && t < bestT) {
        bestT = t;
        best = { kind: 'crew', role: r.id, at: new THREE.Vector3(...p) };
      }
    }
    if (best) return best;
    const l = this.model.layout;
    // 梯子を指すと、上の階・下の階へ移る
    const on = new THREE.Vector3();
    for (const d of l.ladders) {
      // 扉は高さがほぼ同じなので、内か外かで行き先を決める
      const low = d.door ? this.zone !== 'turret' : Math.abs(this.floorY - d.bottom[1]) < 0.6;
      if (d.door ? Math.abs(this.floorY - d.bottom[1]) >= 0.6 : !low && Math.abs(this.floorY - d.top[1]) >= 0.6) continue;
      const dist = Math.sqrt(ray.distanceSqToSegment(new THREE.Vector3(d.x, d.y0, d.z), new THREE.Vector3(d.x, d.y1, d.z), on));
      const t = on.distanceTo(ray.origin);
      if (dist < 0.35 && t < 8 && t < bestT && head.distanceTo(on) < 8) {
        bestT = t;
        const go = new THREE.Vector3(...(low ? d.top : d.bottom));
        best = { kind: 'floor', at: new THREE.Vector3(d.x, this.floorY + 0.02, d.z), go, label: low ? d.up : d.down };
      }
    }
    if (best) return best;
    for (const f of l.floors) {
      if ((f.room === 'turret') !== (this.zone === 'turret')) continue;
      // 甲板は傾いているので、当たった場所の高さで引き直す
      let y = floorHeight(f, head.z);
      let t = 0;
      const p = new THREE.Vector3();
      for (let i = 0; i < 3; i++) {
        t = (y - ray.origin.y) / ray.direction.y;
        if (!(t > 0)) break;
        y = floorHeight(f, ray.at(t, p).z);
      }
      if (!(t > 0) || ray.direction.y > 0 || t > 20 || t > bestT) continue;
      // 梯子なしで移れるのは、ひと続きの甲板の中だけ
      if (Math.abs(y - this.floorY) > (f.curve ? 1.2 : 0.5)) continue;
      if (this.walkable(p.x, p.z, y) === f.name) {
        bestT = t;
        best = { kind: 'floor', at: p.clone().setY(y + 0.02), go: p.clone().setY(y), label: '' };
      }
    }
    return best;
  }
  private act(t: Target): void {
    this.audio.tap();
    if (t.kind === 'crew') this.possess(t.role);
    else this.blink(() => this.placeAt(t.go));
  }

  // --- 手の操作 ---

  private drop(id: number): void {
    const g = this.grabs.get(id);
    if (!g) return;
    this.grabs.delete(id);
    g.end(this.allHands().find((h) => h.id === id)!);
  }
  /** その部品を握っている手を振動させる */
  private pulse(g: Grabbable, strength: number, ms: number): void {
    for (const h of this.hands.states) if (this.grabs.get(h.id) === g) h.pulse(strength, ms);
  }
  private allHands(): HandState[] {
    return [...this.hands.states, this.mouse];
  }

  private updateHand(h: HandState): void {
    const pinched = h.pinching && !this.wasPinching.get(h.id);
    const released = !h.pinching && !!this.wasPinching.get(h.id);
    const closedNow = h.closed && !this.wasClosed.get(h.id);
    this.wasPinching.set(h.id, h.pinching);
    this.wasClosed.set(h.id, h.closed);
    const held = this.grabs.get(h.id);
    if (held) {
      if (!h.closed || !held.move(h)) this.drop(h.id);
      return;
    }
    if (!h.tracked) {
      this.aiming.delete(h.id);
      return;
    }
    const ray = new THREE.Ray(h.rayOrigin, h.rayDir);
    // 0. コントローラーは、パネルを指していればそちらを先に扱う
    if (h.controller && this.panel.mesh.visible) {
      const other = [...this.pointing.keys()].some((id) => id !== h.id);
      if (pinched) this.pointer = h.id;
      // 両手で指しているときは、最後に押した手だけが効く
      const t = other && this.pointer !== h.id ? null : this.panel.ray(ray, pinched);
      if (t !== null) {
        this.pointer = h.id;
        this.pointing.clear();
        if (this.panel.mesh.visible) this.pointing.set(h.id, ray.at(t, new THREE.Vector3()));
        this.aiming.delete(h.id);
        return;
      }
      if (this.pointing.delete(h.id)) this.panel.clearHover();
    }
    // 1. 近くの部品をつかむ
    if (closedNow) {
      let best: Grabbable | null = null;
      let bd = Infinity;
      for (const g of this.grabbables) {
        if (h.virtual) {
          if (!g.project(ray, h.grip) || h.grip.distanceTo(h.rayOrigin) > 1.6) continue;
        }
        const d = g.reach(h.grip);
        if (d !== null && d < bd) {
          bd = d;
          best = g;
        }
      }
      if (best) {
        if (h.virtual) best.project(ray, h.grip);
        best.start(h);
        this.grabs.set(h.id, best);
        this.audio.click(1.2);
        h.pulse(0.5, 25);
        return;
      }
    }
    // 2. 操作パネル。出している側の手では操作しない
    if (this.panel.mesh.visible && h !== this.panelHand && !h.controller) {
      if (!h.virtual && this.panel.poke(h.id, h.indexTip)) return;
      if (h.virtual || h.pinching || pinched) {
        if (this.panel.ray(ray, pinched) !== null) {
          this.aiming.delete(h.id);
          return;
        }
      }
    }
    if (h === this.panelHand) return;
    // 3. つまんでいる間は行き先を示し、離すと移る
    if (h.virtual) return; // マウスは pc.ts が処理する
    if (pinched) this.aiming.set(h.id, null);
    if (h.pinching && this.aiming.has(h.id)) this.aiming.set(h.id, this.aim(ray));
    if (released && this.aiming.has(h.id)) {
      const t = this.aiming.get(h.id);
      this.aiming.delete(h.id);
      if (t) this.act(t);
    }
  }

  private setBeam(from: THREE.Vector3, to: THREE.Vector3): void {
    const pos = this.beam.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, from.x, from.y, from.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
  }
  private showAim(): void {
    let shown = false;
    for (const [id, t] of this.aiming) {
      const h = this.allHands().find((x) => x.id === id)!;
      const to = t ? (t.kind === 'crew' ? t.at.clone().setY(t.at.y + 1.1) : t.at) : h.rayOrigin.clone().addScaledVector(h.rayDir, 2.5);
      this.setBeam(h.rayOrigin, to);
      this.beam.visible = !h.virtual;
      this.marker.visible = !!t;
      if (t) {
        this.marker.position.copy(t.at).setY(t.at.y + 0.01);
        const text = t.kind === 'crew' ? `${ROLES.find((r) => r.id === t.role)!.name}に憑依` : t.label;
        this.targetLabel.set(text ? [{ text }] : []);
        const p = t.at.clone().setY(t.at.y + (t.kind === 'crew' ? 1.82 : 0.4));
        this.targetLabel.mesh.position.copy(p);
        this.targetLabel.mesh.quaternion.copy(this.camera.getWorldQuaternion(new THREE.Quaternion()));
      }
      shown = true;
      if (t) break;
    }
    if (!shown) {
      const [hit] = this.pointing;
      this.beam.visible = !!hit;
      if (hit) this.setBeam(this.hands.states[hit[0]].rayOrigin, hit[1]);
    }
    if (!shown || ![...this.aiming.values()].some(Boolean)) {
      this.marker.visible = false;
      this.targetLabel.mesh.visible = false;
    }
  }
  /** PC 用: マウスの先にある行き先を示し、click なら移る */
  mouseAim(click: boolean): void {
    const t = this.aim(new THREE.Ray(this.mouse.rayOrigin, this.mouse.rayDir));
    if (click) {
      this.aiming.delete(this.mouse.id);
      if (t) this.act(t);
    } else if (t && (t.kind === 'crew' || t.label)) this.aiming.set(this.mouse.id, t);
    else this.aiming.delete(this.mouse.id);
  }
  isGrabbing(h: HandState): boolean {
    return this.grabs.has(h.id);
  }
  heldBy(h: HandState): Grabbable[] {
    const g = this.grabs.get(h.id);
    return g ? [g] : [];
  }

  /** 手のひらを顔に向けると、その手首にパネルが開く */
  private updatePanel(dt: number): void {
    if (!this.renderer.xr.isPresenting) {
      this.panelHand = null;
      return;
    }
    const head = this.headPos();
    const pads = this.hands.states.filter((h) => h.controller && h.tracked);
    const pressed = pads.find((h) => h.menu);
    if (pressed) {
      const open = !this.panel.mesh.visible;
      this.panelHand = null;
      this.panelFloat = open ? this.floatAhead(head) : null;
      this.panel.mesh.visible = open;
      this.panel.clearHover();
      this.panel.invalidate();
      this.pointing.clear();
      this.audio.tap();
      pressed.pulse(0.35, 18);
    }
    if (this.panelFloat) {
      const m = this.panel.mesh;
      const place = () => this.panelFloat!.clone().premultiply(this.rig.matrixWorld).decompose(m.position, m.quaternion, m.scale);
      this.rig.updateMatrixWorld();
      place();
      // 部屋の中を実際に歩いて離れたら、目の前へ出し直す
      if (m.position.distanceTo(head) > 1.1) {
        this.panelFloat = this.floatAhead(head);
        place();
      }
      // コントローラーを置いたら閉じ、素手の操作へ戻す
      if (!this.hands.states.some((h) => h.controller)) {
        this.panelFloat = null;
        m.visible = false;
        this.pointing.clear();
      }
      return;
    }
    const facing = (h: HandState) => {
      const to = head.clone().sub(h.wrist);
      const d = to.length();
      return h.tracked && !h.controller && !h.closed && !this.grabs.has(h.id) && d < 0.75 ? h.palm.dot(to.divideScalar(d)) : -1;
    };
    if (this.panelHand) {
      const h = this.panelHand;
      this.palmFor = facing(h) > 0.35 ? 0 : this.palmFor + dt;
      if (this.palmFor > 0.35) {
        this.panelHand = null;
        this.panel.mesh.visible = false;
        this.palmFor = 0;
        return;
      }
      this.placePanel(h, head, 1 - Math.exp(-dt * 9));
    } else {
      const h = this.hands.states.find((x) => facing(x) > 0.78);
      this.palmFor = h ? this.palmFor + dt : 0;
      if (h && this.palmFor > 0.22) {
        this.panelHand = h;
        this.palmFor = 0;
        this.panel.mesh.visible = true;
        this.panel.clearHover();
        this.panel.invalidate();
        this.placePanel(h, head, 1);
        this.audio.tap();
      }
    }
  }
  /** 顔の正面、少し下にパネルを置く。体（rig）から見た位置で返す */
  private floatAhead(head: THREE.Vector3): THREE.Matrix4 {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
    const at = head.clone().addScaledVector(f, 0.55).add(new THREE.Vector3(0, -0.14, 0));
    const world = new THREE.Matrix4().lookAt(head, at, UP).setPosition(at);
    this.rig.updateMatrixWorld();
    return world.premultiply(this.rig.matrixWorld.clone().invert());
  }
  private placePanel(h: HandState, head: THREE.Vector3, k: number): void {
    const m = this.panel.mesh;
    const right = new THREE.Vector3().subVectors(head, h.wrist).cross(UP).normalize().negate();
    // 手のひらの内側・上へずらし、もう片方の手で押しやすくする
    const at = h.wrist.clone().addScaledVector(right, h.side === 'left' ? 0.17 : -0.17).add(new THREE.Vector3(0, 0.2, 0));
    m.position.lerp(at, k);
    const look = new THREE.Matrix4().lookAt(head, m.position, UP);
    m.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(look), k);
  }
  togglePanelPC(): void {
    this.panel.mesh.visible = !this.panel.mesh.visible;
    this.panel.invalidate();
  }

  /** PC の視点 */
  private pcYaw = 0;
  private pcPitch = 0;
  look(yaw: number, pitch: number, relative = false): void {
    this.pcYaw = relative ? this.pcYaw + yaw : yaw;
    this.pcPitch = THREE.MathUtils.clamp(relative ? this.pcPitch + pitch : pitch, -1.45, 1.45);
    this.camera.rotation.set(this.pcPitch, this.pcYaw, 0, 'YXZ');
  }
  /** PC と左スティックの歩行。床の外へは出ない */
  walk(forward: number, right: number, dt: number): void {
    const face = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const y = this.rig.rotation.y + Math.atan2(-face.x, -face.z);
    const v = 1.7 * dt;
    const dx = (-Math.sin(y) * forward + Math.cos(y) * right) * v;
    const dz = (-Math.cos(y) * forward - Math.sin(y) * right) * v;
    const h = this.headPos();
    const ok = (x: number, z: number) => this.walkable(x, z, this.floorY);
    if (!ok(h.x, h.z)) {
      // 障害物の縁に立っているときや、体が壁の外へ出たときは、床へ戻る向きにだけ動ける
      const len = Math.hypot(dx, dz) || 1;
      if (![0.15, 0.3, 0.45, 0.6, 0.8].some((k) => ok(h.x + (dx / len) * k, h.z + (dz / len) * k))) return;
      this.rig.position.x += dx;
      this.rig.position.z += dz;
      return;
    }
    if (ok(h.x + dx, h.z)) this.rig.position.x += dx;
    if (ok(this.headPos().x, h.z + dz)) this.rig.position.z += dz;
    // 舷弧のある甲板では、歩いた先の高さに合わせる
    const at = this.headPos();
    const floor = floorAt(this.model.layout.floors, at.x, at.z, this.floorY);
    if (floor) this.floorY = floor.y;
  }

  /** 左スティックで歩き、右スティックで向きを 30 度ずつ変える */
  private updateSticks(dt: number): void {
    // 移動の暗転中や、何かを握っている間は動かさない
    if (this.climbing || this.grabs.size || this.fadeState.run) return;
    let turn = 0;
    for (const h of this.hands.states) {
      if (!h.controller || !h.tracked) continue;
      if (h.side === 'left') {
        if (h.stick.x || h.stick.y) this.walk(-h.stick.y, h.stick.x, dt);
      } else turn = h.stick.x;
    }
    if (Math.abs(turn) < 0.4) this.turned = false;
    else if (Math.abs(turn) > 0.7 && !this.turned) {
      this.turned = true;
      const at = this.headPos().setY(this.floorY);
      this.rig.rotation.y -= Math.sign(turn) * SNAP_TURN;
      this.placeAt(at);
    }
  }

  /** 梯子や手すりを離したら、近い床へ降ろす。ふだんは床の高さへなめらかに寄せる */
  private settle(dt: number): void {
    if (this.climbing) {
      this.climbed = true;
      return;
    }
    if (this.climbed) {
      this.climbed = false;
      this.land();
    }
    const d = this.floorY + this.eye - this.rig.position.y;
    if (Math.abs(d) > 0.001) this.rig.position.y += d * (1 - Math.exp(-dt * 10));
  }
  private land(): void {
    const h = this.headPos();
    const feet = this.rig.position.y - this.eye;
    const l = this.model.layout;
    const here = floorAt(l.floors, h.x, h.z, feet, 1.3);
    if (here) {
      this.floorY = here.y;
      this.updateLamp();
      return;
    }
    // 床の無いところで離したら、近い梯子の上か下へ降ろす
    const ends = l.ladders.filter((d) => !d.door).flatMap((d) => [d.bottom, d.top]);
    const near = (p: XYZ) => Math.hypot(p[0] - h.x, p[2] - h.z) + Math.abs(p[1] - feet) * 2;
    const go = new THREE.Vector3(...ends.reduce((a, b) => (near(b) < near(a) ? b : a)));
    this.floorY = go.y;
    this.blink(() => this.placeAt(go));
  }

  // --- 毎フレーム ---

  private frame(dt: number): void {
    this.updateZone();
    this.onFrame?.(dt);
    this.hands.update(dt);
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.waves.time += STEP;
      this.crew.step(STEP);
      this.motion.step(this.waves, this.crew.ship, STEP);
    }
    this.updateSticks(dt);
    this.updatePanel(dt);
    for (const h of this.hands.states) this.updateHand(h);
    this.updateHand(this.mouse);
    this.settle(dt);
    this.showAim();
    this.updateWorld(dt);
    this.lookout.update(dt, this.headPos(), this.seaQuat, this.waves, () => {
      this.audio.bell(1, 1.6);
      for (const h of this.hands.states) if (this.grabs.has(h.id)) h.pulse(0.8, 60);
    });
    this.updateLabels(dt);
    this.updateFade(dt);
    this.lookout.render(this.renderer, this.scene);
    if (this.gunroom.sightDue) this.drawSight();
    this.renderer.render(this.scene, this.camera);
  }

  private updateWorld(dt: number): void {
    const s = this.crew.ship;
    const k = this.settings.motion;
    this.settings.hour = (this.settings.hour + dt / 3600) % 24;
    this.envTimer += dt;
    if (this.envTimer > 20) {
      this.envTimer = 0;
      this.refreshEnv();
    }
    this.env.uniforms.uTime.value = this.waves.time;
    // 艦を固定し、海と空を逆に動かす。部屋の床と艦の床が常に一致する
    const e = new THREE.Euler(this.motion.pitch * k, -s.heading, -this.motion.roll * k, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(e);
    this.seaMatrix.compose(new THREE.Vector3(0, this.motion.heave * k, 0), q, new THREE.Vector3(1, 1, 1)).invert();
    this.ocean.group.matrix.copy(this.seaMatrix);
    this.ocean.group.matrixWorldNeedsUpdate = true;
    this.ocean.update(this.waves, s, SEA_STATES[this.settings.sea].wind, this.seaMatrix);
    q.invert();
    this.sky.matrix.makeRotationFromQuaternion(q);
    this.sky.matrixWorldNeedsUpdate = true;

    this.seaQuat.setFromRotationMatrix(this.seaMatrix);
    const head0 = this.headPos();

    // 影は見ている場所のまわりだけに落とす
    const head = this.headPos();
    const around = new THREE.Vector3(Math.round(head.x / 4) * 4, Math.round(this.floorY), Math.round(head.z / 8) * 8);
    if (!around.equals(this.sun.target.position)) {
      this.sun.target.position.copy(around);
      this.sun.target.updateMatrixWorld();
      this.shadowDir.set(0, 0, 0);
    }

    const dir = this.env.sunDir.clone().applyQuaternion(q);
    if (dir.angleTo(this.shadowDir) > (this.settings.quality === 'beauty' ? 0.004 : 0.014) || !this.shadowDir.lengthSq()) {
      this.shadowDir.copy(dir);
      this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 50);
      this.renderer.shadowMap.needsUpdate = true;
    }

    const m = this.model;
    m.wheel.rotation.z = -this.wheel.angle;
    this.levers.forEach((l, i) => {
      const o = m.levers[i];
      o.rotation.z += (-telegraphAngle(l.index) - o.rotation.z) * (1 - Math.exp(-dt * 12));
    });
    const plant = this.crew.machinery;
    const gun = this.crew.gunnery;
    const sol = gun.solution;
    this.instruments.update(s, this.motion.roll * k, this.settings.hour, this.crew.reply, { pressure: plant.pressure, fan: plant.fan, lit: plant.lit, order: this.crew.engineOrder }, {
      train: sol ? wrapPi(sol.train - gun.train) : 0, elev: sol ? sol.elev - gun.elev : 0,
      torpedo: gun.torpedoSolution === null ? 0 : wrapPi(gun.torpedoSolution - gun.mountTrain),
    });
    this.gunroom.update(dt, head0, this.seaQuat, this.zone);
    this.gunfx.update(dt, gun, s, this.crew.role);
    this.room.update(dt, this.zone === 'boiler');
    if (this.zone === 'deck') {
      const w = SEA_STATES[this.settings.sea].wind;
      const to = (this.settings.windFrom + 180) * DEG;
      this.wind.set(Math.sin(to) * w - Math.sin(s.heading) * s.u, 0, -Math.cos(to) * w + Math.cos(s.heading) * s.u).applyQuaternion(this.seaQuat);
      this.smoke.update(dt, this.wind, plant.smoke, THREE.MathUtils.clamp(1 - this.env.night, 0, 1));
    }
    // 見えない階の計器は描かない
    for (const d of this.instruments.dials) {
      // 砲塔の計器は、砲塔の中でだけ描く
      const inside = d.kind === 'train' || d.kind === 'elev';
      d.group.visible = d.y > this.floorY && d.y < this.floorY + 2.3 && (inside ? this.zone === 'turret' : this.zone !== 'turret');
    }

    const here = floorAt(this.model.layout.floors, head.x, head.z, this.floorY)?.floor;
    const outside = here?.outdoor ? 1 : this.floorY > 9 ? THREE.MathUtils.smoothstep(head.z, -24, -22.5) * 0.75 + 0.25 : 0;
    this.audio.update((s.rpmPort + s.rpmStbd) / 2, Math.abs(s.u), SEA_STATES[this.settings.sea].wind, SEA_STATES[this.settings.sea].height, outside);
    this.audio.machinery(this.zone, plant.fan, plant.lit / 8, Math.abs(s.rpmPort + s.rpmStbd) / 760, plant.blowing);
  }

  private panelTimer = 0;
  private updateLabels(dt: number): void {
    const head = this.headPos();
    const hq = this.camera.getWorldQuaternion(new THREE.Quaternion());
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(hq);
    const xr = this.renderer.xr.isPresenting;

    const lines: { text: string; color?: string; px?: number }[] = [];
    const c = this.crew.caption;
    if (this.settings.subtitles && c) lines.push({ text: `${c.who}「${c.text}」`, px: 50 });
    if (performance.now() < this.hintUntil) {
      const seen = this.hands.states.filter((h) => h.tracked);
      const step = Math.min(2, Math.floor((1 - (this.hintUntil - performance.now()) / HINT_MS) * 3));
      const text = !seen.length ? 'コントローラーを持つか、素手を前に出してください'
        : seen.some((h) => h.controller)
          ? ['A・B・X・Y ボタンで、号令のパネルが開きます', 'トリガーで決定と移動、グリップで舵輪や梯子を握ります', '左スティックで歩き、右スティックで向きを変えます'][step]
          : '手のひらを顔に向けると、号令のパネルが開きます';
      lines.push({ text, px: 38, color: '#ffe9b0' });
    }
    if (this.settings.notes && this.crew.guide) lines.push({ text: this.crew.guide, px: 38, color: '#ffe9b0' });
    this.subtitle.set(lines);
    const sub = this.subtitle.mesh;
    if (sub.visible) {
      const flat = f.clone().setY(0).normalize();
      const at = xr
        ? head.clone().addScaledVector(flat, 1.25).add(new THREE.Vector3(0, this.panelFloat ? -0.98 : -0.66, 0)) // 目の前のパネルに重ねない
        : head.clone().add(new THREE.Vector3(0, -0.5, -1.15).applyQuaternion(hq));
      sub.position.lerp(at, xr && sub.position.distanceTo(at) < 2 ? 1 - Math.exp(-dt * 3.5) : 1);
      if (xr) sub.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(head, sub.position, UP));
      else sub.quaternion.copy(hq);
    }

    // 計器を見つめると説明が出る
    let kind = '';
    let spot: THREE.Object3D | null = null;
    if (this.settings.notes && !this.panel.mesh.visible) {
      let best = 0.991;
      for (const d of this.instruments.dials) {
        if (!d.group.visible) continue;
        const to = d.group.getWorldPosition(new THREE.Vector3()).sub(head);
        const dist = to.length();
        const cos = to.divideScalar(dist).dot(f);
        if (dist < 2.6 && cos > best) {
          best = cos;
          kind = d.kind;
          spot = d.group;
        }
      }
    }
    this.gaze = kind === this.gaze.kind ? { kind, t: this.gaze.t + dt } : { kind, t: 0 };
    if (kind && spot && this.gaze.t > 0.7) {
      const info = DIAL_INFO[kind];
      this.tip.set([{ text: info.title, px: 46, color: '#f3dfa6' }, { text: info.note, px: 32 }]);
      const p = spot.getWorldPosition(new THREE.Vector3());
      this.tip.mesh.position.copy(p).add(new THREE.Vector3(0, kind.startsWith('telegraph') ? 0.34 : -0.22, 0.06));
      this.tip.mesh.quaternion.copy(hq);
    } else this.tip.set([]);

    if (this.panel.mesh.visible) {
      if (!xr) {
        const m = this.panel.mesh;
        const vh = Math.tan((this.camera.fov * Math.PI) / 360) * 0.52;
        m.position.copy(head).add(new THREE.Vector3(vh * this.camera.aspect - 0.185, 0, -0.52).applyQuaternion(hq));
        m.scale.setScalar(Math.min(1, (vh * 1.94) / this.panel.height));
        m.quaternion.copy(hq);
      } else this.panel.mesh.scale.setScalar(1);
      this.panelTimer += dt;
      if (this.panelTimer > 0.25) {
        this.panelTimer = 0;
        this.panel.invalidate();
      }
      this.panel.render();
    }
  }

  private updateFade(dt: number): void {
    const f = this.fadeState;
    f.t = Math.min(1, f.t + dt / 0.34);
    if (f.run && f.t >= 0.5) {
      const run = f.run;
      f.run = null;
      run();
    }
    const o = f.t < 0.5 && f.run ? f.t * 2 : (1 - f.t) * 2;
    this.fade.material.opacity = o;
    this.fade.visible = o > 0.01;
  }
}
