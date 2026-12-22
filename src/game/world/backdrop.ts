import * as THREE from 'three';
import type { Collider } from '../physics';
import { createRng } from './terrainHeight';
import { createRockTexture } from './textures';

/** Low sculpted coastal bluffs leaving wide scenic ocean and sky vistas around the island. */
export function buildCoastalBluffs(group: THREE.Group, colliders: Collider[]) {
  const rockTex = createRockTexture();
  const rng = createRng(4419);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = 82 + rng() * 8;
    const h = 3.8 + rng() * 5.0;
    // Leave wide scenic coastal gaps along the cardinal axes (+Z spawn vista, -Z, ±X)
    const isVistaGap = i % 3 === 1 || Math.abs(Math.sin(a)) < 0.28 || Math.abs(Math.cos(a)) < 0.28;
    if (isVistaGap) continue;
    const cliffGeo = new THREE.DodecahedronGeometry(10, 1);
    const cp = cliffGeo.getAttribute('position') as THREE.BufferAttribute;
    cliffGeo.computeVertexNormals();
    const cn = cliffGeo.getAttribute('normal') as THREE.BufferAttribute;
    const cCols = new Float32Array(cp.count * 3);
    const baseRock = new THREE.Color(i % 3 === 0 ? 0x9b8c76 : 0x827d73);
    const capMoss = new THREE.Color(0x5ea13e);
    const cTmp = new THREE.Color();
    for (let v = 0; v < cp.count; v++) {
      const ny = cn.getY(v);
      cTmp.copy(baseRock).lerp(capMoss, Math.max(0, Math.min(1, (ny - 0.58) / 0.25)) * 0.8);
      cCols[v * 3] = cTmp.r;
      cCols[v * 3 + 1] = cTmp.g;
      cCols[v * 3 + 2] = cTmp.b;
    }
    cliffGeo.setAttribute('color', new THREE.BufferAttribute(cCols, 3));

    const rock = new THREE.Mesh(
      cliffGeo,
      new THREE.MeshStandardMaterial({
        map: rockTex,
        vertexColors: true,
        roughness: 0.96,
      }),
    );
    const sx = 0.85 + rng() * 0.65;
    const sz = 0.9 + rng() * 0.85;
    rock.scale.set(sx, h / 10, sz);
    rock.position.set(Math.cos(a) * r, h * 0.42, Math.sin(a) * r);
    colliders.push({
      kind: 'cylinder',
      x: rock.position.x,
      z: rock.position.z,
      r: 10 * ((sx + sz) / 2) * 0.92,
      minY: -h,
      maxY: h * 1.45,
    });
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }
}

/** Distant shimmering sea, shallow turquoise coastal ring, rolling hills, and storm ring. */
export function buildBackdrop(group: THREE.Group) {
  const rng = createRng(9102);

  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({
      color: 0x1ea0cf,
      roughness: 0.18,
      metalness: 0.12,
    }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -4.2;
  group.add(sea);

  // Shallow luminous turquoise water ring framing the island shoreline
  const shallows = new THREE.Mesh(
    new THREE.RingGeometry(82, 114, 64),
    new THREE.MeshBasicMaterial({
      color: 0x4fd1e8,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
  );
  shallows.rotation.x = -Math.PI / 2;
  shallows.position.y = -4.08;
  group.add(shallows);

  // Distant gentle horizon hills (kept low so the wide azure sky & clouds dominate the frame)
  const hillGeo = new THREE.SphereGeometry(1, 14, 10);
  const hillMat1 = new THREE.MeshStandardMaterial({ color: 0x5aa674, roughness: 0.96 });
  const hillMat2 = new THREE.MeshStandardMaterial({ color: 0x6ab39b, roughness: 0.98 });
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + (rng() - 0.5) * 0.16;
    const dist = 195 + (i % 2) * 38 + rng() * 20;
    const hill = new THREE.Mesh(hillGeo, i % 2 === 0 ? hillMat1 : hillMat2);
    const rx = 24 + rng() * 18;
    const ry = 10 + rng() * 7;
    const rz = 20 + rng() * 16;
    hill.scale.set(rx, ry, rz);
    hill.position.set(Math.cos(a) * dist, -6 + ry * 0.25, Math.sin(a) * dist);
    group.add(hill);
  }

  // Storm boundary / horizon ring.
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(58, 0.22, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0x78d6e8, transparent: true, opacity: 0.42 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.35;
  ring.name = 'stormRing';
  group.add(ring);
}
