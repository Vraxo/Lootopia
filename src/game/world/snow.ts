import * as THREE from 'three';
import type { Collider } from '../physics';
import { makeWorldLabel } from './poi';
import {
  createGlacierCliffGeometry,
  createSnowDriftGeometry,
  createSnowRockGeometry,
} from './snow/snowFormations';
import { buildAlpineCabin, buildSnowFootpath, buildSnowman } from './snow/snowStructures';
import { terrainHeightAt } from './terrainHeight';
import {
  createFrozenIceTexture,
  createRockTexture,
  createSnowflakeTexture,
  createSnowNormalTexture,
  createSnowTexture,
} from './textures';
import { makeSnowPine } from './vegetation';

export interface SnowScene {
  update: (dt: number, elapsed: number) => void;
}

export function makeSnowPOI(
  group: THREE.Group,
  colliders: Collider[],
  cx: number,
  cz: number,
): SnowScene {
  const snowCx = cx;
  const snowTex = createSnowTexture();
  const snowNormal = createSnowNormalTexture();
  const snowMat = new THREE.MeshStandardMaterial({
    map: snowTex,
    normalMap: snowNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0xf4f9ff,
    roughness: 0.82,
    metalness: 0.02,
  });

  // Subtle cool arctic sky-bounce fill light for iconic Fortnite blue-lavender snow shadows
  const arcticFill = new THREE.PointLight(0x7cc4ff, 5.0, 28, 1.2);
  arcticFill.position.set(cx - 4, 8, cz + 4);
  group.add(arcticFill);

  const groundDisc = new THREE.Mesh(new THREE.CircleGeometry(15.2, 40), snowMat);
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.set(cx, 0.018, cz);
  groundDisc.receiveShadow = true;
  group.add(groundDisc);

  buildSnowFootpath(group, cx, cz);

  const pondIceTex = createFrozenIceTexture();
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(4.4, 36),
    new THREE.MeshStandardMaterial({ map: pondIceTex, roughness: 0.1, metalness: 0.16 }),
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(cx - 6.5, 0.028, cz + 5.5);
  pond.receiveShadow = true;
  group.add(pond);

  const rimGeo = new THREE.TorusGeometry(4.45, 0.28, 10, 36);
  rimGeo.rotateX(Math.PI / 2);
  const pondRim = new THREE.Mesh(rimGeo, snowMat);
  pondRim.position.set(cx - 6.5, 0.03, cz + 5.5);
  pondRim.scale.y = 0.55;
  pondRim.receiveShadow = true;
  group.add(pondRim);

  const driftGeo = createSnowDriftGeometry();
  const driftMat = new THREE.MeshStandardMaterial({
    map: snowTex,
    normalMap: snowNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    vertexColors: true,
    roughness: 0.85,
  });
  for (let i = 0; i < 8; i++) {
    const drift = new THREE.Mesh(driftGeo, driftMat);
    const a = (i / 8) * Math.PI * 2 + 0.35;
    const r = 8.4 + (i % 3) * 2.2;
    const dsx = 2.1 + (i % 3) * 0.8;
    const dsy = 0.55 + (i % 2) * 0.25;
    const dsz = 1.45 + (i % 4) * 0.35;
    drift.scale.set(dsx, dsy, dsz);
    drift.position.set(cx + Math.cos(a) * r, 0.02, cz + Math.sin(a) * r);
    drift.rotation.y = a;
    drift.receiveShadow = true;
    drift.castShadow = true;
    group.add(drift);
    colliders.push({
      kind: 'cylinder',
      x: drift.position.x,
      z: drift.position.z,
      r: Math.max(dsx, dsz) * 0.72,
      minY: -0.3,
      maxY: dsy * 0.85,
    });
  }

  const iceCliffMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.16,
    metalness: 0.08,
    emissive: 0x0b3a7d,
    emissiveIntensity: 0.22,
  });
  const glaciers = [
    { ox: 11.8, oz: -10.2, sx: 4.8, sy: 9.2, sz: 4.2, rot: -0.65, seed: 1.2 },
    { ox: 14.5, oz: -5.4, sx: 3.6, sy: 7.4, sz: 3.4, rot: -1.1, seed: 3.4 },
    { ox: 6.2, oz: -13.6, sx: 4.2, sy: 6.8, sz: 3.8, rot: -0.35, seed: 5.1 },
  ];
  for (const g of glaciers) {
    const gx = cx + g.ox;
    const gz = cz + g.oz;
    const gy = terrainHeightAt(gx, gz);
    const cliff = new THREE.Mesh(createGlacierCliffGeometry(g.seed), iceCliffMat);
    cliff.position.set(gx, gy - 0.35, gz);
    cliff.scale.set(g.sx, g.sy, g.sz);
    cliff.rotation.y = g.rot;
    cliff.castShadow = true;
    cliff.receiveShadow = true;
    group.add(cliff);

    const cap = new THREE.Mesh(driftGeo, snowMat);
    cap.position.set(gx, gy + g.sy - 0.55, gz);
    cap.scale.set(g.sx * 0.78, 0.75, g.sz * 0.55);
    cap.rotation.y = g.rot;
    cap.castShadow = true;
    cap.receiveShadow = true;
    group.add(cap);

    colliders.push({
      kind: 'cylinder',
      x: gx,
      z: gz,
      r: Math.max(g.sx, g.sz) * 0.72,
      minY: gy - 0.5,
      maxY: gy + g.sy,
    });
  }

  const snowRockGeo = createSnowRockGeometry();
  const snowRockMat = new THREE.MeshStandardMaterial({
    map: createRockTexture(),
    vertexColors: true,
    roughness: 0.88,
  });
  for (let i = 0; i < 6; i++) {
    const rockR = 0.75 + (i % 3) * 0.42;
    const rock = new THREE.Mesh(snowRockGeo, snowRockMat);
    const a = i * 1.13 + 0.7;
    const rx = cx + Math.cos(a) * (6.2 + (i % 4) * 2.1);
    const rz = cz + Math.sin(a) * (6.2 + (i % 4) * 2.1);
    rock.position.set(rx, 0.36, rz);
    rock.scale.setScalar(rockR);
    rock.rotation.y = a * 2;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
    colliders.push({
      kind: 'cylinder',
      x: rx,
      z: rz,
      r: rockR * 0.95,
      minY: 0,
      maxY: 0.36 + rockR * 0.65,
    });
  }

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const r = 10.6 + (i % 4) * 1.6;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    if (Math.hypot(px - (cx + 11.8), pz - (cz - 10.2)) < 4.5) continue;
    makeSnowPine(group, colliders, px, pz, 0.85 + (i % 3) * 0.3);
  }

  const smokePuffs = buildAlpineCabin(group, colliders, cx + 5, cz - 4, 0.5, snowMat);
  buildSnowman(group, colliders, cx - 2.5, cz + 2.5, snowMat);

  const label = makeWorldLabel('FROSTY PEAKS');
  label.position.set(cx, 8.8, cz);
  group.add(label);

  const COUNT = 620;
  const positions = new Float32Array(COUNT * 3);
  const snowSpeeds = new Float32Array(COUNT);
  const snowPhases = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = cx + (Math.random() - 0.5) * 34;
    positions[i * 3 + 1] = Math.random() * 14;
    positions[i * 3 + 2] = cz + (Math.random() - 0.5) * 34;
    snowSpeeds[i] = 0.75 + Math.random() * 1.15;
    snowPhases[i] = Math.random() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const flakeTex = createSnowflakeTexture();
  const snowPoints = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      map: flakeTex,
      color: 0xf4faff,
      size: 0.28,
      transparent: true,
      opacity: 0.85,
      alphaTest: 0.02,
      depthWrite: false,
    }),
  );
  snowPoints.frustumCulled = false;
  group.add(snowPoints);

  return {
    update(dt: number, elapsed: number) {
      const pos = snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < snowSpeeds.length; i++) {
        const p = snowPhases[i];
        arr[i * 3 + 1] -= snowSpeeds[i] * dt;
        arr[i * 3] += Math.sin(elapsed * 1.1 + p) * dt * 0.45;
        arr[i * 3 + 2] += Math.cos(elapsed * 0.9 + p) * dt * 0.25;
        if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] += 14;
        if (arr[i * 3] < snowCx - 17) arr[i * 3] += 34;
        else if (arr[i * 3] > snowCx + 17) arr[i * 3] -= 34;
      }
      pos.needsUpdate = true;

      for (let i = 0; i < smokePuffs.length; i++) {
        const cycle = (elapsed * 0.45 + i / smokePuffs.length) % 1;
        smokePuffs[i].position.y = 5.6 + cycle * 2.8;
        smokePuffs[i].position.x = -1.55 + Math.sin(elapsed * 0.9 + i) * 0.18 + cycle * 0.6;
        smokePuffs[i].scale.setScalar(0.65 + cycle * 1.35);
      }
    },
  };
}
