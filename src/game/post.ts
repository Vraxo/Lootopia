import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectAttribute,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

/** Contrast-adaptive sharpening on the linear image; backs off where contrast is already high. */
class SharpenEffect extends Effect {
  constructor(strength: number) {
    super(
      'SharpenEffect',
      /* glsl */ `
        uniform float strength;
        float lumaOf(vec3 c) { return dot(min(c, vec3(4.0)), vec3(0.2126, 0.7152, 0.0722)); }
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 n = texture2D(inputBuffer, uv + vec2(0.0, texelSize.y)).rgb;
          vec3 s = texture2D(inputBuffer, uv - vec2(0.0, texelSize.y)).rgb;
          vec3 e = texture2D(inputBuffer, uv + vec2(texelSize.x, 0.0)).rgb;
          vec3 w = texture2D(inputBuffer, uv - vec2(texelSize.x, 0.0)).rgb;
          float c = lumaOf(inputColor.rgb), a = lumaOf(n), b = lumaOf(s), d = lumaOf(e), f = lumaOf(w);
          float lo = min(c, min(min(a, b), min(d, f))), hi = max(c, max(max(a, b), max(d, f)));
          float amount = strength * sqrt(clamp(1.0 - (hi - lo) / max(hi + lo, 1e-4), 0.0, 1.0));
          float sharp = c + (c * 4.0 - a - b - d - f) * amount * 0.25;
          sharp = clamp(sharp, lo * 0.92, hi * 1.08);
          outputColor = vec4(inputColor.rgb * (sharp / max(c, 1e-4)), inputColor.a);
        }`,
      {
        attributes: EffectAttribute.CONVOLUTION,
        blendFunction: BlendFunction.SRC,
        uniforms: new Map([['strength', new THREE.Uniform(strength)]]),
      },
    );
  }
}

/**
 * Display-referred grade after tone mapping: gentle S-curve, vibrance that leaves saturated
 * colours alone, warm highlights against cool shadows. Writes opaque alpha so MSAA edge
 * coverage never lets the page show through the canvas.
 */
class GradeEffect extends Effect {
  constructor() {
    super(
      'GradeEffect',
      /* glsl */ `
        uniform float contrast;
        uniform float vibrance;
        uniform float lift;
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 c = clamp(inputColor.rgb, 0.0, 1.0);
          c = c + lift * (1.0 - c) * (1.0 - c);
          vec3 s = c * c * (3.0 - 2.0 * c);
          c = mix(c, s, contrast);
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
          c = mix(vec3(l), c, 1.0 + vibrance * (1.0 - sat));
          c *= mix(vec3(0.975, 0.995, 1.035), vec3(1.022, 1.004, 0.968), smoothstep(0.08, 0.75, l));
          outputColor = vec4(c, 1.0);
        }`,
      {
        blendFunction: BlendFunction.SRC,
        uniforms: new Map([
          ['contrast', new THREE.Uniform(0.3)],
          ['vibrance', new THREE.Uniform(0.42)],
          ['lift', new THREE.Uniform(0.0)],
        ]),
      },
    );
  }
}

export interface PostPipeline {
  composer: EffectComposer;
  ao: N8AOPostPass;
}

/**
 * MSAA scene pass (also resolves the alpha-to-coverage foliage edges) -> ambient occlusion ->
 * one merged pass for sharpening, bloom, tone mapping and grading.
 */
export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): PostPipeline {
  const composer = new EffectComposer(renderer, {
    frameBufferType: THREE.HalfFloatType,
    multisampling: Math.min(4, renderer.capabilities.maxSamples),
  });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, innerWidth, innerHeight);
  ao.configuration.aoRadius = 1.6;
  ao.configuration.distanceFalloff = 0.9;
  ao.configuration.intensity = 3;
  ao.configuration.color = new THREE.Color(0x0b1210);
  ao.configuration.halfRes = true;
  ao.configuration.depthAwareUpsampling = true;
  ao.configuration.gammaCorrection = false;
  ao.setQualityMode('Medium');
  composer.addPass(ao);
  composer.addPass(
    new EffectPass(
      camera,
      new SharpenEffect(0.34),
      new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: 1.15,
        luminanceSmoothing: 0.2,
        intensity: 0.16,
      }),
      new ToneMappingEffect({ mode: ToneMappingMode.AGX }),
      new GradeEffect(),
    ),
  );
  composer.setSize(innerWidth, innerHeight);
  return { composer, ao };
}
