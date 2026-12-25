/** Synthesized sound effects that need no audio files: footsteps, slides, gunfire. */
import type { Surface } from './surface';

export interface SynthHost {
  readonly ctx: AudioContext | null;
  readonly out: GainNode | null;
  unlock(): Promise<void>;
}

let sharedNoise: AudioBuffer | null = null;

function getNoise(host: SynthHost): AudioBuffer | null {
  if (!host.ctx) return null;
  if (!sharedNoise) {
    const frames = host.ctx.sampleRate;
    sharedNoise = host.ctx.createBuffer(1, frames, host.ctx.sampleRate);
    const data = sharedNoise.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
  }
  return sharedNoise;
}

/** Per-surface footstep tuning: attack, body, high-frequency rustle and the
 *  low ground thud. Grass is the baseline; hard surfaces ring, snow crunches. */
interface StepVoice {
  peak: number;
  /** Band-pass centre for the footfall body. */
  body: number;
  /** Low-pass ceiling: how much high rustle the step carries. */
  rustle: number;
  /** Sine thud pitch and level for the ground impact. */
  thud: number;
  thudLevel: number;
  /** Slide/tail length in seconds. */
  duration: number;
}

const STEP_VOICES: Record<Surface, StepVoice> = {
  grass: { peak: 0.4, body: 560, rustle: 2100, thud: 92, thudLevel: 0.45, duration: 0.22 },
  dirt: { peak: 0.46, body: 420, rustle: 1500, thud: 80, thudLevel: 0.55, duration: 0.2 },
  road: { peak: 0.5, body: 1150, rustle: 3400, thud: 120, thudLevel: 0.4, duration: 0.16 },
  wood: { peak: 0.42, body: 720, rustle: 2600, thud: 160, thudLevel: 0.5, duration: 0.18 },
  metal: { peak: 0.4, body: 2400, rustle: 5200, thud: 210, thudLevel: 0.32, duration: 0.26 },
  snow: { peak: 0.3, body: 2600, rustle: 6200, thud: 70, thudLevel: 0.2, duration: 0.28 },
  wade: { peak: 0.3, body: 380, rustle: 900, thud: 62, thudLevel: 0.3, duration: 0.32 },
};

/**
 * Synthesized grass footstep: band-passed noise rustle with a soft attack,
 * a mid-step scuff, and a low ground thud. Randomized per step so it does
 * not read as a hard tap on concrete. The surface shapes the body, rustle
 * and thud so each ground type has its own footfall.
 */
export function playStep(
  host: SynthHost,
  mode: 'walk' | 'sprint' | 'crouch' = 'walk',
  surface: Surface = 'grass',
) {
  if (!host.ctx || !host.out) return;
  const noise = getNoise(host);
  if (!noise) return;
  const c = host.ctx;
  const t = c.currentTime;
  const voice = STEP_VOICES[surface];
  const duration = voice.duration;
  const peak =
    mode === 'sprint' ? voice.peak * 1.25 : mode === 'crouch' ? voice.peak * 0.6 : voice.peak;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.9 + Math.random() * 0.25;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = voice.body * (0.9 + Math.random() * 0.2);
  bp.Q.value = 0.6;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = voice.rustle;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.012);
  g.gain.exponentialRampToValueAtTime(peak * 0.45, t + 0.07);
  g.gain.linearRampToValueAtTime(peak * 0.62, t + 0.1);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(bp);
  bp.connect(lp);
  lp.connect(g);
  if (c.createStereoPanner) {
    const pan = c.createStereoPanner();
    pan.pan.value = (Math.random() - 0.5) * 0.3;
    g.connect(pan);
    pan.connect(host.out);
  } else {
    g.connect(host.out);
  }
  src.start(t, Math.random() * 0.5, duration + 0.05);
  const osc = c.createOscillator();
  const og = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(voice.thud, t);
  osc.frequency.exponentialRampToValueAtTime(voice.thud * 0.55, t + 0.09);
  og.gain.setValueAtTime(peak * voice.thudLevel, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
  osc.connect(og);
  og.connect(host.out);
  osc.start(t);
  osc.stop(t + 0.12);
}

/** Long filtered-noise rustle for a slide across the grass. */
export function playSlide(host: SynthHost) {
  if (!host.ctx || !host.out) return;
  const noise = getNoise(host);
  if (!noise) return;
  const c = host.ctx;
  const t = c.currentTime;
  const duration = 0.65;
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 0.5;
  bp.frequency.setValueAtTime(950, t);
  bp.frequency.exponentialRampToValueAtTime(380, t + duration);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.42, t + 0.04);
  g.gain.exponentialRampToValueAtTime(0.14, t + 0.3);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(bp);
  bp.connect(lp);
  lp.connect(g);
  g.connect(host.out);
  src.start(t, Math.random() * 0.3, duration + 0.05);
}

export function playGunshot(host: SynthHost, shotgun = false, volume = 1) {
  void host.unlock();
  if (!host.ctx || !host.out) return;
  const c = host.ctx,
    duration = shotgun ? 0.29 : 0.18,
    frames = Math.floor(c.sampleRate * duration),
    noiseBuffer = c.createBuffer(1, frames, c.sampleRate),
    data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < frames; i++)
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / frames, shotgun ? 2.6 : 4.5);
  const noise = c.createBufferSource(),
    filter = c.createBiquadFilter(),
    noiseGain = c.createGain();
  noise.buffer = noiseBuffer;
  filter.type = 'lowpass';
  filter.frequency.value = shotgun ? 1100 : 1900;
  noiseGain.gain.setValueAtTime((shotgun ? 0.38 : 0.24) * volume, c.currentTime);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);
  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(host.out);
  noise.start();
  const osc = c.createOscillator(),
    toneGain = c.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(shotgun ? 105 : 145, c.currentTime);
  osc.frequency.exponentialRampToValueAtTime(shotgun ? 42 : 62, c.currentTime + duration * 0.65);
  toneGain.gain.setValueAtTime((shotgun ? 0.23 : 0.11) * volume, c.currentTime);
  toneGain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration * 0.7);
  osc.connect(toneGain);
  toneGain.connect(host.out);
  osc.start();
  osc.stop(c.currentTime + duration);
}
