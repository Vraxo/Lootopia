import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRifle, buildShieldPotion, buildShotgun } from './weapons';

/**
 * Render portraits of the actual item models (rifle, shotgun, shield
 * potion) once with a throwaway offscreen renderer and drop the PNGs
 * into the hotbar slots, replacing the old SVG/glyph icons.
 */
export function installItemPortraits() {
  try {
    const urls = renderItemPortraits();
    for (const [item, url] of Object.entries(urls)) {
      const img = document.querySelector<HTMLImageElement>(
        `img[data-item-portrait="${item}"]`,
      );
      if (img) img.src = url;
    }
  } catch (err) {
    // No WebGL available: slots simply keep empty art areas.
    console.warn('item portraits unavailable', err);
  }
}

export function renderItemPortraits(): Record<string, string> {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.15;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new THREE.PerspectiveCamera(32, 1.6, 0.05, 30);
  const shoot = (
    model: THREE.Object3D,
    rotY: number,
    rotX: number,
    w: number,
    h: number,
  ): string => {
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const scene = new THREE.Scene();
    scene.environment = envTex;
    scene.environmentIntensity = 0.85;
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1.2, 1.6, 1.4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfd9ff, 1.1);
    rim.position.set(-1.4, 0.5, -1.2);
    scene.add(rim);
    const holder = new THREE.Group();
    holder.rotation.order = 'YXZ';
    holder.rotation.y = rotY;
    holder.rotation.x = rotX;
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(center);
    holder.add(model);
    scene.add(holder);
    // Frame the rotated bounds with a small margin.
    const rotBox = box
      .clone()
      .translate(center.clone().negate())
      .applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(holder.rotation));
    const size = rotBox.getSize(new THREE.Vector3());
    const fovY = THREE.MathUtils.degToRad(camera.fov);
    const fovX = 2 * Math.atan(Math.tan(fovY / 2) * camera.aspect);
    const dist =
      Math.max(size.y / 2 / Math.tan(fovY / 2), size.x / 2 / Math.tan(fovX / 2)) * 1.18;
    camera.position.set(0, dist * 0.16, dist);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  };
  const out: Record<string, string> = {};
  // Guns tilt muzzle-up diagonally (rotX pitches the barrel up after
  // the yaw), like the angled item renders in the Fortnite hotbar.
  out.rifle = shoot(buildRifle(0xd4fc58), 1.17, -0.34, 400, 250);
  out.shotgun = shoot(buildShotgun(0xd4fc58), 1.17, -0.34, 400, 250);
  out.potion = shoot(buildShieldPotion(), 0.55, 0.04, 216, 288);
  envTex.dispose();
  pmrem.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
