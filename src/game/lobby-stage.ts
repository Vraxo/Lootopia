import * as THREE from 'three';

/**
 * Dedicated lobby diorama: a dark neon street with glowing party pads,
 * shown only while in the lobby (the island group is hidden meanwhile).
 * The local hero stands on the front-center pad facing the camera.
 */
export function buildLobbyStage(): THREE.Group {
  const stage = new THREE.Group();

  // Night lighting: dim blue wash, moon key light for the hero's shadow,
  // and pink/cyan neon pools from the signs.
  stage.add(new THREE.HemisphereLight(0x8fb8ff, 0x1a1426, 0.55));
  const moon = new THREE.DirectionalLight(0xbdd4ff, 1.7);
  moon.position.set(4, 9, -3);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -7;
  moon.shadow.camera.right = 7;
  moon.shadow.camera.top = 7;
  moon.shadow.camera.bottom = -7;
  moon.shadow.camera.near = 1;
  moon.shadow.camera.far = 25;
  moon.shadow.bias = -0.0004;
  stage.add(moon);
  const pink = new THREE.PointLight(0xff4fa3, 30, 20, 2);
  pink.position.set(-4.2, 3.4, -4.5);
  stage.add(pink);
  const cyan = new THREE.PointLight(0x35d6ff, 26, 18, 2);
  cyan.position.set(4.2, 2.8, -4);
  stage.add(cyan);

  const std = (color: number, roughness = 0.9, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });

  // Ground plane fading into the fog, a lit disc, and the raised platform.
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), std(0x070a14, 1));
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.04;
  stage.add(outer);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(11, 48), std(0x161c2e, 0.95));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  stage.add(ground);
  const platform = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 4.95, 0.12, 56), std(0x1f2942, 0.8, 0.15));
  platform.position.set(0, 0.06, 0.35);
  platform.receiveShadow = true;
  stage.add(platform);
  const edge = new THREE.Mesh(
    new THREE.TorusGeometry(4.7, 0.035, 8, 90),
    new THREE.MeshBasicMaterial({ color: 0x59d8ff, toneMapped: false }),
  );
  edge.rotation.x = Math.PI / 2;
  edge.position.set(0, 0.125, 0.35);
  stage.add(edge);

  // Party pads: the hero pad glows bright; the others sit dimmer behind/beside.
  const glowTex = radialGlowTexture();
  function pad(x: number, z: number, hero: boolean) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.02, 0.08, 36), std(0x2b3656, 0.6, 0.2));
    base.position.y = 0.16;
    base.receiveShadow = true;
    g.add(base);
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(0.8, 36),
      new THREE.MeshBasicMaterial({ color: hero ? 0xcfefff : 0x2e5f8f, toneMapped: false }),
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.201;
    g.add(top);
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(hero ? 3.6 : 2.4, hero ? 3.6 : 2.4),
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        opacity: hero ? 0.55 : 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.135;
    g.add(glow);
    if (hero) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.0, 0.028, 8, 56),
        new THREE.MeshBasicMaterial({ color: 0x7fe3ff, toneMapped: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.2;
      g.add(ring);
    }
    stage.add(g);
  }
  pad(0, -0.3, true);
  pad(-1.85, 0.35, false);
  pad(1.85, 0.35, false);
  pad(3.55, 0.95, false);

  // Backdrop buildings with lit windows.
  const winTex = windowsTexture();
  const building = (x: number, z: number, w: number, h: number, ry: number, tint: number) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 2.2),
      new THREE.MeshStandardMaterial({
        map: winTex,
        emissive: 0xffffff,
        emissiveMap: winTex,
        emissiveIntensity: 0.85,
        roughness: 0.95,
        color: tint,
      }),
    );
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    stage.add(m);
  };
  building(-8.5, -9.2, 3, 7, 0.06, 0x8fa3c8);
  building(-5.6, -8.4, 2.6, 5, -0.04, 0xa8bce0);
  building(-3, -9.6, 3.4, 8.5, 0.02, 0x8498bd);
  building(0.2, -10.2, 3.8, 6.5, 0, 0x93a9cf);
  building(3.2, -9.4, 3, 7.5, -0.03, 0x8fa3c8);
  building(6, -8.6, 2.6, 5.2, 0.05, 0xa8bce0);
  building(8.8, -9.4, 3.2, 8, -0.05, 0x8498bd);
  building(-7.6, -4.2, 2.6, 4.6, 0.45, 0x7d92b8);
  building(7.8, -4.6, 2.6, 5.2, -0.45, 0x7d92b8);

  // Neon signs with a dark backing panel.
  const sign = (text: string, color: string, x: number, y: number, z: number, w: number, ry: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 1.08, w * 0.27),
      new THREE.MeshBasicMaterial({ color: 0x04060c, transparent: true, opacity: 0.62 }),
    );
    back.position.z = -0.03;
    g.add(back);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w * 0.25),
      new THREE.MeshBasicMaterial({
        map: neonTexture(text, color),
        transparent: true,
        toneMapped: false,
        depthWrite: false,
      }),
    );
    face.renderOrder = 2;
    g.add(face);
    stage.add(g);
  };
  sign('LOOTOPIA', '#ff5da2', -3.6, 3.9, -6.9, 4.6, 0.1);
  sign('LOOT & GO', '#39d5ff', 3.9, 3.0, -7.3, 3.6, -0.12);
  sign('OPEN LATE', '#ffb03a', 5.6, 5.1, -8.6, 3.0, -0.06);
  sign('SHOP', '#5dff8a', -5.8, 2.3, -6.6, 2.2, 0.18);

  // Street lamps, crates and barrels for foreground depth.
  const lamp = (x: number, z: number, lit: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 3, 10), std(0x141a28, 0.7, 0.4));
    pole.position.y = 1.5;
    pole.castShadow = true;
    g.add(pole);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 14, 10),
      new THREE.MeshBasicMaterial({ color: lit ? 0xffdf9e : 0x5a6c8a, toneMapped: false }),
    );
    bulb.position.y = 3.05;
    g.add(bulb);
    if (lit) {
      const light = new THREE.PointLight(0xffc98a, 12, 9, 2);
      light.position.y = 3.0;
      g.add(light);
    }
    stage.add(g);
  };
  lamp(-2.9, -1.7, true);
  lamp(3.2, -2.3, false);

  const crate = (x: number, y: number, z: number, s: number, color: number, ry: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), std(color, 0.9));
    m.position.set(x, y + s / 2, z);
    m.rotation.y = ry;
    m.castShadow = true;
    m.receiveShadow = true;
    stage.add(m);
  };
  crate(-3.5, 0, -3.1, 0.85, 0x3a2c1e, 0.3);
  crate(-3.35, 0.85, -3.0, 0.6, 0x243447, -0.15);
  crate(3.6, 0, -3.2, 0.75, 0x2c3e57, 0.5);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.85, 18), std(0x274b63, 0.6, 0.3));
  barrel.position.set(3.05, 0.43, -2.7);
  barrel.castShadow = true;
  stage.add(barrel);

  return stage;
}

function windowsTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#0c1120';
  x.fillRect(0, 0, 256, 512);
  const lit = ['#ffd9a0', '#a8dcff', '#fff1cf', '#7fe0ff', '#ffb3d9'];
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 8; col++) {
      const px = 10 + col * 31;
      const py = 12 + row * 31;
      if (Math.random() < 0.55) {
        x.globalAlpha = 0.35 + Math.random() * 0.65;
        x.fillStyle = lit[Math.floor(Math.random() * lit.length)];
      } else {
        x.globalAlpha = 1;
        x.fillStyle = '#141b2e';
      }
      x.fillRect(px, py, 19, 22);
    }
  }
  x.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function neonTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = '900 128px "Barlow Condensed", Arial, sans-serif';
  x.shadowColor = color;
  x.shadowBlur = 42;
  x.strokeStyle = color;
  x.lineWidth = 7;
  for (let i = 0; i < 3; i++) x.strokeText(text, 512, 134);
  x.shadowBlur = 16;
  x.strokeStyle = '#ffffff';
  x.lineWidth = 2.2;
  x.strokeText(text, 512, 134);
  x.shadowBlur = 28;
  x.globalAlpha = 0.16;
  x.fillStyle = color;
  x.fillText(text, 512, 134);
  x.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function radialGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const x = c.getContext('2d')!;
  const grad = x.createRadialGradient(128, 128, 8, 128, 128, 128);
  grad.addColorStop(0, 'rgba(140,225,255,0.9)');
  grad.addColorStop(0.45, 'rgba(90,190,255,0.35)');
  grad.addColorStop(1, 'rgba(60,160,255,0)');
  x.fillStyle = grad;
  x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
