import * as THREE from 'three';
import type { EffectComposer } from 'postprocessing';
import type { N8AOPostPass } from 'n8ao';
import { updateFollowCamera, type CameraHost } from './cameraRig';
import { clamp } from './math';
import { yieldToUI } from './loadingScreen';
import type { MatchLoadProgress } from './matchFlow';
import type { Actor } from './types';
import type { IslandWorld } from './world';
import type { IslandCsmController } from './world/csm';
import { HAZE_COLOR, HAZE_DENSITY, ISLAND_ENV_INTENSITY } from './world/sky';

/** Gameplay pitch range (±80°) shared by mouse look and the benchmark sweep. */
export const FORTNITE_PITCH_LIMIT = 1.4;
/** Directions swept behind the loading screen (evenly spaced around the compass). */
const SWEEP_YAW_STEPS = 8;
/** Pitch offset (rad) for the extra up and down views swept at the spawn heading. */
const SWEEP_PITCH = 0.42;

/**
 * Benchmark & view-warmup mode: sweeping the camera through every view
 * direction behind the loading screen so first-look shader/GPU hitches are
 * compiled away beforehand, plus the free-camera benchmark scenes.
 * IslandGame keeps delegating facade methods.
 */
export interface BenchmarkHost extends CameraHost {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer | null;
  aoPass: N8AOPostPass | null;
  csm: IslandCsmController | null;
  island: IslandWorld | null;
  actors: Actor[];
  lobby: boolean;
  loading: boolean;
  elapsed: number;
  lobbyStage: THREE.Group | null;
  benchmarkView: string | null;
  billboards: THREE.Object3D[];
}

/**
 * Vegetation is culled per view, so the first look in a new direction reveals
 * instanced parts, grass tiles and shadow cascades that the spawn frame never drew.
 * Their programs and GPU buffers were still cold, so each first look stalled the frame.
 * Sweep the camera through the main view directions here, behind the loading screen,
 * so everything reachable from the drop point is compiled and uploaded beforehand.
 * The camera is restored afterwards; dt 0 leaves the follow smoothing untouched.
 */
export async function sweepViews(host: BenchmarkHost, onProgress: MatchLoadProgress) {
  const yaw = host.yaw;
  const pitch = host.cameraPitch;
  const views: Array<[number, number]> = [];
  for (let i = 0; i < SWEEP_YAW_STEPS; i++) {
    views.push([yaw + (i / SWEEP_YAW_STEPS) * Math.PI * 2, pitch]);
  }
  views.push([yaw, clamp(pitch + SWEEP_PITCH, -FORTNITE_PITCH_LIMIT, FORTNITE_PITCH_LIMIT)]);
  views.push([yaw, clamp(pitch - SWEEP_PITCH, -FORTNITE_PITCH_LIMIT, FORTNITE_PITCH_LIMIT)]);
  try {
    for (let i = 0; i < views.length; i++) {
      [host.yaw, host.cameraPitch] = views[i];
      updateFollowCamera(host, 0);
      host.island?.update(
        0,
        host.elapsed,
        host.player ? host.player.root.position : null,
        host.camera,
      );
      host.csm?.update();
      if (host.composer) {
        host.composer.render(0);
      } else {
        host.renderer.render(host.scene, host.camera);
      }
      onProgress(
        80 + Math.round(((i + 1) / views.length) * 5),
        'Scouting the island from every angle…',
      );
      await yieldToUI();
    }
  } finally {
    host.yaw = yaw;
    host.cameraPitch = pitch;
    updateFollowCamera(host, 0);
  }
}

/** Freezes gameplay and shows the island without actors for the graphics benchmark. */
export function enterBenchmark(host: BenchmarkHost, time: number, view: string | null = null) {
  host.loading = true;
  host.lobby = false;
  host.elapsed = time;
  if (host.lobbyStage) host.lobbyStage.visible = false;
  if (host.island) host.island.group.visible = true;
  host.actors.forEach((a) => (a.root.visible = false));
  host.scene.background = new THREE.Color(HAZE_COLOR);
  host.scene.fog = view ? null : new THREE.FogExp2(HAZE_COLOR, HAZE_DENSITY);
  host.scene.environmentIntensity = ISLAND_ENV_INTENSITY;
  if (view === 'wireframe') {
    host.scene.traverse((o) => {
      if (o instanceof THREE.Mesh && 'wireframe' in o.material) o.material.wireframe = true;
    });
  }
  if (view === 'ao' && host.aoPass) host.aoPass.configuration.renderMode = 1;
  host.benchmarkView = view;
}
/** Turns the location labels to the camera; the list is static once the island is built. */
export function faceBillboards(host: BenchmarkHost) {
  if (!host.island) return;
  if (!host.billboards.length) {
    host.island.group.traverse((o) => {
      if (o.userData.billboard) host.billboards.push(o);
    });
  }
  for (const label of host.billboards) label.quaternion.copy(host.camera.quaternion);
}
export function syncBenchmarkView(host: BenchmarkHost) {
  host.csm?.onResize();
  host.csm?.update();
}
export function renderBenchmarkFrame(host: BenchmarkHost, time: number) {
  host.island?.update(0, time, null, host.camera);
  host.csm?.update();
  faceBillboards(host);
  if (host.composer && (!host.benchmarkView || host.benchmarkView === 'ao')) {
    host.composer.render(0);
  } else {
    host.renderer.render(host.scene, host.camera);
  }
}
