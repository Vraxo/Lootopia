import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from '../../physics';
import { fitHullCollider } from '../colliderFit';
import { createSurfaceMaterial, GLSL_NOISE, patchLodFade } from '../surface/materials';
import {
  createRng,
  nearestPoiDistance,
  ROAD_WIDTH,
  roadDistance,
  seaDistance,
  snowFactor,
  SOLID_RADIUS,
  terrainHeightAt,
  terrainProfileAt,
  trailDistance,
} from '../terrainHeight';
import {
  fieldItemMatrix,
  InstanceField,
  type FieldItem,
  type VegetationDirector,
} from './instanceField';

interface RockShape {
  seed: number;
  cuts: number;
  /** Depth of the fracture planes: larger = more angular. */
  bite: number;
  squash: [number, number, number];
  rough: number;
}

const SHAPES: ReadonlyArray<RockShape> = [
  { seed: 11, cuts: 15, bite: 0.2, squash: [1.08, 0.78, 0.94], rough: 0.05 },
  { seed: 47, cuts: 11, bite: 0.3, squash: [1.3, 0.56, 0.9], rough: 0.06 },
  { seed: 83, cuts: 18, bite: 0.26, squash: [0.9, 1.06, 0.84], rough: 0.055 },
  { seed: 129, cuts: 9, bite: 0.34, squash: [1.18, 0.7, 1.05], rough: 0.05 },
];

/** Smooth 3-D value noise for sculpting. */
function noise3(x: number, y: number, z: number, seed: number) {
  const h = (a: number, b: number, c: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7 + seed * 19.19) * 43758.5453;
    return s - Math.floor(s);
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const fx = f(x - ix);
  const fy = f(y - iy);
  const fz = f(z - iz);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const layer = (k: number) =>
    mix(
      mix(h(ix, iy, iz + k), h(ix + 1, iy, iz + k), fx),
      mix(h(ix, iy + 1, iz + k), h(ix + 1, iy + 1, iz + k), fx),
      fy,
    );
  return mix(layer(0), layer(1), fz);
}

/**
 * Boulder carved from a dense sphere by soft fracture planes, then weathered with noise:
 * flat facets, worn edges and ledges rather than a lumpy ball.
 */
function createRock(shape: RockShape, detail: number) {
  const rng = createRng(shape.seed);
  const planes = Array.from({ length: shape.cuts }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / shape.cuts + (rng() - 0.5) * 0.3;
    const a = i * 2.39996 + rng() * 0.8;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    return {
      n: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(),
      d: 1 - shape.bite * (0.35 + rng() * 0.9),
    };
  });
  const base = new THREE.IcosahedronGeometry(1, detail);
  base.deleteAttribute('uv');
  base.deleteAttribute('normal');
  const geometry = mergeVertices(base, 1e-4);
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).normalize();
    const dir = p.clone();
    let r = 1;
    for (const plane of planes) {
      const c = dir.dot(plane.n);
      if (c <= 0.05) continue;
      const cut = plane.d / c;
      // Smooth minimum rounds the arrises like weathered stone
      const k = 0.055;
      const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (cut - r)) / k));
      r = cut * (1 - h) + r * h - k * h * (1 - h);
    }
    const big = noise3(dir.x * 2.1 + 5, dir.y * 2.1, dir.z * 2.1, shape.seed) - 0.5;
    const mid = noise3(dir.x * 5.3, dir.y * 7.5 + 9, dir.z * 5.3, shape.seed + 1) - 0.5;
    const fine = noise3(dir.x * 13, dir.y * 16, dir.z * 13 + 4, shape.seed + 2) - 0.5;
    r *= 1 + big * shape.rough * 2.2 + mid * shape.rough * 1.1 + fine * shape.rough * 0.5;
    p.copy(dir)
      .multiplyScalar(r)
      .multiply(new THREE.Vector3(...shape.squash));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Tri-planar stone with lichen, moss caps and a soil line where it meets the ground. */
function createRockMaterial(snow = 0, ice = false) {
  const material = createSurfaceMaterial('rock', {
    key: `rock-v2${snow}${ice}`,
    extend(shader) {
      patchLodFade(shader);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRockPos; varying vec3 vRockNrm; varying vec3 vRockUp; varying float vRockLift;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 rockScale = vec3(1.0);
           vRockUp = vec3(0.0, 1.0, 0.0); vRockLift = position.y;
           #ifdef USE_INSTANCING
             rockScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
             vRockUp = vec3(instanceMatrix[0].y, instanceMatrix[1].y, instanceMatrix[2].y) / rockScale;
             vRockLift = (instanceMatrix * vec4(position, 1.0)).y - instanceMatrix[3].y;
           #else
             rockScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
             vRockUp = vec3(modelMatrix[0].y, modelMatrix[1].y, modelMatrix[2].y) / rockScale;
           #endif
           vRockPos = position * rockScale + rockScale.xzy * 3.7;
           vRockNrm = normalize(normal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRockPos; varying vec3 vRockNrm; varying vec3 vRockUp; varying float vRockLift;
           ${GLSL_NOISE}
           vec3 rockTan; float rockRough; float rockAO;`,
        )
        .replace(
          '#include <map_fragment>',
          `vec3 rn = normalize(vRockNrm);
           vec3 rw = pow(abs(rn), vec3(5.0)); rw /= rw.x + rw.y + rw.z;
           vec3 rp = vRockPos * 0.42;
           vec2 ux = vec2(rp.z, -rp.y), uy = rp.xz, uz = vec2(rp.x, -rp.y);
           vec4 ca = texture2D(map, ux) * rw.x + texture2D(map, uy) * rw.y + texture2D(map, uz) * rw.z;
           vec4 nx = texture2D(normalMap, ux), ny = texture2D(normalMap, uy), nz = texture2D(normalMap, uz);
           vec2 tx = vec2(nx.r, 1.0 - nx.a) * 2.0 - 1.0, ty = vec2(ny.r, 1.0 - ny.a) * 2.0 - 1.0, tz = vec2(nz.r, 1.0 - nz.a) * 2.0 - 1.0;
           rockTan = vec3(0.0, -tx.y, tx.x) * rw.x + vec3(ty.x, 0.0, ty.y) * rw.y + vec3(tz.x, -tz.y, 0.0) * rw.z;
           vec4 orm = rw.y > 0.5 ? texture2D(roughnessMap, uy) : (rw.x > rw.z ? texture2D(roughnessMap, ux) : texture2D(roughnessMap, uz));
           rockRough = orm.g; rockAO = orm.a;
           diffuseColor.rgb *= ca.rgb;
           float up = dot(rn, normalize(vRockUp));
           float ra = wFbm(vRockPos.xz * 1.6 + vRockPos.y);
           float rb = wNoise(vRockPos.zy * 5.0 + vRockPos.x * 3.0);
           diffuseColor.rgb *= 0.82 + 0.36 * ra;
           ${
             ice
               ? `// Compressed glacier ice: absorption deepens towards the base, frost whitens the arrises.
                  float layer = wFbm(vec2(vRockPos.y * 2.6 + ra * 1.2, 3.0));
                  float deep = smoothstep(0.2, 6.5, vRockPos.y + layer * 1.6);
                  float frost = smoothstep(0.45, 0.85, ca.a) * 0.55 + smoothstep(0.55, 0.75, layer) * 0.25;
                  diffuseColor.rgb = mix(vec3(0.050, 0.245, 0.480), vec3(0.330, 0.640, 0.810), deep);
                  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.88, 0.94), clamp(frost, 0.0, 1.0));
                  rockRough = mix(0.16, 0.62, frost); rockAO = mix(rockAO, 1.0, 0.5);
                  rockTan *= 0.55;`
               : ''
           }
           ${
             snow > 0
               ? `float cap = smoothstep(0.30, 0.55, up + (rb - 0.5) * 0.3) * ${snow.toFixed(2)};
                  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.90, 0.98), cap);
                  rockTan *= 1.0 - cap * 0.75;`
               : `float lichen = smoothstep(0.62, 0.74, wNoise(vRockPos.xy * 3.1 + vRockPos.z * 2.0)) * smoothstep(-0.2, 0.4, up);
                  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.43, 0.30), lichen * 0.35);
                  float moss = smoothstep(0.52, 0.80, up * 0.62 + ra * 0.52 + (ca.a - 0.5) * -0.35);
                  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.150, 0.030) * (0.7 + rb * 0.8), moss * 0.82);
                  rockRough = mix(rockRough, 0.95, moss);
                  float soil = 1.0 - smoothstep(0.02, 0.34, vRockLift + (rb - 0.5) * 0.26 + (ra - 0.5) * 0.2);
                  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.080, 0.045), soil * 0.72);
                  rockAO *= 1.0 - soil * 0.45;`
           }`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = clamp(rockRough * roughness, 0.05, 1.0);',
        )
        .replace('vec4 nTex = texture2D( normalMap, vNormalMapUv );', 'vec4 nTex = vec4(0.5);')
        .replace(
          '#include <clearcoat_normal_fragment_begin>',
          `{
             // Object-space detail offset carried into view space by the surface derivatives.
             vec3 dpx = dFdx(vRockPos), dpy = dFdy(vRockPos);
             vec3 vpx = dFdx(-vViewPosition), vpy = dFdy(-vViewPosition);
             vec3 face = cross(dpx, dpy);
             float det = length(face);
             if (det > 1e-9) {
               vec3 on = face / det;
               vec3 a1 = cross(dpy, on) / det, a2 = cross(on, dpx) / det;
               vec3 t = rockTan - on * dot(rockTan, on);
               normal = normalize(normal + (vpx * dot(t, a1) + vpy * dot(t, a2)) * 1.1);
             }
           }
           #include <clearcoat_normal_fragment_begin>`,
        )
        .replace('texture2D( aoMap, vAoMapUv ).a', 'rockAO');
    },
  });
  return material;
}

/** Boulders in outcrops, shoulder stones along road and trails, and crags on the foothills. */
export function scatterRocks(
  group: THREE.Group,
  colliders: Collider[],
  director: VegetationDirector,
  trees: ReadonlyArray<FieldItem>,
) {
  const rng = createRng(88213);
  const buckets: FieldItem[][] = SHAPES.map(() => []);
  const pebbles: FieldItem[][] = SHAPES.map(() => []);
  const tint = () => {
    const k = 0.84 + rng() * 0.3;
    return new THREE.Color(k * (0.98 + rng() * 0.06), k, k * (0.94 + rng() * 0.08));
  };
  const put = (
    list: FieldItem[][],
    x: number,
    z: number,
    size: number,
    y: number,
    sink: number,
  ) => {
    const kind = Math.floor(rng() * SHAPES.length);
    list[kind].push({
      x,
      y: y + size * SHAPES[kind].squash[1] * (0.5 - sink),
      z,
      yaw: rng() * 6.28,
      scale: size,
      scaleY: size * (0.82 + rng() * 0.36),
      tiltX: (rng() - 0.5) * 0.45,
      tiltZ: (rng() - 0.5) * 0.45,
      color: tint(),
    });
    return kind;
  };
  /** (kind, index) pairs of the stones big enough to block a player. */
  const solid: number[] = [];
  const treeNear = (x: number, z: number, d: number) =>
    trees.some((t) => Math.abs(t.x - x) < d && Math.abs(t.z - z) < d);

  // Outcrops: one dominant stone with satellites and rubble tucked against it.
  let outcrops = 0;
  for (let i = 0; i < 420 && outcrops < 30; i++) {
    const x = (rng() - 0.5) * 146;
    const z = (rng() - 0.5) * 146;
    const r = Math.hypot(x, z);
    if (r < 12 || r > 75 || snowFactor(x, z) > 0.25) continue;
    if (nearestPoiDistance(x, z) < 13 || trailDistance(x, z) < 3.4) continue;
    if (roadDistance(x, z) < ROAD_WIDTH * 0.5 + 2.6 || treeNear(x, z, 1.8)) continue;
    outcrops++;
    const members = 2 + Math.floor(rng() * 4);
    for (let m = 0; m < members; m++) {
      const size = m === 0 ? 0.95 + rng() * 1.05 : 0.32 + rng() * 0.55;
      const a = rng() * 6.28;
      const d = m === 0 ? 0 : 1.0 + rng() * 1.5;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (trailDistance(px, pz) < 2.4 || roadDistance(px, pz) < ROAD_WIDTH * 0.5 + 1.6) continue;
      const y = terrainHeightAt(px, pz);
      const kind = put(buckets, px, pz, size, y, 0.34);
      if (size > 0.55) solid.push(kind, buckets[kind].length - 1);
    }
    for (let m = 0; m < 9; m++) {
      const a = rng() * 6.28;
      const d = 1.2 + rng() * 2.0;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      put(pebbles, px, pz, 0.07 + rng() * rng() * 0.24, terrainHeightAt(px, pz), 0.3);
    }
  }

  // Loose stone along the verge and trail edges, heaviest right at the gravel line.
  for (let i = 0; i < 9000; i++) {
    const x = (rng() - 0.5) * 124;
    const z = (rng() - 0.5) * 124;
    const rd = roadDistance(x, z);
    const td = trailDistance(x, z);
    const edge = Math.min(Math.abs(rd - ROAD_WIDTH * 0.62), Math.abs(td - 1.35));
    if (edge > 0.75 || rd < ROAD_WIDTH * 0.5 || rng() > 0.5 - edge * 0.5) continue;
    if (snowFactor(x, z) > 0.3) continue;
    put(pebbles, x, z, 0.03 + Math.pow(rng(), 3) * 0.16, terrainHeightAt(x, z), 0.25);
  }

  // Crags breaking the foothill skyline.
  for (let i = 0; i < 900; i++) {
    const a = rng() * 6.28;
    const r = 82 + Math.pow(rng(), 1.6) * 150;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (seaDistance(x, z) > 4) continue;
    const y = terrainProfileAt(x, z);
    const slope = Math.hypot(terrainProfileAt(x + 2, z) - y, terrainProfileAt(x, z + 2) - y) / 2;
    if (rng() > 0.05 + slope * 0.7) continue;
    const kind = put(buckets, x, z, (1.1 + rng() * 2.6) * (r > 130 ? 1.7 : 1), y, 0.4);
    if (r < SOLID_RADIUS) solid.push(kind, buckets[kind].length - 1);
  }

  // Hand-placed boulders dressing the northern bend and the verge opposite Old Fort.
  for (const [x, z, size] of [
    [3.4, 38.9, 1.15],
    [1.9, 39.7, 0.62],
    [4.9, 39.2, 0.5],
    [2.6, 38.0, 0.3],
    [-13.4, 37.2, 0.95],
    [-12.2, 37.9, 0.45],
    [9.7, 16.6, 0.9],
    [8.9, 15.7, 0.48],
    [10.3, 15.5, 0.26],
  ]) {
    const y = terrainHeightAt(x, z);
    const kind = put(buckets, x, z, size, y, 0.36);
    if (size > 0.55) solid.push(kind, buckets[kind].length - 1);
  }

  const material = createRockMaterial();
  const silhouettes = SHAPES.map((shape) => createRock(shape, 6));
  for (let i = 0; i < solid.length; i += 2) {
    const item = buckets[solid[i]][solid[i + 1]];
    let collider = fitHullCollider(silhouettes[solid[i]], fieldItemMatrix(item));
    // Seat it in the slope: no daylight, and no crawl space, under the downhill side.
    let lowest = Infinity;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const reach = collider.r * 0.75;
      lowest = Math.min(
        lowest,
        terrainHeightAt(item.x + Math.cos(a) * reach, item.z + Math.sin(a) * reach),
      );
    }
    const lift = collider.minY - (lowest - 0.35);
    if (lift > 0) {
      item.y -= lift;
      collider = fitHullCollider(silhouettes[solid[i]], fieldItemMatrix(item));
    }
    colliders.push(collider);
  }
  SHAPES.forEach((shape, i) => {
    const high = createRock(shape, 13);
    const mid = silhouettes[i];
    const low = createRock(shape, 2);
    if (buckets[i].length) {
      director.add(
        new InstanceField(
          group,
          `rock:${i}`,
          buckets[i],
          [
            { until: 16, parts: [{ geometry: high, material, castShadow: true }] },
            { until: 45, parts: [{ geometry: mid, material, castShadow: true }] },
            { until: 230, parts: [{ geometry: low, material, castShadow: true }] },
          ],
          { radius: 1.4, centerY: 0, shadowReach: 14, scaleDistance: true },
        ),
      );
    }
    if (pebbles[i].length) {
      director.add(
        new InstanceField(
          group,
          `pebble:${i}`,
          pebbles[i],
          [
            { until: 9, parts: [{ geometry: mid, material }] },
            { until: 38, parts: [{ geometry: low, material }] },
          ],
          { radius: 0.3, centerY: 0, fade: 0.3 },
        ),
      );
    }
  });
}

const SHARDS: ReadonlyArray<RockShape> = [
  { seed: 907, cuts: 9, bite: 0.42, squash: [0.92, 1, 0.8], rough: 0.022 },
  { seed: 953, cuts: 7, bite: 0.46, squash: [0.8, 1, 0.95], rough: 0.02 },
  { seed: 991, cuts: 11, bite: 0.4, squash: [1, 1, 0.74], rough: 0.024 },
];

/** Fractured glacier blocks with a faint inner glow and wind-blown snow on the ledges. */
export function createIceShard() {
  const material = createRockMaterial(0.97, true);
  material.emissive.setRGB(0.012, 0.075, 0.14);
  material.envMapIntensity = 1.25;
  return { geometries: SHARDS.map((shape) => createRock(shape, 9)), material };
}

/** Snow-capped boulders used by the Frosty Peaks biome. */
export function createSnowRocks() {
  return { geometry: createRock(SHAPES[0], 8), material: createRockMaterial(0.96) };
}
