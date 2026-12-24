import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { SUN_DIR } from './sky';
import { stormUniforms } from './surface/stormFog';

export interface IslandCsmController {
  readonly csm: CSM;
  setupSubtree: (root: THREE.Object3D) => void;
  update: () => void;
  onResize: () => void;
  dispose: () => void;
}

/**
 * Attaches Cascaded Shadow Maps to a material WITHOUT clobbering any existing
 * `onBeforeCompile` hook (used by terrain splatting, GPU grass clipmap, wind flowers,
 * and bent-normal foliage cards).
 */
function attachCsmSafe(csm: CSM, material: THREE.Material, patched: WeakSet<THREE.Material>) {
  if (patched.has(material)) return;
  if (
    !(material instanceof THREE.MeshStandardMaterial) &&
    !(material instanceof THREE.MeshPhysicalMaterial) &&
    !(material instanceof THREE.MeshLambertMaterial) &&
    !(material instanceof THREE.MeshPhongMaterial)
  ) {
    return;
  }
  patched.add(material);

  const prevOnBeforeCompile = material.onBeforeCompile;
  const prevCacheKey = material.customProgramCacheKey?.bind(material);

  csm.setupMaterial(material);
  const csmOnBeforeCompile = material.onBeforeCompile;

  material.onBeforeCompile = (shader, renderer) => {
    prevOnBeforeCompile?.call(material, shader, renderer);
    csmOnBeforeCompile.call(material, shader, renderer);
    // Every lit island and character material also stands in the storm (see stormFog.ts).
    Object.assign(shader.uniforms, stormUniforms);
  };
  material.customProgramCacheKey = () =>
    `${prevCacheKey ? prevCacheKey() : ''}|csm-${csm.cascades}`;
  material.needsUpdate = true;
}

/**
 * Replaces the single island DirectionalLight with 3-cascade texel-snapped shadow maps
 * (sharp ~1cm texels near the player, smooth soft shadows out to the horizon).
 * Attached to `islandGroup` so the dark lobby stage never receives daylight cascades.
 */
export function createIslandCsm(
  camera: THREE.PerspectiveCamera,
  islandGroup: THREE.Group,
): IslandCsmController {
  // Remove any single fallback sun light so daylight is never doubled
  const oldSuns: THREE.DirectionalLight[] = [];
  islandGroup.traverse((obj) => {
    if (obj instanceof THREE.DirectionalLight && obj.userData.isMainSun) {
      oldSuns.push(obj);
    }
  });
  for (const sun of oldSuns) {
    sun.castShadow = false;
    sun.parent?.remove(sun);
  }

  const csm = new CSM({
    maxFar: 135,
    cascades: 3,
    mode: 'practical',
    parent: islandGroup,
    shadowMapSize: 2048,
    lightDirection: SUN_DIR.clone().negate().normalize(),
    lightIntensity: 4.2,
    lightNear: 2,
    lightFar: 220,
    lightMargin: 45,
    shadowBias: -0.00025,
    camera,
  });

  // Match the warm Chapter 4 afternoon sun color and eliminate shadow acne on curved slopes
  csm.fade = true;
  for (const light of csm.lights) {
    light.color.setHex(0xffe7c0);
    light.shadow.normalBias = 0.035;
    light.shadow.bias = -0.00025;
  }

  const patched = new WeakSet<THREE.Material>();

  const setupSubtree = (root: THREE.Object3D) => {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) attachCsmSafe(csm, m, patched);
      }
    });
  };

  setupSubtree(islandGroup);
  let lastFov = camera.fov;
  csm.updateFrustums();
  csm.update();

  return {
    csm,
    setupSubtree,
    update() {
      if (Math.abs(camera.fov - lastFov) > 0.5) {
        lastFov = camera.fov;
        csm.updateFrustums();
      }
      csm.update();
    },
    onResize() {
      lastFov = camera.fov;
      csm.updateFrustums();
    },
    dispose() {
      csm.dispose();
    },
  };
}
