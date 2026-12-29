import * as THREE from 'three';
import {
  afterChunk,
  applyShaderPatch,
  type ShaderObject,
} from '../../../engine/render/shaderPatch';

/**
 * Storm volume shared by every lit material, the sky and the storm wall. It lives in the stock
 * fog chunks, so it is applied per sample in the main pass and stays clean on foliage edges.
 *
 * Applied per material by `patchStormFog` (invoked from the CSM attach point in
 * `world/csm.ts`, which is where these uniforms were always supplied). This used to mutate
 * `THREE.ShaderChunk.fog_*` globally on import: that compiled the storm code into every
 * fogged material whether or not it ever received the uniforms, and made correctness
 * depend on this module being imported before any material compiled. Per-material
 * patching has neither problem, and non-island materials (lobby, labels, sprites)
 * no longer carry dead storm code in their programs.
 */
export const stormUniforms = {
  /** Eye radius (0 disables the storm), haze per metre, maximum haze, time. */
  uStorm: { value: new THREE.Vector4(0, 0.0045, 0.6, 0) },
  uStormColor: { value: new THREE.Color(0.1, 0.09, 0.27) },
};

/** Share of a view ray that runs outside the eye, in metres. */
export const GLSL_STORM_PATH = /* glsl */ `
  float stormPath(vec2 from, vec3 ray, float radius) {
    float a = max(dot(ray.xz, ray.xz), 1e-4);
    float b = dot(from, ray.xz);
    float d = b * b - a * (dot(from, from) - radius * radius);
    float inside = 0.0;
    if (d > 0.0) {
      float q = sqrt(d);
      inside = max(0.0, min(1.0, (q - b) / a) - max(0.0, (-b - q) / a));
    }
    return length(ray) * (1.0 - inside);
  }
`;

const STORM_PARS = /* glsl */ `
#ifdef USE_FOG
  uniform vec4 uStorm;
  uniform vec3 uStormColor;
  varying vec3 vStormView;
  ${GLSL_STORM_PATH}
  vec3 applyStorm(vec3 color) {
    // Row-vector product: the transposed rotation takes the view-space ray back to world space.
    vec3 ray = (vec4(vStormView, 0.0) * viewMatrix).xyz;
    vec2 at = cameraPosition.xz + ray.xz;
    float r = length(at);
    float past = r - uStorm.x;
    if (past < -2.5 && dot(cameraPosition.xz, cameraPosition.xz) < uStorm.x * uStorm.x) return color;
    // Overcast: the sun does not reach what stands in the storm.
    float shade = smoothstep(0.0, 6.0, past);
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(color, mix(vec3(luma), color, 0.55) * vec3(0.44, 0.45, 0.70), shade * 0.85);
    color = mix(color, uStormColor, uStorm.z * (1.0 - exp(-stormPath(cameraPosition.xz, ray, uStorm.x) * uStorm.y)));
    // Charged line where the wall meets the ground and anything standing in it.
    float turn = atan(at.y, at.x);
    float crackle = 0.72 + 0.28 * sin(turn * 41.0 + uStorm.w * 2.3) * sin(turn * 97.0 - uStorm.w * 3.7);
    float line = exp(-past * past * 26.0) * 1.7 + exp(-abs(past) * 1.5) * 0.36;
    return color + vec3(0.42, 0.36, 1.0) * line * crackle;
  }
#endif
`;

/**
 * Patch one lit material's shader with the storm volume: the exact chunk
 * insertions this module previously appended to the global fog chunks,
 * scoped to programs that actually receive `stormUniforms`. Anchoring on the
 * fog chunk includes keeps the insertion points identical (pars declarations
 * before `main`, the view-space ray assignment where `mvPosition` is live,
 * and the storm blend right after the stock fog mix), and every insertion is
 * `#ifdef USE_FOG`-guarded so fog-less programs compile unchanged.
 */
export function patchStormFog(shader: ShaderObject) {
  applyShaderPatch(shader, {
    uniforms: stormUniforms,
    vertex: [
      afterChunk('fog_pars_vertex', '#ifdef USE_FOG\n  varying vec3 vStormView;\n#endif'),
      afterChunk('fog_vertex', '#ifdef USE_FOG\n  vStormView = mvPosition.xyz;\n#endif'),
    ],
    fragment: [
      afterChunk('fog_pars_fragment', STORM_PARS),
      afterChunk(
        'fog_fragment',
        '#ifdef USE_FOG\n  if (uStorm.x > 0.0) gl_FragColor.rgb = applyStorm(gl_FragColor.rgb);\n#endif',
      ),
    ],
  });
}
