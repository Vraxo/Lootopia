import * as THREE from 'three';

/** Foliage atlas cells (4x4 grid, see scripts/build-world/foliage.py). */
export const CELL = {
  oakA: 0,
  oakB: 1,
  oakSpray: 2,
  birch: 3,
  birchSpray: 4,
  bough: 5,
  pineTuft: 6,
  shrub: 7,
  shrubSpray: 8,
  fern: 9,
  dock: 10,
  seedGrass: 11,
  blooms: 12,
  lupin: 13,
  autumn: 14,
  autumnSpray: 15,
} as const;

/** u/v rectangle [u0, v0, u1, v1] with v growing downwards, inset to stay inside the cell. */
export function cellRect(cell: number): [number, number, number, number] {
  const u = (cell % 4) / 4;
  const v = Math.floor(cell / 4) / 4;
  const e = 0.0012;
  return [u + e, v + e, u + 0.25 - e, v + 0.25 - e];
}

/** One of the four blossoms packed into the `blooms` cell. */
export function bloomRect(index: number): [number, number, number, number] {
  const [u, v] = cellRect(CELL.blooms);
  const s = 0.1238;
  const x = u + (index % 2) * s;
  const y = v + Math.floor(index / 2) * s;
  return [x, y, x + s, y + s];
}

/**
 * Growable plant mesh. `wind` = (sway with height, leaf flutter, phase, baked occlusion).
 */
export class PlantMesh {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  readonly wind: number[] = [];
  readonly index: number[] = [];

  vertex(
    p: THREE.Vector3,
    n: THREE.Vector3,
    u: number,
    v: number,
    c: readonly [number, number, number],
    wind: readonly [number, number, number, number],
  ) {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.color.push(c[0], c[1], c[2]);
    this.wind.push(wind[0], wind[1], wind[2], wind[3]);
    return this.position.length / 3 - 1;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aWind', new THREE.Float32BufferAttribute(this.wind, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

export interface Limb {
  points: THREE.Vector3[];
  radii: number[];
  level: number;
}

const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const bin = new THREE.Vector3();
const p = new THREE.Vector3();
const n = new THREE.Vector3();

export interface TubeOptions {
  sides: number;
  tile: number;
  /** Root buttress strength at ground level (trunks only). */
  flare?: number;
  height: number;
  seed: number;
  /** Skip every other ring for distant levels. */
  stride?: number;
}

/** Sweeps an irregular tapered tube along a limb with continuous bark UVs. */
export function addLimb(mesh: PlantMesh, limb: Limb, o: TubeOptions) {
  const { points, radii } = limb;
  const stride = o.stride ?? 1;
  const rings: number[] = [];
  for (let i = 0; i < points.length; i += stride) rings.push(i);
  if (rings[rings.length - 1] !== points.length - 1) rings.push(points.length - 1);
  side.set(1, 0, 0.13).normalize();
  let along = 0;
  const repeat = Math.max(1, Math.round(2 * Math.PI * radii[0] * o.tile));
  const base = mesh.position.length / 3;
  for (let r = 0; r < rings.length; r++) {
    const i = rings[r];
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    tangent.subVectors(b, a).normalize();
    side.addScaledVector(tangent, -side.dot(tangent)).normalize();
    bin.crossVectors(tangent, side);
    if (r > 0) along += points[i].distanceTo(points[rings[r - 1]]);
    const y = points[i].y;
    for (let s = 0; s <= o.sides; s++) {
      const ang = (s / o.sides) * Math.PI * 2;
      const lobe =
        1 +
        0.07 * Math.sin(ang * 3 + o.seed + y * 1.1) +
        0.05 * Math.sin(ang * 5 - o.seed * 2.3 + y * 0.7);
      const root = (o.flare ?? 0) * Math.exp(-Math.max(0, y) * 2.6);
      const buttress =
        1 + root * (0.55 + 0.75 * Math.pow(Math.max(0, Math.sin(ang * 2.5 + o.seed)), 1.5));
      const radius = radii[i] * lobe * buttress;
      const c = Math.cos(ang);
      const d = Math.sin(ang);
      n.set(0, 0, 0).addScaledVector(side, c).addScaledVector(bin, d);
      p.copy(points[i]).addScaledVector(n, radius);
      if (limb.level === 0) n.y += root * 0.9;
      n.normalize();
      // Damp, mossy foot; paler towards the light
      const foot = limb.level === 0 ? Math.exp(-Math.max(0, y) * 1.5) : 0;
      const shade = 0.98 - foot * 0.42;
      mesh.vertex(
        p,
        n,
        (s / o.sides) * repeat,
        -along * o.tile,
        [shade * (1 - foot * 0.12), shade * (1 + foot * 0.1), shade * (1 - foot * 0.2)],
        [Math.pow(Math.max(0, y) / o.height, 2), 0, 0, 1 - foot * 0.35],
      );
    }
  }
  const w = o.sides + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < o.sides; s++) {
      const a = base + r * w + s;
      mesh.index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
}

export interface LeafCard {
  /** Card anchor: centre for rosettes, stem base for sprays. */
  at: THREE.Vector3;
  /** Growth direction (towards the card's top edge). */
  dir: THREE.Vector3;
  /** Facing of the card plane. */
  face: THREE.Vector3;
  size: number;
  cell: number;
  /** True when `at` is the bottom-centre of the card. */
  spray: boolean;
  shade: number;
  tint: readonly [number, number, number];
  /** Foliage mass the card belongs to; gives the crown its lumpy, layered shading. */
  lobe?: { center: THREE.Vector3; radius: number };
}

const cr = new THREE.Vector3();
const up = new THREE.Vector3();
const out = new THREE.Vector3();
const q = new THREE.Vector3();
const lobeDir = new THREE.Vector3();

/** Canopy description used to bend card normals so the crown shades as one soft volume. */
export interface Canopy {
  center: THREE.Vector3;
  radius: THREE.Vector3;
  height: number;
  /** 0 = flat card normals, 1 = pure canopy normals. */
  bend: number;
}

/** Emits a curved leaf card (four triangles) with canopy normals, occlusion and wind weights. */
export function addCard(mesh: PlantMesh, card: LeafCard, canopy: Canopy, scale = 1, flat = false) {
  const s = card.size * scale;
  up.copy(card.dir).normalize();
  cr.crossVectors(card.face, up);
  if (cr.lengthSq() < 1e-5) cr.set(1, 0, 0);
  cr.normalize();
  const face = q.crossVectors(up, cr).normalize().clone();
  const [u0, v0, u1, v1] = cellRect(card.cell);
  const low = card.spray ? 0 : -0.5;
  const phase = (Math.abs(card.at.x * 3.1 + card.at.y * 5.7 + card.at.z * 2.3) % 1) + 0.0001;
  const emit = (a: number, b: number, dome: number) => {
    p.copy(card.at)
      .addScaledVector(cr, a * s)
      .addScaledVector(up, (b + low) * s)
      .addScaledVector(face, dome * s);
    out.subVectors(p, canopy.center);
    out.set(out.x / canopy.radius.x, out.y / canopy.radius.y, out.z / canopy.radius.z);
    const depth = Math.min(1.15, out.length());
    out.normalize();
    let shell = Math.max(0, Math.min(1, (depth - 0.3) / 0.68));
    if (card.lobe) {
      lobeDir.subVectors(p, card.lobe.center).divideScalar(card.lobe.radius);
      const inside = Math.min(1, lobeDir.length());
      out.multiplyScalar(0.55).addScaledVector(lobeDir.normalize(), 0.75).normalize();
      shell = shell * 0.5 + 0.5 * inside;
    }
    out.y += 0.12;
    n.copy(face)
      .multiplyScalar(face.dot(out) < 0 ? -1 : 1)
      .addScaledVector(cr, a * 0.7)
      .multiplyScalar(1 - canopy.bend)
      .addScaledVector(out, canopy.bend)
      .normalize();
    const under = 0.72 + 0.28 * Math.max(0, Math.min(1, out.y * 0.7 + 0.62));
    const ao = (0.3 + 0.7 * shell * shell) * under;
    const k = card.shade * (0.72 + 0.28 * ao);
    return mesh.vertex(
      p,
      n,
      u0 + (a + 0.5) * (u1 - u0),
      v1 - b * (v1 - v0),
      [card.tint[0] * k, card.tint[1] * k, card.tint[2] * k],
      [Math.pow(Math.max(0, p.y) / canopy.height, 2), 1, phase, ao],
    );
  };
  if (flat) {
    const a = emit(-0.5, 0, 0);
    const b = emit(0.5, 0, 0);
    const c = emit(-0.5, 1, 0);
    const d = emit(0.5, 1, 0);
    mesh.index.push(a, b, c, b, d, c);
    return;
  }
  const bl = emit(-0.5, 0, -0.13);
  const bm = emit(0, 0, 0.03);
  const br = emit(0.5, 0, -0.13);
  const tl = emit(-0.5, 1, -0.17);
  const tm = emit(0, 1, -0.05);
  const tr = emit(0.5, 1, -0.17);
  mesh.index.push(bl, bm, tl, bm, tm, tl, bm, br, tm, br, tr, tm);
}

/** Folded, drooping strip for conifer boughs, fern fronds and similar long cards. */
export function addFrond(
  mesh: PlantMesh,
  spine: ReadonlyArray<THREE.Vector3>,
  width: number,
  fold: number,
  rect: readonly [number, number, number, number],
  canopy: Canopy,
  tint: readonly [number, number, number],
  shade: (t: number) => number,
  roll = 0,
) {
  const rows = spine.length;
  const [u0, v0, u1, v1] = rect;
  const phase = Math.abs(spine[0].x * 1.7 + spine[0].y * 3.3 + spine[0].z * 2.9) % 1;
  const first = mesh.position.length / 3;
  const world = new THREE.Vector3(0, 1, 0);
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    tangent.subVectors(spine[Math.min(rows - 1, r + 1)], spine[Math.max(0, r - 1)]).normalize();
    cr.crossVectors(tangent, world);
    if (cr.lengthSq() < 1e-4) cr.set(1, 0, 0);
    cr.normalize();
    up.crossVectors(cr, tangent).normalize();
    if (roll) {
      const c = Math.cos(roll);
      const d = Math.sin(roll);
      const a = cr.clone();
      cr.multiplyScalar(c).addScaledVector(up, d);
      up.multiplyScalar(c).addScaledVector(a, -d);
    }
    for (const s of [-1, 0, 1]) {
      p.copy(spine[r])
        .addScaledVector(cr, (s * width) / 2)
        .addScaledVector(up, -Math.abs(s) * fold * width);
      out.subVectors(p, canopy.center);
      out.set(out.x / canopy.radius.x, out.y / canopy.radius.y, out.z / canopy.radius.z);
      if (out.lengthSq() > 1e-6) out.normalize();
      n.copy(up)
        .addScaledVector(cr, s * 0.55)
        .multiplyScalar(1 - canopy.bend)
        .addScaledVector(out, canopy.bend)
        .normalize();
      const k = shade(t);
      mesh.vertex(
        p,
        n,
        u0 + (s * 0.5 + 0.5) * (u1 - u0),
        v1 - t * (v1 - v0),
        [tint[0] * (0.7 + 0.3 * k), tint[1] * (0.7 + 0.3 * k), tint[2] * (0.7 + 0.3 * k)],
        [Math.pow(Math.max(0, p.y) / canopy.height, 2), t, phase, k],
      );
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    const a = first + r * 3;
    mesh.index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
  }
}
