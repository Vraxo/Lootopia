import * as THREE from 'three';
import { addCylinder } from '../../../engine/world/collider';
import type { Collider } from '../../physics';
import { createRng, terrainHeightAt } from '../terrainHeight';
import { MeshKit, place } from '../surface/meshKit';
import { structureMaterials } from '../structures/cottage';

/** Hand-rolled snowman: lumpy snow, forked twig arms, knitted scarf and a battered top hat. */
export function buildSnowman(group: THREE.Group, colliders: Collider[], x: number, z: number) {
  const kit = new MeshKit();
  const rng = createRng(1212);
  const root = place(x, terrainHeightAt(x, z), z, 0, 0.7, 0);
  const ball = (y: number, r: number, squash: number, seed: number) => {
    kit.sheet(
      'snow',
      22,
      14,
      (i, j) => {
        const a = -(i / 22) * Math.PI * 2;
        const e = Math.PI / 2 - (j / 14) * Math.PI;
        const n =
          1 +
          0.035 * Math.sin(a * 3 + seed) * Math.cos(e * 2) +
          0.02 * Math.sin(a * 7 + e * 5 + seed * 2);
        return new THREE.Vector3(
          Math.cos(a) * Math.cos(e) * r * n,
          y + Math.sin(e) * r * squash * n,
          Math.sin(a) * Math.cos(e) * r * n,
        );
      },
      root,
      0.8,
    );
  };
  ball(0.44, 0.58, 0.9, 1);
  ball(1.12, 0.42, 0.92, 4);
  ball(1.64, 0.29, 0.98, 7);
  // Scarf: overlapping woollen links and two hanging tails
  const wool = new THREE.Color(0xc43a34);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    kit.box(
      'paint',
      0.135,
      0.1,
      0.075,
      place(
        Math.sin(a) * 0.285,
        1.42 + Math.sin(a * 2) * 0.012,
        Math.cos(a) * 0.285,
        0.18,
        a,
        0,
        root,
      ),
      { bevel: 0.026, tile: 2, color: wool.clone().multiplyScalar(i % 2 ? 1 : 0.84) },
    );
  }
  for (const [dx, tilt, len] of [
    [0.16, -0.2, 0.42],
    [0.27, -0.34, 0.32],
  ] as const) {
    kit.box('paint', 0.12, len, 0.045, place(dx, 1.36 - len / 2, 0.36, -0.22, 0.4, tilt, root), {
      bevel: 0.016,
      tile: 2,
      color: wool,
    });
  }
  // Hat with a slouch
  const hat = place(0.01, 1.87, -0.01, -0.1, 0, 0.12, root);
  const felt = new THREE.Color(0.95, 0.95, 1.1);
  kit.log('metal', 0.37, 0.36, 0.035, hat, rng, {
    sides: 20,
    rings: 1,
    rough: 0.012,
    bow: 0,
    dome: 0,
    color: felt,
  });
  kit.log('metal', 0.215, 0.235, 0.36, place(0, 0.03, 0, 0, 0, 0, hat), rng, {
    sides: 18,
    rings: 3,
    rough: 0.02,
    bow: 0.02,
    dome: 0.12,
    color: felt,
  });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    kit.box(
      'paint',
      0.105,
      0.075,
      0.02,
      place(Math.sin(a) * 0.222, 0.075, Math.cos(a) * 0.222, 0, a, 0, hat),
      { bevel: 0.006, color: wool },
    );
  }
  // Carrot, coal and twigs
  kit.log('paint', 0.05, 0.012, 0.34, place(0, 1.63, 0.26, Math.PI / 2 + 0.1, 0, 0, root), rng, {
    sides: 9,
    rings: 5,
    rough: 0.09,
    bow: 0.05,
    color: new THREE.Color(0xe0701c),
  });
  const coal = (px: number, py: number, pz: number, r: number) =>
    kit.log('metal', r, r * 0.8, r * 1.2, place(px, py, pz, Math.PI / 2, rng() * 3, 0, root), rng, {
      sides: 6,
      rings: 1,
      rough: 0.2,
      bow: 0,
      dome: 0.6,
      color: new THREE.Color(0.35, 0.35, 0.4),
    });
  coal(-0.1, 1.74, 0.245, 0.036);
  coal(0.1, 1.74, 0.245, 0.034);
  for (let i = 0; i < 5; i++)
    coal(-0.12 + i * 0.06, 1.54 - Math.cos((i - 2) * 0.55) * 0.05, 0.255, 0.018);
  coal(0, 1.24, 0.4, 0.034);
  coal(0.01, 1.06, 0.405, 0.036);
  for (const s of [-1, 1]) {
    const arm = place(s * 0.36, 1.18, 0.02, 0.25, 0, s * -1.0, root);
    kit.log('wood', 0.026, 0.014, 0.74, arm, rng, { sides: 6, rings: 5, rough: 0.2, bow: 0.07 });
    kit.log('wood', 0.014, 0.006, 0.24, place(0, 0.52, 0, 0.5, 0, 0.5, arm), rng, {
      sides: 5,
      rings: 2,
      bow: 0.05,
    });
    kit.log('wood', 0.013, 0.005, 0.2, place(0, 0.62, 0, -0.5, 0, -0.4, arm), rng, {
      sides: 5,
      rings: 2,
      bow: 0.05,
    });
  }
  kit.build(group, structureMaterials(), 'snowman');
  addCylinder(colliders, x, z, 0.62, 0, 2.2);
}
