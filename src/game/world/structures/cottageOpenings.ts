import * as THREE from 'three';
import { v3 as V } from '../../../engine/render/mesh';
import { MeshKit, place } from '../surface/meshKit';
import { DOOR_H, DOOR_OUT, DOOR_W, PLANK, type CottageSpec } from './cottageShared';

/** Cottage openings: windows with shutters and the entrance door frame + leaf. */

/** Double-hung window with casing, drip cap, sill, sashes and planked shutters. */
export function buildWindow(
  kit: MeshKit,
  spec: CottageSpec,
  m: THREE.Matrix4,
  ww: number,
  wh: number,
  shutters: boolean,
) {
  const rustic = spec.style === 'stone' || spec.style === 'log';
  const key = rustic ? 'wood' : 'paint';
  const trim = rustic ? PLANK : spec.trim;
  const out = spec.style === 'log' ? 0.1 : 0.03;
  const c = 0.1;
  const g = { tile: 0.6, color: trim, bevel: 0.008 };
  kit.poly(
    'glass',
    [
      V(-ww / 2, -wh / 2, out + 0.004),
      V(ww / 2, -wh / 2, out + 0.004),
      V(ww / 2, wh / 2, out + 0.004),
      V(-ww / 2, wh / 2, out + 0.004),
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    m,
  );
  for (const s of [-1, 1]) {
    kit.box(key, c, wh + 0.02, 0.09, place(s * (ww / 2 + c / 2), 0, out + 0.035, 0, 0, 0, m), g);
    kit.box(key, 0.04, wh, 0.045, place(s * (ww / 2 - 0.02), 0, out + 0.02, 0, 0, 0, m), {
      ...g,
      bevel: 0,
    });
  }
  kit.box(key, ww + c * 2 + 0.06, 0.13, 0.1, place(0, wh / 2 + 0.065, out + 0.04, 0, 0, 0, m), g);
  kit.box(
    key,
    ww + c * 2 + 0.16,
    0.035,
    0.16,
    place(0, wh / 2 + 0.145, out + 0.06, 0.12, 0, 0, m),
    g,
  );
  kit.box(
    key,
    ww + c * 2 + 0.14,
    0.06,
    0.2,
    place(0, -wh / 2 - 0.03, out + 0.07, 0.08, 0, 0, m),
    g,
  );
  kit.box(key, ww + c * 2, 0.09, 0.05, place(0, -wh / 2 - 0.1, out + 0.02, 0, 0, 0, m), g);
  // Meeting rail and glazing bars
  kit.box(key, ww, 0.05, 0.05, place(0, 0.02, out + 0.022, 0, 0, 0, m), { ...g, bevel: 0 });
  for (const y of [-wh / 2 + 0.02, wh / 2 - 0.02])
    kit.box(key, ww, 0.045, 0.045, place(0, y, out + 0.02, 0, 0, 0, m), { ...g, bevel: 0 });
  for (const s of [-1, 0, 1])
    kit.box(
      key,
      0.022,
      wh,
      0.03,
      place(((s * ww) / 3.05) * (s === 0 ? 0 : 0.5), 0, out + 0.014, 0, 0, 0, m),
      { ...g, bevel: 0 },
    );
  for (const y of [-wh / 4, wh / 4])
    kit.box(key, ww, 0.022, 0.03, place(0, y, out + 0.014, 0, 0, 0, m), { ...g, bevel: 0 });
  if (spec.snow)
    kit.box(
      'snow',
      ww + c * 2 + 0.1,
      0.07,
      0.15,
      place(0, -wh / 2 + 0.03, out + 0.09, 0, 0, 0, m),
      { bevel: 0.03, tile: 0.5 },
    );
  if (!shutters) return;
  const sw = Math.max(0.24, ww * 0.42);
  for (const s of [-1, 1]) {
    const cx = s * (ww / 2 + c + sw / 2 + 0.015);
    for (let i = 0; i < 3; i++) {
      kit.box(
        'paint',
        sw / 3 - 0.008,
        wh + 0.08,
        0.03,
        place(cx + (i - 1) * (sw / 3), 0, out + 0.03, 0, 0, 0, m),
        { bevel: 0.006, tile: 0.7, color: spec.door },
      );
    }
    for (const y of [-wh * 0.32, wh * 0.32]) {
      kit.box('paint', sw * 0.94, 0.085, 0.028, place(cx, y, out + 0.056, 0, 0, 0, m), {
        bevel: 0.006,
        tile: 0.7,
        color: spec.door.clone().multiplyScalar(0.92),
      });
    }
    kit.box(
      'metal',
      0.05,
      0.05,
      0.02,
      place(cx - s * sw * 0.42, -wh * 0.32, out + 0.08, 0, 0, 0, m),
      { bevel: 0 },
    );
  }
}

/** Static door frame: casing, header and wall-side hinge blocks. Merged into the village mesh. */
export function buildDoorFrame(kit: MeshKit, spec: CottageSpec, m: THREE.Matrix4) {
  const rustic = spec.style === 'stone' || spec.style === 'log';
  const key = rustic ? 'wood' : 'paint';
  const trim = rustic ? PLANK : spec.trim;
  const out = spec.style === 'log' ? 0.1 : DOOR_OUT;
  const dw = DOOR_W;
  const dh = DOOR_H;
  // Wall-side hinge blocks on both edges of the opening
  for (const s of [-1, 1])
    kit.box(
      key,
      0.13,
      dh + 0.04,
      0.11,
      place(s * (dw / 2 + 0.065), dh / 2, out + 0.045, 0, 0, 0, m),
      { tile: 0.6, color: trim, baseShade: 0.2 },
    );
  // Header above the door
  kit.box(key, dw + 0.36, 0.16, 0.13, place(0, dh + 0.08, out + 0.055, 0, 0, 0, m), {
    tile: 0.6,
    color: trim,
  });
  // Sloped top trim
  kit.box(key, dw + 0.46, 0.04, 0.2, place(0, dh + 0.18, out + 0.08, 0.12, 0, 0, m), {
    tile: 0.6,
    color: trim,
  });
}

/**
 * Rotating door leaf built in a local frame whose origin is the hinge (left
 * edge of the opening). The door extends +X, its outer face is at +Z, and it
 * spans +Y from 0 to DOOR_H. The caller positions the group at the hinge and
 * swings it around Y. Built into a throwaway MeshKit so the leaf merges into
 * one mesh per material — cheap, and it rotates as a single group.
 */
export function buildDoorLeaf(kit: MeshKit, spec: CottageSpec) {
  const dw = DOOR_W;
  const dh = DOOR_H;
  const n = 5;
  const cx = dw / 2; // leaf-local centre X (door is offset from the hinge)
  // Five vertical planks
  for (let i = 0; i < n; i++) {
    kit.box('paint', dw / n - 0.006, dh, 0.06, place(((i + 0.5) * dw) / n, dh / 2, 0, 0, 0, 0), {
      bevel: 0.008,
      tile: 0.7,
      color: spec.door.clone().multiplyScalar(0.93 + (i % 2) * 0.12),
      baseShade: 0.18,
    });
  }
  // Rails across the leaf
  for (const y of [0.3, 1.02, 1.8])
    kit.box('paint', dw * 0.92, 0.12, 0.03, place(cx, y, 0.02, 0, 0, 0), {
      tile: 0.7,
      color: spec.door.clone().multiplyScalar(0.86),
    });
  // Glass transom
  kit.poly(
    'glass',
    [
      V(cx - 0.2, 1.24, 0.03),
      V(cx + 0.2, 1.24, 0.03),
      V(cx + 0.2, 1.64, 0.03),
      V(cx - 0.2, 1.64, 0.03),
    ],
    [
      [0.2, 0.3],
      [0.8, 0.3],
      [0.8, 0.9],
      [0.2, 0.9],
    ],
    place(0, 0, 0),
  );
  // Transom framing
  for (const s of [-1, 1]) {
    kit.box('paint', 0.05, 0.5, 0.03, place(cx + s * 0.22, 1.44, 0.04, 0, 0, 0), {
      bevel: 0.005,
      tile: 0.7,
      color: spec.door,
    });
    kit.box('paint', 0.49, 0.05, 0.03, place(cx, 1.44 + s * 0.225, 0.04, 0, 0, 0), {
      bevel: 0.005,
      tile: 0.7,
      color: spec.door,
    });
  }
  kit.box('paint', 0.022, 0.4, 0.03, place(cx, 1.44, 0.038, 0, 0, 0), {
    bevel: 0,
    tile: 0.7,
    color: spec.door,
  });
  // Forged handle near the free edge
  kit.box('metal', 0.035, 0.2, 0.035, place(cx + dw * 0.38, 0.98, 0.11, 0, 0, 0), {
    bevel: 0.01,
  });
  // Strap hinges near the hinge edge
  for (const y of [0.3, 1.8])
    kit.box('metal', 0.46, 0.045, 0.012, place(cx - dw * 0.24, y, 0.05, 0, 0, 0), {
      bevel: 0,
    });
}
