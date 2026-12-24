import * as THREE from 'three';
import { GLSL_NOISE } from './surface/materials';
import { SEA_LEVEL, terrainHeightAt, terrainProfileAt } from './terrainHeight';

const SEABED_SIZE = 192;
const SEABED_EXTENT = 720;

/** Coarse bathymetry so the water knows how deep it is at the shoreline. */
function bakeSeabed() {
  const data = new Uint16Array(SEABED_SIZE * SEABED_SIZE);
  for (let iz = 0; iz < SEABED_SIZE; iz++) {
    for (let ix = 0; ix < SEABED_SIZE; ix++) {
      const x = ((ix + 0.5) / SEABED_SIZE - 0.5) * SEABED_EXTENT;
      const z = ((iz + 0.5) / SEABED_SIZE - 0.5) * SEABED_EXTENT;
      data[iz * SEABED_SIZE + ix] = THREE.DataUtils.toHalfFloat(
        Math.max(-8, Math.min(8, terrainProfileAt(x, z))),
      );
    }
  }
  const tex = new THREE.DataTexture(
    data,
    SEABED_SIZE,
    SEABED_SIZE,
    THREE.RedFormat,
    THREE.HalfFloatType,
  );
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createSeaMaterial(uTime: { value: number }) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0 });
  material.name = 'sea';
  const seabed = { value: bakeSeabed() };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime, uSeabed: seabed });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vWPos;
         uniform float uTime;
         uniform sampler2D uSeabed;
         ${GLSL_NOISE}
         float swell(vec2 p) {
           return wNoise(p * 0.16 + vec2(uTime * 0.16, uTime * 0.09)) * 1.1
                + wNoise(p * 0.52 - vec2(uTime * 0.27, -uTime * 0.19)) * 0.42
                + wNoise(p * 1.6 + vec2(-uTime * 0.52, uTime * 0.44)) * 0.15;
         }
         float seaFoam = 0.0;`,
      )
      .replace(
        '#include <map_fragment>',
        `float bed = texture2D(uSeabed, vWPos.xz / ${SEABED_EXTENT.toFixed(1)} + 0.5).r;
         float depth = max(0.0, ${SEA_LEVEL.toFixed(2)} - bed);
         vec3 shallow = vec3(0.060, 0.300, 0.300);
         vec3 deep = vec3(0.008, 0.075, 0.150);
         diffuseColor.rgb = mix(shallow, deep, 1.0 - exp(-depth * 0.62));
         diffuseColor.rgb = mix(vec3(0.30, 0.27, 0.17), diffuseColor.rgb, smoothstep(0.0, 0.7, depth));
         float lap = sin(depth * 5.5 - uTime * 0.9 + wNoise(vWPos.xz * 0.35) * 5.0) * 0.5 + 0.5;
         seaFoam = smoothstep(1.25, 0.05, depth) * smoothstep(0.45, 0.9, lap * 0.55 + wNoise(vWPos.xz * 1.7 + uTime * 0.12) * 0.62);
         seaFoam = max(seaFoam, smoothstep(0.22, 0.0, depth));
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.90), seaFoam * 0.85);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = mix(roughness, 0.85, seaFoam);',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `float seaDist = length(vViewPosition);
         float s0 = swell(vWPos.xz);
         vec2 g = vec2(swell(vWPos.xz + vec2(0.35, 0.0)) - s0, swell(vWPos.xz + vec2(0.0, 0.35)) - s0) / 0.35;
         vec3 seaN = normalize(vec3(-g.x, 1.0, -g.y) * vec3(0.42, 1.0, 0.42));
         seaN = normalize(mix(seaN, vec3(0.0, 1.0, 0.0), smoothstep(60.0, 380.0, seaDist) * 0.8));
         normal = normalize((viewMatrix * vec4(seaN, 0.0)).xyz);`,
      );
  };
  material.customProgramCacheKey = () => 'sea-v1';
  return material;
}

/** Ring that hugs the ground at `radius`, so the storm edge stays readable on hills. */
export function createStormRingGeometry(radius: number): THREE.BufferGeometry {
  const geometry = new THREE.TorusGeometry(radius, 0.22, 8, 220);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    // The mesh is pitched +90 degrees: local (x, y, z) maps to world (x, -z, y).
    position.setZ(i, position.getZ(i) - terrainHeightAt(position.getX(i), position.getY(i)));
  }
  return geometry;
}

/** Open sea with depth colour, foam and sky reflections, plus the storm boundary ring. */
export function buildBackdrop(group: THREE.Group) {
  const uTime = { value: 0 };
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1900, 1900), createSeaMaterial(uTime));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_LEVEL;
  sea.name = 'sea';
  group.add(sea);

  const ring = new THREE.Mesh(
    createStormRingGeometry(58),
    new THREE.MeshBasicMaterial({ color: 0x78d6e8, transparent: true, opacity: 0.42 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.35;
  ring.name = 'stormRing';
  group.add(ring);
  return {
    update(elapsed: number) {
      uTime.value = elapsed;
    },
  };
}
