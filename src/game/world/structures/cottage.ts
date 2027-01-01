import * as THREE from 'three';
import { addBox, addCylinder } from '../../../engine/world/collider';
import type { Collider } from '../../physics';
import { MeshKit, place } from '../surface/meshKit';
import { createRng, terrainHeightAt } from '../terrainHeight';
import type { Door } from './buildings';
import { BASE, DOOR_W, ROOF_RISE, WALL_T, type CottageSpec } from './cottageShared';
import { buildInterior } from './cottageInterior';
import { buildDoorFrame, buildDoorLeaf, buildWindow } from './cottageOpenings';
import { buildBarrel, buildCrate, buildPorch, buildWoodpile } from './cottageProps';
import { buildRoof, buildWalls } from './cottageShell';

import { structureMaterials } from './cottageMaterials';

export { structureMaterials };
export type { CottageSpec, WallStyle } from './cottageShared';

/**
 * Cottage assembly: places the part builders (shell, openings, porch, props,
 * interior) into world space and lays out the colliders. The parts live in
 * cottageShell / cottageOpenings / cottageProps / cottageInterior.
 */

/** Result of building a cottage: the chimney smoke anchor, its interactive door, and the lamp position. */
export interface CottageBuild {
  smoke: THREE.Vector3;
  door: Door;
  lamp: THREE.Vector3;
}

/** Adds a complete cottage to the kit and registers its collision volumes. */
export function buildCottage(kit: MeshKit, colliders: Collider[], spec: CottageSpec): CottageBuild {
  const { x, z, yaw, w, h, d } = spec;
  const rng = createRng(spec.seed);
  const ground = Math.max(0, terrainHeightAt(x, z) - 0.02);
  const body = place(x, ground, z, 0, yaw, 0);

  kit.box('stone', w + 0.2, 0.95, d + 0.2, place(0, BASE - 0.475 - 0.02, 0, 0, 0, 0, body), {
    bevel: 0.035,
    tile: 0.5,
    grain: 'y',
    baseShade: 0.35,
    color: new THREE.Color(0.95, 0.95, 0.95),
  });
  if (spec.style === 'clapboard' || spec.style === 'board') {
    for (const s of [-1, 1]) {
      kit.box(
        'paint',
        w + 0.2,
        0.09,
        0.05,
        place(0, BASE - 0.01, s * (d / 2 + 0.06), 0, 0, 0, body),
        { tile: 0.6, color: spec.trim },
      );
      kit.box(
        'paint',
        0.05,
        0.09,
        d + 0.2,
        place(s * (w / 2 + 0.06), BASE - 0.01, 0, 0, 0, 0, body),
        { tile: 0.6, grain: 'z', color: spec.trim },
      );
    }
  }
  // Genuine walkable interior (floor, ceiling, inner walls, furniture)
  const lamp = buildInterior(kit, spec, body, rng);
  buildWalls(kit, spec, body, rng);
  const smoke = buildRoof(kit, spec, body, rng);
  // Static door frame merged into the village mesh
  buildDoorFrame(kit, spec, place(0, BASE - 0.02, d / 2, 0, 0, 0, body));
  buildPorch(kit, spec, body, rng);

  const winY = BASE + Math.min(h * 0.54, 1.72);
  const ww = 0.78;
  const wh = 1.06;
  const slot = w / 2 - 0.92;
  const face = (px: number, pz: number, ry: number) => place(px, winY, pz, 0, ry, 0, body);
  if (w >= 4.2)
    for (const s of [-1, 1]) buildWindow(kit, spec, face(s * slot, d / 2, 0), 0.62, wh, false);
  buildWindow(kit, spec, face(-w * 0.24, -d / 2, Math.PI), ww, wh, w >= 4.4);
  buildWindow(kit, spec, face(w * 0.24, -d / 2, Math.PI), ww, wh, w >= 4.4);
  buildWindow(kit, spec, face(w / 2, 0, Math.PI / 2), ww, wh, true);
  buildWindow(kit, spec, face(-w / 2, 0, -Math.PI / 2), ww, wh, true);
  // Attic light in each gable
  for (const s of [-1, 1]) {
    buildWindow(
      kit,
      spec,
      place((s * w) / 2, BASE + h + 0.42, 0, 0, (s * Math.PI) / 2, 0, body),
      0.42,
      0.52,
      false,
    );
  }

  if (rng() < 0.75) {
    const s = rng() < 0.5 ? -1 : 1;
    buildWoodpile(kit, body, s * (w / 2 + 0.36), -d * 0.27, (s * Math.PI) / 2, d * 0.36, rng);
  }
  if (rng() < 0.8) {
    const s = rng() < 0.5 ? -1 : 1;
    buildBarrel(kit, place(s * (w * 0.33 + 0.34), -0.03, d / 2 + 0.42, 0, rng() * 6, 0, body), rng);
    if (rng() < 0.6)
      buildCrate(
        kit,
        place(s * (w * 0.33 + 0.36), -0.02, d / 2 + 1.1, 0, 0.3 + rng(), 0, body),
        rng,
      );
  }

  // --- Colliders: perimeter walls (front split for the door gap), floor,
  // toggleable door, and the roof volume. The old single solid box is gone,
  // so the interior is genuinely walkable. ---
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const wx = (lx: number, lz: number) => x + lx * cy - lz * sy;
  const wz = (lx: number, lz: number) => z + lx * sy + lz * cy;
  const wallTop = ground + h;

  // Floor: thin slab whose top supports the player at interior floor level.
  addBox(
    colliders,
    wx(0, 0),
    wz(0, 0),
    (w - 0.04) / 2,
    (d - 0.04) / 2,
    yaw,
    ground + BASE - 0.12,
    ground + BASE,
  );

  // Back wall
  addBox(colliders, wx(0, -d / 2), wz(0, -d / 2), w / 2, WALL_T / 2, yaw, ground, wallTop);
  // Left / right walls
  for (const s of [-1, 1])
    addBox(
      colliders,
      wx((s * w) / 2, 0),
      wz((s * w) / 2, 0),
      WALL_T / 2,
      d / 2,
      yaw,
      ground,
      wallTop,
    );
  // Front wall, split around the door opening. Each segment spans from the
  // door edge to the wall corner; its centre is the midpoint of that span.
  const segC = (w + DOOR_W) / 4;
  const segHalf = (w - DOOR_W) / 4;
  for (const s of [-1, 1])
    addBox(
      colliders,
      wx(s * segC, d / 2),
      wz(s * segC, d / 2),
      segHalf,
      WALL_T / 2,
      yaw,
      ground,
      wallTop,
    );
  // Door collider fills the gap; the door system toggles it open/closed.
  const doorColliderIndex = colliders.length;
  addBox(colliders, wx(0, d / 2), wz(0, d / 2), DOOR_W / 2, WALL_T / 2, yaw, ground, wallTop);
  // Porch: deck, the two front steps and the corner posts are solid, so characters
  // stand on the boards and step up onto them instead of walking through them.
  // Heights match buildPorch: deck top at BASE - 0.03, step treads at 0.165.
  const porchDepth = 1.42;
  const porchWidth = w * 0.66;
  const porchFront = d / 2 + porchDepth;
  const deckTop = BASE - 0.03;
  const porchBox = (lx: number, lz: number, halfX: number, halfZ: number, top: number) =>
    addBox(colliders, wx(lx, lz), wz(lx, lz), halfX, halfZ, yaw, ground, ground + top);
  porchBox(0, d / 2 + porchDepth / 2, porchWidth / 2, porchDepth / 2, deckTop);
  for (let i = 0; i < 2; i++) porchBox(0, porchFront + 0.1 + i * 0.165, 0.65, 0.0775, 0.165);
  for (const s of [-1, 1])
    porchBox(s * (porchWidth / 2 - 0.09), porchFront - 0.12, 0.065, 0.065, BASE + 2.1 + 0.02);

  // Roof volume
  addCylinder(
    colliders,
    x,
    z,
    Math.max(w, d) * 0.62,
    ground + h + 0.4,
    ground + h + ROOF_RISE + 0.3,
  );

  // --- Rotating door leaf: a separate group (not merged) so it can swing. ---
  const leafKit = new MeshKit();
  buildDoorLeaf(leafKit, spec);
  const leaf = new THREE.Group();
  leafKit.build(leaf, structureMaterials(), 'doorLeaf');
  const hingeLocal = new THREE.Vector3(-DOOR_W / 2, BASE - 0.02, d / 2);
  const hingeWorld = hingeLocal.applyMatrix4(body);
  leaf.position.copy(hingeWorld);
  leaf.rotation.y = yaw;

  const door: Door = {
    leaf,
    colliderIndex: doorColliderIndex,
    hingeWorld,
    range: 3.0,
    open: false,
    angle: 0,
    targetAngle: 0,
    maxOpen: 1.4,
    baseYaw: yaw,
    colliderOpen: false,
  };

  return { smoke: smoke.applyMatrix4(body), door, lamp };
}
