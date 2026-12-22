import * as THREE from 'three';
import type { Collider } from '../physics';
import { makeWorldLabel } from './poi';
import { createRng, terrainHeightAt } from './terrainHeight';
import {
  createFrozenIceTexture,
  createLogCabinTexture,
  createRockTexture,
  createSnowflakeTexture,
  createSnowNormalTexture,
  createSnowTexture,
} from './textures';
import { makeSnowPine } from './vegetation';

export interface SnowScene {
  update: (dt: number, elapsed: number) => void;
}

/** Smoothly sculpted snowdrift with cool periwinkle shadowed base -> bright white sunlit crest. */
function createSnowDriftGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 18, 12);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const baseCol = new THREE.Color(0xa6c5e8);
  const topCol = new THREE.Color(0xf6fbff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const wave = 0.92 + 0.1 * Math.sin(x * 3.1 + z * 2.4);
    x *= wave;
    z *= wave;
    y = Math.max(-0.18, y * wave);
    pos.setXYZ(i, x, y, z);
    const t = Math.max(0, Math.min(1, (y + 0.12) / 1.05));
    tmp.copy(baseCol).lerp(topCol, t);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Dramatic Fortnite Chapter 4 glacial ice monolith geometry:
 * faceted deep-cobalt lower base transitioning to luminous cerulean walls.
 */
function createGlacierCliffGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.76, 1.08, 1.0, 7, 4);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i) + 0.5; // origin at base
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const facet = 0.88 + 0.18 * Math.sin(ang * 3 + seed) + 0.08 * Math.cos(y * 5.2 + seed);
    x *= facet;
    z *= facet * 0.65; // slab-like dramatic glacial cliff wall
    // Slightly slant upper crest organically
    const ySlant = y + (y > 0.85 ? Math.sin(ang + seed) * 0.08 : 0);
    pos.setXYZ(i, x, ySlant, z);
  }
  geo.computeVertexNormals();
  const cols = new Float32Array(pos.count * 3);
  const deepCobalt = new THREE.Color(0x1158b8);
  const midCerulean = new THREE.Color(0x2d8ee6);
  const topFrost = new THREE.Color(0xa6e0ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, pos.getY(i)));
    if (t < 0.55) tmp.copy(deepCobalt).lerp(midCerulean, t / 0.55);
    else tmp.copy(midCerulean).lerp(topFrost, (t - 0.55) / 0.45);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Dark alpine basalt boulder heavily dusted with crisp snow on upward faces. */
function createSnowRockGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n = 0.86 + 0.16 * Math.sin(x * 3.1 + z * 2.5) + 0.08 * Math.cos(y * 4.2 - x * 1.9);
    pos.setXYZ(i, x * n * 1.15, y * n * 0.72, z * n);
  }
  geo.computeVertexNormals();
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const basaltDark = new THREE.Color(0x3a4352);
  const basaltMid = new THREE.Color(0x5a6575);
  const snowCap = new THREE.Color(0xeef6ff);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = norm.getY(i);
    const hT = Math.max(0, Math.min(1, (pos.getY(i) + 0.6) / 1.2));
    tmp.copy(basaltDark).lerp(basaltMid, hT);
    const cap = Math.max(0, Math.min(1, (ny - 0.45) / 0.25));
    tmp.lerp(snowCap, cap * 0.94);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

/** Curved packed blue-grey slush footpath winding through Frosty Peaks. */
function buildSnowFootpath(group: THREE.Group, cx: number, cz: number) {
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
function buildAlpineCabin(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  yaw: number,
  snowMat: THREE.Material,
): THREE.Group[] {
  const cabin = new THREE.Group();
  const logTex = createLogCabinTexture();
  const wallMat = new THREE.MeshStandardMaterial({
    map: logTex,
    roughness: 0.9,
  });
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

  // Stone foundation plinth so logs stay grounded cleanly
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.34, 4.3), stoneMat);
  plinth.position.y = 0.17;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  cabin.add(plinth);

  // Horizontal timber log walls
  const walls = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.7, 4.0), wallMat);
  walls.position.y = 1.65;
  walls.castShadow = true;
  walls.receiveShadow = true;
  cabin.add(walls);

  // Corner interlocking log posts for authentic log-cabin silhouette
  for (const cx of [-2.48, 2.48]) {
    for (const cz of [-1.98, 1.98]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.85, 8), trimMat);
      post.position.set(cx, 1.72, cz);
      post.castShadow = true;
      cabin.add(post);
    }
  }

  // Overhanging gabled timber roof + thick rounded snow blanket on top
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

  // Cute glossy icicles hanging subtly along the front & back eaves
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

  // Stone chimney with snow rim
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.76, 2.2, 0.76), stoneMat);
  chimney.position.set(-1.55, 4.3, -0.75);
  chimney.castShadow = true;
  cabin.add(chimney);
  const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.92), snowMat);
  chimCap.position.set(-1.55, 5.42, -0.75);
  cabin.add(chimCap);

  // Animated rising soft smoke puffs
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

  // Framed wooden door + wooden porch step + warm lantern glow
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

  // Warm glowing mullioned windows on front and side walls (warm/cool contrast!)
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

  // Soft warm hearth glow spilling subtly onto snow by the cabin door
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
function buildSnowman(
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

  // Cozy crimson knitted scarf
  const scarfMat = new THREE.MeshStandardMaterial({ color: 0xd9383a, roughness: 0.9 });
  const scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 18), scarfMat);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.y = 1.4;
  const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.05), scarfMat);
  scarfTail.position.set(0.2, 1.24, 0.24);
  scarfTail.rotation.z = -0.22;
  snowman.add(scarfRing, scarfTail);

  // Dark top hat with red band
  const hatMat = new THREE.MeshStandardMaterial({ color: 0x22262f, roughness: 0.78 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 14), hatMat);
  brim.position.y = 1.88;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.23, 0.34, 14), hatMat);
  crown.position.y = 2.07;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.23, 0.07, 14), scarfMat);
  band.position.y = 1.94;
  snowman.add(brim, crown, band);

  // Carrot nose, coal eyes & buttons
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

  // Twig arms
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

export function makeSnowPOI(group: THREE.Group, colliders: Collider[], cx: number, cz: number) {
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

  // Sculpted snow clearing pad (blends smoothly with the surrounding terrain snow splat)
  const groundDisc = new THREE.Mesh(new THREE.CircleGeometry(15.2, 40), snowMat);
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.set(cx, 0.018, cz);
  groundDisc.receiveShadow = true;
  group.add(groundDisc);

  // Curved packed slush/icy footpath winding past the pond to the cabin
  buildSnowFootpath(group, cx, cz);

  // Glossy cracked translucent glacial frozen pond with soft snow rim
  const pondIceTex = createFrozenIceTexture();
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(4.4, 36),
    new THREE.MeshStandardMaterial({
      map: pondIceTex,
      roughness: 0.1,
      metalness: 0.16,
    }),
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(cx - 6.5, 0.028, cz + 5.5);
  pond.receiveShadow = true;
  group.add(pond);

  // Soft snowbank collar hugging the pond shoreline
  const rimGeo = new THREE.TorusGeometry(4.45, 0.28, 10, 36);
  rimGeo.rotateX(Math.PI / 2);
  const pondRim = new THREE.Mesh(rimGeo, snowMat);
  pondRim.position.set(cx - 6.5, 0.03, cz + 5.5);
  pondRim.scale.y = 0.55;
  pondRim.receiveShadow = true;
  group.add(pondRim);

  // Sculpted snow drifts with periwinkle bases -> crisp white crests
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

  // Towering Cobalt/Cerulean Glacial Ice Cliffs framing the biome (Fortnite landmark silhouette!)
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

    // Thick powdery snow cap perched naturally atop the glacier cliff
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

  // Dark alpine basalt boulders dusted heavily with white snow caps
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

  // Heavy snow-laden drooping alpine spruce trees around the clearing
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
    const r = 10.6 + (i % 4) * 1.6;
    const px = cx + Math.cos(a) * r;
    const pz = cz + Math.sin(a) * r;
    // Keep clear of the glacial cliff cluster so trees frame them cleanly
    if (Math.hypot(px - (cx + 11.8), pz - (cz - 10.2)) < 4.5) continue;
    makeSnowPine(group, colliders, px, pz, 0.85 + (i % 3) * 0.3);
  }

  // Detailed alpine log cabin with warm windows, icicles, chimney & rising smoke
  const smokePuffs = buildAlpineCabin(group, colliders, cx + 5, cz - 4, 0.5, snowMat);

  // Cozy snowman with scarf, twig arms, coal buttons & top hat
  buildSnowman(group, colliders, cx - 2.5, cz + 2.5, snowMat);

  const label = makeWorldLabel('FROSTY PEAKS');
  label.position.set(cx, 8.8, cz);
  group.add(label);

  // Soft glowing circular falling snowflakes (no harsh square pixels!)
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

      // Gently animate rising chimney smoke puffs
      for (let i = 0; i < smokePuffs.length; i++) {
        const cycle = (elapsed * 0.45 + i / smokePuffs.length) % 1;
        smokePuffs[i].position.y = 5.6 + cycle * 2.8;
        smokePuffs[i].position.x = -1.55 + Math.sin(elapsed * 0.9 + i) * 0.18 + cycle * 0.6;
        smokePuffs[i].scale.setScalar(0.65 + cycle * 1.35);
      }
    },
  };
}
