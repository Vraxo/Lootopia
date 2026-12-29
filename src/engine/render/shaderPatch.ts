import type * as THREE from 'three';

/**
 * Shader patching kit: the `onBeforeCompile` string-surgery every Lootopia
 * material (terrain, foliage, sea, road, grass, surface sets…) used to
 * open-code as chained `.replace('#include <…>', …)` calls. One rule list,
 * applied in order, with uniforms and the program cache key handled in the
 * same place — so a patch can never forget its cache key (the classic
 * "stale shader" bug) and chunk anchors are spelled once via `afterChunk`.
 */

export type ShaderObject = Parameters<THREE.Material['onBeforeCompile']>[0];

/** One `[anchor, replacement]` string rule applied to a shader stage. */
export type PatchRule = readonly [string, string];

export interface ShaderPatch {
  vertex?: ReadonlyArray<PatchRule>;
  fragment?: ReadonlyArray<PatchRule>;
  /** Uniform slots merged into `shader.uniforms` before the rules run. */
  uniforms?: Record<string, unknown>;
}

/** Rule that appends `code` right after an `#include <chunk>` anchor. */
export function afterChunk(chunk: string, code: string): PatchRule {
  const anchor = `#include <${chunk}>`;
  return [anchor, `${anchor}\n${code}`];
}

export function applyRules(source: string, rules: ReadonlyArray<PatchRule>): string {
  let out = source;
  for (const [anchor, replacement] of rules) out = out.replace(anchor, replacement);
  return out;
}

/** Apply a patch (uniforms first, then vertex/fragment rules in order). */
export function applyShaderPatch(shader: ShaderObject, patch: ShaderPatch): ShaderObject {
  if (patch.uniforms) Object.assign(shader.uniforms, patch.uniforms);
  if (patch.vertex) shader.vertexShader = applyRules(shader.vertexShader, patch.vertex);
  if (patch.fragment) shader.fragmentShader = applyRules(shader.fragmentShader, patch.fragment);
  return shader;
}

export interface PatchMaterialOptions extends ShaderPatch {
  /**
   * Program cache key. Required in practice: patched materials that share a
   * cache key silently share a compiled program, so every distinct patch
   * set needs its own key (the previous `customProgramCacheKey` is chained
   * when the new key is a function).
   */
  cacheKey?: string | (() => string);
  /** Extra imperative patching, run after the declarative rules. */
  extend?: (shader: ShaderObject) => void;
}

/**
 * Install a patch on a material: composes with any existing
 * `onBeforeCompile`, applies `uniforms`/`vertex`/`fragment`, then `extend`.
 */
export function patchMaterial<T extends THREE.Material>(
  material: T,
  options: PatchMaterialOptions,
): T {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    applyShaderPatch(shader, options);
    options.extend?.(shader);
  };
  if (options.cacheKey !== undefined) {
    const key = options.cacheKey;
    const previousKey = material.customProgramCacheKey?.bind(material);
    material.customProgramCacheKey =
      typeof key === 'function' ? () => `${previousKey?.() ?? ''}|${key()}` : () => key;
  }
  return material;
}
