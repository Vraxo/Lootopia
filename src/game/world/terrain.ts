import * as THREE from 'three';
import type { Collider } from '../physics';
import { createTerrainGrid } from './terrainHeight';

/** Lights, sky, ground, grass patches, and the perimeter boulders. */
export function buildTerrain(group: THREE.Group, colliders: Collider[]) {
  group.add(new THREE.HemisphereLight(0xbfe3ff, 0x6f9e52, 1.55));
  const sun = new THREE.DirectionalLight(0xfff1cf, 3.4);
  sun.position.set(-32, 52, 25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -85;
  sun.shadow.camera.right = 85;
  sun.shadow.camera.top = 85;
  sun.shadow.camera.bottom = -85;
  sun.shadow.bias = -0.00025;
  group.add(sun);
  // Gradient sky dome: saturated azure zenith to a pale horizon.
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 4;
  skyCanvas.height = 512;
  const sc = skyCanvas.getContext('2d')!;
  const grad = sc.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#2470c8');
  grad.addColorStop(0.45, '#4aa3e8');
  grad.addColorStop(0.72, '#8fd0f5');
  grad.addColorStop(0.88, '#cdeefb');
  grad.addColorStop(1, '#e8f7fd');
  sc.fillStyle = grad;
  sc.fillRect(0, 0, 4, 512);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(420, 24, 12),
    new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  sky.position.y = -12;
  group.add(sky);
  const { positions, indices } = createTerrainGrid();
  const colors = new Float32Array(positions.length);
  const low = new THREE.Color(0x4e8d3f);
  const meadow = new THREE.Color(0x72ad48);
  const high = new THREE.Color(0x9a9a64);
  const color = new THREE.Color();
  for (let i = 0; i < positions.length; i += 3) {
    const elevation = positions[i + 1];
    if (elevation < 0.45)
      color.copy(low).lerp(meadow, THREE.MathUtils.clamp((elevation + 1) / 1.45, 0, 1));
    else color.copy(meadow).lerp(high, THREE.MathUtils.clamp((elevation - 0.45) / 1.2, 0, 0.55));
    colors[i] = color.r;
    colors[i + 1] = color.g;
    colors[i + 2] = color.b;
  }
  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeometry.setIndex(new THREE.BufferAttribute(indices, 1));
  terrainGeometry.computeVertexNormals();
  const ground = new THREE.Mesh(
    terrainGeometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
  );
  ground.receiveShadow = true;
  ground.name = 'terrain';
  group.add(ground);

  // Softly faceted rocky ridges define the playable island perimeter.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2,
      r = 80 + Math.random() * 8,
      h = 9 + Math.random() * 18;
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(10, 1),
      new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0x93826c : 0x7e7365,
        roughness: 0.98,
      }),
    );
    const sx = 0.8 + Math.random() * 0.7,
      sz = 0.9 + Math.random();
    rock.scale.set(sx, h / 10, sz);
    rock.position.set(Math.cos(a) * r, h * 0.45, Math.sin(a) * r);
    colliders.push({
      kind: 'cylinder',
      x: rock.position.x,
      z: rock.position.z,
      r: 10 * ((sx + sz) / 2) * 0.92,
      minY: -h,
      maxY: h * 1.45,
    });
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }
}

/** Distant sea, skyline hills, and the storm ring. */
export function buildBackdrop(group: THREE.Group) {
  // A distant sea plane and a low skyline keep the island visually grounded.
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(800, 800),
    new THREE.MeshStandardMaterial({ color: 0x27a8cf, roughness: 0.22, metalness: 0.08 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -10;
  group.add(sea);
  for (let i = 0; i < 22; i++) {
    const hill = new THREE.Mesh(
      new THREE.ConeGeometry(15 + Math.random() * 14, 22 + Math.random() * 32, 6),
      new THREE.MeshStandardMaterial({ color: 0x5da27e, roughness: 1 }),
    );
    const a = (i / 22) * Math.PI * 2;
    hill.position.set(Math.cos(a) * 130, 0, Math.sin(a) * 130);
    hill.rotation.y = Math.random();
    group.add(hill);
  }
  // Storm boundary / horizon ring.
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(58, 0.22, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0x78d6e8, transparent: true, opacity: 0.42 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.35;
  ring.name = 'stormRing';
  group.add(ring);
}
