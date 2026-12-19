export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const randomRange = (min: number, max: number) => min + Math.random() * (max - min);
