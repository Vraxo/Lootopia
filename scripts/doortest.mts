// Focused verification of the door animation + collider-toggle logic.
// Runs the real BuildingSystem/Door logic with a fake physics world.
import * as THREE from 'three';
import { BuildingSystem, type Door } from '../src/game/world/structures/buildings';

class FakePhysics {
  // Mirrors Rapier: colliders are enabled by default; only explicitly
  // disabled ones are tracked as off.
  disabled = new Set<number>();
  setColliderEnabled(i: number, on: boolean) {
    if (on) this.disabled.delete(i);
    else this.disabled.add(i);
    return true;
  }
  isColliderEnabled(i: number) {
    return !this.disabled.has(i);
  }
}

function makeDoor(colliderIndex: number): Door {
  const leaf = new THREE.Group();
  const hingeWorld = new THREE.Vector3(0, 1, 0);
  return {
    leaf,
    colliderIndex,
    hingeWorld,
    range: 3,
    open: false,
    angle: 0,
    targetAngle: 0,
    maxOpen: 1.4,
    baseYaw: 0.5,
    colliderOpen: false,
  };
}

const scene = new THREE.Scene();
const bs = new BuildingSystem(scene);
const phys = new FakePhysics();
bs.physics = phys as any;

const door = makeDoor(42);
bs.addBuilding(door, new THREE.Vector3(0, 1.5, 0));
const door2 = makeDoor(43);
door2.hingeWorld.set(10, 1, 0);
bs.addBuilding(door2, new THREE.Vector3(10, 1.5, 0));

let failures = 0;
const check = (label: string, cond: boolean) => {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failures++;
};

// Starts closed: collider enabled, angle 0, leaf at baseYaw.
bs.update(0.016, new THREE.Vector3(0, 1, 0));
check('starts closed: collider enabled', phys.isColliderEnabled(42));
check('starts closed: angle 0', Math.abs(door.angle) < 1e-4);
check(
  'starts closed: leaf rotation = baseYaw',
  Math.abs(door.leaf.rotation.y - door.baseYaw) < 1e-4,
);

// Toggle open: target = maxOpen; collider must disable once past threshold.
bs.toggleDoor(door);
check('toggled: open=true', door.open === true);
check('toggled: target = maxOpen', Math.abs(door.targetAngle - door.maxOpen) < 1e-4);

// Simulate ~0.5s of updates; door should ease toward maxOpen and collider disable.
for (let i = 0; i < 30; i++) bs.update(0.016, new THREE.Vector3(0, 1, 0));
check('after 0.5s: angle > 0.45*maxOpen', door.angle > door.maxOpen * 0.45);
check('after 0.5s: collider disabled (open)', !phys.isColliderEnabled(42));
check(
  'after 0.5s: leaf swings outward (baseYaw - angle)',
  door.leaf.rotation.y < door.baseYaw - 0.5,
);
check('after 0.5s: colliderOpen flag true', door.colliderOpen === true);

// Let it reach full open.
for (let i = 0; i < 60; i++) bs.update(0.016, new THREE.Vector3(0, 1, 0));
check('settled open: angle ~ maxOpen', Math.abs(door.angle - door.maxOpen) < 1e-3);
check('settled open: collider still disabled', !phys.isColliderEnabled(42));

// Toggle closed: collider re-enables once angle falls below close threshold.
bs.toggleDoor(door);
check('toggled closed: open=false', door.open === false);
for (let i = 0; i < 30; i++) bs.update(0.016, new THREE.Vector3(0, 1, 0));
check('closing: angle < closeThresh', door.angle < door.maxOpen * 0.2);
check('closing: collider re-enabled', phys.isColliderEnabled(42));
check('closing: colliderOpen flag false', door.colliderOpen === false);

// Settle fully closed.
for (let i = 0; i < 60; i++) bs.update(0.016, new THREE.Vector3(0, 1, 0));
check('settled closed: angle ~ 0', Math.abs(door.angle) < 1e-3);
check(
  'settled closed: leaf rotation ~ baseYaw',
  Math.abs(door.leaf.rotation.y - door.baseYaw) < 1e-3,
);

// Light pool reassignment: nearest building gets the brightest light.
const light0 = (bs as any).lights[0];
const light1 = (bs as any).lights[1];
bs.update(0.016, new THREE.Vector3(0, 1.5, 0));
check('nearest light bright (46)', Math.abs(light0.intensity - 46) < 1e-3);
check('second light is fill (< 46)', light1.intensity > 0 && light1.intensity < 46);
check(
  'nearest light positioned at lamp',
  light0.position.distanceTo(new THREE.Vector3(0, 1.5, 0)) < 1e-3,
);

// Lights hidden when no player position.
bs.update(0.016, null);
check('lights hidden without player', light0.visible === false && light1.visible === false);

console.log(failures === 0 ? '\nAll door checks passed.' : `\n${failures} door checks FAILED.`);
process.exit(failures === 0 ? 0 : 1);
