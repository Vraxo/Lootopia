import * as THREE from 'three';
import type { Collider } from '../physics';
import { makeWorldLabel } from './poi';
import { createSnowTexture } from './textures';
import { makeSnowPine } from './vegetation';

export interface SnowScene {
  update: (dt: number, elapsed: number) => void;
}

export function makeSnowPOI(group: THREE.Group, colliders: Collider[], cx: number, cz: number) {
  let snowPoints: THREE.Points | null = null;
  let snowSpeeds: Float32Array | null = null;
  const snowCx = cx;
  const snowTex = createSnowTexture();
  const snowMat = new THREE.MeshStandardMaterial({
    map: snowTex,
    color: 0xf4f9fe,
    roughness: 0.92,
  });
  const groundDisc = new THREE.Mesh(new THREE.CircleGeometry(15.5, 32), snowMat);
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.set(cx, 0.02, cz);
  groundDisc.receiveShadow = true;
  group.add(groundDisc);
  const inner = new THREE.Mesh(
    new THREE.CircleGeometry(9.5, 28),
    new THREE.MeshStandardMaterial({ map: snowTex, color: 0xf8fcff, roughness: 0.88 }),
  );
  inner.rotation.x = -Math.PI / 2;
  inner.position.set(cx, 0.026, cz);
  inner.receiveShadow = true;
  group.add(inner);
  // Frozen pond
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(4.4, 24),
    new THREE.MeshStandardMaterial({ color: 0xa9d9f2, roughness: 0.16, metalness: 0.1 }),
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(cx - 6.5, 0.028, cz + 5.5);
  pond.receiveShadow = true;
  group.add(pond);
  // Snow drifts
  for (let i = 0; i < 7; i++) {
    const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), snowMat);
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const r = 8 + (i % 3) * 2.4;
    const dsx = 2 + (i % 3),
      dsy = 0.45 + (i % 2) * 0.2,
      dsz = 1.4 + (i % 4) * 0.4;
    drift.scale.set(dsx, dsy, dsz);
    drift.position.set(cx + Math.cos(a) * r, 0.05, cz + Math.sin(a) * r);
    colliders.push({
      kind: 'cylinder',
      x: drift.position.x,
      z: drift.position.z,
      r: Math.max(dsx, dsz) * 0.8,
      minY: -0.3,
      maxY: 0.05 + dsy,
    });
    drift.rotation.y = a;
    drift.receiveShadow = true;
    drift.castShadow = true;
    group.add(drift);
  }
  // Ice rocks
  for (let i = 0; i < 6; i++) {
    const ice = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.7 + (i % 3) * 0.45, 0),
      new THREE.MeshStandardMaterial({ color: 0xcfe6f5, roughness: 0.32, metalness: 0.05 }),
    );
    const a = i * 1.13 + 0.7;
    ice.position.set(
      cx + Math.cos(a) * (6 + (i % 4) * 2.2),
      0.4,
      cz + Math.sin(a) * (6 + (i % 4) * 2.2),
    );
    ice.scale.y = 0.65;
    ice.rotation.y = a * 2;
    colliders.push({
      kind: 'cylinder',
      x: ice.position.x,
      z: ice.position.z,
      r: (0.7 + (i % 3) * 0.45) * 0.95,
      minY: 0,
      maxY: 0.4 + (0.7 + (i % 3) * 0.45) * 0.65,
    });
    ice.castShadow = true;
    ice.receiveShadow = true;
    group.add(ice);
  }
  // Snowy pines around the clearing
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const r = 10.5 + (i % 4) * 1.6;
    makeSnowPine(group, colliders, cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0.8 + (i % 3) * 0.3);
  }
  // Cabin with a snow-covered roof
  const cabin = new THREE.Group();
  const walls = new THREE.Mesh(
    new THREE.BoxGeometry(5, 2.8, 4),
    new THREE.MeshStandardMaterial({ color: 0x8a5f3c, roughness: 0.95 }),
  );
  walls.position.y = 1.4;
  walls.castShadow = true;
  walls.receiveShadow = true;
  cabin.add(walls);
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(4.4, 2.2, 4),
    new THREE.MeshStandardMaterial({ color: 0xf2f8fc, roughness: 0.9 }),
  );
  roof.position.y = 3.9;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  cabin.add(roof);
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1.9, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 }),
  );
  door.position.set(0, 0.95, 2.02);
  cabin.add(door);
  cabin.position.set(cx + 5, 0, cz - 4);
  cabin.rotation.y = 0.5;
  group.add(cabin);
  colliders.push(
    { kind: 'box', x: cx + 5, z: cz - 4, halfX: 2.5, halfZ: 2, yaw: 0.5, minY: 0, maxY: 2.8 },
    { kind: 'cylinder', x: cx + 5, z: cz - 4, r: 3.2, minY: 2.8, maxY: 5 },
  );
  // Snowman
  const snowman = new THREE.Group();
  const baseBall = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), snowMat);
  baseBall.position.y = 0.5;
  const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10), snowMat);
  headBall.position.y = 1.18;
  baseBall.castShadow = headBall.castShadow = true;
  snowman.add(baseBall, headBall);
  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.42, 8),
    new THREE.MeshStandardMaterial({ color: 0xe67e22, roughness: 0.8 }),
  );
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.18, 0.5);
  snowman.add(nose);
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 });
  for (const ex of [-0.13, 0.13]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), eyeMat);
    eye.position.set(ex, 1.3, 0.33);
    snowman.add(eye);
  }
  snowman.position.set(cx - 2.5, 0, cz + 2.5);
  snowman.rotation.y = 0.7;
  group.add(snowman);
  colliders.push({
    kind: 'cylinder',
    x: cx - 2.5,
    z: cz + 2.5,
    r: 0.6,
    minY: 0,
    maxY: 1.6,
  });
  const label = makeWorldLabel('FROSTY PEAKS');
  label.position.set(cx, 8, cz);
  group.add(label);
  // Gentle falling snow over the clearing
  const COUNT = 550;
  const positions = new Float32Array(COUNT * 3);
  snowSpeeds = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = cx + (Math.random() - 0.5) * 34;
    positions[i * 3 + 1] = Math.random() * 13;
    positions[i * 3 + 2] = cz + (Math.random() - 0.5) * 34;
    snowSpeeds[i] = 0.8 + Math.random() * 1.1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  snowPoints = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.16,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  snowPoints.frustumCulled = false;
  group.add(snowPoints);
  return {
    update(dt: number, elapsed: number) {
      if (!snowPoints || !snowSpeeds) return;
      const pos = snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < snowSpeeds.length; i++) {
        arr[i * 3 + 1] -= snowSpeeds[i] * dt;
        arr[i * 3] += Math.sin(elapsed * 1.4 + i * 1.7) * dt * 0.4;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] += 13;
        if (arr[i * 3] < snowCx - 17) arr[i * 3] += 34;
        else if (arr[i * 3] > snowCx + 17) arr[i * 3] -= 34;
      }
      pos.needsUpdate = true;
    },
  };
}
