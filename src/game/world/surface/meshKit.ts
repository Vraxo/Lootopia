import * as THREE from 'three';

export type GrainAxis = 'x' | 'y' | 'z';

export interface PieceOptions {
  /** Chamfer size in metres; catches light along edges. */
  bevel?: number;
  /** Texture tiles per metre. */
  tile?: number;
  /** Local axis the texture's grain (v direction) follows. */
  grain?: GrainAxis;
  color?: THREE.Color;
  /** Vertical darkening from base to top, in local y (cheap baked grounding). */
  baseShade?: number;
}

interface Bucket {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
}

const WHITE = new THREE.Color(1, 1, 1);
const v = new THREE.Vector3();
const nrm = new THREE.Vector3();
const e1 = new THREE.Vector3();
const e2 = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

/**
 * Accumulates authored pieces (chamfered boards, hewn logs, arbitrary polygons) and merges
 * them per material, so a whole village costs one draw call per surface.
 */
export class MeshKit {
  private readonly buckets = new Map<string, Bucket>();
  private offset = 0;

  private bucket(key: string) {
    let b = this.buckets.get(key);
    if (!b) {
      b = { position: [], normal: [], uv: [], color: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  /** Convex planar polygon wound counter-clockwise; `uvs` in tiles. */
  poly(
    key: string,
    points: ReadonlyArray<THREE.Vector3>,
    uvs: ReadonlyArray<readonly [number, number]>,
    matrix: THREE.Matrix4,
    color: THREE.Color = WHITE,
    shade?: ReadonlyArray<number>,
  ) {
    const b = this.bucket(key);
    normalMatrix.getNormalMatrix(matrix);
    e1.subVectors(points[1], points[0]);
    e2.subVectors(points[2], points[0]);
    nrm.crossVectors(e1, e2).normalize().applyMatrix3(normalMatrix).normalize();
    for (let i = 1; i < points.length - 1; i++) {
      for (const k of [0, i, i + 1]) {
        v.copy(points[k]).applyMatrix4(matrix);
        b.position.push(v.x, v.y, v.z);
        b.normal.push(nrm.x, nrm.y, nrm.z);
        b.uv.push(uvs[k][0], uvs[k][1]);
        const s = shade ? shade[k] : 1;
        b.color.push(color.r * s, color.g * s, color.b * s);
      }
    }
  }

  /** Chamfered box centred on the local origin with grain-aligned, real-scale UVs. */
  box(key: string, w: number, h: number, d: number, matrix: THREE.Matrix4, o: PieceOptions = {}) {
    const c = Math.min(o.bevel ?? 0.012, w * 0.3, h * 0.3, d * 0.3);
    const tile = o.tile ?? 0.5;
    const grain = o.grain ?? (h >= w && h >= d ? 'y' : w >= d ? 'x' : 'z');
    const shift = (this.offset = (this.offset * 1.618 + 0.377) % 7);
    const X = w / 2;
    const Y = h / 2;
    const Z = d / 2;
    const uvOf = (p: THREE.Vector3, axis: GrainAxis): [number, number] => {
      let along: number;
      let across: number;
      if (grain === 'x')
        [along, across] = axis === 'x' ? [p.y, p.z] : [p.x, axis === 'y' ? p.z : p.y];
      else if (grain === 'y')
        [along, across] = axis === 'y' ? [p.z, p.x] : [-p.y, axis === 'x' ? p.z : p.x];
      else [along, across] = axis === 'z' ? [p.y, p.x] : [p.z, axis === 'x' ? p.y : p.x];
      return [across * tile + shift, along * tile + shift * 1.7];
    };
    const emit = (pts: Array<[number, number, number]>, axis: GrainAxis) => {
      const points = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      e1.subVectors(points[1], points[0]);
      e2.subVectors(points[2], points[0]);
      nrm.crossVectors(e1, e2);
      const mid = points.reduce((a, p) => a.add(p), new THREE.Vector3());
      if (nrm.dot(mid) < 0) points.reverse();
      const shade = o.baseShade
        ? points.map((p) => 1 - o.baseShade! * (1 - (p.y + Y) / Math.max(h, 1e-3)))
        : undefined;
      this.poly(
        key,
        points,
        points.map((p) => uvOf(p, axis)),
        matrix,
        o.color,
        shade,
      );
    };
    for (const s of [-1, 1]) {
      emit(
        [
          [s * X, -Y + c, -Z + c],
          [s * X, Y - c, -Z + c],
          [s * X, Y - c, Z - c],
          [s * X, -Y + c, Z - c],
        ],
        'x',
      );
      emit(
        [
          [-X + c, s * Y, -Z + c],
          [X - c, s * Y, -Z + c],
          [X - c, s * Y, Z - c],
          [-X + c, s * Y, Z - c],
        ],
        'y',
      );
      emit(
        [
          [-X + c, -Y + c, s * Z],
          [X - c, -Y + c, s * Z],
          [X - c, Y - c, s * Z],
          [-X + c, Y - c, s * Z],
        ],
        'z',
      );
      if (c <= 0.0005) continue;
      for (const t of [-1, 1]) {
        emit(
          [
            [s * X, t * (Y - c), -Z + c],
            [s * X, t * (Y - c), Z - c],
            [s * (X - c), t * Y, Z - c],
            [s * (X - c), t * Y, -Z + c],
          ],
          'y',
        );
        emit(
          [
            [s * X, -Y + c, t * (Z - c)],
            [s * X, Y - c, t * (Z - c)],
            [s * (X - c), Y - c, t * Z],
            [s * (X - c), -Y + c, t * Z],
          ],
          'x',
        );
        emit(
          [
            [-X + c, s * Y, t * (Z - c)],
            [X - c, s * Y, t * (Z - c)],
            [X - c, s * (Y - c), t * Z],
            [-X + c, s * (Y - c), t * Z],
          ],
          'y',
        );
      }
    }
  }

  /**
   * Round or hewn timber along local +Y from the origin, with taper, irregular section and
   * a gentle bow, so posts and rails never read as machined cylinders.
   */
  log(
    key: string,
    r0: number,
    r1: number,
    length: number,
    matrix: THREE.Matrix4,
    rng: () => number,
    o: {
      sides?: number;
      rings?: number;
      rough?: number;
      bow?: number;
      tile?: number;
      color?: THREE.Color;
      dome?: number;
    } = {},
  ) {
    const sides = o.sides ?? 8;
    const rings = o.rings ?? 4;
    const rough = o.rough ?? 0.14;
    const bow = (o.bow ?? 0.02) * length;
    const tile = o.tile ?? 0.7;
    const color = o.color ?? WHITE;
    const phase = rng() * 6.28;
    const lobes = Array.from({ length: sides }, () => 1 + (rng() - 0.5) * rough * 2);
    const uShift = rng() * 5;
    const vShift = rng() * 5;
    const b = this.bucket(key);
    normalMatrix.getNormalMatrix(matrix);
    const ringPoint = (ring: number, side: number, out: THREE.Vector3) => {
      const t = ring / rings;
      const a = (side / sides) * Math.PI * 2;
      const wobble = lobes[side % sides] * (1 + (Math.sin(t * 9 + side * 2.1 + phase) * rough) / 3);
      const r = (r0 + (r1 - r0) * t) * wobble;
      const bend = Math.sin(t * Math.PI) * bow;
      return out.set(
        Math.cos(a) * r + Math.cos(phase) * bend,
        t * length,
        Math.sin(a) * r + Math.sin(phase) * bend,
      );
    };
    const p = new THREE.Vector3();
    const write = (ring: number, side: number) => {
      ringPoint(ring, side, p);
      const a = (side / sides) * Math.PI * 2;
      nrm
        .set(Math.cos(a), (r0 - r1) / length, Math.sin(a))
        .applyMatrix3(normalMatrix)
        .normalize();
      v.copy(p).applyMatrix4(matrix);
      b.position.push(v.x, v.y, v.z);
      b.normal.push(nrm.x, nrm.y, nrm.z);
      const around = Math.max(1, Math.round(2 * Math.PI * r0 * tile * 2)) / 2;
      b.uv.push((side / sides) * around + uShift, -(ring / rings) * length * tile + vShift);
      b.color.push(color.r, color.g, color.b);
    };
    for (let ring = 0; ring < rings; ring++) {
      for (let s = 0; s < sides; s++) {
        write(ring, s);
        write(ring + 1, s);
        write(ring, s + 1);
        write(ring, s + 1);
        write(ring + 1, s);
        write(ring + 1, s + 1);
      }
    }
    // Weathered, slightly domed end grain
    const dome = (o.dome ?? 0.25) * r1;
    for (const end of [0, 1]) {
      const centre = ringPoint(end * rings, 0, new THREE.Vector3());
      centre.set(0, end * length + (end ? dome : 0), 0);
      for (let s = 0; s < sides; s++) {
        const a = ringPoint(end * rings, s, new THREE.Vector3());
        const c = ringPoint(end * rings, (s + 1) % sides, new THREE.Vector3());
        const pts = end ? [centre, c, a] : [centre, a, c];
        this.poly(
          key,
          pts,
          pts.map((q) => [q.x * 3 + uShift, q.z * 3 + vShift] as const),
          matrix,
          color.clone().multiplyScalar(0.86),
        );
      }
    }
  }

  /** Smooth-shaded grid surface; `point(i, j)` with +y roughly outwards. */
  sheet(
    key: string,
    nx: number,
    nz: number,
    point: (i: number, j: number) => THREE.Vector3,
    matrix: THREE.Matrix4,
    tile: number,
    color: THREE.Color = WHITE,
  ) {
    const b = this.bucket(key);
    normalMatrix.getNormalMatrix(matrix);
    const at = (i: number, j: number) =>
      point(Math.max(0, Math.min(nx, i)), Math.max(0, Math.min(nz, j)));
    const write = (i: number, j: number) => {
      const p = point(i, j);
      e1.subVectors(at(i + 1, j), at(i - 1, j));
      e2.subVectors(at(i, j + 1), at(i, j - 1));
      if (e1.lengthSq() < 1e-10 || e2.lengthSq() < 1e-10) {
        // Collapsed row (a pole or apex): take the slope just beside it instead of a zero normal
        const jj = j === 0 ? 0.35 : j === nz ? nz - 0.35 : j;
        const ii = i === 0 ? 0.35 : i === nx ? nx - 0.35 : i;
        e1.subVectors(at(ii + 0.35, jj), at(ii - 0.35, jj));
        e2.subVectors(at(ii, jj + 0.35), at(ii, jj - 0.35));
      }
      nrm.crossVectors(e2, e1).normalize().applyMatrix3(normalMatrix).normalize();
      v.copy(p).applyMatrix4(matrix);
      b.position.push(v.x, v.y, v.z);
      b.normal.push(nrm.x, nrm.y, nrm.z);
      b.uv.push(p.x * tile, p.z * tile);
      b.color.push(color.r, color.g, color.b);
    };
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        write(i, j);
        write(i, j + 1);
        write(i + 1, j);
        write(i + 1, j);
        write(i, j + 1);
        write(i + 1, j + 1);
      }
    }
  }

  build(group: THREE.Object3D, materials: Record<string, THREE.Material>, name: string) {
    for (const [key, b] of this.buckets) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(b.position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(b.normal, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(b.color, 3));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, materials[key]);
      mesh.castShadow = !materials[key].userData.noShadow;
      mesh.receiveShadow = true;
      mesh.name = `${name}:${key}`;
      group.add(mesh);
    }
    this.buckets.clear();
  }
}

/** Compact translation/rotation matrix helper for composing pieces. */
export function place(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  parent?: THREE.Matrix4,
) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.setPosition(x, y, z);
  return parent ? m.premultiply(parent) : m;
}
