import * as THREE from 'three';
import { MeshKit, place } from '../surface/meshKit';
import { BASE, DARK_TIMBER, DOOR_W, PLANK, type CottageSpec } from './cottageShared';

/** Cottage interior: floor, linings, ceiling and the furniture set. */

/**
 * Genuine walkable interior: timber floor with plank seams, a boarded ceiling,
 * inner wall linings (front split for the door opening), and a core furniture
 * set — rug, table, stool and bed. Built into the shared kit so it merges into
 * the village mesh at no extra draw call. Returns the world position of the
 * lamp that lights the room.
 */
export function buildInterior(
  kit: MeshKit,
  spec: CottageSpec,
  body: THREE.Matrix4,
  rng: () => number,
): THREE.Vector3 {
  const { w, h, d } = spec;
  const innerT = 0.05; // inner lining thickness
  const floorY = BASE;
  const ceilY = BASE + h;
  const doorGap = DOOR_W + 0.08;

  // --- Floor: base slab + laid planks with seam lines ---
  kit.box('wood', w - 0.04, 0.08, d - 0.04, place(0, floorY - 0.04, 0, 0, 0, 0, body), {
    bevel: 0.004,
    grain: 'x',
    color: DARK_TIMBER,
  });
  const planks = Math.max(4, Math.round((w - 0.04) / 0.28));
  for (let i = 0; i <= planks; i++) {
    const px = -(w - 0.04) / 2 + ((w - 0.04) * i) / planks;
    kit.box('wood', 0.012, 0.08, d - 0.04, place(px, floorY - 0.04, 0, 0, 0, 0, body), {
      bevel: 0,
      grain: 'z',
      color: PLANK.clone().multiplyScalar(0.7 + rng() * 0.3),
    });
  }

  // --- Ceiling (underside of the roof deck) ---
  kit.box('wood', w - 0.04, 0.06, d - 0.04, place(0, ceilY + 0.03, 0, 0, 0, 0, body), {
    bevel: 0.004,
    grain: 'x',
    color: DARK_TIMBER.clone().multiplyScalar(0.85),
  });

  // --- Inner wall linings (enclose the interior, block light leak) ---
  const wallH = h;
  const lining = PLANK.clone().multiplyScalar(0.82);
  // Back inner wall (full)
  kit.box(
    'wood',
    w - 0.04,
    wallH,
    innerT,
    place(0, BASE + wallH / 2, -d / 2 + innerT / 2 + 0.01, 0, 0, 0, body),
    {
      bevel: 0.004,
      grain: 'y',
      color: lining,
    },
  );
  // Left / right inner walls (full)
  for (const s of [-1, 1])
    kit.box(
      'wood',
      innerT,
      wallH,
      d - 0.04,
      place(s * (w / 2 - innerT / 2 - 0.01), BASE + wallH / 2, 0, 0, 0, 0, body),
      { bevel: 0.004, grain: 'y', color: lining },
    );
  // Front inner wall, split around the door opening
  for (const s of [-1, 1]) {
    const segW = (w - 0.04 - doorGap) / 2;
    const segX = s * (doorGap / 2 + segW / 2);
    kit.box(
      'wood',
      segW,
      wallH,
      innerT,
      place(segX, BASE + wallH / 2, d / 2 - innerT / 2 - 0.01, 0, 0, 0, body),
      { bevel: 0.004, grain: 'y', color: lining },
    );
  }
  // Baseboards along the inner walls
  for (const s of [-1, 1])
    kit.box(
      'wood',
      w - 0.04,
      0.1,
      0.04,
      place(0, floorY + 0.05, s * (d / 2 - 0.03), 0, 0, 0, body),
      {
        bevel: 0.004,
        color: DARK_TIMBER,
      },
    );
  kit.box('wood', 0.04, 0.1, d - 0.08, place(-w / 2 + 0.03, floorY + 0.05, 0, 0, 0, 0, body), {
    bevel: 0.004,
    color: DARK_TIMBER,
  });
  kit.box('wood', 0.04, 0.1, d - 0.08, place(w / 2 - 0.03, floorY + 0.05, 0, 0, 0, 0, body), {
    bevel: 0.004,
    color: DARK_TIMBER,
  });

  // --- Furniture: rug, table, stool, bed ---
  // Rug under the table
  kit.box('paint', w * 0.5, 0.02, d * 0.46, place(0, floorY + 0.015, 0, 0, 0, 0, body), {
    bevel: 0.002,
    grain: 'x',
    color: new THREE.Color(0.58, 0.34, 0.3),
    tile: 0.8,
  });

  // Table (centre, slightly forward)
  const tableZ = d * 0.1;
  const tableY = floorY + 0.75;
  kit.box('wood', 1.15, 0.06, 0.7, place(0, tableY, tableZ, 0, 0, 0, body), {
    bevel: 0.006,
    grain: 'x',
    color: PLANK,
  });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      kit.box(
        'wood',
        0.07,
        tableY - floorY - 0.05,
        0.07,
        place(sx * 0.52, floorY + 0.03, tableZ + sz * 0.28, 0, 0, 0, body),
        { bevel: 0.004, color: DARK_TIMBER },
      );

  // Stool beside the table
  const stoolX = 0.75;
  const stoolY = floorY + 0.45;
  kit.box('wood', 0.36, 0.05, 0.36, place(stoolX, stoolY, tableZ, 0, 0, 0, body), {
    bevel: 0.005,
    color: PLANK,
  });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      kit.box(
        'wood',
        0.035,
        stoolY - floorY - 0.03,
        0.035,
        place(stoolX + sx * 0.15, floorY + 0.02, tableZ + sz * 0.15, 0, 0, 0, body),
        { bevel: 0.003, color: DARK_TIMBER },
      );

  // Bed against the left wall
  const bedX = -w * 0.27;
  const bedZ = 0;
  kit.box('wood', 1.3, 0.3, 2.0, place(bedX, floorY + 0.15, bedZ, 0, 0, 0, body), {
    bevel: 0.006,
    color: DARK_TIMBER,
  });
  kit.box('paint', 1.2, 0.18, 1.9, place(bedX, floorY + 0.34, bedZ, 0, 0, 0, body), {
    bevel: 0.005,
    grain: 'x',
    color: new THREE.Color(0.78, 0.72, 0.65),
    tile: 0.6,
  });
  for (const s of [-1, 1])
    kit.box(
      'paint',
      0.4,
      0.12,
      0.32,
      place(bedX + s * 0.3, floorY + 0.46, bedZ - 0.55, 0, 0, 0, body),
      { bevel: 0.008, color: new THREE.Color(0.9, 0.88, 0.82) },
    );
  kit.box('wood', 1.3, 0.7, 0.1, place(bedX, floorY + 0.45, bedZ - 1.0, 0, 0, 0, body), {
    bevel: 0.005,
    color: DARK_TIMBER,
  });

  // Lamp on the table — emissive shade + metal stem; its world position lights the room
  const lampY = tableY + 0.3;
  kit.box('metal', 0.07, 0.28, 0.07, place(0, tableY + 0.14, tableZ, 0, 0, 0, body), {
    bevel: 0.004,
  });
  kit.box('lamp', 0.12, 0.12, 0.12, place(0, lampY, tableZ, 0, 0, 0, body), { bevel: 0.006 });
  return new THREE.Vector3(0, lampY, tableZ).applyMatrix4(body);
}
