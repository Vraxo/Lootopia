import * as THREE from 'three';
import { STORM_START_RADIUS } from '../stormRules';
import { stormUniforms } from './surface/stormFog';
import { createRng, smoothstep, walkHeightAt } from './terrainHeight';

const COLUMNS = 288;
const WALL_HEIGHT = 92;
const NOISE_SIZE = 256;
const RAIN_DROPS = 3600;
const RAIN_BOX = 26;

/**
 * Tileable storm clouds: billow density, the same billows lit as relief from above, soft
 * wind-drawn streaks and a slow large-scale mass.
 */
function createStormNoise() {
  const rng = createRng(90417);
  const lattice = new Float32Array(64 * 64).map(() => rng());
  const wrap = (v: number, period: number) => ((v % period) + period) % period;
  const cell = (i: number, j: number, px: number, py: number, salt: number) =>
    lattice[((wrap(j, py) * 7 + salt * 13) % 64) * 64 + ((wrap(i, px) + salt * 29) % 64)];
  const noise = (x: number, y: number, px: number, py: number, salt: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const top = cell(ix, iy, px, py, salt) * (1 - ux) + cell(ix + 1, iy, px, py, salt) * ux;
    const bottom =
      cell(ix, iy + 1, px, py, salt) * (1 - ux) + cell(ix + 1, iy + 1, px, py, salt) * ux;
    return top * (1 - uy) + bottom * uy;
  };
  const fbm = (u: number, v: number, px: number, py: number, octaves: number, salt: number) => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const k = 1 << o;
      sum += amp * noise(u * px * k, v * py * k, px * k, py * k, salt + o);
      norm += amp;
      amp *= 0.52;
    }
    return sum / norm;
  };
  /** Rounded bumps with creases between them: one jittered dome per cell. */
  const puffs = (u: number, v: number, period: number, salt: number) => {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let best = 2;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const dx = ix + i + cell(ix + i, iy + j, period, period, salt) - x;
        const dy = iy + j + cell(ix + i, iy + j, period, period, salt + 5) - y;
        best = Math.min(best, dx * dx + dy * dy);
      }
    }
    return 1 - Math.min(1, best);
  };

  const N = NOISE_SIZE;
  const density = new Float32Array(N * N);
  const warped = new Float32Array(N * N * 2);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const v = y / N;
      // Warping the domain by its own noise is what curls the billows over
      const wu = u + (fbm(u, v, 4, 4, 2, 3) - 0.5) * 0.12;
      const wv = v + (fbm(u, v, 4, 4, 2, 11) - 0.5) * 0.12;
      const at = y * N + x;
      warped[at * 2] = wu;
      warped[at * 2 + 1] = wv;
      const heap =
        puffs(wu, wv, 4, 2) * 0.56 + puffs(wu, wv, 9, 9) * 0.31 + puffs(wu, wv, 18, 17) * 0.13;
      density[at] = heap * 0.76 + fbm(wu, wv, 2, 3, 3, 21) * 0.5;
    }
  }
  const data = new Uint8Array(N * N * 4);
  const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  const sample = (x: number, y: number) => density[wrap(y, N) * N + wrap(x, N)];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const at = y * N + x;
      // Slope at two sizes: whole billows, and the lumps on them
      const dx =
        (sample(x + 9, y) - sample(x - 9, y)) * 1.5 + (sample(x + 3, y) - sample(x - 3, y)) * 1.3;
      const dy =
        (sample(x, y + 9) - sample(x, y - 9)) * 1.5 + (sample(x, y + 3) - sample(x, y - 3)) * 1.3;
      const relief = (0.36 - dx * 0.42 - dy * 0.95) / Math.hypot(dx, dy, 0.8);
      let around = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        around += sample(x + Math.round(Math.cos(a) * 12), y + Math.round(Math.sin(a) * 12)) / 8;
      }
      const crease = Math.max(0, around - density[at]) * 1.5;
      const u = warped[at * 2];
      const v = warped[at * 2 + 1];
      const streak = fbm(u, v, 2, 9, 3, 31);
      data[at * 4] = byte((density[at] - 0.46) * 1.45);
      data[at * 4 + 1] = byte(0.1 + relief * 0.82 - crease);
      data[at * 4 + 2] = byte((streak - 0.42) * 2.9);
      data[at * 4 + 3] = byte((fbm(u, v, 2, 3, 3, 51) - 0.2) * 1.7);
    }
  }
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Unit cylinder: position = (cos, 0 or 1 up, sin); aGround follows the terrain per column. */
function createWallGeometry() {
  const position = new Float32Array((COLUMNS + 1) * 2 * 3);
  const turn = new Float32Array((COLUMNS + 1) * 2);
  const ground = new Float32Array((COLUMNS + 1) * 2);
  const index: number[] = [];
  for (let i = 0; i <= COLUMNS; i++) {
    const a = (i / COLUMNS) * Math.PI * 2;
    for (let k = 0; k < 2; k++) {
      position.set([Math.cos(a), k, Math.sin(a)], (i * 2 + k) * 3);
      turn[i * 2 + k] = i / COLUMNS;
    }
    if (i < COLUMNS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aTurn', new THREE.BufferAttribute(turn, 1));
  geometry.setAttribute(
    'aGround',
    new THREE.BufferAttribute(ground, 1).setUsage(THREE.DynamicDrawUsage),
  );
  geometry.setIndex(index);
  return geometry;
}

const WALL_VERTEX = /* glsl */ `
  attribute float aTurn;
  attribute float aGround;
  uniform vec4 uStorm;
  varying vec3 vWorld;
  varying float vTurn;
  varying float vGround;
  void main() {
    vWorld = vec3(position.x * uStorm.x, mix(aGround - 1.5, ${WALL_HEIGHT.toFixed(1)}, position.y), position.z * uStorm.x);
    vTurn = aTurn;
    vGround = aGround;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const WALL_FRAGMENT = /* glsl */ `
  uniform vec4 uStorm;
  uniform vec3 uStormColor;
  uniform vec3 uSunDir;
  uniform sampler2D uNoise;
  uniform vec4 uFlash;
  varying vec3 vWorld;
  varying float vTurn;
  varying float vGround;

  void main() {
    float radius = uStorm.x;
    float time = uStorm.w;
    vec3 toWall = vWorld - cameraPosition;
    float range = length(toWall);
    vec3 dir = toWall / range;
    vec2 normal = normalize(vWorld.xz);
    // Always step away from the eye, whichever side it is seen from.
    float facing = dot(dir.xz, normal);
    float side = facing < 0.0 ? -1.0 : 1.0;
    float stepScale = 1.0 / max(abs(facing), 0.22);
    float above = vWorld.y - vGround;

    // The pattern tightens with the ring so clouds keep their proportions as the eye closes.
    // Every horizontal offset adds up to whole tiles over a full turn, so there is no seam.
    float rise = vWorld.y / pow(radius / 56.0, 0.7);
    vec4 mass = texture2D(uNoise, vec2(vTurn * 3.0 + time * 0.0032, rise / 120.0 - time * 0.002));
    vec3 color = vec3(0.0);
    float clear = 1.0;

    // Wind-drawn veils racing round the eye in front of the cloud
    float haste = vTurn * 5.0 + time * 0.038;
    vec4 gust = texture2D(uNoise, vec2(haste, rise / 58.0 + vTurn * 2.0 - time * 0.008));
    vec4 fine = texture2D(uNoise, vec2(haste * 3.0, rise / 21.0 + vTurn * 6.0 + gust.a * 0.35));
    float sheetTop = 1.0 - smoothstep(12.0, 60.0, vWorld.y + (mass.a - 0.5) * 40.0);
    float strand = gust.b * (0.3 + 0.7 * fine.b) * sheetTop;
    float a0 = strand * 0.42;
    color += a0 * mix(vec3(0.20, 0.16, 0.66), vec3(0.62, 0.55, 1.35), strand);
    clear *= 1.0 - a0;

    // Thunderheads circling behind them, each bank slower and deeper than the last
    for (int i = 0; i < 3; i++) {
      float f = float(i);
      vec3 q = vWorld + dir * (side * stepScale * (0.8 + f * 2.6 + f * f * 1.4));
      float bend = atan(vWorld.x * q.z - vWorld.z * q.x, dot(vWorld.xz, q.xz)) / 6.2831853;
      float turn = (vTurn + bend) * 5.0 + time * (0.021 - f * 0.005);
      vec2 uv = vec2(turn, rise / 60.0 + (q.y - vWorld.y) / 60.0 + (vTurn + bend) + f * 0.37);
      vec4 cloud = texture2D(uNoise, uv);
      vec4 tuft = texture2D(uNoise, uv * 3.0 + vec2(f * 0.4, time * 0.004));
      // Towers of uneven height: solid at the foot, torn open towards the top
      float height = q.y + (mass.a - 0.5) * 38.0 - f * 7.0;
      float cut = 0.06 + 0.86 * smoothstep(6.0, 64.0, height);
      float body = cloud.r * 0.82 + tuft.r * 0.24 - 0.04;
      float dense = smoothstep(cut, cut + 0.24, body);
      // Edges that let the sky through glow, deep cloud holds its own shade
      float lit = clamp(cloud.g * 0.92 + (tuft.g - 0.45) * 0.42, 0.0, 1.0);
      vec3 bank = mix(vec3(0.030, 0.024, 0.125), vec3(0.150, 0.115, 0.470), smoothstep(0.10, 0.48, lit));
      bank = mix(bank, vec3(0.62, 0.55, 1.12), smoothstep(0.40, 0.86, lit));
      bank *= (1.0 - f * 0.18) * mix(0.72, 1.18, smoothstep(0.0, 46.0, q.y));
      float alpha = dense * (0.70 - f * 0.05);
      color += clear * alpha * bank;
      clear *= 1.0 - alpha;
    }

    // Thin film that keeps the boundary readable where the cloud opens up
    float film = 0.13 * (1.0 - smoothstep(16.0, 66.0, vWorld.y + (mass.r - 0.5) * 34.0));
    color += clear * film * vec3(0.13, 0.11, 0.50);
    clear *= 1.0 - film;

    // Mist boiling along the foot of the wall, brightest on the line itself
    vec4 low = texture2D(uNoise, vec2(vTurn * 26.0 + time * 0.06, above / 6.0 - time * 0.07));
    float mist = clamp(exp(-max(above, 0.0) * 0.85) * (0.2 + low.r) + exp(-abs(above) * 5.0) * 0.4, 0.0, 0.9);
    color = mix(color, vec3(0.34, 0.28, 1.05) * (0.45 + low.g * 0.9), mist * 0.8);
    clear *= 1.0 - mist * 0.8;

    // Sunlit side of the ring reads warmer and brighter than the side against the light
    float sun = dot(normal * -side, uSunDir.xz) * 0.5 + 0.5;
    color *= mix(vec3(0.80, 0.84, 1.0), vec3(1.24, 1.12, 1.06), sun);

    // Lightning buried in the cloud, with a bolt down its middle
    if (uFlash.w > 0.0) {
      float arc = (fract(vTurn - uFlash.x + 0.5) - 0.5) * 6.2831853 * radius;
      vec2 away = vec2(arc, vWorld.y - uFlash.y);
      float jag = (texture2D(uNoise, vec2(uFlash.z, vWorld.y / 70.0)).a - 0.5) * 15.0
                + (texture2D(uNoise, vec2(uFlash.z + 0.37, vWorld.y / 19.0)).b - 0.5) * 2.6;
      float bolt = exp(-abs(arc - jag) * 5.0) * smoothstep(56.0, 40.0, vWorld.y);
      float glow = exp(-dot(away, away) / 420.0) * (0.35 + mass.r);
      color += vec3(0.62, 0.66, 1.45) * uFlash.w * (glow * 0.75 + bolt * 2.4);
      clear *= 1.0 - clamp(uFlash.w * bolt * 0.8, 0.0, 0.8);
    }

    // Thin out right at the camera so crossing the wall never blanks the screen
    float presence = mix(0.35, 1.0, smoothstep(0.3, 5.0, range));
    // and let the murk take the ring's outline when it is seen from out in the storm
    if (dot(cameraPosition.xz, cameraPosition.xz) > radius * radius) {
      presence *= smoothstep(0.02, 0.6, abs(facing));
      float murk = uStorm.z * (1.0 - exp(-range * uStorm.y));
      color = mix(color, uStormColor * (1.0 - clear), murk);
    }
    gl_FragColor = vec4(color, 1.0 - clear) * presence;
  }
`;

const RAIN_VERTEX = /* glsl */ `
  attribute vec4 aDrop;
  uniform vec4 uStorm;
  varying float vFade;
  void main() {
    float box = ${RAIN_BOX.toFixed(1)};
    vec3 fall = vec3(-7.0, -31.0 - aDrop.w * 9.0, 3.5);
    vec3 at = aDrop.xyz * box + fall * uStorm.w;
    at = mod(at - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
    float reach = length(at - cameraPosition);
    // Drops exist only outside the eye
    vFade = smoothstep(uStorm.x + 0.2, uStorm.x + 2.5, length(at.xz)) * (1.0 - smoothstep(8.0, 13.0, reach)) * smoothstep(0.6, 2.2, reach);
    at += fall * position.y * 0.017;
    gl_Position = vFade > 0.0 ? projectionMatrix * viewMatrix * vec4(at, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

function createRain() {
  const rng = createRng(5511);
  const drops = new Float32Array(RAIN_DROPS * 2 * 4);
  const position = new Float32Array(RAIN_DROPS * 2 * 3);
  for (let i = 0; i < RAIN_DROPS; i++) {
    const drop = [rng(), rng(), rng(), rng()];
    drops.set(drop, i * 8);
    drops.set(drop, i * 8 + 4);
    position[i * 6 + 4] = 1 + drop[3] * 0.6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aDrop', new THREE.BufferAttribute(drops, 4));
  const rain = new THREE.LineSegments(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { uStorm: stormUniforms.uStorm },
      vertexShader: RAIN_VERTEX,
      fragmentShader:
        'varying float vFade;\nvoid main() { gl_FragColor = vec4(vec3(0.50, 0.55, 0.92), vFade * 0.2); }',
      transparent: true,
      depthWrite: false,
      fog: false,
    }),
  );
  rain.name = 'stormRain';
  return rain;
}

/** Deterministic lightning: at most one strike every few seconds, over in a third of a second. */
function writeFlash(out: THREE.Vector4, elapsed: number) {
  const slot = Math.floor(elapsed / 6.5);
  const rng = createRng(slot * 7919 + 13);
  const start = 0.8 + rng() * 4.6;
  const t = elapsed - slot * 6.5 - start;
  out.set(rng(), 9 + rng() * 26, rng(), 0);
  if (t < 0 || t > 0.42 || rng() < 0.25) return;
  out.w = Math.exp(-t * 7) * (t > 0.09 && t < 0.13 ? 0.35 : 1);
}

export interface StormWall {
  setRadius: (radius: number) => void;
  update: (elapsed: number, camera: THREE.Camera) => void;
}

/**
 * The storm: a towering ring of circling cloud that marks the edge of the safe eye, rain and
 * murk beyond it. It is purely visual; anyone can walk through it and stormRules.ts decides
 * what that costs them.
 */
export function buildStormWall(group: THREE.Group, sunDir: THREE.Vector3): StormWall {
  const { uStorm, uStormColor } = stormUniforms;
  const flash = new THREE.Vector4();
  const geometry = createWallGeometry();
  const uniforms = {
    uStorm,
    uStormColor,
    uSunDir: { value: sunDir },
    uNoise: { value: createStormNoise() },
    uFlash: { value: flash },
  };
  // Seen from outside, the far side of the ring has to be blended before the near side.
  const [far, near] = [THREE.BackSide, THREE.FrontSide].map((side) => {
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: WALL_VERTEX,
      fragmentShader: WALL_FRAGMENT,
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      side,
      depthWrite: false,
      fog: false,
    });
    material.name = 'stormWall';
    const wall = new THREE.Mesh(geometry, material);
    wall.name = 'stormWall';
    return wall;
  });
  const rain = createRain();
  [far, near, rain].forEach((object, i) => {
    object.frustumCulled = false;
    // Before other transparent objects: labels and tracers inside the eye draw over the wall.
    object.renderOrder = i - 3;
    // Keeps the ambient occlusion pass from drawing the storm a second and third time.
    object.userData.treatAsOpaque = true;
    group.add(object);
  });

  let traced = -1;
  const setRadius = (radius: number) => {
    uStorm.value.x = radius;
    if (Math.abs(radius - traced) < 0.05) return;
    traced = radius;
    const ground = geometry.getAttribute('aGround') as THREE.BufferAttribute;
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < ground.count; i++) {
      ground.setX(i, walkHeightAt(position.getX(i) * radius, position.getZ(i) * radius));
    }
    ground.needsUpdate = true;
  };
  setRadius(STORM_START_RADIUS);

  const inside = new THREE.Color(0.075, 0.068, 0.24);
  const outside = new THREE.Color(0.05, 0.047, 0.15);
  return {
    setRadius,
    update(elapsed, camera) {
      const e = camera.matrixWorld.elements;
      const depth = Math.hypot(e[12], e[14]) - uStorm.value.x;
      // From the eye the country beyond shows through; out in the storm it closes in.
      const exposure = smoothstep(-1.5, 5, depth);
      uStorm.value.y = 0.0045 + exposure * 0.0175;
      uStorm.value.z = 0.56 + exposure * 0.38;
      uStorm.value.w = elapsed;
      uStormColor.value.lerpColors(inside, outside, exposure);
      writeFlash(flash, elapsed);
      rain.visible = depth > -14;
    },
  };
}
