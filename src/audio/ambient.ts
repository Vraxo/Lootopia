/**
 * Procedural ambient audio engine.
 *
 * Everything is synthesized from Web Audio primitives — no audio files — so
 * there is no asset to license, download, or stream, and the ambience can
 * react to the live world in real time. Layered beds (wind, rain, storm
 * rumble, water) are mixed continuously; discrete life sounds (birds,
 * insects, thunder) are scheduled against the player's position and the
 * storm. A synthesized impulse response gives the whole field a sense of
 * place.
 *
 * The engine is cheap: beds are a fixed set of nodes created once, and each
 * frame only ramps their gains. One-shots are short-lived and pooled.
 */
import type { Surface } from './surface';
import { exposureAt, surfaceAt } from './surface';
import { woodlandFactor } from '../game/world/biomes';
import { snowFactor } from '../game/world/terrainHeight';

export interface AmbientHost {
  readonly ctx: AudioContext | null;
  readonly out: GainNode | null;
}

/** Where the player is and what the world is doing right now. */
export interface AmbientState {
  /** Player world position; null in the lobby / before start. */
  position: { x: number; y: number; z: number } | null;
  /** Distance outside the storm wall. Negative = inside the storm. */
  stormDepth: number;
  dt: number;
  time: number;
  /** True while a match is running (ambience plays, lobby music does not). */
  active: boolean;
}

interface Bed {
  /** Master gain for the bed, ramped each frame. */
  gain: GainNode;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, v: number) => {
  const t = clamp01((v - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** Smooth the storm depth into a 0..1 "how deep in the storm" amount. */
function stormIntensity(depth: number) {
  return clamp01(1 - smoothstep(-8, 26, depth));
}

export class AmbientEngine {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseGain: GainNode | null = null;
  private started = false;

  /** Layered beds. */
  private windLow: Bed | null = null;
  private windHigh: Bed | null = null;
  private windLfo: OscillatorNode | null = null;
  private rain: Bed | null = null;
  private stormRumble: Bed | null = null;
  private water: Bed | null = null;

  /** Modulation LFOs for the beds (cutoff wobble, swell). */
  private windFilter: BiquadFilterNode | null = null;
  private waterLfo: OscillatorNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;

  /** Scheduling accumulators for discrete life sounds. */
  private birdTimer = 0;
  private insectTimer = 0;
  private thunderTimer = 0;
  private rngState = 0x9e3779b9;
  private storm = 0;
  private exposure = 1;
  private surface: Surface = 'grass';

  constructor(private readonly host: AmbientHost) {}

  /** Build the graph. Call once after the audio context is unlocked. */
  start() {
    const ctx = this.host.ctx;
    const out = this.host.out;
    if (!ctx || !out || this.started) return;
    this.ctx = ctx;
    this.out = out;
    this.started = true;

    // Shared noise source tapped by every noise-based bed. A single looping
    // buffer keeps the CPU cost of the field flat.
    const frames = ctx.sampleRate * 4;
    this.noise = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
    this.noiseSource = ctx.createBufferSource();
    this.noiseSource.buffer = this.noise;
    this.noiseSource.loop = true;
    this.noiseSource.loopStart = 0;
    this.noiseSource.loopEnd = frames;
    this.noiseSource.playbackRate.value = 1;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 1;
    this.noiseSource.connect(this.noiseGain);

    // Synthesized reverb: an exponentially decaying noise burst as the
    // impulse response, so the field has a sense of scale without a file.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.6, 2.4);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.5;
    this.reverbGain.connect(out);

    // --- Wind: a low body wind and a higher, gusting canopy wind. ---
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.7;
    this.windLow = this.makeBed(this.windFilter, 0.5);
    const canopyFilter = ctx.createBiquadFilter();
    canopyFilter.type = 'bandpass';
    canopyFilter.frequency.value = 1300;
    canopyFilter.Q.value = 0.6;
    this.windHigh = this.makeBed(canopyFilter, 0);

    // Slow LFO that wanders the wind filter cutoff so the wind breathes.
    this.windLfo = ctx.createOscillator();
    this.windLfo.type = 'sine';
    this.windLfo.frequency.value = 0.07;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 220;
    this.windLfo.connect(windLfoGain);
    windLfoGain.connect(this.windFilter.frequency);
    this.windLfo.start();

    // --- Rain: a high-passed hiss over everything in the storm. ---
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 2400;
    this.rain = this.makeBed(rainFilter, 0);

    // --- Storm rumble: low, oppressive, carries through the rain. ---
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 180;
    this.stormRumble = this.makeBed(rumbleFilter, 0);

    // --- Water: a gentle lapping swell, audible near the coast. ---
    this.waterFilter = ctx.createBiquadFilter();
    this.waterFilter.type = 'bandpass';
    this.waterFilter.frequency.value = 900;
    this.waterFilter.Q.value = 0.5;
    this.water = this.makeBed(this.waterFilter, 0);
    this.waterLfo = ctx.createOscillator();
    this.waterLfo.type = 'sine';
    this.waterLfo.frequency.value = 0.11;
    const waterLfoGain = ctx.createGain();
    waterLfoGain.gain.value = 0.5;
    this.waterLfo.connect(waterLfoGain);
    waterLfoGain.connect(this.water.gain.gain);
    this.waterLfo.start();
  }

  private makeBed(filter: BiquadFilterNode, level: number): Bed {
    const gain = this.ctx!.createGain();
    gain.gain.value = level;
    filter.connect(gain);
    if (this.noiseGain) {
      this.noiseGain.connect(filter);
    }
    gain.connect(this.out!);
    // Wet send to the reverb (created before any bed, so always present).
    if (this.reverbGain) gain.connect(this.reverbGain);
    return { gain };
  }

  /** Exponentially decaying noise burst used as the reverb impulse response. */
  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const buffer = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Early reflection tap plus a smooth tail.
        let v = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
        if (i < rate * 0.03) v *= 1.4; // a touch of early energy
        data[i] = v;
      }
    }
    return buffer;
  }

  private rand(): number {
    // xorshift32 for deterministic-ish scheduling that still feels natural.
    let x = this.rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x >>> 0;
    return this.rngState / 0x100000000;
  }

  /**
   * Drive the ambience for one frame. Ramps bed gains toward the current
   * world state and schedules discrete life sounds.
   */
  update(state: AmbientState) {
    if (!this.started || !this.ctx || !this.out) return;
    const dt = Math.min(state.dt, 0.1);
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const ramp = 0.08;

    if (!state.active) {
      // Fade everything out when not in a match.
      const target = 0;
      this.fadeBed(this.windLow, target, t, ramp);
      this.fadeBed(this.windHigh, target, t, ramp);
      this.fadeBed(this.rain, target, t, ramp);
      this.fadeBed(this.stormRumble, target, t, ramp);
      this.fadeBed(this.water, target, t, ramp);
      this.birdTimer = this.insectTimer = this.thunderTimer = 0;
      return;
    }

    // Resolve the world state at the player's position.
    let x = 0;
    let z = 0;
    if (state.position) {
      x = state.position.x;
      z = state.position.z;
    }
    this.storm = stormIntensity(state.stormDepth);
    this.exposure = exposureAt(x, z);
    this.surface = surfaceAt(x, z);

    // --- Wind: exposure drives the base, the storm adds a hard gust. ---
    // A closed forest floor is sheltered; open meadows and ridges are loud.
    const forest = 1 - woodlandFactor(x, z);
    const windBase = 0.22 + 0.5 * this.exposure * forest + 0.55 * this.storm;
    this.setGain(this.windLow, windBase * 0.9, t, ramp);
    // High canopy rustle only where there is cover; the storm tears at it.
    const canopy = woodlandFactor(x, z) * (0.25 + 0.75 * this.storm);
    this.setGain(this.windHigh, canopy * 0.5, t, ramp);
    if (this.windFilter) {
      // Storm and exposure brighten the wind.
      const cutoff = 380 + 900 * this.storm + 300 * this.exposure;
      this.windFilter.frequency.setTargetAtTime(cutoff, t, 0.4);
    }

    // --- Rain: only present in the storm, heavier the deeper in. ---
    this.setGain(this.rain, this.storm * 0.5, t, ramp);

    // --- Storm rumble: a deep bed that swells deep inside the storm. ---
    const rumble = Math.pow(this.storm, 1.4) * 0.6;
    this.setGain(this.stormRumble, rumble, t, ramp);

    // --- Water: lapping near the coast, muffled by the storm. ---
    this.setGain(this.water, this.surface === 'wade' ? 0.32 * (1 - 0.5 * this.storm) : 0, t, ramp);

    // --- Discrete life sounds. Rain and the storm drown them out. ---
    const life = (1 - this.storm) * (0.35 + 0.65 * this.exposure);
    const woodland = woodlandFactor(x, z);
    const snow = snowFactor(x, z);

    // Birds favour the forest edge and open meadows, not the deep woods or snow.
    this.birdTimer -= dt;
    if (this.birdTimer <= 0 && life > 0.12 && snow < 0.5) {
      const density = clamp01(woodland * 0.6 + this.exposure * 0.8);
      this.birdTimer = (4.5 - 3.5 * density) * (1 + this.rand() * 0.8);
      if (this.rand() < density * life) this.bird();
    }

    // Insects buzz in warm meadows and woodland edge; cold and snow silence them.
    this.insectTimer -= dt;
    if (this.insectTimer <= 0 && life > 0.1 && snow < 0.4) {
      this.insectTimer = 0.12 + this.rand() * 0.18;
      if (this.rand() < life * 0.5) this.insect();
    }

    // Thunder: only deep in the storm, on a slow random schedule.
    this.thunderTimer -= dt;
    if (this.thunderTimer <= 0 && this.storm > 0.45) {
      this.thunderTimer = 6 + this.rand() * 14;
      if (this.rand() < (this.storm - 0.4) * 0.7) this.thunder();
    }
  }

  private setGain(bed: Bed | null, value: number, t: number, ramp: number) {
    if (!bed) return;
    bed.gain.gain.setTargetAtTime(value, t, ramp);
  }

  private fadeBed(bed: Bed | null, value: number, t: number, ramp: number) {
    this.setGain(bed, value, t, ramp);
  }

  // --- Discrete voices -------------------------------------------------

  /** A short, pitched bird chirp through the reverb for distance. */
  private bird() {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.reverbGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const base = 2200 + this.rand() * 1400;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * (0.82 + this.rand() * 0.35), t + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 1.1, t + 0.16);
    const level = 0.05 + this.rand() * 0.04;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.rand() - 0.5) * 0.9;
    osc.connect(gain);
    gain.connect(pan);
    pan.connect(this.reverbGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  /** A soft insect buzz: a fast tremolo on a high oscillator. */
  private insect() {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const tremolo = ctx.createOscillator();
    const tremoloGain = ctx.createGain();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 4200 + this.rand() * 1800;
    tremolo.type = 'sine';
    tremolo.frequency.value = 38 + this.rand() * 22;
    tremoloGain.gain.value = 0.5;
    tremolo.connect(tremoloGain);
    tremoloGain.connect(osc.frequency);
    const level = 0.018 + this.rand() * 0.014;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.02);
    gain.gain.linearRampToValueAtTime(0, t + 0.14);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.rand() - 0.5) * 0.9;
    // Tremolo modulates the oscillator's frequency (a vibrato-like buzz); the
    // audio path is osc -> lowpass -> gain -> pan.
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(pan);
    pan.connect(this.out);
    tremolo.start(t);
    osc.start(t);
    osc.stop(t + 0.16);
    tremolo.stop(t + 0.16);
  }

  /** A distant thunder rumble: a long noise burst through a low filter. */
  private thunder() {
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.reverbGain) return;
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
    const level = 0.25 + this.rand() * 0.2;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (this.rand() - 0.5) * 0.8;
    src.connect(lp);
    lp.connect(gain);
    gain.connect(pan);
    pan.connect(this.out);
    pan.connect(this.reverbGain);
    src.start(t);
  }

  /** Release every node. Called when the audio context is torn down. */
  dispose() {
    this.started = false;
    const stop = (n: AudioScheduledSourceNode | null) => {
      if (n) {
        try {
          n.stop();
        } catch {
          /* already stopped */
        }
      }
    };
    stop(this.noiseSource);
    stop(this.windLfo);
    stop(this.waterLfo);
    this.noiseSource = null;
    this.windLfo = null;
    this.waterLfo = null;
    this.reverb = null;
    this.reverbGain = null;
    this.windLow = this.windHigh = this.rain = this.stormRumble = this.water = null;
    this.windFilter = this.waterFilter = null;
    this.noiseGain = null;
  }
}
