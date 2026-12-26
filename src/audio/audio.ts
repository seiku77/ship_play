import type { RoleId, Speech } from '../sim/crew';

/** 波・風・機関の音は合成、声は事前に作った 1 ファイルを切り出して鳴らす */
export class ShipAudio {
  private ctx: AudioContext | null = null;
  private voice: AudioBuffer | null = null;
  private table: Record<string, [number, number]> = {};
  private master!: GainNode;
  private sea!: GainNode;
  private wind!: GainNode;
  private windF!: BiquadFilterNode;
  private engine!: GainNode;
  private engineOsc: OscillatorNode[] = [];
  private queueEnd: Partial<Record<RoleId, number>> = {};
  private furnace!: GainNode;
  private hiss!: GainNode;
  private whine!: GainNode;
  private whineOsc!: OscillatorNode;
  private noise!: AudioBuffer;
  volume = 0.8;
  voiceOn = true;

  constructor(private base: string) {}

  /** 利用者の操作の中で呼ぶ。ブラウザの制限で、それまで音は出せない */
  async start(): Promise<void> {
    if (this.ctx) return void this.ctx.resume();
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 4;
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = noise;
    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return { f, g };
    };
    this.sea = loop('lowpass', 480, 0.4).g;
    const w = loop('bandpass', 420, 1.4);
    this.wind = w.g;
    this.windF = w.f;
    this.furnace = loop('lowpass', 260, 0.9).g;
    this.hiss = loop('highpass', 2600, 0.7).g;
    this.whineOsc = ctx.createOscillator();
    this.whineOsc.type = 'triangle';
    this.whine = ctx.createGain();
    this.whine.gain.value = 0;
    this.whineOsc.connect(this.whine).connect(this.master);
    this.whineOsc.start();
    this.engine = ctx.createGain();
    this.engine.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    lp.connect(this.engine).connect(this.master);
    for (const m of [1, 2.01, 3.98]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 20 * m;
      const g = ctx.createGain();
      g.gain.value = 0.5 / m;
      o.connect(g).connect(lp);
      o.start();
      this.engineOsc.push(o);
    }
    try {
      const [buf, table] = await Promise.all([
        fetch(`${this.base}voice/voice.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)),
        fetch(`${this.base}voice/voice.json`).then((r) => r.json()),
      ]);
      this.voice = buf;
      this.table = table;
    } catch (e) {
      console.warn('音声を読み込めませんでした。字幕だけで続けます', e);
    }
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** speed は m/s、outside は 0（室内）〜1（屋外） */
  update(rpm: number, speed: number, wind: number, waveHeight: number, outside: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rel = wind + speed;
    const out = 0.35 + 0.65 * outside;
    this.sea.gain.setTargetAtTime((0.05 + Math.min(0.24, speed * 0.012 + waveHeight * 0.02)) * out, t, 0.4);
    this.wind.gain.setTargetAtTime(Math.min(0.2, rel * rel * 0.00022) * out, t, 0.6);
    this.windF.frequency.setTargetAtTime(260 + rel * 14 + Math.sin(t * 0.7) * 50, t, 0.5);
    const r = Math.abs(rpm) / 380;
    this.engine.gain.setTargetAtTime(0.012 + 0.07 * r, t, 0.4);
    this.engineOsc.forEach((o, i) => o.frequency.setTargetAtTime((22 + 46 * r) * [1, 2.01, 3.98][i], t, 0.5));
  }

  /** 缶室の送風と炎、機関室のタービン、安全弁の音 */
  machinery(zone: 'deck' | 'boiler' | 'engine' | 'turret', fan: number, fire: number, load: number, blowing: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.furnace.gain.setTargetAtTime(zone === 'boiler' ? 0.06 + 0.22 * fan + 0.14 * fire : 0, t, 0.3);
    this.hiss.gain.setTargetAtTime(blowing ? (zone === 'deck' ? 0.14 : 0.07) : 0, t, 0.2);
    this.whine.gain.setTargetAtTime(zone === 'engine' ? 0.006 + 0.03 * load : 0, t, 0.4);
    this.whineOsc.frequency.setTargetAtTime(180 + 900 * load, t, 0.6);
  }

  /** 声の高さを役ごとに少し変える */
  say(s: Speech): number {
    if (!this.ctx || !this.voice || !this.voiceOn) return 0;
    const rate = { captain: 0.93, helmsman: 1.05, telegraph: 1.0, lookout: 1.1, engine: 0.9, boiler: 1.08, gunner: 0.96, loader: 1.12, torpedo: 1.02 }[s.who];
    let t = Math.max(this.ctx.currentTime + 0.02, this.queueEnd[s.who] ?? 0);
    const t0 = t;
    for (const key of s.voice) {
      const clip = this.table[key];
      if (!clip) continue;
      const src = this.ctx.createBufferSource();
      src.buffer = this.voice;
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      g.gain.value = 1.1;
      src.connect(g).connect(this.master);
      src.start(t, clip[0], clip[1]);
      t += clip[1] / rate + 0.03;
    }
    this.queueEnd[s.who] = t + 0.15;
    return t - t0;
  }

  /** 砲声と爆発。delay は音が届くまでの時間 [s] */
  boom(strength: number, delay = 0, muffled = false): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay + 0.01;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(muffled ? 500 : 2400, t);
    f.frequency.exponentialRampToValueAtTime(90, t + 1.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.9 * strength, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 1.7);
    this.ping(52, 0.45 * strength, t, 0.5);
  }

  /** 速力通信器の鐘 */
  bell(times = 1, pitch = 1): void {
    if (!this.ctx) return;
    for (let i = 0; i < times; i++) {
      const t = this.ctx.currentTime + i * 0.17;
      for (const [f, a] of [[1980, 0.12], [3170, 0.07], [5230, 0.035]]) this.ping(f * pitch, a, t, 0.55);
    }
  }
  /** 舵輪や把手の手応えの代わりに鳴らす短い音 */
  click(strength = 1): void {
    if (!this.ctx) return;
    this.ping(320, 0.09 * strength, this.ctx.currentTime, 0.03);
    this.ping(1450, 0.035 * strength, this.ctx.currentTime, 0.02);
  }
  tap(): void {
    if (this.ctx) this.ping(900, 0.05, this.ctx.currentTime, 0.05);
  }
  private ping(freq: number, amp: number, t: number, decay: number): void {
    const o = this.ctx!.createOscillator();
    const g = this.ctx!.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + decay + 0.02);
  }
}
