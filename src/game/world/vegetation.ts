import * as THREE from 'three';
import type { Collider } from '../physics';
import {
  createRng,
  meadowGrassFactor,
  nearestPoiDistance,
  ROAD_WIDTH,
  roadDistance,
  snowFactor,
  terrainHeightAt,
  trailDistance,
} from './terrainHeight';
import { createBarkTexture, createRockTexture } from './textures';

/** Sculpted flared broadleaf tree trunk with subtle root buttresses & slight curve. */
function createBroadleafTrunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.18, 0.44, 3.6, 8, 5);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i) + 1.8; // origin at base
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / 3.6));
    // Flare base roots strongly near y=0
    const rootFlare = Math.pow(1 - t, 3) * 0.42;
    const ang = Math.atan2(z, x);
    const rootLobe = 1 + rootFlare * (0.65 + 0.35 * Math.cos(ang * 4));
    x = x * rootLobe + Math.sin(t * 2.1) * 0.14;
    z = z * rootLobe + Math.cos(t * 1.8) * 0.08;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Organic rounded canopy puff with Fortnite Chapter 4 sunlit-top -> deep-emerald-bottom gradient. */
function createCanopyPuffGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const deepCol = new THREE.Color(0x164e2a);
  const midCol = new THREE.Color(0x2d8d3b);
  const sunCol = new THREE.Color(0x74cb3e);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const bump = 0.88 + 0.17 * Math.sin(x * 3.7 + y * 2.9) * Math.cos(z * 3.3 - x * 1.8);
    x *= bump * 1.15;
    y *= bump * 0.86;
    z *= bump * 1.12;
    pos.setXYZ(i, x, y, z);

    const h = Math.max(0, Math.min(1, (y + 0.82) / 1.65));
    if (h < 0.48) tmp.copy(deepCol).lerp(midCol, h / 0.48);
    else tmp.copy(midCol).lerp(sunCol, (h - 0.48) / 0.52);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Soft sculpted boulder with subtle facets and moss/grass capping on upward faces. */
function createSculptedRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n =
      0.86 +
      0.16 * Math.sin(x * 2.8 + z * 2.1) +
      0.09 * Math.cos(y * 4.1 - x * 2.3) +
      0.06 * Math.sin(z * 5.2 + y * 3.7);
    x *= n * 1.12;
    y *= n * 0.68;
    z *= n * 0.98;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const rockShade = new THREE.Color(0x9b9992);
  const rockDark = new THREE.Color(0x6c6e70);
  const mossTop = new THREE.Color(0x6aa340);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const y = pos.getY(i);
    const sideT = Math.max(0, Math.min(1, (y + 0.65) / 1.3));
    tmp.copy(rockDark).lerp(rockShade, sideT);
    const moss = Math.max(0, Math.min(1, (ny - 0.62) / 0.28));
    tmp.lerp(mossTop, moss * 0.55);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Scatter lush Chapter 4 broadleaf trees & sculpted pines across the island. */
export function scatterPines(group: THREE.Group, colliders: Collider[]) {
  const rng = createRng(10421);
  const barkTex = createBarkTexture();
  const trunkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    color: 0xc29876,
    roughness: 0.94,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    metalness: 0.0,
  });

  const broadleafTrunks: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const canopyPuffs: Array<{
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rot: number;
    col: number;
  }> = [];
  const puffTints = [0xffffff, 0xe8f9c8, 0xd1f2b8, 0xf2fad2, 0xc3e8b0];

  const aoDiscGeo = new THREE.CircleGeometry(1, 16);
  aoDiscGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({
    color: 0x0b260f,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const aoMatrices: Array<{ x: number; y: number; z: number; r: number }> = [];

  for (let i = 0; i < 165; i++) {
    const x = (rng() - 0.5) * 144;
    const z = (rng() - 0.5) * 144;
    if (Math.hypot(x, z) < 11.5) continue;
    // Keep a scenic sky-framing sightline corridor straight ahead of spawn (+Z)
    if (z > 0 && z < 34 && Math.abs(x) < 5.5) continue;
    if (Math.hypot(x, z) > 74) continue;
    if (snowFactor(x, z) > 0.25) continue;
    if (nearestPoiDistance(x, z) < 12.2) continue;
    if (roadDistance(x, z) < ROAD_WIDTH * 0.85 + 1.4) continue;
    if (trailDistance(x, z) < 2.8) continue;

    const scale = 0.72 + rng() * 0.78;
    const groundY = terrainHeightAt(x, z);
    const rot = rng() * Math.PI * 2;

    if (rng() < 0.74) {
      // Iconic Fortnite Chapter 4 lush broadleaf oak/maple tree
      broadleafTrunks.push({ x, y: groundY - 0.12, z, s: scale, rot });
      const crownY = groundY + 3.25 * scale;
      const puffCount = 5;
      for (let p = 0; p < puffCount; p++) {
        const pa = rot + (p / (puffCount - 1)) * Math.PI * 2 + (rng() - 0.5) * 0.4;
        const isTop = p === puffCount - 1;
        const pr = isTop ? 0.0 : (0.95 + rng() * 0.55) * scale;
        const px = x + Math.cos(pa) * pr;
        const pz = z + Math.sin(pa) * pr;
        const py = crownY + (isTop ? 1.15 * scale : (rng() - 0.2) * 0.65 * scale);
        const ps = (isTop ? 1.55 : 1.15 + rng() * 0.48) * scale;
        canopyPuffs.push({
          x: px,
          y: py,
          z: pz,
          sx: ps * (0.95 + rng() * 0.2),
          sy: ps * (0.72 + rng() * 0.18),
          sz: ps * (0.95 + rng() * 0.2),
          rot: rng() * Math.PI * 2,
          col: puffTints[Math.floor(rng() * puffTints.length)],
        });
      }
      aoMatrices.push({ x, y: groundY + 0.03, z, r: 2.8 * scale });
      colliders.push(
        { kind: 'cylinder', x, z, r: 0.42 * scale, minY: groundY, maxY: groundY + 3.4 * scale },
        {
          kind: 'cylinder',
          x,
          z,
          r: 2.0 * scale,
          minY: groundY + 2.7 * scale,
          maxY: groundY + 5.9 * scale,
        },
      );
    } else {
      // Sculpted pine for classic Lootopia silhouette diversity
      makePine(group, colliders, x, z, scale);
      aoMatrices.push({ x, y: groundY + 0.03, z, r: 1.9 * scale });
    }
  }

  // Batch broadleaf trunks in 1 draw call
  if (broadleafTrunks.length > 0) {
    const trunkGeo = createBroadleafTrunkGeometry();
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, broadleafTrunks.length);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;
    trunkInst.name = 'broadleafTrunks';
    const dummy = new THREE.Object3D();
    for (let i = 0; i < broadleafTrunks.length; i++) {
      const t = broadleafTrunks[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    group.add(trunkInst);
  }

  // Batch lush canopy puffs in 1 draw call
  if (canopyPuffs.length > 0) {
    const puffGeo = createCanopyPuffGeometry();
    const puffInst = new THREE.InstancedMesh(puffGeo, canopyMat, canopyPuffs.length);
    puffInst.castShadow = true;
    puffInst.receiveShadow = true;
    puffInst.name = 'broadleafCanopies';
    const dummy = new THREE.Object3D();
    const cTmp = new THREE.Color();
    for (let i = 0; i < canopyPuffs.length; i++) {
      const p = canopyPuffs[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      puffInst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(p.col);
      puffInst.setColorAt(i, cTmp);
    }
    puffInst.instanceMatrix.needsUpdate = true;
    if (puffInst.instanceColor) puffInst.instanceColor.needsUpdate = true;
    group.add(puffInst);
  }

  // Grounded soft contact-AO shadows under every tree
  if (aoMatrices.length > 0) {
    const aoInst = new THREE.InstancedMesh(aoDiscGeo, aoMat, aoMatrices.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < aoMatrices.length; i++) {
      const a = aoMatrices[i];
      dummy.position.set(a.x, a.y, a.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(a.r, 1, a.r);
      dummy.updateMatrix();
      aoInst.setMatrixAt(i, dummy.matrix);
    }
    aoInst.instanceMatrix.needsUpdate = true;
    group.add(aoInst);
  }
}

/** Scatter smooth mossy sculpted boulders nestled naturally into slopes & roadsides. */
export function scatterRocks(group: THREE.Group, colliders: Collider[]) {
  const rng = createRng(88213);
  const rockGeo = createSculptedRockGeometry();
  const rockTex = createRockTexture();
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTex,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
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
      y: groundY + sy * 0.26,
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

export function makePine(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  s: number,
) {
  const groundY = terrainHeightAt(x, z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16 * s, 0.3 * s, 2.3 * s, 7),
    new THREE.MeshStandardMaterial({ color: 0x6f4a2e, roughness: 0.95 }),
  );
  trunk.position.set(x, groundY + 1.15 * s, z);
  trunk.castShadow = true;
  group.add(trunk);
  const greens = [0x1f6d3a, 0x2f8f47, 0x4ca949];
  for (let j = 0; j < 3; j++) {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry((1.48 - j * 0.25) * s, (2.6 - j * 0.15) * s, 9),
      new THREE.MeshStandardMaterial({
        color: greens[j],
        roughness: 0.88,
      }),
    );
    cone.position.set(x, groundY + (2.05 + j * 0.9) * s, z);
    cone.rotation.y = j * 0.7;
    cone.castShadow = true;
    cone.receiveShadow = true;
    group.add(cone);
  }
  colliders.push(
    { kind: 'cylinder', x, z, r: 0.32 * s, minY: groundY, maxY: groundY + 2.3 * s },
    {
      kind: 'cylinder',
      x,
      z,
      r: 1.25 * s,
      minY: groundY + 1.9 * s,
      maxY: groundY + 4.9 * s,
    },
  );
}

/**
 * Builds a drooping, fluted snow-laden spruce tier geometry with vertex-colored
 * alpine teal-spruce undersides, cool periwinkle snow shadows, and bright white snow tops.
 */
function createSnowPineTierGeometry(radius: number, height: number, branches: number) {
  const geo = new THREE.ConeGeometry(radius, height, branches * 2, 4, false);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (y + height / 2) / height)); // 0=rim, 1=apex
    const ang = Math.atan2(z, x);
    // Scalloped radial bough lobes drooping heavier at the tips
    const lobe = Math.cos(ang * branches);
    const flare = (1 - t) * (1 - t) * 0.28;
    const radialScale = 1 + (0.24 * lobe + flare) * (1 - t * 0.85);
    x *= radialScale;
    z *= radialScale;
    y -= (0.18 + 0.14 * Math.max(0, lobe)) * height * (1 - t) * (1 - t);
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const spruceDark = new THREE.Color(0x0f3b36);
  const spruceMid = new THREE.Color(0x1b5a4e);
  const snowShadow = new THREE.Color(0x8db6e4);
  const snowBright = new THREE.Color(0xf2f9ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (py + height / 2) / height));
    const ang = Math.atan2(pz, px);
    const lobe = Math.cos(ang * branches) * 0.5 + 0.5;
    // Heavy powdery snow settles strongly across upward faces, apexes, and outer bough crests
    const snowAmt = Math.max(0, Math.min(1, ny * 1.15 + t * 0.42 + lobe * 0.28 - 0.18));
    tmp.copy(spruceDark).lerp(spruceMid, t * 0.75 + lobe * 0.25);
    if (snowAmt > 0.25) {
      const st = Math.min(1, (snowAmt - 0.25) / 0.52);
      const snowCol = snowShadow.clone().lerp(snowBright, Math.min(1, st * 0.85 + ny * 0.3));
      tmp.lerp(snowCol, st);
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

const snowPineMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.86,
  metalness: 0.0,
});
const snowPineBarkMat = new THREE.MeshStandardMaterial({
  map: createBarkTexture(),
  color: 0x8f6b4e,
  roughness: 0.94,
});
const snowAoGeo = new THREE.CircleGeometry(1, 16);
snowAoGeo.rotateX(-Math.PI / 2);
const snowAoMat = new THREE.MeshBasicMaterial({
  color: 0x4b74a8,
  transparent: true,
  opacity: 0.22,
  depthWrite: false,
});

export function makeSnowPine(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  s: number,
) {
  const groundY = terrainHeightAt(x, z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14 * s, 0.34 * s, 2.4 * s, 8),
    snowPineBarkMat,
  );
  trunk.position.set(x, groundY + 1.15 * s, z);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // 4 lush snow-laden drooping alpine spruce tiers (zero flat party-hat cone!)
  const tiers = [
    { r: 1.72, h: 2.15, y: 1.65, b: 8, rot: 0.1 },
    { r: 1.42, h: 2.0, y: 2.55, b: 7, rot: 0.52 },
    { r: 1.08, h: 1.85, y: 3.45, b: 7, rot: 0.94 },
    { r: 0.72, h: 1.55, y: 4.3, b: 6, rot: 0.35 },
  ];
  for (const tier of tiers) {
    const mesh = new THREE.Mesh(
      createSnowPineTierGeometry(tier.r * s, tier.h * s, tier.b),
      snowPineMat,
    );
    mesh.position.set(x, groundY + tier.y * s, z);
    mesh.rotation.y = tier.rot + (x + z) * 0.1;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Soft cool periwinkle contact shadow anchoring the tree in the snow
  const ao = new THREE.Mesh(snowAoGeo, snowAoMat);
  ao.position.set(x, groundY + 0.032, z);
  ao.scale.setScalar(1.95 * s);
  group.add(ao);

  colliders.push(
    { kind: 'cylinder', x, z, r: 0.32 * s, minY: groundY, maxY: groundY + 2.2 * s },
    {
      kind: 'cylinder',
      x,
      z,
      r: 1.25 * s,
      minY: groundY + 1.8 * s,
      maxY: groundY + 5.1 * s,
    },
  );
}
