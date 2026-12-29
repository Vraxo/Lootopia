import { findEl, setHidden } from '../engine/core/dom';
import { makeCanvas } from '../engine/render/canvasTexture';
import { stormDepth } from './storm';
import type { Actor } from './types';
import { clamp } from './math';
import {
  getRoadSamples,
  getTrailPaths,
  POI_CENTERS,
  ROAD_WIDTH,
  SEA_LEVEL,
  smoothstep,
  snowFactor,
  terrainHeightAt,
} from './world/terrainHeight';

export interface MinimapHost {
  mapOpen: boolean;
  player: Actor | null;
  stormRadius: number;
  yaw: number;
}

type Rgb = readonly [number, number, number];

/** The survey: the real terrain drawn once, `SURVEY_HALF` metres each way from the centre. */
const SURVEY_HALF = 150;
const SURVEY_SIZE = 1200;
const SURVEY_SAMPLES = 240;
/** Metres from the centre to the edge of the fullscreen map. */
const MAP_HALF = 98;
/** Metres from the player to the side of the corner map. */
const MINIMAP_HALF = 46;
const MINIMAP_INTERVAL = 66;

const POI_NAMES = ['THE WILDS', 'OLD FORT', 'PINEWATCH', 'SUNSET CAMP', 'FROSTY PEAKS'];

const DEEP: Rgb = [38, 98, 160];
const SHALLOW: Rgb = [88, 164, 206];
const SAND: Rgb = [214, 196, 138];
const MEADOW: Rgb = [116, 172, 72];
const UPLAND: Rgb = [84, 134, 62];
const ROCK: Rgb = [150, 140, 122];
const SNOW: Rgb = [238, 246, 252];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

let survey: HTMLCanvasElement | null = null;

function groundColor(x: number, z: number, height: number, slope: number): Rgb {
  const above = height - SEA_LEVEL;
  if (above < 0) return mix(SHALLOW, DEEP, smoothstep(0, 4, -above));
  let color = mix(SAND, MEADOW, smoothstep(0.7, 1.9, above));
  color = mix(color, UPLAND, smoothstep(4, 14, above));
  color = mix(color, ROCK, smoothstep(0.9, 1.7, slope));
  return mix(color, SNOW, snowFactor(x, z));
}

function traceLine(c: CanvasRenderingContext2D, path: ReadonlyArray<readonly [number, number]>) {
  const scale = SURVEY_SIZE / (SURVEY_HALF * 2);
  c.beginPath();
  for (const [x, z] of path) c.lineTo((x + SURVEY_HALF) * scale, (z + SURVEY_HALF) * scale);
}

/** Shaded relief of the ground the player really walks on, with the road and trails over it. */
function getSurvey() {
  if (survey) return survey;
  const [relief, r] = makeCanvas(SURVEY_SAMPLES, SURVEY_SAMPLES);
  const image = r.createImageData(SURVEY_SAMPLES, SURVEY_SAMPLES);
  const step = (SURVEY_HALF * 2) / SURVEY_SAMPLES;
  const row = SURVEY_SAMPLES + 1;
  const heights = new Float32Array(row * row);
  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) {
      heights[j * row + i] = terrainHeightAt(i * step - SURVEY_HALF, j * step - SURVEY_HALF);
    }
  }
  for (let j = 0; j < SURVEY_SAMPLES; j++) {
    for (let i = 0; i < SURVEY_SAMPLES; i++) {
      const h = heights[j * row + i];
      const dx = (heights[j * row + i + 1] - h) / step;
      const dz = (heights[(j + 1) * row + i] - h) / step;
      const color = groundColor(
        (i + 0.5) * step - SURVEY_HALF,
        (j + 0.5) * step - SURVEY_HALF,
        h,
        Math.hypot(dx, dz),
      );
      const shade = h < SEA_LEVEL ? 1 : clamp(1 + (dx + dz) * 0.42, 0.62, 1.3);
      const at = (j * SURVEY_SAMPLES + i) * 4;
      for (let k = 0; k < 3; k++) image.data[at + k] = color[k] * shade;
      image.data[at + 3] = 255;
    }
  }
  r.putImageData(image, 0, 0);

  const [surveyCanvas, c] = makeCanvas(SURVEY_SIZE, SURVEY_SIZE);
  survey = surveyCanvas;
  c.imageSmoothingQuality = 'high';
  c.drawImage(relief, 0, 0, SURVEY_SIZE, SURVEY_SIZE);
  const scale = SURVEY_SIZE / (SURVEY_HALF * 2);
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = '#b08a5a';
  c.lineWidth = 1.9 * scale;
  for (const trail of getTrailPaths()) {
    traceLine(c, trail);
    c.stroke();
  }
  traceLine(c, getRoadSamples(120));
  c.closePath();
  c.strokeStyle = '#50565f';
  c.lineWidth = ROAD_WIDTH * scale;
  c.stroke();
  c.strokeStyle = 'rgba(247, 198, 52, 0.78)';
  c.lineWidth = 0.35 * scale;
  c.setLineDash([6, 6]);
  c.stroke();
  return survey;
}

interface MapView {
  c: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** World position in the middle of the canvas. */
  x: number;
  z: number;
  /** Pixels per metre. */
  scale: number;
  /** Text and symbol size. */
  unit: number;
}

function drawGround({ c, width, height, x, z, scale }: MapView) {
  c.fillStyle = `rgb(${DEEP.join(',')})`;
  c.fillRect(0, 0, width, height);
  const size = SURVEY_HALF * 2 * scale;
  c.drawImage(
    getSurvey(),
    width / 2 - (x + SURVEY_HALF) * scale,
    height / 2 - (z + SURVEY_HALF) * scale,
    size,
    size,
  );
}

/** Everything outside the eye is storm; the bright ring is the wall itself. */
function drawStorm({ c, width, height, x, z, scale, unit }: MapView, radius: number) {
  const cx = width / 2 - x * scale;
  const cy = height / 2 - z * scale;
  c.fillStyle = 'rgba(74, 44, 186, 0.54)';
  c.beginPath();
  c.rect(0, 0, width, height);
  c.arc(cx, cy, radius * scale, 0, Math.PI * 2);
  c.fill('evenodd');
  c.strokeStyle = '#ece6ff';
  c.lineWidth = unit * 0.16;
  c.beginPath();
  c.arc(cx, cy, radius * scale, 0, Math.PI * 2);
  c.stroke();
}

function drawPlaces({ c, width, height, x, z, scale, unit }: MapView) {
  c.font = `700 ${Math.round(unit)}px Inter, sans-serif`;
  c.textAlign = 'center';
  c.fillStyle = '#ffffff';
  c.shadowColor = 'rgba(0,0,0,0.6)';
  c.shadowBlur = 4;
  POI_CENTERS.forEach(([px, pz], i) => {
    const mx = width / 2 + (px - x) * scale;
    const my = height / 2 + (pz - z) * scale;
    c.beginPath();
    c.arc(mx, my, unit * 0.21, 0, Math.PI * 2);
    c.fill();
    c.fillText(POI_NAMES[i], mx, my - unit * 0.55);
  });
  c.shadowBlur = 0;
}

/**
 * Facing dir is (sin yaw, cos yaw) in world xz -> canvas (x, z=y), and canvas rotate is
 * clockwise-positive. A player off the map stays pinned to its edge.
 */
function drawPlayer(view: MapView, px: number, pz: number, yaw: number) {
  const { c, width, height, unit } = view;
  const margin = unit * 0.8;
  c.save();
  c.translate(
    clamp(width / 2 + (px - view.x) * view.scale, margin, width - margin),
    clamp(height / 2 + (pz - view.z) * view.scale, margin, height - margin),
  );
  c.rotate(Math.PI - yaw);
  c.scale(unit / 19, unit / 19);
  c.fillStyle = '#ffffff';
  c.strokeStyle = 'rgba(0,0,0,0.6)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, -13);
  c.lineTo(9, 10);
  c.lineTo(0, 5);
  c.lineTo(-9, 10);
  c.closePath();
  c.fill();
  c.stroke();
  c.restore();
}

// Canvas elements are resolved once: drawMap/drawMinimap run per frame.
let mapCanvasEl: HTMLCanvasElement | null | undefined;
let minimapCanvasEl: HTMLCanvasElement | null | undefined;

export function setMapOpen(host: MinimapHost, open: boolean) {
  host.mapOpen = open;
  setHidden(findEl<HTMLElement>('#world-map'), !open);
  if (open) drawMap(host);
}

/** Fullscreen island map (M): drawn from live player/storm state. */
export function drawMap(host: MinimapHost) {
  if (mapCanvasEl === undefined) mapCanvasEl = findEl<HTMLCanvasElement>('#map-canvas');
  const canvas = mapCanvasEl;
  const c = canvas?.getContext('2d');
  if (!canvas || !c || !host.player) return;
  const S = canvas.width;
  const scale = S / 2 / MAP_HALF;
  const view = { c, width: S, height: S, x: 0, z: 0, scale, unit: S * 0.021 };
  drawGround(view);
  // Grid (20m)
  c.strokeStyle = 'rgba(255,255,255,0.14)';
  c.lineWidth = 1;
  c.beginPath();
  for (let g = -80; g <= 80; g += 20) {
    c.moveTo(S / 2 + g * scale, 0);
    c.lineTo(S / 2 + g * scale, S);
    c.moveTo(0, S / 2 + g * scale);
    c.lineTo(S, S / 2 + g * scale);
  }
  c.stroke();
  drawStorm(view, host.stormRadius);
  drawPlaces(view);
  const p = host.player.root.position;
  drawPlayer(view, p.x, p.z, host.yaw);
  // North marker + legend
  c.fillStyle = '#ffffff';
  c.font = `800 ${Math.round(S * 0.026)}px Inter, sans-serif`;
  c.textAlign = 'right';
  c.fillText('N', S - 26, 44);
  c.beginPath();
  c.moveTo(S - 20, 54);
  c.lineTo(S - 27, 70);
  c.lineTo(S - 13, 70);
  c.closePath();
  c.fill();
  c.textAlign = 'left';
  c.font = `600 ${Math.round(S * 0.02)}px Inter, sans-serif`;
  c.fillText(`STORM EYE · ${Math.round(host.stormRadius)}M`, 22, S - 20);
}

let lastDraw = -Infinity;

/** Corner map: the same survey, centred on the player and redrawn about 15 times a second. */
export function drawMinimap(host: MinimapHost, now = performance.now()) {
  if (now - lastDraw < MINIMAP_INTERVAL || !host.player) return;
  if (minimapCanvasEl === undefined) minimapCanvasEl = findEl<HTMLCanvasElement>('#minimap-canvas');
  const canvas = minimapCanvasEl;
  const c = canvas?.getContext('2d');
  if (!canvas || !c) return;
  lastDraw = now;
  const { width, height } = canvas;
  const { x, z } = host.player.root.position;
  const view = { c, width, height, x, z, scale: width / 2 / MINIMAP_HALF, unit: 17 };
  drawGround(view);
  drawStorm(view, host.stormRadius);
  drawPlaces(view);
  drawPlayer({ ...view, unit: 24 }, x, z, host.yaw);
}

/** What the corner map calls the spot the player is standing on. */
export function placeNameAt(x: number, z: number, stormRadius: number) {
  const near = POI_CENTERS.findIndex(([px, pz]) => Math.hypot(x - px, z - pz) < 15);
  if (near >= 0) return POI_NAMES[near];
  return stormDepth({ x, z }, stormRadius) > 0 ? 'THE STORM' : 'THE ISLAND';
}
