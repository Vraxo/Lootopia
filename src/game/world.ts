import * as THREE from 'three';
import type { Collider } from './physics';
import type { Pickup } from './types';

export class IslandWorld {
  readonly group = new THREE.Group();
  private snowPoints: THREE.Points | null = null;
  private snowSpeeds: Float32Array | null = null;
  private snowCx = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly colliders: Collider[],
    private readonly pickups: Pickup[],
  ) {
    this.scene.add(this.group);
  }
  buildIsland() {
    this.group.add(new THREE.HemisphereLight(0xbfe3ff, 0x6f9e52, 1.55));
    const sun = new THREE.DirectionalLight(0xfff1cf, 3.4);
    sun.position.set(-32, 52, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -85;
    sun.shadow.camera.right = 85;
    sun.shadow.camera.top = 85;
    sun.shadow.camera.bottom = -85;
    sun.shadow.bias = -0.00025;
    this.group.add(sun);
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
    this.group.add(sky);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshStandardMaterial({ color: 0x61a945, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'terrain';
    this.group.add(ground);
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
      this.group.add(m);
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
      const sx = 0.8 + Math.random() * 0.7,
        sz = 0.9 + Math.random();
      rock.scale.set(sx, h / 10, sz);
      rock.position.set(Math.cos(a) * r, h * 0.45, Math.sin(a) * r);
      this.colliders.push({
        kind: 'cylinder',
        x: rock.position.x,
        z: rock.position.z,
        r: 10 * ((sx + sz) / 2) * 0.92,
        minY: -h,
        maxY: h * 1.45,
      });
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);
    }
    // A small, hand-built island with recognizable POIs, paths, pines, and boulders.
    this.makePOI(-31, -19, 'THE WILDS', 0x5da24c);
    this.makePOI(31, 20, 'OLD FORT', 0xb28c55);
    this.makePOI(4, -39, 'PINEWATCH', 0x4d9066);
    this.makePOI(-34, 34, 'SUNSET CAMP', 0xc48a4a);
    this.makeSnowPOI(36, -32);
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
      const rockR = 0.7 + Math.random() * 1.5;
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(rockR, 0),
        new THREE.MeshStandardMaterial({ color: 0x9c8f7a, roughness: 1 }),
      );
      rock.position.set(x, 0.45, z);
      rock.scale.y = 0.6;
      this.colliders.push({
        kind: 'cylinder',
        x,
        z,
        r: rockR * 0.95,
        minY: 0,
        maxY: 0.45 + rockR * 0.6,
      });
      rock.castShadow = true;
      this.group.add(rock);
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
    this.group.add(sea);
    for (let i = 0; i < 22; i++) {
      const hill = new THREE.Mesh(
        new THREE.ConeGeometry(15 + Math.random() * 14, 22 + Math.random() * 32, 6),
        new THREE.MeshStandardMaterial({ color: 0x5da27e, roughness: 1 }),
      );
      const a = (i / 22) * Math.PI * 2;
      hill.position.set(Math.cos(a) * 130, 0, Math.sin(a) * 130);
      hill.rotation.y = Math.random();
      this.group.add(hill);
    }
    // Storm boundary / horizon ring.
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(58, 0.22, 8, 160),
      new THREE.MeshBasicMaterial({ color: 0x78d6e8, transparent: true, opacity: 0.42 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.35;
    ring.name = 'stormRing';
    this.group.add(ring);
  }
  private makeSnowPOI(cx: number, cz: number) {
    this.snowCx = cx;
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaf3fa, roughness: 0.95 });
    const groundDisc = new THREE.Mesh(new THREE.CircleGeometry(16, 28), snowMat);
    groundDisc.rotation.x = -Math.PI / 2;
    groundDisc.position.set(cx, 0.015, cz);
    groundDisc.receiveShadow = true;
    this.group.add(groundDisc);
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(9.5, 24),
      new THREE.MeshStandardMaterial({ color: 0xf4fafe, roughness: 0.95 }),
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(cx, 0.022, cz);
    inner.receiveShadow = true;
    this.group.add(inner);
    // Frozen pond
    const pond = new THREE.Mesh(
      new THREE.CircleGeometry(4.4, 24),
      new THREE.MeshStandardMaterial({ color: 0xa9d9f2, roughness: 0.16, metalness: 0.1 }),
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(cx - 6.5, 0.028, cz + 5.5);
    pond.receiveShadow = true;
    this.group.add(pond);
    // Snow drifts
    for (let i = 0; i < 7; i++) {
      const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), snowMat);
      const a = (i / 7) * Math.PI * 2 + 0.4;
      const r = 8 + (i % 3) * 2.4;
      const dsx = 2 + (i % 3),
        dsy = 0.45 + (i % 2) * 0.2,
        dsz = 1.4 + (i % 4) * 0.4;
      drift.scale.set(dsx, dsy, dsz);
      drift.position.set(cx + Math.cos(a) * r, 0.05, cz + Math.sin(a) * r);
      this.colliders.push({
        kind: 'cylinder',
        x: drift.position.x,
        z: drift.position.z,
        r: Math.max(dsx, dsz) * 0.8,
        minY: -0.3,
        maxY: 0.05 + dsy,
      });
      drift.rotation.y = a;
      drift.receiveShadow = true;
      drift.castShadow = true;
      this.group.add(drift);
    }
    // Ice rocks
    for (let i = 0; i < 6; i++) {
      const ice = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.7 + (i % 3) * 0.45, 0),
        new THREE.MeshStandardMaterial({ color: 0xcfe6f5, roughness: 0.32, metalness: 0.05 }),
      );
      const a = i * 1.13 + 0.7;
      ice.position.set(
        cx + Math.cos(a) * (6 + (i % 4) * 2.2),
        0.4,
        cz + Math.sin(a) * (6 + (i % 4) * 2.2),
      );
      ice.scale.y = 0.65;
      ice.rotation.y = a * 2;
      this.colliders.push({
        kind: 'cylinder',
        x: ice.position.x,
        z: ice.position.z,
        r: (0.7 + (i % 3) * 0.45) * 0.95,
        minY: 0,
        maxY: 0.4 + (0.7 + (i % 3) * 0.45) * 0.65,
      });
      ice.castShadow = true;
      ice.receiveShadow = true;
      this.group.add(ice);
    }
    // Snowy pines around the clearing
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.sin(i * 7.3) * 0.25;
      const r = 10.5 + (i % 4) * 1.6;
      this.makeSnowPine(cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0.8 + (i % 3) * 0.3);
    }
    // Cabin with a snow-covered roof
    const cabin = new THREE.Group();
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(5, 2.8, 4),
      new THREE.MeshStandardMaterial({ color: 0x8a5f3c, roughness: 0.95 }),
    );
    walls.position.y = 1.4;
    walls.castShadow = true;
    walls.receiveShadow = true;
    cabin.add(walls);
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(4.4, 2.2, 4),
      new THREE.MeshStandardMaterial({ color: 0xf2f8fc, roughness: 0.9 }),
    );
    roof.position.y = 3.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    cabin.add(roof);
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1.9, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 }),
    );
    door.position.set(0, 0.95, 2.02);
    cabin.add(door);
    cabin.position.set(cx + 5, 0, cz - 4);
    cabin.rotation.y = 0.5;
    this.group.add(cabin);
    this.colliders.push(
      { kind: 'box', x: cx + 5, z: cz - 4, halfX: 2.5, halfZ: 2, yaw: 0.5, minY: 0, maxY: 2.8 },
      { kind: 'cylinder', x: cx + 5, z: cz - 4, r: 3.2, minY: 2.8, maxY: 5 },
    );
    // Snowman
    const snowman = new THREE.Group();
    const baseBall = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), snowMat);
    baseBall.position.y = 0.5;
    const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10), snowMat);
    headBall.position.y = 1.18;
    baseBall.castShadow = headBall.castShadow = true;
    snowman.add(baseBall, headBall);
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.42, 8),
      new THREE.MeshStandardMaterial({ color: 0xe67e22, roughness: 0.8 }),
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.18, 0.5);
    snowman.add(nose);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.6 });
    for (const ex of [-0.13, 0.13]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), eyeMat);
      eye.position.set(ex, 1.3, 0.33);
      snowman.add(eye);
    }
    snowman.position.set(cx - 2.5, 0, cz + 2.5);
    snowman.rotation.y = 0.7;
    this.group.add(snowman);
    this.colliders.push({
      kind: 'cylinder',
      x: cx - 2.5,
      z: cz + 2.5,
      r: 0.6,
      minY: 0,
      maxY: 1.6,
    });
    const label = this.makeWorldLabel('FROSTY PEAKS');
    label.position.set(cx, 8, cz);
    this.group.add(label);
    // Gentle falling snow over the clearing
    const COUNT = 550;
    const positions = new Float32Array(COUNT * 3);
    this.snowSpeeds = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      positions[i * 3] = cx + (Math.random() - 0.5) * 34;
      positions[i * 3 + 1] = Math.random() * 13;
      positions[i * 3 + 2] = cz + (Math.random() - 0.5) * 34;
      this.snowSpeeds[i] = 0.8 + Math.random() * 1.1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.snowPoints = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.16,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);
  }

  private makeSnowPine(x: number, z: number, s: number) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16 * s, 0.28 * s, 2.2 * s, 6),
      new THREE.MeshStandardMaterial({ color: 0x6e4a2e, roughness: 1 }),
    );
    trunk.position.set(x, 1.1 * s, z);
    trunk.castShadow = true;
    this.group.add(trunk);
    const greens = [0x1f6b3a, 0x2a7d46, 0x1a5c31];
    for (let j = 0; j < 3; j++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.35 - j * 0.22) * s, (2.5 - j * 0.12) * s, 7),
        new THREE.MeshStandardMaterial({ color: greens[j], roughness: 0.95 }),
      );
      cone.position.set(x, (2 + j * 0.8) * s, z);
      cone.castShadow = true;
      this.group.add(cone);
    }
    this.colliders.push(
      { kind: 'cylinder', x, z, r: 0.3 * s, minY: 0, maxY: 2.2 * s },
      { kind: 'cylinder', x, z, r: 1.15 * s, minY: 1.9 * s, maxY: 4.8 * s },
    );
    // Snow cap matched to the top tier's slope
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.6 * s, 1.5 * s, 7),
      new THREE.MeshStandardMaterial({ color: 0xf4fafe, roughness: 0.95 }),
    );
    cap.position.set(x, 4.15 * s, z);
    cap.castShadow = true;
    this.group.add(cap);
  }

  /** Falling snow drift over the Frosty Peaks clearing. */
  update(dt: number, elapsed: number) {
    if (!this.snowPoints || !this.snowSpeeds) return;
    const pos = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < this.snowSpeeds.length; i++) {
      arr[i * 3 + 1] -= this.snowSpeeds[i] * dt;
      arr[i * 3] += Math.sin(elapsed * 1.4 + i * 1.7) * dt * 0.4;
      if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] += 13;
      if (arr[i * 3] < this.snowCx - 17) arr[i * 3] += 34;
      else if (arr[i * 3] > this.snowCx + 17) arr[i * 3] -= 34;
    }
    pos.needsUpdate = true;
  }

  private makePine(x: number, z: number, s: number) {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16 * s, 0.28 * s, 2.2 * s, 6),
      new THREE.MeshStandardMaterial({ color: 0x7d5636, roughness: 1 }),
    );
    trunk.position.set(x, 1.1 * s, z);
    trunk.castShadow = true;
    this.group.add(trunk);
    const greens = [0x2e7f45, 0x3f9c57, 0x256e3a];
    for (let j = 0; j < 3; j++) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry((1.35 - j * 0.22) * s, (2.5 - j * 0.12) * s, 7),
        new THREE.MeshStandardMaterial({
          // Positive modulo: JS % can go negative for x+z < 0, which used
          // to pick an undefined (white) color for some trees.
          color: greens[(((j + Math.floor(x + z)) % 3) + 3) % 3],
          roughness: 0.95,
        }),
      );
      cone.position.set(x, (2 + j * 0.8) * s, z);
      cone.castShadow = true;
      this.group.add(cone);
    }
    this.colliders.push(
      { kind: 'cylinder', x, z, r: 0.3 * s, minY: 0, maxY: 2.2 * s },
      { kind: 'cylinder', x, z, r: 1.25 * s, minY: 1.9 * s, maxY: 4.8 * s },
    );
  }
  private makePOI(x: number, z: number, name: string, color: number) {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(12, 15, 0.35, 8),
      new THREE.MeshStandardMaterial({ color: 0xa8ad68, roughness: 1 }),
    );
    base.position.set(x, 0.15, z);
    base.receiveShadow = true;
    this.group.add(base);
    // The 8-sided frustum (r=12 top, r=15 bottom, top y=0.325) as
    // concentric support rings approximating its slope.
    for (const ring of [
      { r: 12.2, top: 0.325 },
      { r: 13.4, top: 0.24 },
      { r: 14.6, top: 0.12 },
    ])
      this.colliders.push({ kind: 'cylinder', x, z, r: ring.r, minY: -0.4, maxY: ring.top });
    const path = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.06, 23),
      new THREE.MeshStandardMaterial({ color: 0xcaa66b, roughness: 1 }),
    );
    path.position.set(x * 0.5, 0.05, z * 0.5);
    path.rotation.y = Math.atan2(x, z);
    this.group.add(path);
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
      const yaw = Math.random() * Math.PI;
      building.position.set(bx, 0, bz);
      building.rotation.y = yaw;
      this.group.add(building);
      this.colliders.push(
        { kind: 'box', x: bx, z: bz, halfX: w / 2, halfZ: d / 2, yaw, minY: 0, maxY: h },
        {
          kind: 'cylinder',
          x: bx,
          z: bz,
          r: Math.max(w, d) * 0.62,
          minY: h,
          maxY: h + 1.4,
        },
      );
    }
    const label = this.makeWorldLabel(name);
    label.position.set(x, 8, z);
    this.group.add(label);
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
    this.group.add(chest);
    this.colliders.push({
      kind: 'box',
      x,
      z,
      halfX: 0.62,
      halfZ: 0.42,
      yaw: 0,
      minY: 0,
      maxY: 1.05,
    });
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
    this.group.add(mesh);
    this.pickups.push({ mesh, kind, available: true, phase: Math.random() * Math.PI * 2 });
  }
}
