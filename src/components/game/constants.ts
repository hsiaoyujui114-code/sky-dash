import { Difficulty, ShipType, LevelConfig, ShipConfig } from './types';

export const CANVAS_WIDTH = 800;
export const CANVAS_HEIGHT = 600;
export const GRAVITY = 0.36;
export const THRUST = -1.2;
export const MAX_FALL_SPEED = 7.5;
export const MAX_RISE_SPEED = -8;

export const LEVELS: Record<Difficulty, LevelConfig> = {
  easy: { id: 'easy', name: 'Easy', baseSpeed: 4, obstacleFrequency: 60, color: 'text-green-400' },
  medium: { id: 'medium', name: 'Medium', baseSpeed: 6, obstacleFrequency: 45, color: 'text-yellow-400' },
  hard: { id: 'hard', name: 'Hard', baseSpeed: 8, obstacleFrequency: 30, color: 'text-orange-400' },
  expert: { id: 'expert', name: 'Expert', baseSpeed: 10, obstacleFrequency: 20, color: 'text-red-500' },
  insane: { id: 'insane', name: 'Insane', baseSpeed: 13, obstacleFrequency: 15, color: 'text-rose-600' },
  dungeon: { id: 'dungeon', name: 'CSIE Dungeon', baseSpeed: 7, obstacleFrequency: 25, color: 'text-purple-500' },
};

// --- Ship drawing helpers: gradients, shading, cockpit glass, layered flame ---

// Lighten (amt > 0) or darken (amt < 0) a hex or hsl() color
const shade = (color: string, amt: number): string => {
  const hsl = color.match(/hsl\((\d+),\s*(\d+)%,\s*(\d+)%\)/);
  if (hsl) {
    const l = Math.min(92, Math.max(8, Number(hsl[3]) + amt));
    return `hsl(${hsl[1]}, ${hsl[2]}%, ${l}%)`;
  }
  const n = parseInt(color.slice(1), 16);
  const t = amt > 0 ? 255 : 0;
  const p = Math.min(1, Math.abs(amt) / 100);
  const r = Math.round(((n >> 16) & 255) + (t - ((n >> 16) & 255)) * p);
  const g = Math.round(((n >> 8) & 255) + (t - ((n >> 8) & 255)) * p);
  const b = Math.round((n & 255) + (t - (n & 255)) * p);
  return `rgb(${r},${g},${b})`;
};

// Vertical hull gradient: lit top edge, base color, shaded belly
const hullGradient = (ctx: CanvasRenderingContext2D, h: number, color: string) => {
  const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  grad.addColorStop(0, shade(color, 38));
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, shade(color, -32));
  return grad;
};

// Dark outline so the ship reads against the starfield
const outline = (ctx: CanvasRenderingContext2D, color: string) => {
  ctx.strokeStyle = shade(color, -55);
  ctx.lineWidth = 1.2;
  ctx.lineJoin = 'round';
  ctx.stroke();
};

// Glass cockpit: dark blue dome with a white shine streak
const cockpit = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
) => {
  const grad = ctx.createLinearGradient(x, y - ry, x, y + ry);
  grad.addColorStop(0, '#bae6fd');
  grad.addColorStop(0.5, '#0284c7');
  grad.addColorStop(1, '#0c2d4d');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  // Shine
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(x - rx * 0.3, y - ry * 0.45, rx * 0.42, ry * 0.3, -0.5, 0, Math.PI * 2);
  ctx.fill();
};

// Layered engine flame pointing left from (x, y): outer, mid, white-hot core
const flame = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  halfWidth: number,
  boost: boolean,
  baseLength: number,
) => {
  const flicker = 0.8 + Math.random() * 0.45;
  const len = (boost ? baseLength * 1.7 : baseLength) * flicker;
  const layers: Array<[number, number, string]> = boost
    ? [
        [1, 1, 'rgba(56,189,248,0.55)'],
        [0.68, 0.7, 'rgba(125,211,252,0.85)'],
        [0.4, 0.45, '#f0f9ff'],
      ]
    : [
        [1, 1, 'rgba(249,115,22,0.55)'],
        [0.68, 0.7, 'rgba(251,191,36,0.9)'],
        [0.4, 0.45, '#fff7ed'],
      ];
  for (const [lenScale, widthScale, fill] of layers) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, y - halfWidth * widthScale);
    ctx.quadraticCurveTo(x - len * lenScale * 0.55, y - halfWidth * widthScale * 0.5, x - len * lenScale, y);
    ctx.quadraticCurveTo(x - len * lenScale * 0.55, y + halfWidth * widthScale * 0.5, x, y + halfWidth * widthScale);
    ctx.closePath();
    ctx.fill();
  }
};

// Panel line across the hull
const panelLine = (
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
) => {
  ctx.strokeStyle = shade(color, -38);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
};

// Random background themes: one is picked at the start of every game
export interface BackgroundTheme {
  name: string;
  skyTop: string;
  skyBottom: string;
  nebulaA: string;
  nebulaB: string;
  star: string;
  grid: string;
  planetLight: string;
  planetDark: string;
  ring: boolean;
  // Obstacles follow the background theme
  pillarLight: string;
  pillarMid: string;
  pillarDark: string;
  accent: string;
  pattern: 'stripes' | 'crystal' | 'waves' | 'dots' | 'diamonds' | 'hex';
  scene: 'space' | 'castle' | 'ice' | 'volcano' | 'city' | 'forest';
}

export const BACKGROUND_THEMES: BackgroundTheme[] = [
  { name: '深空藍', skyTop: '#0b1226', skyBottom: '#16233f', nebulaA: 'rgba(99,102,241,0.16)', nebulaB: 'rgba(14,165,233,0.13)', star: '#e2e8f0', grid: 'rgba(56,89,199,0.16)', planetLight: '#7dd3fc', planetDark: '#1e3a8a', ring: true, pillarLight: '#f87171', pillarMid: '#dc2626', pillarDark: '#991b1b', accent: '#38bdf8', pattern: 'stripes' , scene: 'space'},
  { name: '紫色星雲', skyTop: '#1b0f2e', skyBottom: '#2e1065', nebulaA: 'rgba(168,85,247,0.20)', nebulaB: 'rgba(236,72,153,0.14)', star: '#f5d0fe', grid: 'rgba(147,51,234,0.18)', planetLight: '#d8b4fe', planetDark: '#581c87', ring: false, pillarLight: '#c084fc', pillarMid: '#9333ea', pillarDark: '#581c87', accent: '#f0abfc', pattern: 'crystal' , scene: 'castle'},
  { name: '青綠極光', skyTop: '#022c2c', skyBottom: '#064e4a', nebulaA: 'rgba(45,212,191,0.18)', nebulaB: 'rgba(74,222,128,0.13)', star: '#ccfbf1', grid: 'rgba(20,184,166,0.16)', planetLight: '#5eead4', planetDark: '#134e4a', ring: true, pillarLight: '#2dd4bf', pillarMid: '#0d9488', pillarDark: '#134e4a', accent: '#a3e635', pattern: 'waves' , scene: 'ice'},
  { name: '夕陽橘', skyTop: '#2a1207', skyBottom: '#571f0c', nebulaA: 'rgba(249,115,22,0.18)', nebulaB: 'rgba(239,68,68,0.14)', star: '#ffedd5', grid: 'rgba(249,115,22,0.15)', planetLight: '#fdba74', planetDark: '#7c2d12', ring: false, pillarLight: '#fb923c', pillarMid: '#ea580c', pillarDark: '#7c2d12', accent: '#facc15', pattern: 'dots' , scene: 'volcano'},
  { name: '粉紅星雲', skyTop: '#2b0a1e', skyBottom: '#500f38', nebulaA: 'rgba(236,72,153,0.20)', nebulaB: 'rgba(244,114,182,0.14)', star: '#fce7f3', grid: 'rgba(219,39,119,0.16)', planetLight: '#f9a8d4', planetDark: '#831843', ring: true, pillarLight: '#f472b6', pillarMid: '#db2777', pillarDark: '#831843', accent: '#fda4af', pattern: 'diamonds' , scene: 'city'},
  { name: '翡翠星系', skyTop: '#052e16', skyBottom: '#0b3d24', nebulaA: 'rgba(34,197,94,0.17)', nebulaB: 'rgba(132,204,22,0.13)', star: '#dcfce7', grid: 'rgba(34,197,94,0.15)', planetLight: '#86efac', planetDark: '#14532d', ring: false, pillarLight: '#4ade80', pillarMid: '#16a34a', pillarDark: '#14532d', accent: '#bef264', pattern: 'hex' , scene: 'forest'},
];

export const SHIPS: Record<ShipType, ShipConfig> = {
  classic: {
    id: 'classic',
    name: 'Classic Dart',
    baseColor: '#10b981',
    width: 40,
    height: 30,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 4, 0, h / 5, boost, 18);
      // Swept wings (darker, behind fuselage)
      ctx.fillStyle = shade(color, -22);
      ctx.beginPath();
      ctx.moveTo(w / 8, -h / 6);
      ctx.lineTo(-w / 2, -h / 2);
      ctx.lineTo(-w / 3, -h / 8);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w / 8, h / 6);
      ctx.lineTo(-w / 2, h / 2);
      ctx.lineTo(-w / 3, h / 8);
      ctx.closePath();
      ctx.fill();
      // Wing tip lights
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath(); ctx.arc(-w / 2 + 2, -h / 2 + 2, 1.6, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-w / 2 + 2, h / 2 - 2, 1.6, 0, Math.PI * 2); ctx.fill();
      // Fuselage
      ctx.fillStyle = hullGradient(ctx, h, color);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 6, -h / 3.2, -w / 4, -h / 4.5);
      ctx.lineTo(-w / 4, h / 4.5);
      ctx.quadraticCurveTo(w / 6, h / 3.2, w / 2, 0);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      // Nose stripe + panel lines
      ctx.fillStyle = shade(color, 45);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 3, -h / 7, w / 5, -h / 9);
      ctx.lineTo(w / 5, h / 9);
      ctx.quadraticCurveTo(w / 3, h / 7, w / 2, 0);
      ctx.fill();
      panelLine(ctx, -w / 8, -h / 4, -w / 8, h / 4, color);
      // Engine nozzle
      ctx.fillStyle = '#334155';
      ctx.fillRect(-w / 4 - 3, -h / 6, 3, h / 3);
      cockpit(ctx, w / 10, 0, w / 6.5, h / 5.5);
    }
  },
  stealth: {
    id: 'stealth',
    name: 'Stealth Wing',
    baseColor: '#6366f1',
    width: 45,
    height: 20,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 3, 0, h / 4, boost, 20);
      // Flat stealth wing
      ctx.fillStyle = hullGradient(ctx, h, color);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(-w / 6, -h / 2);
      ctx.lineTo(-w / 2, -h / 2);
      ctx.lineTo(-w / 3, 0);
      ctx.lineTo(-w / 2, h / 2);
      ctx.lineTo(-w / 6, h / 2);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      // Facet shading: top half lighter
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(-w / 6, -h / 2);
      ctx.lineTo(-w / 2, -h / 2);
      ctx.lineTo(-w / 3, 0);
      ctx.closePath();
      ctx.fill();
      // Panel lines along the facets
      panelLine(ctx, w / 6, -h / 4.5, -w / 3, -h / 4.5, color);
      panelLine(ctx, w / 6, h / 4.5, -w / 3, h / 4.5, color);
      // Twin exhausts
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-w / 2.4, -h / 3.2, 4, h / 5);
      ctx.fillRect(-w / 2.4, h / 3.2 - h / 5, 4, h / 5);
      cockpit(ctx, w / 7, 0, w / 7, h / 4.2);
    }
  },
  saucer: {
    id: 'saucer',
    name: 'UFO Saucer',
    baseColor: '#ec4899',
    width: 36,
    height: 36,
    draw: (ctx, w, h, color, thrusting, boost) => {
      // Beam glow underneath while thrusting
      if (thrusting || boost) {
        const grad = ctx.createLinearGradient(0, h / 5, 0, h / 2 + 12);
        grad.addColorStop(0, boost ? 'rgba(56,189,248,0.6)' : 'rgba(134,239,172,0.55)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-w / 5, h / 5);
        ctx.lineTo(w / 5, h / 5);
        ctx.lineTo(w / 3, h / 2 + 12);
        ctx.lineTo(-w / 3, h / 2 + 12);
        ctx.closePath();
        ctx.fill();
      }
      // Lower hull
      ctx.fillStyle = shade(color, -28);
      ctx.beginPath();
      ctx.ellipse(0, h / 10, w / 2.3, h / 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Main disc with gradient
      ctx.fillStyle = hullGradient(ctx, h / 1.6, color);
      ctx.beginPath();
      ctx.ellipse(0, 0, w / 2, h / 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
      outline(ctx, color);
      // Rim highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, -h / 18, w / 2 - 1.5, h / 3.6 - 1.5, 0, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      // Glass dome with alien pilot silhouette
      const dome = ctx.createLinearGradient(0, -h / 2, 0, 0);
      dome.addColorStop(0, 'rgba(186,230,253,0.95)');
      dome.addColorStop(1, 'rgba(34,197,94,0.75)');
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.arc(0, -h / 12, w / 3.1, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(20,83,45,0.85)';
      ctx.beginPath();
      ctx.ellipse(0, -h / 5.2, w / 11, h / 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.ellipse(-w / 8, -h / 3.6, w / 14, h / 16, -0.6, 0, Math.PI * 2);
      ctx.fill();
      // Rim lights, alternating colors
      const lightColors = ['#fef08a', '#67e8f9', '#fda4af', '#67e8f9', '#fef08a'];
      for (let i = 0; i < 5; i++) {
        const lx = -w / 3 + (i * w) / 6;
        ctx.fillStyle = lightColors[i];
        ctx.beginPath();
        ctx.arc(lx, h / 9, 2.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.arc(lx - 0.6, h / 9 - 0.6, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  },
  blocky: {
    id: 'blocky',
    name: 'Pixel Box',
    baseColor: '#eab308',
    width: 30,
    height: 30,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 2, 0, h / 4, boost, 14);
      // Beveled pixel body: light top, dark bottom
      ctx.fillStyle = hullGradient(ctx, h, color);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = shade(color, -50);
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      // Pixel shading blocks
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(-w / 2, -h / 2, w, h / 6);
      ctx.fillRect(-w / 2, -h / 2, w / 6, h);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(-w / 2, h / 2 - h / 6, w, h / 6);
      ctx.fillRect(w / 2 - w / 6, -h / 2, w / 6, h);
      // Rivets
      ctx.fillStyle = shade(color, -45);
      for (const [rx, ry] of [[-w / 2 + 4, -h / 2 + 4], [-w / 2 + 4, h / 2 - 4], [w / 2 - 4, h / 2 - 4]] as const) {
        ctx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
      }
      // Pixel window with shine
      ctx.fillStyle = '#0c2d4d';
      ctx.fillRect(w / 8, -h / 4, w / 3.2, h / 2.4);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(w / 8 + 2, -h / 4 + 2, w / 3.2 - 4, h / 2.4 - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(w / 8 + 3, -h / 4 + 3, 4, 3);
      // Side vents
      ctx.fillStyle = shade(color, -40);
      ctx.fillRect(-w / 2.6, -h / 4, w / 5, 3);
      ctx.fillRect(-w / 2.6, 0, w / 5, 3);
      ctx.fillRect(-w / 2.6, h / 4 - 3, w / 5, 3);
    }
  },
  fighter: {
    id: 'fighter',
    name: 'X-Fighter',
    baseColor: '#ef4444',
    width: 45,
    height: 35,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) {
        flame(ctx, -w / 2.6, -h / 3.6, h / 9, boost, 16);
        flame(ctx, -w / 2.6, h / 3.6, h / 9, boost, 16);
      }
      // Four X wings with dark tips
      for (const dir of [-1, 1]) {
        ctx.fillStyle = shade(color, -18);
        ctx.beginPath();
        ctx.moveTo(-w / 10, dir * h / 8);
        ctx.lineTo(-w / 2, dir * h / 2);
        ctx.lineTo(-w / 2 + 7, dir * h / 2);
        ctx.lineTo(w / 14, dir * h / 7);
        ctx.closePath();
        ctx.fill();
        outline(ctx, color);
        // Wing cannon + tip light
        ctx.fillStyle = '#475569';
        ctx.fillRect(-w / 2 - 1, dir * h / 2 - 1.6, 9, 3.2);
        ctx.fillStyle = dir < 0 ? '#f87171' : '#4ade80';
        ctx.beginPath();
        ctx.arc(-w / 2 + 3, dir * (h / 2 - 2), 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Fuselage
      ctx.fillStyle = hullGradient(ctx, h / 1.7, color);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 8, -h / 4.2, -w / 3, -h / 5.5);
      ctx.lineTo(-w / 3, h / 5.5);
      ctx.quadraticCurveTo(w / 8, h / 4.2, w / 2, 0);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      // White racing stripes
      ctx.fillStyle = 'rgba(248,250,252,0.9)';
      ctx.fillRect(-w / 5, -h / 5.5, 4, h / 2.75);
      panelLine(ctx, w / 4, -h / 6, w / 4, h / 6, color);
      // Engine block
      ctx.fillStyle = '#334155';
      ctx.fillRect(-w / 3 - 4, -h / 5, 4, h / 2.5);
      cockpit(ctx, w / 9, 0, w / 6.5, h / 6.5);
    }
  },
  shuttle: {
    id: 'shuttle',
    name: 'Space Shuttle',
    baseColor: '#f1f5f9',
    width: 50,
    height: 25,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 2.6, 0, h / 4.5, boost, 20);
      // Delta wings
      ctx.fillStyle = '#cbd5e1';
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-w / 12, dir * h / 6);
        ctx.lineTo(-w / 2, dir * h / 2);
        ctx.lineTo(-w / 2 + 6, dir * h / 2);
        ctx.lineTo(w / 10, dir * h / 5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // White fuselage with shading
      const grad = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.55, color);
      grad.addColorStop(1, '#94a3b8');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 4, -h / 2.6, -w / 6, -h / 3.2);
      ctx.lineTo(-w / 2.4, -h / 3.2);
      ctx.lineTo(-w / 2.4, h / 3.2);
      ctx.lineTo(-w / 6, h / 3.2);
      ctx.quadraticCurveTo(w / 4, h / 2.6, w / 2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Black nose cap + belly tiles
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 2.7, -h / 5, w / 3.1, -h / 5.5);
      ctx.lineTo(w / 3.1, h / 5.5);
      ctx.quadraticCurveTo(w / 2.7, h / 5, w / 2, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(30,41,59,0.75)';
      ctx.fillRect(-w / 3, h / 5.2, w / 1.9, h / 8);
      // Red tail band + flag stripe
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(-w / 2.4, -h / 3.2, 5, h / 1.6);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(-w / 12, -h / 3.2, 3, h / 1.6);
      // Cabin windows
      cockpit(ctx, w / 4.6, -h / 14, w / 11, h / 6);
      ctx.fillStyle = '#0c2d4d';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(w / 9 - i * 6, -h / 8, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      // Engines
      ctx.fillStyle = '#475569';
      ctx.fillRect(-w / 2.4 - 4, -h / 4.5, 4, h / 4.5);
      ctx.fillRect(-w / 2.4 - 4, h / 4.5 - h / 4.5 + h / 9, 4, h / 4.5);
    }
  },
  cruiser: {
    id: 'cruiser',
    name: 'Star Cruiser',
    baseColor: '#ec4899',
    width: 55,
    height: 40,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) {
        flame(ctx, -w / 3.4, -h / 3.4, h / 10, boost, 16);
        flame(ctx, -w / 3.4, h / 3.4, h / 10, boost, 16);
        flame(ctx, -w / 3.2, 0, h / 8, boost, 18);
      }
      // Side pods
      for (const dir of [-1, 1]) {
        ctx.fillStyle = shade(color, -24);
        ctx.beginPath();
        ctx.moveTo(w / 8, dir * h / 3.4);
        ctx.lineTo(-w / 2.2, dir * h / 2);
        ctx.lineTo(-w / 2.2, dir * h / 3.1);
        ctx.lineTo(-w / 8, dir * h / 4.6);
        ctx.closePath();
        ctx.fill();
        outline(ctx, color);
        // Pod lights
        ctx.fillStyle = '#fef08a';
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(-w / 5 - i * 7, dir * h / 2.75, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Main hull
      ctx.fillStyle = hullGradient(ctx, h, color);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 6, -h / 2.8, -w / 4, -h / 3.4);
      ctx.lineTo(-w / 3.2, 0);
      ctx.lineTo(-w / 4, h / 3.4);
      ctx.quadraticCurveTo(w / 6, h / 2.8, w / 2, 0);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      // Armor plates
      panelLine(ctx, w / 5, -h / 3.4, w / 5, h / 3.4, color);
      panelLine(ctx, -w / 12, -h / 3.1, -w / 12, h / 3.1, color);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-w / 4, 0);
      ctx.lineTo(w / 3.4, 0);
      ctx.stroke();
      // Bridge dome
      cockpit(ctx, w / 6, 0, w / 8, h / 5.2);
      // Antenna
      ctx.strokeStyle = shade(color, -40);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-w / 6, -h / 5);
      ctx.lineTo(-w / 4.5, -h / 2.2);
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(-w / 4.5, -h / 2.2, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  needle: {
    id: 'needle',
    name: 'Needle Dart',
    baseColor: '#22d3ee',
    width: 56,
    height: 14,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 2.6, 0, h / 3.4, boost, 20);
      // Rear fins
      ctx.fillStyle = shade(color, -26);
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-w / 3.4, dir * h / 6);
        ctx.lineTo(-w / 2, dir * h / 2);
        ctx.lineTo(-w / 2 + 6, dir * h / 2);
        ctx.lineTo(-w / 5, dir * h / 6);
        ctx.closePath();
        ctx.fill();
      }
      // Long needle body
      ctx.fillStyle = hullGradient(ctx, h, color);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 5, -h / 2, -w / 2.6, -h / 3.4);
      ctx.lineTo(-w / 2.6, h / 3.4);
      ctx.quadraticCurveTo(w / 5, h / 2, w / 2, 0);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      // Bright spine + rings
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-w / 2.6, 0);
      ctx.lineTo(w / 2.3, 0);
      ctx.stroke();
      ctx.fillStyle = shade(color, -35);
      ctx.fillRect(-w / 6, -h / 2.6, 2.5, h / 1.3);
      ctx.fillRect(w / 9, -h / 2.9, 2.5, h / 1.45);
      cockpit(ctx, w / 4.2, 0, w / 11, h / 3.6);
    }
  },
  rocket: {
    id: 'rocket',
    name: 'Rocket',
    baseColor: '#f97316',
    width: 42,
    height: 44,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 2, 0, h / 5.5, boost, 18);
      // Fins with gradient + white tips
      for (const dir of [-1, 1]) {
        ctx.fillStyle = shade(color, -20);
        ctx.beginPath();
        ctx.moveTo(-w / 6, dir * h / 5);
        ctx.quadraticCurveTo(-w / 2.2, dir * h / 2.4, -w / 2 - 6, dir * h / 2);
        ctx.lineTo(-w / 2, dir * h / 5.5);
        ctx.closePath();
        ctx.fill();
        outline(ctx, color);
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(-w / 2 - 3, dir * (h / 2 - 3), 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Body
      ctx.fillStyle = hullGradient(ctx, h / 1.8, color);
      ctx.beginPath();
      ctx.moveTo(w / 5, -h / 4.4);
      ctx.lineTo(-w / 2, -h / 4.4);
      ctx.lineTo(-w / 2, h / 4.4);
      ctx.lineTo(w / 5, h / 4.4);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      // Nose cone
      const nose = ctx.createLinearGradient(0, -h / 4.4, 0, h / 4.4);
      nose.addColorStop(0, '#fca5a5');
      nose.addColorStop(0.5, '#dc2626');
      nose.addColorStop(1, '#7f1d1d');
      ctx.fillStyle = nose;
      ctx.beginPath();
      ctx.moveTo(w / 5, -h / 4.4);
      ctx.quadraticCurveTo(w / 2.2, -h / 9, w / 2, 0);
      ctx.quadraticCurveTo(w / 2.2, h / 9, w / 5, h / 4.4);
      ctx.closePath();
      ctx.fill();
      outline(ctx, '#dc2626');
      // White band + stripes
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(w / 11, -h / 4.4, 4, h / 2.2);
      ctx.fillStyle = shade(color, -38);
      ctx.fillRect(-w / 3.4, -h / 4.4, 3, h / 2.2);
      // Porthole with metal rim
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(-w / 9, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      cockpit(ctx, -w / 9, 0, 5.2, 5.2);
      // Exhaust bell
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 6);
      ctx.lineTo(-w / 2 - 5, -h / 4.6);
      ctx.lineTo(-w / 2 - 5, h / 4.6);
      ctx.lineTo(-w / 2, h / 6);
      ctx.closePath();
      ctx.fill();
    }
  },
  batwing: {
    id: 'batwing',
    name: 'Bat Wing',
    baseColor: '#8b5cf6',
    width: 50,
    height: 36,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 4, 0, h / 7, boost, 16);
      // Scalloped bat wings with membrane shading
      for (const dir of [-1, 1]) {
        const grad = ctx.createLinearGradient(0, 0, 0, dir * h / 2);
        grad.addColorStop(0, shade(color, 16));
        grad.addColorStop(1, shade(color, -34));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(w / 4, dir * h / 9);
        ctx.quadraticCurveTo(-w / 12, dir * h / 2.1, -w / 2, dir * h / 2);
        ctx.quadraticCurveTo(-w / 2.7, dir * h / 3.4, -w / 3.2, dir * h / 3.6);
        ctx.quadraticCurveTo(-w / 3.8, dir * h / 4.6, -w / 5.5, dir * h / 4.4);
        ctx.quadraticCurveTo(-w / 6.5, dir * h / 7, 0, dir * h / 8);
        ctx.closePath();
        ctx.fill();
        outline(ctx, color);
        // Wing bone lines
        ctx.strokeStyle = shade(color, -42);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(w / 6, dir * h / 10);
        ctx.quadraticCurveTo(-w / 6, dir * h / 3, -w / 2 + 3, dir * (h / 2 - 2));
        ctx.moveTo(w / 6, dir * h / 10);
        ctx.quadraticCurveTo(-w / 8, dir * h / 4.4, -w / 3.2, dir * h / 3.6);
        ctx.stroke();
        // Claw at wing tip
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.moveTo(-w / 2, dir * h / 2);
        ctx.lineTo(-w / 2 - 5, dir * (h / 2 - 1));
        ctx.lineTo(-w / 2 + 2, dir * (h / 2 - 5));
        ctx.closePath();
        ctx.fill();
      }
      // Body dart with ears
      ctx.fillStyle = hullGradient(ctx, h / 2.4, color);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.quadraticCurveTo(w / 6, -h / 5.5, -w / 4, -h / 7);
      ctx.lineTo(-w / 6, 0);
      ctx.lineTo(-w / 4, h / 7);
      ctx.quadraticCurveTo(w / 6, h / 5.5, w / 2, 0);
      ctx.closePath();
      ctx.fill();
      outline(ctx, color);
      for (const dir of [-1, 1]) {
        ctx.fillStyle = shade(color, -14);
        ctx.beginPath();
        ctx.moveTo(w / 5.5, dir * h / 8);
        ctx.lineTo(w / 7.5, dir * h / 3.6);
        ctx.lineTo(w / 11, dir * h / 9);
        ctx.closePath();
        ctx.fill();
      }
      // Glowing eyes
      ctx.fillStyle = '#fde047';
      ctx.beginPath(); ctx.arc(w / 3.6, -h / 13, 1.9, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(w / 3.6, h / 13, 1.9, 0, Math.PI * 2); ctx.fill();
      cockpit(ctx, w / 8, 0, w / 10, h / 8);
    }
  },
  gem: {
    id: 'gem',
    name: 'Crystal Gem',
    baseColor: '#84cc16',
    width: 36,
    height: 36,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 2, 0, h / 6, boost, 14);
      // Faceted gem: each facet a different shade
      const facets: Array<[string, Array<[number, number]>]> = [
        [shade(color, 42), [[w / 2, 0], [0, -h / 2], [0, 0]]],
        [shade(color, 14), [[w / 2, 0], [0, 0], [0, h / 2]]],
        [shade(color, -6), [[-w / 2, 0], [0, -h / 2], [0, 0]]],
        [shade(color, -34), [[-w / 2, 0], [0, 0], [0, h / 2]]],
      ];
      for (const [fill, pts] of facets) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]);
        ctx.closePath();
        ctx.fill();
      }
      // Inner table facet
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(w / 4.5, 0);
      ctx.lineTo(0, -h / 4.5);
      ctx.lineTo(-w / 4.5, 0);
      ctx.lineTo(0, h / 4.5);
      ctx.closePath();
      ctx.fill();
      // Facet edges + outline
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -h / 2); ctx.lineTo(0, h / 2);
      ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0);
      ctx.moveTo(w / 4.5, 0); ctx.lineTo(0, -h / 4.5);
      ctx.lineTo(-w / 4.5, 0); ctx.lineTo(0, h / 4.5);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(0, h / 2);
      ctx.lineTo(-w / 2, 0);
      ctx.lineTo(0, -h / 2);
      ctx.closePath();
      outline(ctx, color);
      // Sparkle
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      const sx = w / 6, sy = -h / 6, sr = 4.5;
      ctx.moveTo(sx, sy - sr);
      ctx.quadraticCurveTo(sx, sy, sx + sr, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy + sr);
      ctx.quadraticCurveTo(sx, sy, sx - sr, sy);
      ctx.quadraticCurveTo(sx, sy, sx, sy - sr);
      ctx.fill();
      cockpit(ctx, 0, 0, w / 9, h / 9);
    }
  },
  ring: {
    id: 'ring',
    name: 'Ring Runner',
    baseColor: '#0ea5e9',
    width: 44,
    height: 44,
    draw: (ctx, w, h, color, thrusting, boost) => {
      if (thrusting || boost) flame(ctx, -w / 2 + 2, 0, h / 7, boost, 15);
      // Metal ring with radial shading
      const grad = ctx.createRadialGradient(-w / 7, -h / 7, w / 9, 0, 0, w / 2);
      grad.addColorStop(0, shade(color, 48));
      grad.addColorStop(0.55, color);
      grad.addColorStop(1, shade(color, -38));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, w / 2 - 2, 0, Math.PI * 2);
      ctx.arc(0, 0, w / 4.1, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
      // Outer + inner rim strokes
      ctx.strokeStyle = shade(color, -52);
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(0, 0, w / 2 - 2, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, w / 4.1, 0, Math.PI * 2); ctx.stroke();
      // Segment lines + bolts around the ring
      ctx.strokeStyle = shade(color, -40);
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (w / 4.1), Math.sin(a) * (w / 4.1));
        ctx.lineTo(Math.cos(a) * (w / 2 - 2), Math.sin(a) * (w / 2 - 2));
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(Math.cos(a + Math.PI / 8) * (w / 2.75), Math.sin(a + Math.PI / 8) * (w / 2.75), 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Highlight arc
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, w / 2 - 4.5, Math.PI * 1.05, Math.PI * 1.55);
      ctx.stroke();
      // Nose spike
      const spike = ctx.createLinearGradient(0, -6, 0, 6);
      spike.addColorStop(0, '#ffffff');
      spike.addColorStop(1, '#94a3b8');
      ctx.fillStyle = spike;
      ctx.beginPath();
      ctx.moveTo(w / 4.4, -5.5);
      ctx.lineTo(w / 2, 0);
      ctx.lineTo(w / 4.4, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 0.9;
      ctx.stroke();
      // Glowing core
      const core = ctx.createRadialGradient(0, 0, 0, 0, 0, w / 5.5);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.45, '#7dd3fc');
      core.addColorStop(1, 'rgba(14,165,233,0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(0, 0, w / 5.5, 0, Math.PI * 2);
      ctx.fill();
      cockpit(ctx, 0, 0, 3.6, 3.6);
    }
  }
};
