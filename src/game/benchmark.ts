import * as THREE from 'three';
import type { IslandGame } from '../game';
import { terrainHeightAt } from './world/terrainHeight';

/**
 * Deterministic graphics benchmark, enabled with `?benchmark[=view]`.
 * Camera, field of view, wind/cloud time and population are fixed, so two builds can be
 * compared pixel for pixel. `&view=<mode>` swaps the final shader output for a debug channel.
 */
export interface BenchmarkView {
  /** x, height above ground, z */
  position: [number, number, number];
  yaw: number;
  pitch: number;
  fov: number;
}

export const BENCHMARK_VIEWS: Record<string, BenchmarkView> = {
  /** Reference frame: verge, meadow flowers, road, fence, boulders, mixed trees, village, hills. */
  roadside: { position: [9.4, 1.75, 9.2], yaw: 0.42, pitch: 0.03, fov: 64 },
  meadow: { position: [0.8, 1.9, -3.4], yaw: 0, pitch: 0.02, fov: 64 },
  bend: { position: [-19.6, 1.75, 17.5], yaw: 2.75, pitch: 0.03, fov: 64 },
  village: { position: [2, 1.7, -24], yaw: 2.9, pitch: 0.05, fov: 64 },
  frost: { position: [33, 1.8, -24], yaw: 2.6, pitch: 0.08, fov: 64 },
};

export const BENCHMARK_TIME = 12;

/** Replacement for the last shader stage, per debug channel. */
const DEBUG_OUTPUT: Record<string, string> = {
  albedo: 'diffuseColor.rgb',
  normals: 'normalize( normal ) * 0.5 + 0.5',
  roughness: 'vec3( roughnessFactor )',
  bakedao: 'reflectedLight.indirectDiffuse / max( diffuseColor.rgb, vec3( 0.004 ) )',
  shadow: 'reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 0.004 ) )',
};

let debugChannelApplied = false;

/** Runs before the island is first drawn, so every world material picks it up. */
function applyDebugChannel(mode: string | null) {
  const output = mode ? DEBUG_OUTPUT[mode] : undefined;
  if (!output || debugChannelApplied) return;
  debugChannelApplied = true;
  THREE.ShaderChunk.meshphysical_frag = THREE.ShaderChunk.meshphysical_frag.replace(
    '#include <opaque_fragment>',
    `outgoingLight = ${output};\n#include <opaque_fragment>`,
  );
  THREE.ShaderLib.standard.fragmentShader = THREE.ShaderChunk.meshphysical_frag;
  THREE.ShaderLib.physical.fragmentShader = THREE.ShaderChunk.meshphysical_frag;
}

export async function runBenchmark(game: IslandGame, params: URLSearchParams) {
  await game.worldReady;
  const mode = params.get('view');
  applyDebugChannel(mode);
  const view = BENCHMARK_VIEWS[params.get('benchmark') || 'roadside'] ?? BENCHMARK_VIEWS.roadside;
  const style = document.createElement('style');
  style.textContent =
    'body>*:not(#world):not(#benchmark){display:none!important}#world{display:block!important}' +
    '#benchmark{position:fixed;left:12px;top:12px;font:12px/1.5 ui-monospace,monospace;color:#fff;' +
    'background:#0009;padding:8px 10px;white-space:pre;border-radius:4px}';
  document.head.append(style);
  const panel = document.createElement('div');
  panel.id = 'benchmark';
  document.body.append(panel);

  const setView = (v: BenchmarkView) => {
    const [x, h, z] = v.position;
    const y = terrainHeightAt(x, z) + h;
    const flat = Math.cos(v.pitch);
    game.camera.fov = v.fov;
    game.camera.updateProjectionMatrix();
    game.camera.position.set(x, y, z);
    game.camera.lookAt(
      x + Math.sin(v.yaw) * flat,
      y + Math.sin(v.pitch),
      z + Math.cos(v.yaw) * flat,
    );
    game.camera.updateMatrixWorld();
  };
  game.enterBenchmark(BENCHMARK_TIME, mode);
  setView(view);
  game.syncBenchmarkView();

  // Times the whole frame on the CPU and, where the driver allows it, on the GPU.
  const gl = game.renderer.getContext() as WebGL2RenderingContext;
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const cpu: number[] = [];
  const gpu: number[] = [];
  let pending: WebGLQuery | null = null;
  let last = performance.now();
  const wall: number[] = [];
  const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? NaN;
  game.renderer.info.autoReset = false;
  const frame = () => {
    const now = performance.now();
    wall.push(now - last);
    last = now;
    game.renderer.info.reset();
    if (timer && !pending) {
      pending = gl.createQuery();
      gl.beginQuery(timer.TIME_ELAPSED_EXT, pending!);
      game.renderBenchmarkFrame(BENCHMARK_TIME);
      gl.endQuery(timer.TIME_ELAPSED_EXT);
    } else {
      game.renderBenchmarkFrame(BENCHMARK_TIME);
      if (timer && pending && gl.getQueryParameter(pending, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          gpu.push(gl.getQueryParameter(pending, gl.QUERY_RESULT) / 1e6);
        }
        gl.deleteQuery(pending);
        pending = null;
      }
    }
    cpu.push(performance.now() - now);
    for (const list of [cpu, gpu, wall]) if (list.length > 120) list.shift();
    const { render, memory } = game.renderer.info;
    panel.textContent =
      `frame ${median(wall).toFixed(1)} ms   cpu ${median(cpu).toFixed(1)} ms   gpu ${gpu.length ? median(gpu).toFixed(1) + ' ms' : 'n/a'}\n` +
      `${render.calls} draws   ${(render.triangles / 1e6).toFixed(2)} M tris   ${memory.textures} textures`;
    requestAnimationFrame(frame);
  };
  // `&still` leaves rendering to the capture script, which drives this handle.
  if (params.has('still')) {
    panel.remove();
    Object.assign(window, { __lootopiaBenchmark: { game, setView } });
  } else {
    requestAnimationFrame(frame);
  }
}
