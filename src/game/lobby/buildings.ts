import * as THREE from 'three';
import { basicMaterial, standardMaterial } from '../../engine/render/mesh';
import { neonTexture, windowsTexture } from './textures';

export function addBuildings(stage: THREE.Group) {
  // Backdrop buildings with lit windows.
  const winTex = windowsTexture();
  const building = (x: number, z: number, w: number, h: number, ry: number, tint: number) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 2.2),
      standardMaterial({
        map: winTex,
        emissive: 0xffffff,
        emissiveMap: winTex,
        emissiveIntensity: 0.85,
        roughness: 0.95,
        color: tint,
      }),
    );
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    stage.add(m);
  };
  building(-8.5, -9.2, 3, 7, 0.06, 0x8fa3c8);
  building(-5.6, -8.4, 2.6, 5, -0.04, 0xa8bce0);
  building(-3, -9.6, 3.4, 8.5, 0.02, 0x8498bd);
  building(0.2, -10.2, 3.8, 6.5, 0, 0x93a9cf);
  building(3.2, -9.4, 3, 7.5, -0.03, 0x8fa3c8);
  building(6, -8.6, 2.6, 5.2, 0.05, 0xa8bce0);
  building(8.8, -9.4, 3.2, 8, -0.05, 0x8498bd);
  building(-7.6, -4.2, 2.6, 4.6, 0.45, 0x7d92b8);
  building(7.8, -4.6, 2.6, 5.2, -0.45, 0x7d92b8);
}

export function addSigns(stage: THREE.Group) {
  // Neon signs with a dark backing panel.
  const sign = (
    text: string,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    ry: number,
  ) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 1.08, w * 0.27),
      basicMaterial({ color: 0x04060c, transparent: true, opacity: 0.62 }),
    );
    back.position.z = -0.03;
    g.add(back);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w * 0.25),
      basicMaterial({
        map: neonTexture(text, color),
        transparent: true,
        toneMapped: false,
        depthWrite: false,
      }),
    );
    face.renderOrder = 2;
    g.add(face);
    stage.add(g);
  };
  sign('LOOTOPIA', '#ff5da2', -3.6, 3.9, -6.9, 4.6, 0.1);
  sign('LOOT & GO', '#39d5ff', 3.9, 3.0, -7.3, 3.6, -0.12);
  sign('OPEN LATE', '#ffb03a', 5.6, 5.1, -8.6, 3.0, -0.06);
  sign('SHOP', '#5dff8a', -5.8, 2.3, -6.6, 2.2, 0.18);
}
