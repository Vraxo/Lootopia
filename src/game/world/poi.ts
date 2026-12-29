import * as THREE from 'three';
import { makeCanvasTexture } from '../../engine/render/canvasTexture';
import type { Collider } from '../physics';
import type { Door } from './structures/buildings';
import { buildCottage, structureMaterials, type WallStyle } from './structures/cottage';
import { MeshKit } from './surface/meshKit';
import { createRng } from './terrainHeight';

interface HouseLook {
  style: WallStyle;
  wall: number;
  trim: number;
  door: number;
  roof: number;
}

/** Each settlement has its own material language; no two neighbours share a scheme. */
const VILLAGES: ReadonlyArray<ReadonlyArray<HouseLook>> = [
  // The Wilds: weathered greens and raw timber
  [
    { style: 'clapboard', wall: 0x6f8f6c, trim: 0xe7e0cd, door: 0x4a3324, roof: 0xb9b6ac },
    { style: 'log', wall: 0xb98e62, trim: 0xd9c7a4, door: 0x3f5a48, roof: 0xa89a86 },
    { style: 'board', wall: 0x8c5a44, trim: 0xdfd6c2, door: 0x31473c, roof: 0xb4b1a8 },
    { style: 'clapboard', wall: 0xd8cbaa, trim: 0xf0ebdd, door: 0x3c5a4c, roof: 0xb0aaa0 },
  ],
  // Old Fort: rubble stone and oxide red
  [
    { style: 'stone', wall: 0xffffff, trim: 0xd9c7a4, door: 0x7a2f26, roof: 0xb7ada0 },
    { style: 'board', wall: 0x9c4334, trim: 0xe9e2d2, door: 0x2f3b47, roof: 0xaeaca6 },
    { style: 'stone', wall: 0xf3ead8, trim: 0xd9c7a4, door: 0x33505f, roof: 0xa99c8b },
    { style: 'clapboard', wall: 0xc9c4b6, trim: 0xf2eee4, door: 0x7a2f26, roof: 0xb2afa8 },
  ],
  // Pinewatch: logs and lake blues
  [
    { style: 'log', wall: 0xa87c54, trim: 0xd9c7a4, door: 0x2d4a5f, roof: 0xa6a096 },
    { style: 'clapboard', wall: 0x5e7f92, trim: 0xeee9dc, door: 0x8a4a2c, roof: 0xb5b2aa },
    { style: 'log', wall: 0xc09a6e, trim: 0xd9c7a4, door: 0x7d3226, roof: 0xa89a86 },
    { style: 'board', wall: 0x5b6d5c, trim: 0xe3dcc8, door: 0xa9792f, roof: 0xb0aca2 },
  ],
  // Sunset Camp: farmhouse yellow, barn red, cream
  [
    { style: 'clapboard', wall: 0xd7a548, trim: 0xf3ede0, door: 0x2f4654, roof: 0xb4b0a6 },
    { style: 'board', wall: 0xa3402f, trim: 0xf0e9da, door: 0x46301f, roof: 0xb2afa8 },
    { style: 'clapboard', wall: 0xe3d3b0, trim: 0xf6f1e6, door: 0x9a5a24, roof: 0xaea492 },
    { style: 'stone', wall: 0xfff2dc, trim: 0xd9c7a4, door: 0x9a5a24, roof: 0xa99c8b },
  ],
];

const HOUSE_SLOTS: ReadonlyArray<readonly [number, number, number]> = [
  [-6.6, -4.9, 0.28],
  [6.4, -4.4, -0.35],
  [-6.0, 5.3, 2.75],
  [5.8, 5.1, -2.5],
];

/** A small settlement around an open yard; the packed-dirt ground is part of the terrain. */
export function makePOI(
  group: THREE.Group,
  colliders: Collider[],
  x: number,
  z: number,
  name: string,
  village: number,
): { doors: Door[]; lamps: THREE.Vector3[] } {
  // Deterministic layout keeps the wide courtyard clear for loot chests
  const rng = createRng(Math.abs(Math.round(x * 73 + z * 199)) + 17);
  const kit = new MeshKit();
  const doors: Door[] = [];
  const lamps: THREE.Vector3[] = [];
  HOUSE_SLOTS.forEach(([ox, oz, yaw], i) => {
    const look = VILLAGES[village % VILLAGES.length][i];
    const w = 4.1 + rng() * 1.1;
    const h = 2.85 + rng() * 0.8;
    const d = 3.5 + rng() * 0.9;
    const built = buildCottage(kit, colliders, {
      x: x + ox,
      z: z + oz,
      yaw: yaw + (rng() - 0.5) * 0.22,
      w,
      h,
      d,
      style: look.style,
      wall: new THREE.Color(look.wall),
      trim: new THREE.Color(look.trim),
      door: new THREE.Color(look.door),
      roof: new THREE.Color(look.roof),
      seed: 1000 + village * 40 + i * 7,
    });
    group.add(built.door.leaf);
    doors.push(built.door);
    lamps.push(built.lamp);
  });
  kit.build(group, structureMaterials(), `village:${name}`);

  const label = makeWorldLabel(name);
  label.position.set(x, 10.4, z);
  group.add(label);
  return { doors, lamps };
}

/** Sleek borderless floating POI label with crisp drop shadow (no clunky grey rectangle!). */
/** Sleek borderless floating POI label with crisp drop shadow (no clunky grey rectangle!). */
export function makeWorldLabel(text: string) {
  const tex = makeCanvasTexture(512, 96, (c) => {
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
  });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 2.15),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.userData.billboard = true;
  return mesh;
}
