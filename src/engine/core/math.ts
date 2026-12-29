/**
 * Engine core math: the pure, allocation-free scalar/geometry helpers every
 * Lootopia system shares. This is the single home for clamping, smoothing,
 * seeded randomness and 2D noise that used to be re-implemented (or inlined
 * as `Math.max(0, Math.min(1, …))`) in terrain, audio, world-baking and
 * gameplay code. Everything here is deterministic except `randomRange`
 * (explicitly the unseeded path); world generation uses `createRng` so a
 * seed always reproduces the same island.
 */

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Frame-rate independent exponential approach factor: `1 - exp(-rate * dt)`. */
export const expDamp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** 0..255 byte for a normalized shader-map / texture channel value. */
export const byte01 = (value: number) => Math.round(clamp01(value) * 255);

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Modulo whose result always has the sign of `m` (three.js naming). */
export const euclideanModulo = (n: number, m: number) => ((n % m) + m) % m;

/** Unseeded random in [min, max). Gameplay jitter only — never worldgen. */
export const randomRange = (min: number, max: number) => min + Math.random() * (max - min);

/** A callable PRNG stream in [0, 1), as returned by `createRng`. */
export type Rng = () => number;

/** Deterministic PRNG (Mulberry32) so flora, trees and textures always place cleanly. */
export function createRng(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rngRange = (rng: Rng, min: number, max: number) => min + rng() * (max - min);

export const rngChance = (rng: Rng, probability: number) => rng() < probability;

export function rngPick<T>(rng: Rng, items: ReadonlyArray<T>): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

/** Deterministic fast hash in [0, 1) for repeatable world layout. */
export function hash2D(x: number, z: number) {
  const h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

/** Smooth 2D value noise in [0, 1]. */
export function valueNoise2D(x: number, z: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Multi-octave fractional Brownian motion in [0, 1]. */
export function fbm2D(x: number, z: number, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, z * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

export type Point2 = readonly [number, number];

/** XZ-plane distance between two positions (screen-plane hypot on x/z). */
export const distanceXZ = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

/** Back-compat alias for the XZ distance used across gameplay code. */
export const distance = distanceXZ;

export function segmentDistance2D(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq > 0 ? clamp01(((x - ax) * dx + (z - az) * dz) / lengthSq) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

/** Distance from a point to a polyline (open), or to a loop when `closed`. */
export function polylineDistance2D(
  x: number,
  z: number,
  points: ReadonlyArray<Point2>,
  closed = false,
) {
  let best = Infinity;
  const segments = closed ? points.length : points.length - 1;
  for (let i = 0; i < segments; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const d = segmentDistance2D(x, z, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

/** Distance from a point to the nearest of a set of points. */
export function nearestPointDistance2D(x: number, z: number, points: ReadonlyArray<Point2>) {
  let best = Infinity;
  for (const [px, pz] of points) {
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2) * t3)
  );
}

/** Closed Catmull-Rom loop through `points`, sampled into `segments` points. */
export function sampleClosedSpline(
  points: ReadonlyArray<Point2>,
  segments: number,
): Array<[number, number]> {
  const n = points.length;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < segments; i++) {
    const u = (i / segments) * n;
    const seg = Math.floor(u) % n;
    const t = u - Math.floor(u);
    const p0 = points[(seg - 1 + n) % n];
    const p1 = points[seg];
    const p2 = points[(seg + 1) % n];
    const p3 = points[(seg + 2) % n];
    out.push([
      catmullRom(p0[0], p1[0], p2[0], p3[0], t),
      catmullRom(p0[1], p1[1], p2[1], p3[1], t),
    ]);
  }
  return out;
}

/**
 * Critically-damped shortest-arc angle smoothing (the Unity SmoothDamp
 * formulation): velocity-continuous ease-in/out with no overshoot,
 * unlike exponential chasing whose speed varies with the remaining
 * angle (surge-and-creep) and reads as jittery/mechanical.
 */
export function smoothDampAngle(
  current: number,
  target: number,
  velocity: number,
  smoothTime: number,
  dt: number,
): { angle: number; velocity: number } {
  const adjustedTarget = current + wrapAngle(target - current);
  const omega = 2 / Math.max(smoothTime, 0.0001);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - adjustedTarget;
  const temp = (velocity + omega * change) * dt;
  const newVelocity = (velocity - omega * temp) * exp;
  const angle = adjustedTarget + (change + temp) * exp;
  // Clamp any numerical overshoot past the target.
  if ((adjustedTarget - current) * (angle - adjustedTarget) > 0)
    return { angle: adjustedTarget, velocity: 0 };
  return { angle, velocity: newVelocity };
}

/**
 * Critically-damped vector smoothing (the Unity SmoothDamp formulation),
 * applied per component. Same velocity-continuous ease-in/out as
 * `smoothDampAngle` but for a 3D position: no overshoot, and the approach
 * speed does not depend on the remaining distance. This is what keeps a
 * third-person camera from surging to catch up to a fast mouse flick and then
 * creeping to settle — exponential lerp produces exactly that surge-and-creep,
 * which reads as a heavy, disorienting camera.
 */
export function smoothDampVec3(
  current: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  velocity: { x: number; y: number; z: number },
  smoothTime: number,
  dt: number,
): { value: { x: number; y: number; z: number }; velocity: { x: number; y: number; z: number } } {
  const omega = 2 / Math.max(smoothTime, 0.0001);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const out = { x: 0, y: 0, z: 0 };
  const v = { x: 0, y: 0, z: 0 };
  const keys: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
  for (const key of keys) {
    const change = current[key] - target[key];
    const temp = (velocity[key] + omega * change) * dt;
    v[key] = (velocity[key] - omega * temp) * exp;
    out[key] = target[key] + (change + temp) * exp;
    // Clamp any numerical overshoot past the target.
    if ((target[key] - current[key]) * (out[key] - target[key]) > 0) {
      out[key] = target[key];
      v[key] = 0;
    }
  }
  return { value: out, velocity: v };
}
