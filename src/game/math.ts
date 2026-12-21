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
export const distance = (
  a: { x: number; z: number },
  b: { x: number; z: number },
) => Math.hypot(a.x - b.x, a.z - b.z);
