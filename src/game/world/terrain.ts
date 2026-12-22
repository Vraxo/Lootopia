import * as THREE from 'three';
import type { Collider } from '../physics';
import {
  createRng,
  createTerrainGrid,
  fbm2D,
  getRoadSamples,
  POI_CENTERS,
  purpleFlowerMask,
  ROAD_WIDTH,
  roadDistance,
  snowFactor,
  TERRAIN_HALF_SIZE,
  terrainHeightAt,
  terrainNormalAt,
  trailDistance,
  yellowFlowerMask,
} from './terrainHeight';
import {
  createDirtAlbedoTexture,
  createGrassAlbedoTexture,
  createGrassNormalTexture,
  createRoadTexture,
  createRockTexture,
  createSnowTexture,
  createTrailTexture,
  createWoodTexture,
} from './textures';

export interface TerrainScene {
  update: (dt: number, elapsed: number) => void;
}

const SUN_POS = new THREE.Vector3(-32, 52, 25);
const SUN_DIR = SUN_POS.clone().normalize();

/**
 * Painterly Fortnite Chapter 4 sky dome with:
 * - Deep electric-azure zenith -> vivid cerulean mid-sky -> luminous cyan horizon
 * - Procedural animated multi-layer volumetric cumulus clouds (soft feathered edges,
 *   directional sun self-shadowing with warm golden-cream sunlit tops & cool blue undersides)
 * - High wispy cirrus streaks drifting with subtle parallax
 * - Glowing sun disc, warm Mie halo, and subtle horizon haze
 */
function buildSkyDome(group: THREE.Group): { update: (elapsed: number) => void } {
  const uTime = { value: 0 };
  const skyGeo = new THREE.SphereGeometry(480, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      uSunDir: { value: SUN_DIR },
      uTime,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      // Fast, artifact-free 2D hash & smooth value noise for painted clouds
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2D(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      // Rotated-octave FBM prevents grid/axis alignment artifacts in cloud silhouettes
      float fbm5(vec2 p) {
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 5; i++) {
          v += a * noise2D(p);
          p = rot * p * 2.06 + vec2(11.3, 7.1);
          a *= 0.5;
        }
        return v;
      }

      float fbm3(vec2 p) {
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        float v = 0.0;
        float a = 0.55;
        for (int i = 0; i < 3; i++) {
          v += a * noise2D(p);
          p = rot * p * 2.12 + vec2(5.7, 13.4);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.15, 1.0);
        vec3 cloudSunDir = normalize(vec3(-0.52, 0.42, 0.74));

        // Rich Fortnite Chapter 4 electric-azure sky gradient
        vec3 zenith   = vec3(0.06, 0.30, 0.78); // deep royal azure
        vec3 upperSky = vec3(0.11, 0.48, 0.90); // vibrant sapphire-blue
        vec3 midSky   = vec3(0.27, 0.68, 0.97); // bright cerulean
        vec3 horizon  = vec3(0.76, 0.93, 1.00); // luminous pale cyan horizon

        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.16, h));
        sky = mix(sky, upperSky, smoothstep(0.12, 0.46, h));
        sky = mix(sky, zenith, smoothstep(0.42, 0.92, h));

        // Subtle warm golden-white Mie scatter near the sun & warm horizon edge
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        float cloudSunAmt = max(dot(dir, cloudSunDir), 0.0);
        float horizonGlow = exp(-max(h, 0.0) * 8.5);
        sky += vec3(1.0, 0.85, 0.58) * pow(cloudSunAmt, 5.0) * 0.22 * (0.4 + 0.6 * horizonGlow);
        sky += vec3(1.0, 0.94, 0.78) * pow(sunAmt, 42.0) * 0.32;
        sky += vec3(1.0, 0.98, 0.88) * smoothstep(0.9968, 0.9992, sunAmt) * 0.95;

        // Soft glowing blue-cyan horizon atmospheric band
        float hazeBand = exp(-abs(h - 0.015) * 14.0);
        sky = mix(sky, vec3(0.80, 0.94, 1.00), hazeBand * 0.42);

        // --- Procedural volumetric billowing cumulus & high cirrus clouds ---
        if (dir.y > -0.02) {
          // Curved dome projection brings dramatic puffy cumulus clouds low toward the horizon
          vec2 domeUV = dir.xz / (max(dir.y, 0.0) + 0.22);
          float horizonFade = smoothstep(-0.01, 0.14, dir.y);
          float farFade = 1.0 - smoothstep(2.6, 5.8, length(domeUV));
          float cloudMask = horizonFade * farFade;

          // Layer 1: High wispy cirrus streaks drifting gently with parallax
          vec2 cirrusUV = domeUV * 0.58 + vec2(uTime * 0.0045, -uTime * 0.0022);
          float cirrusNoise = fbm3(cirrusUV * vec2(1.0, 2.2) + vec2(3.1, -8.4));
          float cirrus = smoothstep(0.56, 0.84, cirrusNoise) * 0.28 * cloudMask;
          vec3 cirrusCol = mix(vec3(0.88, 0.94, 1.0), vec3(1.0, 0.95, 0.88), pow(cloudSunAmt, 2.0) * 0.65);
          sky = mix(sky, cirrusCol, cirrus);

          // Layer 2: Dramatic billowing painterly cumulus banks with sun self-shadowing
          vec2 drift = vec2(uTime * 0.009, uTime * 0.003);
          vec2 cUV = domeUV * 0.68 + drift;
          // Domain warp slightly for organic cauliflower puffs instead of flat blobs
          vec2 warp = vec2(fbm3(cUV * 0.9 + 1.7), fbm3(cUV * 0.9 + 9.2)) - 0.5;
          float densityBase = fbm5(cUV + warp * 0.42);

          // Offset sample toward the sun direction to carve sunlit crests & shadowed undersides
          vec2 sunStep = normalize(cloudSunDir.xz + vec2(0.001, 0.001)) * 0.16;
          float densitySun = fbm5(cUV + warp * 0.42 + sunStep);

          // Crisp fluffy cumulus coverage threshold (leaving rich expanses of deep blue sky!)
          float cumulus = smoothstep(0.47, 0.72, densityBase);
          float puffEdge = smoothstep(0.47, 0.60, densityBase);

          // Compute directional thickness / lighting across each cloud bank
          float lightDelta = clamp((densityBase - densitySun) * 2.8 + 0.52, 0.0, 1.0);
          float heightLight = smoothstep(0.04, 0.36, dir.y);
          float sunlit = clamp(lightDelta * 0.72 + heightLight * 0.28 + pow(cloudSunAmt, 2.5) * 0.25, 0.0, 1.0);

          // Warm cream/peach sunlit rim & bright white tops over cool periwinkle-blue bellies
          vec3 cloudShadow = vec3(0.46, 0.67, 0.90);
          vec3 cloudMid    = vec3(0.84, 0.92, 0.99);
          vec3 cloudBright = vec3(1.00, 0.98, 0.93);
          vec3 cloudWarm   = vec3(1.00, 0.84, 0.62);

          vec3 cloudCol = mix(cloudShadow, cloudMid, smoothstep(0.15, 0.62, sunlit));
          cloudCol = mix(cloudCol, cloudBright, smoothstep(0.55, 0.92, sunlit));
          // Golden-peach sunlit rim echoing Chapter 4 late-afternoon sky warmth
          float rimGlow = (1.0 - smoothstep(0.50, 0.76, densityBase)) * smoothstep(0.46, 0.56, densityBase);
          float warmFactor = clamp(pow(cloudSunAmt, 1.8) * 0.85 + (1.0 - heightLight) * 0.45, 0.0, 1.0);
          cloudCol = mix(cloudCol, cloudWarm, rimGlow * warmFactor * 0.82);

          // Forward-scatter silver lining right near the sun
          cloudCol += vec3(1.0, 0.92, 0.76) * pow(cloudSunAmt, 6.0) * (1.0 - cumulus * 0.6) * puffEdge * 0.45;

          float alpha = clamp(cumulus * 0.95 * cloudMask, 0.0, 1.0);
          // Feather distant low horizon clouds gently into atmospheric haze
          cloudCol = mix(vec3(0.80, 0.93, 1.00), cloudCol, smoothstep(0.02, 0.20, dir.y));
          sky = mix(sky, cloudCol, alpha);
        }

        // Below horizon smoothly matches bright coastal ocean sky reflection
        if (dir.y < 0.0) {
          vec3 lowCol = vec3(0.60, 0.84, 0.96);
          sky = mix(sky, lowCol, smoothstep(0.0, -0.18, dir.y));
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.position.y = -12;
  sky.name = 'skyDome';
  group.add(sky);
  return {
    update(elapsed: number) {
      uTime.value = elapsed;
    },
  };
}

/** Builds the scenic curving asphalt loop road hugging the terrain surface. */
function buildScenicRoad(group: THREE.Group) {
  const samples = getRoadSamples(240);
  const count = samples.length;
  const halfW = ROAD_WIDTH * 0.68; // includes gravel/dirt shoulder feathers
  const positions = new Float32Array((count + 1) * 2 * 3);
  const uvs = new Float32Array((count + 1) * 2 * 2);
  const indices: number[] = [];

  let arcLen = 0;
  for (let i = 0; i <= count; i++) {
    const idx = i % count;
    const prev = samples[(idx - 1 + count) % count];
    const curr = samples[idx];
    const next = samples[(idx + 1) % count];
    if (i > 0) arcLen += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);

    const tx = next[0] - prev[0];
    const tz = next[1] - prev[1];
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = -tz / tLen;
    const nz = tx / tLen;

    const lx = curr[0] - nx * halfW;
    const lz = curr[1] - nz * halfW;
    const rx = curr[0] + nx * halfW;
    const rz = curr[1] + nz * halfW;
    const ly = terrainHeightAt(lx, lz) + 0.055;
    const ry = terrainHeightAt(rx, rz) + 0.055;

    const vOff = i * 2 * 3;
    positions[vOff] = lx;
    positions[vOff + 1] = ly;
    positions[vOff + 2] = lz;
    positions[vOff + 3] = rx;
    positions[vOff + 4] = ry;
    positions[vOff + 5] = rz;

    const uOff = i * 2 * 2;
    const vCoord = arcLen / 10.5;
    uvs[uOff] = 0;
    uvs[uOff + 1] = vCoord;
    uvs[uOff + 2] = 1;
    uvs[uOff + 3] = vCoord;

    if (i < count) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const roadTex = createRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    transparent: true,
    depthWrite: true,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const roadMesh = new THREE.Mesh(geo, roadMat);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'scenicRoad';
  group.add(roadMesh);
}

/** Builds smooth terrain-hugging wooden post-and-rail split fences along outer road curves. */
function buildRoadFences(group: THREE.Group, colliders: Collider[]) {
  const samples = getRoadSamples(240);
  const count = samples.length;
  const woodTex = createWoodTexture();
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    color: 0xd0a980,
    roughness: 0.92,
  });

  const posts: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  const rails: Array<{
    x: number;
    y: number;
    z: number;
    len: number;
    yaw: number;
    pitch: number;
  }> = [];

  // Place charming fence runs intermittently along scenic road sections
  const runs: Array<[number, number, number]> = [
    [12, 34, 1],
    [52, 74, 1],
    [98, 122, 1],
    [142, 166, 1],
    [188, 214, 1],
  ];
  const offset = ROAD_WIDTH * 0.72;
  const stepIdx = 4;

  for (const [startI, endI, side] of runs) {
    let prevPt: THREE.Vector3 | null = null;
    for (let i = startI; i <= endI; i += stepIdx) {
      const idx = i % count;
      const prev = samples[(idx - 1 + count) % count];
      const curr = samples[idx];
      const next = samples[(idx + 1) % count];
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const tLen = Math.hypot(tx, tz) || 1;
      const nx = -tz / tLen;
      const nz = tx / tLen;
      const fx = curr[0] + nx * offset * side;
      const fz = curr[1] + nz * offset * side;

      // Skip posts that clip trails, POIs, or snow pond
      if (trailDistance(fx, fz) < 2.2) {
        prevPt = null;
        continue;
      }
      if (snowFactor(fx, fz) > 0.3) {
        prevPt = null;
        continue;
      }
      const fy = terrainHeightAt(fx, fz);
      const yaw = Math.atan2(tx, tz);
      posts.push({ x: fx, y: fy, z: fz, yaw });

      const curPt = new THREE.Vector3(fx, fy, fz);
      if (prevPt) {
        const dx = curPt.x - prevPt.x;
        const dy = curPt.y - prevPt.y;
        const dz = curPt.z - prevPt.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 0.5 && segLen < 6.5) {
          const midX = (curPt.x + prevPt.x) * 0.5;
          const midY = (curPt.y + prevPt.y) * 0.5;
          const midZ = (curPt.z + prevPt.z) * 0.5;
          const segYaw = Math.atan2(dx, dz);
          const pitch = -Math.atan2(dy, segLen);
          rails.push({ x: midX, y: midY + 0.42, z: midZ, len: segLen + 0.14, yaw: segYaw, pitch });
          rails.push({ x: midX, y: midY + 0.86, z: midZ, len: segLen + 0.14, yaw: segYaw, pitch });
          colliders.push({
            kind: 'box',
            x: midX,
            z: midZ,
            halfX: 0.14,
            halfZ: segLen * 0.5,
            yaw: segYaw,
            minY: midY - 0.1,
            maxY: midY + 1.05,
          });
        }
      }
      prevPt = curPt;
    }
  }

  const dummy = new THREE.Object3D();
  if (posts.length > 0) {
    const postGeo = new THREE.BoxGeometry(0.16, 1.18, 0.16);
    const postInst = new THREE.InstancedMesh(postGeo, woodMat, posts.length);
    postInst.castShadow = true;
    postInst.receiveShadow = true;
    postInst.name = 'fencePosts';
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      dummy.position.set(p.x, p.y + 0.52, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(i, dummy.matrix);
    }
    postInst.instanceMatrix.needsUpdate = true;
    group.add(postInst);
  }

  if (rails.length > 0) {
    const railGeo = new THREE.BoxGeometry(0.08, 0.12, 1.0);
    const railInst = new THREE.InstancedMesh(railGeo, woodMat, rails.length);
    railInst.castShadow = true;
    railInst.receiveShadow = true;
    railInst.name = 'fenceRails';
    for (let i = 0; i < rails.length; i++) {
      const r = rails[i];
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(r.pitch, r.yaw, 0, 'YXZ');
      dummy.scale.set(1, 1, r.len);
      dummy.updateMatrix();
      railInst.setMatrixAt(i, dummy.matrix);
    }
    railInst.instanceMatrix.needsUpdate = true;
    group.add(railInst);
  }
}

/** Smooth terrain-hugging feathered dirt trails from center to each POI. */
function buildDirtTrails(group: THREE.Group) {
  const trailTex = createTrailTexture();
  const trailMat = new THREE.MeshStandardMaterial({
    map: trailTex,
    transparent: true,
    depthWrite: false,
    roughness: 0.96,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const halfW = 1.65;
  for (const [px, pz] of POI_CENTERS) {
    const segs = 28;
    const len = Math.hypot(px, pz);
    const dx = px / len;
    const dz = pz / len;
    const nx = -dz;
    const nz = dx;

    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    // Stop slightly before POI pad edge for seamless blending
    const endDist = Math.max(4, len - 11.2);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const dist = t * endDist;
      const cx = dx * dist;
      const cz = dz * dist;
      const lx = cx - nx * halfW;
      const lz = cz - nz * halfW;
      const rx = cx + nx * halfW;
      const rz = cz + nz * halfW;
      const vOff = i * 6;
      positions[vOff] = lx;
      positions[vOff + 1] = terrainHeightAt(lx, lz) + 0.036;
      positions[vOff + 2] = lz;
      positions[vOff + 3] = rx;
      positions[vOff + 4] = terrainHeightAt(rx, rz) + 0.036;
      positions[vOff + 5] = rz;
      const uOff = i * 4;
      uvs[uOff] = 0;
      uvs[uOff + 1] = dist / 5.5;
      uvs[uOff + 2] = 1;
      uvs[uOff + 3] = dist / 5.5;

      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, trailMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

/** Lights, sky, multi-layer painterly terrain, scenic roads, fences, and cliffs. */
export function buildTerrain(group: THREE.Group, colliders: Collider[]): TerrainScene {
  // Vibrant Chapter 4 daylight rig: warm golden sun + cool sky hemisphere bounce
  group.add(new THREE.HemisphereLight(0xaee0ff, 0x4f913a, 1.55));
  const sun = new THREE.DirectionalLight(0xfff0cc, 3.35);
  sun.position.copy(SUN_POS);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -88;
  sun.shadow.camera.right = 88;
  sun.shadow.camera.top = 88;
  sun.shadow.camera.bottom = -88;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 180;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  group.add(sun);

  // Subtle cool sky rim fill from the opposite side to keep shadowed foliage vibrant
  const rim = new THREE.DirectionalLight(0x88caff, 0.55);
  rim.position.set(36, 28, -34);
  group.add(rim);

  const sky = buildSkyDome(group);

  // -------------------------------------------------------------------------
  // MULTI-LAYER PAINTERLY TERRAIN MESH (exact shared grid for physics!)
  // -------------------------------------------------------------------------
  const { positions, indices } = createTerrainGrid();
  const vertexCount = positions.length / 3;
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(positions.length);

  // Macro splat colors blending across the island:
  // Lush emerald base, sunlit lime hilltops, subtle buttercup/lavender meadow blush,
  // warm packed dirt shoulder along roads/trails, and crisp snow at Frosty Peaks.
  const deepGrass = new THREE.Color(0x2d8a32);
  const lushGrass = new THREE.Color(0x4db53b);
  const sunlitGrass = new THREE.Color(0x88d642);
  const yellowBlush = new THREE.Color(0xf6df46);
  const purpleBlush = new THREE.Color(0xc88ae6);
  const dirtEdge = new THREE.Color(0xc3a06e);
  const snowCol = new THREE.Color(0xeef6fc);
  const cliffTint = new THREE.Color(0x9b9585);
  const color = new THREE.Color();
  const splat = new Float32Array(vertexCount * 4); // x=yellow, y=purple, z=dirt, w=snow

  for (let i = 0; i < vertexCount; i++) {
    const px = positions[i * 3];
    const py = positions[i * 3 + 1];
    const pz = positions[i * 3 + 2];

    // World-space UV tiling so painted grass strokes stay crisp everywhere
    uvs[i * 2] = (px + TERRAIN_HALF_SIZE) / 8.0;
    uvs[i * 2 + 1] = (pz + TERRAIN_HALF_SIZE) / 8.0;

    const macro = fbm2D(px * 0.042 + 4.1, pz * 0.042 - 7.3, 3);
    const elevT = Math.max(0, Math.min(1, py / 2.2));
    if (macro < 0.5) color.copy(deepGrass).lerp(lushGrass, macro * 2);
    else color.copy(lushGrass).lerp(sunlitGrass, (macro - 0.5) * 2 * (0.45 + 0.55 * elevT));

    // Distant-visible wildflower meadow color sweeps (matches the golden patches!)
    const yf = yellowFlowerMask(px, pz);
    const pf = purpleFlowerMask(px, pz);

    // Warm packed soil shoulder along roads & radial trails
    const rd = roadDistance(px, pz);
    const roadShoulder = Math.max(0, Math.min(1, 1 - (rd - ROAD_WIDTH * 0.42) / 2.2));
    const td = trailDistance(px, pz);
    const trailShoulder = Math.max(0, Math.min(1, 1 - (td - 0.9) / 1.8));
    const dirtW = Math.max(roadShoulder * 0.85, trailShoulder * 0.72);

    // Slight rocky cliff fade on outer perimeter edge
    const edgeDist = Math.hypot(px, pz);
    if (edgeDist > 75) {
      const cliffT = Math.max(0, Math.min(1, (edgeDist - 75) / 14));
      color.lerp(cliffTint, cliffT * 0.65);
    }

    // Crisp smooth snow biome transition at Frosty Peaks
    const sf = snowFactor(px, pz);

    // Store true biome blend weights separately so texture detail NEVER multiplies dark×dark
    splat[i * 4] = yf;
    splat[i * 4 + 1] = pf;
    splat[i * 4 + 2] = dirtW;
    splat[i * 4 + 3] = sf;

    if (yf > 0.02) color.lerp(yellowBlush, yf * 0.08);
    if (pf > 0.02) color.lerp(purpleBlush, pf * 0.06);
    if (dirtW > 0.02) color.lerp(dirtEdge, dirtW * 0.25);
    if (sf > 0.01) color.lerp(snowCol, sf * 0.15);

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  // Build vertex normals from central terrain differences for silky-smooth hills
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < vertexCount; i++) {
    const px = positions[i * 3];
    const pz = positions[i * 3 + 2];
    const [nx, ny, nz] = terrainNormalAt(px, pz);
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
  }

  const terrainGeometry = new THREE.BufferGeometry();
  terrainGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  terrainGeometry.setAttribute('aTint', new THREE.BufferAttribute(colors, 3));
  terrainGeometry.setAttribute('aSplat', new THREE.BufferAttribute(splat, 4));
  terrainGeometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  terrainGeometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const grassAlbedo = createGrassAlbedoTexture();
  const grassNormal = createGrassNormalTexture();
  const dirtAlbedo = createDirtAlbedoTexture();
  const snowAlbedo = createSnowTexture();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassAlbedo,
    normalMap: grassNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.92,
    metalness: 0.0,
  });

  // True multi-layer painterly splatting inside Three.js PBR shader:
  // Preserves vibrant sunlit lime/emerald meadow, golden buttercup carpets,
  // lavender wildflowers, packed ochre dirt shoulders, rocky rim, and powdery snow.
  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDirtMap = { value: dirtAlbedo };
    shader.uniforms.uSnowMap = { value: snowAlbedo };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aSplat;
         attribute vec3 aTint;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainTint;
         varying vec4 vTerrainSplat;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainTint = aTint;
         vTerrainSplat = aSplat;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDirtMap;
         uniform sampler2D uSnowMap;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainTint;
         varying vec4 vTerrainSplat;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec2 wUv = vTerrainWorldPos.xz * 0.14;
         vec4 snowSample = texture2D(uSnowMap, wUv * 0.72);
         vec4 dirtSample = texture2D(uDirtMap, wUv * 1.15);

         // Keep painterly blade detail from grass texture without crushing luminance (no green x green darkening!)
         float grassLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
         float bladeDetail = clamp(0.68 + grassLum * 1.45, 0.65, 1.38);
         vec3 meadowCol = vTerrainTint * bladeDetail;

         // Distant-visible sweeping buttercup-yellow & lavender wildflower carpets
         float yellowW = clamp(vTerrainSplat.x * 0.55, 0.0, 0.65);
         float purpleW = clamp(vTerrainSplat.y * 0.38, 0.0, 0.45);
         meadowCol = mix(meadowCol, vec3(0.92, 0.72, 0.05) * (0.78 + 0.35 * bladeDetail), yellowW);
         meadowCol = mix(meadowCol, vec3(0.55, 0.24, 0.70) * (0.82 + 0.28 * bladeDetail), purpleW);

         // Warm packed dirt along road & trail shoulders
         meadowCol = mix(meadowCol, dirtSample.rgb * 1.05, clamp(vTerrainSplat.z, 0.0, 1.0));

         // Outer rocky rim fade
         float rimW = smoothstep(74.0, 89.0, length(vTerrainWorldPos.xz));
         meadowCol = mix(meadowCol, dirtSample.rgb * 0.88, rimW * 0.68);

         // Crisp powdery snow biome around Frosty Peaks
         diffuseColor.rgb = mix(meadowCol, snowSample.rgb * 1.06, clamp(vTerrainSplat.w, 0.0, 1.0));`,
      );
  };

  const ground = new THREE.Mesh(terrainGeometry, terrainMat);
  ground.receiveShadow = true;
  ground.name = 'terrain';
  group.add(ground);

  // Scenic curving asphalt road, wooden post-and-rail fences, and radial dirt trails
  buildDirtTrails(group);
  buildScenicRoad(group);
  buildRoadFences(group, colliders);

  // -------------------------------------------------------------------------
  // LOW SCULPTED COASTAL BLUFFS WITH OPEN SKY & OCEAN VISTAS
  // -------------------------------------------------------------------------
  const rockTex = createRockTexture();
  const rng = createRng(4419);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = 82 + rng() * 8;
    const h = 3.8 + rng() * 5.0;
    // Leave wide scenic coastal gaps along the cardinal axes (+Z spawn vista, -Z, ±X)
    const isVistaGap = i % 3 === 1 || Math.abs(Math.sin(a)) < 0.28 || Math.abs(Math.cos(a)) < 0.28;
    if (isVistaGap) continue;
    const cliffGeo = new THREE.DodecahedronGeometry(10, 1);
    const cp = cliffGeo.getAttribute('position') as THREE.BufferAttribute;
    cliffGeo.computeVertexNormals();
    const cn = cliffGeo.getAttribute('normal') as THREE.BufferAttribute;
    const cCols = new Float32Array(cp.count * 3);
    const baseRock = new THREE.Color(i % 3 === 0 ? 0x9b8c76 : 0x827d73);
    const capMoss = new THREE.Color(0x5ea13e);
    const cTmp = new THREE.Color();
    for (let v = 0; v < cp.count; v++) {
      const ny = cn.getY(v);
      cTmp.copy(baseRock).lerp(capMoss, Math.max(0, Math.min(1, (ny - 0.58) / 0.25)) * 0.8);
      cCols[v * 3] = cTmp.r;
      cCols[v * 3 + 1] = cTmp.g;
      cCols[v * 3 + 2] = cTmp.b;
    }
    cliffGeo.setAttribute('color', new THREE.BufferAttribute(cCols, 3));

    const rock = new THREE.Mesh(
      cliffGeo,
      new THREE.MeshStandardMaterial({
        map: rockTex,
        vertexColors: true,
        roughness: 0.96,
      }),
    );
    const sx = 0.85 + rng() * 0.65;
    const sz = 0.9 + rng() * 0.85;
    rock.scale.set(sx, h / 10, sz);
    rock.position.set(Math.cos(a) * r, h * 0.42, Math.sin(a) * r);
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

  return {
    update(_dt: number, elapsed: number) {
      sky.update(elapsed);
    },
  };
}

/** Distant shimmering sea, shallow turquoise coastal ring, rolling hills, and storm ring. */
export function buildBackdrop(group: THREE.Group) {
  const rng = createRng(9102);

  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({
      color: 0x1ea0cf,
      roughness: 0.18,
      metalness: 0.12,
    }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -4.2;
  group.add(sea);

  // Shallow luminous turquoise water ring framing the island shoreline
  const shallows = new THREE.Mesh(
    new THREE.RingGeometry(82, 114, 64),
    new THREE.MeshBasicMaterial({
      color: 0x4fd1e8,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
  );
  shallows.rotation.x = -Math.PI / 2;
  shallows.position.y = -4.08;
  group.add(shallows);

  // Distant gentle horizon hills (kept low so the wide azure sky & clouds dominate the frame)
  const hillGeo = new THREE.SphereGeometry(1, 14, 10);
  const hillMat1 = new THREE.MeshStandardMaterial({ color: 0x5aa674, roughness: 0.96 });
  const hillMat2 = new THREE.MeshStandardMaterial({ color: 0x6ab39b, roughness: 0.98 });
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + (rng() - 0.5) * 0.16;
    const dist = 195 + (i % 2) * 38 + rng() * 20;
    const hill = new THREE.Mesh(hillGeo, i % 2 === 0 ? hillMat1 : hillMat2);
    const rx = 24 + rng() * 18;
    const ry = 10 + rng() * 7;
    const rz = 20 + rng() * 16;
    hill.scale.set(rx, ry, rz);
    hill.position.set(Math.cos(a) * dist, -6 + ry * 0.25, Math.sin(a) * dist);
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
