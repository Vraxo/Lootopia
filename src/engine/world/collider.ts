/**
 * Static collider descriptions shared by the analytic movement fallback and
 * the Rapier translation in `game/physics.ts`. These are plain data — the
 * engine-level vocabulary world builders speak — so builders live here and
 * every generator (`addCylinder(…)`, `addBox(…)`) pushes the same shape
 * instead of open-coding `{ kind: 'cylinder', … }` literals. Indices into
 * the collider array are load-bearing (doors toggle by index), so builders
 * only ever append.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export type Collider =
  | {
      kind: 'cylinder';
      x: number;
      z: number;
      r: number;
      minY: number;
      maxY: number;
      /** Disabled colliders are skipped by both Rapier and the analytic fallback. */
      enabled?: boolean;
    }
  | {
      kind: 'box';
      x: number;
      z: number;
      halfX: number;
      halfZ: number;
      /** Rotation about Y, three.js convention. */
      yaw: number;
      minY: number;
      maxY: number;
      /** Disabled colliders are skipped by both Rapier and the analytic fallback. */
      enabled?: boolean;
    }
  | {
      /** Convex solid; points and planes are relative to (x, 0, z). */
      kind: 'hull';
      x: number;
      z: number;
      /** Bounding radius about the vertical axis. */
      r: number;
      minY: number;
      maxY: number;
      /** xyz per corner. */
      points: Float32Array;
      /** Outward normal and constant per face: inside where n·p + c <= 0. */
      planes: Float32Array;
      /** Disabled colliders are skipped by both Rapier and the analytic fallback. */
      enabled?: boolean;
    };

export type CylinderCollider = Extract<Collider, { kind: 'cylinder' }>;
export type BoxCollider = Extract<Collider, { kind: 'box' }>;

export interface ColliderOptions {
  enabled?: boolean;
}

export function cylinderCollider(
  x: number,
  z: number,
  r: number,
  minY: number,
  maxY: number,
  options: ColliderOptions = {},
): CylinderCollider {
  const collider: CylinderCollider = { kind: 'cylinder', x, z, r, minY, maxY };
  if (options.enabled !== undefined) collider.enabled = options.enabled;
  return collider;
}

export function boxCollider(
  x: number,
  z: number,
  halfX: number,
  halfZ: number,
  yaw: number,
  minY: number,
  maxY: number,
  options: ColliderOptions = {},
): BoxCollider {
  const collider: BoxCollider = { kind: 'box', x, z, halfX, halfZ, yaw, minY, maxY };
  if (options.enabled !== undefined) collider.enabled = options.enabled;
  return collider;
}

/** Append a cylinder collider and return it (its index is `colliders.length - 1`). */
export function addCylinder(
  colliders: Collider[],
  x: number,
  z: number,
  r: number,
  minY: number,
  maxY: number,
  options: ColliderOptions = {},
): CylinderCollider {
  const collider = cylinderCollider(x, z, r, minY, maxY, options);
  colliders.push(collider);
  return collider;
}

/** Append a box collider and return it (its index is `colliders.length - 1`). */
export function addBox(
  colliders: Collider[],
  x: number,
  z: number,
  halfX: number,
  halfZ: number,
  yaw: number,
  minY: number,
  maxY: number,
  options: ColliderOptions = {},
): BoxCollider {
  const collider = boxCollider(x, z, halfX, halfZ, yaw, minY, maxY, options);
  colliders.push(collider);
  return collider;
}
