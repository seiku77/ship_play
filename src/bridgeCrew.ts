import type { ShipAudio } from './audio/audio';
import { telegraphAngle } from './render/instruments';
import { DEG, KNOT } from './sim/constants';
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
    const token = ++this.acks[side];
    this.after(1.8, () => {
      if (token !== this.acks[side]) return;
      this.reply[side] = telegraphAngle(i);
      this.audio.bell(2, 1.25);
      const rpm = SPEED_ORDERS[i].rpm;
      if (side === 0) this.ship.rpmOrderPort = rpm;
      else this.ship.rpmOrderStbd = rpm;
    });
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
    // 抜けた持ち場は AI がいまの号令で引き継ぐ
    if (role !== 'helmsman') this.helmsman.give(this.helmOrder);
    if (role !== 'telegraph') this.after(1.2, () => this.role !== 'telegraph' && this.moveLevers(SPEED_ORDERS.indexOf(this.speed)));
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
    stepShip(s, dt);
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
