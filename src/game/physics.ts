/**
 * Minimal but robust character physics for Lootopia's static island.
 *
 * The world is static geometry, so instead of a general rigid-body
 * engine (which would add sync/tunneling problems of its own here) the
 * characters are vertical capsules simulated against analytic colliders:
 *
 * - Horizontal motion is integrated in distance-limited substeps and
 *   resolved with iterative circle push-out against cylinders and
 *   oriented boxes. The push-out keeps the tangential component of
 *   velocity, so characters slide along walls/trees instead of
 *   sticking, and substepping makes tunneling through thin obstacles
 *   impossible at game speeds.
 * - Vertical motion is real gravity with a jump velocity. Ground
 *   support is sampled from collider tops (plus the y=0 terrain), so
 *   characters step up onto low platforms, glue to small drops, stand
 *   on rocks/chests they jump onto, and fall off ledges taller than
 *   the snap distance.
 * - A uniform-grid broadphase keeps queries cheap with hundreds of
 *   colliders, and the same collider set answers bullet raycasts, so
 *   cover blocks shots exactly where it blocks movement.
 *
 * All math is plain numbers (no three.js dependency) so the module can
 * be unit-tested headlessly.
 */

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export type Collider =
  | { kind: 'cylinder'; x: number; z: number; r: number; minY: number; maxY: number }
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
    };

export interface BodyState {
  velY: number;
  grounded: boolean;
}

export interface MoveOptions {
  /** Capsule height (feet to head). Crouch/slide lower this. */
  height: number;
  radius?: number;
  /** Max ledge height the capsule steps onto automatically. */
  stepHeight?: number;
  gravity?: number;
  /** Hard circular world bound (island radius), if set. */
  worldRadius?: number;
}

export interface MoveResult {
  /** Desired velocity after wall projection (write back to input state). */
  velX: number;
  velZ: number;
  /** Actual velocity achieved this step (displacement / dt). */
  actualVelX: number;
  actualVelZ: number;
  landed: boolean;
  grounded: boolean;
}

const DEFAULT_RADIUS = 0.42;
const DEFAULT_STEP = 0.6;
const DEFAULT_GRAVITY = 22;
/** Max distance travelled per substep; well under any collider size. */
const MAX_SUBSTEP_DIST = 0.15;
/** Downward/extents snap distance when grounded ("ground glue"). */
const SNAP_DOWN = 1.2;
const CELL = 4;

export class PhysicsWorld {
  private readonly grid = new Map<string, number[]>();

  constructor(private readonly colliders: Collider[]) {
    colliders.forEach((c, i) => {
      const [minX, maxX, minZ, maxZ] = this.aabb(c);
      const x0 = Math.floor(minX / CELL),
        x1 = Math.floor(maxX / CELL),
        z0 = Math.floor(minZ / CELL),
        z1 = Math.floor(maxZ / CELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cz = z0; cz <= z1; cz++) {
          const key = `${cx},${cz}`;
          const list = this.grid.get(key);
          if (list) list.push(i);
          else this.grid.set(key, [i]);
        }
    });
  }

  private aabb(c: Collider): [number, number, number, number] {
    if (c.kind === 'cylinder') return [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r];
    const cos = Math.abs(Math.cos(c.yaw)),
      sin = Math.abs(Math.sin(c.yaw));
    const ex = c.halfX * cos + c.halfZ * sin,
      ez = c.halfX * sin + c.halfZ * cos;
    return [c.x - ex, c.x + ex, c.z - ez, c.z + ez];
  }

  /** Collider indices overlapping the circle's AABB neighbourhood. */
  private query(x: number, z: number, margin: number): number[] {
    const x0 = Math.floor((x - margin) / CELL),
      x1 = Math.floor((x + margin) / CELL),
      z0 = Math.floor((z - margin) / CELL),
      z1 = Math.floor((z + margin) / CELL);
    const out: number[] = [];
    const seen = new Set<number>();
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.grid.get(`${cx},${cz}`);
        if (!list) continue;
        for (const i of list) {
          if (!seen.has(i)) {
            seen.add(i);
            out.push(i);
          }
        }
      }
    return out;
  }

  private containsXZ(c: Collider, x: number, z: number): boolean {
    if (c.kind === 'cylinder') {
      const dx = x - c.x,
        dz = z - c.z;
      return dx * dx + dz * dz <= c.r * c.r;
    }
    const cos = Math.cos(c.yaw),
      sin = Math.sin(c.yaw);
    const dx = x - c.x,
      dz = z - c.z;
    const lx = dx * cos - dz * sin,
      lz = dx * sin + dz * cos;
    return Math.abs(lx) <= c.halfX && Math.abs(lz) <= c.halfZ;
  }

  /**
   * Highest support surface at (x, z) whose top is at or below maxTop:
   * the y=0 terrain, or the top of any collider containing the point.
   */
  groundHeightAt(x: number, z: number, maxTop: number): number {
    let best = 0;
    for (const i of this.query(x, z, 0.01)) {
      const c = this.colliders[i];
      if (c.maxY <= maxTop && c.maxY > best && this.containsXZ(c, x, z)) best = c.maxY;
    }
    return best;
  }

  /**
   * Circle-vs-collider push-out in XZ. Returns penetration normal and
   * depth if the circle (center x/z, radius r) overlaps the collider.
   */
  private circlePush(
    c: Collider,
    x: number,
    z: number,
    r: number,
  ): { nx: number; nz: number; pen: number } | null {
    if (c.kind === 'cylinder') {
      const dx = x - c.x,
        dz = z - c.z,
        minD = r + c.r,
        d2 = dx * dx + dz * dz;
      if (d2 >= minD * minD) return null;
      if (d2 < 1e-10) return { nx: 1, nz: 0, pen: minD };
      const d = Math.sqrt(d2);
      return { nx: dx / d, nz: dz / d, pen: minD - d };
    }
    const cos = Math.cos(c.yaw),
      sin = Math.sin(c.yaw);
    const dx = x - c.x,
      dz = z - c.z;
    // World -> box-local (three.js Ry inverse).
    const lx = dx * cos - dz * sin,
      lz = dx * sin + dz * cos;
    const cx = Math.max(-c.halfX, Math.min(c.halfX, lx));
    const cz = Math.max(-c.halfZ, Math.min(c.halfZ, lz));
    if (cx === lx && cz === lz) {
      // Center inside the box: exit along the shallowest axis.
      const px = c.halfX - Math.abs(lx),
        pz = c.halfZ - Math.abs(lz);
      let lnx = 0,
        lnz = 0,
        pen: number;
      if (px < pz) {
        lnx = lx >= 0 ? 1 : -1;
        pen = px + r;
      } else {
        lnz = lz >= 0 ? 1 : -1;
        pen = pz + r;
      }
      return { nx: lnx * cos + lnz * sin, nz: -lnx * sin + lnz * cos, pen };
    }
    const dlx = lx - cx,
      dlz = lz - cz,
      d2 = dlx * dlx + dlz * dlz;
    if (d2 >= r * r) return null;
    if (d2 < 1e-10) return { nx: cos, nz: -sin, pen: r };
    const d = Math.sqrt(d2);
    const lnx = dlx / d,
      lnz = dlz / d;
    // Box-local -> world (three.js Ry).
    return { nx: lnx * cos + lnz * sin, nz: -lnx * sin + lnz * cos, pen: r - d };
  }

  /**
   * Advance one capsule body. `pos` is mutated in place; `state`
   * carries vertical velocity/grounded between calls; `vel` is the
   * desired horizontal velocity (only read — the wall-projected
   * velocity comes back in the result).
   */
  moveBody(
    pos: Vec3Like,
    state: BodyState,
    vel: { x: number; z: number },
    dt: number,
    opts: MoveOptions,
  ): MoveResult {
    const radius = opts.radius ?? DEFAULT_RADIUS;
    const stepHeight = opts.stepHeight ?? DEFAULT_STEP;
    const gravity = opts.gravity ?? DEFAULT_GRAVITY;
    const startX = pos.x,
      startZ = pos.z;
    let vx = vel.x,
      vz = vel.z;
    let landed = false;

    const dist = Math.hypot(vx, vz) * dt;
    const vertDist = Math.abs(state.velY) * dt;
    const steps = Math.max(
      1,
      Math.min(
        24,
        Math.ceil(Math.max(dist, vertDist) / MAX_SUBSTEP_DIST),
      ),
    );
    const sdt = dt / steps;

    for (let s = 0; s < steps; s++) {
      pos.x += vx * sdt;
      pos.z += vz * sdt;

      // Resolve horizontal overlap (walls, trunks, world bound).
      for (let iter = 0; iter < 3; iter++) {
        let any = false;
        if (opts.worldRadius !== undefined) {
          const dx = pos.x,
            dz = pos.z,
            d = Math.hypot(dx, dz);
          if (d > opts.worldRadius && d > 1e-9) {
            const nx = -dx / d,
              nz = -dz / d,
              pen = d - opts.worldRadius;
            pos.x += nx * pen;
            pos.z += nz * pen;
            const dot = vx * nx + vz * nz;
            if (dot < 0) {
              vx -= nx * dot;
              vz -= nz * dot;
            }
            any = true;
          }
        }
        for (const i of this.query(pos.x, pos.z, radius)) {
          const c = this.colliders[i];
          // Steppable tops and colliders entirely above the head or
          // below the feet are ground/sky, not walls.
          if (c.maxY <= pos.y + stepHeight) continue;
          if (c.minY >= pos.y + opts.height) continue;
          const hit = this.circlePush(c, pos.x, pos.z, radius);
          if (!hit) continue;
          pos.x += hit.nx * hit.pen;
          pos.z += hit.nz * hit.pen;
          const dot = vx * hit.nx + vz * hit.nz;
          if (dot < 0) {
            vx -= hit.nx * dot;
            vz -= hit.nz * dot;
          }
          any = true;
        }
        if (!any) break;
      }

      // Vertical: gravity/jump when airborne, ground glue when grounded.
      if (state.velY > 0 || !state.grounded) {
        state.velY -= gravity * sdt;
        pos.y += state.velY * sdt;
        const support = this.groundHeightAt(pos.x, pos.z, pos.y + stepHeight);
        if (state.velY <= 0 && pos.y <= support) {
          pos.y = support;
          state.velY = 0;
          state.grounded = true;
          landed = true;
        } else {
          state.grounded = false;
        }
      } else {
        state.velY = 0;
        const target = this.groundHeightAt(pos.x, pos.z, pos.y + stepHeight);
        if (target >= pos.y - SNAP_DOWN) {
          // Glue to the surface: step up fast, settle down smoothly,
          // so feet never sink into steps or float over small drops.
          const rate = target > pos.y ? 30 : 18;
          pos.y += (target - pos.y) * (1 - Math.exp(-rate * sdt));
          if (Math.abs(target - pos.y) < 0.001) pos.y = target;
          state.grounded = true;
        } else {
          // Walked off a ledge taller than the snap distance.
          state.grounded = false;
        }
      }
    }

    return {
      velX: vx,
      velZ: vz,
      actualVelX: dt > 0 ? (pos.x - startX) / dt : 0,
      actualVelZ: dt > 0 ? (pos.z - startZ) / dt : 0,
      landed,
      grounded: state.grounded,
    };
  }

  /**
   * Nearest ray hit distance against colliders and the y=0 terrain,
   * or null when nothing is hit within maxDist. `dir` must be unit.
   */
  raycast(origin: Vec3Like, dir: Vec3Like, maxDist: number): number | null {
    let best: number | null = null;
    const consider = (t: number) => {
      if (t >= 0 && t <= maxDist && (best === null || t < best)) best = t;
    };
    // Terrain plane.
    if (Math.abs(dir.y) > 1e-9) consider(-origin.y / dir.y);
    for (const c of this.colliders) {
      if (c.kind === 'cylinder') {
        const ox = origin.x - c.x,
          oz = origin.z - c.z;
        const a = dir.x * dir.x + dir.z * dir.z;
        if (a > 1e-9) {
          const b = 2 * (ox * dir.x + oz * dir.z);
          const cc = ox * ox + oz * oz - c.r * c.r;
          const disc = b * b - 4 * a * cc;
          if (disc >= 0) {
            const root = Math.sqrt(disc);
            for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
              const y = origin.y + t * dir.y;
              if (t >= 0 && y >= c.minY && y <= c.maxY) consider(t);
            }
          }
        }
        if (Math.abs(dir.y) > 1e-9) {
          for (const capY of [c.minY, c.maxY]) {
            const t = (capY - origin.y) / dir.y;
            if (t < 0) continue;
            const px = origin.x + t * dir.x - c.x,
              pz = origin.z + t * dir.z - c.z;
            if (px * px + pz * pz <= c.r * c.r) consider(t);
          }
        }
      } else {
        // Slab test in box-local space (yaw only, so Y is shared).
        const cos = Math.cos(c.yaw),
          sin = Math.sin(c.yaw);
        const dx = origin.x - c.x,
          dz = origin.z - c.z;
        const o = [
          dx * cos - dz * sin,
          origin.y,
          dx * sin + dz * cos,
        ];
        const d = [dir.x * cos - dir.z * sin, dir.y, dir.x * sin + dir.z * cos];
        const lo = [-c.halfX, c.minY, -c.halfZ],
          hi = [c.halfX, c.maxY, c.halfZ];
        let tmin = 0,
          tmax = Infinity,
          ok = true;
        for (let axis = 0; axis < 3; axis++) {
          if (Math.abs(d[axis]) < 1e-9) {
            if (o[axis] < lo[axis] || o[axis] > hi[axis]) ok = false;
            continue;
          }
          let t1 = (lo[axis] - o[axis]) / d[axis],
            t2 = (hi[axis] - o[axis]) / d[axis];
          if (t1 > t2) [t1, t2] = [t2, t1];
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) ok = false;
        }
        if (ok) consider(tmin);
      }
    }
    return best;
  }
}
