/**
 * Character physics on Rapier's kinematic character controller.
 *
 * This is the "solved problem" layer: capsule collision with sliding,
 * autostep, snap-to-ground, and slope handling come from Rapier
 * (@dimforge/rapier3d-compat) instead of being hand-rolled. This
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
  /** Capsule height, feet to head. Crouch/slide lower this. */
  height: number;
  radius?: number;
  /** Max ledge height autostep climbs (configured at world creation). */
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
const DEFAULT_GRAVITY = 22;
/** Small gap the controller keeps between capsule and obstacles. */
const SKIN_OFFSET = 0.01;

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
  private readonly bodies = new WeakMap<BodyState, CharacterBody>();
  private readonly characterHandles = new Set<number>();

  static create(colliders: Collider[]): PhysicsWorld {
    return new PhysicsWorld(colliders);
  }

  private constructor(colliders: Collider[]) {
    this.ready = RAPIER.init().then(() => {
      this.world = new RAPIER.World({ x: 0, y: -DEFAULT_GRAVITY, z: 0 });
      this.controller = this.world.createCharacterController(SKIN_OFFSET);
      this.controller.setApplyImpulsesToDynamicBodies(false);
      this.controller.enableAutostep(0.6, 0.2, false);
      this.controller.enableSnapToGround(0.5);
      this.controller.setMaxSlopeClimbAngle(0.9);
      // Terrain slab (top at y=0) so characters and rays ground on it.
      const terrain = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0),
      );
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(160, 1, 160), terrain);
      for (const c of colliders) {
        const midY = (c.minY + c.maxY) / 2;
        const halfH = Math.max(0.01, (c.maxY - c.minY) / 2);
        const body = this.world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, midY, c.z),
        );
        if (c.kind === 'cylinder') {
          this.world.createCollider(RAPIER.ColliderDesc.cylinder(halfH, c.r), body);
        } else {
          this.world.createCollider(
            RAPIER.ColliderDesc.cuboid(c.halfX, halfH, c.halfZ).setRotation({
              x: 0,
              y: Math.sin(c.yaw / 2),
              z: 0,
              w: Math.cos(c.yaw / 2),
            }),
            body,
          );
        }
      }
      // Build the broadphase so the first controller queries are valid.
      this.world.step();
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
      entry.body.setTranslation(
        { x: pos.x, y: pos.y + height / 2, z: pos.z },
        true,
      );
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
   * Highest support surface at (x, z) at or below maxTop, via a
   * downward raycast. (Movement itself is handled by the controller.)
   */
  groundHeightAt(x: number, z: number, maxTop: number): number {
    if (!this.world) return 0;
    const hit = this.world.castRay(
      new RAPIER.Ray({ x, y: maxTop, z }, { x: 0, y: -1, z: 0 }),
      maxTop + 5,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (c) => !this.characterHandles.has(c.handle),
    );
    return hit ? maxTop - hit.timeOfImpact : 0;
  }

  /** Distance to the nearest ceiling above (x, z), or null within maxDist. */
  private castUp(x: number, z: number, fromY: number, maxDist: number): number | null {
    if (!this.world) return null;
    const hit = this.world.castRay(
      new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: 1, z: 0 }),
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (c) => !this.characterHandles.has(c.handle),
    );
    return hit ? hit.timeOfImpact : null;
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

    if (!this.world) {
      // Briefly before WASM init finishes (page load only): plain
      // integration so gameplay never stalls waiting on physics.
      pos.x += vel.x * dt;
      pos.z += vel.z * dt;
      if (state.velY > 0 || !state.grounded) {
        state.velY -= gravity * dt;
        pos.y += state.velY * dt;
        if (pos.y <= 0) {
          pos.y = 0;
          state.velY = 0;
          state.grounded = true;
        } else state.grounded = false;
      }
      return {
        velX: vel.x,
        velZ: vel.z,
        actualVelX: vel.x,
        actualVelZ: vel.z,
        landed: false,
        grounded: state.grounded,
      };
    }

    const entry = this.characterBody(state, pos, opts.height, radius);
    const wasGrounded = state.grounded;
    const feetBefore = pos.y;

    // Gravity integrates here every frame (kinematic bodies don't
    // integrate forces); ground contact below zeroes it. The jump
    // impulse arrives as state.velY > 0 from the game.
    state.velY -= gravity * dt;

    // Sync the body to the authoritative feet position so controller
    // queries and autostep start from the gameplay height. Spawns,
    // teleports, and crouch/slide resizes all funnel through `pos`,
    // so this one sync keeps the body honest every frame. Only the
    // horizontal part of the controller's movement is used.
    entry.body.setTranslation({ x: pos.x, y: pos.y + opts.height / 2, z: pos.z }, true);
    this.controller.computeColliderMovement(
      entry.collider,
      { x: vel.x * dt, y: 0, z: vel.z * dt },
      undefined,
      undefined,
      (c) => c.handle !== entry.collider.handle && !this.characterHandles.has(c.handle),
    );
    const movement = this.controller.computedMovement();
    const center = entry.body.translation();
    let nx = center.x + movement.x,
      nz = center.z + movement.z;

    // Island radius bound.
    if (opts.worldRadius !== undefined) {
      const d = Math.hypot(nx, nz);
      if (d > opts.worldRadius && d > 1e-9) {
        nx *= opts.worldRadius / d;
        nz *= opts.worldRadius / d;
      }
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
    const support = this.groundHeightAt(nx, nz, feetBefore + 0.62);
    const stepUp = support > feetBefore + 1e-9;
    let grounded = false;
    if (feetY <= support + SKIN_OFFSET && (!stepUp || state.velY <= 0)) {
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

    entry.body.setNextKinematicTranslation({ x: nx, y: feetY + opts.height / 2, z: nz });
    this.world.step();

    const settled = entry.body.translation();
    pos.x = settled.x;
    pos.z = settled.z;
    pos.y = settled.y - opts.height / 2;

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
    if (!this.world) return null;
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
    return hit ? hit.timeOfImpact : null;
  }
}
