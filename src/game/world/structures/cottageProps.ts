import * as THREE from 'three';
import { v3 as V } from '../../../engine/render/mesh';
import { MeshKit, place } from '../surface/meshKit';
import { BASE, DARK_TIMBER, PLANK, type CottageSpec } from './cottageShared';
import { buildSlope } from './cottageShell';

/** Cottage exterior accessories: porch, woodpile, barrel and crate. */

export function buildPorch(
  kit: MeshKit,
  spec: CottageSpec,
  body: THREE.Matrix4,
  rng: () => number,
) {
  const { w, d } = spec;
  const width = w * 0.66;
  const depth = 1.42;
  const front = d / 2 + depth;
  const deckY = BASE - 0.03;
  const rustic = spec.style === 'stone' || spec.style === 'log';
  const key = rustic ? 'wood' : 'paint';
  const trim = rustic ? PLANK : spec.trim;
  // Joists, skirt and individually laid deck boards
  kit.box('wood', width, 0.2, 0.06, place(0, deckY - 0.15, front - 0.05, 0, 0, 0, body), {
    color: DARK_TIMBER,
  });
  for (const s of [-1, 1]) {
    kit.box(
      'wood',
      0.06,
      0.2,
      depth,
      place((s * width) / 2, deckY - 0.15, d / 2 + depth / 2, 0, 0, 0, body),
      { color: DARK_TIMBER },
    );
    kit.box(
      'stone',
      0.26,
      0.5,
      0.26,
      place(s * (width / 2 - 0.16), deckY - 0.42, front - 0.18, 0, 0, 0, body),
      { bevel: 0.03, tile: 0.5 },
    );
  }
  const boards = Math.round(width / 0.155);
  for (let i = 0; i < boards; i++) {
    const bw = width / boards;
    kit.box(
      'wood',
      bw - 0.012,
      0.045,
      depth + 0.03 + rng() * 0.025,
      place(-width / 2 + bw * (i + 0.5), deckY - 0.022, d / 2 + depth / 2 + 0.02, 0, 0, 0, body),
      { bevel: 0.006, grain: 'z', color: PLANK.clone().multiplyScalar(0.78 + rng() * 0.32) },
    );
  }
  // Step
  for (let i = 0; i < 2; i++)
    kit.box('wood', 1.3, 0.05, 0.155, place(0, 0.14, front + 0.1 + i * 0.165, 0, 0, 0, body), {
      bevel: 0.008,
      color: PLANK.clone().multiplyScalar(0.85 + i * 0.1),
    });
  for (const s of [-1, 1])
    kit.box('wood', 0.06, 0.3, 0.3, place(s * 0.56, -0.02, front + 0.17, 0, 0, 0, body), {
      grain: 'z',
      color: DARK_TIMBER,
    });

  // Lean-to roof on posts with angled braces
  const eaveY = BASE + 2.1;
  const angle = 0.3;
  const reach = depth + 0.28;
  const m = place(0, eaveY + Math.sin(angle) * reach, d / 2 + 0.02, angle, 0, 0, body);
  buildSlope(kit, m, width + 0.5, reach / Math.cos(angle), spec.roof, rng, !!spec.snow, 0.012);
  for (const s of [-1, 1]) {
    kit.box(
      key,
      0.045,
      0.15,
      reach / Math.cos(angle),
      place((s * (width + 0.5)) / 2, -0.07, reach / Math.cos(angle) / 2, 0, 0, 0, m),
      { tile: 0.6, grain: 'z', color: trim },
    );
  }
  const postH = eaveY - BASE + 0.02;
  const px = width / 2 - 0.09;
  const pz = front - 0.12;
  for (const s of [-1, 1]) {
    kit.box(key, 0.13, postH, 0.13, place(s * px, BASE + postH / 2 - 0.02, pz, 0, 0, 0, body), {
      bevel: 0.018,
      tile: 0.6,
      color: trim,
      baseShade: 0.12,
    });
    kit.box(key, 0.18, 0.09, 0.18, place(s * px, BASE + 0.03, pz, 0, 0, 0, body), {
      tile: 0.6,
      color: trim,
    });
    kit.box(key, 0.07, 0.56, 0.07, place(s * (px - 0.2), eaveY - 0.2, pz, 0, 0, s * -0.78, body), {
      tile: 0.6,
      color: trim,
    });
  }
  kit.box(key, width + 0.1, 0.16, 0.1, place(0, eaveY + 0.04, pz, 0, 0, 0, body), {
    tile: 0.6,
    color: trim,
  });
  // Balustrade either side of the step
  for (const s of [-1, 1]) {
    const x0 = 0.72;
    const len = px - x0;
    if (len > 0.3) {
      const cx = s * (x0 + len / 2);
      for (const y of [0.17, 0.84])
        kit.box(key, len, 0.06, 0.07, place(cx, BASE + y, pz, 0, 0, 0, body), {
          tile: 0.6,
          color: trim,
        });
      const bars = Math.round(len / 0.13);
      for (let i = 0; i < bars; i++)
        kit.box(
          key,
          0.034,
          0.64,
          0.034,
          place(s * (x0 + ((i + 0.5) * len) / bars), BASE + 0.5, pz, 0, 0, 0, body),
          { bevel: 0, tile: 0.6, color: trim },
        );
      kit.box(key, 0.1, 0.98, 0.1, place(s * x0, BASE + 0.46, pz, 0, 0, 0, body), {
        bevel: 0.014,
        tile: 0.6,
        color: trim,
      });
    }
    for (const y of [0.17, 0.84])
      kit.box(
        key,
        0.07,
        0.06,
        depth - 0.16,
        place(s * px, BASE + y, d / 2 + depth / 2 - 0.06, 0, 0, 0, body),
        { tile: 0.6, color: trim },
      );
    for (let i = 0; i < 8; i++)
      kit.box(
        key,
        0.034,
        0.64,
        0.034,
        place(s * px, BASE + 0.5, d / 2 + 0.14 + (i * (depth - 0.36)) / 7, 0, 0, 0, body),
        { bevel: 0, tile: 0.6, color: trim },
      );
  }
}

/** Split logs stacked under the eave. */
export function buildWoodpile(
  kit: MeshKit,
  body: THREE.Matrix4,
  x: number,
  z: number,
  yaw: number,
  length: number,
  rng: () => number,
) {
  const m = place(x, 0, z, 0, yaw, 0, body);
  let row = 0;
  for (let y = 0.1; y < 1.0; y += 0.165, row++) {
    for (let u = -length / 2 + 0.1 + (row % 2) * 0.08; u < length / 2 - 0.06; u += 0.175) {
      const r = 0.072 + rng() * 0.022;
      kit.log(
        'wood',
        r,
        r * 0.95,
        0.44 + rng() * 0.05,
        place(u + (rng() - 0.5) * 0.02, y, -0.02 + rng() * 0.03, Math.PI / 2, rng() * 0.05, 0, m),
        rng,
        {
          sides: 6,
          rings: 1,
          rough: 0.16,
          bow: 0,
          tile: 1.1,
          dome: 0,
          color: new THREE.Color(0.9, 0.76, 0.6).multiplyScalar(0.75 + rng() * 0.45),
        },
      );
    }
  }
  for (const s of [-1, 1])
    kit.log(
      'wood',
      0.045,
      0.04,
      1.25,
      place((s * length) / 2, -0.12, 0.2, 0, 0, s * 0.04, m),
      rng,
      { sides: 6, rings: 1, color: DARK_TIMBER },
    );
}

/** Coopered barrel with bulging staves and iron hoops. */
export function buildBarrel(kit: MeshKit, m: THREE.Matrix4, rng: () => number, scale = 1) {
  const h = 0.92 * scale;
  const staves = 14;
  const r = (t: number) => (0.27 + 0.065 * Math.sin(t * Math.PI)) * scale;
  const rows = 5;
  for (let i = 0; i < staves; i++) {
    const a0 = (i / staves) * Math.PI * 2;
    const a1 = ((i + 0.93) / staves) * Math.PI * 2;
    const c = PLANK.clone().multiplyScalar(0.62 + rng() * 0.3);
    const u = rng() * 4;
    for (let j = 0; j < rows; j++) {
      const t0 = j / rows;
      const t1 = (j + 1) / rows;
      const P = (a: number, t: number) => V(Math.cos(a) * r(t), t * h, Math.sin(a) * r(t));
      const s0 = 0.7 + 0.3 * Math.min(1, t0 * 3);
      kit.poly(
        'wood',
        [P(a1, t0), P(a0, t0), P(a0, t1), P(a1, t1)],
        [
          [u, -t0 * h * 0.7],
          [u + 0.08, -t0 * h * 0.7],
          [u + 0.08, -t1 * h * 0.7],
          [u, -t1 * h * 0.7],
        ],
        m,
        c,
        [s0, s0, 1, 1],
      );
    }
  }
  const lid = Array.from({ length: staves }, (_, i) =>
    V(
      Math.cos((-i / staves) * 6.283) * r(1) * 0.95,
      h * 0.965,
      Math.sin((-i / staves) * 6.283) * r(1) * 0.95,
    ),
  );
  kit.poly(
    'wood',
    lid,
    lid.map((p) => [p.x, p.z] as const),
    m,
    PLANK.clone().multiplyScalar(0.6),
  );
  for (const t of [0.09, 0.3, 0.7, 0.91]) {
    for (let i = 0; i < staves; i++) {
      const a0 = (i / staves) * Math.PI * 2;
      const a1 = ((i + 1) / staves) * Math.PI * 2;
      const P = (a: number, y: number) =>
        V(Math.cos(a) * (r(y / h) + 0.008), y, Math.sin(a) * (r(y / h) + 0.008));
      const y = t * h;
      kit.poly(
        'metal',
        [P(a1, y - 0.022), P(a0, y - 0.022), P(a0, y + 0.022), P(a1, y + 0.022)],
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        m,
      );
    }
  }
}

/** Slatted produce crate. */
export function buildCrate(kit: MeshKit, m: THREE.Matrix4, rng: () => number, size = 0.62) {
  const s = size;
  for (const [rx, ry] of [
    [0, 0],
    [0, 1],
    [0, 2],
    [0, 3],
  ] as const) {
    const side = place(0, s / 2, 0, rx, (ry * Math.PI) / 2, 0, m);
    for (let i = 0; i < 4; i++) {
      kit.box(
        'wood',
        s - 0.02,
        s / 4 - 0.018,
        0.022,
        place(0, -s / 2 + (s * (i + 0.5)) / 4, s / 2 - 0.02, 0, 0, 0, side),
        { bevel: 0.004, color: PLANK.clone().multiplyScalar(0.75 + rng() * 0.35) },
      );
    }
    kit.box('wood', 0.06, s, 0.06, place(s / 2 - 0.03, 0, s / 2 - 0.03, 0, 0, 0, side), {
      bevel: 0.006,
      color: PLANK.clone().multiplyScalar(0.7),
    });
  }
  for (let i = 0; i < 4; i++)
    kit.box(
      'wood',
      s,
      0.022,
      s / 4 - 0.016,
      place(0, s - 0.02, -s / 2 + (s * (i + 0.5)) / 4, 0, 0, 0, m),
      { bevel: 0.004, grain: 'x', color: PLANK.clone().multiplyScalar(0.8 + rng() * 0.3) },
    );
}
