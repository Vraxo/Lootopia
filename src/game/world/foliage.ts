import * as THREE from 'three';
import {
  createRng,
  fbm2D,
  meadowGrassFactor,
  purpleFlowerMask,
  terrainHeightAt,
  terrainNormalAt,
  yellowFlowerMask,
} from './terrainHeight';

export interface FoliageSystem {
  update: (elapsed: number, playerPos: THREE.Vector3 | null) => void;
}

const SUN_DIR = new THREE.Vector3(-32, 52, 25).normalize();

/**
 * Builds a lush 5-blade curved grass tuft geometry with `aBladeH` attribute
 * in [0, 1] so shaders can paint rich root-to-tip gradients and apply sway.
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const bladeH: number[] = [];
  const indices: number[] = [];

  const bladeCount = 5;
  const segs = 3; // 3 height segments per curved tapered blade

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.28;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ox = cos * (b === 0 ? 0.0 : 0.14);
    const oz = sin * (b === 0 ? 0.0 : 0.14);
    const tx = -sin; // blade width tangent
    const tz = cos;
    const baseW = 0.068 + (b % 2) * 0.015;
    const height = 0.42 + (b % 3) * 0.11;
    const droop = 0.16 + (b % 2) * 0.09;

    const baseVertex = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = baseW * (1 - t * 0.88);
      const bend = droop * t * t;
      const cx = ox + cos * bend;
      const cy = height * t * (1 - 0.1 * t * t);
      const cz = oz + sin * bend;
      // Slightly upward-tilted stylized normal so tufts catch sunlight softly
      const nx = cos * 0.35;
      const ny = 0.92;
      const nz = sin * 0.35;

      if (s < segs) {
        positions.push(cx - tx * w, cy, cz - tz * w);
        normals.push(nx, ny, nz);
        bladeH.push(t);
        positions.push(cx + tx * w, cy, cz + tz * w);
        normals.push(nx, ny, nz);
        bladeH.push(t);
      } else {
        // Tapered pointed tip vertex
        positions.push(cx, cy, cz);
        normals.push(nx, ny, nz);
        bladeH.push(1.0);
      }
    }

    for (let s = 0; s < segs - 1; s++) {
      const i0 = baseVertex + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
    const lastRow = baseVertex + (segs - 1) * 2;
    const tip = lastRow + 2;
    indices.push(lastRow, lastRow + 1, tip);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aBladeH', new THREE.Float32BufferAttribute(bladeH, 1));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a stylized multi-bloom wildflower clump (3 tiny stems + bright petal crowns)
 * with `aPart` (0 = stem, 1 = petal/bloom) and `aHeight` (0..1 sway weight).
 */
function createFlowerClumpGeometry(variant: 'yellow' | 'purple'): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const heightAttr: number[] = [];
  const indices: number[] = [];

  const blooms = variant === 'yellow' ? 5 : 4;
  const stemCol = new THREE.Color(variant === 'yellow' ? 0x3b8c2a : 0x327c34);
  const centerCol = new THREE.Color(variant === 'yellow' ? 0xff9a0d : 0xf4c2ff);
  const petalCol = new THREE.Color(variant === 'yellow' ? 0xffe428 : 0xd06af0);

  for (let i = 0; i < blooms; i++) {
    const a = (i / blooms) * Math.PI * 2 + 0.35;
    const dist = variant === 'yellow' ? 0.16 + (i % 2) * 0.09 : 0.12 + (i % 2) * 0.08;
    const bx = Math.cos(a) * dist;
    const bz = Math.sin(a) * dist;
    const h = (variant === 'yellow' ? 0.38 : 0.46) + (i % 3) * 0.09;

    // Crossed slim stem
    const sw = 0.022;
    const sv = positions.length / 3;
    positions.push(bx - sw, 0, bz, bx + sw, 0, bz, bx - sw * 0.7, h, bz, bx + sw * 0.7, h, bz);
    for (let k = 0; k < 4; k++) {
      colors.push(stemCol.r, stemCol.g, stemCol.b);
      heightAttr.push(k < 2 ? 0.0 : 0.9);
    }
    indices.push(sv, sv + 1, sv + 2, sv + 1, sv + 3, sv + 2);

    // Cup-shaped vibrant bloom crown (low-poly fan for crisp stylized silhouette)
    const petals = variant === 'yellow' ? 6 : 5;
    const rOuter = variant === 'yellow' ? 0.16 + (i % 2) * 0.04 : 0.12 + (i % 2) * 0.035;
    const tiltX = (Math.cos(a) * 0.25) / 1;
    const tiltZ = (Math.sin(a) * 0.25) / 1;
    const cv = positions.length / 3;
    positions.push(bx, h + 0.015, bz);
    colors.push(centerCol.r, centerCol.g, centerCol.b);
    heightAttr.push(1.0);

    for (let p = 0; p < petals; p++) {
      const pa = (p / petals) * Math.PI * 2;
      const px = bx + Math.cos(pa) * rOuter;
      const pz = bz + Math.sin(pa) * rOuter;
      const py = h + 0.045 + Math.cos(pa) * tiltX * rOuter + Math.sin(pa) * tiltZ * rOuter;
      positions.push(px, py, pz);
      colors.push(petalCol.r, petalCol.g, petalCol.b);
      heightAttr.push(1.0);
    }
    for (let p = 0; p < petals; p++) {
      indices.push(cv, cv + 1 + p, cv + 1 + ((p + 1) % petals));
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aBladeH', new THREE.Float32BufferAttribute(heightAttr, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a stylized lush rounded bush puff cluster. */
function createBushGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.62, 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const baseC = new THREE.Color(0x1f6232);
  const topC = new THREE.Color(0x5ec03d);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    let vx = pos.getX(i);
    let vy = pos.getY(i);
    let vz = pos.getZ(i);
    const n = 0.88 + 0.24 * Math.sin(vx * 4.7 + vz * 3.9) * Math.cos(vy * 3.5);
    vx *= n * 1.18;
    vy = Math.max(-0.22, vy * n * 0.78);
    vz *= n * 1.12;
    pos.setXYZ(i, vx, vy + 0.26, vz);
    const t = Math.max(0, Math.min(1, (vy + 0.25) / 0.82));
    tmp.copy(baseC).lerp(topC, t);
    col[i * 3] = tmp.r;
    col[i * 3 + 1] = tmp.g;
    col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds GPU-instanced swaying 3D grass blades, sweeping golden-yellow
 * buttercup drifts, lavender wildflowers, and natural meadow bushes.
 */
export function buildFoliage(group: THREE.Group): FoliageSystem {
  const rng = createRng(202604);
  const uTime = { value: 0 };
  const uPlayerPos = { value: new THREE.Vector3(0, -100, 0) };
  const uSunDir = { value: SUN_DIR };
  const uFogColor = { value: new THREE.Color(0x9fd4ef) };
  const uFogDensity = { value: 0.0038 };

  // -------------------------------------------------------------------------
  // 1) DENSE SWAYING 3D GRASS TUFTS
  // -------------------------------------------------------------------------
  const GRASS_MAX = 15000;
  const grassPositions: Array<{
    x: number;
    y: number;
    z: number;
    s: number;
    rot: number;
    tint: number;
  }> = [];

  // Jittered grid sampling across playable meadow for uniform lush coverage
  const gridStep = 1.08;
  const half = 76;
  for (let gx = -half; gx <= half; gx += gridStep) {
    for (let gz = -half; gz <= half; gz += gridStep) {
      if (grassPositions.length >= GRASS_MAX) break;
      const x = gx + (rng() - 0.5) * gridStep * 0.92;
      const z = gz + (rng() - 0.5) * gridStep * 0.92;
      const mask = meadowGrassFactor(x, z);
      if (mask < 0.14) continue;
      // Slightly organic density variation
      if (rng() > Math.min(1, mask * 1.15)) continue;
      const y = terrainHeightAt(x, z);
      const scale = (0.72 + rng() * 0.72) * (0.68 + mask * 0.36);
      grassPositions.push({
        x,
        y: y - 0.03,
        z,
        s: scale,
        rot: rng() * Math.PI * 2,
        tint: fbm2D(x * 0.07 + 3.1, z * 0.07 + 9.2, 2),
      });
    }
  }

  const grassGeo = createGrassTuftGeometry();
  const grassMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime,
      uPlayerPos,
      uSunDir,
      uFogColor,
      uFogDensity,
    },
    vertexShader: /* glsl */ `
      attribute float aBladeH;
      uniform float uTime;
      uniform vec3 uPlayerPos;
      varying float vBladeH;
      varying vec3 vWorldPos;
      varying vec3 vColor;
      varying float vFogDepth;

      void main() {
        vBladeH = aBladeH;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(0.32, 0.68, 0.22);
        #endif

        vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 localPos = position;

        // Rolling wind wave sweeping diagonally across the meadow
        float windPhase = uTime * 1.75 + instOrigin.x * 0.16 + instOrigin.z * 0.11;
        float gust = sin(windPhase) * 0.65 + sin(windPhase * 2.3 + instOrigin.z * 0.35) * 0.35;
        float sway = gust * 0.14 * aBladeH * aBladeH;

        // Subtle player push-aside interaction
        vec2 toInst = instOrigin.xz - uPlayerPos.xz;
        float pDist = length(toInst);
        float push = (1.0 - smoothstep(0.4, 1.85, pDist)) * aBladeH * 0.42;
        vec2 pushDir = pDist > 0.01 ? (toInst / pDist) : vec2(1.0, 0.0);

        vec4 worldPos = instanceMatrix * vec4(localPos, 1.0);
        worldPos.x += sway + pushDir.x * push;
        worldPos.z += sway * 0.6 + pushDir.y * push;
        worldPos.y -= push * 0.35;

        // Smooth distance shrink so horizon fades seamlessly without popping
        float camDist = distance(worldPos.xyz, cameraPosition);
        float fadeScale = 1.0 - smoothstep(52.0, 82.0, camDist);
        worldPos.y = mix(instOrigin.y - 0.02, worldPos.y, fadeScale);

        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying float vBladeH;
      varying vec3 vWorldPos;
      varying vec3 vColor;
      varying float vFogDepth;

      void main() {
        // Rich Fortnite Chapter 4 root-to-tip emerald -> sunlit lime gradient
        vec3 rootCol = vColor * vec3(0.42, 0.56, 0.38);
        vec3 tipCol = vColor * vec3(1.28, 1.32, 0.62);
        vec3 baseColor = mix(rootCol, tipCol, smoothstep(0.0, 0.92, vBladeH));

        // Stylized directional + sky wrap lighting + warm backlit translucency
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float backLight = pow(clamp(dot(viewDir, -uSunDir), 0.0, 1.0), 2.5);
        float shade = 0.72 + 0.32 * vBladeH + 0.14 * sin(vWorldPos.x * 0.09 + vWorldPos.z * 0.07);
        vec3 col = baseColor * shade + vec3(0.28, 0.34, 0.06) * backLight * vBladeH;

        // Subtle sunlit pool modulation
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, grassPositions.length);
  grassMesh.frustumCulled = false;
  grassMesh.name = 'stylizedGrass';

  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const normVec = new THREE.Vector3();
  const qTilt = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const deepMeadow = new THREE.Color(0x2d8a32);
  const lushMeadow = new THREE.Color(0x4cb038);
  const sunlitMeadow = new THREE.Color(0x78c93f);
  const cTmp = new THREE.Color();

  for (let i = 0; i < grassPositions.length; i++) {
    const g = grassPositions[i];
    const [nx, ny, nz] = terrainNormalAt(g.x, g.z);
    normVec.set(nx, ny, nz).lerp(up, 0.55).normalize();
    qTilt.setFromUnitVectors(up, normVec);
    qYaw.setFromAxisAngle(up, g.rot);
    dummy.quaternion.copy(qTilt).multiply(qYaw);
    dummy.position.set(g.x, g.y, g.z);
    dummy.scale.set(g.s * (0.9 + rng() * 0.25), g.s, g.s * (0.9 + rng() * 0.25));
    dummy.updateMatrix();
    grassMesh.setMatrixAt(i, dummy.matrix);

    if (g.tint < 0.5) cTmp.copy(deepMeadow).lerp(lushMeadow, g.tint * 2);
    else cTmp.copy(lushMeadow).lerp(sunlitMeadow, (g.tint - 0.5) * 2);
    grassMesh.setColorAt(i, cTmp);
  }
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  group.add(grassMesh);

  // -------------------------------------------------------------------------
  // 2) SWEEPING GOLDEN-YELLOW BUTTERCUP & LAVENDER WILDFLOWERS
  // -------------------------------------------------------------------------
  const makeFlowerLayer = (
    variant: 'yellow' | 'purple',
    maxCount: number,
    step: number,
    maskFn: (x: number, z: number) => number,
    palette: number[],
  ) => {
    const list: Array<{ x: number; y: number; z: number; s: number; rot: number; col: number }> =
      [];
    for (let gx = -half; gx <= half; gx += step) {
      for (let gz = -half; gz <= half; gz += step) {
        if (list.length >= maxCount) break;
        const x = gx + (rng() - 0.5) * step * 0.9;
        const z = gz + (rng() - 0.5) * step * 0.9;
        const m = maskFn(x, z);
        if (m < 0.16) continue;
        if (rng() > m * 1.35) continue;
        list.push({
          x,
          y: terrainHeightAt(x, z) - 0.01,
          z,
          s: (0.78 + rng() * 0.68) * (0.7 + m * 0.45),
          rot: rng() * Math.PI * 2,
          col: palette[Math.floor(rng() * palette.length)],
        });
      }
    }
    if (list.length === 0) return;

    const geo = createFlowerClumpGeometry(variant);
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime,
        uPlayerPos,
        uSunDir,
        uFogColor,
        uFogDensity,
      },
      vertexShader: /* glsl */ `
        attribute float aBladeH;
        attribute vec3 color;
        uniform float uTime;
        uniform vec3 uPlayerPos;
        varying vec3 vColor;
        varying float vFogDepth;
        varying float vH;

        void main() {
          #ifdef USE_INSTANCING_COLOR
            vColor = color * instanceColor;
          #else
            vColor = color;
          #endif
          vH = aBladeH;

          vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float wind = sin(uTime * 1.9 + instOrigin.x * 0.18 + instOrigin.z * 0.13) * 0.11;
          float sway = wind * aBladeH;

          vec2 toInst = instOrigin.xz - uPlayerPos.xz;
          float pDist = length(toInst);
          float push = (1.0 - smoothstep(0.4, 1.75, pDist)) * aBladeH * 0.36;
          vec2 pushDir = pDist > 0.01 ? (toInst / pDist) : vec2(1.0, 0.0);

          vec4 worldPos = instanceMatrix * vec4(position, 1.0);
          worldPos.x += sway + pushDir.x * push;
          worldPos.z += sway * 0.6 + pushDir.y * push;

          float camDist = distance(worldPos.xyz, cameraPosition);
          float fadeScale = 1.0 - smoothstep(58.0, 88.0, camDist);
          worldPos.y = mix(instOrigin.y - 0.02, worldPos.y, fadeScale);

          vec4 mvPosition = viewMatrix * worldPos;
          vFogDepth = -mvPosition.z;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        varying vec3 vColor;
        varying float vFogDepth;
        varying float vH;

        void main() {
          vec3 col = vColor * (0.85 + 0.25 * vH);
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    mesh.frustumCulled = false;
    mesh.name = variant === 'yellow' ? 'yellowWildflowers' : 'purpleWildflowers';
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const [nx, ny, nz] = terrainNormalAt(f.x, f.z);
      normVec.set(nx, ny, nz).lerp(up, 0.65).normalize();
      qTilt.setFromUnitVectors(up, normVec);
      qYaw.setFromAxisAngle(up, f.rot);
      dummy.quaternion.copy(qTilt).multiply(qYaw);
      dummy.position.set(f.x, f.y, f.z);
      dummy.scale.setScalar(f.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(f.col);
      mesh.setColorAt(i, cTmp);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  };

  makeFlowerLayer('yellow', 6800, 0.82, yellowFlowerMask, [0xffffff, 0xfff3c4, 0xffe48f, 0xfffbe0]);
  makeFlowerLayer('purple', 2000, 1.15, purpleFlowerMask, [0xffffff, 0xf2c6ff, 0xffd1e8, 0xd8b4ff]);

  // -------------------------------------------------------------------------
  // 3) LUSH LOW BUSHES & SHRUBS
  // -------------------------------------------------------------------------
  const bushList: Array<{ x: number; y: number; z: number; sx: number; sy: number; rot: number }> =
    [];
  for (let i = 0; i < 240; i++) {
    const x = (rng() - 0.5) * 140;
    const z = (rng() - 0.5) * 140;
    if (Math.hypot(x, z) < 10) continue;
    if (meadowGrassFactor(x, z) < 0.72) continue;
    const s = 0.75 + rng() * 0.95;
    bushList.push({
      x,
      y: terrainHeightAt(x, z) - 0.08,
      z,
      sx: s * (0.9 + rng() * 0.35),
      sy: s * (0.72 + rng() * 0.38),
      rot: rng() * Math.PI * 2,
    });
  }
  if (bushList.length > 0) {
    const bushGeo = createBushGeometry();
    const bushMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
    });
    const bushMesh = new THREE.InstancedMesh(bushGeo, bushMat, bushList.length);
    bushMesh.castShadow = true;
    bushMesh.receiveShadow = true;
    bushMesh.name = 'meadowBushes';
    const bPalette = [0xffffff, 0xd8f5b8, 0xb8ebae, 0xeef9c2];
    for (let i = 0; i < bushList.length; i++) {
      const b = bushList[i];
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.sx, b.sy, b.sx);
      dummy.updateMatrix();
      bushMesh.setMatrixAt(i, dummy.matrix);
      cTmp.setHex(bPalette[Math.floor(rng() * bPalette.length)]);
      bushMesh.setColorAt(i, cTmp);
    }
    bushMesh.instanceMatrix.needsUpdate = true;
    if (bushMesh.instanceColor) bushMesh.instanceColor.needsUpdate = true;
    group.add(bushMesh);
  }

  return {
    update(elapsed: number, playerPos: THREE.Vector3 | null) {
      uTime.value = elapsed;
      if (playerPos) uPlayerPos.value.copy(playerPos);
    },
  };
}
