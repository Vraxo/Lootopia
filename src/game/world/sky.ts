import * as THREE from 'three';

export const SUN_POS = new THREE.Vector3(-32, 52, 25);
export const SUN_DIR = SUN_POS.clone().normalize();

/**
 * Painterly Fortnite Chapter 4 sky dome with:
 * - Deep electric-azure zenith -> vivid cerulean mid-sky -> luminous cyan horizon
 * - Procedural animated multi-layer volumetric cumulus clouds (soft feathered edges,
 *   directional sun self-shadowing with warm golden-cream sunlit tops & cool blue undersides)
 * - High wispy cirrus streaks drifting with subtle parallax
 * - Glowing sun disc, warm Mie halo, and subtle horizon haze
 */
export function buildSkyDome(group: THREE.Group): { update: (elapsed: number) => void } {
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

        // Dramatic Fortnite Chapter 4 royal-cobalt sky gradient (matches 1402-02-24-8.png)
        vec3 zenith   = vec3(0.025, 0.13, 0.52); // deep dramatic royal blue
        vec3 upperSky = vec3(0.055, 0.28, 0.72); // saturated sapphire
        vec3 midSky   = vec3(0.16, 0.50, 0.88);  // crisp cerulean
        vec3 horizon  = vec3(0.50, 0.78, 0.96);  // clean bright blue horizon (not milky white!)

        vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.18, h));
        sky = mix(sky, upperSky, smoothstep(0.14, 0.48, h));
        sky = mix(sky, zenith, smoothstep(0.44, 0.90, h));

        // Subtle warm golden-white Mie scatter near the sun & warm horizon edge
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        float cloudSunAmt = max(dot(dir, cloudSunDir), 0.0);
        float horizonGlow = exp(-max(h, 0.0) * 8.5);
        sky += vec3(1.0, 0.85, 0.58) * pow(cloudSunAmt, 5.0) * 0.18 * (0.4 + 0.6 * horizonGlow);
        sky += vec3(1.0, 0.94, 0.78) * pow(sunAmt, 42.0) * 0.30;
        sky += vec3(1.0, 0.98, 0.88) * smoothstep(0.9968, 0.9992, sunAmt) * 1.05;

        // Soft glowing blue-cyan horizon atmospheric band
        float hazeBand = exp(-abs(h - 0.015) * 16.0);
        sky = mix(sky, vec3(0.58, 0.82, 0.98), hazeBand * 0.28);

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
          float cumulus = smoothstep(0.51, 0.68, densityBase);
          float puffEdge = smoothstep(0.51, 0.59, densityBase);

          // Compute directional thickness / lighting across each cloud bank
          float lightDelta = clamp((densityBase - densitySun) * 3.1 + 0.52, 0.0, 1.0);
          float heightLight = smoothstep(0.04, 0.34, dir.y);
          float sunlit = clamp(lightDelta * 0.74 + heightLight * 0.26 + pow(cloudSunAmt, 2.5) * 0.25, 0.0, 1.0);

          // Higher-contrast slate-cobalt cloud undersides vs luminous warm-cream tops
          vec3 cloudShadow = vec3(0.24, 0.41, 0.68);
          vec3 cloudMid    = vec3(0.68, 0.80, 0.94);
          vec3 cloudBright = vec3(0.98, 0.97, 0.92);
          vec3 cloudWarm   = vec3(1.00, 0.86, 0.64);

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

        // Convert calibrated sRGB sky palette to linear HDR for EffectComposer + AgX tone mapping
        sky = pow(max(sky, vec3(0.0)), vec3(2.2)) * 1.05;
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

/**
 * Generates a lightweight sky-derived PMREM environment map (blue zenith, bright cyan horizon,
 * warm olive meadow ground bounce) so rocks, leaves, asphalt, water, and characters never crush to black.
 */
export function buildSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 14),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 skyTop = vec3(0.09, 0.34, 0.82);
          vec3 skyHor = vec3(0.55, 0.80, 0.98);
          vec3 ground = vec3(0.18, 0.34, 0.10);
          vec3 col = y >= 0.0
            ? mix(skyHor, skyTop, smoothstep(0.0, 0.7, y))
            : mix(skyHor * 0.7, ground, smoothstep(0.0, -0.35, y));
          gl_FragColor = vec4(col * 1.15, 1.0);
        }
      `,
    }),
  );
  envScene.add(envDome);
  const rt = pmrem.fromScene(envScene, 0.04);
  envDome.geometry.dispose();
  (envDome.material as THREE.Material).dispose();
  pmrem.dispose();
  return rt.texture;
}
