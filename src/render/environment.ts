import * as THREE from 'three';
import { DEG } from '../sim/constants';
import type { SeaState } from '../sim/waves';

const C = (hex: number) => new THREE.Color(hex);
interface Key { e: number; zenith: THREE.Color; horizon: THREE.Color; sun: THREE.Color; sunI: number; amb: number }
/** 太陽の高度ごとの空の色 */
const KEYS: Key[] = [
  { e: -14, zenith: C(0x0a1326), horizon: C(0x1c2a42), sun: C(0x9db6e6), sunI: 0.5, amb: 0.24 },
  { e: -5, zenith: C(0x0c1a38), horizon: C(0x5a4a55), sun: C(0xff9a5a), sunI: 0.0, amb: 0.5 },
  { e: 2, zenith: C(0x1f4078), horizon: C(0xe09a62), sun: C(0xff9a50), sunI: 1.3, amb: 0.95 },
  { e: 14, zenith: C(0x1f56a6), horizon: C(0xb9cbd8), sun: C(0xffdcae), sunI: 2.7, amb: 1.25 },
  { e: 50, zenith: C(0x154a9c), horizon: C(0xa9c6de), sun: C(0xfff4e2), sunI: 3.4, amb: 1.6 },
];

/** 時刻・天候から光と空の色を決める。海・空のシェーダーと灯りで共有する */
export class Environment {
  /** 太陽（夜は月）の向き。北が -z の静止座標 */
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  readonly zenith = new THREE.Color();
  readonly horizon = new THREE.Color();
  readonly sunColor = new THREE.Color();
  sunIntensity = 1;
  ambient = 1;
  /** 0 = 昼、1 = 夜 */
  night = 0;
  readonly uniforms = {
    uZenith: { value: this.zenith }, uHorizon: { value: this.horizon }, uSunDir: { value: this.sunDir },
    uSunColor: { value: this.sunColor }, uSunI: { value: 1 }, uCloud: { value: 0.3 }, uNight: { value: 0 },
    uTime: { value: 0 }, uFog: { value: 1 / 9000 },
  };

  set(hour: number, sea: SeaState): void {
    const lat = 33 * DEG;
    const h = ((hour - 12) / 12) * Math.PI;
    const up = Math.cos(lat) * Math.cos(h);
    const south = Math.sin(lat) * Math.cos(h);
    const west = Math.sin(h);
    this.sunDir.set(-west, up, south).normalize();
    const elev = Math.asin(this.sunDir.y) / DEG;
    let i = 0;
    while (i < KEYS.length - 2 && elev > KEYS[i + 1].e) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const t = THREE.MathUtils.clamp((elev - a.e) / (b.e - a.e), 0, 1);
    this.zenith.lerpColors(a.zenith, b.zenith, t);
    this.horizon.lerpColors(a.horizon, b.horizon, t);
    this.sunColor.lerpColors(a.sun, b.sun, t);
    this.sunIntensity = THREE.MathUtils.lerp(a.sunI, b.sunI, t);
    this.ambient = THREE.MathUtils.lerp(a.amb, b.amb, t);
    this.night = THREE.MathUtils.smoothstep(-elev, -1, 9);
    // 夜は反対側に月を置く
    if (elev < -5) this.sunDir.set(west * 0.7, 0.62, -south).normalize();
    // 曇るほど灰色に寄せ、直射を弱める
    const grey = (this.zenith.r + this.zenith.g + this.zenith.b) / 3 + (this.horizon.r + this.horizon.g + this.horizon.b) / 3;
    const overcast = THREE.MathUtils.smoothstep(sea.cloud, 0.5, 1);
    const g = new THREE.Color(grey * 0.44, grey * 0.47, grey * 0.5);
    this.zenith.lerp(g, overcast * 0.85);
    this.horizon.lerp(g.multiplyScalar(1.15), overcast * 0.8);
    this.sunIntensity *= 1 - 0.88 * overcast;
    this.ambient *= 1 - 0.25 * overcast;
    const u = this.uniforms;
    u.uSunI.value = this.sunIntensity;
    u.uCloud.value = sea.cloud;
    u.uNight.value = this.night;
    u.uFog.value = 1 / THREE.MathUtils.lerp(16000, 2600, sea.haze);
  }
}

/** 空の色。空と、海面への映り込みの両方で使う */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
uniform float uSunI; uniform float uCloud; uniform float uNight; uniform float uTime; uniform float uFog;
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, 1.0 - exp(-h * 3.6));
  float s = max(dot(d, uSunDir), 0.0);
  c += uSunColor * (0.18 * pow(s, 6.0) * exp(-h * 2.5) + 0.22 * pow(s, 60.0)) * min(uSunI, 1.6) * (1.0 - 0.8 * uNight);
  return c;
}
`;

/** 繰り返しできる雑音（r: 雲・泡、gb: さざ波の法線） */
export function makeNoiseTexture(size = 256): THREE.DataTexture {
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const h = new Float32Array(size * size);
  const f = new Float32Array(size * size);
  const TAU = Math.PI * 2;
  // さざ波: 整数の波数だけを使うと継ぎ目が出ない
  for (let n = 0; n < 40; n++) {
    const m = 3 + rnd() * 20;
    const a = (rnd() - 0.5) * 2.4;
    const kx = Math.round(Math.cos(a) * m);
    const ky = Math.round(Math.sin(a) * m);
    const p = rnd() * TAU;
    const amp = 1 / (1 + Math.hypot(kx, ky));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) h[y * size + x] += amp * Math.sin((TAU * (kx * x + ky * y)) / size + p);
    }
  }
  // 雲・泡: 格子雑音を 5 段重ねる
  let amp = 0.5;
  for (let cells = 4; cells <= 64; cells *= 2) {
    const g = Float32Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells;
        const v = (y / size) * cells;
        const x0 = Math.floor(u);
        const y0 = Math.floor(v);
        const s = (t: number) => t * t * (3 - 2 * t);
        const at = (i: number, j: number) => g[(j % cells) * cells + (i % cells)];
        const fx = s(u - x0);
        const fy = s(v - y0);
        f[y * size + x] += amp * ((at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy);
      }
    }
    amp *= 0.55;
  }
  const d = new Uint8Array(size * size * 4);
  const q = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
      const dy = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
      d.set([q(f[i] / 1.0), q(0.5 - dx * 0.55), q(0.5 - dy * 0.55), 255], i * 4);
    }
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function createSky(env: Environment, noise: THREE.Texture): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...env.uniforms, uNoise: { value: noise } },
    vertexShader: /* glsl */ `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vD; uniform sampler2D uNoise; ${SKY_GLSL}
      void main(){
        vec3 d = normalize(vD);
        vec3 c = skyBase(d);
        float s = max(dot(d, uSunDir), 0.0);
        float disc = smoothstep(0.99994, 0.99997, s) * (1.0 - smoothstep(0.6, 0.95, uCloud));
        c += uSunColor * disc * mix(9.0, 1.4, uNight);
        if (d.y > 0.0) {
          if (uNight > 0.01) {
            vec3 g = floor(d * 190.0);
            float r = fract(sin(dot(g, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            vec3 q = fract(d * 190.0) - 0.5;
            c += vec3(1.3, 1.4, 1.6) * step(0.9965, r) * smoothstep(0.35, 0.0, length(q)) * uNight * smoothstep(0.02, 0.25, d.y) * (1.0 - uCloud * 0.7);
          }
          vec2 p = d.xz / (d.y + 0.09);
          vec2 w = vec2(uTime * 0.0011, uTime * 0.0006);
          float n = texture2D(uNoise, p * 0.075 + w).r * 0.68 + texture2D(uNoise, p * 0.31 - w * 1.6).r * 0.32;
          float cov = mix(0.72, 0.3, uCloud);
          float a = smoothstep(cov, cov + 0.17, n) * smoothstep(0.0, 0.10, d.y);
          float lit = 1.0 - 0.45 * smoothstep(cov, cov + 0.32, n);
          vec3 cc = mix(uHorizon * 1.05, uSunColor * 0.95 * clamp(uSunI, 0.0, 1.0) + uHorizon * 0.28, 0.55) * lit;
          c = mix(c, mix(cc, uHorizon * 0.7, uNight * 0.6), a * 0.88);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(15000, 32, 20), mat);
  m.frustumCulled = false;
  m.renderOrder = 5;
  return m;
}
