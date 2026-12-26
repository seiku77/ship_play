import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { RoleId } from '../sim/crew';
import type { Floor } from '../sim/floors';

export type XYZ = [number, number, number];
export interface Layout {
  dials: { kind: string; pos: XYZ; size: number; yaw: number; pitch: number }[];
  stations: Record<RoleId, { pos: XYZ; yaw: number }>;
  floors: Floor[];
  ladders: { x: number; z: number; y0: number; y1: number; w: number; bottom: XYZ; top: XYZ; up: string; down: string; door?: boolean }[];
  rails: [XYZ, XYZ][];
  obstacles: { y: number; x: number; z: number; r: number }[];
  parts: {
    wheel: { pos: XYZ; r: number };
    telegraph: { pos: XYZ; pitch: number }[];
    binoculars: { pos: XYZ; yaw: number }[];
    voicepipe_bridge: XYZ;
    voicepipe_wheelhouse: XYZ;
    burners: XYZ[];
    fan: { pos: XYZ; r: number };
    valves: { pos: XYZ; r: number; id: string }[];
    responders: { pos: XYZ; pitch: number }[];
    turrets: { pos: XYZ; yaw: number }[];
    mounts: { pos: XYZ; yaw: number }[];
    gunroom: {
      floor: number; front: number; breech: XYZ[]; train: { pos: XYZ; r: number }; elev: { pos: XYZ; r: number };
      trigger: XYZ; sight: XYZ; shell: XYZ; charge: XYZ;
    };
    torpedo_stand: { wheel: { pos: XYZ; r: number }; lever: XYZ };
  };
  lamps: XYZ[];
}

interface Paint { color: number; rough?: number; metal?: number; tex?: 'paint' | 'lino' | 'wood'; emissive?: number }
const PAINTS: Record<string, Paint> = {
  hull: { color: 0x62696d, tex: 'paint' }, hull_red: { color: 0x5e2620, tex: 'paint' },
  gray: { color: 0x666d71, tex: 'paint' }, gray_door: { color: 0x5c6367, tex: 'paint' },
  steel_deck: { color: 0x565c5e, tex: 'paint' }, linoleum: { color: 0x54362a, tex: 'lino', rough: 0.7 },
  linoleum_int: { color: 0x5e3829, tex: 'lino', rough: 0.55 }, int_paint: { color: 0xd8d3bf, tex: 'paint', rough: 0.6 },
  wood: { color: 0xa07a4e, tex: 'wood', rough: 0.7 }, wood_dark: { color: 0x60402a, tex: 'wood', rough: 0.6 },
  wood_varnish: { color: 0x7c4520, tex: 'wood', rough: 0.35 }, brass: { color: 0xc39a4a, rough: 0.32, metal: 0.85 },
  black: { color: 0x17181a }, black_paint: { color: 0x1c1d1f, rough: 0.45 }, glass_dark: { color: 0x10181f, rough: 0.12 },
  canvas: { color: 0xb8b29c }, white: { color: 0xe2e2dc }, paper: { color: 0xe4ddc6 }, lamp: { color: 0xfff1cf, emissive: 0xffc878 },
  navy: { color: 0x1a2033 }, collar: { color: 0x27355e }, skin: { color: 0xb98864, rough: 0.7 }, hair: { color: 0x15120f },
  eye: { color: 0x120d0a, rough: 0.2 }, lip: { color: 0x8d5a48 },
};

function tileTexture(kind: 'paint' | 'lino' | 'wood'): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  let seed = 99;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#e6e6e6';
  g.fillRect(0, 0, s, s);
  if (kind === 'wood') {
    for (let i = 0; i < 900; i++) {
      const v = 150 + rnd() * 105;
      g.fillStyle = `rgba(${v},${v * 0.94},${v * 0.86},0.35)`;
      g.fillRect(0, rnd() * s, s, 0.5 + rnd() * 2.5);
    }
  } else {
    for (let i = 0; i < 2600; i++) {
      const v = Math.floor(170 + rnd() * 85);
      g.fillStyle = `rgba(${v},${v},${v},0.16)`;
      const r = 2 + rnd() * 26;
      g.beginPath();
      g.arc(rnd() * s, rnd() * s, r, 0, 7);
      g.fill();
    }
  }
  if (kind === 'paint') {
    // 2m 四方で 1 枚。外板の継ぎ目と錆の筋
    g.strokeStyle = 'rgba(90,90,90,0.35)';
    g.lineWidth = 1.5;
    g.strokeRect(-1, 0.5, s + 2, s);
    for (let i = 0; i < 26; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const l = 20 + rnd() * 90;
      const gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, 'rgba(120,96,78,0.16)');
      gr.addColorStop(1, 'rgba(120,96,78,0)');
      g.fillStyle = gr;
      g.fillRect(x, y, 1 + rnd() * 3, l);
    }
  }
  if (kind === 'lino') {
    // 押さえの真鍮帯。甲板を横切る向き
    g.fillStyle = '#ffe9a8';
    g.fillRect(0, 0, s, 7);
    g.fillStyle = 'rgba(40,30,20,0.5)';
    g.fillRect(0, 7, s, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.repeat.setScalar(kind === 'wood' ? 1.6 : 0.5);
  return t;
}

/**
 * 舷側の文字。戦前の駆逐艦は片仮名の艦名を右から左へ書いた。
 * 両舷とも、見る人から見て右端が最初の字になる
 */
function decalMaterial(mesh: THREE.Mesh, name: string): THREE.Material {
  const isName = name.includes('name');
  const c = document.createElement('canvas');
  c.width = isName ? 1024 : 256;
  c.height = 195;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9e8e0';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${isName ? 172 : 190}px "Hiragino Sans","Noto Sans CJK JP","Noto Sans JP","IPAGothic",sans-serif`;
  const text = isName ? 'ゼカキユ' : '16';
  [...text].forEach((ch, i) => g.fillText(ch, ((i + 0.5) / text.length) * c.width, c.height / 2 + 6));
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position');
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getZ(i) - min.z) / (max.z - min.z);
    uv[i * 2] = name.endsWith('stbd') ? 1 - t : t;
    uv[i * 2 + 1] = (pos.getY(i) - min.y) / (max.y - min.y);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return new THREE.MeshLambertMaterial({ map, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
}

export type Quality = 'smooth' | 'beauty';
/** 一度に描く範囲。甲板より下の部屋は、入っているときだけ描く */
export type Zone = 'deck' | 'boiler' | 'engine' | 'turret';

export class ShipModel {
  readonly group = new THREE.Group();
  readonly zones: Record<Zone, THREE.Group> = { deck: new THREE.Group(), boiler: new THREE.Group(), engine: new THREE.Group(), turret: new THREE.Group() };
  /** 主砲塔（前から順）。swing が旋回、cradle が俯仰、barrels が後座する砲身 */
  readonly turrets: { swing: THREE.Group; cradle: THREE.Group; barrels: THREE.Object3D; rest: number }[] = [];
  readonly mounts: { swing: THREE.Group; rest: number }[] = [];
  /** 応答器などに複製して使う把手の原型 */
  lever!: THREE.Object3D;
  readonly wheel = new THREE.Group();
  readonly levers: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
  readonly crew = {} as Record<RoleId, THREE.Object3D>;
  /** 左舷と右舷の双眼望遠鏡の筒 */
  readonly binoculars: THREE.Group[] = [];
  readonly lamp = new THREE.PointLight(0xffc27a, 0, 7, 1.6);
  private meshes: { mesh: THREE.Mesh; names: string[]; ao?: THREE.Texture }[] = [];
  private cache = new Map<string, THREE.Material>();
  private tex = { paint: tileTexture('paint'), lino: tileTexture('lino'), wood: tileTexture('wood') };

  constructor(readonly layout: Layout) {}

  static async load(base: string, onProgress: (f: number) => void): Promise<ShipModel> {
    const tl = new THREE.TextureLoader();
    const [layout, gltf, extAo, intAo, boilerAo, engineAo, turretAo, houseAo, mountAo] = await Promise.all([
      fetch(`${base}models/layout.json`).then((r) => r.json() as Promise<Layout>),
      new GLTFLoader().loadAsync(`${base}models/yukikaze.glb`, (e) => e.total && onProgress(e.loaded / e.total)),
      tl.loadAsync(`${base}models/ext_ao.webp`), tl.loadAsync(`${base}models/int_ao.webp`),
      tl.loadAsync(`${base}models/boiler_ao.webp`), tl.loadAsync(`${base}models/engine_ao.webp`),
      tl.loadAsync(`${base}models/turret_ao.webp`), tl.loadAsync(`${base}models/turret_house_ao.webp`), tl.loadAsync(`${base}models/tube_mount_ao.webp`),
    ]);
    const m = new ShipModel(layout);
    for (const t of [extAo, intAo, boilerAo, engineAo, turretAo, houseAo, mountAo]) {
      t.flipY = false;
      t.channel = 1;
      t.anisotropy = 2;
    }
    const ao: Record<string, THREE.Texture> = {
      ext: extAo, int: intAo, boiler: boilerAo, engine: engineAo, turret: turretAo, turret_house: houseAo, tube_mount: mountAo,
    };
    // 材質ごとに分かれて読み込まれるので、名前と AO を覚えておき、画質に応じて貼り替える
    const take = (name: string) => {
      const src = gltf.scene.getObjectByName(name)!;
      src.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.matrixAutoUpdate = false;
        const matName = (o.material as THREE.Material).name;
        if (matName.startsWith('decal')) {
          o.material = decalMaterial(o, matName);
          return;
        }
        m.meshes.push({ mesh: o, names: [(o.material as THREE.Material).name], ao: ao[name] });
        o.castShadow = name === 'ext' || name === 'int' || name === 'turret_house' || name === 'tube_mount';
        o.receiveShadow = name !== 'thin';
        o.matrixAutoUpdate = false;
      });
      return src;
    };
    const { deck, boiler, engine, turret } = m.zones;
    m.group.add(deck, boiler, engine, turret);
    boiler.visible = engine.visible = turret.visible = false;
    deck.add(take('ext'), take('int'), take('thin'), take('decals'));
    boiler.add(take('boiler'));
    engine.add(take('engine'));
    turret.add(take('turret'));
    // 同じ部品を何基も置くので、2 基目からは複製して塗装の対象に入れる
    const copies = (name: string, n: number) => {
      const first = take(name);
      return Array.from({ length: n }, (_, i) => {
        if (!i) return first;
        const c = first.clone();
        const source = m.meshes.filter((x) => first.getObjectById(x.mesh.id));
        const meshes: THREE.Mesh[] = [];
        c.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
        meshes.forEach((mesh, k) => m.meshes.push({ mesh, names: source[k].names, ao: source[k].ao }));
        return c;
      });
    };
    const houses = copies('turret_house', layout.parts.turrets.length);
    const barrels = copies('turret_barrels', layout.parts.turrets.length);
    layout.parts.turrets.forEach((t, i) => {
      const swing = new THREE.Group();
      swing.position.set(...t.pos);
      swing.rotation.y = t.yaw;
      const cradle = new THREE.Group();
      cradle.position.set(0, 1.42, -1.6);
      cradle.add(barrels[i]);
      swing.add(houses[i], cradle);
      deck.add(swing);
      m.turrets.push({ swing, cradle, barrels: barrels[i], rest: t.yaw });
    });
    const tubes = copies('tube_mount', layout.parts.mounts.length);
    layout.parts.mounts.forEach((t, i) => {
      const swing = new THREE.Group();
      swing.position.set(...t.pos);
      swing.rotation.y = t.yaw;
      swing.add(tubes[i]);
      deck.add(swing);
      m.mounts.push({ swing, rest: t.yaw });
    });
    m.wheel.position.set(...layout.parts.wheel.pos);
    m.wheel.add(take('wheel'));
    const lever = take('lever');
    m.lever = lever.clone();
    layout.parts.telegraph.forEach((t, i) => {
      const g = new THREE.Group();
      g.position.set(...t.pos);
      g.rotation.x = -t.pitch * THREE.MathUtils.DEG2RAD;
      m.levers[i].add(i ? lever.clone() : lever);
      g.add(m.levers[i]);
      deck.add(g);
    });
    // 複製した把手も貼り替えの対象に入れる
    m.register(m.levers[1]);
    const binocular = take('binocular');
    layout.parts.binoculars.forEach((b, i) => {
      const g = new THREE.Group();
      g.position.set(...b.pos);
      g.rotation.set(0, b.yaw, 0, 'YXZ');
      const head = i ? binocular.clone() : binocular;
      g.add(head);
      if (i) m.register(head);
      m.binoculars.push(g);
      deck.add(g);
    });
    deck.add(m.wheel);
    const home: Record<RoleId, THREE.Group> = {
      captain: deck, helmsman: deck, telegraph: deck, lookout: deck, torpedo: deck, engine, boiler, gunner: turret, loader: turret,
    };
    for (const role of Object.keys(home) as RoleId[]) {
      const g = new THREE.Group();
      g.add(take(`crew_${role}`));
      g.position.set(...layout.stations[role].pos);
      g.rotation.y = layout.stations[role].yaw;
      m.crew[role] = g;
      home[role].add(g);
    }
    m.group.add(m.lamp);
    return m;
  }

  /** 複製した部品を、画質に応じた塗装の貼り替え対象に入れる */
  register(obj: THREE.Object3D): void {
    obj.traverse((o) => { if (o instanceof THREE.Mesh) this.meshes.push({ mesh: o, names: [(o.material as THREE.Material).name] }); });
  }

  setQuality(q: Quality): void {
    for (const { mesh, names, ao } of this.meshes) {
      const name = names[0].replace(/\.\d+$/, '');
      const key = `${q}/${name}/${ao?.uuid ?? ''}`;
      let mat = this.cache.get(key);
      if (!mat) {
        const p = PAINTS[name];
        if (!p) throw new Error(`塗装が未定義: ${name}`);
        const common = {
          color: p.color, map: p.tex ? this.tex[p.tex] : null, aoMap: ao ?? null, aoMapIntensity: 1,
          emissive: p.emissive ?? 0, side: name === 'canvas' || name === 'collar' ? THREE.DoubleSide : THREE.FrontSide,
        };
        mat = q === 'beauty'
          ? new THREE.MeshStandardMaterial({ ...common, roughness: p.rough ?? 0.75, metalness: p.metal ?? 0 })
          : new THREE.MeshLambertMaterial(common);
        mat.name = name;
        this.cache.set(key, mat);
      }
      mesh.material = mat;
    }
  }

  /** strength は灯りの明るさ、night は灯火の見た目 */
  setLamp(on: number, at: XYZ, strength = on * 0.55): void {
    this.lamp.position.set(at[0], at[1] - 0.1, at[2]);
    // 夜間は外が見えるよう、艦橋の灯りは絞る
    this.lamp.intensity = strength;
    for (const [k, m] of this.cache) {
      if (k.includes('/lamp/')) (m as THREE.MeshLambertMaterial).emissiveIntensity = 0.15 + on * 0.7;
    }
  }
}
