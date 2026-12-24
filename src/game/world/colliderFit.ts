import * as THREE from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import type { Collider } from '../physics';

/** Outermost vertices kept per shape: enough to follow a boulder within a few centimetres. */
const DIRECTIONS = 56;

interface HullShape {
  corners: THREE.Vector3[];
  /** Three corner indices per face, wound outwards. */
  faces: number[];
}

const shapes = new WeakMap<THREE.BufferGeometry, HullShape>();

/** Simplified convex hull of a mesh in its own space; instances only transform it. */
function hullShape(geometry: THREE.BufferGeometry): HullShape {
  const cached = shapes.get(geometry);
  if (cached) return cached;
  const position = geometry.getAttribute('position');
  const picked = new Set<number>();
  const vertex = new THREE.Vector3();
  const direction = new THREE.Vector3();
  for (let d = 0; d < DIRECTIONS; d++) {
    const y = 1 - (2 * (d + 0.5)) / DIRECTIONS;
    const ring = Math.sqrt(1 - y * y);
    direction.set(Math.cos(d * 2.39996) * ring, y, Math.sin(d * 2.39996) * ring);
    let best = -Infinity;
    let at = 0;
    for (let i = 0; i < position.count; i++) {
      const reach = vertex.fromBufferAttribute(position, i).dot(direction);
      if (reach > best) {
        best = reach;
        at = i;
      }
    }
    picked.add(at);
  }
  const corners = [...picked].map((i) => new THREE.Vector3().fromBufferAttribute(position, i));
  const faces: number[] = [];
  for (const face of new ConvexHull().setFromPoints(corners).faces) {
    const first = face.edge;
    for (let edge = first.next; edge.next !== first; edge = edge.next) {
      for (const node of [first, edge, edge.next]) {
        faces.push(corners.indexOf(node.head().point));
      }
    }
  }
  const shape = { corners, faces };
  shapes.set(geometry, shape);
  return shape;
}

/**
 * Collider that follows an irregular solid mesh, so nobody is stopped by air beside a stone or
 * slips into its visible side, whichever way it lies and however steep the ground around it is.
 */
export function fitHullCollider(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  const { corners, faces } = hullShape(geometry);
  const x = matrix.elements[12];
  const z = matrix.elements[14];
  const points = new Float32Array(corners.length * 3);
  let minY = Infinity;
  let maxY = -Infinity;
  let r = 0;
  const placed = corners.map((corner, i) => {
    const p = corner.clone().applyMatrix4(matrix);
    p.x -= x;
    p.z -= z;
    p.toArray(points, i * 3);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    r = Math.max(r, Math.hypot(p.x, p.z));
    return p;
  });
  const planes = new Float32Array((faces.length / 3) * 4);
  const plane = new THREE.Plane();
  for (let i = 0; i < faces.length; i += 3) {
    plane.setFromCoplanarPoints(placed[faces[i]], placed[faces[i + 1]], placed[faces[i + 2]]);
    planes.set([plane.normal.x, plane.normal.y, plane.normal.z, plane.constant], (i / 3) * 4);
  }
  return { kind: 'hull', x, z, r, minY, maxY, points, planes } satisfies Collider;
}
