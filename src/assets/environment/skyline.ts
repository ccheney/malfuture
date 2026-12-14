import { BLINK_MODE } from '../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../models.js';
import {
  Workshop,
  install,
  ink,
  iron,
  steel,
  porcelain,
  brass,
  copper,
  glass,
  hull,
  trim,
  primary,
  secondary,
  light,
  amber,
  type Paint,
} from './workshop.js';

// Width and depth refer to the occupied plinth. Shaft setbacks protect the
// neighboring alley and give the crown a clear silhouette from the RTS camera.
const towers = {
  megaTower: [1.92, 1.71, 9.8, 'needle'],
  cyberSpire: [1.88, 1.79, 12.6, 'sail'],
  skylineCitadel: [3.26, 2.73, 11.4, 'gate'],
  megaplexBlock: [3.38, 2.94, 8.24, 'bridge'],
  urbanCanopyBlock: [3.12, 2.7, 6.7, 'garden'],
  pyramidZiggurat: [3.08, 2.8, 6.4, 'step'],
  hexArcology: [2.1, 2.08, 8.1, 'coil'],
  dataMonolith: [1.89, 1.61, 8.65, 'obelisk'],
  vertSignTower: [1.84, 1.67, 7.82, 'lantern'],
  cantileverPlaza: [2.57, 2.21, 6.1, 'offset'],
  skybridgeTwin: [3.44, 2.48, 10.6, 'gate'],
  neoPagoda: [2.04, 2.05, 7.92, 'pagoda'],
  corpPyramid: [3.56, 3.11, 9.15, 'step'],
  serverVault: [2.13, 1.82, 6.3, 'vault'],
  habBlock: [2.13, 1.84, 4.61, 'garden'],
  arcologyBlock: [2.36, 1.96, 5.12, 'offset'],
  neonShantyStack: [2.07, 1.91, 3.92, 'stack'],
  commsRelayTower: [1.81, 1.64, 7.43, 'dish'],
  synthBroadcastSpire: [1.69, 1.54, 6.93, 'coil'],
  auroraExchange: [2.05, 1.89, 14.75, 'needle'],
  slipstreamHotel: [1.97, 1.91, 8.9, 'bridge'],
  zenithObservatory: [2.09, 2.08, 10.3, 'dish'],
  thermalGardens: [2.03, 1.96, 7.28, 'garden'],
  stratusTelecom: [1.84, 1.66, 11.55, 'obelisk'],
  skylineAtrium: [2.04, 1.96, 9.12, 'gate'],
} as const;
export const newTowers = [
  'auroraExchange',
  'slipstreamHotel',
  'zenithObservatory',
  'thermalGardens',
  'stratusTelecom',
  'skylineAtrium',
];
export const towerNames = new Set(Object.keys(towers));
export interface FacadeSign {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  yaw: number;
  slotType: string;
}
export const cityScreens: Record<string, FacadeSign[]> = {};
for (const [id, [w, d, h, form]] of Object.entries(towers)) {
  const tall = form === 'lantern' || form === 'sail' || form === 'obelisk';
  const lobbyH = Math.min(h * 0.175, w * 0.4);
  const lobbyW = Math.min(w * 0.8, lobbyH * 2.04);
  const sideH = Math.min(h * 0.175, d * 0.38);
  const sideW = Math.min(d * 0.76, sideH * 2.04);
  const screens: FacadeSign[] = tall
    ? [
        { x: -w * 0.26, y: h * 0.47, z: d * 0.466, w: w * 0.205, h: h * 0.32, yaw: 0, slotType: 'tall' },
        { x: 0, y: h * 0.192, z: -d * 0.508, w: lobbyW, h: lobbyH, yaw: Math.PI, slotType: 'billboard' },
      ]
    : [
        {
          x: 0,
          y: h * 0.192,
          z: d * 0.508,
          w: lobbyW,
          h: lobbyH,
          yaw: 0,
          slotType: form === 'bridge' ? 'roster' : 'billboard',
        },
        {
          x: 0,
          y: h * 0.192,
          z: -d * 0.508,
          w: lobbyW,
          h: lobbyH,
          yaw: Math.PI,
          slotType: 'billboard',
        },
      ];

  // Side-wall 2:1 billboard mounted flush on the lobby plinth so buildings glow from all camera angles
  if (w >= 1.85 && d >= 1.65) {
    screens.push({
      x: w * 0.508,
      y: h * 0.192,
      z: 0,
      w: sideW,
      h: sideH,
      yaw: Math.PI * 0.5,
      slotType: 'billboard',
    });
  }

  // High skyline crown / skybridge 2:1 billboards visible even from zoomed-out RTS camera height
  if (form === 'bridge' || form === 'gate') {
    const bridgeY = (form === 'gate' ? 0.44 : 0.62) * h;
    const bw = w * 0.62;
    const bh = Math.min(bw * 0.5, h * 0.115);
    screens.push(
      { x: 0, y: bridgeY, z: d * 0.308, w: bw, h: bh, yaw: 0, slotType: 'billboard' },
      { x: 0, y: bridgeY, z: -d * 0.308, w: bw, h: bh, yaw: Math.PI, slotType: 'billboard' }
    );
  } else if (form === 'needle' || form === 'sail' || form === 'obelisk' || form === 'vault') {
    const cw = w * 0.82;
    const ch = Math.min(cw * 0.5, h * 0.125);
    screens.push(
      { x: 0, y: h * 0.67, z: d * 0.478, w: cw, h: ch, yaw: 0, slotType: 'billboard' },
      { x: 0, y: h * 0.67, z: -d * 0.478, w: cw, h: ch, yaw: Math.PI, slotType: 'billboard' }
    );
  } else if (form === 'step' || form === 'pagoda' || form === 'garden' || form === 'offset' || form === 'stack') {
    const lobby = h * 0.21;
    const steps = form === 'pagoda' ? 7 : form === 'garden' ? 4 : 5;
    const dy = (h * 0.95 - lobby) / steps;
    const f1 = form === 'offset' || form === 'stack' ? 0.78 : 0.96 - (form === 'step' ? 0.142 : 0.085);
    const offsetX = form === 'offset' || form === 'stack' ? -w * 0.088 : 0;
    const sw = w * f1 * 0.72;
    const sh = Math.min(sw * 0.5, dy * 0.84);
    screens.push({
      x: offsetX,
      y: lobby + dy * 1.48,
      z: d * f1 * 0.5 + 0.048,
      w: sw,
      h: sh,
      yaw: 0,
      slotType: 'billboard',
    });
  } else if (form === 'coil' || form === 'dish') {
    const cw = w * 0.68;
    const ch = cw * 0.5;
    screens.push({
      x: 0,
      y: h * 0.56,
      z: w * 0.455,
      w: cw,
      h: ch,
      yaw: 0,
      slotType: 'billboard',
    });
  }

  cityScreens[id] = screens;
}
cityScreens.vertSignTower.push(
  { x: 0.46, y: 4.71, z: 0.824, w: 0.39, h: 2.42, yaw: 0, slotType: 'hotel' },
  { x: 0, y: 1.485, z: 0.884, w: 1.382, h: 0.524, yaw: 0, slotType: 'billboard' },
  { x: 0, y: 7.021, z: 0.758, w: 1.081, h: 0.629, yaw: 0, slotType: 'roster' }
);
export function panel(m: Workshop, s: FacadeSign) {
  const { x, y, z, w, h, yaw } = s;
  const nx = Math.sin(yaw);
  const nz = Math.cos(yaw);
  const sideX = Math.abs(nx) > 0.5;
  const boxOriented = (cx: number, cy: number, cz: number, bw: number, bh: number, bd: number, mat: Paint) =>
    sideX ? m.box(cx, cy, cz, bd, bh, bw, mat) : m.box(cx, cy, cz, bw, bh, bd, mat);
  boxOriented(x - nx * 0.078, y, z - nz * 0.078, w + 0.124, h + 0.115, 0.122, ink);
  boxOriented(x, y + h * 0.5 + 0.049, z, 0.89 * w, 0.036, 0.036, primary);
  boxOriented(
    x - Math.cos(yaw) * w * 0.36,
    y - h * 0.5 - 0.053,
    z + Math.sin(yaw) * w * 0.36,
    w * 0.25,
    0.027,
    0.024,
    secondary
  );
  boxOriented(x - nx * 0.022, y, z - nz * 0.022, w, h, 0.014, glass);
  // A geometric fallback when live signs are off.
  for (let i = -2; i <= 2; i++) {
    const along = i * w * 0.13;
    boxOriented(
      x + Math.cos(yaw) * along - nx * 0.01,
      y,
      z - Math.sin(yaw) * along - nz * 0.01,
      w * 0.055,
      h * (i === 0 ? 0.69 : Math.abs(i) === 1 ? 0.44 : 0.25),
      0.006,
      i === 0 ? light : primary
    );
  }
}

function lift(m: Workshop, x: number, y: number, z: number, height: number, glow: Paint) {
  m.box(x, y + height * 0.5, z, 0.169, height, 0.119, ink);
  for (const side of [-1, 1]) m.box(x + side * 0.084, y + height * 0.5, z + 0.054, 0.027, height, 0.032, steel);
  m.box(x, y + height * 0.5, z + 0.067, 0.034, height, 0.038, { ...glow, blinkMode: BLINK_MODE.PIPELINE_PULSE });
}
function tower(id: string, [w, d, h, form]: (typeof towers)[keyof typeof towers], m: Workshop) {
  const primaryFace = form === 'pagoda' ? copper : form === 'garden' ? porcelain : trim;
  const lobby = h * 0.21;
  m.foot(w, d);
  m.course(0, 0.17, 0, w * 0.95, lobby - 0.17, d * 0.93, 0.14, hull);
  m.box(0, 0.41, d * 0.466, w * 0.58, 0.47, 0.06, ink);
  for (let k = -2; k <= 2; k++) m.plate(k * w * 0.101, 0.401, d * 0.5, w * 0.084, 0.36, k === 0 ? glass : amber);
  m.box(0, 0.689, d * 0.476, w * 0.76, 0.069, 0.24, primaryFace);
  m.course(0, lobby - 0.08, 0, w, 0.14, d, 0.14, iron);
  const crown = h * 0.95;
  const center = (crown + lobby) * 0.5,
    rise = crown - lobby;
  switch (form) {
    case 'bridge':
    case 'gate': {
      const big = form === 'gate';
      for (const s of [-1, 1]) {
        const x = s * w * 0.304,
          top = h * (s === 1 && big ? 0.89 : 1);
        m.course(x, lobby, 0, w * 0.328, top - lobby, d * 0.74, w * 0.062, hull);
        m.box(x, top - 0.18, 0, w * 0.345, 0.29, d * 0.76, primaryFace);
        m.box(x, top - 0.371, 0, w * 0.34, 0.056, d * 0.75, primary);
        m.box(x, top + 0.063, 0, w * 0.254, 0.14, d * 0.59, iron);
        lift(m, x + s * w * 0.092, lobby, d * 0.363, top - lobby - 0.27, s === 1 ? primary : secondary);
        m.cells(x, top + 0.134, 0, w * 0.24, d * 0.46);
      }
      for (const level of big ? [0.44, 0.79] : [0.34, 0.62, 0.88]) {
        m.box(0, level * h, 0, w * 0.665, h * 0.079, d * 0.56, iron);
        m.box(0, level * h + 0.05, 0, w * 0.707, h * 0.046, d * 0.585, glass);
        m.box(0, level * h - 0.18, 0, w * 0.695, 0.073, d * 0.598, primary);
      }
      m.mast(-w * 0.31, h + 0.21, 0, 1.46);
      break;
    }
    case 'step':
    case 'pagoda':
    case 'garden':
    case 'offset':
    case 'stack': {
      const steps = form === 'pagoda' ? 7 : form === 'garden' ? 4 : 5,
        dy = rise / steps;
      const offset = form === 'offset' || form === 'stack';
      m.box(0, center, 0, w * 0.36, rise, d * 0.39, ink);
      for (let j = 0; j < steps; j++) {
        const y = lobby + j * dy,
          sgn = j % 2 ? -1 : 1;
        const f = offset ? 0.78 : 0.96 - j * (form === 'step' ? 0.142 : 0.085),
          x = offset ? sgn * w * 0.088 : 0;
        m.course(x, y, 0, w * f, dy - 0.042, d * f, 0.105, hull);
        m.box(x, y + dy - 0.093, 0, w * (f + 0.061), 0.147, d * (f + 0.058), j % 2 === 0 ? primaryFace : iron);
        m.box(x, y + dy - 0.18, 0, w * (f + 0.028), 0.042, d * (f + 0.021), j === steps - 1 ? primary : glass);
        if (form === 'pagoda') {
          m.addPrism(0, y + dy - 0.075, 0, 4, w * f * 0.51, w * f * 0.83, 0.27, { ...iron, aspectZ: d / w });
          m.box(-w * f * 0.51, y + dy - 0.211, 0, 0.055, 0.135, d * f * 1.07, brass);
        } else if (form === 'garden') {
          m.planter(0.03, y + dy - 0.03, d * f * 0.48, w * f * 0.83, 0.24);
        } else if (offset) {
          m.box(x + sgn * w * 0.243, y + dy * 0.48, 0, w * 0.127, dy * 0.89, d * f * 1.04, j % 2 ? iron : primaryFace);
          m.box(x - w * 0.19, y + dy * 0.42, d * f * 0.5, w * 0.25, dy * 0.54, 0.09, j % 2 ? secondary : glass);
        }
      }
      m.vent(0, crown, 0, w * 0.27, d * 0.28);
      m.mast(w * 0.11, crown, 0, h * 0.123);
      break;
    }
    case 'coil':
    case 'dish': {
      const n = form === 'dish' ? 8 : 6;
      m.drum(0, center, 0, w * 0.25, rise, hull, n, w * 0.418);
      for (let i = 0; i < 5; i++) {
        const y = lobby + (rise * (i + 0.4)) / 5,
          r = w * (0.48 - 0.04 * i);
        m.drum(0, y, 0, r, 0.17, iron, n, r * 0.99);
        m.drum(0, y + 0.118, 0, r * 0.97, 0.072, i % 2 ? secondary : primary, n);
        for (let j = 0; j < 3; j++) {
          const a = j * 2.094 + i * 0.42;
          m.box(
            Math.sin(a) * r * 0.94,
            y + rise * 0.072,
            Math.cos(a) * r * 0.94,
            w * 0.16,
            rise * 0.14,
            0.125,
            primaryFace,
            a
          );
        }
      }
      if (form === 'dish') {
        const start = m.vertexCount;
        m.addPrism(0, h * 0.96, 0, 10, w * 0.521, 0.19, 0.51, { ...steel, rot: [0.39, 0, 0] });
        m.drum(0, h, 0, 0.087, 0.65, iron, 6);
        m.drum(0, h + 0.35, 0, 0.114, 0.08, primary);
        m.markSpinRange(start, 2, 0, 0);
      } else m.mast(0, crown, 0, h * 0.234);
      break;
    }
    default: {
      const needle = form === 'needle' || form === 'sail',
        twin = form === 'lantern';
      m.course(0, lobby, 0, w * 0.76, rise * 0.94, d * 0.689, 0.14, hull);
      m.course(-w * 0.071, h * 0.65, -d * 0.06, w * 0.601, h * 0.332, d * 0.664, 0.086, form === 'vault' ? iron : hull);
      m.course(-w * 0.071, h * 0.98, -d * 0.06, w * 0.61, h * 0.027, d * 0.67, 0.12, iron);
      for (const s of [-1, 1]) {
        const top = h * (s < 0 ? 0.74 : needle ? 0.85 : 0.87),
          x = s * w * 0.36;
        m.course(x, lobby, 0, w * 0.178, top - lobby, d * 0.824, 0.074, primaryFace);
        lift(m, x, lobby, d * 0.415, top - lobby, s < 0 ? secondary : primary);
        m.box(x, top, 0, w * 0.183, 0.1, d * 0.836, primary);
        m.box(x, (lobby + top) * 0.5, -d * 0.417, 0.055, top - lobby, 0.047, secondary);
      }
      for (const v of twin ? [0.32, 0.48, 0.68, 0.9] : [0.34, 0.67, 0.89]) {
        const f = v < 0.8 ? 0.925 : 0.79;
        m.course(0, v * h, 0, w * f, 0.14, d * f, 0.12, iron);
        m.course(0, v * h + 0.122, 0, w * (f - 0.015), 0.052, d * (f - 0.015), 0.102, v === 0.67 ? secondary : primary);
      }
      if (needle) {
        const sign = form === 'sail' ? 1 : -1;
        m.addPrism(w * 0.09 * sign, h * 1.02, -0.07, 4, 0.071, w * 0.411, h * 0.25, {
          ...glass,
          topOffsetX: w * 0.17 * sign,
        });
        m.beam([w * 0.28 * sign, h * 0.61, d * 0.365], [w * 0.26 * sign, h * 1.167, 0], 0.083, primary);
        m.mast(w * 0.245 * sign, h * 1.124, 0, 1.67);
      } else {
        m.cells(0, h * 1.001, -0.16, w * 0.465, d * 0.35);
        m.mast(-w * 0.21, h * 1.005, 0.13, 1.18);
        m.box(0.05, h * 0.85, d * 0.381, w * 0.18, h * 0.206, 0.089, primary);
      }
    }
  }
  for (const sign of cityScreens[id]) panel(m, sign);
}

export function buildSkyline(models: ModelMap<CpuMesh>) {
  for (const [id, spec] of Object.entries(towers)) install(models, id, (m) => tower(id, spec, m));
}
