export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const randomRange = (min: number, max: number) => min + Math.random() * (max - min);

export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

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

/** XZ distance between two positions (screen-plane hypot on x/z). */
export const distance = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Critically-damped scalar smoothing (the Unity SmoothDamp formulation):
 * velocity-continuous ease-in/out with no overshoot. Used for the camera's
 * field-of-view and boom-arm length, where the approach speed must not depend
 * on the remaining distance (exponential lerp would surge then creep).
 */
export function smoothDampScalar(
  current: number,
  target: number,
  velocity: number,
  smoothTime: number,
  dt: number,
): { value: number; velocity: number } {
  const omega = 2 / Math.max(smoothTime, 0.0001);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity + omega * change) * dt;
  const newVelocity = (velocity - omega * temp) * exp;
  const out = target + (change + temp) * exp;
  // Clamp any numerical overshoot past the target.
  if ((target - current) * (out - target) > 0) return { value: target, velocity: 0 };
  return { value: out, velocity: newVelocity };
}

/**
 * Fortnite stores FOV as a HORIZONTAL angle (the settings call it "FOV"
 * and it is measured across the screen width at 16:9). Three.js cameras work
 * in VERTICAL FOV and derive horizontal from aspect, so the two are converted
 * here exactly the way Unreal does: vFOV = 2·atan(tan(hFOV/2) / aspect).
 * At 16:9 an 80° horizontal FOV is 50.53° vertical — Fortnite's true camera.
 */
export function horizontalToVerticalFov(hFovDeg: number, aspect: number): number {
  const h = (hFovDeg * Math.PI) / 180;
  const v = 2 * Math.atan(Math.tan(h / 2) / aspect);
  return (v * 180) / Math.PI;
}

/** Inverse of {@link horizontalToVerticalFov}: vertical FOV back to horizontal. */
export function verticalToHorizontalFov(vFovDeg: number, aspect: number): number {
  const v = (vFovDeg * Math.PI) / 180;
  const h = 2 * Math.atan(Math.tan(v / 2) * aspect);
  return (h * 180) / Math.PI;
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
