import * as THREE from 'three';
import { addBox } from '../../engine/world/collider';
import { radialGlowTexture } from '../../engine/render/canvasTexture';
import type { Collider } from '../physics';
import type { LootChest, Pickup } from '../types';
import { structureMaterials } from './structures/cottage';
import { MeshKit, place } from './surface/meshKit';
import { createRng, terrainHeightAt } from './terrainHeight';

const goldMat = new THREE.MeshStandardMaterial({
  color: 0xf0bb3c,
  emissive: 0x8f5d00,
  emissiveIntensity: 0.4,
  roughness: 0.3,
  metalness: 0.8,
  vertexColors: true,
});
const brassMat = new THREE.MeshStandardMaterial({
  color: 0xd9a243,
  roughness: 0.32,
  metalness: 0.85,
  vertexColors: true,
});

const glowTexture = radialGlowTexture(
  64,
  [
    [0, 'rgba(255,255,255,0.85)'],
    [0.45, 'rgba(255,255,255,0.28)'],
    [1, 'rgba(255,255,255,0)'],
  ],
  { srgb: false, innerRadius: 2 },
);

/** Soft additive pool of light on the ground: the loot glow without a per-pixel dynamic light. */
function createGlow(color: number, radius: number, opacity: number) {
  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 24),
    new THREE.MeshBasicMaterial({
      map: glowTexture,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  return glow;
}

/** Banded timber loot chest with a staved barrel lid, forged straps and a gilded lock. */
export function makeLootChest(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  chests: LootChest[],
  pickups: Pickup[],
) {
  const groundY = terrainHeightAt(x, z);
  const chest = new THREE.Group();
  const kit = new MeshKit();
  const rng = createRng(Math.round(x * 31 + z * 17) + 900);
  const oak = new THREE.Color(1.0, 0.62, 0.36);
  const W = 1.16;
  const D = 0.76;
  const H = 0.56;
  kit.box('wood', W - 0.05, H - 0.04, D - 0.05, place(0, H / 2, 0), {
    color: oak.clone().multiplyScalar(0.5),
    bevel: 0,
  });
  // Horizontal planks on all four sides
  for (let row = 0; row < 3; row++) {
    const y = 0.035 + (H - 0.05) * ((row + 0.5) / 3);
    const ph = (H - 0.05) / 3 - 0.01;
    for (const s of [-1, 1]) {
      kit.box('wood', W, ph, 0.05, place(0, y, s * (D / 2 - 0.025)), {
        bevel: 0.01,
        tile: 0.8,
        grain: 'x',
        color: oak.clone().multiplyScalar(0.82 + rng() * 0.3),
      });
      kit.box('wood', 0.05, ph, D, place(s * (W / 2 - 0.025), y, 0), {
        bevel: 0.01,
        tile: 0.8,
        grain: 'z',
        color: oak.clone().multiplyScalar(0.82 + rng() * 0.3),
      });
    }
  }
  // Lid: arched staves between end boards
  const staves = 9;
  const r = D / 2;
  const lidY = H + 0.03;
  // The lid is its own group pivoting on the back hinge (local origin = hinge).
  const lidKit = new MeshKit();
  const lidRoot = new THREE.Matrix4().makeTranslation(0, -H, r);
  for (let i = 0; i < staves; i++) {
    const a = ((i + 0.5) / staves) * Math.PI;
    const m = place(
      0,
      lidY + Math.sin(a) * r * 0.86,
      Math.cos(a) * r,
      Math.PI / 2 - a,
      0,
      0,
      lidRoot,
    );
    lidKit.box('wood', W, 0.05, (Math.PI * r) / staves + 0.004, m, {
      bevel: 0.01,
      tile: 0.8,
      grain: 'x',
      color: oak.clone().multiplyScalar(0.86 + rng() * 0.28),
    });
    for (const sx of [-0.4, 0.4]) {
      lidKit.box(
        'metal',
        0.1,
        0.062,
        (Math.PI * r) / staves + 0.012,
        place(sx, 0.004, 0, 0, 0, 0, m),
        { bevel: 0.004 },
      );
    }
    for (const sx of [-1, 1]) {
      lidKit.box(
        'gold',
        0.045,
        0.064,
        (Math.PI * r) / staves + 0.014,
        place((sx * (W + 0.005)) / 2, 0.004, 0, 0, 0, 0, m),
        { bevel: 0.006 },
      );
    }
  }
  for (const s of [-1, 1]) {
    const pts = Array.from({ length: 11 }, (_, i) => {
      const a = (i / 10) * Math.PI;
      return new THREE.Vector3(
        (s * W) / 2 - s * 0.03,
        lidY + Math.sin(a) * r * 0.84,
        s * -Math.cos(a) * r * 0.97,
      );
    });
    lidKit.poly(
      'wood',
      pts,
      pts.map((p) => [p.z, p.y] as const),
      lidRoot,
      oak.clone().multiplyScalar(0.8),
    );
  }
  const lid = new THREE.Group();
  lid.position.set(0, H, -r);
  chest.add(lid);
  lidKit.build(lid, { ...structureMaterials(), gold: goldMat }, 'chest-lid');

  // Straps, rims, feet and corner caps
  for (const sx of [-0.4, 0.4]) {
    for (const s of [-1, 1])
      kit.box('metal', 0.1, H + 0.01, 0.02, place(sx, H / 2, s * (D / 2 + 0.008)), {
        bevel: 0.004,
      });
  }
  for (const s of [-1, 1]) {
    kit.box('gold', W + 0.05, 0.06, 0.035, place(0, H - 0.005, s * (D / 2 + 0.012)), {
      bevel: 0.01,
    });
    kit.box('gold', 0.035, 0.06, D + 0.05, place(s * (W / 2 + 0.012), H - 0.005, 0), {
      bevel: 0.01,
    });
    for (const t of [-1, 1]) {
      kit.box(
        'gold',
        0.09,
        0.09,
        0.09,
        place((s * W) / 2 - s * 0.03, 0.045, (t * D) / 2 - t * 0.03),
        { bevel: 0.02 },
      );
      kit.box(
        'gold',
        0.05,
        H,
        0.05,
        place((s * W) / 2 - s * 0.012, H / 2, (t * D) / 2 - t * 0.012),
        { bevel: 0.012 },
      );
    }
  }
  kit.box('gold', 0.2, 0.24, 0.05, place(0, H - 0.03, D / 2 + 0.035), { bevel: 0.018 });
  kit.box('metal', 0.045, 0.08, 0.02, place(0, H - 0.05, D / 2 + 0.066), { bevel: 0.006 });
  kit.build(chest, { ...structureMaterials(), gold: goldMat }, 'chest');

  const glow = createGlow(0xffc64a, 1.5, 0.4);
  glow.position.y = 0.07;
  chest.add(glow);

  // Sink slightly so slopes never leave an air gap beneath a corner
  chest.position.set(x, groundY - 0.03, z);
  group.add(chest);
  addBox(colliders, x, z, 0.62, 0.42, 0, groundY, groundY + 0.98);
  chests.push({
    x,
    z,
    root: chest,
    lid,
    glow,
    parent: group,
    pickups,
    state: 'closed',
    elapsed: 0,
    launches: [],
  });
}

/** Open ammo box with brass rounds standing in it. */
function buildAmmoBox(kit: MeshKit) {
  const rng = createRng(61);
  const olive = new THREE.Color(0.38, 0.44, 0.27);
  const c = place(0, -0.16, 0, 0, 0.4, 0);
  kit.box('paint', 0.56, 0.02, 0.36, place(0, 0.01, 0, 0, 0, 0, c), { color: olive });
  for (const s of [-1, 1]) {
    kit.box('paint', 0.56, 0.24, 0.025, place(0, 0.12, s * 0.17, 0, 0, 0, c), {
      color: olive,
      tile: 1,
    });
    kit.box('paint', 0.025, 0.24, 0.34, place(s * 0.27, 0.12, 0, 0, 0, 0, c), {
      color: olive,
      tile: 1,
    });
    kit.box('metal', 0.04, 0.05, 0.38, place(s * 0.19, 0.22, 0, 0, 0, 0, c), { bevel: 0.004 });
  }
  kit.box('gold', 0.3, 0.07, 0.008, place(0, 0.12, 0.186, 0, 0, 0, c), { bevel: 0 });
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      const m = place(
        -0.205 + i * 0.082,
        0.04,
        -0.09 + j * 0.09,
        (rng() - 0.5) * 0.12,
        0,
        (rng() - 0.5) * 0.12,
        c,
      );
      kit.log('brass', 0.031, 0.031, 0.21, m, rng, {
        sides: 8,
        rings: 1,
        rough: 0,
        bow: 0,
        dome: 0,
      });
      kit.log('metal', 0.026, 0.008, 0.085, place(0, 0.21, 0, 0, 0, 0, m), rng, {
        sides: 8,
        rings: 2,
        rough: 0,
        bow: 0,
        dome: 0.3,
        color: new THREE.Color(3, 1.7, 1.1),
      });
    }
  }
}

function buildShieldPotion(target: THREE.Group) {
  const profile = [
    [0, 0],
    [0.17, 0.01],
    [0.215, 0.06],
    [0.225, 0.14],
    [0.2, 0.23],
    [0.13, 0.3],
    [0.075, 0.335],
    [0.07, 0.42],
    [0.09, 0.435],
    [0.088, 0.46],
    [0, 0.462],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const bottle = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 28),
    new THREE.MeshPhysicalMaterial({
      color: 0x59c4ff,
      emissive: 0x1a7fd6,
      emissiveIntensity: 0.55,
      roughness: 0.08,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
    }),
  );
  bottle.position.y = -0.2;
  bottle.castShadow = true;
  target.add(bottle);
  const kit = new MeshKit();
  const rng = createRng(77);
  kit.log('wood', 0.066, 0.058, 0.1, place(0, 0.255, 0), rng, {
    sides: 10,
    rings: 1,
    rough: 0.03,
    bow: 0,
    tile: 3,
  });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    kit.box(
      'gold',
      0.05,
      0.03,
      0.02,
      place(Math.sin(a) * 0.08, 0.14, Math.cos(a) * 0.08, 0, a, 0),
      { bevel: 0.004 },
    );
  }
  kit.build(target, { ...structureMaterials(), gold: goldMat }, 'potion');
}

/** Build the glowing ammo box / shield potion mesh, origin at its centre. */
export function buildPickupMesh(kind: 'ammo' | 'shield'): THREE.Group {
  const mesh = new THREE.Group();
  const color = kind === 'ammo' ? 0xffc35e : 0x63c9ff;
  if (kind === 'ammo') {
    const kit = new MeshKit();
    buildAmmoBox(kit);
    kit.build(mesh, { ...structureMaterials(), gold: goldMat, brass: brassMat }, 'ammo');
  } else {
    buildShieldPotion(mesh);
  }
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.5, 0.018, 6, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.3;
  mesh.add(ring);
  const glow = createGlow(color, 0.95, 0.5);
  glow.position.y = -0.34;
  mesh.add(glow);
  return mesh;
}

export function makePickup(
  group: THREE.Group,
  pickups: Pickup[],
  x: number,
  z: number,
  kind: 'ammo' | 'shield',
) {
  const mesh = buildPickupMesh(kind);
  const groundY = terrainHeightAt(x, z);
  mesh.position.set(x, groundY + 1, z);
  mesh.userData.baseY = groundY + 1;
  group.add(mesh);
  pickups.push({ mesh, kind, available: true, phase: Math.random() * Math.PI * 2 });
}
