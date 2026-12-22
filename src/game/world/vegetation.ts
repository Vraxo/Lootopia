import * as THREE from 'three';
import type { Collider } from '../physics';
import { terrainHeightAt } from './terrainHeight';

/** Scatter ~130 pines across the island (same placement loop as before). */
export function scatterPines(group: THREE.Group, colliders: Collider[]) {
  for (let i = 0; i < 130; i++) {
    const x = (Math.random() - 0.5) * 145,
      z = (Math.random() - 0.5) * 145;
    if (Math.hypot(x, z) < 11) continue;
    const scale = 0.6 + Math.random() * 1.15;
    makePine(group, colliders, x, z, scale);
  }
}

/** Scatter boulders across the island. */
export function scatterRocks(group: THREE.Group, colliders: Collider[]) {
  for (let i = 0; i < 35; i++) {
    const x = (Math.random() - 0.5) * 140,
      z = (Math.random() - 0.5) * 140;
    if (Math.hypot(x, z) < 12) continue;
    const rockR = 0.7 + Math.random() * 1.5;
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(rockR, 0),
      new THREE.MeshStandardMaterial({ color: 0x9c8f7a, roughness: 1 }),
    );
    const groundY = terrainHeightAt(x, z);
    rock.position.set(x, groundY + 0.45, z);
    rock.scale.y = 0.6;
    colliders.push({
      kind: 'cylinder',
      x,
      z,
      r: rockR * 0.95,
      minY: groundY,
      maxY: groundY + 0.45 + rockR * 0.6,
    });
    rock.castShadow = true;
    group.add(rock);
  }
}

export function makePine(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  s: number,
) {
  const groundY = terrainHeightAt(x, z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * s, 0.28 * s, 2.2 * s, 6),
    new THREE.MeshStandardMaterial({ color: 0x7d5636, roughness: 1 }),
  );
  trunk.position.set(x, groundY + 1.1 * s, z);
  trunk.castShadow = true;
  group.add(trunk);
  const greens = [0x2e7f45, 0x3f9c57, 0x256e3a];
  for (let j = 0; j < 3; j++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry((1.35 - j * 0.22) * s, (2.5 - j * 0.12) * s, 7),
      new THREE.MeshStandardMaterial({
        // Positive modulo: JS % can go negative for x+z < 0, which used
        // to pick an undefined (white) color for some trees.
        color: greens[(((j + Math.floor(x + z)) % 3) + 3) % 3],
        roughness: 0.95,
      }),
    );
    cone.position.set(x, groundY + (2 + j * 0.8) * s, z);
    cone.castShadow = true;
    group.add(cone);
  }
  colliders.push(
    { kind: 'cylinder', x, z, r: 0.3 * s, minY: groundY, maxY: groundY + 2.2 * s },
    {
      kind: 'cylinder',
      x,
      z,
      r: 1.25 * s,
      minY: groundY + 1.9 * s,
      maxY: groundY + 4.8 * s,
    },
  );
}

export function makeSnowPine(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  s: number,
) {
  const groundY = terrainHeightAt(x, z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * s, 0.28 * s, 2.2 * s, 6),
    new THREE.MeshStandardMaterial({ color: 0x6e4a2e, roughness: 1 }),
  );
  trunk.position.set(x, groundY + 1.1 * s, z);
  trunk.castShadow = true;
  group.add(trunk);
  const greens = [0x1f6b3a, 0x2a7d46, 0x1a5c31];
  for (let j = 0; j < 3; j++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry((1.35 - j * 0.22) * s, (2.5 - j * 0.12) * s, 7),
      new THREE.MeshStandardMaterial({ color: greens[j], roughness: 0.95 }),
    );
    cone.position.set(x, groundY + (2 + j * 0.8) * s, z);
    cone.castShadow = true;
    group.add(cone);
  }
  colliders.push(
    { kind: 'cylinder', x, z, r: 0.3 * s, minY: groundY, maxY: groundY + 2.2 * s },
    {
      kind: 'cylinder',
      x,
      z,
      r: 1.15 * s,
      minY: groundY + 1.9 * s,
      maxY: groundY + 4.8 * s,
    },
  );
  // Snow cap matched to the top tier's slope
  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(0.6 * s, 1.5 * s, 7),
    new THREE.MeshStandardMaterial({ color: 0xf4fafe, roughness: 0.95 }),
  );
  cap.position.set(x, groundY + 4.15 * s, z);
  cap.castShadow = true;
  group.add(cap);
}

/** Falling snow drift over the Frosty Peaks clearing. */
