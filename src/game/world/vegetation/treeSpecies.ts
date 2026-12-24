import * as THREE from 'three';
import { createRng } from '../terrainHeight';
import {
  addCard,
  addFrond,
  addLimb,
  CELL,
  cellRect,
  PlantMesh,
  type Canopy,
  type LeafCard,
  type Limb,
} from './plantGeometry';

/** Geometry for one level of detail: woody parts and foliage use different materials. */
export interface TreeLevel {
  bark: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

export interface TreeModel {
  levels: TreeLevel[];
  height: number;
  crownRadius: number;
  crownBase: number;
  trunkRadius: number;
}

interface BroadleafSpec {
  seed: number;
  height: number;
  trunkRadius: number;
  /** Fraction of height where the first limb leaves the trunk. */
  clear: number;
  crownRadius: number;
  limbs: number;
  subs: number;
  twigs: number;
  /** Limb departure angle from vertical at the crown base / top (radians). */
  spread: [number, number];
  /** Upward (+) or weeping (-) curvature along limbs. */
  lift: number;
  lean: number;
  crook: number;
  card: number;
  cluster: readonly number[];
  spray: number;
  tint: readonly [number, number, number];
  tintSpread: number;
  barkTile: number;
  stems?: number;
  /** Cards per foliage lobe and lobe radius as a share of the crown radius. */
  lobe: readonly [number, number];
}

const UP = new THREE.Vector3(0, 1, 0);

/** Grows a limb that starts along `dir` and bends towards the light with natural crookedness. */
function growLimb(
  start: THREE.Vector3,
  dir: THREE.Vector3,
  length: number,
  r0: number,
  r1: number,
  steps: number,
  lift: number,
  crook: number,
  level: number,
  rng: () => number,
): Limb {
  const points = [start.clone()];
  const radii = [r0];
  const d = dir.clone().normalize();
  const cur = start.clone();
  const kick = new THREE.Vector3();
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    kick.set(rng() - 0.5, (rng() - 0.5) * 0.7, rng() - 0.5).multiplyScalar(crook);
    d.add(kick)
      .addScaledVector(UP, lift / steps)
      .normalize();
    cur.addScaledVector(d, length / steps);
    points.push(cur.clone());
    radii.push(r0 + (r1 - r0) * Math.pow(t, 0.8));
  }
  return { points, radii, level };
}

function sample(limb: Limb, t: number) {
  const f = t * (limb.points.length - 1);
  const i = Math.min(limb.points.length - 2, Math.floor(f));
  const u = f - i;
  return {
    point: limb.points[i].clone().lerp(limb.points[i + 1], u),
    dir: limb.points[i + 1].clone().sub(limb.points[i]).normalize(),
    radius: limb.radii[i] * (1 - u) + limb.radii[i + 1] * u,
  };
}

/**
 * Broadleaf tree grown trunk -> limbs -> branches -> twigs. Foliage hangs off real twig
 * positions, so gaps, layering and silhouettes come from the branching structure.
 */
export function growBroadleaf(spec: BroadleafSpec): TreeModel {
  const rng = createRng(spec.seed);
  const limbs: Limb[] = [];
  const cards: LeafCard[] = [];
  const H = spec.height;
  const canopy: Canopy = {
    center: new THREE.Vector3(0, H * (spec.clear + (1 - spec.clear) * 0.46), 0),
    radius: new THREE.Vector3(
      spec.crownRadius * 1.08,
      H * (1 - spec.clear) * 0.62,
      spec.crownRadius * 1.08,
    ),
    height: H,
    bend: 0.68,
  };
  const pickTint = (): [number, number, number] => {
    const k = 1 + (rng() - 0.5) * spec.tintSpread;
    const w = (rng() - 0.5) * spec.tintSpread * 0.7;
    return [spec.tint[0] * k * (1 + w), spec.tint[1] * k, spec.tint[2] * k * (1 - w)];
  };
  const foliate = (point: THREE.Vector3, dir: THREE.Vector3, size: number, spray: boolean) => {
    const outward = point.clone().sub(canopy.center);
    outward.y *= 0.8;
    outward.normalize();
    const face = outward
      .clone()
      .addScaledVector(UP, 0.35)
      .add(new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(1.15))
      .normalize();
    const grow = spray
      ? dir.clone().addScaledVector(UP, 0.12)
      : new THREE.Vector3(rng() - 0.5, rng() * 0.8 - 0.2, rng() - 0.5).addScaledVector(face, -0.2);
    cards.push({
      at: point,
      dir: grow.normalize(),
      face,
      size: size * (0.82 + rng() * 0.4),
      cell: spray ? spec.spray : spec.cluster[Math.floor(rng() * spec.cluster.length)],
      spray,
      shade: 0.86 + rng() * 0.26,
      tint: pickTint(),
    });
  };

  const fillLobe = (center: THREE.Vector3, radius: number, count: number) => {
    const lobe = { center, radius: radius * 1.1 };
    const turn = rng() * 6.28;
    for (let i = 0; i < count; i++) {
      const y = 1 - (1.72 * (i + 0.5)) / count;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const a = turn + i * 2.39996 + rng() * 0.5;
      const dir = new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring);
      const at = center
        .clone()
        .addScaledVector(
          dir.clone().multiply(new THREE.Vector3(1, 0.74, 1)),
          radius * (0.72 + rng() * 0.34),
        );
      const face = dir
        .clone()
        .addScaledVector(UP, 0.25)
        .add(new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).multiplyScalar(0.9))
        .normalize();
      const droop = new THREE.Vector3(
        rng() - 0.5,
        -0.35 - rng() * 0.4,
        rng() - 0.5,
      ).addScaledVector(dir, 0.5);
      cards.push({
        at,
        dir: droop.normalize(),
        face,
        size: spec.card * (0.8 + rng() * 0.36),
        cell: spec.cluster[Math.floor(rng() * spec.cluster.length)],
        spray: false,
        shade: 0.88 + rng() * 0.24,
        tint: pickTint(),
        lobe,
      });
    }
  };

  const stems = spec.stems ?? 1;
  for (let stem = 0; stem < stems; stem++) {
    const az = rng() * Math.PI * 2;
    const tilt = stems > 1 ? 0.1 + rng() * 0.12 : spec.lean;
    const k = stem === 0 ? 1 : 0.72 + rng() * 0.18;
    const start = new THREE.Vector3(Math.cos(az), 0, Math.sin(az)).multiplyScalar(
      stem ? spec.trunkRadius * 1.3 : 0,
    );
    start.y = -0.35;
    const trunk = growLimb(
      start,
      new THREE.Vector3(Math.cos(az) * tilt, 1, Math.sin(az) * tilt),
      H * 0.93 * k,
      spec.trunkRadius * k,
      spec.trunkRadius * 0.14,
      13,
      0.25,
      spec.crook * 0.36,
      0,
      rng,
    );
    limbs.push(trunk);

    const limbCount = Math.round(spec.limbs * (stem ? 0.6 : 1));
    for (let i = 0; i < limbCount; i++) {
      const f = (i + 0.35 + rng() * 0.3) / limbCount;
      const t = spec.clear + (0.985 - spec.clear) * Math.pow(f, 0.86);
      const s = sample(trunk, t);
      const a = i * 2.39996 + rng() * 0.7 + stem * 1.3;
      const angle = spec.spread[0] + (spec.spread[1] - spec.spread[0]) * f + (rng() - 0.5) * 0.2;
      const dir = new THREE.Vector3(
        Math.cos(a) * Math.sin(angle),
        Math.cos(angle),
        Math.sin(a) * Math.sin(angle),
      );
      // Crown envelope: broadest a third of the way up, tapering to the leader.
      const envelope =
        Math.sin(Math.PI * Math.min(0.96, 0.22 + 0.74 * f)) * 0.62 + 0.42 * (1 - f * 0.55);
      const length = spec.crownRadius * envelope * (0.86 + rng() * 0.3) * (stem ? 0.8 : 1);
      const limb = growLimb(
        s.point,
        dir,
        length,
        s.radius * 0.66,
        s.radius * 0.16 + 0.006,
        7,
        spec.lift,
        spec.crook * 0.5,
        1,
        rng,
      );
      limbs.push(limb);

      for (let j = 0; j < spec.subs; j++) {
        const u = 0.28 + (0.7 * (j + 0.5)) / spec.subs;
        const b = sample(limb, u);
        const spin = j * 2.4 + rng() * 0.9;
        const sideways = new THREE.Vector3().crossVectors(b.dir, UP).normalize();
        const lift2 = new THREE.Vector3().crossVectors(sideways, b.dir);
        const away = 0.62 + rng() * 0.38;
        const dir2 = b.dir
          .clone()
          .addScaledVector(sideways, Math.cos(spin) * away)
          .addScaledVector(lift2, Math.sin(spin) * away * 0.8 + 0.16);
        const len2 = length * (0.5 - 0.24 * u) * (0.85 + rng() * 0.4);
        const sub = growLimb(
          b.point,
          dir2,
          len2,
          b.radius * 0.55,
          0.007,
          4,
          spec.lift * 0.8,
          spec.crook * 0.6,
          2,
          rng,
        );
        limbs.push(sub);
        for (let m = 0; m < spec.twigs; m++) {
          const w = sample(sub, 0.42 + (0.58 * (m + 0.6)) / spec.twigs);
          foliate(w.point, w.dir, spec.card, m % 3 === 1);
          if (rng() < 0.3) {
            const jitter = new THREE.Vector3(rng() - 0.5, rng() - 0.4, rng() - 0.5).multiplyScalar(
              spec.card * 0.9,
            );
            foliate(w.point.clone().add(jitter), w.dir, spec.card * 0.9, false);
          }
        }
      }
      const tip = sample(limb, 0.99);
      foliate(tip.point, tip.dir, spec.card * 1.05, true);
      // Rounded leaf masses on the outer limb: these carry the silhouette and the shading.
      const big = spec.crownRadius * spec.lobe[1] * (0.82 + rng() * 0.36);
      fillLobe(sample(limb, 0.9).point.add(new THREE.Vector3(0, big * 0.18, 0)), big, spec.lobe[0]);
      if (length > spec.crownRadius * 0.55) {
        const side = new THREE.Vector3(rng() - 0.5, 0.3 + rng() * 0.3, rng() - 0.5).multiplyScalar(
          big * 1.1,
        );
        fillLobe(sample(limb, 0.55).point.add(side), big * 0.82, Math.round(spec.lobe[0] * 0.7));
      }
    }
    const top = sample(trunk, 0.99);
    foliate(top.point, UP, spec.card * 1.1, true);
    fillLobe(top.point, spec.crownRadius * spec.lobe[1] * 0.85, spec.lobe[0]);
  }

  // Shuffle once so coarser levels keep a representative subset of the same crown.
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const level = (
    share: number,
    grow: number,
    maxLevel: number,
    sides: number[],
    stride: number,
    flat: boolean,
  ): TreeLevel => {
    const bark = new PlantMesh();
    for (const limb of limbs) {
      if (limb.level > maxLevel) continue;
      addLimb(bark, limb, {
        sides: sides[limb.level],
        tile: spec.barkTile,
        flare: limb.level === 0 ? 0.62 : 0,
        height: H,
        seed: spec.seed,
        stride,
      });
    }
    const leaves = new PlantMesh();
    const total = Math.max(8, Math.round(cards.length * share));
    for (let i = 0; i < total; i++) addCard(leaves, cards[i], canopy, grow, flat);
    return { bark: bark.build(), leaves: leaves.build() };
  };
  return {
    levels: [
      level(1, 1, 2, [12, 7, 4], 1, false),
      level(0.62, 1.22, 1, [8, 5, 3], 2, false),
      level(0.15, 2.2, 1, [5, 3, 3], 3, true),
      level(0.05, 3.5, 0, [4, 3, 3], 6, true),
    ],
    height: H,
    crownRadius: spec.crownRadius,
    crownBase: H * spec.clear,
    trunkRadius: spec.trunkRadius,
  };
}

interface ConiferSpec {
  seed: number;
  height: number;
  trunkRadius: number;
  clear: number;
  radius: number;
  whorlGap: number;
  boughs: number;
  /** Bough angle below horizontal at the crown base (radians). */
  droop: number;
  taper: number;
  cell: number;
  tint: readonly [number, number, number];
  barkTile: number;
}

/** Spruce/fir: tiers of drooping, folded boughs around a straight leader. */
export function growConifer(spec: ConiferSpec): TreeModel {
  const rng = createRng(spec.seed);
  const H = spec.height;
  const trunk: Limb = { points: [], radii: [], level: 0 };
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    trunk.points.push(
      new THREE.Vector3(
        Math.sin(t * 5 + spec.seed) * 0.05,
        -0.35 + t * (H * 0.985 + 0.35),
        Math.cos(t * 4 + spec.seed) * 0.05,
      ),
    );
    trunk.radii.push(spec.trunkRadius * Math.pow(1 - t * 0.965, 0.9));
  }
  interface Bough {
    spine: THREE.Vector3[];
    width: number;
    tint: [number, number, number];
    rank: number;
    t: number;
  }
  const boughs: Bough[] = [];
  const base = H * spec.clear;
  const tiers = Math.floor((H * 0.97 - base) / spec.whorlGap);
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const gapY = base + (H * 0.97 - base) * Math.pow(f, 0.94);
    const reach = spec.radius * Math.pow(1 - f, spec.taper) * (0.84 + rng() * 0.3) + 0.22;
    const count = Math.max(4, Math.round(spec.boughs * (1 - f * 0.4)));
    const spin = rng() * 6.28;
    for (let j = 0; j < count; j++) {
      const a = spin + (j / count) * Math.PI * 2 + (rng() - 0.5) * 0.45;
      const length = reach * (0.78 + rng() * 0.38);
      const y = gapY + (rng() - 0.5) * spec.whorlGap * 0.8;
      const pitch = -spec.droop * (1 - f * 1.25) + (rng() - 0.5) * 0.16;
      const spine: THREE.Vector3[] = [];
      for (let k = 0; k <= 3; k++) {
        const u = k / 3;
        // Sag under its own weight, then sweep back up at the tip
        const sag = -0.2 * Math.sin(u * Math.PI * 0.85) * (1 - f * 0.6) + 0.09 * u * u;
        spine.push(
          new THREE.Vector3(
            Math.cos(a) * u * length * Math.cos(pitch),
            y + (Math.sin(pitch) * u + sag) * length,
            Math.sin(a) * u * length * Math.cos(pitch),
          ),
        );
      }
      const k = 0.84 + rng() * 0.34;
      const w = (rng() - 0.5) * 0.18;
      boughs.push({
        spine,
        width: length * (0.74 + rng() * 0.2) + 0.12,
        tint: [spec.tint[0] * k * (1 + w), spec.tint[1] * k, spec.tint[2] * k * (1 - w)],
        rank: rng(),
        t: f,
      });
    }
  }
  const canopy: Canopy = {
    center: new THREE.Vector3(0, H * 0.34, 0),
    radius: new THREE.Vector3(spec.radius * 1.05, H * 0.72, spec.radius * 1.05),
    height: H,
    bend: 0.52,
  };
  const rect = cellRect(spec.cell);
  const level = (
    share: number,
    grow: number,
    cross: boolean,
    rows: number,
    sides: number,
    stride: number,
  ): TreeLevel => {
    const bark = new PlantMesh();
    addLimb(bark, trunk, {
      sides,
      tile: spec.barkTile,
      flare: 0.5,
      height: H,
      seed: spec.seed,
      stride,
    });
    const leaves = new PlantMesh();
    for (const b of boughs) {
      if (b.rank > share && b.t < 0.9) continue;
      const spine =
        rows === 4 ? b.spine : [b.spine[0], b.spine[2], b.spine[3]].slice(rows === 3 ? 0 : 1);
      const line = rows === 2 ? [b.spine[0], b.spine[3]] : spine;
      const shade = (t: number) => 0.34 + 0.66 * Math.min(1, t * 1.25) * (0.8 + 0.2 * b.t);
      addFrond(leaves, line, b.width * grow, 0.17, rect, canopy, b.tint, shade);
      if (cross)
        addFrond(
          leaves,
          line,
          b.width * grow * 0.62,
          0.05,
          rect,
          canopy,
          b.tint,
          (t) => shade(t) * 0.86,
          Math.PI * 0.42,
        );
    }
    // Leader shoot
    addFrond(
      leaves,
      [new THREE.Vector3(0, H * 0.9, 0), new THREE.Vector3(0.02, H * 1.03, 0)],
      0.5,
      0,
      rect,
      canopy,
      spec.tint,
      () => 1,
    );
    return { bark: bark.build(), leaves: leaves.build() };
  };
  return {
    levels: [
      level(1, 1, true, 4, 11, 1),
      level(0.74, 1.12, true, 3, 7, 2),
      level(0.42, 1.5, false, 3, 5, 4),
      level(0.24, 1.95, false, 2, 3, 12),
    ],
    height: H,
    crownRadius: spec.radius,
    crownBase: base,
    trunkRadius: spec.trunkRadius,
  };
}

/** Scots pine: tall bare bole, crooked upper limbs carrying flat needle clouds. */
export function growScotsPine(seed: number, height: number): TreeModel {
  const rng = createRng(seed);
  const H = height;
  const limbs: Limb[] = [];
  const trunk = growLimb(
    new THREE.Vector3(0, -0.35, 0),
    new THREE.Vector3(0.05, 1, 0.03),
    H * 0.94,
    0.27,
    0.05,
    13,
    0.2,
    0.1,
    0,
    rng,
  );
  limbs.push(trunk);
  const canopy: Canopy = {
    center: new THREE.Vector3(trunk.points[10].x, H * 0.76, trunk.points[10].z),
    radius: new THREE.Vector3(2.9, H * 0.3, 2.9),
    height: H,
    bend: 0.6,
  };
  const tufts: LeafCard[] = [];
  const puff = (centre: THREE.Vector3, size: number) => {
    const count = 11;
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996 + rng();
      const e = 1.2 - (i / count) * 1.75 + (rng() - 0.5) * 0.3;
      const face = new THREE.Vector3(
        Math.cos(a) * Math.cos(e),
        Math.sin(e),
        Math.sin(a) * Math.cos(e),
      );
      const spin = rng() * 6.28;
      const k = 0.9 + rng() * 0.28;
      tufts.push({
        at: centre
          .clone()
          .add(new THREE.Vector3(face.x * size * 0.62, face.y * size * 0.34, face.z * size * 0.62)),
        dir: new THREE.Vector3(Math.cos(spin), 0.8 + rng() * 0.6, Math.sin(spin)).normalize(),
        face: face
          .clone()
          .add(new THREE.Vector3(rng() - 0.5, rng() * 0.5, rng() - 0.5))
          .normalize(),
        size: size * (1.0 + rng() * 0.35),
        cell: CELL.pineTuft,
        spray: false,
        shade: k,
        tint: [1.18, 1.14, 1.02],
        lobe: { center: centre, radius: size * 1.05 },
      });
    }
  };
  const count = 13;
  for (let i = 0; i < count; i++) {
    const f = (i + 0.5) / count;
    const s = sample(trunk, 0.52 + 0.46 * f);
    const a = i * 2.39996 + rng() * 0.6;
    const angle = 1.35 - 0.75 * f + (rng() - 0.5) * 0.25;
    const dir = new THREE.Vector3(
      Math.cos(a) * Math.sin(angle),
      Math.cos(angle),
      Math.sin(a) * Math.sin(angle),
    );
    const length = 2.7 * (1.05 - 0.62 * f) * (0.75 + rng() * 0.45);
    const limb = growLimb(s.point, dir, length, s.radius * 0.5, 0.018, 6, 0.55, 0.32, 1, rng);
    limbs.push(limb);
    puff(sample(limb, 0.98).point, 0.82);
    puff(
      sample(limb, 0.66).point.add(
        new THREE.Vector3((rng() - 0.5) * 0.7, 0.22, (rng() - 0.5) * 0.7),
      ),
      0.74,
    );
    puff(
      sample(limb, 0.84).point.add(
        new THREE.Vector3((rng() - 0.5) * 1.3, 0.3 + rng() * 0.3, (rng() - 0.5) * 1.3),
      ),
      0.66,
    );
  }
  puff(sample(trunk, 1).point, 1.0);
  // Any prefix of the shuffled list is an even thinning of the whole crown
  for (let i = tufts.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [tufts[i], tufts[j]] = [tufts[j], tufts[i]];
  }
  const level = (
    share: number,
    grow: number,
    maxLevel: number,
    sides: number[],
    stride: number,
  ): TreeLevel => {
    const bark = new PlantMesh();
    for (const limb of limbs) {
      if (limb.level <= maxLevel)
        addLimb(bark, limb, {
          sides: sides[limb.level],
          tile: 0.62,
          flare: limb.level ? 0 : 0.4,
          height: H,
          seed,
          stride,
        });
    }
    const leaves = new PlantMesh();
    const total = Math.round(tufts.length * share);
    for (let i = 0; i < total; i++) addCard(leaves, tufts[i], canopy, grow, share < 0.5);
    return { bark: bark.build(), leaves: leaves.build() };
  };
  return {
    levels: [
      level(1, 1, 1, [11, 6], 1),
      level(0.62, 1.22, 1, [8, 4], 2),
      level(0.28, 1.7, 1, [5, 3], 4),
      level(0.1, 2.6, 0, [3, 3], 6),
    ],
    height: H,
    crownRadius: 2.7,
    crownBase: H * 0.55,
    trunkRadius: 0.27,
  };
}

export type SpeciesId =
  | 'oakA'
  | 'oakB'
  | 'oakYoung'
  | 'birchA'
  | 'birchB'
  | 'maple'
  | 'spruceA'
  | 'spruceB'
  | 'fir'
  | 'pine';

export interface Species {
  id: SpeciesId;
  bark: 'bark_oak' | 'bark_birch' | 'bark_pine';
  grow: () => TreeModel;
}

const OAK: Omit<BroadleafSpec, 'seed'> = {
  height: 9.4,
  trunkRadius: 0.36,
  clear: 0.27,
  crownRadius: 4.0,
  limbs: 14,
  subs: 5,
  twigs: 2,
  spread: [1.32, 0.35],
  lift: 0.42,
  lean: 0.06,
  crook: 0.42,
  card: 1.12,
  lobe: [17, 0.34],
  cluster: [CELL.oakA, CELL.oakB],
  spray: CELL.oakSpray,
  tint: [1, 1, 1],
  tintSpread: 0.24,
  barkTile: 0.55,
};

export const SPECIES: ReadonlyArray<Species> = [
  { id: 'oakA', bark: 'bark_oak', grow: () => growBroadleaf({ ...OAK, seed: 1187 }) },
  {
    id: 'oakB',
    bark: 'bark_oak',
    grow: () =>
      growBroadleaf({
        ...OAK,
        seed: 9041,
        height: 11.2,
        trunkRadius: 0.42,
        crownRadius: 4.3,
        clear: 0.32,
        limbs: 12,
        lean: 0.12,
        crook: 0.5,
        tint: [0.9, 0.95, 0.96],
      }),
  },
  {
    id: 'oakYoung',
    bark: 'bark_oak',
    grow: () =>
      growBroadleaf({
        ...OAK,
        seed: 377,
        height: 5.8,
        trunkRadius: 0.16,
        crownRadius: 2.3,
        clear: 0.24,
        limbs: 9,
        subs: 4,
        twigs: 2,
        card: 0.9,
        lobe: [13, 0.36],
        spread: [1.1, 0.25],
        tint: [1.1, 1.08, 0.94],
      }),
  },
  {
    id: 'birchA',
    bark: 'bark_birch',
    grow: () =>
      growBroadleaf({
        seed: 733,
        height: 10.6,
        trunkRadius: 0.17,
        clear: 0.3,
        crownRadius: 2.5,
        limbs: 15,
        subs: 5,
        twigs: 3,
        spread: [1.05, 0.3],
        lift: -0.22,
        lean: 0.07,
        crook: 0.3,
        card: 0.86,
        lobe: [12, 0.36],
        cluster: [CELL.birch],
        spray: CELL.birchSpray,
        tint: [1, 1, 1],
        tintSpread: 0.22,
        barkTile: 0.62,
      }),
  },
  {
    id: 'birchB',
    bark: 'bark_birch',
    grow: () =>
      growBroadleaf({
        seed: 2719,
        height: 9.0,
        trunkRadius: 0.13,
        clear: 0.26,
        crownRadius: 2.2,
        limbs: 11,
        subs: 5,
        twigs: 3,
        stems: 3,
        spread: [1.0, 0.3],
        lift: -0.18,
        lean: 0.1,
        crook: 0.34,
        card: 0.84,
        lobe: [11, 0.36],
        cluster: [CELL.birch],
        spray: CELL.birchSpray,
        tint: [1.05, 1.02, 0.92],
        tintSpread: 0.22,
        barkTile: 0.62,
      }),
  },
  {
    id: 'maple',
    bark: 'bark_oak',
    grow: () =>
      growBroadleaf({
        ...OAK,
        seed: 5519,
        height: 7.8,
        trunkRadius: 0.24,
        crownRadius: 3.1,
        clear: 0.26,
        limbs: 10,
        subs: 5,
        card: 1.02,
        lobe: [15, 0.35],
        spread: [1.15, 0.28],
        cluster: [CELL.autumn],
        spray: CELL.autumnSpray,
        tint: [1, 0.98, 0.9],
        tintSpread: 0.3,
      }),
  },
  {
    id: 'spruceA',
    bark: 'bark_pine',
    grow: () =>
      growConifer({
        seed: 61,
        height: 12.6,
        trunkRadius: 0.27,
        clear: 0.08,
        radius: 2.75,
        whorlGap: 0.5,
        boughs: 9,
        droop: 0.42,
        taper: 0.86,
        cell: CELL.bough,
        tint: [1.26, 1.18, 1.0],
        barkTile: 0.6,
      }),
  },
  {
    id: 'spruceB',
    bark: 'bark_pine',
    grow: () =>
      growConifer({
        seed: 877,
        height: 9.4,
        trunkRadius: 0.21,
        clear: 0.05,
        radius: 2.35,
        whorlGap: 0.46,
        boughs: 9,
        droop: 0.3,
        taper: 0.95,
        cell: CELL.bough,
        tint: [1.32, 1.24, 1.12],
        barkTile: 0.6,
      }),
  },
  {
    id: 'fir',
    bark: 'bark_pine',
    grow: () =>
      growConifer({
        seed: 4201,
        height: 7.0,
        trunkRadius: 0.15,
        clear: 0.05,
        radius: 1.9,
        whorlGap: 0.42,
        boughs: 8,
        droop: 0.12,
        taper: 1.0,
        cell: CELL.bough,
        tint: [1.42, 1.36, 1.1],
        barkTile: 0.6,
      }),
  },
  { id: 'pine', bark: 'bark_pine', grow: () => growScotsPine(3313, 13.2) },
];
