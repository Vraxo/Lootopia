import * as THREE from 'three';
import {
  afterChunk,
  applyShaderPatch,
  patchMaterial,
  type ShaderObject,
} from '../../../engine/render/shaderPatch';
import {
  createSurfaceMaterial,
  GLSL_NOISE,
  patchLeafLighting,
  patchLodFade,
  windUniforms,
} from './materials';
import { onSurface } from './worldTextures';

const WIND_VERTEX = /* glsl */ `
  vec3 plantAt = vec3(0.0);
  #ifdef USE_INSTANCING
    plantAt = instanceMatrix[3].xyz;
  #endif
  float gustA = sin(uTime * 0.85 + plantAt.x * 0.061 + plantAt.z * 0.047);
  float gustB = sin(uTime * 2.05 + plantAt.x * 0.17 - plantAt.z * 0.11);
  float gust = 0.32 + gustA * 0.52 + gustB * 0.22;
  transformed.xz += vec2(0.86, 0.51) * gust * aWind.x * uSway;
  float flutter = sin(uTime * 3.6 + aWind.z * 37.0 + dot(position, vec3(1.9, 1.3, 2.3)));
  transformed += objectNormal * flutter * aWind.y * 0.028 * (0.6 + 0.4 * gustB);
`;

/** Adds the shared wind response to a vegetation vertex shader. */
export function patchWind(shader: ShaderObject, sway: number) {
  patchLodFade(shader);
  applyShaderPatch(shader, {
    uniforms: { uTime: windUniforms.uTime, uSway: { value: sway } },
    vertex: [
      afterChunk(
        'common',
        'attribute vec4 aWind;\nuniform float uTime;\nuniform float uSway;\nvarying float vPlantAO;\nvarying vec3 vPlantPos;',
      ),
      afterChunk(
        'begin_vertex',
        `${WIND_VERTEX}
       vPlantAO = aWind.w;
       vPlantPos = plantAt + transformed;`,
      ),
    ],
    fragment: [afterChunk('common', 'varying float vPlantAO;\nvarying vec3 vPlantPos;')],
  });
}

export interface FoliageOptions {
  translucency?: number;
  sway?: number;
  /** Snow load on upward-facing leaves (0..1). */
  snow?: number;
}

/**
 * Leaf-card PBR material: canopy-bent normals with per-leaf normal detail, thickness-driven
 * back-lighting, baked crown occlusion, coverage-preserving mips and alpha-to-coverage edges.
 */
export function createFoliageMaterial(options: FoliageOptions = {}) {
  const snow = options.snow ?? 0;
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.62,
    metalness: 0,
    side: THREE.DoubleSide,
    alphaTest: 0.42,
    vertexColors: true,
    envMapIntensity: 0.9,
  });
  material.name = snow ? 'foliageSnow' : 'foliage';
  material.alphaToCoverage = true;
  patchMaterial(material, {
    cacheKey: `foliage-v2|${snow}`,
    extend(shader) {
      patchWind(shader, options.sway ?? 0.3);
      patchLeafLighting(shader, options.translucency ?? 0.95);
      applyShaderPatch(shader, {
        fragment: [
          afterChunk('common', snow ? GLSL_NOISE : ''),
          afterChunk(
            'map_fragment',
            `{
           // Alpha coverage shrinks with every mip; scale it back so crowns stay full far away.
           vec2 ddx = dFdx(vMapUv) * 2048.0, ddy = dFdy(vMapUv) * 2048.0;
           float lod = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy))));
           diffuseColor.a *= 1.0 + lod * 0.24;
           leafThin = texture2D(aoMap, vMapUv).r;
         }`,
          ),
          [
            '#include <normal_fragment_begin>',
            THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''),
          ],
          [
            '#include <normal_fragment_maps>',
            `vec4 nTex = texture2D(normalMap, vNormalMapUv);
         vec3 mapN = vec3(nTex.r * 2.0 - 1.0, nTex.a * 2.0 - 1.0, 0.0);
         mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy)));
         mapN.xy *= normalScale;
         normal = normalize(tbn * mapN);
         ${
           snow
             ? `float snowUp = (vec4(normal, 0.0) * viewMatrix).y;
                float load = smoothstep(0.30, 0.62, snowUp * 0.75 + wNoise(vPlantPos.xz * 5.0 + vPlantPos.y * 3.0) * 0.35) * ${snow.toFixed(2)};
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.92, 1.0), load);
                leafThin *= 1.0 - load;`
             : ''
         }`,
          ],
          [
            '#include <aomap_fragment>',
            `float leafAO = texture2D(aoMap, vAoMapUv).a * vPlantAO;
         reflectedLight.indirectDiffuse *= leafAO;
         reflectedLight.indirectSpecular *= leafAO * leafAO;
         reflectedLight.directDiffuse *= mix(0.55, 1.0, vPlantAO);
         reflectedLight.directSpecular *= leafAO;`,
          ],
        ],
      });
    },
  });
  onSurface('foliage', (maps) => {
    material.map = maps.albedo;
    material.normalMap = maps.normal;
    material.normalScale.set(0.85, -0.85);
    material.aoMap = maps.orm;
    material.needsUpdate = true;
  });
  return material;
}

/** Bark that sways with its crown and carries the baked root shading. */
export function createBarkMaterial(surface: 'bark_oak' | 'bark_birch' | 'bark_pine', sway = 0.3) {
  return createSurfaceMaterial(surface, {
    vertexColors: true,
    normalScale: 1.15,
    key: 'bark-v2',
    extend(shader) {
      patchWind(shader, sway);
      applyShaderPatch(shader, {
        fragment: [
          afterChunk('lights_fragment_end', 'reflectedLight.indirectDiffuse *= vPlantAO;'),
        ],
      });
    },
  });
}
