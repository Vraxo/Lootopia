import * as THREE from 'three';
import type { Collider } from '../../physics';
import { createRng, terrainHeightAt } from '../terrainHeight';
import { createLogCabinTexture, createRockTexture } from '../textures';

/** Curved packed blue-grey slush footpath winding through Frosty Peaks. */
export function buildSnowFootpath(group: THREE.Group, cx: number, cz: number) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0.0, 'rgba(130,165,205,0.0)');
  g.addColorStop(0.24, 'rgba(128,162,202,0.58)');
  g.addColorStop(0.5, 'rgba(108,142,184,0.75)');
  g.addColorStop(0.76, 'rgba(128,162,202,0.58)');
  g.addColorStop(1.0, 'rgba(130,165,205,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const rng = createRng(5111);
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(220,238,255,0.35)' : 'rgba(72,102,142,0.28)';
    ctx.fillRect(20 + rng() * 88, rng() * 128, 4 + rng() * 12, 3 + rng() * 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  const pts = [
    new THREE.Vector3(cx - 11.5, 0, cz + 11.0),
    new THREE.Vector3(cx - 3.5, 0, cz + 6.5),
    new THREE.Vector3(cx + 1.5, 0, cz + 1.5),
    new THREE.Vector3(cx + 3.4, 0, cz - 1.2),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = 36;
  const halfW = 1.45;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const nx = -tan.z;
    const nz = tan.x;
    const lx = p.x - nx * halfW;
    const lz = p.z - nz * halfW;
    const rx = p.x + nx * halfW;
    const rz = p.z + nz * halfW;
    const off = i * 6;
    positions[off] = lx;
    positions[off + 1] = terrainHeightAt(lx, lz) + 0.032;
    positions[off + 2] = lz;
    positions[off + 3] = rx;
    positions[off + 4] = terrainHeightAt(rx, rz) + 0.032;
    positions[off + 5] = rz;
    const uo = i * 4;
    uvs[uo] = 0;
    uvs[uo + 1] = t * 5;
    uvs[uo + 2] = 1;
    uvs[uo + 3] = t * 5;
    if (i < segs) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      roughness: 0.48,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  mesh.receiveShadow = true;
  group.add(mesh);
}

/** Detailed alpine log cabin with snow-blanketed gabled roof, glowing windows, icicles, and chimney smoke. */
export function buildAlpineCabin(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  yaw: number,
  snowMat: THREE.Material,
): THREE.Group[] {
  const cabin = new THREE.Group();
  const logTex = createLogCabinTexture();
  const wallMat = new THREE.MeshStandardMaterial({ map: logTex, roughness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x4b3120, roughness: 0.94 });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: createRockTexture(),
    color: 0x7e8896,
    roughness: 0.92,
  });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0xff9d2e,
    emissiveIntensity: 1.45,
    roughness: 0.25,
  });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.34, 4.3), stoneMat);
  plinth.position.y = 0.17;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  cabin.add(plinth);

  const walls = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.7, 4.0), wallMat);
  walls.position.y = 1.65;
  walls.castShadow = true;
  walls.receiveShadow = true;
  cabin.add(walls);

  for (const cx of [-2.48, 2.48]) {
    for (const cz of [-1.98, 1.98]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.85, 8), trimMat);
      post.position.set(cx, 1.72, cz);
      post.castShadow = true;
      cabin.add(post);
    }
  }

  const roofUnder = new THREE.Mesh(new THREE.ConeGeometry(4.65, 2.1, 4), trimMat);
  roofUnder.position.y = 3.92;
  roofUnder.rotation.y = Math.PI / 4;
  roofUnder.scale.set(1.06, 1, 0.92);
  roofUnder.castShadow = true;
  cabin.add(roofUnder);

  const roofSnow = new THREE.Mesh(new THREE.ConeGeometry(4.78, 2.15, 4), snowMat);
  roofSnow.position.y = 4.09;
  roofSnow.rotation.y = Math.PI / 4;
  roofSnow.scale.set(1.06, 0.96, 0.92);
  roofSnow.castShadow = true;
  roofSnow.receiveShadow = true;
  cabin.add(roofSnow);

  const icicleMat = new THREE.MeshStandardMaterial({
    color: 0xc9ecff,
    roughness: 0.14,
    metalness: 0.08,
    transparent: true,
    opacity: 0.88,
  });
  for (let i = -2; i <= 2; i++) {
    const ic = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.36 + Math.abs(i % 2) * 0.18, 6),
      icicleMat,
    );
    ic.rotation.x = Math.PI;
    ic.position.set(i * 0.92, 2.88, 2.55);
    cabin.add(ic);
  }

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.76, 2.2, 0.76), stoneMat);
  chimney.position.set(-1.55, 4.3, -0.75);
  chimney.castShadow = true;
  cabin.add(chimney);
  const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.92), snowMat);
  chimCap.position.set(-1.55, 5.42, -0.75);
  cabin.add(chimCap);

  const smokePuffs: THREE.Group[] = [];
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xeaf4ff,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  for (let i = 0; i < 4; i++) {
    const sg = new THREE.Group();
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.28 + i * 0.08, 10, 8), smokeMat);
    sg.add(puff);
    sg.position.set(-1.55, 5.65 + i * 0.7, -0.75);
    cabin.add(sg);
    smokePuffs.push(sg);
  }

  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.24, 2.1, 0.16), trimMat);
  doorFrame.position.set(0, 1.38, 2.02);
  cabin.add(doorFrame);
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 1.88, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x5c3720, roughness: 0.88 }),
  );
  door.position.set(0, 1.32, 2.08);
  cabin.add(door);
  const step = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, 0.78), trimMat);
  step.position.set(0, 0.12, 2.38);
  step.castShadow = true;
  step.receiveShadow = true;
  cabin.add(step);

  const addWindow = (wx: number, wy: number, wz: number, rotY: number) => {
    const wg = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.94, 0.14), trimMat);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.72, 0.16), windowMat);
    const barV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.76, 0.19), trimMat);
    const barH = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.19), trimMat);
    wg.add(frame, pane, barV, barH);
    wg.position.set(wx, wy, wz);
    wg.rotation.y = rotY;
    cabin.add(wg);
  };
  addWindow(-1.55, 1.65, 2.02, 0);
  addWindow(1.55, 1.65, 2.02, 0);
  addWindow(2.52, 1.65, 0, Math.PI / 2);
  addWindow(-2.52, 1.65, 0, Math.PI / 2);

  const cabinLight = new THREE.PointLight(0xffb454, 4.2, 10);
  cabinLight.position.set(0, 2.0, 2.9);
  cabin.add(cabinLight);

  cabin.position.set(x, 0, z);
  cabin.rotation.y = yaw;
  group.add(cabin);
  colliders.push(
    { kind: 'box', x, z, halfX: 2.6, halfZ: 2.1, yaw, minY: 0, maxY: 3.0 },
    { kind: 'cylinder', x, z, r: 3.3, minY: 3.0, maxY: 5.2 },
  );
  return smokePuffs;
}

/** Cozy upgraded snowman with scarf, twig arms, coal buttons, and top hat. */
export function buildSnowman(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  snowMat: THREE.Material,
) {
  const snowman = new THREE.Group();
  const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), snowMat);
  b1.position.y = 0.48;
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), snowMat);
  b2.position.y = 1.12;
  const b3 = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), snowMat);
  b3.position.y = 1.64;
  b1.castShadow = b2.castShadow = b3.castShadow = true;
  snowman.add(b1, b2, b3);

  const scarfMat = new THREE.MeshStandardMaterial({ color: 0xd9383a, roughness: 0.9 });
  const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 18), scarfMat);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.y = 1.4;
  const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.05), scarfMat);
  scarfTail.position.set(0.2, 1.24, 0.24);
  scarfTail.rotation.z = -0.22;
  snowman.add(scarfRing, scarfTail);

  const hatMat = new THREE.MeshStandardMaterial({ color: 0x22262f, roughness: 0.78 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 14), hatMat);
  brim.position.y = 1.88;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.34, 14), hatMat);
  crown.position.y = 2.07;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.23, 0.07, 14), scarfMat);
  band.position.y = 1.94;
  snowman.add(brim, crown, band);

  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.065, 0.34, 8),
    new THREE.MeshStandardMaterial({ color: 0xf27d1f, roughness: 0.75 }),
  );
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.64, 0.41);
  snowman.add(nose);
  const coalMat = new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.6 });
  for (const ex of [-0.1, 0.1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), coalMat);
    eye.position.set(ex, 1.73, 0.26);
    snowman.add(eye);
  }
  for (const by of [1.22, 1.05, 0.88]) {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), coalMat);
    btn.position.set(0, by, 0.4);
    snowman.add(btn);
  }

  const twigMat = new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.96 });
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.038, 0.72, 6), twigMat);
    arm.position.set(side * 0.56, 1.24, 0);
    arm.rotation.z = side * 1.1;
    snowman.add(arm);
  }

  snowman.position.set(x, 0, z);
  snowman.rotation.y = 0.7;
  group.add(snowman);
  colliders.push({ kind: 'cylinder', x, z, r: 0.62, minY: 0, maxY: 2.2 });
}
