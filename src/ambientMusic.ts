interface ChordDef { pad: number[]; sub: number; scale: number[]; }
const DEEP_SHIFT = Math.pow(2, -5 / 12);
const shiftChord = (pad: number[], sub: number, scale: number[]): ChordDef => ({
  pad: pad.map(f => f * DEEP_SHIFT),
  sub: sub * DEEP_SHIFT < 48 ? sub * DEEP_SHIFT * 2 : sub * DEEP_SHIFT,
  scale: scale.map(f => f * DEEP_SHIFT)
});
const PROGRESSIONS: ChordDef[][] = [
  [
    shiftChord([174.61, 220.0, 261.63, 329.63, 392.0], 87.31, [349.23, 392.0, 440.0, 493.88, 523.25, 659.25, 698.46, 783.99, 880.0]),
    shiftChord([196.0, 246.94, 293.66, 329.63, 440.0], 98.0, [392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 880.0, 987.77]),
    shiftChord([164.81, 196.0, 246.94, 293.66, 392.0], 82.41, [329.63, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99, 987.77]),
    shiftChord([110.0, 164.81, 196.0, 246.94, 261.63], 55.0, [261.63, 293.66, 329.63, 392.0, 440.0, 493.88, 523.25, 659.25, 783.99])
  ],
  [
    shiftChord([130.81, 164.81, 196.0, 246.94, 293.66], 65.41, [261.63, 293.66, 329.63, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99]),
    shiftChord([110.0, 164.81, 196.0, 246.94, 261.63], 55.0, [329.63, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99]),
    shiftChord([174.61, 220.0, 261.63, 329.63, 493.88], 87.31, [349.23, 392.0, 440.0, 493.88, 523.25, 659.25, 783.99, 880.0]),
    shiftChord([196.0, 246.94, 329.63, 392.0, 440.0], 98.0, [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 783.99])
  ],
  [
    shiftChord([146.83, 174.61, 220.0, 261.63, 329.63], 73.42, [293.66, 329.63, 349.23, 440.0, 523.25, 587.33, 659.25, 698.46, 880.0]),
    shiftChord([116.54, 174.61, 220.0, 293.66, 329.63], 58.27, [293.66, 329.63, 349.23, 440.0, 466.16, 587.33, 659.25, 698.46]),
    shiftChord([174.61, 220.0, 261.63, 329.63, 392.0], 87.31, [349.23, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0]),
    shiftChord([130.81, 164.81, 220.0, 293.66, 392.0], 65.41, [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99])
  ],
  [
    shiftChord([110.0, 164.81, 196.0, 261.63, 293.66], 55.0, [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99]),
    shiftChord([174.61, 220.0, 261.63, 329.63, 392.0], 87.31, [349.23, 392.0, 440.0, 523.25, 659.25, 698.46, 783.99]),
    shiftChord([130.81, 164.81, 196.0, 246.94, 293.66], 65.41, [293.66, 329.63, 392.0, 440.0, 493.88, 523.25, 659.25, 783.99]),
    shiftChord([164.81, 196.0, 246.94, 293.66, 392.0], 82.41, [293.66, 329.63, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25, 783.99])
  ]
];
const BOOT_CROWN = [392.0, 493.88, 587.33, 329.63, 659.25];
const pick = (max: number) => Math.floor(Math.random() * max);
const rand = (min: number, max: number) => min + Math.random() * (max - min);
class AmbientMusicEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private bus: GainNode | null = null;
  private delayIn: GainNode | null = null;
  private irBuffer: AudioBuffer | null = null;
  private windBuffer: AudioBuffer | null = null;
  private windSrc: AudioBufferSourceNode | null = null;
  private windLfo: OscillatorNode | null = null;
  private windNodes: AudioNode[] = [];
  private bootBusSub: GainNode | null = null;
  private bootBusWet: GainNode | null = null;
  private bootSrcs = new Set<AudioScheduledSourceNode>();
  private bootNodes: AudioNode[] = [];
  private bootSparkTimer: number | null = null;
  private bootStopTimer: number | null = null;
  private bootActive = false;
  private bootPlayed = false;
  private playing = false;
  private loopRunning = false;
  private unlockAttached = false;
  private targetVol = 0.25;
  private progIdx = 0;
  private chordInProg = 0;
  private curChord: ChordDef = PROGRESSIONS[0][0];
  private lastStyle = -1;
  private firstChord = true;
  private chordTimer: number | null = null;
  private phraseTimer: number | null = null;
  private stopTimer: number | null = null;
  private sources = new Set<AudioScheduledSourceNode>();
  private cleanTimers = new Set<number>();
  private readonly onUnlock = () => { this.detachUnlock(); if (this.playing) this.resumeAndBegin(); };
  isPlaying(): boolean { return this.playing; }
  setVolume(vol: number): void {
    const v = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0));
    this.targetVol = v;
    if (this.ctx && this.master && (this.playing || this.bootActive) && this.ctx.state === "running") {
      this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.04);
    }
  }
  fadeTo(vol: number, ms: number): void {
    const v = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0));
    this.targetVol = v;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(v, now + Math.max(0.02, ms / 1000));
  }
  playBootChime(): void {
    if (this.bootPlayed) return;
    const ctx = this.ensureGraph(); if (!ctx) return;
    this.bootPlayed = true;
    const trigger = () => {
      if (ctx.state !== "running" || !this.master || !this.bus || !this.comp || !this.delayIn) return;
      this.bootActive = true;
      const now = ctx.currentTime + 0.05;
      const ceilEnd = now + 45;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
      this.master.gain.linearRampToValueAtTime(Math.max(0.0001, this.targetVol), now + 0.28);
      const bSub = ctx.createGain(); bSub.gain.value = 1; bSub.connect(this.comp);
      const bWet = ctx.createGain(); bWet.gain.value = 1; bWet.connect(this.bus);
      this.bootBusSub = bSub; this.bootBusWet = bWet;
      this.bootNodes.push(bSub, bWet);
      [65.41, 98.0].forEach((freq, idx) => {
        const s = ctx.createOscillator(); s.type = "sine"; s.frequency.value = freq;
        const sg = ctx.createGain(); const pk = idx === 0 ? 0.14 : 0.07;
        sg.gain.setValueAtTime(0.0001, now);
        sg.gain.linearRampToValueAtTime(pk, now + 1.2);
        sg.gain.setValueAtTime(pk, ceilEnd - 5);
        sg.gain.exponentialRampToValueAtTime(0.0001, ceilEnd);
        s.connect(sg); sg.connect(bSub); s.start(now); s.stop(ceilEnd + 0.2);
        this.bootNodes.push(s, sg); this.bootSrcs.add(s);
      });
      const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 0.14;
      const lfoG = ctx.createGain(); lfoG.gain.value = 160;
      lfo.connect(lfoG); lfo.start(now); lfo.stop(ceilEnd + 0.2);
      this.bootNodes.push(lfo, lfoG); this.bootSrcs.add(lfo);
      [130.81, 196.0, 293.66, 329.63].forEach((freq, idx) => {
        const st = now + idx * 0.12;
        const o1 = ctx.createOscillator(); o1.type = "triangle"; o1.frequency.value = freq; o1.detune.value = -7;
        const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = freq; o2.detune.value = 7;
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 1.0;
        lp.frequency.setValueAtTime(220, st);
        lp.frequency.exponentialRampToValueAtTime(1020, st + 1.5);
        lp.frequency.exponentialRampToValueAtTime(600, st + 4.2);
        lfoG.connect(lp.frequency);
        const pan = ctx.createStereoPanner(); pan.pan.value = (idx - 1.5) * 0.3;
        const vg = ctx.createGain();
        vg.gain.setValueAtTime(0.0001, st);
        vg.gain.linearRampToValueAtTime(0.052, st + 1.35);
        vg.gain.setValueAtTime(0.044, ceilEnd - 5);
        vg.gain.exponentialRampToValueAtTime(0.0001, ceilEnd);
        o1.connect(lp); o2.connect(lp); lp.connect(pan); pan.connect(vg); vg.connect(bWet);
        o1.start(st); o2.start(st); o1.stop(ceilEnd + 0.2); o2.stop(ceilEnd + 0.2);
        this.bootNodes.push(o1, o2, lp, pan, vg); this.bootSrcs.add(o1); this.bootSrcs.add(o2);
      });
      this.spawnBootCrown(392.0, 0.45, -0.45);
      this.spawnBootCrown(493.88, 1.05, 0.45);
      this.spawnBootCrown(587.33, 1.65, 0);
      this.queueBootCrown(3100);
    };
    if (ctx.state === "running") trigger();
    else void ctx.resume().then(trigger).catch(() => {});
  }
  private spawnBootCrown(freq: number, offsetSec: number, panVal: number): void {
    if (!this.ctx || !this.bootBusWet || !this.delayIn) return;
    const ctx = this.ctx;
    const st = ctx.currentTime + 0.04 + offsetSec;
    const dec = rand(3.2, 4.4);
    const o1 = ctx.createOscillator(); o1.type = "sine"; o1.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = freq * 2;
    const g2 = ctx.createGain(); g2.gain.value = 0.12;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, st);
    gn.gain.linearRampToValueAtTime(0.042, st + 0.12);
    gn.gain.exponentialRampToValueAtTime(0.0001, st + dec);
    const pan = ctx.createStereoPanner(); pan.pan.value = panVal;
    o1.connect(gn); o2.connect(g2); g2.connect(gn); gn.connect(pan);
    pan.connect(this.bootBusWet); pan.connect(this.delayIn);
    o1.start(st); o2.start(st); o1.stop(st + dec + 0.12); o2.stop(st + dec + 0.12);
    this.track([o1, o2, g2, gn, pan], [o1, o2], (offsetSec + dec + 0.4) * 1000);
  }
  private queueBootCrown(waitMs: number): void {
    if (!this.bootActive) return;
    this.bootSparkTimer = window.setTimeout(() => {
      if (!this.bootActive) return;
      this.spawnBootCrown(BOOT_CROWN[pick(BOOT_CROWN.length)], 0, rand(-0.6, 0.6));
      this.queueBootCrown(rand(2600, 4200));
    }, waitMs);
  }
  private fadeOutBoot(ms: number): void {
    if (!this.bootActive) return;
    this.bootActive = false;
    if (this.bootSparkTimer !== null) { window.clearTimeout(this.bootSparkTimer); this.bootSparkTimer = null; }
    if (this.ctx) {
      const now = this.ctx.currentTime;
      const dur = Math.max(0.08, ms / 1000);
      [this.bootBusSub, this.bootBusWet].forEach(b => {
        if (!b) return;
        b.gain.cancelScheduledValues(now);
        b.gain.setValueAtTime(Math.max(0.0001, b.gain.value), now);
        b.gain.linearRampToValueAtTime(0.0001, now + dur);
      });
    }
    if (this.bootStopTimer !== null) window.clearTimeout(this.bootStopTimer);
    this.bootStopTimer = window.setTimeout(() => { this.teardownBoot(); }, ms + 180);
  }
  private teardownBoot(): void {
    this.bootActive = false;
    if (this.bootSparkTimer !== null) { window.clearTimeout(this.bootSparkTimer); this.bootSparkTimer = null; }
    if (this.bootStopTimer !== null) { window.clearTimeout(this.bootStopTimer); this.bootStopTimer = null; }
    this.bootSrcs.forEach(s => { try { s.stop(); } catch {} try { s.disconnect(); } catch {} });
    this.bootSrcs.clear();
    this.bootNodes.forEach(n => { try { n.disconnect(); } catch {} });
    this.bootNodes = []; this.bootBusSub = null; this.bootBusWet = null;
  }
  start(): void {
    if (this.stopTimer !== null) { window.clearTimeout(this.stopTimer); this.stopTimer = null; }
    this.playing = true;
    this.attachUnlock();
    this.resumeAndBegin();
  }
  stop(): void {
    this.playing = false; this.loopRunning = false;
    this.detachUnlock();
    if (this.chordTimer !== null) { window.clearTimeout(this.chordTimer); this.chordTimer = null; }
    if (this.phraseTimer !== null) { window.clearTimeout(this.phraseTimer); this.phraseTimer = null; }
    if (this.bootSparkTimer !== null) { window.clearTimeout(this.bootSparkTimer); this.bootSparkTimer = null; }
    this.cleanTimers.forEach(t => window.clearTimeout(t));
    this.cleanTimers.clear();
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 0.3);
    }
    if (this.stopTimer !== null) window.clearTimeout(this.stopTimer);
    this.stopTimer = window.setTimeout(() => {
      this.stopTimer = null;
      this.teardownBoot();
      this.stopWind();
      this.sources.forEach(s => { try { s.stop(); } catch {} try { s.disconnect(); } catch {} });
      this.sources.clear();
    }, 340);
  }
  private attachUnlock(): void {
    if (this.unlockAttached) return;
    this.unlockAttached = true;
    window.addEventListener("pointerdown", this.onUnlock, { capture: true, passive: true });
    window.addEventListener("keydown", this.onUnlock, { capture: true, passive: true });
  }
  private detachUnlock(): void {
    if (!this.unlockAttached) return;
    this.unlockAttached = false;
    window.removeEventListener("pointerdown", this.onUnlock, true);
    window.removeEventListener("keydown", this.onUnlock, true);
  }
  private ensureGraph(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    const master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.knee.value = 20; comp.ratio.value = 3.5; comp.attack.value = 0.06; comp.release.value = 0.35;
    const conv = ctx.createConvolver();
    this.irBuffer = this.buildImpulse(ctx, 6.5);
    conv.buffer = this.irBuffer;
    const wet = ctx.createGain(); wet.gain.value = 0.9;
    const dry = ctx.createGain(); dry.gain.value = 0.34;
    const bus = ctx.createGain(); bus.gain.value = 1;
    bus.connect(conv); bus.connect(dry); conv.connect(wet); wet.connect(comp); dry.connect(comp);
    const delayIn = ctx.createGain(); delayIn.gain.value = 1;
    const delL = ctx.createDelay(1.2); delL.delayTime.value = 0.43;
    const delR = ctx.createDelay(1.2); delR.delayTime.value = 0.64;
    const lpL = ctx.createBiquadFilter(); lpL.type = "lowpass"; lpL.frequency.value = 1350;
    const lpR = ctx.createBiquadFilter(); lpR.type = "lowpass"; lpR.frequency.value = 1220;
    const fbLR = ctx.createGain(); fbLR.gain.value = 0.34;
    const fbRL = ctx.createGain(); fbRL.gain.value = 0.32;
    const panL = ctx.createStereoPanner(); panL.pan.value = -0.62;
    const panR = ctx.createStereoPanner(); panR.pan.value = 0.62;
    const dOut = ctx.createGain(); dOut.gain.value = 0.46;
    delayIn.connect(delL); delL.connect(lpL); lpL.connect(fbLR); fbLR.connect(delR);
    delR.connect(lpR); lpR.connect(fbRL); fbRL.connect(delL);
    lpL.connect(panL); lpR.connect(panR); panL.connect(dOut); panR.connect(dOut); dOut.connect(bus);
    comp.connect(master); master.connect(ctx.destination);
    this.windBuffer = this.buildPinkNoise(ctx, 8);
    this.ctx = ctx; this.master = master; this.comp = comp; this.bus = bus; this.delayIn = delayIn;
    return ctx;
  }
  private buildImpulse(ctx: AudioContext, sec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const fadeIn = Math.floor(ctx.sampleRate * 0.03);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 2.9) * (i < fadeIn ? i / fadeIn : 1);
        lp += ((Math.random() * 2 - 1) - lp) * 0.095;
        d[i] = lp * env;
      }
    }
    return buf;
  }
  private buildPinkNoise(ctx: AudioContext, sec: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let b0 = 0; let b1 = 0; let b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.950 * b2 + w * 0.048;
        d[i] = (b0 + b1 + b2 + w * 0.014) * 0.36;
      }
    }
    return buf;
  }
  private startWind(): void {
    if (!this.ctx || !this.comp || !this.windBuffer || this.windSrc) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.windBuffer; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 340; bp.Q.value = 0.72;
    const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 0.03;
    const lfoG = ctx.createGain(); lfoG.gain.value = 160;
    const g = ctx.createGain(); g.gain.value = 0.018;
    lfo.connect(lfoG); lfoG.connect(bp.frequency);
    src.connect(bp); bp.connect(g); g.connect(this.comp); src.start(); lfo.start();
    this.windSrc = src; this.windLfo = lfo; this.windNodes = [src, bp, lfo, lfoG, g];
  }
  private stopWind(): void {
    try { this.windSrc?.stop(); } catch {} try { this.windLfo?.stop(); } catch {}
    this.windNodes.forEach(n => { try { n.disconnect(); } catch {} });
    this.windSrc = null; this.windLfo = null; this.windNodes = [];
  }
  private resumeAndBegin(): void {
    const ctx = this.ensureGraph(); if (!ctx) return;
    const go = () => {
      if (!this.playing || ctx.state !== "running") return;
      this.detachUnlock();
      const fromBoot = this.bootActive;
      if (fromBoot) this.fadeOutBoot(2800);
      if (!this.loopRunning) {
        this.loopRunning = true; this.firstChord = true;
        this.startWind();
        this.fadeTo(this.targetVol, fromBoot ? 2200 : 3000);
        this.scheduleChord();
        this.queuePhrase(fromBoot ? rand(2400, 4200) : rand(1500, 3000));
      } else {
        this.fadeTo(this.targetVol, 1000);
      }
    };
    if (ctx.state === "running") go();
    else void ctx.resume().then(go).catch(() => {});
  }
  private track(nodes: AudioNode[], srcs: AudioScheduledSourceNode[], ms: number): void {
    srcs.forEach(s => this.sources.add(s));
    const tid = window.setTimeout(() => {
      this.cleanTimers.delete(tid);
      srcs.forEach(s => { this.sources.delete(s); try { s.stop(); } catch {} });
      nodes.forEach(n => { try { n.disconnect(); } catch {} });
    }, ms);
    this.cleanTimers.add(tid);
  }
  private nextChord(): ChordDef {
    const prog = PROGRESSIONS[this.progIdx];
    const ch = prog[this.chordInProg];
    this.chordInProg++;
    if (this.chordInProg >= prog.length) {
      this.chordInProg = 0;
      let next = pick(PROGRESSIONS.length);
      if (next === this.progIdx) next = (next + 1) % PROGRESSIONS.length;
      this.progIdx = next;
    }
    return ch;
  }
  private scheduleChord(): void {
    if (!this.playing || !this.ctx || !this.bus || !this.comp) return;
    const ctx = this.ctx;
    const ch = this.nextChord(); this.curChord = ch;
    const dur = rand(12.5, 19.0);
    const sparse = !this.firstChord && Math.random() < 0.22;
    const attack = this.firstChord ? rand(2.4, 3.2) : rand(4.0, 6.0);
    const release = rand(5.8, 8.0); this.firstChord = false;
    const start = ctx.currentTime + 0.08;
    const relStart = start + dur; const end = relStart + release;
    const nodes: AudioNode[] = []; const srcs: AudioScheduledSourceNode[] = [];
    const lfo = ctx.createOscillator(); lfo.type = "sine"; lfo.frequency.value = rand(0.03, 0.064);
    const lfoG = ctx.createGain(); lfoG.gain.value = 280;
    lfo.connect(lfoG); lfo.start(start); lfo.stop(end + 0.08);
    nodes.push(lfo, lfoG); srcs.push(lfo);
    const activeNotes = sparse ? [ch.pad[0], ch.pad[2]] : ch.pad;
    const amp = (sparse ? 0.036 : 0.058) / Math.max(1, activeNotes.length) * 2.1;
    activeNotes.forEach((baseFreq, idx) => {
      const freq = Math.min(560, baseFreq);
      const o1 = ctx.createOscillator(); o1.type = "sine"; o1.frequency.value = freq; o1.detune.value = -rand(4, 7);
      const o2 = ctx.createOscillator(); o2.type = "triangle"; o2.frequency.value = freq; o2.detune.value = rand(4, 7);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 620; lp.Q.value = 0.8;
      const pan = ctx.createStereoPanner(); pan.pan.value = idx === 0 ? 0 : rand(-0.5, 0.5);
      const vg = ctx.createGain();
      vg.gain.setValueAtTime(0.0001, start); vg.gain.linearRampToValueAtTime(amp, start + attack);
      vg.gain.setValueAtTime(amp, relStart); vg.gain.linearRampToValueAtTime(0.0001, end);
      lfoG.connect(lp.frequency); o1.connect(lp); o2.connect(lp); lp.connect(pan); pan.connect(vg); vg.connect(this.bus!);
      o1.start(start); o2.start(start); o1.stop(end + 0.08); o2.stop(end + 0.08);
      nodes.push(o1, o2, lp, pan, vg); srcs.push(o1, o2);
    });
    const sub = ctx.createOscillator(); sub.type = "sine"; sub.frequency.value = ch.sub;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, start); sg.gain.linearRampToValueAtTime(sparse ? 0.068 : 0.115, start + 4.2);
    sg.gain.setValueAtTime(sparse ? 0.068 : 0.115, relStart); sg.gain.linearRampToValueAtTime(0.0001, end);
    sub.connect(sg); sg.connect(this.comp); sub.start(start); sub.stop(end + 0.08);
    nodes.push(sub, sg); srcs.push(sub);
    this.track(nodes, srcs, (dur + release + 0.45) * 1000);
    this.chordTimer = window.setTimeout(() => this.scheduleChord(), dur * 1000);
  }
  private playFeltNote(freq: number, offsetSec: number, gainPeak: number, decaySec: number, panVal: number): void {
    if (!this.ctx || !this.bus || !this.delayIn) return;
    const ctx = this.ctx; const st = ctx.currentTime + 0.04 + offsetSec; const end = st + decaySec + 0.15;
    const o1 = ctx.createOscillator(); o1.type = "sine"; o1.frequency.value = freq; o1.detune.value = rand(-2.5, 2.5);
    const o2 = ctx.createOscillator(); o2.type = "triangle"; o2.frequency.value = freq * 2; o2.detune.value = rand(-3, 3);
    const g2 = ctx.createGain(); g2.gain.value = 0.11;
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(Math.min(1800, freq * 4.2), st);
    lp.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.25), st + decaySec * 0.65);
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, st); gn.gain.linearRampToValueAtTime(gainPeak, st + rand(0.018, 0.036));
    gn.gain.exponentialRampToValueAtTime(0.0001, st + decaySec);
    const pan = ctx.createStereoPanner(); pan.pan.value = panVal;
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(gn); gn.connect(pan);
    pan.connect(this.bus); pan.connect(this.delayIn);
    o1.start(st); o2.start(st); o1.stop(end); o2.stop(end);
    this.track([o1, o2, g2, lp, gn, pan], [o1, o2], (offsetSec + decaySec + 0.4) * 1000);
  }
  private playChime(freq: number, offsetSec: number, gainPeak: number, panVal: number): void {
    if (!this.ctx || !this.bus || !this.delayIn) return;
    const ctx = this.ctx; const st = ctx.currentTime + 0.04 + offsetSec; const decay = rand(2.4, 3.8);
    const o1 = ctx.createOscillator(); o1.type = "sine"; o1.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = "sine"; o2.frequency.value = freq * 2;
    const g2 = ctx.createGain(); g2.gain.value = 0.08;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0.0001, st); gn.gain.linearRampToValueAtTime(gainPeak, st + 0.02);
    gn.gain.exponentialRampToValueAtTime(0.0001, st + decay);
    const pan = ctx.createStereoPanner(); pan.pan.value = panVal;
    o1.connect(gn); o2.connect(g2); g2.connect(gn); gn.connect(pan);
    pan.connect(this.bus); pan.connect(this.delayIn);
    o1.start(st); o2.start(st); o1.stop(st + decay + 0.1); o2.stop(st + decay + 0.1);
    this.track([o1, o2, g2, gn, pan], [o1, o2], (offsetSec + decay + 0.35) * 1000);
  }
  private queuePhrase(waitMs: number): void {
    if (!this.playing) return;
    this.phraseTimer = window.setTimeout(() => { this.playPhrase(); this.queuePhrase(rand(5500, 13500)); }, waitMs);
  }
  private playPhrase(): void {
    if (!this.playing || !this.ctx || this.ctx.state !== "running") return;
    const sc = this.curChord.scale;
    let style = pick(4); if (style === this.lastStyle) style = (style + 1) % 4; this.lastStyle = style;
    if (style === 0) {
      const count = 3 + pick(3); const asc = Math.random() < 0.6;
      const startI = Math.min(sc.length - 1, 1 + pick(Math.max(1, sc.length - count - 1))); let t = 0;
      for (let i = 0; i < count; i++) {
        const idx = Math.max(0, Math.min(sc.length - 1, asc ? startI + i : startI + count - 1 - i));
        const last = i === count - 1;
        this.playFeltNote(sc[idx], t, last ? 0.095 : rand(0.06, 0.082), last ? rand(3.9, 5.2) : rand(2.5, 3.8), rand(-0.46, 0.46));
        t += rand(0.55, 1.08);
      }
    } else if (style === 1) {
      const lo = pick(Math.max(1, sc.length - 3)); const hi = Math.min(sc.length - 1, lo + 2 + pick(2)); const p = rand(-0.35, 0.35);
      this.playFeltNote(sc[lo], 0, 0.09, 4.6, p - 0.14);
      this.playFeltNote(sc[hi], rand(0.09, 0.24), 0.07, 4.8, p + 0.2);
      this.playFeltNote(sc[Math.max(0, hi - 1)], rand(1.8, 2.6), 0.062, 4.0, -p);
    } else if (style === 2) {
      const count = 2 + pick(2); let t = 0;
      for (let i = 0; i < count; i++) { const raw = sc[pick(sc.length)]; this.playChime(raw < 520 ? raw * 2 : raw, t, rand(0.026, 0.042), rand(-0.68, 0.68)); t += rand(0.7, 1.65); }
    } else {
      const base = Math.max(2, 2 + pick(Math.max(1, sc.length - 4)));
      const motif = [base, Math.min(sc.length - 1, base + 1), Math.max(0, base - 1)]; let t = 0;
      motif.forEach((m, i) => { this.playFeltNote(sc[m], t, 0.08, 3.4, rand(-0.3, 0.3)); t += i === 1 ? rand(0.5, 0.74) : rand(0.78, 1.18); });
      let echoT = t + rand(1.5, 2.4);
      motif.forEach(m => { this.playFeltNote(sc[Math.max(0, m - 1)], echoT, 0.046, 3.8, rand(-0.55, 0.55)); echoT += rand(0.65, 1.0); });
    }
  }
}
export const ambientMusic = new AmbientMusicEngine();
