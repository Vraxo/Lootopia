/**
 * Character physics on Rapier's kinematic character controller.
 *
 * This is the "solved problem" layer: capsule collision with sliding
 * and autostep come from Rapier (@dimforge/rapier3d-compat); vertical
 * motion (gravity, ground support, ceilings) is resolved here against
 * raycasts so it stays frame-exact instead of inheriting the
 * controller's snap/autostep ground jitter. This
 * module owns the translation between the game's analytic collider
 * descriptions (built by world.ts) and Rapier bodies, a feet-origin
 * capsule body per moving actor, and raycasts for cover — so bullets
 * are blocked by exactly the geometry that blocks movement.
 *
 * Conventions: body positions are FEET positions (actor root origin);
 * Rapier bodies sit at the capsule center. Vertical velocity is
 * integrated here (gravity + the game's jump impulse) and fed to the
 * controller as desired translation each step.
 */

import RAPIER from '@dimforge/rapier3d-compat';
import { SEA_LEVEL, terrainHeightAt, WADE_DEPTH, walkHeightAt } from './world/terrainHeight';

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

export interface BodyState {
  velY: number;
  grounded: boolean;
  /** Seconds spent pushing into a wedge between solids without getting anywhere. */
  wedged?: number;
}

export interface MoveOptions {
  /** Capsule height, feet to head. Crouch/slide lower this. */
  height: number;
  radius?: number;
  /** Max ledge height autostep climbs (configured at world creation). */
  stepHeight?: number;
  gravity?: number;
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
const DEFAULT_GRAVITY = 22;
/** Small gap the controller keeps between capsule and obstacles. */
const SKIN_OFFSET = 0.01;
/** Tallest ledge autostep climbs. */
const STEP_HEIGHT = 0.6;
/** A character this long in a wedge is lifted out on top instead of staying stuck. */
const WEDGE_ESCAPE = 0.8;
/** The flat base only spans the meadows, where the terrain never drops below y = 0. */
const BASE_RADIUS = 76;

interface CharacterBody {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  height: number;
  radius: number;
}

export class PhysicsWorld {
  /** Resolves once Rapier's WASM is initialized and colliders are built. */
  readonly ready: Promise<void>;
  private world!: RAPIER.World;
  private controller!: RAPIER.KinematicCharacterController;
  private readonly colliders: Collider[];
  private readonly bodies = new WeakMap<BodyState, CharacterBody>();
  private readonly characterHandles = new Set<number>();
  /** Rapier colliders created for each entry in `colliders`, kept for toggling. */
  private rapierColliders: (RAPIER.Collider | null)[] = [];
  /** For each static collider: its rigid body and a descriptor factory for recreating it. */
  private staticColliderBodies: RAPIER.RigidBody[] = [];
  private staticColliderFactories: Array<() => RAPIER.ColliderDesc> = [];

  static create(colliders: Collider[]): PhysicsWorld {
    return new PhysicsWorld(colliders);
  }

  private constructor(colliders: Collider[]) {
    // Kept for the analytic fallback grounding used until (or unless)
    // Rapier's WASM world exists; see analyticSupport.
    this.colliders = colliders;
    this.ready = RAPIER.init()
      .then(() => {
        this.world = new RAPIER.World({ x: 0, y: -DEFAULT_GRAVITY, z: 0 });
        this.controller = this.world.createCharacterController(SKIN_OFFSET);
        this.controller.setApplyImpulsesToDynamicBodies(false);
        this.controller.enableAutostep(STEP_HEIGHT, 0.2, false);
        this.controller.setMaxSlopeClimbAngle(0.9);
        // The shallow base collider supports autostep at flat clearings;
        // the shared height field supplies the raised terrain surface.
        const terrainBase = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0),
        );
        this.world.createCollider(RAPIER.ColliderDesc.cylinder(1, BASE_RADIUS), terrainBase);
        for (const c of colliders) {
          if (c.kind === 'hull') {
            const shape = RAPIER.ColliderDesc.convexHull(c.points);
            if (!shape) throw new Error('Degenerate hull collider');
            const rc = this.world.createCollider(shape.setTranslation(c.x, 0, c.z), undefined);
            this.rapierColliders.push(rc);
            if (c.enabled === false) rc.setEnabled(false);
            continue;
          }
          const midY = (c.minY + c.maxY) / 2;
          const halfH = Math.max(0.01, (c.maxY - c.minY) / 2);
          const body = this.world.createRigidBody(
            RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, midY, c.z),
          );
          this.staticColliderBodies.push(body);
          if (c.kind === 'cylinder') {
            const desc = () => RAPIER.ColliderDesc.cylinder(halfH, c.r);
            this.staticColliderFactories.push(desc);
            this.rapierColliders.push(this.world.createCollider(desc(), body));
          } else {
            const yawQ = {
              x: 0,
              y: Math.sin(c.yaw / 2),
              z: 0,
              w: Math.cos(c.yaw / 2),
            };
            const desc = () =>
              RAPIER.ColliderDesc.cuboid(c.halfX, halfH, c.halfZ).setRotation(yawQ);
            this.staticColliderFactories.push(desc);
            this.rapierColliders.push(this.world.createCollider(desc(), body));
          }
          if (c.enabled === false)
            this.rapierColliders[this.rapierColliders.length - 1]!.setEnabled(false);
        }
        // Build the broadphase so the first controller queries are valid.
        this.world.step();
      })
      .catch((err) => {
        // WASM init can fail in locked-down contexts (e.g. a CSP that
        // forbids WebAssembly compilation). Never degrade silently:
        // moveBody keeps characters grounded analytically (see
        // analyticSupport) so nobody sinks through terrain/platforms,
        // and the failure is loud in the console for diagnosis.
        console.error(
          '[Lootopia] Rapier physics failed to initialize; using analytic fallback grounding (wall collision degraded).',
          err,
        );
      });
  }

  private characterBody(
    state: BodyState,
    pos: Vec3Like,
    height: number,
    radius: number,
  ): CharacterBody {
    let entry = this.bodies.get(state);
    if (!entry) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          pos.x,
          pos.y + height / 2,
          pos.z,
        ),
      );
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.capsule(Math.max(0.01, height / 2 - radius), radius),
        body,
      );
      entry = { body, collider, height, radius };
      this.bodies.set(state, entry);
      this.characterHandles.add(collider.handle);
      return entry;
    }
    if (entry.height !== height || entry.radius !== radius) {
      entry.collider.setHalfHeight(Math.max(0.01, height / 2 - radius));
      entry.collider.setRadius(radius);
      entry.height = height;
      entry.radius = radius;
      // Keep the center anchored to the feet at the new height.
      entry.body.setTranslation({ x: pos.x, y: pos.y + height / 2, z: pos.z }, true);
    }
    return entry;
  }

  /** Remove an actor's body (match teardown / despawn). */
  removeBody(state: BodyState): void {
    const entry = this.bodies.get(state);
    if (!entry) return;
    this.characterHandles.delete(entry.collider.handle);
    this.world?.removeRigidBody(entry.body);
    this.bodies.delete(state);
  }

  /**
   * Enable or disable a static collider by its index in the world's
   * collider list (the order `buildIsland` pushed them). Disabling removes
   * it from collision on both the Rapier side and the analytic fallback, so
   * door gaps open up for the character controller. Returns false when the
   * index is out of range or Rapier has not initialized.
   */
  setColliderEnabled(index: number, enabled: boolean): boolean {
    if (index < 0 || index >= this.colliders.length) return false;
    this.colliders[index].enabled = enabled;
    const rc = this.rapierColliders[index];
    // The character controller does not honour setEnabled or collision
    // groups on static colliders, so the only reliable way to make a door
    // passable is to remove its Rapier collider entirely while open and
    // recreate it when closed. The analytic fallback already respects the
    // `enabled` flag, so both paths stay consistent.
    if (this.world) {
      if (enabled) {
        if (!rc) {
          const body = this.staticColliderBodies[index];
          if (!body) return false;
          const desc = this.staticColliderFactories[index];
          if (!desc) return false;
          this.rapierColliders[index] = this.world.createCollider(desc(), body);
          // Rebuild the broadphase so the recreated collider is visible to
          // the character controller's queries (same as the one-time build
          // after initial collider creation).
          this.world.step();
        } else {
          rc.setEnabled(true);
        }
      } else if (rc) {
        this.world.removeCollider(rc, false);
        this.rapierColliders[index] = null;
      }
    } else if (rc) {
      rc.setEnabled(enabled);
    }
    return true;
  }

  /** Current enabled state of a static collider by index. */
  isColliderEnabled(index: number): boolean {
    if (index < 0 || index >= this.colliders.length) return false;
    return this.colliders[index].enabled !== false;
  }

  /**
   * Highest support surface at (x, z) at or below maxTop, via a
   * downward raycast. (Movement itself is handled by the controller.)
   */
  groundHeightAt(x: number, z: number, maxTop: number): number {
    if (!this.world) return this.analyticSupport(x, z, maxTop);
    const hit = this.world.castRay(
      new RAPIER.Ray({ x, y: maxTop, z }, { x: 0, y: -1, z: 0 }),
      Math.max(0, maxTop - SEA_LEVEL + WADE_DEPTH + 1),
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      // Skip character colliders and disabled static colliders (open doors).
      (c) => !this.characterHandles.has(c.handle) && c.isEnabled(),
    );
    return hit
      ? Math.max(maxTop - hit.timeOfImpact, walkHeightAt(x, z))
      : this.analyticSupport(x, z, maxTop);
  }

  /** Distance to the nearest ceiling above (x, z), or null within maxDist. */
  private castUp(x: number, z: number, fromY: number, maxDist: number): number | null {
    if (!this.world) return this.analyticCeiling(x, z, fromY, maxDist);
    const hit = this.world.castRay(
      new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: 1, z: 0 }),
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      // Skip character colliders and disabled static colliders (open doors).
      (c) => !this.characterHandles.has(c.handle) && c.isEnabled(),
    );
    return hit ? hit.timeOfImpact : null;
  }

  /** Bottom and top of a collider on the vertical line through (x, z), or null off its side. */
  private spanAt(c: Collider, x: number, z: number): readonly [number, number] | null {
    const dx = x - c.x,
      dz = z - c.z;
    if (c.kind === 'box') {
      // World → box-local for a Y rotation by c.yaw (the same convention
      // the Rapier colliders are built with, three.js style).
      const cos = Math.cos(c.yaw),
        sin = Math.sin(c.yaw);
      const lx = cos * dx - sin * dz,
        lz = sin * dx + cos * dz;
      return Math.abs(lx) <= c.halfX && Math.abs(lz) <= c.halfZ ? [c.minY, c.maxY] : null;
    }
    if (dx * dx + dz * dz > c.r * c.r) return null;
    if (c.kind === 'cylinder') return [c.minY, c.maxY];
    // Clip the line against every face of the hull.
    let low = c.minY,
      high = c.maxY;
    for (let i = 0; i < c.planes.length; i += 4) {
      const ny = c.planes[i + 1];
      const side = c.planes[i] * dx + c.planes[i + 2] * dz + c.planes[i + 3];
      if (ny > 1e-6) high = Math.min(high, -side / ny);
      else if (ny < -1e-6) low = Math.max(low, -side / ny);
      else if (side > 0) return null;
      if (low > high) return null;
    }
    return [low, high];
  }

  /**
   * Analytic equivalent of the groundHeightAt raycast, used before
   * (or without) the Rapier world: highest collider top or terrain
   * height at (x, z) that is not above maxTop.
   */
  private analyticSupport(x: number, z: number, maxTop: number): number {
    const terrain = walkHeightAt(x, z);
    let best = terrain <= maxTop ? terrain : -Infinity;
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (c.maxY <= best || c.minY > maxTop) continue;
      const top = this.spanAt(c, x, z)?.[1] ?? -Infinity;
      if (top > best && top <= maxTop) best = top;
    }
    return best === -Infinity ? terrain : best;
  }

  /**
   * Top of the highest collider containing the point (x, y, z), or
   * the terrain surface when the point is below it.
   * Used to eject capsules whose support cast starts inside
   * geometry. Null when nothing contains the point.
   */
  private ejectHeight(x: number, z: number, y: number): number | null {
    const terrain = walkHeightAt(x, z);
    let top: number | null = y < terrain ? terrain : null;
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (y < c.minY || y > c.maxY) continue;
      const span = this.spanAt(c, x, z);
      if (span && y >= span[0] && y <= span[1] && (top === null || span[1] > top)) top = span[1];
    }
    return top;
  }

  /** True when the point (x, y, z) is below the terrain or inside a collider. */
  private pointInAnySolid(x: number, y: number, z: number): boolean {
    return y < walkHeightAt(x, z) || this.pointInCollider(x, y, z);
  }

  private pointInCollider(x: number, y: number, z: number): boolean {
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (y < c.minY || y > c.maxY) continue;
      const span = this.spanAt(c, x, z);
      if (span && y >= span[0] && y <= span[1]) return true;
    }
    return false;
  }

  /** True when a body standing here is well inside a collider above the height it can step over. */
  private torsoOverlaps(x: number, feet: number, z: number, height: number, radius: number) {
    if (!this.world) return false;
    const r = radius * 0.8;
    const half = Math.max(0.01, (height - STEP_HEIGHT) / 2 - r);
    const hit = this.world.intersectionWithShape(
      { x, y: feet + (height + STEP_HEIGHT) / 2, z },
      { x: 0, y: 0, z: 0, w: 1 },
      new RAPIER.Capsule(half, r),
      undefined,
      undefined,
      undefined,
      undefined,
      // Skip other character colliders and disabled static colliders (open doors).
      (c) => !this.characterHandles.has(c.handle) && c.isEnabled(),
    );
    return hit !== null;
  }

  /** Analytic equivalent of castUp for the no-Rapier fallback. */
  private analyticCeiling(x: number, z: number, fromY: number, maxDist: number): number | null {
    let room: number | null = null;
    for (const c of this.colliders) {
      if (c.enabled === false) continue;
      if (c.maxY < fromY || c.minY > fromY + maxDist) continue;
      const span = this.spanAt(c, x, z);
      if (!span) continue;
      const gap = span[0] - fromY;
      if (gap >= 0 && gap <= maxDist && (room === null || gap < room)) room = gap;
    }
    return room;
  }

  /**
   * Advance one capsule body. `pos` (feet) is mutated in place;
   * `state` carries vertical velocity/grounded between calls.
   */
  moveBody(
    pos: Vec3Like,
    state: BodyState,
    vel: { x: number; z: number },
    dt: number,
    opts: MoveOptions,
  ): MoveResult {
    const radius = opts.radius ?? DEFAULT_RADIUS;
    const gravity = opts.gravity ?? DEFAULT_GRAVITY;
    const startX = pos.x,
      startZ = pos.z;

    const wasGrounded = state.grounded;
    const feetBefore = pos.y;

    // Gravity integrates here every frame (kinematic bodies don't
    // integrate forces); ground contact below zeroes it. The jump
    // impulse arrives as state.velY > 0 from the game.
    state.velY -= gravity * dt;

    // Horizontal motion comes from Rapier's controller when the WASM
    // world is available. Before init finishes — or if it failed —
    // fall back to free integration; the vertical resolution below is
    // shared and grounds analytically (analyticSupport/analyticCeiling
    // stand in for the raycasts), so characters still stand on terrain
    // and platforms instead of sinking through them. Only wall
    // collision is lost in that degraded mode.
    let nx = pos.x + vel.x * dt,
      nz = pos.z + vel.z * dt;
    let movement = { x: 0, y: 0, z: 0 };
    let entry: CharacterBody | null = null;
    if (this.world) {
      const bodyEntry = this.characterBody(state, pos, opts.height, radius);
      entry = bodyEntry;
      // Sync the body to the authoritative feet position so controller
      // queries and autostep start from the gameplay height. Spawns,
      // teleports, and crouch/slide resizes all funnel through `pos`,
      // so this one sync keeps the body honest every frame. Only the
      // horizontal part of the controller's movement is used.
      bodyEntry.body.setTranslation({ x: pos.x, y: pos.y + opts.height / 2, z: pos.z }, true);
      this.controller.computeColliderMovement(
        bodyEntry.collider,
        { x: vel.x * dt, y: 0, z: vel.z * dt },
        undefined,
        undefined,
        // Skip the character's own collider, other character colliders, and
        // any static collider that has been disabled (e.g. an open door).
        // Rapier's character controller does not automatically skip disabled
        // static colliders, so the enabled check is required for the door
        // toggle to actually let the player walk through.
        (c) =>
          c.handle !== bodyEntry.collider.handle &&
          !this.characterHandles.has(c.handle) &&
          c.isEnabled(),
      );
      movement = this.controller.computedMovement();
      const center = bodyEntry.body.translation();
      nx = center.x + movement.x;
      nz = center.z + movement.z;
    }

    // Vertical resolution: ballistic feet, capped by any ceiling,
    // then clamped onto the support surface at the new position.
    let feetY = feetBefore + state.velY * dt;
    if (state.velY > 0) {
      const room = this.castUp(nx, nz, feetBefore + opts.height, state.velY * dt + SKIN_OFFSET);
      if (room !== null && room - SKIN_OFFSET < state.velY * dt) {
        feetY = feetBefore + Math.max(0, room - SKIN_OFFSET);
        state.velY = 0;
      }
    }
    // Support lookahead above the feet so ledges up to autostep
    // height are found (and fast falls land on the surface crossed
    // this frame). The lookahead is smaller than any stance height,
    // so overhead cover the capsule fits under is never mistaken
    // for floor. A higher support only catches the feet when not
    // rising, so jumping up past a ledge doesn't vacuum onto it.
    const lookahead = feetBefore + 0.62;
    let rawSupport = this.groundHeightAt(nx, nz, lookahead);
    // Wedged between leaning solids, or climbing a slope under one, the controller can let
    // the soles through.
    // Refuse that step: ejecting (below) is for capsules that were already inside, or that
    // no push gets free.
    const soles = Math.max(feetBefore, walkHeightAt(nx, nz));
    const raised = soles > feetBefore + 0.02;
    const wedged =
      ((raised || rawSupport >= lookahead - 1e-9) &&
        this.pointInCollider(nx, soles, nz) &&
        !this.pointInCollider(startX, feetBefore, startZ)) ||
      (raised &&
        this.torsoOverlaps(nx, soles, nz, opts.height, radius) &&
        !this.torsoOverlaps(startX, feetBefore, startZ, opts.height, radius));
    state.wedged = wedged ? (state.wedged ?? 0) + dt : 0;
    if (wedged && state.wedged < WEDGE_ESCAPE) {
      nx = startX;
      nz = startZ;
      movement = { x: 0, y: 0, z: 0 };
      rawSupport = this.groundHeightAt(nx, nz, lookahead);
    }
    // A reading saturated at the lookahead ceiling means the cast
    // origin is inside geometry (Rapier reports TOI 0 there), not a
    // real ledge — clamping onto the raw reading would launch the
    // capsule by the lookahead amount every frame, while ignoring it
    // freezes the capsule inside the geometry. Two sub-cases:
    // - the sole point itself is inside solid geometry: eject —
    //   support becomes the top of whatever contains it, so the
    //   clamp below lands the feet on top of the stack in one frame
    //   instead of trapping the capsule inside.
    // - only the lookahead origin (or lower capsule) pokes into
    //   overhead cover while the soles are in free space below it
    //   (jump apex under a canopy/lintel): ejecting would teleport
    //   the capsule on top of the overhead collider every jump —
    //   sink in, pop out, repeat. Ground analytically on the
    //   surface below the feet instead — no pop, no freeze.
    // (Climbable ledges top out at autostep height 0.6 < 0.62
    // lookahead, so real supports never saturate.)
    const supportSaturated = rawSupport >= lookahead - 1e-9;
    let support = rawSupport;
    if (supportSaturated) {
      support = this.pointInAnySolid(nx, feetBefore, nz)
        ? (this.ejectHeight(nx, nz, feetBefore) ?? feetBefore)
        : this.analyticSupport(nx, nz, lookahead);
    }
    const stepUp = support > feetBefore + 1e-9;
    const gentleStepDown =
      wasGrounded &&
      state.velY <= 0 &&
      movement.y <= 0 &&
      support < feetBefore &&
      feetBefore - support <= 0.08;
    let grounded = false;
    if ((feetY <= support + SKIN_OFFSET || gentleStepDown) && (!stepUp || state.velY <= 0)) {
      feetY = support + SKIN_OFFSET;
      grounded = true;
    }
    const landed =
      !wasGrounded && grounded && state.velY <= 0 && feetBefore > support + SKIN_OFFSET;
    if (grounded && state.velY < 0) state.velY = 0;
    state.grounded = grounded;

    // Ledge ratchet: at low speeds the controller's autostep does not
    // traverse instantly — it reports a small upward movement each
    // frame while the capsule keeps pushing into the ledge face, and
    // the accumulated lift is what carries it over the top. Apply
    // that lift only when horizontal movement was actually blocked,
    // so the controller's spurious ground-contact nudges on flat
    // ground (which happen while moving freely) never bounce the
    // root. Capped at autostep height per frame.
    const desiredStep = Math.hypot(vel.x, vel.z) * dt;
    const achievedStep = Math.hypot(movement.x, movement.z);
    if (
      !supportSaturated &&
      (grounded || wasGrounded) &&
      movement.y > 0 &&
      state.velY <= 0.5 &&
      desiredStep > 0.001 &&
      achievedStep < desiredStep * 0.5
    ) {
      feetY = Math.min(feetY + movement.y, feetBefore + 0.62);
      // Pressing into the ledge face supports the capsule while it
      // climbs: cancel the fall so gravity can't win the race
      // against the per-frame lift.
      if (state.velY < 0) state.velY = 0;
      grounded = true;
      state.grounded = true;
    }

    if (entry) {
      // Nothing here is dynamic and characters are filtered out of every query, so moving
      // the capsule needs only its own pose synced. A full world step revisits every static
      // body in the island for the same result (about 12x the cost, per character per frame).
      entry.body.setTranslation({ x: nx, y: feetY + opts.height / 2, z: nz }, true);
      this.world.propagateModifiedBodyPositionsToColliders();
      const settled = entry.body.translation();
      pos.x = settled.x;
      pos.z = settled.z;
      pos.y = settled.y - opts.height / 2;
    } else {
      pos.x = nx;
      pos.z = nz;
      pos.y = feetY;
    }

    return {
      velX: dt > 0 ? (pos.x - startX) / dt : 0,
      velZ: dt > 0 ? (pos.z - startZ) / dt : 0,
      actualVelX: dt > 0 ? (pos.x - startX) / dt : 0,
      actualVelZ: dt > 0 ? (pos.z - startZ) / dt : 0,
      landed,
      grounded,
    };
  }

  /**
   * Nearest ray hit distance against world colliders (character
   * bodies excluded — the game tests actors itself), or null.
   */
  raycast(origin: Vec3Like, dir: Vec3Like, maxDist: number): number | null {
    const terrainHit = this.raycastTerrain(origin, dir, maxDist);
    if (!this.world) return terrainHit;
    const hit = this.world.castRay(
      new RAPIER.Ray(origin, dir),
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (c) => !this.characterHandles.has(c.handle),
    );
    return hit ? Math.min(hit.timeOfImpact, terrainHit ?? Infinity) : terrainHit;
  }

  /** First ray/terrain intersection, found by sampling then bisecting. */
  private raycastTerrain(origin: Vec3Like, dir: Vec3Like, maxDist: number): number | null {
    const signedHeight = (t: number) => {
      const x = origin.x + dir.x * t;
      const y = origin.y + dir.y * t;
      const z = origin.z + dir.z * t;
      return y - terrainHeightAt(x, z);
    };
    let previousT = 0;
    if (signedHeight(0) <= 0) return 0;
    const samples = Math.max(1, Math.ceil(maxDist / 0.5));
    for (let i = 1; i <= samples; i++) {
      const t = (maxDist * i) / samples;
      if (signedHeight(t) <= 0) {
        let low = previousT;
        let high = t;
        for (let j = 0; j < 12; j++) {
          const mid = (low + high) / 2;
          if (signedHeight(mid) > 0) low = mid;
          else high = mid;
        }
        return high;
      }
      previousT = t;
    }
    return null;
  }
}
