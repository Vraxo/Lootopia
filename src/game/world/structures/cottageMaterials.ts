import * as THREE from 'three';
import { makeCanvasTexture } from '../../../engine/render/canvasTexture';
import { createSurfaceMaterial } from '../surface/materials';

/** Shared, cached materials for every structure built from MeshKit. */

/** Painted interior seen through the panes: curtains, lamp glow and a dark room. */
function createWindowTexture() {
  return makeCanvasTexture(128, 128, (g) => {
    const room = g.createRadialGradient(72, 60, 6, 64, 64, 90);
    room.addColorStop(0, '#8a6a3c');
    room.addColorStop(0.45, '#3d3122');
    room.addColorStop(1, '#14161a');
    g.fillStyle = room;
    g.fillRect(0, 0, 128, 128);
    for (const side of [0, 1]) {
      for (let i = 0; i < 6; i++) {
        const w = 40 - i * 6;
        g.fillStyle = i % 2 ? 'rgba(196,186,166,0.85)' : 'rgba(158,146,126,0.9)';
        g.beginPath();
        const x0 = side ? 128 : 0;
        const s = side ? -1 : 1;
        g.moveTo(x0, 0);
        g.lineTo(x0 + s * w, 0);
        g.quadraticCurveTo(x0 + s * w * 0.95, 60, x0 + s * w * 0.34, 92);
        g.lineTo(x0 + s * w * 0.5, 128);
        g.lineTo(x0, 128);
        g.fill();
      }
    }
  });
}

let shared: Record<string, THREE.Material> | null = null;

/** One material per surface; every building in the world shares them. */
export function structureMaterials() {
  if (shared) return shared;
  const glassMap = createWindowTexture();
  const glass = new THREE.MeshStandardMaterial({
    map: glassMap,
    emissiveMap: glassMap,
    emissive: 0xffffff,
    emissiveIntensity: 0.22,
    roughness: 0.08,
    metalness: 0,
    envMapIntensity: 1.5,
    vertexColors: true,
  });
  glass.userData.noShadow = true;
  shared = {
    paint: createSurfaceMaterial('paint', { vertexColors: true }),
    wood: createSurfaceMaterial('wood', { vertexColors: true }),
    shingles: createSurfaceMaterial('shingles', { vertexColors: true, normalScale: 1.2 }),
    stone: createSurfaceMaterial('fieldstone', { vertexColors: true, normalScale: 1.2 }),
    brick: createSurfaceMaterial('brick', { vertexColors: true }),
    snow: createSurfaceMaterial('snow', { vertexColors: true }),
    glass,
    metal: new THREE.MeshStandardMaterial({
      color: 0x34322f,
      roughness: 0.52,
      metalness: 0.75,
      vertexColors: true,
    }),
    lamp: new THREE.MeshStandardMaterial({
      color: 0xffb066,
      emissive: 0xffb066,
      emissiveIntensity: 1.6,
      roughness: 0.4,
      vertexColors: true,
    }),
  };
  return shared;
}
