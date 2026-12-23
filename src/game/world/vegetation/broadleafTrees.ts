import * as THREE from 'three';
import type { Collider } from '../../physics';
import {
  createRng,
  nearestPoiDistance,
  ROAD_WIDTH,
  roadDistance,
  snowFactor,
  terrainHeightAt,
  trailDistance,
} from '../terrainHeight';
import { createBarkTexture, createBirchBarkTexture, createLeafClusterTexture } from '../textures';
import { makePine } from './pines';

/** Sculpted flared broadleaf tree trunk with subtle root buttresses & natural curve. */
function createBroadleafTrunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.16, 0.42, 3.8, 9, 6);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i) + 1.9;
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / 3.8));
    const rootFlare = Math.pow(1 - t, 3) * 0.45;
    const ang = Math.atan2(z, x);
    const rootLobe = 1 + rootFlare * (0.65 + 0.35 * Math.cos(ang * 4));
    x = x * rootLobe + Math.sin(t * 2.2) * 0.16;
    z = z * rootLobe + Math.cos(t * 1.9) * 0.09;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Slender gracefully swaying trunk for white-barked Chapter 4 birch trees. */
function createBirchTrunkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.085, 0.21, 5.2, 8, 7);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i) + 2.6;
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / 5.2));
    const rootFlare = Math.pow(1 - t, 3) * 0.32;
    x = x * (1 + rootFlare) + Math.sin(t * 2.8) * 0.22;
    z = z * (1 + rootFlare) + Math.cos(t * 2.2) * 0.12;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an alpha-cutout leaf-card canopy cluster with outward spherical bent normals
 * so light wraps seamlessly across the foliage and sky peeks naturally between leaves.
 */
function createLeafCardCanopyGeometry(
  cardCount: number,
  radiusX: number,
  radiusY: number,
  cardSize: number,
  darkHex: number,
  midHex: number,
  sunHex: number,
  seed: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rng = createRng(seed);
  const darkCol = new THREE.Color(darkHex);
  const midCol = new THREE.Color(midHex);
  const sunCol = new THREE.Color(sunHex);
  const tmp = new THREE.Color();
  const dummy = new THREE.Object3D();
  const v = new THREE.Vector3();

  for (let i = 0; i < cardCount; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / cardCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const rad = 0.45 + rng() * 0.58;
    const cx = Math.sin(phi) * Math.cos(theta) * rad * radiusX;
    const cy = Math.cos(phi) * rad * radiusY;
    const cz = Math.sin(phi) * Math.sin(theta) * rad * radiusX;

    dummy.position.set(cx, cy, cz);
    dummy.lookAt(cx * 2, cy * 2.2, cz * 2);
    dummy.rotateZ(rng() * Math.PI * 2);
    dummy.rotateX((rng() - 0.5) * 0.45);
    dummy.updateMatrix();

    const s = cardSize * (0.82 + rng() * 0.36);
    const baseIdx = positions.length / 3;
    const corners: Array<[number, number, number, number]> = [
      [-s, -s, 0, 0],
      [s, -s, 1, 0],
      [-s, s, 0, 1],
      [s, s, 1, 1],
    ];
    for (const [lx, ly, u, uvY] of corners) {
      v.set(lx, ly, 0).applyMatrix4(dummy.matrix);
      positions.push(v.x, v.y, v.z);
      const len = Math.hypot(v.x, v.y + radiusY * 0.35, v.z) || 1;
      normals.push(v.x / len, (v.y + radiusY * 0.35) / len, v.z / len);
      uvs.push(u, uvY);

      const h = Math.max(0, Math.min(1, (v.y + radiusY * 1.1) / (radiusY * 2.2)));
      if (h < 0.48) tmp.copy(darkCol).lerp(midCol, h / 0.48);
      else tmp.copy(midCol).lerp(sunCol, (h - 0.48) / 0.52);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx + 1, baseIdx + 3, baseIdx + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/** Scatter lush alpha-cutout oak trees, slender white birch trees, and sculpted pines. */
export function scatterPines(group: THREE.Group, colliders: Collider[]) {
  const rng = createRng(10421);
  const leafTex = createLeafClusterTexture();

  const oakTrunkMat = new THREE.MeshStandardMaterial({
    map: createBarkTexture(),
    color: 0xd0a884,
    roughness: 0.94,
  });
  const birchTrunkMat = new THREE.MeshStandardMaterial({
    map: createBirchBarkTexture(),
    color: 0xf7f3ea,
    roughness: 0.86,
  });
  const branchMat = new THREE.MeshStandardMaterial({
    color: 0x7c5a3d,
    roughness: 0.95,
  });
  const birchBranchMat = new THREE.MeshStandardMaterial({
    color: 0xe3ddd0,
    roughness: 0.9,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    map: leafTex,
    alphaTest: 0.42,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  canopyMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
    );
  };

  const oakTrunks: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const oakCanopies: Array<{
    x: number;
    y: number;
    z: number;
    s: number;
    rot: number;
    col: number;
  }> = [];
  const birchTrunks: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const birchCanopies: Array<{
    x: number;
    y: number;
    z: number;
    s: number;
    rot: number;
    col: number;
  }> = [];
  const oakBranches: Array<{
    x: number;
    y: number;
    z: number;
    len: number;
    tiltX: number;
    tiltZ: number;
    rot: number;
    s: number;
  }> = [];
  const birchBranches: typeof oakBranches = [];

  const oakTints = [0xffffff, 0xe8f3c6, 0xd4ebbc, 0xf2f6cf];
  const birchTints = [0xffffff, 0xf4f8c6, 0xe2f0be];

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

    const scale = 0.78 + rng() * 0.72;
    const groundY = terrainHeightAt(x, z);
    const rot = rng() * Math.PI * 2;
    const pick = rng();

    if (pick < 0.54) {
      oakTrunks.push({ x, y: groundY - 0.14, z, s: scale, rot });
      oakCanopies.push({
        x,
        y: groundY + 4.35 * scale,
        z,
        s: scale,
        rot,
        col: oakTints[Math.floor(rng() * oakTints.length)],
      });
      for (let b = 0; b < 3; b++) {
        const ba = rot + (b / 3) * Math.PI * 2 + (rng() - 0.5) * 0.5;
        oakBranches.push({
          x: x + Math.cos(ba) * 0.35 * scale,
          y: groundY + (2.75 + b * 0.25) * scale,
          z: z + Math.sin(ba) * 0.35 * scale,
          len: (1.55 + rng() * 0.55) * scale,
          tiltX: Math.sin(ba) * 0.72,
          tiltZ: -Math.cos(ba) * 0.72,
          rot: ba,
          s: scale,
        });
      }
      colliders.push(
        { kind: 'cylinder', x, z, r: 0.42 * scale, minY: groundY, maxY: groundY + 3.4 * scale },
        {
          kind: 'cylinder',
          x,
          z,
          r: 2.1 * scale,
          minY: groundY + 2.8 * scale,
          maxY: groundY + 6.0 * scale,
        },
      );
    } else if (pick < 0.85) {
      birchTrunks.push({ x, y: groundY - 0.1, z, s: scale, rot });
      birchCanopies.push({
        x,
        y: groundY + 5.35 * scale,
        z,
        s: scale,
        rot,
        col: birchTints[Math.floor(rng() * birchTints.length)],
      });
      for (let b = 0; b < 3; b++) {
        const ba = rot + (b / 3) * Math.PI * 2 + (rng() - 0.5) * 0.5;
        birchBranches.push({
          x: x + Math.cos(ba) * 0.22 * scale,
          y: groundY + (3.65 + b * 0.32) * scale,
          z: z + Math.sin(ba) * 0.22 * scale,
          len: (1.35 + rng() * 0.45) * scale,
          tiltX: Math.sin(ba) * 0.62,
          tiltZ: -Math.cos(ba) * 0.62,
          rot: ba,
          s: scale,
        });
      }
      colliders.push(
        { kind: 'cylinder', x, z, r: 0.25 * scale, minY: groundY, maxY: groundY + 4.4 * scale },
        {
          kind: 'cylinder',
          x,
          z,
          r: 1.5 * scale,
          minY: groundY + 4.0 * scale,
          maxY: groundY + 6.8 * scale,
        },
      );
    } else {
      makePine(group, colliders, x, z, scale);
    }
  }

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();
  const branchGeo = new THREE.CylinderGeometry(0.045, 0.11, 1.0, 6);
  branchGeo.translate(0, 0.5, 0);

  const addBranches = (list: typeof oakBranches, mat: THREE.Material, name: string) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(branchGeo, mat, list.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = name;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(b.tiltX, b.rot, b.tiltZ);
      dummy.scale.set(b.s, b.len, b.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  };

  if (oakTrunks.length > 0) {
    const inst = new THREE.InstancedMesh(
      createBroadleafTrunkGeometry(),
      oakTrunkMat,
      oakTrunks.length,
    );
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'oakTrunks';
    for (let i = 0; i < oakTrunks.length; i++) {
      const t = oakTrunks[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }
  addBranches(oakBranches, branchMat, 'oakBranches');

  if (oakCanopies.length > 0) {
    const oakGeo = createLeafCardCanopyGeometry(
      34,
      2.35,
      1.8,
      1.28,
      0x295922,
      0x4f8e32,
      0x99cc4b,
      211,
    );
    const inst = new THREE.InstancedMesh(oakGeo, canopyMat, oakCanopies.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'oakCanopies';
    for (let i = 0; i < oakCanopies.length; i++) {
      const c = oakCanopies[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rot, 0);
      dummy.scale.setScalar(c.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(c.col);
      inst.setColorAt(i, cTmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  if (birchTrunks.length > 0) {
    const inst = new THREE.InstancedMesh(
      createBirchTrunkGeometry(),
      birchTrunkMat,
      birchTrunks.length,
    );
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'birchTrunks';
    for (let i = 0; i < birchTrunks.length; i++) {
      const t = birchTrunks[i];
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }
  addBranches(birchBranches, birchBranchMat, 'birchBranches');

  if (birchCanopies.length > 0) {
    const birchGeo = createLeafCardCanopyGeometry(
      24,
      1.7,
      1.45,
      1.06,
      0x416c24,
      0x76a839,
      0xc6de55,
      733,
    );
    const inst = new THREE.InstancedMesh(birchGeo, canopyMat, birchCanopies.length);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.name = 'birchCanopies';
    for (let i = 0; i < birchCanopies.length; i++) {
      const c = birchCanopies[i];
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.rot, 0);
      dummy.scale.setScalar(c.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(c.col);
      inst.setColorAt(i, cTmp);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }
}
