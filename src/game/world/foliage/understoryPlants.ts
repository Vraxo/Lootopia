import * as THREE from 'three';
import { v3 as V } from '../../../engine/render/mesh';
import { createRng } from '../terrainHeight';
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

/**
 * Understory plant geometry: wildflower clumps, crossed-card plants, fern
 * crowns and multi-stemmed shrubs, each built as sprays of cards/limbs in a
 * PlantMesh. Placement (where patches grow) lives in understory.ts.
 */

function canopyOf(height: number, radius: number, bend = 0.5): Canopy {
  return { center: V(0, height * 0.25, 0), radius: V(radius, height, radius), height, bend };
}

/** Wildflower clump: thin stems with cupped, tilted blossoms and a few basal leaves. */
export function createBloomClump(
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
export function createCrossed(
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
export function createFern(seed: number, fronds: number, length: number) {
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
export function createShrub(seed: number, height: number, radius: number) {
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
