// Fully procedural WebAudio sound design.
type Snd =
  | "swing" | "swingHeavy" | "flesh" | "mail" | "bone" | "block" | "parry" | "kick" | "step" | "roll"
  | "fire" | "heal" | "bell" | "horn" | "arrow" | "magic" | "death" | "execute" | "ui" | "level" | "glintLight"
  | "glintHeavy" | "glintKick" | "stone" | "chain" | "boom" | "drink" | "soul";

class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  noiseBuf!: AudioBuffer;
  volume = 0.7;
  lx = 0; lz = 0; lyaw = 0;
  private last: Record<string, number> = {};
  private ambientNodes: AudioScheduledSourceNode[] = [];
  private choirTimer: number | undefined;

  init() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
    } catch { return; }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    this.master.connect(comp).connect(c.destination);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.value = v; }

  private out(x?: number, z?: number): { node: AudioNode; gain: number } | null {
    const c = this.ctx!;
    if (x === undefined || z === undefined) return { node: this.master, gain: 1 };
    const dx = x - this.lx, dz = z - this.lz;
    const d = Math.hypot(dx, dz);
    if (d > 45) return null;
    const gain = 1 / (1 + (d * d) / 160);
    const pan = c.createStereoPanner();
    const rightX = -Math.cos(this.lyaw), rightZ = Math.sin(this.lyaw);
    pan.pan.value = Math.max(-.8, Math.min(.8, (dx * rightX + dz * rightZ) / 14));
    pan.connect(this.master);
    return { node: pan, gain };
  }

  private noise(dest: AudioNode, t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, attack = .005) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(.0002, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random());
    s.stop(t + dur + .05);
  }

  private tone(dest: AudioNode, t: number, dur: number, vol: number, f0: number, f1 = f0, type: OscillatorType = "sine", attack = .004) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(.0002, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + .05);
  }

  play(name: Snd, x?: number, z?: number, v = 1) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime;
    const key = name + Math.round((x ?? 0) / 4);
    if (t - (this.last[key] ?? -1) < .04) return;
    this.last[key] = t;
    const o = this.out(x, z);
    if (!o) return;
    const d = o.node, g = o.gain * v;
    const r = .92 + Math.random() * .16;
    switch (name) {
      case "swing": this.noise(d, t, .22, .25 * g, "bandpass", 500 * r, 2200 * r, 2, .08); break;
      case "swingHeavy": this.noise(d, t, .42, .45 * g, "bandpass", 180 * r, 1200 * r, 2.4, .18); break;
      case "flesh":
        this.tone(d, t, .16, .55 * g, 150 * r, 45);
        this.noise(d, t, .18, .45 * g, "lowpass", 1500, 200, 1);
        break;
      case "mail":
        this.noise(d, t, .14, .3 * g, "highpass", 3200, 5000, 1);
        [1850, 2740, 3900].forEach((f) => this.tone(d, t, .12, .07 * g, f * r, f * r * .97, "square"));
        this.tone(d, t, .14, .4 * g, 120, 50);
        break;
      case "bone":
        for (let i = 0; i < 3; i++) this.noise(d, t + i * .022, .04, .5 * g, "bandpass", 1400 * r, 700, 6);
        this.tone(d, t, .1, .3 * g, 220 * r, 90, "triangle");
        break;
      case "block":
        [310, 523, 911, 1400].forEach((f, i) => this.tone(d, t, .3 - i * .04, .14 * g, f * r, f * r * .98, "triangle"));
        this.noise(d, t, .09, .4 * g, "bandpass", 2000, 900, 1);
        break;
      case "parry":
        [1180, 1772, 2650, 3540].forEach((f, i) => this.tone(d, t, .9 - i * .14, .18 * g, f, f * .995));
        this.noise(d, t, .08, .5 * g, "highpass", 4000, 6000, 1);
        break;
      case "kick": this.tone(d, t, .18, .6 * g, 110, 40); this.noise(d, t, .1, .3 * g, "lowpass", 700, 150); break;
      case "step": this.noise(d, t, .09, .11 * g, "lowpass", 500 * r, 120); break;
      case "roll": this.noise(d, t, .34, .2 * g, "lowpass", 900, 200, 1, .08); break;
      case "fire": this.noise(d, t, .7, .35 * g, "lowpass", 2400, 250, 1, .05); this.tone(d, t, .4, .2 * g, 90, 50, "sawtooth"); break;
      case "heal": [392, 494, 587].forEach((f, i) => this.tone(d, t + i * .08, .7, .09 * g, f, f * 1.01, "sine", .1)); break;
      case "bell":
        [1, 2.01, 2.76, 4.1, 5.4].forEach((m, i) => this.tone(d, t, 2.6 - i * .42, (.3 / (i + 1)) * g, 164 * m * r, 163 * m * r));
        break;
      case "horn":
        [55, 82.4, 110, 116].forEach((f) => this.tone(d, t, 4, .14 * g, f, f * .97, "sawtooth", .9));
        this.noise(d, t, 3.5, .1 * g, "lowpass", 400, 100, 1, 1);
        break;
      case "arrow": this.noise(d, t, .2, .3 * g, "bandpass", 3000, 900, 4); this.tone(d, t, .12, .2 * g, 240, 90, "triangle"); break;
      case "magic": this.tone(d, t, .45, .18 * g, 300 * r, 900 * r, "sawtooth", .08); this.noise(d, t, .4, .2 * g, "bandpass", 800, 3000, 5, .1); break;
      case "death": this.tone(d, t, .9, .4 * g, 190 * r, 45, "sawtooth", .03); this.noise(d, t, .6, .3 * g, "lowpass", 900, 90); break;
      case "execute":
        this.tone(d, t, .7, .7 * g, 90, 28);
        this.noise(d, t, .5, .6 * g, "lowpass", 2600, 100);
        for (let i = 0; i < 4; i++) this.noise(d, t + .04 * i, .05, .4 * g, "bandpass", 1100, 500, 5);
        break;
      case "ui": this.tone(d, t, .08, .12, 660, 880, "triangle"); break;
      case "level": [220, 330, 440, 660].forEach((f, i) => this.tone(d, t + i * .09, .8, .1, f, f, "triangle", .03)); break;
      case "glintLight": this.tone(d, t, .18, .06 * g, 2100, 2500); break;
      case "glintHeavy": this.tone(d, t, .5, .14 * g, 420, 1300, "sawtooth", .2); break;
      case "glintKick": this.tone(d, t, .2, .14 * g, 130, 320, "square", .08); break;
      case "stone": this.noise(d, t, .12, .5 * g, "bandpass", 1800, 500, 2); this.tone(d, t, .08, .2 * g, 700, 300, "square"); break;
      case "chain": for (let i = 0; i < 7; i++) this.tone(d, t + i * .035, .07, .08 * g, 1300 + Math.random() * 900, 900, "square"); break;
      case "boom": this.tone(d, t, .9, .8 * g, 80, 24); this.noise(d, t, .8, .55 * g, "lowpass", 1200, 60); break;
      case "drink": for (let i = 0; i < 3; i++) this.tone(d, t + i * .16, .13, .18 * g, 260, 520); break;
      case "soul": this.tone(d, t, 1.1, .14 * g, 520, 1040, "sine", .3); this.tone(d, t, 1.1, .1 * g, 527, 1052, "sine", .3); break;
    }
  }

  startAmbient() {
    if (!this.ctx || this.ambientNodes.length) return;
    const c = this.ctx;
    const bus = c.createGain();
    bus.gain.value = .16;
    bus.connect(this.master);
    // wind
    const n = c.createBufferSource();
    n.buffer = this.noiseBuf; n.loop = true;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 340; f.Q.value = .8;
    const lfo = c.createOscillator(); lfo.frequency.value = .09;
    const lg = c.createGain(); lg.gain.value = 180;
    lfo.connect(lg).connect(f.frequency);
    n.connect(f).connect(bus);
    n.start(); lfo.start();
    this.ambientNodes.push(n, lfo);
    // drone
    [36.7, 55, 55.4].forEach((fr, i) => {
      const o = c.createOscillator(); o.type = i ? "sawtooth" : "sine"; o.frequency.value = fr;
      const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 160;
      const g = c.createGain(); g.gain.value = i ? .2 : .6;
      o.connect(lp).connect(g).connect(bus); o.start();
      this.ambientNodes.push(o);
    });
    // distant choir
    const chords = [[146.8, 174.6, 220], [130.8, 155.6, 196], [116.5, 146.8, 174.6], [110, 130.8, 164.8]];
    let idx = 0;
    const sing = () => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      chords[idx++ % 4].forEach((fr) => {
        this.tone(bus, t, 8, .12, fr, fr * 1.004, "triangle", 3);
        this.tone(bus, t, 8, .07, fr * 2.005, fr * 2, "sine", 3.5);
      });
      this.tone(bus, t + 2, 3, .12, 82, 81, "sine", .01);
    };
    sing();
    this.choirTimer = window.setInterval(sing, 7600);
  }

  stopAmbient() {
    this.ambientNodes.forEach((n) => { try { n.stop(); } catch { /* already stopped */ } });
    this.ambientNodes = [];
    clearInterval(this.choirTimer);
  }
}

export const audio = new AudioEngine();
