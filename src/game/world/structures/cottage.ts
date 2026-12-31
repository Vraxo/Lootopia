import * as THREE from 'three';
import { addBox, addCylinder } from '../../../engine/world/collider';
import { v3 as V } from '../../../engine/render/mesh';
import { makeCanvasTexture } from '../../../engine/render/canvasTexture';
import type { Collider } from '../../physics';
import { createSurfaceMaterial } from '../surface/materials';
import { MeshKit, place } from '../surface/meshKit';
import { createRng, terrainHeightAt } from '../terrainHeight';
import type { Door } from './buildings';

export type WallStyle = 'clapboard' | 'board' | 'stone' | 'log';

export interface CottageSpec {
  x: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  d: number;
  style: WallStyle;
  wall: THREE.Color;
  trim: THREE.Color;
  door: THREE.Color;
  roof: THREE.Color;
  seed: number;
  /** Snow blanket on the roof, sills and porch. */
  snow?: boolean;
}

const BASE = 0.36;
const ROOF_RISE = 1.72;
const EAVE = 0.52;
const VERGE = 0.46;
const PLANK = new THREE.Color(0.86, 0.78, 0.68);
const DARK_TIMBER = new THREE.Color(0.52, 0.43, 0.34);

// Door geometry (shared by the static frame and the rotating leaf).
const DOOR_W = 0.98;
const DOOR_H = 2.02;
const DOOR_OUT = 0.03; // door face offset from the wall surface
// Wall thickness for interior surfaces and door-gapped colliders.
const WALL_T = 0.12;

/** Painted interior seen through the panes: curtains, lamp glow and a dark room. */
/** Painted interior seen through the panes: curtains, lamp glow and a dark room. */
function createWindowTexture() {
  return makeCanvasTexture(128, 128, (g) => {
    const room = g.createRadialGradient(72, 60, 6, 64, 64, 90);
    room.addColorStop(0, '#8a6a3c');
    room.addColorStop(0.45, '#3d3122');
    room.addColorStop(1, '#14161a');
    g.fillStyle = room;
    g.fillRect(0, 0, 128, 128);
    for (const side of [0, 1]) {
      for (let i = 0; i < 6; i++) {
        const w = 40 - i * 6;
        g.fillStyle = i % 2 ? 'rgba(196,186,166,0.85)' : 'rgba(158,146,126,0.9)';
        g.beginPath();
        const x0 = side ? 128 : 0;
        const s = side ? -1 : 1;
        g.moveTo(x0, 0);
        g.lineTo(x0 + s * w, 0);
        g.quadraticCurveTo(x0 + s * w * 0.95, 60, x0 + s * w * 0.34, 92);
        g.lineTo(x0 + s * w * 0.5, 128);
        g.lineTo(x0, 128);
        g.fill();
      }
    }
  });
}

let shared: Record<string, THREE.Material> | null = null;

/** One material per surface; every building in the world shares them. */
export function structureMaterials() {
  if (shared) return shared;
  const glassMap = createWindowTexture();
  const glass = new THREE.MeshStandardMaterial({
    map: glassMap,
    emissiveMap: glassMap,
    emissive: 0xffffff,
    emissiveIntensity: 0.22,
    roughness: 0.08,
    metalness: 0,
    envMapIntensity: 1.5,
    vertexColors: true,
  });
  glass.userData.noShadow = true;
  shared = {
    paint: createSurfaceMaterial('paint', { vertexColors: true }),
    wood: createSurfaceMaterial('wood', { vertexColors: true }),
    shingles: createSurfaceMaterial('shingles', { vertexColors: true, normalScale: 1.2 }),
    stone: createSurfaceMaterial('fieldstone', { vertexColors: true, normalScale: 1.2 }),
    brick: createSurfaceMaterial('brick', { vertexColors: true }),
    snow: createSurfaceMaterial('snow', { vertexColors: true }),
    glass,
    metal: new THREE.MeshStandardMaterial({
      color: 0x34322f,
      roughness: 0.52,
      metalness: 0.75,
      vertexColors: true,
    }),
    lamp: new THREE.MeshStandardMaterial({
      color: 0xffb066,
      emissive: 0xffb066,
      emissiveIntensity: 1.6,
      roughness: 0.4,
      vertexColors: true,
    }),
  };
  return shared;
}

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

function buildWalls(kit: MeshKit, spec: CottageSpec, body: THREE.Matrix4, rng: () => number) {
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
function buildSlope(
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

function buildRoof(kit: MeshKit, spec: CottageSpec, body: THREE.Matrix4, rng: () => number) {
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

/** Double-hung window with casing, drip cap, sill, sashes and planked shutters. */
function buildWindow(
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
function buildDoorFrame(kit: MeshKit, spec: CottageSpec, m: THREE.Matrix4) {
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
function buildDoorLeaf(kit: MeshKit, spec: CottageSpec) {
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

function buildPorch(kit: MeshKit, spec: CottageSpec, body: THREE.Matrix4, rng: () => number) {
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
function buildWoodpile(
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

/**
 * Genuine walkable interior: timber floor with plank seams, a boarded ceiling,
 * inner wall linings (front split for the door opening), and a core furniture
 * set — rug, table, stool and bed. Built into the shared kit so it merges into
 * the village mesh at no extra draw call. Returns the world position of the
 * lamp that lights the room.
 */
function buildInterior(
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
