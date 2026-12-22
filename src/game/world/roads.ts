import * as THREE from 'three';
import type { Collider } from '../physics';
import {
  getRoadSamples,
  POI_CENTERS,
  ROAD_WIDTH,
  snowFactor,
  terrainHeightAt,
  trailDistance,
} from './terrainHeight';
import { createRoadTexture, createTrailTexture, createWoodTexture } from './textures';

/** Builds the scenic curving asphalt loop road hugging the terrain surface. */
export function buildScenicRoad(group: THREE.Group) {
  const samples = getRoadSamples(240);
  const count = samples.length;
  const halfW = ROAD_WIDTH * 0.68; // includes gravel/dirt shoulder feathers
  const positions = new Float32Array((count + 1) * 2 * 3);
  const uvs = new Float32Array((count + 1) * 2 * 2);
  const indices: number[] = [];

  let arcLen = 0;
  for (let i = 0; i <= count; i++) {
    const idx = i % count;
    const prev = samples[(idx - 1 + count) % count];
    const curr = samples[idx];
    const next = samples[(idx + 1) % count];
    if (i > 0) arcLen += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);

    const tx = next[0] - prev[0];
    const tz = next[1] - prev[1];
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / tLen;
    const nz = tx / tLen;

    const lx = curr[0] - nx * halfW;
    const lz = curr[1] - nz * halfW;
    const rx = curr[0] + nx * halfW;
    const rz = curr[1] + nz * halfW;
    const ly = terrainHeightAt(lx, lz) + 0.055;
    const ry = terrainHeightAt(rx, rz) + 0.055;

    const vOff = i * 2 * 3;
    positions[vOff] = lx;
    positions[vOff + 1] = ly;
    positions[vOff + 2] = lz;
    positions[vOff + 3] = rx;
    positions[vOff + 4] = ry;
    positions[vOff + 5] = rz;

    const uOff = i * 2 * 2;
    const vCoord = arcLen / 10.5;
    uvs[uOff] = 0;
    uvs[uOff + 1] = vCoord;
    uvs[uOff + 2] = 1;
    uvs[uOff + 3] = vCoord;

    if (i < count) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const roadTex = createRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    transparent: true,
    depthWrite: true,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const roadMesh = new THREE.Mesh(geo, roadMat);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'scenicRoad';
  group.add(roadMesh);
}

/** Builds smooth terrain-hugging wooden post-and-rail split fences along outer road curves. */
export function buildRoadFences(group: THREE.Group, colliders: Collider[]) {
  const samples = getRoadSamples(240);
  const count = samples.length;
  const woodTex = createWoodTexture();
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    color: 0xd0a980,
    roughness: 0.92,
  });

  const posts: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  const rails: Array<{
    x: number;
    y: number;
    z: number;
    len: number;
    yaw: number;
    pitch: number;
  }> = [];

  // Place charming fence runs intermittently along scenic road sections
  const runs: Array<[number, number, number]> = [
    [12, 34, 1],
    [52, 74, 1],
    [98, 122, 1],
    [142, 166, 1],
    [188, 214, 1],
  ];
  const offset = ROAD_WIDTH * 0.72;
  const stepIdx = 4;

  for (const [startI, endI, side] of runs) {
    let prevPt: THREE.Vector3 | null = null;
    for (let i = startI; i <= endI; i += stepIdx) {
      const idx = i % count;
      const prev = samples[(idx - 1 + count) % count];
      const curr = samples[idx];
      const next = samples[(idx + 1) % count];
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const tLen = Math.hypot(tx, tz) || 1;
      const nx = -tz / tLen;
      const nz = tx / tLen;
      const fx = curr[0] + nx * offset * side;
      const fz = curr[1] + nz * offset * side;

      // Skip posts that clip trails, POIs, or snow pond
      if (trailDistance(fx, fz) < 2.2) {
        prevPt = null;
        continue;
      }
      if (snowFactor(fx, fz) > 0.3) {
        prevPt = null;
        continue;
      }
      const fy = terrainHeightAt(fx, fz);
      const yaw = Math.atan2(tx, tz);
      posts.push({ x: fx, y: fy, z: fz, yaw });

      const curPt = new THREE.Vector3(fx, fy, fz);
      if (prevPt) {
        const dx = curPt.x - prevPt.x;
        const dy = curPt.y - prevPt.y;
        const dz = curPt.z - prevPt.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 0.5 && segLen < 6.5) {
          const midX = (curPt.x + prevPt.x) * 0.5;
          const midY = (curPt.y + prevPt.y) * 0.5;
          const midZ = (curPt.z + prevPt.z) * 0.5;
          const segYaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(dy, segLen);
          rails.push({ x: midX, y: midY + 0.42, z: midZ, len: segLen + 0.14, yaw: segYaw, pitch });
          rails.push({ x: midX, y: midY + 0.86, z: midZ, len: segLen + 0.14, yaw: segYaw, pitch });
          colliders.push({
            kind: 'box',
            x: midX,
            z: midZ,
            halfX: 0.14,
            halfZ: segLen * 0.5,
            yaw: segYaw,
            minY: midY - 0.1,
            maxY: midY + 1.05,
          });
        }
      }
      prevPt = curPt;
    }
  }

  const dummy = new THREE.Object3D();
  if (posts.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.16, 1.18, 0.16);
    const postInst = new THREE.InstancedMesh(postGeo, woodMat, posts.length);
    postInst.castShadow = true;
    postInst.receiveShadow = true;
    postInst.name = 'fencePosts';
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      dummy.position.set(p.x, p.y + 0.52, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(i, dummy.matrix);
    }
    postInst.instanceMatrix.needsUpdate = true;
    group.add(postInst);
  }

  if (rails.length > 0) {
    const railGeo = new THREE.BoxGeometry(0.08, 0.12, 1.0);
    const railInst = new THREE.InstancedMesh(railGeo, woodMat, rails.length);
    railInst.castShadow = true;
    railInst.receiveShadow = true;
    railInst.name = 'fenceRails';
    for (let i = 0; i < rails.length; i++) {
      const r = rails[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.pitch, r.yaw, 0, 'YXZ');
      dummy.scale.set(1, 1, r.len);
      dummy.updateMatrix();
      railInst.setMatrixAt(i, dummy.matrix);
    }
    railInst.instanceMatrix.needsUpdate = true;
    group.add(railInst);
  }
}

/** Smooth terrain-hugging feathered dirt trails from center to each POI. */
export function buildDirtTrails(group: THREE.Group) {
  const trailTex = createTrailTexture();
  const trailMat = new THREE.MeshStandardMaterial({
    map: trailTex,
    transparent: true,
    depthWrite: false,
    roughness: 0.96,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const halfW = 1.65;
  for (const [px, pz] of POI_CENTERS) {
    const segs = 28;
    const len = Math.hypot(px, pz);
    const dx = px / len;
    const dz = pz / len;
    const nx = -dz;
    const nz = dx;

    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    // Stop slightly before POI pad edge for seamless blending
    const endDist = Math.max(4, len - 11.2);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const dist = t * endDist;
      const cx = dx * dist;
      const cz = dz * dist;
      const lx = cx - nx * halfW;
      const lz = cz - nz * halfW;
      const rx = cx + nx * halfW;
      const rz = cz + nz * halfW;
      const vOff = i * 6;
      positions[vOff] = lx;
      positions[vOff + 1] = terrainHeightAt(lx, lz) + 0.036;
      positions[vOff + 2] = lz;
      positions[vOff + 3] = rx;
      positions[vOff + 4] = terrainHeightAt(rx, rz) + 0.036;
      positions[vOff + 5] = rz;
      const uOff = i * 4;
      uvs[uOff] = 0;
      uvs[uOff + 1] = dist / 5.5;
      uvs[uOff + 2] = 1;
      uvs[uOff + 3] = dist / 5.5;

      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, trailMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
