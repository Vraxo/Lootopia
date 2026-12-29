import * as THREE from 'three';
import type { PhysicsWorld } from '../../physics';

/**
 * A hinged, interactive door on a cottage. The leaf (planks, rails, glass,
 * handle) is a separate rotating group whose origin is the hinge; the static
 * frame (trim, header, wall-side hinges) lives in the merged village mesh.
 * The door's collider fills the wall gap when closed and is disabled when
 * open, so the character controller can walk through.
 */
export interface Door {
  /** Rotating leaf group; origin at the hinge, door extends +X when closed. */
  leaf: THREE.Group;
  /** Index into the world collider list for the door's gap collider. */
  colliderIndex: number;
  /** World-space hinge position (feet level), used for interaction range. */
  hingeWorld: THREE.Vector3;
  /** Interaction radius around the hinge. */
  range: number;
  /** Desired open/closed state. */
  open: boolean;
  /** Current animated angle (0 = closed, +maxOpen = open). */
  angle: number;
  /** Target angle the animation eases toward. */
  targetAngle: number;
  /** Angle the door is fully open at (radians). */
  maxOpen: number;
  /** Cottage yaw baked into the leaf group's base rotation. */
  baseYaw: number;
  /** Whether the collider is currently disabled (door swung open). */
  colliderOpen: boolean;
}

/**
 * Owns every cottage door and a pooled set of interior point lights.
 *
 * Doors animate open/closed and toggle their gap collider through the
 * physics world. Interior lighting uses a fixed pool of point lights that
 * are reassigned each frame to the cottages nearest the player, so the
 * light count stays bounded regardless of how many buildings exist — this
 * is what keeps the system inside the quality governor's frame budget.
 */
export class BuildingSystem {
  readonly doors: Door[] = [];
  private readonly lampPositions: THREE.Vector3[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private readonly scene: THREE.Scene;
  /** Set once the Rapier world is ready; lets doors toggle colliders. */
  physics: PhysicsWorld | null = null;
  private readonly poolSize = 10;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    for (let i = 0; i < this.poolSize; i++) {
      const light = new THREE.PointLight(0xffb066, 0, 12, 2);
      light.castShadow = false;
      light.visible = false;
      scene.add(light);
      this.lights.push(light);
    }
  }

  /** Register a cottage's door and the world position of its interior lamp. */
  addBuilding(door: Door, lampPos: THREE.Vector3) {
    this.doors.push(door);
    this.lampPositions.push(lampPos);
  }

  /**
   * Nearest door within its own interaction `range` of a world position,
   * or null. `maxRange` optionally caps every door's range further.
   */
  nearestDoor(pos: THREE.Vector3, maxRange = Infinity): Door | null {
    let best: Door | null = null;
    let bestD = maxRange;
    for (const door of this.doors) {
      const d = door.hingeWorld.distanceTo(pos);
      if (d < door.range && d < bestD) {
        bestD = d;
        best = door;
      }
    }
    return best;
  }

  /** Flip a door's desired state; the animation and collider follow. */
  toggleDoor(door: Door) {
    door.open = !door.open;
    door.targetAngle = door.open ? door.maxOpen : 0;
  }

  /**
   * Advance every door's animation and toggle its collider as it crosses the
   * swing threshold, then reassign the light pool to the nearest cottages.
   */
  update(dt: number, playerPos: THREE.Vector3 | null) {
    for (const door of this.doors) {
      const diff = door.targetAngle - door.angle;
      if (Math.abs(diff) < 1e-4) {
        door.angle = door.targetAngle;
      } else {
        door.angle += diff * Math.min(1, dt * 5.5);
      }
      // The leaf group is positioned in world space, so its base rotation
      // already carries the cottage yaw. A positive swing angle rotates the
      // free edge toward the interior (-Z), so we subtract it to swing the
      // door outward onto the porch, where it clears the lean-to roof.
      door.leaf.rotation.y = door.baseYaw - door.angle;

      const openThresh = door.maxOpen * 0.45;
      const closeThresh = door.maxOpen * 0.2;
      if (door.open && door.angle > openThresh && !door.colliderOpen) {
        door.colliderOpen = true;
        this.physics?.setColliderEnabled(door.colliderIndex, false);
      } else if (!door.open && door.angle < closeThresh && door.colliderOpen) {
        door.colliderOpen = false;
        this.physics?.setColliderEnabled(door.colliderIndex, true);
      }
    }
    this.updateLights(playerPos);
  }

  /** Assign the pooled lights to the cottages nearest the player. */
  private updateLights(playerPos: THREE.Vector3 | null) {
    for (const light of this.lights) light.visible = false;
    if (!playerPos) return;
    const ranked = this.lampPositions
      .map((p) => ({ p, d: p.distanceTo(playerPos) }))
      .sort((a, b) => a.d - b.d);
    const n = Math.min(this.poolSize, ranked.length);
    for (let k = 0; k < n; k++) {
      const light = this.lights[k];
      light.position.copy(ranked[k].p);
      light.visible = true;
      // Nearest cottage gets the bright warm lamp; the rest a softer fill.
      light.intensity = k === 0 ? 46 : 16 * (1 - k / this.poolSize);
    }
  }

  dispose() {
    for (const light of this.lights) {
      this.scene.remove(light);
      light.dispose();
    }
    this.lights.length = 0;
    this.doors.length = 0;
    this.lampPositions.length = 0;
  }
}
