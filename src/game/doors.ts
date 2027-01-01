import { findEl, setHidden } from '../engine/core/dom';
import type { Actor } from './types';
import type { IslandWorld } from './world';

/**
 * Door interaction: sprint/slide shoulder-bash, E-key toggle of the nearest
 * door, and the proximity prompt. IslandGame keeps facade methods for the
 * toggle/prompt (input and the frame loop call those).
 */
export interface DoorHost {
  player: Actor | null;
  island: IslandWorld | null;
  active: boolean;
  doorBashArmed: boolean;
  moveVelocityX: number;
  moveVelocityZ: number;
}

// Resolved once: the prompt update runs every frame.
let doorHintEl: HTMLElement | null | undefined;

/** A sprinting or sliding player who runs into a closed door bursts it open. */
export function updateShoulderBash(host: DoorHost) {
  const player = host.player;
  if (!player || !host.island) return;
  if (!player.sprinting && !player.sliding) {
    host.doorBashArmed = true;
    return;
  }
  if (!host.doorBashArmed) return;
  const speed = Math.hypot(host.moveVelocityX, host.moveVelocityZ);
  if (speed < 4) return;
  const at = player.root.position;
  const door = host.island.buildings.nearestDoor(at);
  if (!door || door.open) return;
  const toDoorX = door.hingeWorld.x - at.x;
  const toDoorZ = door.hingeWorld.z - at.z;
  const toDoor = Math.hypot(toDoorX, toDoorZ) || 1;
  const facing = (toDoorX * host.moveVelocityX + toDoorZ * host.moveVelocityZ) / (toDoor * speed);
  if (facing < 0.5) return;
  host.island.buildings.toggleDoor(door);
  host.doorBashArmed = false;
}

/** Toggle the door nearest the player; returns true if a door was found and toggled. */
export function toggleNearestDoor(host: DoorHost): boolean {
  if (!host.player || !host.island) return false;
  const door = host.island.buildings.nearestDoor(host.player.root.position);
  if (!door) return false;
  host.island.buildings.toggleDoor(door);
  return true;
}

export function updateDoorPrompt(host: DoorHost) {
  if (doorHintEl === undefined) doorHintEl = findEl<HTMLElement>('#door-hint');
  const hint = doorHintEl;
  if (!hint) return;
  const nearest =
    host.active && host.player && host.island
      ? host.island.buildings.nearestDoor(host.player.root.position)
      : null;
  setHidden(hint, !nearest);
  if (nearest) hint.textContent = `E · ${nearest.open ? 'CLOSE' : 'OPEN'} DOOR`;
}
