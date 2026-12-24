import * as THREE from 'three';

export interface FieldPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow?: boolean;
}

export interface FieldLevel {
  parts: FieldPart[];
  /** Distance (at scale 1) up to which this level is used. */
  until: number;
}

export interface FieldItem {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  scaleY?: number;
  tiltX?: number;
  tiltZ?: number;
  color?: THREE.Color;
}

export interface FieldOptions {
  /** Bounding radius and centre height at scale 1. */
  radius: number;
  centerY: number;
  /** Items this close are kept even off-screen so their shadows stay put. */
  shadowReach?: number;
  /** Shrink items to nothing over the last fraction of the final level's range. */
  fade?: number;
  /** Distances scale with item size (tall trees keep detail for longer). */
  scaleDistance?: boolean;
}

const WHITE = new THREE.Color(1, 1, 1);
const dummy = new THREE.Object3D();
dummy.rotation.order = 'YXZ';

/** World transform of an item; the returned matrix is reused by the next call. */
export function fieldItemMatrix(item: FieldItem) {
  dummy.position.set(item.x, item.y, item.z);
  dummy.rotation.set(item.tiltX ?? 0, item.yaw, item.tiltZ ?? 0);
  dummy.scale.set(item.scale, item.scaleY ?? item.scale, item.scale);
  dummy.updateMatrix();
  return dummy.matrix;
}

/** Share of a level's range over which it dissolves into the next one. */
const BLEND = 0.13;

/**
 * Hardware-instanced plant/rock population with per-item LOD cross-dissolve and frustum culling.
 * Buffers are rebuilt only when the camera has moved or turned noticeably.
 */
export class InstanceField {
  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;
  private readonly centers: Float32Array;
  private readonly fades: THREE.InstancedBufferAttribute[] = [];
  private readonly meshes: THREE.InstancedMesh[][];
  private readonly count: number;
  drawn = 0;

  constructor(
    group: THREE.Group,
    name: string,
    items: ReadonlyArray<FieldItem>,
    private readonly levels: ReadonlyArray<FieldLevel>,
    private readonly options: FieldOptions,
  ) {
    this.count = items.length;
    this.matrices = new Float32Array(items.length * 16);
    this.colors = new Float32Array(items.length * 3);
    this.centers = new Float32Array(items.length * 5);
    items.forEach((item, i) => {
      fieldItemMatrix(item).toArray(this.matrices, i * 16);
      (item.color ?? WHITE).toArray(this.colors, i * 3);
      const c = i * 5;
      this.centers[c] = item.x;
      this.centers[c + 1] = item.y + options.centerY * (item.scaleY ?? item.scale);
      this.centers[c + 2] = item.z;
      this.centers[c + 3] = options.radius * item.scale;
      this.centers[c + 4] = options.scaleDistance ? 1 / item.scale : 1;
    });
    this.meshes = levels.map((level, l) => {
      const fade = new THREE.InstancedBufferAttribute(
        new Float32Array(Math.max(1, items.length)),
        1,
      );
      fade.setUsage(THREE.DynamicDrawUsage);
      this.fades.push(fade);
      return level.parts.map((part, k) => {
        // Vertex data stays shared between fields; only the fade stream is per field.
        const geometry = new THREE.BufferGeometry();
        for (const key of Object.keys(part.geometry.attributes)) {
          geometry.setAttribute(key, part.geometry.attributes[key]);
        }
        geometry.setIndex(part.geometry.index);
        geometry.setAttribute('aLodFade', fade);
        const mesh = new THREE.InstancedMesh(geometry, part.material, Math.max(1, items.length));
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(
          new Float32Array(Math.max(1, items.length) * 3),
          3,
        );
        mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.visible = false;
        mesh.frustumCulled = false;
        mesh.castShadow = part.castShadow ?? false;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.name = `${name}:lod${l}:${k}`;
        group.add(mesh);
        return mesh;
      });
    });
  }

  update(camera: THREE.Vector3, planes: ReadonlyArray<THREE.Plane>, lodScale: number) {
    const { levels, options, meshes, centers } = this;
    const counts = levels.map(() => 0);
    const reach = options.shadowReach ?? 0;
    const last = levels[levels.length - 1].until;
    this.drawn = 0;
    for (let i = 0; i < this.count; i++) {
      const c = i * 5;
      const x = centers[c];
      const y = centers[c + 1];
      const z = centers[c + 2];
      const dist = Math.hypot(x - camera.x, y - camera.y, z - camera.z);
      const metric = (dist * centers[c + 4]) / lodScale;
      if (metric > last) continue;
      if (dist > reach) {
        const r = centers[c + 3] + 1.5 + dist * 0.045;
        let visible = true;
        for (const plane of planes) {
          if (plane.normal.x * x + plane.normal.y * y + plane.normal.z * z + plane.constant < -r) {
            visible = false;
            break;
          }
        }
        if (!visible) continue;
      }
      let l = 0;
      while (metric > levels[l].until) l++;
      const shrink = options.fade
        ? 1 - Math.max(0, (metric / last - (1 - options.fade)) / options.fade)
        : 1;
      const edge = levels[l].until;
      const blend = l + 1 < levels.length ? (metric / edge - (1 - BLEND)) / BLEND : 0;
      if (blend > 0) {
        this.emit(l, i, counts[l]++, shrink, 2 + blend);
        this.emit(l + 1, i, counts[l + 1]++, shrink, Math.max(0.004, blend));
      } else {
        this.emit(l, i, counts[l]++, shrink, 0);
      }
    }
    meshes.forEach((level, l) => {
      this.drawn += counts[l];
      for (const mesh of level) {
        mesh.count = counts[l];
        mesh.visible = counts[l] > 0;
        if (!counts[l]) continue;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, counts[l] * 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.clearUpdateRanges();
        mesh.instanceColor!.addUpdateRange(0, counts[l] * 3);
        mesh.instanceColor!.needsUpdate = true;
      }
      if (counts[l]) {
        this.fades[l].clearUpdateRanges();
        this.fades[l].addUpdateRange(0, counts[l]);
        this.fades[l].needsUpdate = true;
      }
    });
  }

  private emit(level: number, item: number, slot: number, shrink: number, fade: number) {
    this.fades[level].array[slot] = fade;
    const s = item * 16;
    const d = slot * 16;
    for (const mesh of this.meshes[level]) {
      const target = mesh.instanceMatrix.array as Float32Array;
      for (let k = 0; k < 16; k++) target[d + k] = this.matrices[s + k];
      if (shrink < 1) for (let k = 0; k < 11; k++) target[d + k] *= shrink;
      const tint = mesh.instanceColor!.array as Float32Array;
      tint[slot * 3] = this.colors[item * 3];
      tint[slot * 3 + 1] = this.colors[item * 3 + 1];
      tint[slot * 3 + 2] = this.colors[item * 3 + 2];
    }
  }
}

/** Drives every field from one camera check, so a still camera costs nothing. */
export class VegetationDirector {
  readonly fields: InstanceField[] = [];
  private readonly lastPosition = new THREE.Vector3(1e6, 0, 0);
  private readonly lastDirection = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private lastFov = 0;
  lodScale = 1;

  add(field: InstanceField) {
    this.fields.push(field);
    return field;
  }

  /** Forces a refresh on the next frame (after a quality change). */
  invalidate() {
    this.lastPosition.setScalar(1e6);
  }

  update(camera: THREE.PerspectiveCamera) {
    camera.updateMatrixWorld();
    this.position.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(this.direction);
    if (
      this.position.distanceToSquared(this.lastPosition) < 0.2 &&
      this.direction.dot(this.lastDirection) > 0.9993 &&
      Math.abs(camera.fov - this.lastFov) < 1
    ) {
      return;
    }
    this.lastPosition.copy(this.position);
    this.lastDirection.copy(this.direction);
    this.lastFov = camera.fov;
    this.projection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert(),
    );
    this.frustum.setFromProjectionMatrix(this.projection);
    // Near and far planes never matter here; four side planes are enough.
    const planes = this.frustum.planes.slice(0, 4);
    for (const field of this.fields) field.update(this.position, planes, this.lodScale);
  }
}
