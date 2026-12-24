import * as THREE from 'three';
import { GLSL_NOISE } from './surface/materials';
import { GLSL_STORM_PATH, stormUniforms } from './surface/stormFog';
import { cloudTexture } from './surface/worldTextures';

export const SUN_POS = new THREE.Vector3(-32, 52, 25);
export const SUN_DIR = SUN_POS.clone().normalize();

/** Haze colour at the horizon; distant terrain fogs into exactly this tone. */
export const HAZE_COLOR = 0x9cc4e4;
export const HAZE_DENSITY = 0.0021;
/** Strength of the captured sky as ambient light during a match. */
export const ISLAND_ENV_INTENSITY = 1.12;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uHaze;
  uniform float uTime;
  uniform float uDisc;
  uniform float uHasClouds;
  uniform sampler2D uClouds;
  uniform vec4 uStorm;
  uniform vec3 uStormColor;
  varying vec3 vWorldDir;
  ${GLSL_NOISE}
  ${GLSL_STORM_PATH}

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = max(dir.y, 0.0);
    float sunAmt = max(dot(dir, uSunDir), 0.0);

    // Saturated Chapter-4 blue overhead easing into a pale, slightly warm horizon.
    vec3 zenith = vec3(0.020, 0.105, 0.400);
    vec3 upper  = vec3(0.048, 0.215, 0.620);
    vec3 middle = vec3(0.145, 0.410, 0.790);
    vec3 sky = mix(uHaze, middle, smoothstep(0.0, 0.17, h));
    sky = mix(sky, upper, smoothstep(0.10, 0.42, h));
    sky = mix(sky, zenith, smoothstep(0.36, 0.95, h));
    vec3 sunTint = vec3(1.0, 0.82, 0.56);
    float glow = exp(-h * 5.5);
    sky += sunTint * (pow(sunAmt, 6.0) * 0.10 * (0.35 + glow) + pow(sunAmt, 60.0) * 0.32);
    float disc = smoothstep(0.99925, 0.99965, sunAmt) * uDisc;

    if (uHasClouds > 0.5 && dir.y > -0.02) {
      float el = asin(clamp(dir.y, -1.0, 1.0));
      float v = 1.0 - pow(clamp((el + 0.03) / 1.6007963, 0.0, 1.0), 1.0 / 1.45);
      float az = atan(dir.z, dir.x) / 6.2831853;
      // The panorama supplies the volumes; live noise frays their edges at screen resolution.
      vec2 q = dir.xz / (dir.y + 0.16) + uTime * 0.0004;
      float detail = wFbm(q * 7.0) - 0.5, fine = wFbm(q * 23.0 + 5.0) - 0.5;
      float billow = detail * 0.72 + fine * 0.42;
      vec2 cuv = vec2(az + uTime * 0.00004, v) + vec2(billow, -billow) * vec2(0.0032, 0.0075);
      vec4 c = textureLod(uClouds, cuv, 0.0);
      float rim = c.a * (1.0 - c.a) * 4.0;
      c.a = smoothstep(0.10, 0.90, c.a + billow * rim * 0.85);
      c.r = clamp(c.r * (1.0 + billow * 0.55), 0.0, 1.0);
      float cirrus = textureLod(uClouds, vec2(az - uTime * 0.00009, v), 0.0).b;
      float low = smoothstep(0.0, 0.10, dir.y);

      vec3 cirrusCol = mix(vec3(0.72, 0.80, 0.92), vec3(1.0, 0.94, 0.84), pow(sunAmt, 3.0));
      sky = mix(sky, cirrusCol, cirrus * 0.42 * low);

      // Baked sun transmittance and sky visibility, relit with the current palette.
      vec3 lit = vec3(1.22, 1.10, 0.92) * (0.10 + c.r * 1.25);
      vec3 amb = mix(vec3(0.150, 0.215, 0.345), vec3(0.36, 0.50, 0.74), c.g);
      vec3 cloud = lit * 0.92 + amb * 0.62;
      cloud += vec3(1.3, 1.05, 0.70) * pow(sunAmt, 9.0) * (1.0 - c.a * 0.72) * 0.75;
      cloud = mix(mix(uHaze, vec3(1.0), 0.32), cloud, mix(0.25, 1.0, smoothstep(0.015, 0.24, dir.y)));
      sky = mix(sky, cloud, c.a * mix(0.55, 1.0, low));
      disc *= 1.0 - c.a;
    }
    sky += vec3(1.0, 0.93, 0.78) * disc * 9.0;

    // Ground bounce for the environment capture; hidden behind terrain in the main view.
    vec3 ground = mix(uHaze * 0.72, vec3(0.175, 0.170, 0.075), smoothstep(0.0, 0.22, -dir.y));
    sky = dir.y < 0.0 ? ground : sky;
    // Ambient capture: skylight reaching the ground is less saturated than the dome itself.
    if (uDisc < 0.5) sky = mix(sky, vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.05, 1.0, 0.94), 0.38);
    // The storm fills the air outside the eye up to a ragged ceiling.
    if (uDisc > 0.5 && uStorm.x > 0.0) {
      vec2 q = dir.xz / (max(dir.y, 0.0) + 0.22);
      float churn = wFbm(q * 1.7 + vec2(uStorm.w * 0.05, uStorm.w * 0.03)) - 0.5;
      float ceiling = 78.0 + churn * 40.0 - cameraPosition.y;
      vec3 ray = dir * min(520.0, ceiling / max(dir.y, 0.02));
      float murk = uStorm.z * (1.0 - exp(-stormPath(cameraPosition.xz, ray, uStorm.x) * uStorm.y));
      sky = mix(sky, uStormColor * (1.0 + churn * 1.5), murk);
    }
    gl_FragColor = vec4(sky, 1.0);
  }
`;

function createSkyMaterial(disc: number) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      uSunDir: { value: SUN_DIR },
      uHaze: { value: new THREE.Color(HAZE_COLOR) },
      uTime: { value: 0 },
      uDisc: { value: disc },
      uClouds: cloudTexture,
      uHasClouds: { value: 0 },
      ...stormUniforms,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: SKY_FRAGMENT,
  });
}

/**
 * Sky dome: analytic gradient + sun glow over an offline-raymarched cumulus/cirrus panorama
 * (scripts/build-world/clouds.py). Two texture fetches replace the old per-pixel FBM stack.
 */
export function buildSkyDome(group: THREE.Group) {
  const material = createSkyMaterial(1);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 24), material);
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  sky.name = 'skyDome';
  group.add(sky);
  return {
    update(elapsed: number, camera: THREE.Camera | null) {
      material.uniforms.uTime.value = elapsed;
      material.uniforms.uHasClouds.value = cloudTexture.value ? 1 : 0;
      if (camera) sky.position.setFromMatrixPosition(camera.matrixWorld);
    },
  };
}

/**
 * Captures the actual sky (clouds included, sun disc excluded because the directional
 * light supplies it) into a PMREM so ambient light and reflections match what is on screen.
 */
export function buildSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  const material = createSkyMaterial(0);
  material.uniforms.uHasClouds.value = cloudTexture.value ? 1 : 0;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 24), material);
  scene.add(dome);
  const target = pmrem.fromScene(scene, 0, 0.1, 100);
  dome.geometry.dispose();
  material.dispose();
  pmrem.dispose();
  return target.texture;
}
