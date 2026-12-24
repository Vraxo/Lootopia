import * as THREE from 'three';
import type { Collider } from '../physics';
import { createSurfaceMaterial, GLSL_NOISE } from './surface/materials';
import { MeshKit, place } from './surface/meshKit';
import {
  createRng,
  getRoadSamples,
  ROAD_WIDTH,
  snowFactor,
  terrainHeightAt,
  trailDistance,
} from './terrainHeight';

const ROAD_FRAGMENT = /* glsl */ `
  float lat = abs(vRoad.x);
  float rn = wFbm(vRoadPos * 1.15);
  float rf = wNoise(vRoadPos * 6.5);
  float grit = sampledDiffuseColor.a;
  // Crumbled carriageway edge biting into the gravel shoulder.
  float edge = 2.62 + (rn - 0.5) * 0.62 + (rf - 0.5) * 0.20;
  if (lat > edge) discard;
  float lane = exp(-pow((abs(lat - 1.28) - 0.70) / 0.30, 2.0));
  float broad = wFbm(vRoadPos * 0.16 + 5.0);
  diffuseColor.rgb *= (0.84 + 0.34 * broad) * (1.0 - lane * 0.13);
  // Tar repairs: darker, smoother rectangles set across the lanes.
  vec2 cell = vec2(floor(vRoad.y / 9.0), step(0.0, vRoad.x));
  float has = step(0.62, wHash(cell + 3.0));
  vec2 pq = vec2(fract(vRoad.y / 9.0) - 0.5, lat / 2.6 - 0.5) / vec2(0.10 + 0.12 * wHash(cell + 9.0), 0.34);
  float tar = has * (1.0 - smoothstep(0.88, 0.97, max(abs(pq.x), abs(pq.y)) + (rf - 0.5) * 0.05));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.052, 0.052, 0.055) * (0.7 + grit * 0.7), tar * 0.85);
  // Paint worn away on the aggregate's high points.
  float keep = smoothstep(0.30, 0.52, rn * 0.62 + grit * 0.42 - lane * 0.06) * (1.0 - tar);
  float dash = step(fract(vRoad.y / 5.6), 0.52);
  float mid = (1.0 - smoothstep(0.058, 0.075, abs(vRoad.x + (rf - 0.5) * 0.012))) * dash;
  float side = 1.0 - smoothstep(0.050, 0.066, abs(lat - 2.20 + (rf - 0.5) * 0.012));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.40, 0.055), mid * keep * 0.92);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.58, 0.52), side * keep * 0.80);
  // Soil and dust carried in from the verge.
  float dust = smoothstep(1.75, 2.75, lat + (rn - 0.5) * 1.25) * (0.45 + 0.55 * smoothstep(0.75, 0.25, grit));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.245, 0.165, 0.098) * (0.75 + 0.5 * rf), dust * 0.72);
  roadRough = mix(mix(1.0, 0.78, tar), 1.08, dust) * (1.0 - lane * 0.08) * mix(1.0, 0.80, (mid + side) * keep);
`;

/** Cambered asphalt with crumbling edges, worn markings and verge dust, graded into the terrain. */
export function buildScenicRoad(group: THREE.Group) {
  const samples = getRoadSamples(480);
  const count = samples.length;
  const half = 3.05;
  const across = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const road: number[] = [];
  const indices: number[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const a = samples[i];
    const b = samples[(i + 1) % count];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  // Whole number of dash periods so the loop closes without a jump in the markings.
  const stretch = (Math.round(total / 5.6) * 5.6) / total;
  let along = 0;
  for (let i = 0; i <= count; i++) {
    const prev = samples[(i - 1 + count) % count];
    const curr = samples[i % count];
    const next = samples[(i + 1) % count];
    if (i > 0) along += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) * stretch;
    const tx = next[0] - prev[0];
    const tz = next[1] - prev[1];
    const inv = 1 / (Math.hypot(tx, tz) || 1);
    const nx = -tz * inv;
    const nz = tx * inv;
    for (let j = 0; j <= across; j++) {
      const lat = -half + (2 * half * j) / across;
      const x = curr[0] + nx * lat;
      const z = curr[1] + nz * lat;
      const camber = 0.034 * Math.max(0, 1 - (lat / 2.7) ** 2);
      positions.push(x, terrainHeightAt(x, z) + 0.014 + camber, z);
      uvs.push(x * 0.3, z * 0.3);
      road.push(lat, along);
      if (i < count && j < across) {
        const a = i * (across + 1) + j;
        const c = a + across + 1;
        indices.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = createSurfaceMaterial('asphalt', {
    key: 'road',
    normalScale: 0.9,
    extend(shader) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec2 aRoad;\nvarying vec2 vRoad;\nvarying vec2 vRoadPos;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvRoad = aRoad;\nvRoadPos = position.xz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec2 vRoad;
           varying vec2 vRoadPos;
           float roadRough = 1.0;
           ${GLSL_NOISE}`,
        )
        .replace('#include <map_fragment>', `#include <map_fragment>\n${ROAD_FRAGMENT}`)
        .replace(
          '#include <roughnessmap_fragment>',
          '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * roadRough, 0.0, 1.0);',
        );
    },
  });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'scenicRoad';
  group.add(mesh);
}

/** Split-rail fences: hewn posts, sagging rails seated in the posts, soil-darkened feet. */
export function buildRoadFences(group: THREE.Group, colliders: Collider[]) {
  const samples = getRoadSamples(240);
  const count = samples.length;
  const rng = createRng(5150);
  const kit = new MeshKit();
  const tint = new THREE.Color();
  const wood = createSurfaceMaterial('wood', { vertexColors: true, normalScale: 1.1 });
  // Fence runs intermittently along scenic road sections
  const runs: Array<[number, number, number]> = [
    [12, 34, 1],
    [52, 74, 1],
    [98, 122, 1],
    [142, 166, 1],
    [188, 214, 1],
  ];
  const offset = ROAD_WIDTH * 0.84;
  const stepIdx = 4;
  const up = new THREE.Vector3(0, 1, 0);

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
      if (trailDistance(fx, fz) < 2.2 || snowFactor(fx, fz) > 0.3) {
        prevPt = null;
        continue;
      }
      const fy = terrainHeightAt(fx, fz);
      const yaw = Math.atan2(tx, tz) + (rng() - 0.5) * 0.3;
      const tone = 0.78 + rng() * 0.4;
      tint.setRGB(tone, tone * (0.96 + rng() * 0.06), tone * (0.9 + rng() * 0.12));
      const height = 1.52 + rng() * 0.16;
      kit.log(
        'wood',
        0.098 + rng() * 0.02,
        0.078 + rng() * 0.014,
        height,
        place(fx, fy - 0.38, fz, (rng() - 0.5) * 0.09, yaw, (rng() - 0.5) * 0.09),
        rng,
        { sides: 9, rings: 4, rough: 0.12, bow: 0.012, color: tint.clone(), dome: 0.55 },
      );

      const curPt = new THREE.Vector3(fx, fy, fz);
      if (prevPt) {
        const dx = curPt.x - prevPt.x;
        const dz = curPt.z - prevPt.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 0.5 && segLen < 6.5) {
          const segYaw = Math.atan2(dx, dz);
          for (const level of [0.36, 0.68, 1.0]) {
            const a = prevPt.clone().add(new THREE.Vector3(0, level + (rng() - 0.5) * 0.09, 0));
            const b = curPt.clone().add(new THREE.Vector3(0, level + (rng() - 0.5) * 0.09, 0));
            const dir = b.clone().sub(a);
            const len = dir.length();
            dir.normalize();
            // Rails overlap past the posts, staggered to alternating faces.
            const lateral = (level === 0.68 ? 0.05 : -0.035) + (rng() - 0.5) * 0.02;
            a.addScaledVector(dir, -0.16).add(
              new THREE.Vector3(Math.cos(segYaw) * lateral, 0, -Math.sin(segYaw) * lateral),
            );
            const matrix = new THREE.Matrix4().makeRotationFromQuaternion(
              new THREE.Quaternion().setFromUnitVectors(up, dir),
            );
            matrix.setPosition(a);
            const shade = 0.8 + rng() * 0.42;
            tint.setRGB(shade, shade * (0.95 + rng() * 0.07), shade * (0.88 + rng() * 0.14));
            kit.log('wood', 0.056 + rng() * 0.014, 0.046 + rng() * 0.014, len + 0.32, matrix, rng, {
              sides: 7,
              rings: 5,
              rough: 0.2,
              bow: 0.012 + rng() * 0.014,
              color: tint.clone(),
              dome: 0.2,
            });
          }
          const midY = (curPt.y + prevPt.y) * 0.5;
          colliders.push({
            kind: 'box',
            x: (curPt.x + prevPt.x) * 0.5,
            z: (curPt.z + prevPt.z) * 0.5,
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
  kit.build(group, { wood }, 'fence');
}
