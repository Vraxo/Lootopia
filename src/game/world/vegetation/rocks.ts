import * as THREE from 'three';
import type { Collider } from '../../physics';
import {
  createRng,
  meadowGrassFactor,
  nearestPoiDistance,
  ROAD_WIDTH,
  roadDistance,
  snowFactor,
  terrainHeightAt,
  trailDistance,
} from '../terrainHeight';
import { createRockNormalTexture, createRockTexture } from '../textures';

/**
 * Warm pale weathered limestone boulder (bright neutral stone base with gentle sage-moss top
 * so shadows stay softly luminous).
 */
function createSculptedRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 3);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n =
      0.88 +
      0.14 * Math.sin(x * 2.8 + z * 2.1) +
      0.08 * Math.cos(y * 4.1 - x * 2.3) +
      0.05 * Math.sin(z * 5.2 + y * 3.7);
    x *= n * 1.14;
    y *= n * 0.68;
    z *= n * 0.98;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const rockLight = new THREE.Color(0xe6dfd3);
  const rockBase = new THREE.Color(0xc7bfb2);
  const mossTop = new THREE.Color(0x9cb36b);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const y = pos.getY(i);
    const sideT = Math.max(0, Math.min(1, (y + 0.65) / 1.3));
    tmp.copy(rockBase).lerp(rockLight, sideT);
    const moss = Math.max(0, Math.min(1, (ny - 0.64) / 0.28));
    tmp.lerp(mossTop, moss * 0.42);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Scatter warm weathered limestone boulders nestled naturally into slopes & roadsides. */
export function scatterRocks(group: THREE.Group, colliders: Collider[]) {
  const rng = createRng(88213);
  const rockGeo = createSculptedRockGeometry();
  const rockMat = new THREE.MeshStandardMaterial({
    map: createRockTexture(),
    normalMap: createRockNormalTexture(),
    normalScale: new THREE.Vector2(0.75, 0.75),
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
  });

  const rocks: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rot: number;
    tiltX: number;
    tiltZ: number;
  }> = [];

  for (let i = 0; i < 48; i++) {
    const x = (rng() - 0.5) * 138;
    const z = (rng() - 0.5) * 138;
    if (Math.hypot(x, z) < 12) continue;
    if (Math.hypot(x, z) > 74) continue;
    if (snowFactor(x, z) > 0.35) continue;
    if (nearestPoiDistance(x, z) < 12) continue;
    if (roadDistance(x, z) < ROAD_WIDTH * 0.72 + 1.2) continue;
    if (trailDistance(x, z) < 2.2) continue;
    if (meadowGrassFactor(x, z) < 0.2) continue;

    const rockR = 0.8 + rng() * 1.6;
    const groundY = terrainHeightAt(x, z);
    const sx = rockR * (0.9 + rng() * 0.35);
    const sy = rockR * (0.72 + rng() * 0.35);
    const sz = rockR * (0.85 + rng() * 0.35);
    rocks.push({
      x,
      y: groundY + sy * 0.28,
      z,
      sx,
      sy,
      sz,
      rot: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.22,
      tiltZ: (rng() - 0.5) * 0.22,
    });
    colliders.push({
      kind: 'cylinder',
      x,
      z,
      r: rockR * 0.98,
      minY: groundY,
      maxY: groundY + sy * 0.85,
    });
  }

  if (rocks.length > 0) {
    const inst = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'sculptedBoulders';
    const dummy = new THREE.Object3D();
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.tiltX, r.rot, r.tiltZ);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }
}
