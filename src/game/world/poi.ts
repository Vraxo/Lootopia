import * as THREE from 'three';
import type { Collider } from '../physics';

export function makePOI(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  name: string,
  color: number,
) {
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(12, 15, 0.35, 8),
    new THREE.MeshStandardMaterial({ color: 0xa8ad68, roughness: 1 }),
  );
  base.position.set(x, 0.15, z);
  base.receiveShadow = true;
  group.add(base);
  // The 8-sided frustum (r=12 top, r=15 bottom, top y=0.325) as
  // concentric support rings approximating its slope.
  for (const ring of [
    { r: 12.2, top: 0.325 },
    { r: 13.4, top: 0.24 },
    { r: 14.6, top: 0.12 },
  ])
    colliders.push({ kind: 'cylinder', x, z, r: ring.r, minY: -0.4, maxY: ring.top });
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 0.06, 23),
    new THREE.MeshStandardMaterial({ color: 0xcaa66b, roughness: 1 }),
  );
  path.position.set(x * 0.5, 0.05, z * 0.5);
  path.rotation.y = Math.atan2(x, z);
  group.add(path);
  for (let i = 0; i < 5; i++) {
    const w = 3 + Math.random() * 2,
      h = 2.5 + Math.random() * 2.5,
      d = 3 + Math.random() * 2;
    const building = new THREE.Group();
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: i % 2 ? color : 0xead9b8, roughness: 0.92 }),
    );
    wall.position.y = h / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    building.add(wall);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(w, d) * 0.75, 1.8, 4),
      new THREE.MeshStandardMaterial({ color: 0x9a5638, roughness: 0.9 }),
    );
    roof.position.y = h + 0.5;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    building.add(roof);
    const bx = x + (Math.random() - 0.5) * 12,
      bz = z + (Math.random() - 0.5) * 12;
    const yaw = Math.random() * Math.PI;
    building.position.set(bx, 0, bz);
    building.rotation.y = yaw;
    group.add(building);
    colliders.push(
      { kind: 'box', x: bx, z: bz, halfX: w / 2, halfZ: d / 2, yaw, minY: 0, maxY: h },
      {
        kind: 'cylinder',
        x: bx,
        z: bz,
        r: Math.max(w, d) * 0.62,
        minY: h,
        maxY: h + 1.4,
      },
    );
  }
  const label = makeWorldLabel(name);
  label.position.set(x, 8, z);
  group.add(label);
}

export function makeWorldLabel(text: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'rgba(12,20,19,.6)';
  c.fillRect(0, 0, 512, 96);
  c.fillStyle = '#d8fc66';
  c.font = 'bold 48px Arial';
  c.textAlign = 'center';
  c.fillText(text, 256, 64);
  const tex = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 2.25),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.userData.billboard = true;
  return mesh;
}
