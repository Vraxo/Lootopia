import * as THREE from 'three';
import type { Pickup } from './types';

export class IslandWorld {
  constructor(
    private readonly scene: THREE.Scene,
    private readonly obstacles: THREE.Object3D[],
    private readonly pickups: Pickup[],
  ) {}
  buildIsland() {
    this.scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x6f9e52, 1.55));
    const sun = new THREE.DirectionalLight(0xfff1cf, 3.4);
    sun.position.set(-32, 52, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -85;
    sun.shadow.camera.right = 85;
    sun.shadow.camera.top = 85;
    sun.shadow.camera.bottom = -85;
    sun.shadow.bias = -0.00025;
    this.scene.add(sun);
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
    this.scene.add(sky);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ color: 0x61a945, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'terrain';
    this.scene.add(ground);
    const patchColors = [0x74bc4e, 0x4e9c3f, 0xa8c256, 0x86bd52];
    for (let i = 0; i < 64; i++) {
      const x = (Math.random() - 0.5) * 190,
        z = (Math.random() - 0.5) * 190;
      if (Math.hypot(x, z) < 42) continue;
      const radius = 3 + Math.random() * 9;
      const m = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 9),
        new THREE.MeshStandardMaterial({ color: patchColors[i % 4], roughness: 1 }),
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.012 + i * 0.00001, z);
      m.receiveShadow = true;
      this.scene.add(m);
    }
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
      rock.scale.set(0.8 + Math.random() * 0.7, h / 10, 0.9 + Math.random());
      rock.position.set(Math.cos(a) * r, h * 0.45, Math.sin(a) * r);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.scene.add(rock);
    }
    // A small, hand-built island with recognizable POIs, paths, pines, and boulders.
    this.makePOI(-31, -19, 'THE WILDS', 0x5da24c);
    this.makePOI(31, 20, 'OLD FORT', 0xb28c55);
    this.makePOI(4, -39, 'PINEWATCH', 0x4d9066);
    this.makePOI(-34, 34, 'SUNSET CAMP', 0xc48a4a);
    for (let i = 0; i < 130; i++) {
      const x = (Math.random() - 0.5) * 145,
        z = (Math.random() - 0.5) * 145;
      if (Math.hypot(x, z) < 11) continue;
      const scale = 0.6 + Math.random() * 1.15;
      this.makePine(x, z, scale);
    }
    for (let i = 0; i < 35; i++) {
      const x = (Math.random() - 0.5) * 140,
        z = (Math.random() - 0.5) * 140;
      if (Math.hypot(x, z) < 12) continue;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.7 + Math.random() * 1.5, 0),
        new THREE.MeshStandardMaterial({ color: 0x9c8f7a, roughness: 1 }),
      );
      rock.position.set(x, 0.45, z);
      rock.scale.y = 0.6;
      rock.castShadow = true;
      this.scene.add(rock);
    }
    this.makeLootChest(-2, 4);
    this.makeLootChest(27, 18);
    this.makeLootChest(-32, -21);
    this.makePickup(0, 6, 'ammo');
    this.makePickup(29, 18, 'shield');
    this.makePickup(-30, -20, 'ammo');
    // A distant sea plane and a low skyline keep the island visually grounded.
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(800, 800),
      new THREE.MeshStandardMaterial({ color: 0x27a8cf, roughness: 0.22, metalness: 0.08 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -10;
    this.scene.add(sea);
    for (let i = 0; i < 22; i++) {
      const hill = new THREE.Mesh(
        new THREE.ConeGeometry(15 + Math.random() * 14, 22 + Math.random() * 32, 6),
        new THREE.MeshStandardMaterial({ color: 0x5da27e, roughness: 1 }),
      );
      const a = (i / 22) * Math.PI * 2;
      hill.position.set(Math.cos(a) * 130, 0, Math.sin(a) * 130);
      hill.rotation.y = Math.random();
      this.scene.add(hill);
    }
    // Storm boundary / horizon ring.
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(58, 0.22, 8, 160),
      new THREE.MeshBasicMaterial({ color: 0x78d6e8, transparent: true, opacity: 0.42 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.35;
    ring.name = 'stormRing';
    this.scene.add(ring);
  }
  private makePine(x: number, z: number, s: number) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16 * s, 0.28 * s, 2.2 * s, 6),
      new THREE.MeshStandardMaterial({ color: 0x7d5636, roughness: 1 }),
    );
    trunk.position.set(x, 1.1 * s, z);
    trunk.castShadow = true;
    this.scene.add(trunk);
    const greens = [0x2e7f45, 0x3f9c57, 0x256e3a];
    for (let j = 0; j < 3; j++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.35 - j * 0.22) * s, (2.5 - j * 0.12) * s, 7),
        new THREE.MeshStandardMaterial({
          color: greens[(j + Math.floor(x + z)) % 3],
          roughness: 0.95,
        }),
      );
      cone.position.set(x, (2 + j * 0.8) * s, z);
      cone.castShadow = true;
      this.scene.add(cone);
    }
  }
  private makePOI(x: number, z: number, name: string, color: number) {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(12, 15, 0.35, 8),
      new THREE.MeshStandardMaterial({ color: 0xa8ad68, roughness: 1 }),
    );
    base.position.set(x, 0.15, z);
    base.receiveShadow = true;
    this.scene.add(base);
    const path = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.06, 23),
      new THREE.MeshStandardMaterial({ color: 0xcaa66b, roughness: 1 }),
    );
    path.position.set(x * 0.5, 0.05, z * 0.5);
    path.rotation.y = Math.atan2(x, z);
    this.scene.add(path);
    for (let i = 0; i < 5; i++) {
      const w = 3 + Math.random() * 2,
        h = 2.5 + Math.random() * 2.5,
        d = 3 + Math.random() * 2;
      const building = new THREE.Group();
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: i % 2 ? color : 0xead9b8, roughness: 0.92 }),
      );
      wall.position.y = h / 2;
      wall.castShadow = true;
      wall.receiveShadow = true;
      building.add(wall);
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(w, d) * 0.75, 1.8, 4),
        new THREE.MeshStandardMaterial({ color: 0x9a5638, roughness: 0.9 }),
      );
      roof.position.y = h + 0.5;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      building.add(roof);
      const bx = x + (Math.random() - 0.5) * 12,
        bz = z + (Math.random() - 0.5) * 12;
      building.position.set(bx, 0, bz);
      building.rotation.y = Math.random() * Math.PI;
      this.scene.add(building);
      this.obstacles.push(building);
    }
    const label = this.makeWorldLabel(name);
    label.position.set(x, 8, z);
    this.scene.add(label);
  }
  private makeWorldLabel(text: string) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const c = canvas.getContext('2d')!;
    c.fillStyle = 'rgba(12,20,19,.6)';
    c.fillRect(0, 0, 512, 96);
    c.fillStyle = '#d8fc66';
    c.font = 'bold 48px Arial';
    c.textAlign = 'center';
    c.fillText(text, 256, 64);
    const tex = new THREE.CanvasTexture(canvas);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 2.25),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    mesh.userData.billboard = true;
    return mesh;
  }
  private makeLootChest(x: number, z: number) {
    const chest = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.68, 0.78),
      new THREE.MeshStandardMaterial({ color: 0x95603a, roughness: 0.6, metalness: 0.12 }),
    );
    box.position.y = 0.46;
    box.castShadow = true;
    chest.add(box);
    const lid = new THREE.Mesh(
      new THREE.BoxGeometry(1.24, 0.23, 0.83),
      new THREE.MeshStandardMaterial({ color: 0xc18743, roughness: 0.5, metalness: 0.2 }),
    );
    lid.position.y = 0.9;
    lid.castShadow = true;
    chest.add(lid);
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.78, 0.86),
      new THREE.MeshStandardMaterial({ color: 0xe4cf79, metalness: 0.4, roughness: 0.35 }),
    );
    stripe.position.y = 0.59;
    chest.add(stripe);
    const glow = new THREE.PointLight(0xffd36a, 1.3, 4);
    glow.position.y = 1.2;
    chest.add(glow);
    chest.position.set(x, 0.05, z);
    this.scene.add(chest);
  }
  private makePickup(x: number, z: number, kind: 'ammo' | 'shield') {
    const mesh = new THREE.Group();
    const color = kind === 'ammo' ? 0xffc35e : 0x63c9ff;
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.34, 1),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.42,
        metalness: 0.3,
        roughness: 0.28,
      }),
    );
    core.castShadow = true;
    mesh.add(core);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.035, 6, 24),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }),
    );
    ring.rotation.x = Math.PI / 2;
    mesh.add(ring);
    const light = new THREE.PointLight(color, 1.6, 5);
    mesh.add(light);
    mesh.position.set(x, 1, z);
    mesh.userData.baseY = 1;
    this.scene.add(mesh);
    this.pickups.push({ mesh, kind, available: true, phase: Math.random() * Math.PI * 2 });
  }
}
