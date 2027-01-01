/**
 * Discrete ambient voices: one-shot bird chirps, insect buzzes and thunder
 * rumbles synthesized from Web Audio primitives. Scheduling (timers and
 * world-state gating) stays in AmbientEngine.update; this class only renders
 * a voice when called. It reads the engine's live audio graph through a host
 * interface, so voices always target the current context/nodes.
 */
export interface OneShotHost {
  readonly ctx: AudioContext | null;
  readonly out: GainNode | null;
  readonly reverbGain: GainNode | null;
  rand(): number;
}

export class AmbientOneShots {
  constructor(private readonly host: OneShotHost) {}

  /** A short, pitched bird chirp through the reverb for distance. */
  bird() {
    const ctx = this.host.ctx;
    const out = this.host.out;
    const reverbGain = this.host.reverbGain;
    if (!ctx || !out || !reverbGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const base = 2200 + this.host.rand() * 1400;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * (0.82 + this.host.rand() * 0.35), t + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 1.1, t + 0.16);
    const level = 0.05 + this.host.rand() * 0.04;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.host.rand() - 0.5) * 0.9;
    osc.connect(gain);
    gain.connect(pan);
    pan.connect(reverbGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  /** A soft insect buzz: a fast tremolo on a high oscillator. */
  insect() {
    const ctx = this.host.ctx;
    const out = this.host.out;
    if (!ctx || !out) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const tremolo = ctx.createOscillator();
    const tremoloGain = ctx.createGain();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 4200 + this.host.rand() * 1800;
    tremolo.type = 'sine';
    tremolo.frequency.value = 38 + this.host.rand() * 22;
    tremoloGain.gain.value = 0.5;
    tremolo.connect(tremoloGain);
    tremoloGain.connect(osc.frequency);
    const level = 0.018 + this.host.rand() * 0.014;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.02);
    gain.gain.linearRampToValueAtTime(0, t + 0.14);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.host.rand() - 0.5) * 0.9;
    // Tremolo modulates the oscillator's frequency (a vibrato-like buzz); the
    // audio path is osc -> lowpass -> gain -> pan.
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(pan);
    pan.connect(out);
    tremolo.start(t);
    osc.start(t);
    osc.stop(t + 0.16);
    tremolo.stop(t + 0.16);
  }

  /** A distant thunder rumble: a long noise burst through a low filter. */
  thunder() {
    const ctx = this.host.ctx;
    const out = this.host.out;
    const reverbGain = this.host.reverbGain;
    if (!ctx || !out || !reverbGain) return;
    const t = ctx.currentTime;
    const frames = Math.floor(ctx.sampleRate * 1.8);
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i++) {
      const u = i / frames;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - u, 2.2);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(240, t);
    lp.frequency.exponentialRampToValueAtTime(70, t + 1.6);
    const gain = ctx.createGain();
    const level = 0.25 + this.host.rand() * 0.2;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.host.rand() - 0.5) * 0.8;
    src.connect(lp);
    lp.connect(gain);
    gain.connect(pan);
    pan.connect(out);
    pan.connect(reverbGain);
    src.start(t);
  }
}
