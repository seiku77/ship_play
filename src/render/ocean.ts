import * as THREE from 'three';
import { SHIP } from '../sim/constants';
import type { ShipState } from '../sim/shipDynamics';
import { WAVE_COUNT, type WaveField } from '../sim/waves';
import { type Environment, SKY_GLSL } from './environment';

const WAVE_GLSL = /* glsl */ `
#define NW ${WAVE_COUNT}
uniform vec4 uW[NW]; // 進行方向 x, z, 波数, 振幅
uniform vec2 uP[NW]; // 位相, 尖り
// p: 艦を原点とし北を -z とする水平位置。sp: 頂点の間隔（細かい波を消して折り返しを防ぐ）
vec3 waveAt(vec2 p, float sp, out vec3 n) {
  vec3 o = vec3(0.0); n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < NW; i++) {
    vec4 w = uW[i];
    float a = w.w * (1.0 - smoothstep(0.18, 0.42, sp * w.z / 6.2832));
    float th = w.z * dot(w.xy, p) + uP[i].x;
    float s = sin(th), c = cos(th);
    o += vec3(w.x * c * uP[i].y * a, a * s, w.y * c * uP[i].y * a);
    n.xz -= w.xy * w.z * a * c;
  }
  return o;
}
`;

export type OceanDetail = 'low' | 'high';

function polarGrid(rings: number, segs: number, rMax: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const sp: number[] = [1];
  const idx: number[] = [];
  const r0 = 2.5;
  for (let i = 0; i < rings; i++) {
    const r = r0 * (rMax / r0) ** (i / (rings - 1));
    const gap = Math.max((r * Math.log(rMax / r0)) / (rings - 1), (2 * Math.PI * r) / segs);
    for (let j = 0; j < segs; j++) {
      const a = ((j + (i % 2) * 0.5) / segs) * Math.PI * 2;
      pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
      sp.push(gap);
      const k = (j + 1) % segs;
      const b = 1 + i * segs;
      if (i === 0) idx.push(0, 1 + j, 1 + k);
      else {
        const p = b - segs;
        if (i % 2) idx.push(p + j, b + j, p + k, p + k, b + j, b + k);
        else idx.push(p + j, b + j, b + k, p + j, b + k, p + k);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSp', new THREE.Float32BufferAttribute(sp, 1));
  g.setIndex(idx);
  return g;
}

const TRAIL = 150;
const TRAIL_STEP = 5;

/** 海面と航跡。group は艦を原点とする北向きの座標で、親が艦の姿勢の逆変換を掛ける */
export class Ocean {
  readonly group = new THREE.Group();
  private surface: THREE.Mesh;
  private trail: THREE.Mesh;
  private pts: { x: number; z: number; power: number; t: number }[] = [];
  private readonly w = Array.from({ length: WAVE_COUNT }, () => new THREE.Vector4());
  private readonly p = Array.from({ length: WAVE_COUNT }, () => new THREE.Vector2());
  private readonly uniforms;
  private geos: Partial<Record<OceanDetail, THREE.BufferGeometry>> = {};

  constructor(env: Environment, noise: THREE.Texture) {
    this.uniforms = {
      ...env.uniforms, uNoise: { value: noise }, uW: { value: this.w }, uP: { value: this.p },
      uCam: { value: new THREE.Matrix4() }, uHead: { value: new THREE.Vector2(0, 1) }, uSpeed: { value: 0 },
      uWind: { value: 7 }, uOrigin: { value: new THREE.Vector2() },
    };
    this.surface = new THREE.Mesh(this.geometry('low'), new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute float aSp; uniform mat4 uCam; uniform vec2 uHead; uniform float uSpeed;
        varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vS; varying float vH;
        ${WAVE_GLSL}
        void main(){
          vec3 n; vec3 o = waveAt(position.xz, aSp, n);
          vec3 p = position + o;
          // 艦の向きに合わせた座標（x: 右舷、y: 艦尾方向）
          vec2 s = vec2(dot(p.xz, vec2(uHead.y, uHead.x)), dot(p.xz, vec2(-uHead.x, uHead.y)));
          float u = clamp((s.y + 57.5) / 116.0, 0.0, 1.0);
          float hb = 5.4 * pow(sin(3.14159 * pow(u, 0.86)), 0.62);
          // 船首波: 船首の両脇で盛り上がり、後ろへ流れて低くなる
          float along = s.y + 56.0;
          float d = abs(s.x) - hb;
          float bow = uSpeed * uSpeed * 0.0052 * exp(-pow((along - 3.5) / 6.0, 2.0)) * exp(-max(d, 0.0) * 0.55);
          p.y += bow;
          vH = o.y; vN = n; vP = p; vS = s;
          vV = (uCam * vec4(cameraPosition, 1.0)).xyz - p;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vS; varying float vH;
        uniform sampler2D uNoise; uniform float uSpeed; uniform float uWind; uniform vec2 uOrigin; ${SKY_GLSL}
        void main(){
          float u = clamp((vS.y + 57.5) / 116.0, 0.0, 1.0);
          float hb = 5.4 * pow(sin(3.14159 * pow(u, 0.86)), 0.62);
          // 船体の内側の海面は描かない（大波が甲板の上へ抜けて見えるのを防ぐ）
          if (vS.y > -55.0 && vS.y < 55.0 && abs(vS.x) < hb * 0.8) discard;
          float dist = length(vV);
          vec3 v = vV / dist;
          vec2 q = vP.xz + uOrigin;
          vec4 a = texture2D(uNoise, q * 0.047 + uTime * vec2(0.012, 0.017));
          vec4 b = texture2D(uNoise, q * 0.171 + uTime * vec2(-0.031, 0.022));
          float fade = 1.0 / (1.0 + dist * 0.0035);
          float rip = (0.16 + uWind * 0.017) * fade;
          vec3 n = normalize(vN + vec3((a.g - 0.5) * 2.0 + (b.g - 0.5) * 1.4, 0.0, (a.b - 0.5) * 2.0 + (b.b - 0.5) * 1.4) * rip);
          float nv = max(dot(n, v), 0.0);
          // 遠くでは波の傾きが画素に収まらないので、反射を平均的な値に寄せる
          float fr = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
          fr = mix(fr, min(fr, 0.55), smoothstep(150.0, 2500.0, dist) * 0.8);
          vec3 r = reflect(-v, n); r.y = abs(r.y);
          vec3 sky = skyBase(normalize(r));
          float day = clamp(uSunI * 0.3 + 0.12, 0.0, 1.0) * (1.0 - uNight * 0.8);
          vec3 deep = mix(vec3(0.004, 0.03, 0.062), uZenith * 0.22, 0.3) * (0.25 + day);
          float crest = clamp(vH * 0.35 + 0.25, 0.0, 1.0) * max(dot(v, normalize(vec3(-uSunDir.x, 0.25, -uSunDir.z))), 0.0);
          deep += vec3(0.0, 0.11, 0.10) * crest * day;
          vec3 c = mix(deep, sky, fr);
          vec3 h = normalize(v + uSunDir);
          float nh = max(dot(n, h), 0.0);
          float sp = pow(nh, mix(420.0, 70.0, smoothstep(20.0, 1500.0, dist)));
          c += uSunColor * sp * uSunI * mix(2.4, 0.55, smoothstep(20.0, 1500.0, dist)) * (1.0 - smoothstep(0.7, 1.0, uCloud));
          // 白波
          float fn = texture2D(uNoise, q * 0.028 + a.gb * 0.05).r * 0.6 + b.r * 0.4;
          float cap = smoothstep(0.62, 0.8, fn + (vH - 0.4) * 0.12 + (uWind - 11.0) * 0.022) * smoothstep(5.0, 14.0, uWind);
          // 舷側の泡と船首波の飛沫
          float along = vS.y + 57.0;
          float side = abs(vS.x) - hb;
          float inl = step(-1.0, along) * (1.0 - smoothstep(112.0, 122.0, along));
          float sw = clamp(pow(uSpeed / 11.0, 1.15), 0.0, 1.25);
          float spread = 0.35 + along * 0.03;
          float band = exp(-pow((side - along * 0.075) / spread, 2.0)) * exp(-along * 0.016);
          float hug = exp(-max(side, 0.0) * 1.7) * 0.75;
          float fs = texture2D(uNoise, vec2(vS.x * 0.09, vS.y * 0.05 - uTime * uSpeed * 0.05)).r;
          float want = inl * sw * max(band * 1.3, hug);
          float foam = smoothstep(0.78 - want * 0.72, 1.02 - want * 0.55, fs * 0.75 + b.r * 0.35) * smoothstep(0.02, 0.25, want);
          foam = clamp(max(foam, cap), 0.0, 1.0);
          vec3 fc = (uHorizon * 0.55 + uSunColor * uSunI * 0.2) * (1.0 - uNight * 0.55);
          c = mix(c, fc, foam * 0.88);
          c = mix(c, skyBase(normalize(vec3(-v.x, 0.012, -v.z))), 1.0 - exp(-dist * uFog));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.surface.frustumCulled = false;
    this.surface.renderOrder = 3;

    const n = TRAIL + 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 9), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(n * 9), 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < TRAIL; i++) {
      for (let k = 0; k < 2; k++) {
        const a = i * 3 + k;
        idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
      }
    }
    g.setIndex(idx);
    this.trail = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40,
      vertexShader: /* glsl */ `
        attribute vec3 aUv; varying vec3 vUv; varying float vD; uniform mat4 uCam; ${WAVE_GLSL}
        void main(){
          vec3 n; vec3 p = position + waveAt(position.xz, max(2.0, length(position.xz) * 0.06), n);
          p.y += 0.12 + length(position.xz) * 0.0012;
          vUv = aUv; vD = distance((uCam * vec4(cameraPosition, 1.0)).xyz, p);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vUv; varying float vD; uniform sampler2D uNoise; ${SKY_GLSL}
        void main(){
          float e = abs(vUv.x);
          float n = texture2D(uNoise, vec2(vUv.x * 0.45, vUv.y * 0.021)).r * 0.6 + texture2D(uNoise, vec2(vUv.x * 1.1, vUv.y * 0.07)).r * 0.4;
          // 中央の泡は薄く、両縁に濃い筋が残る
          float body = mix(0.55, 1.0, smoothstep(0.25, 0.7, e));
          float a = vUv.z * (1.0 - smoothstep(0.72, 1.0, e + (n - 0.5) * 0.35)) * smoothstep(0.66 - vUv.z * 0.2, 0.92 - vUv.z * 0.14, n + 0.1) * body;
          vec3 fc = (uHorizon * 0.52 + uSunColor * uSunI * 0.17) * (1.0 - uNight * 0.55);
          gl_FragColor = vec4(fc, a * 0.85 * exp(-vD * uFog));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 4;
    this.group.add(this.surface, this.trail);
  }

  private geometry(d: OceanDetail): THREE.BufferGeometry {
    return (this.geos[d] ??= d === 'low' ? polarGrid(84, 112, 14000) : polarGrid(150, 200, 14000));
  }
  setDetail(d: OceanDetail): void {
    this.surface.geometry = this.geometry(d);
  }

  /** seaToShip は group の行列（海の座標 → 艦の座標） */
  update(field: WaveField, s: ShipState, wind: number, seaToShip: THREE.Matrix4): void {
    const u = this.uniforms;
    field.waves.forEach((w, i) => {
      this.w[i].set(w.dx, w.dz, w.k, w.amp);
      const th = w.k * (w.dx * s.x + w.dz * s.z) - w.omega * field.time + w.phase;
      this.p[i].set(th % (Math.PI * 2), w.steep);
    });
    u.uCam.value.copy(seaToShip).invert();
    u.uHead.value.set(Math.sin(s.heading), Math.cos(s.heading));
    u.uSpeed.value = Math.max(0, s.u);
    u.uWind.value = wind;
    // 繰り返し模様の周期（1/0.001m）で折り返し、桁落ちを防ぐ
    u.uOrigin.value.set(s.x % 1000, s.z % 1000);
    this.updateTrail(s, field.time);
  }

  private updateTrail(s: ShipState, time: number): void {
    const sh = Math.sin(s.heading);
    const ch = Math.cos(s.heading);
    const aft = SHIP.lengthOverall / 2 - 3;
    const head = { x: s.x - sh * aft, z: s.z + ch * aft, power: Math.min(1, Math.abs(s.u) / 9 + Math.abs(s.rpmPort) / 700), t: time };
    const last = this.pts[0];
    if (!last || Math.hypot(head.x - last.x, head.z - last.z) > TRAIL_STEP) {
      this.pts.unshift(head);
      if (this.pts.length > TRAIL) this.pts.pop();
    }
    const pos = this.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uv = this.trail.geometry.getAttribute('aUv') as THREE.BufferAttribute;
    const list = [head, ...this.pts];
    let along = -(s.u * time);
    for (let i = 0; i <= TRAIL; i++) {
      const p = list[Math.min(i, list.length - 1)];
      const a = list[Math.max(0, Math.min(i, list.length - 1) - 1)];
      const b = list[Math.min(list.length - 1, i + 1)];
      let dx = a.x - b.x;
      let dz = a.z - b.z;
      const l = Math.hypot(dx, dz);
      if (l < 0.01) { dx = sh; dz = -ch; } else { dx /= l; dz /= l; }
      const age = time - p.t;
      const w = 4.2 + Math.min(age, 90) * 0.17;
      // 模様は通った場所に固定する
      along = p.x * dx + p.z * dz;
      const alpha = p.power * Math.exp(-age / 45) * (1 - i / TRAIL);
      for (let k = 0; k < 3; k++) {
        const e = k - 1;
        pos.setXYZ(i * 3 + k, p.x - s.x - dz * e * w, 0, p.z - s.z + dx * e * w);
        uv.setXYZ(i * 3 + k, e, along, alpha);
      }
    }
    pos.needsUpdate = uv.needsUpdate = true;
  }
}
