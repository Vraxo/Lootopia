import type { Actor } from './types';
import { getRoadSamples, ROAD_WIDTH } from './world/terrainHeight';

export interface MinimapHost {
  mapOpen: boolean;
  player: Actor | null;
  stormRadius: number;
  yaw: number;
}

export function setMapOpen(host: MinimapHost, open: boolean) {
  host.mapOpen = open;
  document.getElementById('world-map')?.classList.toggle('hidden', !open);
  if (open) drawMap(host);
}

/** Fullscreen island map (M): drawn from live player/storm state. */
export function drawMap(host: MinimapHost) {
  const canvas = document.getElementById('map-canvas') as HTMLCanvasElement | null;
  if (!canvas || !host.player) return;
  const c = canvas.getContext('2d');
  if (!c) return;
  const S = canvas.width;
  const center = S / 2;
  const scale = (S * 0.46) / 88; // world metres -> px (88m island radius)
  const X = (wx: number) => center + wx * scale;
  const Y = (wz: number) => center + wz * scale;
  // Ocean
  const ocean = c.createRadialGradient(center, center, S * 0.1, center, center, S * 0.75);
  ocean.addColorStop(0, '#4d9bd8');
  ocean.addColorStop(1, '#2b6cb0');
  c.fillStyle = ocean;
  c.fillRect(0, 0, S, S);
  // Island landmass
  const land = c.createRadialGradient(center, center, 10, center, center, 88 * scale);
  land.addColorStop(0, '#79b34e');
  land.addColorStop(0.75, '#63a244');
  land.addColorStop(1, '#578c3d');
  c.fillStyle = land;
  c.beginPath();
  c.arc(center, center, 86 * scale, 0, Math.PI * 2);
  c.fill();
  // Terrain patches (deterministic pseudo-random blobs)
  const patchCols = [
    'rgba(116,188,78,0.55)',
    'rgba(78,156,63,0.5)',
    'rgba(244,218,64,0.42)',
    'rgba(202,166,107,0.45)',
  ];
  for (let i = 0; i < 46; i++) {
    const ha = Math.sin(i * 127.1) * 43758.5453;
    const fr = ha - Math.floor(ha);
    const hb = Math.sin(i * 311.7) * 12543.123;
    const fb = hb - Math.floor(hb);
    const ang = fr * Math.PI * 2;
    const rad = Math.sqrt(fb) * 74;
    c.fillStyle = patchCols[i % 4];
    c.beginPath();
    c.arc(
      center + Math.cos(ang) * rad * scale,
      center + Math.sin(ang) * rad * scale,
      (3 + fr * 8) * scale,
      0,
      Math.PI * 2,
    );
    c.fill();
  }
  // Scenic curving asphalt loop road
  const roadPts = getRoadSamples(120);
  c.beginPath();
  roadPts.forEach(([rx, rz], idx) => {
    if (idx === 0) c.moveTo(X(rx), Y(rz));
    else c.lineTo(X(rx), Y(rz));
  });
  c.closePath();
  c.strokeStyle = '#50565f';
  c.lineWidth = ROAD_WIDTH * scale;
  c.stroke();
  c.strokeStyle = 'rgba(247, 198, 52, 0.78)';
  c.lineWidth = Math.max(1.2, 0.35 * scale);
  c.setLineDash([6, 6]);
  c.stroke();
  c.setLineDash([]);
  // Snowy region (Frosty Peaks)
  c.fillStyle = '#eef6fc';
  c.beginPath();
  c.arc(X(36), Y(-32), 16 * scale, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.beginPath();
  c.arc(X(36), Y(-32), 10 * scale, 0, Math.PI * 2);
  c.fill();
  // Rocky perimeter
  c.fillStyle = '#937f68';
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    c.beginPath();
    c.arc(
      center + Math.cos(a) * 85 * scale,
      center + Math.sin(a) * 85 * scale,
      2.4,
      0,
      Math.PI * 2,
    );
    c.fill();
  }
  // Grid (20m)
  c.strokeStyle = 'rgba(255,255,255,0.14)';
  c.lineWidth = 1;
  for (let g = -80; g <= 80; g += 20) {
    c.beginPath();
    c.moveTo(X(g), 0);
    c.lineTo(X(g), S);
    c.stroke();
    c.beginPath();
    c.moveTo(0, Y(g));
    c.lineTo(S, Y(g));
    c.stroke();
  }
  // Storm: shaded outside the eye, white ring at the eye edge
  const eyeR = host.stormRadius * scale;
  c.fillStyle = 'rgba(70,90,190,0.28)';
  c.beginPath();
  c.rect(0, 0, S, S);
  c.arc(center, center, eyeR, 0, Math.PI * 2);
  c.fill('evenodd');
  c.strokeStyle = '#dfe9ff';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(center, center, eyeR, 0, Math.PI * 2);
  c.stroke();
  // POI labels
  const pois: Array<[number, number, string]> = [
    [-31, -19, 'THE WILDS'],
    [31, 20, 'OLD FORT'],
    [4, -39, 'PINEWATCH'],
    [-34, 34, 'SUNSET CAMP'],
    [36, -32, 'FROSTY PEAKS'],
  ];
  c.font = `700 ${Math.round(S * 0.021)}px Inter, sans-serif`;
  c.textAlign = 'center';
  for (const [px, pz, label] of pois) {
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(X(px), Y(pz), 4, 0, Math.PI * 2);
    c.fill();
    c.shadowColor = 'rgba(0,0,0,0.55)';
    c.shadowBlur = 4;
    c.fillText(label, X(px), Y(pz) - 10);
    c.shadowBlur = 0;
  }
  // Player arrow (canvas rotate is clockwise-positive; facing dir is
  // (sin yaw, cos yaw) in world xz -> canvas (x, z=y)).
  const p = host.player.root.position;
  c.save();
  c.translate(X(p.x), Y(p.z));
  c.rotate(Math.PI - host.yaw);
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
