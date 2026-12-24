import * as THREE from 'three';
import { onSurface, type SurfaceName } from './worldTextures';

export type ShaderObject = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Shared wind clock for every vegetation shader. */
export const windUniforms = {
  uTime: { value: 0 },
  uPlayerPos: { value: new THREE.Vector3(0, -100, 0) },
};

export const GLSL_NOISE = /* glsl */ `
  float wHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float wNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x),
               mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float wFbm(vec2 p) {
    return wNoise(p) * 0.55 + wNoise(p * 2.13 + 17.1) * 0.29 + wNoise(p * 4.31 - 9.7) * 0.16;
  }
`;

/** Normal maps are stored XXXY so Basis keeps both axes in independent slices. */
const PACKED_NORMAL = THREE.ShaderChunk.normal_fragment_maps.replace(
  'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
  `vec4 nTex = texture2D( normalMap, vNormalMapUv );
   vec3 mapN = vec3( nTex.r * 2.0 - 1.0, nTex.a * 2.0 - 1.0, 0.0 );
   mapN.z = sqrt( max( 0.0, 1.0 - dot( mapN.xy, mapN.xy ) ) );`,
);
const PACKED_AO = THREE.ShaderChunk.aomap_fragment.replace(
  'texture2D( aoMap, vAoMapUv ).r',
  'texture2D( aoMap, vAoMapUv ).a',
);

/** Adapts the stock PBR shader to the packed surface layout (XXXY normals, AO in alpha). */
export function patchPackedMaps(shader: ShaderObject) {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <normal_fragment_maps>', PACKED_NORMAL)
    .replace('#include <aomap_fragment>', PACKED_AO);
}

export interface SurfaceOptions {
  color?: THREE.ColorRepresentation;
  /** Extra multiplier on the authored roughness map. */
  roughness?: number;
  normalScale?: number;
  metalness?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
  extend?: (shader: ShaderObject) => void;
  key?: string;
}

/**
 * PBR material bound to one of the authored surface sets. The mesh supplies UVs in
 * "tiles" (geometry helpers bake real-world scale), so one material serves every prop.
 */
export function createSurfaceMaterial(name: SurfaceName, options: SurfaceOptions = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: options.color ?? 0xffffff,
    roughness: options.roughness ?? 1,
    metalness: options.metalness ?? 0,
    vertexColors: options.vertexColors ?? false,
    side: options.side ?? THREE.FrontSide,
  });
  material.name = `surface:${name}`;
  material.onBeforeCompile = (shader) => {
    patchPackedMaps(shader);
    options.extend?.(shader);
  };
  material.customProgramCacheKey = () => `surface|${options.key ?? ''}`;
  onSurface(name, (maps) => {
    material.map = maps.albedo;
    material.normalMap = maps.normal;
    material.normalScale.setScalar(options.normalScale ?? 1);
    material.roughnessMap = maps.orm;
    material.aoMap = maps.orm;
    material.needsUpdate = true;
  });
  return material;
}

/**
 * Cross-dissolve between two levels of detail. `aLodFade` is 0 for a solid instance (also the
 * default when the attribute is absent), f for one fading in and 2 + f for the one it replaces;
 * both test the same screen pattern, so together they always cover every pixel.
 */
export function patchLodFade(shader: ShaderObject) {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      '#include <common>\nattribute float aLodFade;\nvarying float vLodFade;',
    )
    .replace('#include <uv_vertex>', '#include <uv_vertex>\nvLodFade = aLodFade;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vLodFade;')
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
       if (vLodFade > 0.001) {
         float lodCell = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
         if (vLodFade < 1.5 ? lodCell >= vLodFade : lodCell < vLodFade - 2.0) discard;
       }`,
    );
}

/**
 * Direct-light response for thin leaves: wrapped front lighting plus light transmitted
 * through the blade. `directLight.color` already carries the CSM shadow term.
 */
const LEAF_DIRECT = /* glsl */ `
  float leafBack = clamp( dot( -geometryNormal, directLight.direction ) * 0.65 + 0.35, 0.0, 1.0 );
  float leafView = pow( clamp( dot( geometryViewDir, -directLight.direction ), 0.0, 1.0 ), 5.0 );
  reflectedLight.directDiffuse += directLight.color * uTranslucent * vec3( 1.16, 1.10, 0.52 )
    * material.diffuseColor * RECIPROCAL_PI * ( leafBack * 0.62 + leafView * 1.9 ) * leafThin;
`;

export function patchLeafLighting(shader: ShaderObject, translucency: number) {
  shader.uniforms.uTranslucent = { value: translucency };
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <lights_physical_pars_fragment>',
      THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
        `reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
         ${LEAF_DIRECT}`,
      ),
    )
    .replace(
      '#include <common>',
      `#include <common>
       uniform float uTranslucent;
       float leafThin = 1.0;`,
    );
}
