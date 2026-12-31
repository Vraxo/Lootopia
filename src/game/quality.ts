import type { EffectComposer } from 'postprocessing';
import type * as THREE from 'three';
import type { VegetationDirector } from './world/vegetation';

interface QualityStep {
  /** Upper bound on device pixel ratio. */
  pixelRatio: number;
  /** Vegetation draw distance / density multiplier. */
  lod: number;
  msaa: number;
}

const STEPS: ReadonlyArray<QualityStep> = [
  { pixelRatio: 1.8, lod: 1, msaa: 4 },
  { pixelRatio: 1.4, lod: 1, msaa: 4 },
  { pixelRatio: 1.15, lod: 0.85, msaa: 4 },
  { pixelRatio: 1, lod: 0.7, msaa: 2 },
  { pixelRatio: 0.85, lod: 0.55, msaa: 0 },
];

/** A verdict needs this many frames, or `WINDOW_MS` of slow ones. */
const WINDOW = 75;
const WINDOW_MS = 2500;
const MIN_FRAMES = 9;
const SLOW_MS = 20.5;
const FAST_MS = 17.4;

/**
 * Holds the 60 fps budget by trading resolution and vegetation density, one step at a time.
 * Works from the median frame time, so single hitches never change anything.
 */
export class QualityGovernor {
  private readonly times: number[] = [];
  private elapsed = 0;
  private step = 0;
  private calmWindows = 0;
  private upgradesLeft = 2;
  /** Last window's median frame time (ms), for the debug readout. */
  lastMedian = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly composer: EffectComposer | null,
    private readonly vegetation: VegetationDirector,
    private readonly onChange: () => void,
  ) {}

  get pixelRatio() {
    return Math.min(devicePixelRatio, STEPS[this.step].pixelRatio);
  }

  /** Forget timings gathered before a loading screen or tab switch. */
  reset() {
    this.times.length = 0;
    this.elapsed = 0;
    this.calmWindows = 0;
  }

  sample(frameMs: number) {
    this.times.push(frameMs);
    this.elapsed += frameMs;
    const frames = this.times.length;
    if (frames < WINDOW && (frames < MIN_FRAMES || this.elapsed < WINDOW_MS)) return;
    const median = this.times.sort((a, b) => a - b)[frames >> 1];
    this.lastMedian = median;
    this.times.length = 0;
    this.elapsed = 0;
    if (median > SLOW_MS && this.step < STEPS.length - 1) {
      this.calmWindows = 0;
      this.apply(this.step + 1);
    } else if (median < FAST_MS && this.step > 0 && this.upgradesLeft > 0) {
      if (++this.calmWindows < 8) return;
      this.calmWindows = 0;
      this.upgradesLeft--;
      this.apply(this.step - 1);
    } else {
      this.calmWindows = 0;
    }
  }

  /** Current step and its settings, for the F3 readout. */
  get info() {
    const { lod, msaa } = STEPS[this.step];
    return {
      step: this.step,
      of: STEPS.length - 1,
      pixelRatio: this.pixelRatio,
      msaa: this.composer ? Math.min(msaa, this.renderer.capabilities.maxSamples) : 0,
      lod,
      medianMs: this.lastMedian,
    };
  }

  private apply(step: number) {
    this.step = step;
    const { lod, msaa } = STEPS[step];
    console.info(
      `[Lootopia] quality step ${step}: pixelRatio ${Math.min(devicePixelRatio, STEPS[step].pixelRatio)}, msaa ${msaa}, lod ${lod}`,
    );
    this.vegetation.lodScale = lod;
    this.vegetation.invalidate();
    if (this.composer) {
      this.composer.multisampling = Math.min(msaa, this.renderer.capabilities.maxSamples);
    }
    this.onChange();
  }
}
