import * as THREE from 'three';
import { tallGrassFactor, woodlandFactor } from '../biomes';
import { createFoliageMaterial } from '../surface/foliageMaterial';
import {
  createRng,
  meadowGrassFactor,
  purpleFlowerMask,
  ROAD_WIDTH,
  roadDistance,
  terrainHeightAt,
  trailDistance,
  yellowFlowerMask,
} from '../terrainHeight';
import {
  InstanceField,
  type FieldItem,
  type VegetationDirector,
} from '../vegetation/instanceField';
import {
  addCard,
  addFrond,
  addLimb,
  bloomRect,
  CELL,
  cellRect,
  PlantMesh,
  type Canopy,
} from '../vegetation/plantGeometry';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function canopyOf(height: number, radius: number, bend = 0.5): Canopy {
  return { center: V(0, height * 0.25, 0), radius: V(radius, height, radius), height, bend };
}

/** Wildflower clump: thin stems with cupped, tilted blossoms and a few basal leaves. */
function createBloomClump(
  bloom: number,
  count: number,
  height: number,
  size: number,
  seed: number,
) {
  const rng = createRng(seed);
  const mesh = new PlantMesh();
  const canopy = canopyOf(height, 0.4, 0.35);
  const [u0, v0, u1, v1] = bloomRect(bloom);
  const fern = cellRect(CELL.dock);
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996 + rng();
    const d = 0.05 + 0.24 * Math.sqrt((i + 0.3) / count);
    const h = height * (0.68 + rng() * 0.5);
    const top = V(Math.cos(a) * d * 1.5, h, Math.sin(a) * d * 1.5);
    const foot = V(Math.cos(a) * d * 0.6, -0.03, Math.sin(a) * d * 0.6);
    // Stem samples the green midrib of the dock leaf cell
    const across = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.0055);
    const stem: [number, number, number] = [0.62, 0.72, 0.5];
    const su = (fern[0] + fern[2]) / 2;
    const sv = fern[1] + (fern[3] - fern[1]) * 0.55;
    const s0 = mesh.vertex(foot.clone().sub(across), V(0, 1, 0), su, sv, stem, [0, 0, 0, 0.45]);
    mesh.vertex(foot.clone().add(across), V(0, 1, 0), su + 0.002, sv, stem, [0, 0, 0, 0.45]);
    mesh.vertex(top.clone().sub(across), V(0, 1, 0), su, sv + 0.01, stem, [0.5, 0, 0, 1]);
    mesh.vertex(top.clone().add(across), V(0, 1, 0), su + 0.002, sv + 0.01, stem, [0.5, 0, 0, 1]);
    mesh.index.push(s0, s0 + 1, s0 + 2, s0 + 1, s0 + 3, s0 + 2);
    // Blossom: shallow cone facing up and outwards
    const face = V(
      Math.cos(a) * (0.35 + rng() * 0.5),
      1,
      Math.sin(a) * (0.35 + rng() * 0.5),
    ).normalize();
    const x = V(0, 0, 1).cross(face).normalize();
    const y = face.clone().cross(x);
    const r = size * (0.78 + rng() * 0.44) * 0.5;
    const spin = rng() * 6.28;
    const shade = 0.92 + rng() * 0.16;
    const col: [number, number, number] = [shade, shade, shade];
    const centre = mesh.vertex(top, face, (u0 + u1) / 2, (v0 + v1) / 2, col, [0.5, 0.3, rng(), 1]);
    const corners: number[] = [];
    for (let k = 0; k < 4; k++) {
      const q = spin + (k * Math.PI) / 2;
      const p = top
        .clone()
        .addScaledVector(x, Math.cos(q) * r * 1.414)
        .addScaledVector(y, Math.sin(q) * r * 1.414)
        .addScaledVector(face, r * 0.3);
      const c = Math.PI / 4 + (k * Math.PI) / 2;
      corners.push(
        mesh.vertex(
          p,
          face,
          (u0 + u1) / 2 + Math.cos(c) * 0.7071 * (u1 - u0),
          (v0 + v1) / 2 + Math.sin(c) * 0.7071 * (v1 - v0),
          col,
          [0.5, 0.5, rng(), 1],
        ),
      );
    }
    for (let k = 0; k < 4; k++) mesh.index.push(centre, corners[k], corners[(k + 1) % 4]);
    if (i % 2 === 0) {
      const l = 0.16 + rng() * 0.1;
      addFrond(
        mesh,
        [
          foot,
          foot.clone().add(V(Math.cos(a) * l * 0.6, l * 0.7, Math.sin(a) * l * 0.6)),
          foot.clone().add(V(Math.cos(a) * l * 1.3, l * 0.8, Math.sin(a) * l * 1.3)),
        ],
        0.07,
        0.1,
        [fern[0] + 0.098, fern[1], fern[0] + 0.152, fern[3]],
        canopy,
        [0.8, 0.9, 0.7],
        (t) => 0.5 + 0.5 * t,
      );
    }
  }
  return mesh.build();
}

/** Upright cards crossed around a shared base (lupins, seeding grass, docks). */
function createCrossed(
  cell: number,
  cards: number,
  height: number,
  width: number,
  spread: number,
  seed: number,
  bend = 0.45,
) {
  const rng = createRng(seed);
  const mesh = new PlantMesh();
  const canopy = canopyOf(height, width, bend);
  const rect = cellRect(cell);
  for (let i = 0; i < cards; i++) {
    const a = (i / cards) * Math.PI * 2 + rng() * 0.8;
    const d = spread * Math.sqrt(rng());
    const lean = 0.05 + rng() * 0.16;
    const h = height * (0.78 + rng() * 0.38);
    const base = V(Math.cos(a) * d, -0.03, Math.sin(a) * d);
    const dir = V(Math.cos(a) * lean, 1, Math.sin(a) * lean);
    const k = 0.9 + rng() * 0.2;
    addFrond(
      mesh,
      [
        base,
        base.clone().addScaledVector(dir, h * 0.5),
        base
          .clone()
          .addScaledVector(dir, h)
          .add(V(Math.cos(a) * lean * 0.3, 0, Math.sin(a) * lean * 0.3)),
      ],
      width * (0.85 + rng() * 0.3),
      0.06,
      rect,
      canopy,
      [k, k, k],
      (t) => 0.42 + 0.58 * Math.min(1, t * 1.7),
      rng() * Math.PI,
    );
  }
  return mesh.build();
}

/** Fern crown: arching fronds radiating from the rootstock. */
function createFern(seed: number, fronds: number, length: number) {
  const rng = createRng(seed);
  const mesh = new PlantMesh();
  const canopy = canopyOf(length * 0.7, length, 0.3);
  const rect = cellRect(CELL.fern);
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rng() * 0.5;
    const l = length * (0.75 + rng() * 0.45);
    const rise = 0.62 + rng() * 0.35;
    const spine = [0, 0.34, 0.68, 1].map((t) =>
      V(
        Math.cos(a) * l * t * (0.75 + 0.25 * t),
        l * rise * (t * 1.35 - t * t * 0.95),
        Math.sin(a) * l * t * (0.75 + 0.25 * t),
      ),
    );
    const k = 0.86 + rng() * 0.28;
    addFrond(
      mesh,
      spine,
      l * 0.52,
      0.08,
      rect,
      canopy,
      [k, k, k * 0.95],
      (t) => 0.38 + 0.62 * Math.min(1, t * 1.5),
    );
  }
  return mesh.build();
}

/** Multi-stemmed shrub with leaf cards on real branch tips, in three levels of detail. */
function createShrub(seed: number, height: number, radius: number) {
  const rng = createRng(seed);
  const canopy: Canopy = {
    center: V(0, height * 0.42, 0),
    radius: V(radius, height * 0.62, radius),
    height,
    bend: 0.62,
  };
  const spots: Array<{
    at: THREE.Vector3;
    dir: THREE.Vector3;
    size: number;
    cell: number;
    spray: boolean;
    k: number;
    face: THREE.Vector3;
  }> = [];
  const stems: THREE.Vector3[][] = [];
  const count = 64;
  for (let i = 0; i < count; i++) {
    const y = 1 - (i + 0.5) / count;
    const a = i * 2.39996 + rng() * 0.5;
    const r = Math.sqrt(1 - y * y * 0.86) * (0.66 + rng() * 0.42);
    const lump = 1 + 0.2 * Math.sin(a * 3 + seed);
    const at = V(
      Math.cos(a) * r * radius * lump,
      0.12 * height + y * height * 0.82 * (0.85 + rng() * 0.3),
      Math.sin(a) * r * radius * lump,
    );
    const outward = at.clone().sub(canopy.center).normalize();
    spots.push({
      at: at.clone().multiplyScalar(0.86),
      dir: outward
        .clone()
        .add(V(rng() - 0.5, 0.5 + rng() * 0.4, rng() - 0.5))
        .normalize(),
      face: outward
        .clone()
        .add(V(rng() - 0.5, rng() * 0.7, rng() - 0.5))
        .normalize(),
      size: radius * (0.52 + rng() * 0.24),
      cell: i % 3 === 0 ? CELL.shrubSpray : CELL.shrub,
      spray: i % 3 === 0,
      k: 0.84 + rng() * 0.3,
    });
    if (i % 6 === 0)
      stems.push([
        V(0, -0.05, 0),
        at
          .clone()
          .multiplyScalar(0.5)
          .add(V(0, height * 0.08, 0)),
        at.clone().multiplyScalar(0.92),
      ]);
  }
  const build = (step: number, grow: number, flat: boolean) => {
    const mesh = new PlantMesh();
    for (let i = 0; i < spots.length; i += step) {
      const s = spots[i];
      addCard(
        mesh,
        {
          at: s.at,
          dir: s.dir,
          face: s.face,
          size: s.size,
          cell: s.cell,
          spray: s.spray,
          shade: s.k,
          tint: [1, 1, 1],
        },
        canopy,
        grow,
        flat,
      );
    }
    return mesh.build();
  };
  const bark = new PlantMesh();
  for (const points of stems)
    addLimb(
      bark,
      { points, radii: [0.03, 0.02, 0.008], level: 1 },
      { sides: 5, tile: 1, height, seed },
    );
  return {
    levels: [build(1, 1, false), build(2, 1.35, true), build(5, 2.0, true)],
    bark: bark.build(),
  };
}

/**
 * Flowers, ferns, weeds, seeding grass and shrubs. Everything is placed as patches grown
 * around seeds so drifts have dense cores, ragged edges and real gaps between them.
 */
export function buildUnderstory(
  group: THREE.Group,
  director: VegetationDirector,
  bark: THREE.Material,
  trees: ReadonlyArray<FieldItem>,
) {
  const rng = createRng(202611);
  const material = createFoliageMaterial({ sway: 0.09, translucency: 0.8 });
  const shrubMaterial = createFoliageMaterial({ sway: 0.12 });
  const gauss = () => (rng() + rng() + rng() - 1.5) / 1.5;

  const item = (x: number, z: number, scale: number, tint = 0.16, sink = 0.02): FieldItem => {
    const k = 1 + (rng() - 0.5) * tint * 1.6;
    const w = (rng() - 0.5) * tint;
    return {
      x,
      y: terrainHeightAt(x, z) - sink,
      z,
      yaw: rng() * 6.28,
      scale,
      tiltX: (rng() - 0.5) * 0.14,
      tiltZ: (rng() - 0.5) * 0.14,
      color: new THREE.Color(k * (1 + w), k, k * (1 - w)),
    };
  };
  /** Grows `patches` clusters where `mask` allows; members fall off from each centre. */
  const drift = (
    patches: number,
    members: number,
    spread: number,
    mask: (x: number, z: number) => number,
    scale: [number, number],
    half = 74,
  ) => {
    const list: FieldItem[] = [];
    for (let i = 0; i < patches * 7 && patches > 0; i++) {
      const cx = (rng() - 0.5) * half * 2;
      const cz = (rng() - 0.5) * half * 2;
      if (Math.hypot(cx, cz) > half + 4 || rng() > mask(cx, cz)) continue;
      patches--;
      const own = spread * (0.6 + rng() * 0.9);
      const total = Math.round(members * (0.5 + rng()));
      const squash = 0.45 + rng() * 0.55;
      const turn = rng() * 3.14;
      for (let m = 0; m < total; m++) {
        const u = gauss() * own;
        const v = gauss() * own * squash;
        const x = cx + u * Math.cos(turn) - v * Math.sin(turn);
        const z = cz + u * Math.sin(turn) + v * Math.cos(turn);
        if (meadowGrassFactor(x, z) < 0.4 || rng() > mask(x, z) + 0.35) continue;
        list.push(item(x, z, scale[0] + rng() * (scale[1] - scale[0])));
      }
    }
    return list;
  };
  /** Hand-placed drifts that dress the spawn meadow and the first bends of the road. */
  const accents = (
    list: FieldItem[],
    spots: ReadonlyArray<readonly [number, number, number, number]>,
    scale: [number, number],
  ) => {
    for (const [cx, cz, spread, count] of spots) {
      for (let m = 0; m < count; m++) {
        const a = rng() * 6.28;
        const d = Math.abs(gauss()) * spread * 1.5;
        const x = cx + Math.cos(a) * d * 1.25;
        const z = cz + Math.sin(a) * d * 0.8;
        if (meadowGrassFactor(x, z) > 0.45)
          list.push(item(x, z, scale[0] + rng() * (scale[1] - scale[0])));
      }
    }
    return list;
  };
  const field = (
    name: string,
    geometry: THREE.BufferGeometry,
    items: FieldItem[],
    until: number,
    radius: number,
    far?: THREE.BufferGeometry,
    castShadow = false,
  ) => {
    if (!items.length) return;
    const levels = far
      ? [
          { until: until * 0.4, parts: [{ geometry, material, castShadow }] },
          { until, parts: [{ geometry: far, material }] },
        ]
      : [{ until, parts: [{ geometry, material, castShadow }] }];
    director.add(
      new InstanceField(group, name, items, levels, { radius, centerY: radius * 0.5, fade: 0.22 }),
    );
  };

  const open = (x: number, z: number) => meadowGrassFactor(x, z) * (1 - woodlandFactor(x, z) * 0.8);
  field(
    'flower:buttercup',
    createBloomClump(0, 7, 0.46, 0.105, 3),
    accents(
      drift(95, 34, 3.1, (x, z) => yellowFlowerMask(x, z) * 1.2, [0.8, 1.3]),
      [
        [-4.2, 8.2, 2.0, 60],
        [7.6, 13.5, 2.4, 56],
        [-10.5, 4.6, 1.7, 36],
        [9.4, 1.6, 1.8, 34],
        [-3.2, -8.8, 1.8, 34],
        [2.2, 28.2, 1.8, 48],
        [-5.4, 38.4, 1.7, 40],
      ],
      [0.85, 1.3],
    ),
    58,
    0.6,
    createBloomClump(0, 4, 0.46, 0.17, 3),
  );
  field(
    'flower:primrose',
    createBloomClump(1, 6, 0.34, 0.09, 13),
    drift(46, 22, 2.0, (x, z) => open(x, z) * 0.5, [0.8, 1.25]),
    46,
    0.5,
  );
  field(
    'flower:daisy',
    createBloomClump(2, 7, 0.42, 0.095, 23),
    accents(
      drift(64, 26, 2.6, (x, z) => open(x, z) * 0.55, [0.8, 1.3]),
      [
        [2.4, 9.4, 1.9, 52],
        [-7.4, 12.2, 1.8, 40],
        [6.0, -5.8, 1.7, 34],
        [-13.4, 9.2, 1.6, 26],
        [5.6, 28.4, 1.4, 34],
        [6.2, 38.6, 1.3, 36],
        [10.0, 13.6, 1.1, 34],
      ],
      [0.85, 1.3],
    ),
    56,
    0.6,
    createBloomClump(2, 4, 0.42, 0.155, 23),
  );
  field(
    'flower:cosmos',
    createBloomClump(3, 6, 0.52, 0.11, 33),
    accents(
      drift(34, 20, 2.0, (x, z) => purpleFlowerMask(x, z) + open(x, z) * 0.1, [0.8, 1.25]),
      [
        [-0.8, 13.6, 1.7, 34],
        [10.8, 8.0, 1.5, 28],
        [-6.0, -3.6, 1.2, 20],
      ],
      [0.85, 1.2],
    ),
    52,
    0.6,
  );
  field(
    'flower:lupin',
    createCrossed(CELL.lupin, 5, 0.86, 0.36, 0.26, 43, 0.3),
    accents(
      drift(
        40,
        13,
        1.7,
        (x, z) => purpleFlowerMask(x, z) * 1.3 + tallGrassFactor(x, z) * 0.15,
        [0.75, 1.25],
      ),
      [
        [-6.8, 9.8, 1.5, 24],
        [4.6, 15.8, 1.7, 26],
        [12.6, 4.2, 1.2, 16],
      ],
      [0.75, 1.15],
    ),
    66,
    0.8,
  );

  const tall = drift(
    130,
    13,
    2.6,
    (x, z) => tallGrassFactor(x, z) * 0.9 + 0.03 * open(x, z),
    [0.8, 1.35],
  );
  field(
    'plant:seedGrass',
    createCrossed(CELL.seedGrass, 5, 1.02, 0.72, 0.18, 53, 0.55),
    tall,
    62,
    0.9,
    createCrossed(CELL.seedGrass, 3, 1.02, 0.86, 0.12, 54, 0.55),
  );

  const shade = (x: number, z: number) => woodlandFactor(x, z) * 0.9;
  field(
    'plant:fern',
    createFern(63, 9, 0.72),
    drift(120, 8, 1.9, shade, [0.75, 1.4], 78),
    52,
    0.8,
    createFern(64, 5, 0.8),
    true,
  );

  // Broadleaf weeds favour disturbed verges beside road, paths and yards.
  const verge = (x: number, z: number) => {
    const rd = roadDistance(x, z);
    const td = trailDistance(x, z);
    return (rd > ROAD_WIDTH * 0.62 && rd < ROAD_WIDTH * 1.1) || (td > 1.5 && td < 3.4)
      ? 0.85
      : 0.03;
  };
  field(
    'plant:dock',
    createCrossed(CELL.dock, 5, 0.42, 0.42, 0.08, 73, 0.35),
    drift(130, 6, 1.4, verge, [0.38, 0.8]),
    46,
    0.5,
  );

  // Shrubs hug grove margins and tree feet instead of dotting the meadow.
  const shrubs: FieldItem[][] = [[], []];
  const tryShrub = (x: number, z: number, scale: number) => {
    if (Math.hypot(x, z) < 11 || Math.hypot(x, z) > 92 || meadowGrassFactor(x, z) < 0.75) return;
    shrubs[rng() < 0.5 ? 0 : 1].push({
      ...item(x, z, scale, 0.18, 0.05),
      scaleY: scale * (0.82 + rng() * 0.36),
    });
  };
  for (const tree of trees) {
    if (Math.hypot(tree.x, tree.z) > 90 || rng() > 0.34) continue;
    const n = 1 + Math.floor(rng() * 2.4);
    const a = rng() * 6.28;
    for (let i = 0; i < n; i++) {
      const b = a + (rng() - 0.5) * 1.6;
      const d = 1.2 + rng() * 1.9;
      tryShrub(tree.x + Math.cos(b) * d, tree.z + Math.sin(b) * d, 0.6 + rng() * 0.8);
    }
  }
  for (let i = 0; i < 420; i++) {
    const x = (rng() - 0.5) * 150;
    const z = (rng() - 0.5) * 150;
    const w = woodlandFactor(x, z);
    if (w < 0.08 || w > 0.6 || rng() > 0.4) continue;
    tryShrub(x, z, 0.65 + rng() * 0.95);
  }
  [createShrub(83, 1.25, 1.0), createShrub(97, 1.7, 0.95)].forEach((shrub, i) => {
    if (!shrubs[i].length) return;
    director.add(
      new InstanceField(
        group,
        `shrub:${i}`,
        shrubs[i],
        [
          {
            until: 20,
            parts: [
              { geometry: shrub.levels[0], material: shrubMaterial, castShadow: true },
              { geometry: shrub.bark, material: bark },
            ],
          },
          {
            until: 48,
            parts: [{ geometry: shrub.levels[1], material: shrubMaterial, castShadow: true }],
          },
          {
            until: 130,
            parts: [{ geometry: shrub.levels[2], material: shrubMaterial, castShadow: true }],
          },
        ],
        { radius: 1.5, centerY: 0.8, shadowReach: 12 },
      ),
    );
  });
}
