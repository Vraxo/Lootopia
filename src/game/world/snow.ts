import * as THREE from 'three';
import { addCylinder } from '../../engine/world/collider';
import type { Collider } from '../physics';
import type { Door } from './structures/buildings';
import { fitHullCollider } from './colliderFit';
import { makeWorldLabel } from './poi';
import { buildSnowman } from './snow/snowman';
import { createIceTexture, createSmokeTexture, createSnowflakeTexture } from './snow/snowTextures';
import { buildCottage, structureMaterials } from './structures/cottage';
import { MeshKit } from './surface/meshKit';
import { createRng, fbm2D, terrainHeightAt } from './terrainHeight';
import {
  buildSnowSpruces,
  createIceShard,
  createSnowRocks,
  type VegetationDirector,
} from './vegetation';

export interface SnowScene {
  update: (dt: number, elapsed: number) => void;
  doors: Door[];
  lamps: THREE.Vector3[];
}

const POND_RADIUS = 4.4;
const IDENTITY = new THREE.Matrix4();

/** Frosty Peaks: wind-packed drifts, a frozen pond, calved glacier ice and a snowed-in log cabin. */
export function makeSnowPOI(
  group: THREE.Group,
  colliders: Collider[],
  vegetation: VegetationDirector,
  cx: number,
  cz: number,
): SnowScene {
  const kit = new MeshKit();
  const rng = createRng(3636);
  const shade = new THREE.Color(0.94, 0.97, 1.0);

  // Wind-shaped drifts lie on the terrain and feather out to nothing at their edges
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.35;
    const r = 8.4 + (i % 3) * 2.2;
    const sx = 2.1 + (i % 3) * 0.8;
    const sy = 0.55 + (i % 2) * 0.25;
    const sz = 1.45 + (i % 4) * 0.35;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    kit.sheet(
      'snow',
      28,
      10,
      (u, v) => {
        const t = v / 10;
        const b = -(u / 28) * Math.PI * 2;
        const ragged = 1.25 + 0.16 * Math.sin(b * 3 + i) + 0.09 * Math.sin(b * 5 + i * 2.7);
        const lx = Math.cos(b) * t * sx * ragged;
        const lz = Math.sin(b) * t * sz * ragged;
        const wx = x + lx * cos + lz * sin;
        const wz = z - lx * sin + lz * cos;
        // Steep lee face, long windward tail
        const crest = Math.max(0, 1 - t * t) ** 1.35 * (1 + 0.28 * Math.cos(b + 0.6) * t);
        const ripple = 0.05 * Math.sin(lx * 4 + lz * 1.4 + i) * (1 - t) * t;
        return new THREE.Vector3(wx, terrainHeightAt(wx, wz) - 0.03 + (crest + ripple) * sy, wz);
      },
      IDENTITY,
      0.42,
      shade,
    );
    // Low terraces following the mound, each below autostep height, so walkers climb the
    // drift where it rises instead of stopping at a wall buried in its feathered edge.
    const long = Math.max(sx, sz);
    const short = Math.min(sx, sz);
    const [ux, uz] = sx > sz ? [cos, -sin] : [sin, cos];
    for (const t of [0.95, 0.75, 0.55, 0.3]) {
      for (const along of [-1, 0, 1]) {
        const shift = along * (long - short) * t;
        addCylinder(
          colliders,
          x + ux * shift,
          z + uz * shift,
          short * t,
          -0.3,
          terrainHeightAt(x, z) - 0.03 + sy * (1 - t * t) ** 1.35,
        );
      }
    }
  }

  // Pond: irregular ice sheet with a banked, lumpy snow shore
  const px = cx - 6.5;
  const pz = cz + 5.5;
  const shore = (b: number) =>
    POND_RADIUS * (0.96 + 0.07 * Math.sin(b * 2 + 1) + 0.05 * Math.sin(b * 5 + 0.4));
  const ice = new THREE.BufferGeometry();
  {
    const position = [px, 0.03, pz];
    const uv = [0.5, 0.5];
    const index: number[] = [];
    const n = 48;
    for (let i = 0; i < n; i++) {
      const b = (i / n) * Math.PI * 2;
      const r = shore(b) + 0.35;
      position.push(px + Math.cos(b) * r, 0.03, pz + Math.sin(b) * r);
      uv.push(0.5 + (Math.cos(b) * r) / 10.4, 0.5 + (Math.sin(b) * r) / 10.4);
      index.push(0, 1 + ((i + 1) % n), 1 + i);
    }
    ice.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    ice.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    ice.setIndex(index);
    ice.computeVertexNormals();
  }
  const pond = new THREE.Mesh(
    ice,
    new THREE.MeshStandardMaterial({
      map: createIceTexture(),
      roughness: 0.14,
      envMapIntensity: 1.3,
    }),
  );
  pond.receiveShadow = true;
  group.add(pond);
  kit.sheet(
    'snow',
    56,
    6,
    (u, v) => {
      const b = -(u / 56) * Math.PI * 2;
      const t = v / 6;
      const r = shore(b) - 0.1 + t * (1.5 + 0.4 * Math.sin(b * 3 + 2));
      const x = px + Math.cos(b) * r;
      const z = pz + Math.sin(b) * r;
      const bank = 0.2 + 0.11 * Math.sin(b * 4 + 0.7) + 0.05 * Math.sin(b * 9);
      return new THREE.Vector3(
        x,
        Math.max(0.0, terrainHeightAt(x, z)) +
          0.01 +
          Math.sin(Math.min(1, t * 1.15) * Math.PI) * bank * (1 - t * 0.35),
        z,
      );
    },
    IDENTITY,
    0.42,
    shade,
  );

  // Calved glacier ice: each block is a cluster of leaning shards under a snow cap
  const { geometries: shards, material: iceMat } = createIceShard();
  const glaciers = [
    { ox: 11.8, oz: -10.2, sx: 4.8, sy: 9.2, sz: 4.2, rot: -0.65 },
    { ox: 14.5, oz: -5.4, sx: 3.6, sy: 7.4, sz: 3.4, rot: -1.1 },
    { ox: 6.2, oz: -13.6, sx: 4.2, sy: 6.8, sz: 3.8, rot: -0.35 },
  ];
  for (const g of glaciers) {
    const gx = cx + g.ox;
    const gz = cz + g.oz;
    const gy = terrainHeightAt(gx, gz);
    const reach = Math.max(g.sx, g.sz) * 0.72;
    for (let i = 0; i < 6; i++) {
      const main = i === 0;
      const a = g.rot + i * 1.26 + rng() * 0.4;
      const d = main ? 0 : reach * (0.45 + rng() * 0.3);
      const h = main ? g.sy * 0.98 : g.sy * (0.34 + rng() * 0.4);
      const wide = main ? reach * 0.92 : reach * (0.42 + rng() * 0.24);
      const shard = new THREE.Mesh(shards[i % shards.length], iceMat);
      shard.position.set(gx + Math.cos(a) * d, gy + h * 0.36, gz + Math.sin(a) * d);
      shard.scale.set(wide, h * 0.62, wide * (0.8 + rng() * 0.3));
      shard.rotation.set(Math.sin(a) * (main ? 0.04 : 0.2), a, -Math.cos(a) * (main ? 0.04 : 0.2));
      shard.castShadow = true;
      shard.receiveShadow = true;
      group.add(shard);
      // One collider per shard, so the gaps between the outer shards stay open.
      shard.updateMatrix();
      colliders.push(fitHullCollider(shard.geometry, shard.matrix));
    }
  }

  const { geometry: rockGeometry, material: rockMaterial } = createSnowRocks();
  for (let i = 0; i < 6; i++) {
    const radius = 0.75 + (i % 3) * 0.42;
    const a = i * 1.13 + 0.7;
    const x = cx + Math.cos(a) * (6.2 + (i % 4) * 2.1);
    const z = cz + Math.sin(a) * (6.2 + (i % 4) * 2.1);
    if (Math.hypot(x - px, z - pz) < POND_RADIUS + 0.4) continue;
    const rock = new THREE.Mesh(rockGeometry, rockMaterial);
    rock.position.set(x, terrainHeightAt(x, z) + radius * 0.2, z);
    rock.scale.setScalar(radius);
    rock.rotation.set(rng() * 0.3, a * 2, rng() * 0.3);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    rock.updateMatrix();
    colliders.push(fitHullCollider(rockGeometry, rock.matrix));
  }

  const spruceSpots: Array<readonly [number, number, number]> = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const r = 10.6 + (i % 4) * 1.6 + fbm2D(i * 3.1, 2.2, 2) * 1.2;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (glaciers.some((g) => Math.hypot(x - cx - g.ox, z - cz - g.oz) < 4.5)) continue;
    spruceSpots.push([x, z, 0.85 + (i % 3) * 0.3]);
  }
  buildSnowSpruces(group, colliders, vegetation, spruceSpots);

  const chimney = buildCottage(kit, colliders, {
    x: cx + 5,
    z: cz - 4,
    yaw: 0.5,
    w: 5.0,
    h: 2.7,
    d: 4.0,
    style: 'log',
    wall: new THREE.Color(0.72, 0.55, 0.4),
    trim: new THREE.Color(0xd9c7a4),
    door: new THREE.Color(0x7d3226),
    roof: new THREE.Color(0.8, 0.76, 0.7),
    seed: 515,
    snow: true,
  });
  group.add(chimney.door.leaf);
  const snowDoors: Door[] = [chimney.door];
  const snowLamps: THREE.Vector3[] = [chimney.lamp];
  buildSnowman(group, colliders, cx - 2.5, cz + 2.5);
  kit.build(group, structureMaterials(), 'frostyPeaks');

  const label = makeWorldLabel('FROSTY PEAKS');
  label.position.set(cx, 10.4, cz);
  group.add(label);

  const smokeTexture = createSmokeTexture();
  const smoke = Array.from({ length: 7 }, () => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: smokeTexture,
        color: 0xe8eef6,
        transparent: true,
        depthWrite: false,
        fog: true,
      }),
    );
    group.add(sprite);
    return sprite;
  });

  const COUNT = 620;
  const positions = new Float32Array(COUNT * 3);
  const speeds = new Float32Array(COUNT);
  const phases = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = cx + (rng() - 0.5) * 34;
    positions[i * 3 + 1] = rng() * 14;
    positions[i * 3 + 2] = cz + (rng() - 0.5) * 34;
    speeds[i] = 0.75 + rng() * 1.15;
    phases[i] = rng() * Math.PI * 2;
  }
  const flakes = new THREE.BufferGeometry();
  const flakePositions = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  flakes.setAttribute('position', flakePositions);
  const snowPoints = new THREE.Points(
    flakes,
    new THREE.PointsMaterial({
      map: createSnowflakeTexture(),
      color: 0xf4faff,
      size: 0.16,
      transparent: true,
      opacity: 0.85,
      alphaTest: 0.02,
      depthWrite: false,
    }),
  );
  snowPoints.frustumCulled = false;
  group.add(snowPoints);

  return {
    update(dt: number, elapsed: number) {
      for (let i = 0; i < COUNT; i++) {
        const p = phases[i];
        positions[i * 3 + 1] -= speeds[i] * dt;
        positions[i * 3] += Math.sin(elapsed * 1.1 + p) * dt * 0.45;
        positions[i * 3 + 2] += Math.cos(elapsed * 0.9 + p) * dt * 0.25;
        if (positions[i * 3 + 1] < 0) positions[i * 3 + 1] += 14;
        if (positions[i * 3] < cx - 17) positions[i * 3] += 34;
        else if (positions[i * 3] > cx + 17) positions[i * 3] -= 34;
      }
      flakePositions.needsUpdate = true;
      smoke.forEach((sprite, i) => {
        const age = (elapsed * 0.16 + i / smoke.length) % 1;
        sprite.position.set(
          chimney.smoke.x + age * 1.9 + Math.sin(elapsed * 0.6 + i * 1.7) * 0.16 * age,
          chimney.smoke.y + 0.1 + age * 3.4,
          chimney.smoke.z + age * 0.8,
        );
        sprite.scale.setScalar(0.5 + age * 2.1);
        sprite.material.opacity = Math.min(1, age * 6) * (1 - age) * 0.62;
        sprite.material.rotation = i * 1.3 + elapsed * 0.05;
      });
    },
    doors: snowDoors,
    lamps: snowLamps,
  };
}
