import * as THREE from 'three';
import type { Collider } from '../physics';
import { createRng, terrainHeightAt } from './terrainHeight';
import { createDirtAlbedoTexture, createRockTexture } from './textures';

const sharedPadTex = createDirtAlbedoTexture();
const sharedStoneTex = createRockTexture();

/** Horizontal painted clapboard wood siding texture for Fortnite-style cottages/farmhouses. */
function createClapboardTexture(baseHex: string, shadeHex: string): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const boards = 10;
  const h = size / boards;
  for (let i = 0; i < boards; i++) {
    const y = i * h;
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0.0, shadeHex);
    grad.addColorStop(0.14, baseHex);
    grad.addColorStop(0.86, baseHex);
    grad.addColorStop(1.0, shadeHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, size, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Dark slate roof shingle canvas texture for crisp architectural contrast. */
function createShingleTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(9121);
  ctx.fillStyle = '#313742';
  ctx.fillRect(0, 0, size, size);
  const rows = 10;
  const cols = 6;
  const rh = size / rows;
  const cw = size / cols;
  const palette = ['#2a303a', '#353c48', '#3e4654', '#262c36'];
  for (let r = 0; r < rows; r++) {
    const ox = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
      ctx.fillRect(col * cw + ox + 1, r * rh + 1, cw - 2, rh - 2);
    }
    ctx.fillStyle = 'rgba(10,12,18,0.45)';
    ctx.fillRect(0, (r + 1) * rh - 2, size, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const roofShingleMat = new THREE.MeshStandardMaterial({
  map: createShingleTexture(),
  roughness: 0.78,
  metalness: 0.08,
});
const trimWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.65 });
const doorWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3720, roughness: 0.85 });
const porchWoodMat = new THREE.MeshStandardMaterial({ color: 0x7c5534, roughness: 0.9 });
const windowGlassMat = new THREE.MeshStandardMaterial({
  color: 0xffe09c,
  emissive: 0xd98a2b,
  emissiveIntensity: 0.42,
  roughness: 0.22,
  metalness: 0.35,
});
const stonePlinthMat = new THREE.MeshStandardMaterial({
  map: sharedStoneTex,
  color: 0x8d887e,
  roughness: 0.92,
});
const brickChimneyMat = new THREE.MeshStandardMaterial({ color: 0x8c3f30, roughness: 0.92 });
const shutterMat = new THREE.MeshStandardMaterial({ color: 0x263240, roughness: 0.8 });

const wallVariants = [
  createClapboardTexture('#d9a438', '#ad7d20'), // golden farmhouse yellow (like Frenzy Fields!)
  createClapboardTexture('#9e3b2e', '#75281e'), // classic barn red
  createClapboardTexture('#51785a', '#3a5941'), // sage cottage green
  createClapboardTexture('#e5d8bf', '#bfb195'), // warm cream clapboard
];

function addWindow(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  rotY: number,
  withShutters = true,
) {
  const wg = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.04, 0.14), trimWhiteMat);
  const pane = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.84, 0.16), windowGlassMat);
  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.88, 0.18), trimWhiteMat);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.18), trimWhiteMat);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.09, 0.24), trimWhiteMat);
  sill.position.y = -0.52;
  wg.add(frame, pane, barV, barH, sill);
  if (withShutters) {
    for (const side of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.96, 0.1), shutterMat);
      sh.position.set(side * 0.59, 0, 0.02);
      wg.add(sh);
    }
  }
  wg.position.set(x, y, z);
  wg.rotation.y = rotY;
  parent.add(wg);
}

/** Builds a detailed stylized Fortnite cottage with clapboard siding, slate roof, porch & windows. */
function buildCottage(
  group: THREE.Group,
  colliders: Collider[],
  bx: number,
  bz: number,
  yaw: number,
  w: number,
  h: number,
  d: number,
  variantIndex: number,
) {
  const groundY = terrainHeightAt(bx, bz);
  const building = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallVariants[variantIndex % wallVariants.length],
    roughness: 0.86,
  });

  // Stone foundation plinth extending slightly below y=0 to stay grounded on slopes
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.65, d + 0.22), stonePlinthMat);
  plinth.position.y = 0.08;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  building.add(plinth);

  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  wall.position.y = 0.35 + h / 2;
  wall.castShadow = true;
  wall.receiveShadow = true;
  building.add(wall);

  // Crisp white corner trim boards
  for (const cx of [-w / 2, w / 2]) {
    for (const cz of [-d / 2, d / 2]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.16, h + 0.06, 0.16), trimWhiteMat);
      trim.position.set(cx, 0.35 + h / 2, cz);
      building.add(trim);
    }
  }

  // Overhanging gabled dark slate shingle roof with crisp white fascia board
  const roofH = 1.65;
  const roofOver = 0.55;
  const slopeLen = Math.hypot(d / 2 + roofOver, roofH);
  const slopeAngle = Math.atan2(roofH, d / 2 + roofOver);
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(w + roofOver * 1.8, 0.16, slopeLen),
      roofShingleMat,
    );
    panel.position.set(0, 0.35 + h + roofH / 2 - 0.05, side * ((d / 2 + roofOver) / 2));
    panel.rotation.x = side * slopeAngle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    building.add(panel);
  }
  const ridge = new THREE.Mesh(
    new THREE.BoxGeometry(w + roofOver * 1.85, 0.18, 0.24),
    trimWhiteMat,
  );
  ridge.position.set(0, 0.35 + h + roofH - 0.02, 0);
  building.add(ridge);

  // Gable triangle wall fills on ±X sides
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-d / 2, 0);
  gableShape.lineTo(d / 2, 0);
  gableShape.lineTo(0, roofH - 0.06);
  gableShape.closePath();
  const gableGeo = new THREE.ShapeGeometry(gableShape);
  for (const side of [-1, 1]) {
    const gable = new THREE.Mesh(gableGeo, wallMat);
    gable.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    gable.position.set(side * (w / 2 + 0.005), 0.35 + h, 0);
    building.add(gable);
  }

  // Brick chimney peeking above the roofline
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.62, roofH + 1.0, 0.62), brickChimneyMat);
  chimney.position.set(w * 0.26, 0.35 + h + roofH * 0.45, -d * 0.24);
  chimney.castShadow = true;
  building.add(chimney);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.76), stonePlinthMat);
  cap.position.set(w * 0.26, 0.35 + h + roofH + 0.02, -d * 0.24);
  building.add(cap);

  // Front paneled wooden door + small wooden porch deck & posts
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.08, 0.16), trimWhiteMat);
  doorFrame.position.set(0, 1.38, d / 2 + 0.02);
  building.add(doorFrame);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.88, 0.14), doorWoodMat);
  door.position.set(0, 1.32, d / 2 + 0.06);
  building.add(door);

  const porch = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.22, 1.15), porchWoodMat);
  porch.position.set(0, 0.28, d / 2 + 0.56);
  porch.castShadow = true;
  porch.receiveShadow = true;
  building.add(porch);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.15, 0.14), trimWhiteMat);
    post.position.set(side * (w * 0.28), 1.35, d / 2 + 1.02);
    post.castShadow = true;
    building.add(post);
  }
  const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 0.14, 1.38), roofShingleMat);
  awning.position.set(0, 2.48, d / 2 + 0.65);
  awning.rotation.x = 0.22;
  awning.castShadow = true;
  building.add(awning);

  // Framed mullioned windows on front, back, and sides
  const winY = 0.35 + Math.min(h * 0.52, 1.75);
  if (w >= 4.0) {
    addWindow(building, -w * 0.33, winY, d / 2 + 0.02, 0, true);
    addWindow(building, w * 0.33, winY, d / 2 + 0.02, 0, true);
  }
  addWindow(building, 0, winY, -d / 2 - 0.02, Math.PI, true);
  addWindow(building, w / 2 + 0.02, winY, 0, Math.PI / 2, false);
  addWindow(building, -w / 2 - 0.02, winY, 0, -Math.PI / 2, false);

  building.position.set(bx, Math.max(0, groundY - 0.04), bz);
  building.rotation.y = yaw;
  group.add(building);

  colliders.push(
    {
      kind: 'box',
      x: bx,
      z: bz,
      halfX: w / 2,
      halfZ: d / 2,
      yaw,
      minY: 0,
      maxY: h + 0.4,
    },
    {
      kind: 'cylinder',
      x: bx,
      z: bz,
      r: Math.max(w, d) * 0.62,
      minY: h + 0.4,
      maxY: h + roofH + 0.5,
    },
  );
}

export function makePOI(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  name: string,
  color: number,
) {
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(12, 15, 0.35, 16),
    new THREE.MeshStandardMaterial({
      map: sharedPadTex,
      color: 0xc28a4f,
      roughness: 0.96,
    }),
  );
  base.position.set(x, 0.15, z);
  base.receiveShadow = true;
  group.add(base);
  for (const ring of [
    { r: 12.2, top: 0.325 },
    { r: 13.4, top: 0.24 },
    { r: 14.6, top: 0.12 },
  ])
    colliders.push({ kind: 'cylinder', x, z, r: ring.r, minY: -0.4, maxY: ring.top });

  // Deterministic POI layout forming a wide village courtyard so loot chests stay clear
  const rng = createRng(Math.abs(Math.round(x * 73 + z * 199)) + 17);
  const offsets: Array<[number, number, number]> = [
    [-6.6, -4.9, 0.28],
    [6.4, -4.4, -0.35],
    [-6.0, 5.3, 2.75],
    [5.8, 5.1, -2.5],
  ];
  const colorSeed = (color & 0xf) % wallVariants.length;
  for (let i = 0; i < offsets.length; i++) {
    const [ox, oz, baseYaw] = offsets[i];
    const w = 4.1 + rng() * 1.1;
    const h = 2.85 + rng() * 1.15;
    const d = 3.5 + rng() * 0.9;
    buildCottage(
      group,
      colliders,
      x + ox,
      z + oz,
      baseYaw + (rng() - 0.5) * 0.22,
      w,
      h,
      d,
      colorSeed + i,
    );
  }

  const label = makeWorldLabel(name);
  label.position.set(x, 8.6, z);
  group.add(label);
}

/** Sleek borderless floating POI label with crisp drop shadow (no clunky grey rectangle!). */
export function makeWorldLabel(text: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const c = canvas.getContext('2d')!;
  c.clearRect(0, 0, 512, 96);
  c.font = '900 50px "Barlow Condensed", Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 10;
  c.strokeStyle = 'rgba(8, 16, 30, 0.78)';
  c.strokeText(text, 256, 52);
  c.fillStyle = '#ffe566';
  c.fillText(text, 256, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 2.15),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.userData.billboard = true;
  return mesh;
}
