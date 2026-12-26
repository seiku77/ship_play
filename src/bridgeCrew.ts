import type { ShipAudio } from './audio/audio';
import { telegraphAngle } from './render/instruments';
import { DEG, KNOT } from './sim/constants';
import { burnersFor, Machinery, steamDemand } from './sim/machinery';
import { bearingOf, type GunEvent, Gunnery, mountInArc, wrapPi } from './sim/gunnery';
import { type Contact, contactRange, Contacts, relativeBearing, reportSpeech } from './sim/contacts';
import { CaptainAI, heading3, helmOrderSpeech, HelmsmanAI, type RoleId, ROLES, type Speech, speedOrderSpeech } from './sim/crew';
import { type HelmOrder, SPEED_ORDERS, type SpeedOrder, speedOrder } from './sim/orders';
import { createShipState, stepShip, type ShipState } from './sim/shipDynamics';
import { LeverGrab, WHEEL_RATIO, type WheelGrab } from './xr/grab';

/** 号令・操舵・速力の受け渡し。誰が人で誰が AI かをここで切り替える */
export class BridgeCrew {
  readonly ship: ShipState = createShipState(12);
  role: RoleId = 'captain';
  helmOrder: HelmOrder = { kind: 'steady', heading: 0 };
  speed: SpeedOrder = speedOrder('standard');
  /** 機関室からの応答針の角度（左右） */
  readonly reply: [number, number] = [telegraphAngle(6), telegraphAngle(6)];
  caption: { text: string; who: string; until: number } | null = null;
  readonly contacts = new Contacts();
  readonly gunnery = new Gunnery();
  /** 弾着や発射を画面と音へ伝える */
  onGun: (e: GunEvent) => void = () => {};
  /** AI の艦長が自分で出した命令。持ち場を抜けたら取り下げる */
  private auto = { gun: false, torpedo: false };
  readonly machinery = new Machinery(this.ship);
  /** 機関室へ届いた速力（左右）。SPEED_ORDERS の番号 */
  readonly engineOrder: [number, number] = [6, 6];
  private engineAt: [number, number] = [6, 6];
  private trouble = { steam: 0, smoke: 0, reply: 0, rpm: 0 };
  private safety = false;
  private launchSaid = false;
  /** AI の見張員が、次に報告するまでの時間 */
  private spot: { id: number; t: number } | null = null;
  private helmsman = new HelmsmanAI();
  private captain = new CaptainAI();
  private later: { at: number; run: () => void }[] = [];
  private levers!: [LeverGrab, LeverGrab];
  private wheel!: WheelGrab;
  private time = 0;
  private acks: [number, number] = [0, 0];

  constructor(private audio: ShipAudio) {}

  bind(wheel: WheelGrab, levers: [LeverGrab, LeverGrab]): void {
    this.wheel = wheel;
    this.levers = levers;
  }

  private after(sec: number, run: () => void): void {
    this.later.push({ at: this.time + sec, run });
  }
  say = (s: Speech): void => {
    const d = this.audio.say(s);
    const who = ROLES.find((r) => r.id === s.who)!.name;
    this.caption = { text: s.text, who: s.who === this.role ? `${who}（あなた）` : who, until: this.time + Math.max(2.6, d + 1.4) };
  };

  /** 舵の号令。操舵員が復唱してから舵を取る */
  orderHelm(o: HelmOrder, repeat = false): void {
    this.helmOrder = o;
    if (repeat) this.say({ who: 'captain', text: '舵が違うぞ', voice: ['rudder_wrong'] });
    const s = helmOrderSpeech(o, 'captain');
    this.after(repeat ? 1.7 : 0, () => this.say(s));
    if (this.role !== 'helmsman') {
      this.helmsman.give(o);
      this.after(1.5, () => this.role !== 'helmsman' && this.say(helmOrderSpeech(o, 'helmsman')));
    }
  }

  /** 速力の号令。速力通信員が把手を回し、機関室が応答する */
  orderSpeed(o: SpeedOrder, repeat = false): void {
    this.speed = o;
    if (repeat) this.say({ who: 'captain', text: '速力が違うぞ', voice: ['speed_wrong'] });
    this.after(repeat ? 1.9 : 0, () => this.say(speedOrderSpeech(o, 'captain')));
    if (this.role !== 'telegraph') {
      this.after(1.5, () => {
        if (this.role === 'telegraph' || this.speed !== o) return;
        this.say(speedOrderSpeech(o, 'telegraph'));
        this.moveLevers(SPEED_ORDERS.indexOf(o));
      });
    }
  }
  private moveLevers(i: number): void {
    this.levers.forEach((l, k) => {
      if (l.held || l.index === i) return;
      l.index = i;
      this.telegraphMoved(k as 0 | 1, i);
    });
  }
  /** 把手が動いた。止まってから機関室が応答し、回転数が変わり始める */
  telegraphMoved(side: 0 | 1, i: number): void {
    this.audio.bell(1);
    this.engineOrder[side] = i;
    const token = ++this.acks[side];
    this.after(1.8, () => {
      // 機関科員が本人なら、応答も弁の操作も本人がする
      if (token !== this.acks[side] || this.role === 'engine') return;
      this.answer(side, i);
    });
  }
  /** 機関室の応答器を回した。艦橋の応答針が動く */
  answer(side: 0 | 1, i: number): void {
    this.engineAt[side] = i;
    this.reply[side] = telegraphAngle(i);
    this.audio.bell(2, 1.25);
  }
  /** 機関室の応答器がいま指している号令 */
  answered(side: 0 | 1): number {
    return this.engineAt[side];
  }

  private stepMachinery(dt: number): void {
    const m = this.machinery;
    const s = this.ship;
    // AI は応答した号令に合わせて弁を回す
    if (this.role !== 'engine') m.runEngine(this.engineAt, dt);
    if (this.role !== 'boiler') m.runBoiler(this.engineOrder, s, dt);
    m.step(dt, s);
    if (m.blowing && !this.safety) this.say({ who: 'engine', text: '安全弁が吹いた', voice: ['safety'] });
    this.safety = m.blowing;

    // 本人の持ち場の不具合は、しばらく続くと注意される
    const t = this.trouble;
    const nag = (key: keyof typeof t, bad: boolean, after: number, speech: Speech) => {
      t[key] = bad ? t[key] + dt : Math.min(0, t[key] + dt);
      if (t[key] < after) return;
      t[key] = -12;
      this.say(speech);
    };
    const stoker = this.role === 'boiler';
    nag('steam', stoker && m.pressure < 27, 8, { who: 'engine', text: '蒸気圧が下がっているぞ', voice: ['steam_low'] });
    nag('smoke', stoker && m.smoke > 0.1, 6, { who: 'captain', text: '黒煙が出ているぞ', voice: ['smoke_black'] });
    const engineer = this.role === 'engine';
    const late = engineer && ([0, 1] as const).some((k) => this.engineAt[k] !== this.engineOrder[k]);
    nag('reply', late, 8, { who: 'captain', text: '機械室、応答はどうした', voice: ['no_reply'] });
    const off = engineer && ([0, 1] as const).some((k) => Math.abs(m.rpm(k) - SPEED_ORDERS[this.engineOrder[k]].rpm) > 18);
    nag('rpm', off && !late, 20, { who: 'captain', text: '回転が違うぞ', voice: ['rpm_wrong'] });
  }

  /** 見張りの報告。by が 'you' なら憑依中の本人が見つけた */
  report(c: Contact): void {
    if (c.reported) return;
    c.reported = true;
    this.say(reportSpeech(c.kind, relativeBearing(this.ship, c), contactRange(this.ship, c)));
    // AI の艦長は返事をする。艦長本人のときは自分で判断する
    if (this.role !== 'captain') this.after(2.6, () => this.say({ who: 'captain', text: 'はい', voice: ['hai'] }));
  }

  private stepLookout(dt: number): void {
    const s = this.ship;
    this.contacts.step(s, dt);
    // 本人が見張員の間は任せる。見落として近づいたら、ほかの見張りが知らせる
    const limit = this.role === 'lookout' ? 600 : 2300;
    const c = this.contacts.list.find((x) => !x.reported && contactRange(s, x) < limit);
    if (!c) {
      this.spot = null;
      return;
    }
    if (this.spot?.id !== c.id) this.spot = { id: c.id, t: 4 + Math.random() * 6 };
    this.spot.t -= dt;
    if (this.spot.t <= 0) this.report(c);
  }

  possess(role: RoleId): void {
    if (role === this.role) return;
    const was = this.role;
    this.role = role;
    if (was === 'captain') {
      this.captain.takeOver(this.ship, this.speed, this.helmOrder);
      this.helmOrder = this.captain.helm;
      this.after(0.7, () => this.say({ who: 'captain', text: '操艦を引き継ぐ', voice: ['take_command'] }));
    }
    if (role === 'captain') {
      this.helmOrder = { kind: 'steady', heading: this.ship.heading };
      this.after(0.7, () => this.say({ who: 'helmsman', text: '操艦、お返しします', voice: ['you_have'] }));
    }
    const gun = role === 'gunner' || role === 'loader';
    if (gun && !this.gunnery.open) {
      this.orderGun(true, 2.2);
      this.auto.gun = true;
    } else if (!gun && this.auto.gun) this.orderGun(false, 0.7);
    if (role === 'torpedo') {
      this.orderTorpedo(true, 2.2);
      this.auto.torpedo = true;
    } else if (this.auto.torpedo) this.orderTorpedo(false, 0.7);
    // 抜けた持ち場は AI がいまの号令で引き継ぐ
    if (role !== 'helmsman') this.helmsman.give(this.helmOrder);
    if (role !== 'telegraph') this.after(1.2, () => this.role !== 'telegraph' && this.moveLevers(SPEED_ORDERS.indexOf(this.speed)));
  }

  private targetSide(): 'r' | 'l' {
    const g = this.gunnery;
    const t = g.target ?? g.spawnTarget(this.ship);
    return bearingOf(this.ship, t.x, t.z) >= 0 ? 'r' : 'l';
  }
  /** 撃ち方始め・やめ */
  orderGun(open: boolean, delay = 0): void {
    this.gunnery.open = open;
    this.auto.gun = false;
    const side = open ? this.targetSide() : 'r';
    this.after(delay, () => {
      if (this.gunnery.open !== open) return;
      this.say(open
        ? { who: 'captain', text: `${side === 'r' ? '右' : '左'}砲戦、撃ち方始め`, voice: [`gun_${side}`, 'open_fire'] }
        : { who: 'captain', text: '撃ち方やめ', voice: ['cease_fire'] });
    });
  }
  /** 魚雷戦の用意と取りやめ */
  orderTorpedo(on: boolean, delay = 0): void {
    const g = this.gunnery;
    g.torpedoOrder = g.torpedoReady = on;
    this.auto.torpedo = false;
    if (!on) return;
    const side = this.targetSide();
    this.after(delay, () => {
      if (g.torpedoReady) this.say({ who: 'captain', text: `${side === 'r' ? '右' : '左'}魚雷戦`, voice: [`torp_${side}`] });
    });
  }
  /** 引き金。装填の済んだ砲が無ければ何も起きない */
  fireGuns(): boolean {
    return this.gunnery.fire(this.ship);
  }

  private stepGunnery(dt: number): void {
    const g = this.gunnery;
    const events = g.step(this.ship, dt, { gun: this.role !== 'gunner', load: this.role !== 'loader', torpedo: this.role !== 'torpedo' });
    for (const e of events) {
      this.onGun(e);
      if (e.type === 'fire') this.say({ who: 'gunner', text: 'てー', voice: ['te'] });
      else if (e.type === 'spot') this.say(spotSpeech(e.range, e.side, e.hit));
      else if (e.type === 'sunk') this.after(1.4, () => this.say({ who: 'lookout', text: '標的、撃沈', voice: ['sunk'] }));
      else if (e.type === 'loaded' && this.role === 'loader') this.say({ who: 'loader', text: '装填よし', voice: ['loaded'] });
      else if (e.type === 'launch' && !this.launchSaid) {
        this.launchSaid = true;
        this.say({ who: 'torpedo', text: '発射始め', voice: ['launch'] });
        this.after(12, () => { this.launchSaid = false; });
      } else if (e.type === 'hit' && e.torpedo) this.say({ who: 'lookout', text: '魚雷、命中', voice: ['hit'] });
      else if (e.type === 'torpedo_miss') this.say({ who: 'lookout', text: '魚雷、外れた', voice: ['torp_miss'] });
      else if (e.type === 'reloaded') this.say({ who: 'torpedo', text: '次発装填終わり', voice: ['reloaded'] });
    }
  }

  step(dt: number): void {
    this.time += dt;
    const due = this.later.filter((l) => l.at <= this.time);
    if (due.length) {
      this.later = this.later.filter((l) => l.at > this.time);
      for (const l of due) l.run();
    }
    const s = this.ship;
    if (this.role === 'helmsman' || this.wheel.held) {
      s.rudderOrder = this.wheel.angle / WHEEL_RATIO;
    } else {
      this.helmsman.step(s, dt, this.say);
      this.wheel.angle = s.rudderOrder * WHEEL_RATIO;
    }
    if (this.role !== 'captain') {
      this.captain.step(s, SPEED_ORDERS[this.levers[0].index], dt, {
        // 人が受け持たない部署への催促は出さない
        helm: (o, rep) => (!rep || this.role === 'helmsman') && this.orderHelm(o, rep),
        speed: (o, rep) => (!rep || this.role === 'telegraph') && this.orderSpeed(o, rep),
      });
    }
    this.stepMachinery(dt);
    stepShip(s, dt);
    this.stepGunnery(dt);
    this.stepLookout(dt);
    if (this.caption && this.caption.until < this.time) this.caption = null;
  }

  get orderText(): string {
    return `${helmOrderSpeech(this.helmOrder, 'captain').text}　／　${this.speed.label}`;
  }
  /** 憑依中の持ち場で、次に何をすればよいか */
  get guide(): string {
    const s = this.ship;
    if (this.role === 'helmsman') {
      const o = this.helmOrder;
      if (o.kind === 'steady') {
        const d = Math.round((((o.heading - s.heading) / DEG + 540) % 360) - 180);
        if (Math.abs(d) <= 1) return `針路${heading3(o.heading / DEG)}度を保つ`;
        return `針路${heading3(o.heading / DEG)}度へ。あと${d > 0 ? '右' : '左'}に${Math.abs(d)}度`;
      }
      const want = o.kind === 'midships' ? 0 : Math.round(o.angle / DEG);
      const now = Math.round(s.rudderOrder / DEG);
      const name = (v: number) => (v === 0 ? '中央' : `${v > 0 ? '右' : '左'}${Math.abs(v)}度`);
      return Math.abs(want - now) <= 1 ? `舵は${name(want)}。そのまま` : `舵輪を回して、舵を${name(want)}へ（いま${name(now)}）`;
    }
    if (this.role === 'telegraph') {
      const ok = this.levers.every((l) => SPEED_ORDERS[l.index] === this.speed);
      return ok ? `${this.speed.label}を保つ` : `両方の把手を「${this.speed.label}」へ回す`;
    }
    if (this.role === 'engine') {
      for (const k of [0, 1] as const) {
        const want = SPEED_ORDERS[this.engineOrder[k]];
        const side = k ? '右舷' : '左舷';
        if (this.engineAt[k] !== this.engineOrder[k]) return `号令「${want.label}」。${side}の応答器を同じ位置へ回す`;
      }
      for (const k of [0, 1] as const) {
        const want = SPEED_ORDERS[this.engineOrder[k]].rpm;
        const now = Math.round(this.machinery.rpm(k));
        const side = k ? '右舷' : '左舷';
        if (Math.abs(want - now) <= 8) continue;
        const v = this.machinery.valves[k];
        const act = want >= 0 ? (v.astern > 0.01 ? '後進弁を閉める' : want > now ? '前進弁を開ける' : '前進弁を絞る') : (v.ahead > 0.01 ? '前進弁を閉める' : want < now ? '後進弁を開ける' : '後進弁を絞る');
        return `${side}の${act}。回転 ${Math.abs(want)}へ（いま${Math.abs(now)}）`;
      }
      return `回転を保つ（左${Math.abs(Math.round(this.machinery.rpm(0)))}・右${Math.abs(Math.round(this.machinery.rpm(1)))}）`;
    }
    if (this.role === 'boiler') {
      const m = this.machinery;
      const next = (k: 0 | 1) => SPEED_ORDERS[this.engineOrder[k]].rpm;
      const want = burnersFor(Math.max(steamDemand(s.rpmPort, s.rpmStbd), steamDemand(next(0), next(1))) + (30 - m.pressure) * 0.04);
      const head = `蒸気${m.pressure.toFixed(0)}　噴燃器${m.lit}本`;
      if (want !== m.lit) return `${head}。${want}本に${want > m.lit ? '増やす' : '減らす'}`;
      if (m.smoke > 0) return `${head}。黒煙。送風を強める`;
      if (m.smoke < 0) return `${head}。白煙。送風を絞る`;
      return `${head}。このまま保つ`;
    }
    const g = this.gunnery;
    const turn = (e: number) => `${e > 0 ? '右' : '左'}へ${Math.abs(e / DEG) < 2 ? Math.abs(e / DEG).toFixed(1) : Math.round(Math.abs(e / DEG))}度`;
    if (this.role === 'gunner') {
      const sol = g.solution;
      if (!sol) return '次の的を待つ';
      const dt = wrapPi(sol.train - g.train);
      const de = sol.elev - g.elev;
      if (Math.abs(dt) > 0.3 * DEG) return `左の輪で旋回の針を中央へ（${turn(dt)}）`;
      if (Math.abs(de) > 0.06 * DEG) return `右の輪で仰角の針を中央へ（${de > 0 ? '右に回して上げる' : '左に回して下げる'}）`;
      return g.guns.some((x) => x.loaded) ? '照準よし。引き金を握って撃つ' : '照準よし。装填を待つ';
    }
    if (this.role === 'loader') {
      const i = g.guns.findIndex((x) => !x.loaded);
      if (i < 0) return '装填よし。撃つのを待つ';
      const x = g.guns[i];
      const side = i ? '右' : '左';
      if (!x.shell) return `右の台の弾丸を、${side}の砲の装填台へ`;
      if (!x.charge) return `左の台の装薬を、${side}の砲の装填台へ`;
      return `${side}の装填レバーを握る`;
    }
    if (this.role === 'torpedo') {
      if (!g.mounts.some((m) => m.tubes)) {
        const wait = Math.max(...g.mounts.map((m) => m.reload));
        return wait > 0 ? `次発装填中（あと${Math.ceil(wait)}秒）` : '魚雷を撃ち尽くした。艦長の号令パネルで的を出し直す';
      }
      if (g.torpedoSolution === null) return '次の的を待つ';
      const e = wrapPi(g.torpedoSolution - g.mountTrain);
      if (Math.abs(e) > 0.3 * DEG) return `輪を回して発射管を${turn(e)}`;
      return mountInArc(g.mountTrain) ? '照準よし。赤い発射梃を握る' : '舷側へ向くまで撃てない';
    }
    if (this.role === 'lookout') {
      const c = this.contacts.list.find((x) => !x.reported);
      if (!c) return '望遠鏡を握って向きを変え、水平線を見張る';
      const b = relativeBearing(s, c);
      const area = Math.abs(b) < 20 ? '艦首の方向' : `${b > 0 ? '右舷' : '左舷'}の${Math.abs(b) < 65 ? '前方' : '横'}`;
      return `${area}に何かある。望遠鏡の中央にとらえて報告する`;
    }
    return '';
  }
  get status(): string {
    const s = this.ship;
    const r = Math.round(s.rudder / DEG);
    return `針路 ${heading3(s.heading / DEG)}　速力 ${Math.abs(s.u / KNOT).toFixed(1)}節　舵 ${r === 0 ? '中央' : `${r > 0 ? '右' : '左'}${Math.abs(r)}`}`;
  }
}

/** 弾着の観測。近弾か遠弾か、左右にそれたかを知らせる */
function spotSpeech(range: number, side: number, hit: boolean): Speech {
  if (hit) return { who: 'lookout', text: '命中', voice: ['hit'] };
  if (!range && !side) return { who: 'lookout', text: '挟叉', voice: ['straddle'] };
  const words: string[] = [], voice: string[] = [];
  if (range) { words.push(range > 0 ? '遠' : '近'); voice.push(range > 0 ? 'spot_far' : 'spot_near'); }
  if (side) { words.push(side > 0 ? '右' : '左'); voice.push(range ? (side > 0 ? 'migi' : 'hidari') : side > 0 ? 'spot_right' : 'spot_left'); }
  return { who: 'lookout', text: `弾着、${words.join('、')}`, voice };
}
