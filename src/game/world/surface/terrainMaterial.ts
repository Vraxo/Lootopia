import * as THREE from 'three';
import { getGroundMaps } from '../groundMaps';
import { SEA_LEVEL, TERRAIN_HALF_SIZE, TERRAIN_SIZE } from '../terrainHeight';
import { GLSL_NOISE } from './materials';
import { terrainArrayUniforms } from './worldTextures';

/** Meadow colour drift shared by the turf layer and the grass blades growing out of it. */
export const GLSL_MEADOW = /* glsl */ `
  vec3 meadowTint(vec2 p) {
    float a = wFbm(p * 0.034 + 4.1);
    float b = wFbm(p * 0.11 - 7.3);
    vec3 cool = vec3(0.78, 0.93, 0.92);
    vec3 warm = vec3(1.20, 1.10, 0.76);
    vec3 dry  = vec3(1.62, 1.18, 0.80);
    vec3 t = mix(cool, warm, smoothstep(0.34, 0.68, a));
    t = mix(t, dry, smoothstep(0.62, 0.82, b) * 0.42);
    return t * (0.86 + 0.28 * b);
  }
`;

const TERRAIN_PARS = /* glsl */ `
  uniform mediump sampler2DArray uTerrainAlbedo;
  uniform mediump sampler2DArray uTerrainNormal;
  uniform mediump sampler2DArray uTerrainOrm;
  uniform sampler2D uControl;
  varying vec3 vWPos;
  varying vec3 vWNormal;
  ${GLSL_NOISE}
  ${GLSL_MEADOW}

  struct Ground { vec3 albedo; float height; vec3 normal; float rough; float ao; };

  // Two offset fetches picked by low-frequency noise break the repeat without softening it.
  Ground groundLayer(float id, vec2 uv, vec2 dx, vec2 dy, float pick) {
    float k = pick * 7.0;
    float f = fract(k), i = floor(k);
    vec2 oa = sin(vec2(3.1, 7.3) * i) * 0.5, ob = sin(vec2(3.1, 7.3) * (i + 1.0)) * 0.5;
    vec4 a = textureGrad(uTerrainAlbedo, vec3(uv + oa, id), dx, dy);
    vec4 b = textureGrad(uTerrainAlbedo, vec3(uv + ob, id), dx, dy);
    float w = smoothstep(0.25, 0.75, f + (b.a - a.a) * 0.35);
    vec2 o = w > 0.5 ? ob : oa;
    vec4 n = textureGrad(uTerrainNormal, vec3(uv + o, id), dx, dy);
    vec4 r = textureGrad(uTerrainOrm, vec3(uv + o, id), dx, dy);
    Ground g;
    vec4 c = mix(a, b, w);
    g.albedo = c.rgb; g.height = c.a;
    g.normal = vec3(n.r * 2.0 - 1.0, 1.0 - n.a * 2.0, 0.0);
    g.rough = r.g; g.ao = r.a;
    return g;
  }

  vec3 tAlbedo, tNormalW; float tRough, tAO;
  float tTop; vec4 tAccum; vec2 tNrm; vec2 tPbr;

  void addLayer(float id, float weight, vec2 uv, float scale, float pick, vec3 tint) {
    if (weight < 0.012) return;
    vec2 s = uv * scale;
    Ground g = groundLayer(id, s, dFdx(uv) * scale, dFdy(uv) * scale, pick);
    // Height-aware weights let gravel poke through soil and litter settle in the turf.
    float w = weight * (0.12 + g.height * g.height * 1.6);
    w = w * w * weight;
    tAccum += vec4(g.albedo * tint, 1.0) * w;
    tNrm += g.normal.xy * w;
    tPbr += vec2(g.rough, g.ao) * w;
  }

  void shadeTerrain(float viewDist) {
    vec2 p = vWPos.xz;
    vec3 N = normalize(vWNormal);
    vec2 cuv = p / ${TERRAIN_SIZE.toFixed(1)} + 0.5;
    vec4 ctl = texture2D(uControl, cuv);
    float inside = step(max(abs(p.x), abs(p.y)), ${(TERRAIN_HALF_SIZE - 1).toFixed(1)});
    ctl *= inside;
    float pick = wNoise(p * 0.19 + 3.7);
    float macro = wFbm(p * 0.045);
    float patchN = wFbm(p * 0.55 + 11.0);

    float slope = 1.0 - N.y;
    float rock = smoothstep(0.16, 0.34, slope + (patchN - 0.5) * 0.16);
    rock = max(rock, smoothstep(78.0, 118.0, vWPos.y + macro * 34.0) * 0.8);
    float shore = 1.0 - smoothstep(${(SEA_LEVEL + 0.7).toFixed(2)}, ${(SEA_LEVEL + 1.7).toFixed(2)}, vWPos.y + (patchN - 0.5) * 1.1);
    float farWood = (1.0 - inside) * smoothstep(0.46, 0.62, wFbm(p * 0.021 + 9.0)) * 0.8;

    float dirt = ctl.r, gravel = ctl.g, litter = max(ctl.b, farWood), snow = ctl.a;
    // Worn bare patches scattered through the turf keep the meadow from reading as a carpet.
    float worn = smoothstep(0.72, 0.86, wFbm(p * 0.23 - 5.0)) * 0.42 * inside;
    dirt = max(dirt, worn);

    float left = 1.0;
    float wSnow = snow * left; left -= wSnow;
    float wSand = shore * left; left -= wSand;
    float wRock = rock * left; left -= wRock;
    float wGravel = gravel * left; left -= wGravel;
    float wDirt = dirt * left; left -= wDirt;
    float wLitter = litter * left; left -= wLitter;
    float wGrass = left;

    tAccum = vec4(0.0); tNrm = vec2(0.0); tPbr = vec2(0.0);
    vec3 soil = vec3(0.98, 1.04, 1.04) * (0.88 + 0.30 * macro);
    vec3 turf = meadowTint(p) * mix(0.82, 1.06, smoothstep(6.0, 46.0, viewDist));
    addLayer(0.0, wGrass, p, 0.30, pick, turf);
    addLayer(1.0, wLitter, p, 0.34, pick, vec3(0.92 + 0.2 * macro));
    addLayer(2.0, wDirt, p, 0.36, pick, soil * mix(vec3(1.0), vec3(0.86, 0.84, 0.82), litter));
    addLayer(3.0, wGravel, p, 0.92, pick, vec3(0.94 + 0.2 * macro));
    if (wRock > 0.012) {
      vec2 q = abs(N.x) > abs(N.z) ? vec2(vWPos.z, -vWPos.y) : vec2(vWPos.x, -vWPos.y);
      q = mix(q, p, smoothstep(0.62, 0.80, N.y));
      vec3 moss = mix(vec3(1.0), vec3(0.72, 0.86, 0.48), smoothstep(0.45, 0.65, patchN) * 0.5);
      addLayer(4.0, wRock, q, 0.17, pick, moss);
    }
    addLayer(5.0, wSand, p, 0.24, pick, vec3(1.0) - vec3(0.34, 0.32, 0.26) * smoothstep(${(SEA_LEVEL + 0.8).toFixed(2)}, ${(SEA_LEVEL - 0.1).toFixed(2)}, vWPos.y));
    addLayer(6.0, wSnow, p, 0.22, pick, vec3(1.0));

    float inv = 1.0 / max(tAccum.a, 1e-5);
    tAlbedo = tAccum.rgb * inv;
    vec2 d = tNrm * inv * mix(1.15, 0.55, smoothstep(14.0, 70.0, viewDist));
    tRough = clamp(tPbr.x * inv, 0.3, 1.0);
    tAO = tPbr.y * inv;
    // Broad light/dark drift reads as moisture and wear from a distance.
    tAlbedo *= 0.90 + 0.22 * macro;
    tNormalW = normalize(N + vec3(d.x, 0.0, d.y));
  }
`;

/** Seven-layer height-blended PBR ground driven by the baked control map. */
export function createTerrainMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  material.name = 'terrain';
  const control = { value: getGroundMaps().control };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, terrainArrayUniforms, { uControl: control });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;',
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vWNormal = objectNormal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${TERRAIN_PARS}`)
      .replace(
        '#include <map_fragment>',
        'shadeTerrain(length(vViewPosition));\n diffuseColor.rgb = tAlbedo;',
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace(
        '#include <normal_fragment_maps>',
        'normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);',
      )
      .replace(
        '#include <aomap_fragment>',
        `float ambientOcclusion = tAO;
         reflectedLight.indirectDiffuse *= tAO;
         reflectedLight.indirectSpecular *= tAO;
         reflectedLight.directDiffuse *= mix(1.0, tAO, 0.35);`,
      );
  };
  material.customProgramCacheKey = () => 'terrain-v4';
  return material;
}
