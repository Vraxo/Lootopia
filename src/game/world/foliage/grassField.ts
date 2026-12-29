import * as THREE from 'three';
import { patchMaterial } from '../../../engine/render/shaderPatch';
import { lerp } from '../../../engine/core/math';
import { getGroundMaps } from '../groundMaps';
import { GLSL_NOISE, patchLeafLighting, windUniforms } from '../surface/materials';
import { GLSL_MEADOW } from '../surface/terrainMaterial';
import {
  createRng,
  meadowGrassFactor,
  seaDistance,
  TERRAIN_HALF_SIZE,
  TERRAIN_SIZE,
} from '../terrainHeight';

const TILE = 10;
const RADIUS = 78;
const TUFTS = 2950;
/** Distance (to the tile edge) up to which each tuft geometry is used. */
const SHAPE_RANGE = [4.5, 16];

/** Fraction of tufts kept at a given distance; the shader widens survivors to compensate. */
function densityAt(d: number) {
  const mix = lerp;
  if (d < 9) return 1;
  if (d < 26) return mix(1, 0.25, (d - 9) / 17);
  if (d < 52) return mix(0.25, 0.085, (d - 26) / 26);
  return mix(0.085, 0.0, (d - 52) / (RADIUS - 52));
}

/** Tuft of individually curved blades. position = (side, t, root), aBlade = (angle, length, lean, tone). */
function createTuft(blades: number, segments: number, seed: number) {
  const rng = createRng(seed);
  // Fewer blades are drawn wider so every level covers the same ground
  const widen = Math.pow(12 / blades, 0.7);
  const position: number[] = [];
  const blade: number[] = [];
  const index: number[] = [];
  for (let b = 0; b < blades; b++) {
    const angle = b * 2.39996 + rng() * 0.9;
    const data = [angle, 0.55 + rng() * 0.62, 0.25 + rng() * 0.75, rng()];
    const root = Math.sqrt(rng());
    const first = position.length / 3;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      const sides = s === segments ? [0] : [-1, 1];
      for (const side of sides) {
        position.push(side * widen, t, root);
        blade.push(...data);
      }
    }
    for (let s = 0; s < segments; s++) {
      const a = first + s * 2;
      if (s === segments - 1) index.push(a, a + 1, a + 2);
      else index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  return {
    position: new THREE.Float32BufferAttribute(position, 3),
    blade: new THREE.Float32BufferAttribute(blade, 4),
    index: new THREE.Uint16BufferAttribute(index, 1),
  };
}

const GRASS_PARS = /* glsl */ `
  attribute vec4 aBlade;
  attribute vec4 aTuft;
  uniform float uTime;
  uniform vec3 uPlayerPos;
  uniform vec3 uGrassEye;
  uniform sampler2D uFoliageMap;
  varying vec3 vGrassTint;
  varying float vGrassT;
  varying float vGrassAO;
  varying float vGrassDist;
  ${GLSL_NOISE}
  ${GLSL_MEADOW}
  float grassDensity(float d) {
    if (d < 9.0) return 1.0;
    if (d < 26.0) return mix(1.0, 0.25, (d - 9.0) / 17.0);
    if (d < 52.0) return mix(0.25, 0.085, (d - 26.0) / 26.0);
    return mix(0.085, 0.0, clamp((d - 52.0) / ${(RADIUS - 52).toFixed(1)}, 0.0, 1.0));
  }
`;

const GRASS_NORMAL = /* glsl */ `
  vec2 gXZ = modelMatrix[3].xz + aTuft.xy;
  vec2 gUv = gXZ / ${TERRAIN_SIZE.toFixed(1)} + 0.5;
  vec4 gData = texture2D(uFoliageMap, gUv);
  float gDist = distance(gXZ, uGrassEye.xz);
  float gKeep = grassDensity(gDist);
  float gRand = wHash(floor(gXZ * 13.0) + 0.5);
  float gRand2 = wHash(floor(gXZ * 17.0) + 41.5);
  // Clumping noise drives species: short turf, broad lush clumps, tall seeding drifts.
  float gClump = wNoise(gXZ * 0.62 + 3.0);
  float gLush = smoothstep(0.50, 0.74, gClump);
  float gTall = gData.a * smoothstep(0.35, 0.65, wNoise(gXZ * 0.9 + 20.0));
  float gAlive = smoothstep(gRand * 0.86, gRand * 0.86 + 0.16, gData.g) * smoothstep(0.0, 0.10, gKeep - aTuft.z);
  float gSize = mix(0.27, 0.42, gLush) * (0.78 + 0.5 * gRand2) + gTall * 0.34;
  // Plants at the margin of bare ground stay small and sparse.
  gSize *= mix(0.42, 1.0, smoothstep(0.25, 0.95, gData.g + (gRand2 - 0.5) * 0.3));
  gSize *= mix(1.0, 0.72, gData.b) * gAlive;
  float gWide = mix(0.0095, 0.0155, gLush) * mix(1.0, 0.72, gTall) * mix(0.7, 1.0, gData.g) * (1.0 / sqrt(max(gKeep, 0.06)));

  float gT = position.y;
  float gAngle = aBlade.x + gRand * 6.2831853;
  vec2 gDir = vec2(cos(gAngle), sin(gAngle));
  float gLen = gSize * aBlade.y * 1.35;
  float gLean = aBlade.z * mix(0.62, 0.95, gLush);
  float gCurve = gLean * gT * gT;

  // A slow, low-amplitude breeze. The far field barely moves: sub-pixel blades swaying in
  // unison read as the whole carpet flickering, so the gust fades out with distance.
  float gWindT = uTime * 0.5;
  float gGust = sin(gWindT * 1.1 + gXZ.x * 0.13 + gXZ.y * 0.09) * 0.6
              + sin(gWindT * 1.9 + gXZ.x * 0.31 - gXZ.y * 0.22) * 0.25;
  float gWave = wNoise(gXZ * 0.12 - vec2(gWindT * 0.5, gWindT * 0.3));
  vec2 gWind = vec2(0.86, 0.51) * (0.033 + gGust * 0.033 + gWave * 0.085)
    * mix(1.0, 0.08, smoothstep(12.0, 35.0, gDist));
  vec2 gAway = gXZ - uPlayerPos.xz;
  float gNear = length(gAway);
  gAway *= (1.0 - smoothstep(0.30, 1.15, gNear)) * 0.85 / max(gNear, 0.05);

  vec2 gBend = gDir * gCurve + (gWind + gAway) * gT * gT;
  vec2 gPerp = vec2(-gDir.y, gDir.x);
  float gTaper = (1.0 - pow(gT, 2.4)) * (0.38 + 1.15 * sqrt(gT) * (1.0 - 0.45 * gT));
  vec3 gPos;
  gPos.xz = aTuft.xy + gDir * position.z * mix(0.075, 0.13, gLush) * (0.4 + gAlive) + gBend * gLen + gPerp * position.x * gWide * gTaper * step(0.001, gAlive);
  gPos.y = gData.r - 0.03 + gLen * gT * (1.0 - 0.34 * dot(gBend, gBend));

  // Ground normal from the baked height plus blade roundness: meadow-soft with crisp glints.
  float gE = 1.0 / 480.0;
  float gHx = texture2D(uFoliageMap, gUv + vec2(gE, 0.0)).r - texture2D(uFoliageMap, gUv - vec2(gE, 0.0)).r;
  float gHz = texture2D(uFoliageMap, gUv + vec2(0.0, gE)).r - texture2D(uFoliageMap, gUv - vec2(0.0, gE)).r;
  vec3 objectNormal = normalize(vec3(-gHx, 1.0, -gHz));
  objectNormal.xz += gPerp * sign(position.x) * 0.34 + gDir * (0.42 - gT * 0.62) * 0.55;
  objectNormal = normalize(objectNormal);
`;

function createGrassMaterial() {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.68,
    metalness: 0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.85,
  });
  material.name = 'grass';
  const maps = { value: getGroundMaps().foliage };
  patchMaterial(material, {
    cacheKey: 'grass-field-v3',
    uniforms: {
      uTime: windUniforms.uTime,
      uPlayerPos: windUniforms.uPlayerPos,
      uGrassEye: grassEye,
      uFoliageMap: maps,
    },
    extend(shader) {
      patchLeafLighting(shader, 0.85);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${GRASS_PARS}`)
        .replace('#include <beginnormal_vertex>', GRASS_NORMAL)
        .replace(
          '#include <begin_vertex>',
          `vec3 transformed = gPos;
         vGrassT = gT;
         vGrassDist = gDist;
         vGrassAO = mix(mix(0.46, 0.70, smoothstep(12.0, 50.0, gDist)), 1.0, smoothstep(0.0, 0.62, gT)) * mix(1.0, 0.82, gData.b);
         vec3 tone = meadowTint(gXZ);
         // Species colour: blue-green turf, deep lush clumps, straw-tipped tall grass.
         tone *= mix(vec3(1.0), vec3(0.74, 0.90, 0.86), gLush);
         tone *= mix(vec3(1.0), vec3(1.30, 1.10, 0.92), gTall * 0.7);
         tone *= 0.80 + 0.40 * aBlade.w;
         // A few blades per tuft have dried to straw.
         float straw = step(0.90 - gTall * 0.12, fract(aBlade.w * 7.31 + gRand * 3.7));
         tone = mix(tone, vec3(2.35, 1.42, 1.25), straw * 0.62);
         vGrassTint = tone;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vGrassTint;\nvarying float vGrassT;\nvarying float vGrassAO;\nvarying float vGrassDist;',
        )
        .replace(
          '#include <normal_fragment_begin>',
          THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
        )
        .replace(
          '#include <color_fragment>',
          `vec3 rootC = vec3(0.030, 0.070, 0.013);
         vec3 bodyC = vec3(0.066, 0.160, 0.026);
         vec3 tipC  = vec3(0.150, 0.275, 0.050);
         vec3 gc = mix(rootC, bodyC, smoothstep(0.0, 0.45, vGrassT));
         gc = mix(gc, tipC, smoothstep(0.42, 1.0, vGrassT));
         diffuseColor.rgb = gc * vGrassTint;
         leafThin = smoothstep(0.1, 0.8, vGrassT);`,
        )
        .replace(
          '#include <aomap_fragment>',
          `reflectedLight.indirectDiffuse *= vGrassAO;
         reflectedLight.indirectSpecular *= vGrassAO * 0.6;
         reflectedLight.directDiffuse *= mix(0.62, 1.0, vGrassAO);
         reflectedLight.directSpecular *= vGrassAO * vGrassAO;`,
        );
    },
  });
  return material;
}

const grassEye = { value: new THREE.Vector3() };

/**
 * World-anchored grass tiles streamed around the camera. Tufts are sorted by a random rank,
 * so lowering a tile's instance count thins it evenly and the shader fades each tuft at its
 * own distance: no visible LOD line, near blades keep full density and curvature.
 */
export function buildGrassField(group: THREE.Group) {
  const rng = createRng(202604);
  const grid = Math.ceil(Math.sqrt(TUFTS));
  const slots = Array.from({ length: grid * grid }, (_, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const tufts = new Float32Array(TUFTS * 4);
  for (let i = 0; i < TUFTS; i++) {
    const cell = TILE / grid;
    tufts[i * 4] = ((slots[i] % grid) + 0.5 + (rng() - 0.5) * 1.5) * cell;
    tufts[i * 4 + 1] = (Math.floor(slots[i] / grid) + 0.5 + (rng() - 0.5) * 1.5) * cell;
    tufts[i * 4 + 2] = i / TUFTS;
    tufts[i * 4 + 3] = rng();
  }
  const tuftAttribute = new THREE.InstancedBufferAttribute(tufts, 4);
  const shapes = [createTuft(12, 4, 5), createTuft(8, 2, 5), createTuft(4, 1, 5)];
  const material = createGrassMaterial();

  // Tiles with no vegetation at all (yards, sea, snow) are skipped outright.
  const world = Math.ceil((TERRAIN_HALF_SIZE - 6) / TILE);
  const occupied = new Map<number, boolean>();
  const keyOf = (tx: number, tz: number) => (tx + 512) * 1024 + tz + 512;
  const isOccupied = (tx: number, tz: number) => {
    if (tx < -world || tz < -world || tx >= world || tz >= world) return false;
    const key = keyOf(tx, tz);
    let value = occupied.get(key);
    if (value === undefined) {
      value = false;
      for (let i = 0; i <= 4 && !value; i++) {
        for (let j = 0; j <= 4 && !value; j++) {
          const x = (tx + i / 4) * TILE;
          const z = (tz + j / 4) * TILE;
          if (Math.hypot(x, z) > 80 && seaDistance(x, z) > -3) continue;
          value = meadowGrassFactor(x, z) > 0.03;
        }
      }
      occupied.set(key, value);
    }
    return value;
  };

  const reach = Math.ceil(RADIUS / TILE);
  const tiles: Array<{
    mesh: THREE.Mesh;
    geometry: THREE.InstancedBufferGeometry[];
    dx: number;
    dz: number;
  }> = [];
  const sphere = new THREE.Sphere(new THREE.Vector3(TILE / 2, 2, TILE / 2), TILE * 0.72 + 5);
  for (let dz = -reach; dz < reach; dz++) {
    for (let dx = -reach; dx < reach; dx++) {
      const nearest = Math.hypot(
        Math.max(0, Math.abs(dx + 0.5) - 1) * TILE,
        Math.max(0, Math.abs(dz + 0.5) - 1) * TILE,
      );
      if (nearest > RADIUS) continue;
      const geometry = shapes.map((shape) => {
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', shape.position);
        g.setAttribute('aBlade', shape.blade);
        g.setAttribute('aTuft', tuftAttribute);
        g.setIndex(shape.index);
        g.boundingSphere = sphere;
        g.instanceCount = 0;
        return g;
      });
      const mesh = new THREE.Mesh(geometry[2], material);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.name = 'grassTile';
      mesh.visible = false;
      group.add(mesh);
      tiles.push({ mesh, geometry, dx, dz });
    }
  }

  const last = new THREE.Vector2(1e6, 1e6);
  let lastScale = 0;
  return {
    update(eye: THREE.Vector3, lodScale: number) {
      grassEye.value.copy(eye);
      if (lodScale === lastScale && Math.hypot(eye.x - last.x, eye.z - last.y) < 0.4) return;
      lastScale = lodScale;
      last.set(eye.x, eye.z);
      const cx = Math.floor(eye.x / TILE);
      const cz = Math.floor(eye.z / TILE);
      for (const tile of tiles) {
        const tx = cx + tile.dx;
        const tz = cz + tile.dz;
        const x0 = tx * TILE;
        const z0 = tz * TILE;
        const d = Math.hypot(
          Math.max(x0 - eye.x, 0, eye.x - x0 - TILE),
          Math.max(z0 - eye.z, 0, eye.z - z0 - TILE),
        );
        const share =
          d < RADIUS && isOccupied(tx, tz) ? densityAt(Math.max(0, d - 0.5)) * lodScale : 0;
        tile.mesh.visible = share > 0.004;
        if (!tile.mesh.visible) continue;
        const geometry = tile.geometry[d < SHAPE_RANGE[0] ? 0 : d < SHAPE_RANGE[1] ? 1 : 2];
        geometry.instanceCount = Math.min(TUFTS, Math.ceil(TUFTS * share));
        tile.mesh.geometry = geometry;
        tile.mesh.position.set(x0, 0, z0);
        tile.mesh.updateMatrix();
      }
    },
  };
}
