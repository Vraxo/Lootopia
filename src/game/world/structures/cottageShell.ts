import * as THREE from 'three';
import { v3 as V } from '../../../engine/render/mesh';
import { MeshKit, place } from '../surface/meshKit';
import {
  BASE,
  DARK_TIMBER,
  DOOR_H,
  DOOR_W,
  EAVE,
  ROOF_RISE,
  VERGE,
  type CottageSpec,
} from './cottageShared';

/** Cottage shell: walls (clapboard/board/stone/log) and the shingled roof. */

/** Shades wall colour towards the ground and under the eaves (cheap baked occlusion). */
function wallShade(y: number, top: number) {
  const low = 0.74 + 0.26 * Math.min(1, Math.max(0, y - 0.2) / 0.7);
  const high = 0.7 + 0.3 * Math.min(1, Math.max(0, top - y) / 0.55);
  return low * high;
}

interface Wall {
  /** Matrix whose local +Z faces outwards, x along the wall, y up from the sill. */
  matrix: THREE.Matrix4;
  width: number;
  gable: boolean;
  /** For a front panel beside the doorway: which local side (-1 left, +1 right) faces the door. */
  doorSide?: -1 | 1;
}

export function buildWalls(
  kit: MeshKit,
  spec: CottageSpec,
  body: THREE.Matrix4,
  rng: () => number,
) {
  const { w, h, d } = spec;
  // The front wall is two panels either side of the doorway; a lintel closes the top.
  const frontMatrix = place(0, BASE, d / 2, 0, 0, 0, body);
  const panelW = (w - DOOR_W) / 2;
  const panelX = DOOR_W / 2 + panelW / 2;
  const frontPanels: Wall[] = [-1, 1].map((s) => ({
    matrix: place(s * panelX, 0, 0, 0, 0, 0, frontMatrix),
    width: panelW,
    gable: false,
    doorSide: s === -1 ? 1 : -1,
  }));
  const walls: Wall[] = [
    ...frontPanels,
    { matrix: place(0, BASE, -d / 2, 0, Math.PI, 0, body), width: w, gable: false },
    { matrix: place(w / 2, BASE, 0, 0, Math.PI / 2, 0, body), width: d, gable: true },
    { matrix: place(-w / 2, BASE, 0, 0, -Math.PI / 2, 0, body), width: d, gable: true },
  ];
  const slopeRun = d / 2 + EAVE;
  // Half width of the gable wall at height y (Infinity below the eaves).
  const halfAt = (wall: Wall, y: number) => {
    const half = wall.width / 2;
    if (!wall.gable) return half;
    const roofY = h - (ROOF_RISE * EAVE) / slopeRun;
    return Math.min(half, ((roofY + ROOF_RISE - y) / ROOF_RISE) * slopeRun - 0.02);
  };
  const tint = spec.wall.clone();
  for (const wall of walls) {
    const top = wall.gable ? h + ROOF_RISE - (ROOF_RISE * EAVE) / slopeRun - 0.05 : h;
    if (spec.style === 'stone') {
      // Rubble wall to the eaves; gables close in clapboard above.
      const cols = 6;
      const rows = 4;
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const x0 = -wall.width / 2 + (wall.width * i) / cols;
          const x1 = -wall.width / 2 + (wall.width * (i + 1)) / cols;
          const y0 = (h * j) / rows;
          const y1 = (h * (j + 1)) / rows;
          kit.poly(
            'stone',
            [V(x0, y0, 0.02), V(x1, y0, 0.02), V(x1, y1, 0.02), V(x0, y1, 0.02)],
            [
              [x0 * 0.5, -y0 * 0.5],
              [x1 * 0.5, -y0 * 0.5],
              [x1 * 0.5, -y1 * 0.5],
              [x0 * 0.5, -y1 * 0.5],
            ],
            wall.matrix,
            spec.wall,
            [wallShade(y0, h), wallShade(y0, h), wallShade(y1, h), wallShade(y1, h)],
          );
        }
      }
    }
    if (spec.style === 'log') {
      const r = 0.145;
      for (let y = r * 0.7; y < top - 0.03; y += r * 1.74) {
        const half = halfAt(wall, y + r * 0.6);
        if (half < 0.3) break;
        const over = y < h ? 0.2 : 0;
        // No overhang into the doorway: that side ends at the door jamb.
        const overL = wall.doorSide === -1 ? 0 : over;
        const overR = wall.doorSide === 1 ? 0 : over;
        const k = 0.86 + rng() * 0.24;
        kit.log(
          'wood',
          r,
          r * 0.95,
          half * 2 + overL + overR,
          place(
            -(half + overL),
            y + (wall.gable ? r * 0.87 : 0),
            -0.05,
            0,
            0,
            -Math.PI / 2,
            wall.matrix,
          ),
          rng,
          {
            sides: 8,
            rings: 3,
            rough: 0.05,
            bow: 0.002,
            tile: 0.55,
            color: spec.wall.clone().multiplyScalar(k),
            dome: 0.1,
          },
        );
      }
      continue;
    }
    if (spec.style === 'board') {
      // Board-and-batten: wide planks with a batten over each joint
      const step = 0.29;
      const n = Math.max(3, Math.round(wall.width / step));
      const bw = wall.width / n;
      for (let i = 0; i < n; i++) {
        const x0 = -wall.width / 2 + i * bw;
        const x1 = x0 + bw;
        const yTop = (x: number) =>
          wall.gable
            ? Math.min(
                top,
                h +
                  ROOF_RISE -
                  (ROOF_RISE * EAVE) / slopeRun -
                  (Math.abs(x) / slopeRun) * ROOF_RISE -
                  0.03,
              )
            : h;
        const k = 0.9 + rng() * 0.2;
        const c = tint.clone().multiplyScalar(k);
        const u = rng() * 6;
        const t0 = yTop(x0);
        const t1 = yTop(x1);
        const mid = Math.min(h - 0.6, 1.0);
        kit.poly(
          'paint',
          [V(x0, -0.06, 0.02), V(x1, -0.06, 0.02), V(x1, mid, 0.02), V(x0, mid, 0.02)],
          [
            [u, 0],
            [u + bw * 0.6, 0],
            [u + bw * 0.6, -mid * 0.6],
            [u, -mid * 0.6],
          ],
          wall.matrix,
          c,
          [0.72, 0.72, 1, 1],
        );
        kit.poly(
          'paint',
          [V(x0, mid, 0.02), V(x1, mid, 0.02), V(x1, t1, 0.02), V(x0, t0, 0.02)],
          [
            [u, -mid * 0.6],
            [u + bw * 0.6, -mid * 0.6],
            [u + bw * 0.6, -t1 * 0.6],
            [u, -t0 * 0.6],
          ],
          wall.matrix,
          c,
          [1, 1, 0.74, 0.74],
        );
        if (i > 0) {
          const bh = t0 + 0.06;
          kit.box('paint', 0.055, bh, 0.034, place(x0, bh / 2 - 0.06, 0.03, 0, 0, 0, wall.matrix), {
            bevel: 0,
            tile: 0.6,
            color: c,
            baseShade: 0.2,
          });
        }
      }
      continue;
    }
    // Lapped clapboard: every course is a tilted board with a real shadow line
    const step = 0.158;
    const from = spec.style === 'stone' ? h : -0.04;
    if (spec.style === 'stone' && !wall.gable) continue;
    const sideTint = spec.style === 'stone' ? DARK_TIMBER.clone().multiplyScalar(1.3) : tint;
    const key = spec.style === 'stone' ? 'wood' : 'paint';
    for (let y = from; y < top - 0.02; y += step) {
      const y1 = Math.min(top, y + step + 0.012);
      const a = halfAt(wall, y);
      const b = Math.max(0.01, halfAt(wall, y1));
      const lip = 0.042;
      const back = 0.012;
      const c = sideTint.clone().multiplyScalar(0.94 + rng() * 0.12);
      const u = rng() * 9;
      const s0 = wallShade(y, wall.gable ? 99 : h);
      const s1 = wallShade(y1, wall.gable ? 99 : h) * 0.72;
      // Grain runs along the board (texture v)
      kit.poly(
        key,
        [V(-a, y, lip), V(a, y, lip), V(b, y1, back), V(-b, y1, back)],
        [
          [u, -a * 0.6],
          [u, a * 0.6],
          [u + 0.1, b * 0.6],
          [u + 0.1, -b * 0.6],
        ],
        wall.matrix,
        c,
        [s0, s0, s1, s1],
      );
      kit.poly(
        key,
        [V(-a, y, back), V(a, y, back), V(a, y, lip), V(-a, y, lip)],
        [
          [u, -a * 0.6],
          [u, a * 0.6],
          [u + 0.02, a * 0.6],
          [u + 0.02, -a * 0.6],
        ],
        wall.matrix,
        c,
        [0.4, 0.4, 0.55, 0.55],
      );
    }
  }
  // Lintel: closes the wall above the doorway so the opening reads as a real doorway.
  const lintelKey = spec.style === 'stone' ? 'stone' : spec.style === 'log' ? 'wood' : 'paint';
  kit.box(
    lintelKey,
    w,
    h - (DOOR_H - 0.02),
    0.04,
    place(0, DOOR_H - 0.02 + (h - (DOOR_H - 0.02)) / 2, 0.02, 0, 0, 0, frontMatrix),
    { bevel: 0, color: spec.wall.clone() },
  );

  if (spec.style !== 'log') {
    // Corner boards (or quoins), frieze and skirt tie the walls together
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        if (spec.style === 'stone') {
          for (let i = 0; i * 0.3 < h - 0.1; i++) {
            const long = i % 2 === 0;
            kit.box(
              'stone',
              long ? 0.42 : 0.26,
              0.27,
              long ? 0.26 : 0.42,
              place(
                (sx * (w - (long ? 0.3 : 0.16))) / 2,
                BASE + 0.16 + i * 0.3,
                (sz * (d - (long ? 0.16 : 0.3))) / 2,
                0,
                0,
                0,
                body,
              ),
              {
                bevel: 0.03,
                tile: 0.45,
                color: new THREE.Color(1.12, 1.08, 1.0).multiplyScalar(0.9 + rng() * 0.2),
              },
            );
          }
        } else {
          kit.box(
            'paint',
            0.17,
            h + 0.04,
            0.17,
            place(
              (sx * w) / 2 - sx * 0.035,
              BASE + h / 2,
              (sz * d) / 2 - sz * 0.035,
              0,
              0,
              0,
              body,
            ),
            { bevel: 0.012, tile: 0.6, color: spec.trim, baseShade: 0.22 },
          );
        }
      }
    }
    for (const s of [-1, 1]) {
      kit.box(
        spec.style === 'stone' ? 'wood' : 'paint',
        w + 0.1,
        0.18,
        0.07,
        place(0, BASE + h - 0.08, s * (d / 2 + 0.035), 0, 0, 0, body),
        {
          tile: 0.6,
          color: spec.style === 'stone' ? DARK_TIMBER : spec.trim.clone().multiplyScalar(0.86),
        },
      );
    }
  }
}

/** Slope covered in overlapping shingle courses, slightly swaybacked like an old roof. */
export function buildSlope(
  kit: MeshKit,
  matrix: THREE.Matrix4,
  width: number,
  length: number,
  color: THREE.Color,
  rng: () => number,
  snow: boolean,
  sag = 0.045,
) {
  // Local frame: x along the ridge, z down the slope from the ridge, +y out of the roof.
  const segments = 6;
  const step = 0.215;
  const courses = Math.ceil(length / step);
  const drop = (x: number, z: number) =>
    -sag *
    (1 - (2 * x) / width) *
    (1 + (2 * x) / width) *
    Math.sin(Math.min(1, z / length + 0.18) * Math.PI * 0.8);
  for (let c = 0; c < courses; c++) {
    const z0 = Math.max(0, c * step - 0.05);
    const z1 = Math.min(length, (c + 1) * step);
    const u = rng();
    const v = c % 4;
    for (let i = 0; i < segments; i++) {
      const x0 = -width / 2 + (width * i) / segments;
      const x1 = x0 + width / segments;
      const k = color.clone().multiplyScalar(0.86 + rng() * 0.26);
      const p = (x: number, z: number, y: number) => V(x, y + drop(x, z), z);
      kit.poly(
        'shingles',
        [p(x0, z0, 0.006), p(x0, z1, 0.034), p(x1, z1, 0.034), p(x1, z0, 0.006)],
        [
          [x0 * 0.5 + u, v * 0.25],
          [x0 * 0.5 + u, (v + 1) * 0.25],
          [x1 * 0.5 + u, (v + 1) * 0.25],
          [x1 * 0.5 + u, v * 0.25],
        ],
        matrix,
        k,
        [0.72, 1, 1, 0.72],
      );
      kit.poly(
        'shingles',
        [p(x0, z1, 0.034), p(x0, z1, -0.004), p(x1, z1, -0.004), p(x1, z1, 0.034)],
        [
          [x0 * 0.5 + u, (v + 0.96) * 0.25],
          [x0 * 0.5 + u, (v + 1) * 0.25],
          [x1 * 0.5 + u, (v + 1) * 0.25],
          [x1 * 0.5 + u, (v + 0.96) * 0.25],
        ],
        matrix,
        k,
        [0.6, 0.4, 0.4, 0.6],
      );
    }
  }
  // Deck under the shingles closes the roof from below
  kit.box('wood', width, 0.07, length, place(0, -0.045, length / 2, 0, 0, 0, matrix), {
    bevel: 0,
    grain: 'x',
    color: DARK_TIMBER,
  });
  if (!snow) return;
  const nx = 18;
  const nz = 9;
  const depth = (i: number, j: number) => {
    const ex = Math.min(1, Math.min(i, nx - i) / 1.6);
    const ez = Math.min(1, (nz - j) / 1.3);
    const lump = 0.5 + 0.5 * Math.sin(i * 1.3 + rngPhase) * Math.sin(j * 1.1 + rngPhase * 1.7);
    return 0.03 + (0.17 + 0.09 * lump) * Math.sqrt(Math.max(0, ex * ez));
  };
  const rngPhase = rng() * 6;
  const point = (i: number, j: number) => {
    const x = (i / nx - 0.5) * (width + 0.06);
    const z = (j / nz) * (length + 0.07);
    return V(x, depth(i, j) + drop(x, z), z);
  };
  kit.sheet('snow', nx, nz, point, matrix, 0.5);
  // Rolled snow lip at the eave
  for (let i = 0; i < nx; i++) {
    const a = point(i, nz);
    const b = point(i + 1, nz);
    kit.poly(
      'snow',
      [
        a,
        V(a.x, -0.07 - 0.05 * Math.sin(i * 2.1), a.z),
        V(b.x, -0.07 - 0.05 * Math.sin((i + 1) * 2.1), b.z),
        b,
      ],
      [
        [a.x, 0],
        [a.x, 0.1],
        [b.x, 0.1],
        [b.x, 0],
      ],
      matrix,
      new THREE.Color(0.82, 0.88, 0.97),
    );
  }
}

export function buildRoof(kit: MeshKit, spec: CottageSpec, body: THREE.Matrix4, rng: () => number) {
  const { w, h, d } = spec;
  const run = d / 2 + EAVE;
  const length = Math.hypot(run, ROOF_RISE);
  const angle = Math.atan2(ROOF_RISE, run);
  const ridgeY = BASE + h + ROOF_RISE - (ROOF_RISE * EAVE) / run + 0.08;
  const width = w + VERGE * 2;
  const trimKey = spec.style === 'clapboard' || spec.style === 'board' ? 'paint' : 'wood';
  const trim = trimKey === 'paint' ? spec.trim : DARK_TIMBER;
  for (const side of [1, -1]) {
    const m = place(0, ridgeY, 0, angle, side > 0 ? 0 : Math.PI, 0, body);
    // Euler order YXZ: pitch down the slope, then face front or back
    buildSlope(kit, m, width, length + 0.02, spec.roof, rng, !!spec.snow);
    // Barge boards on both gables, fascia and rafter tails along the eave
    for (const sx of [-1, 1]) {
      kit.box(
        trimKey,
        0.05,
        0.2,
        length + 0.05,
        place((sx * width) / 2, -0.09, length / 2, 0, 0, 0, m),
        { tile: 0.6, grain: 'z', color: trim },
      );
    }
    const rafters = Math.round(w / 0.62);
    for (let i = 0; i <= rafters; i++) {
      const x = -w / 2 + (w * i) / rafters;
      kit.box('wood', 0.075, 0.13, 0.72, place(x, -0.14, length - 0.38, 0, 0, 0, m), {
        bevel: 0.008,
        grain: 'z',
        color: DARK_TIMBER,
      });
    }
    // Ridge capping
    if (!spec.snow) {
      const caps = Math.round(width / 0.32);
      for (let i = 0; i < caps; i++) {
        const x = -width / 2 + (width * (i + 0.5)) / caps;
        kit.box(
          'shingles',
          width / caps + 0.05,
          0.022,
          0.2,
          place(
            x,
            0.045 + (i % 2) * 0.007 - 0.045 * (1 - Math.pow((2 * x) / width, 2)) * 0.55,
            0.085,
            0,
            0,
            0.03,
            m,
          ),
          { bevel: 0.004, tile: 0.5, color: spec.roof.clone().multiplyScalar(0.8 + rng() * 0.25) },
        );
      }
    }
  }
  // Brick stack with corbelled crown and clay pots
  const cx = (rng() < 0.5 ? 1 : -1) * w * 0.27;
  const cz = -d * 0.2;
  const topY = ridgeY + 0.72;
  const botY = BASE + h - 0.2;
  const brick = new THREE.Color(1, 1, 1);
  kit.box('brick', 0.66, topY - botY, 0.56, place(cx, (topY + botY) / 2, cz, 0, 0, 0, body), {
    bevel: 0.012,
    tile: 0.8,
    grain: 'y',
    color: brick,
  });
  kit.box('brick', 0.76, 0.1, 0.66, place(cx, topY - 0.12, cz, 0, 0, 0, body), {
    bevel: 0.01,
    tile: 0.8,
    grain: 'x',
    color: brick,
  });
  kit.box('brick', 0.84, 0.1, 0.74, place(cx, topY - 0.02, cz, 0, 0, 0, body), {
    bevel: 0.01,
    tile: 0.8,
    grain: 'x',
    color: brick,
  });
  kit.box('stone', 0.9, 0.07, 0.8, place(cx, topY + 0.065, cz, 0, 0, 0, body), {
    bevel: 0.02,
    tile: 0.4,
  });
  for (const s of [-1, 1]) {
    kit.log('brick', 0.095, 0.08, 0.26, place(cx + s * 0.17, topY + 0.08, cz, 0, 0, 0, body), rng, {
      sides: 9,
      rings: 1,
      rough: 0.01,
      bow: 0,
      tile: 1.4,
      dome: -0.4,
      color: new THREE.Color(1.1, 0.92, 0.8),
    });
  }
  if (spec.snow)
    kit.box('snow', 0.92, 0.12, 0.82, place(cx, topY + 0.13, cz, 0, 0, 0, body), {
      bevel: 0.05,
      tile: 0.5,
    });
  return V(cx, topY + 0.35, cz);
}
