/**
 * Sweeping searchlights on watchtowers, harbour lighthouses and dock cranes.
 *
 * Each light gets a deterministic character from a hash of its prop position and id (sweep speed,
 * phase and arc, intensity, beam width, colour temperature, dust density, and whether it tracks
 * units). Some lights turn to follow a nearby unit the local team can see, hold it lit, then
 * resume sweeping. The controller is stepped once per frame before the point lights are gathered,
 * so a light's ground pool can light the terrain and props under it through the point-light
 * budget, scaled down by the perf governor tier.
 *
 * Render-only: reads props and units, never writes simulation state, and never uses Math.random.
 */

import { TILE_SIZE } from '../math.js';
import { isDeadPropColorStyle } from './programsAndBuffers.js';

export interface SearchlightSweepSpec {
  lanternYOffset: number;
  beamLen: number;
  beamWidth: number;
  color: readonly [number, number, number];
  speed: number;
  oscillate: boolean;
  priority: number;
}

export const SEARCHLIGHT_SWEEP_SPECS: Readonly<Record<string, SearchlightSweepSpec>> = Object.freeze({
  harborBeaconLighthouse: {
    lanternYOffset: 5.2,
    beamLen: 22.0,
    beamWidth: 2.3,
    color: [0.54, 0.94, 1.0],
    speed: 0.82,
    oscillate: false,
    priority: 3,
  },
  searchlightWatchtower: {
    lanternYOffset: 3.16,
    beamLen: 16.5,
    beamWidth: 1.75,
    color: [1.0, 0.84, 0.48],
    speed: 0.65,
    oscillate: true,
    priority: 2,
  },
  watchtower: {
    lanternYOffset: 3.16,
    beamLen: 15.5,
    beamWidth: 1.65,
    color: [1.0, 0.84, 0.48],
    speed: 0.62,
    oscillate: true,
    priority: 2,
  },
  gantryCrane: {
    lanternYOffset: 3.38,
    beamLen: 13.5,
    beamWidth: 1.45,
    color: [0.96, 0.96, 0.84],
    speed: 0.5,
    oscillate: true,
    priority: 1,
  },
  automatedDockCrane: {
    lanternYOffset: 3.0,
    beamLen: 13.5,
    beamWidth: 1.45,
    color: [0.96, 0.96, 0.84],
    speed: 0.5,
    oscillate: true,
    priority: 1,
  },
});

export interface SearchlightPropLike {
  id?: number | string;
  type?: string;
  x?: number;
  z?: number;
  y?: number;
  tx?: number;
  tz?: number;
  yaw?: number;
  scale?: number;
  state?: string;
  colorStyle?: number;
  [key: string]: unknown;
}

export interface SearchlightPropCandidate {
  prop: SearchlightPropLike;
  spec: SearchlightSweepSpec;
  x: number;
  z: number;
}

/**
 * Select active searchlight sweep props (`<= 1` sweep per border/scene cluster of radius 16u),
 * strictly suppressing destroyed props and dead-style (DEAD_COLOR_STYLE = 10) abandoned props.
 */
export function selectSearchlightSweepProps(
  staticProps: readonly SearchlightPropLike[] | null | undefined,
  sceneSpacing = 16.0
): SearchlightPropCandidate[] {
  if (!Array.isArray(staticProps) || staticProps.length === 0) return [];
  const raw: SearchlightPropCandidate[] = [];
  for (let i = 0; i < staticProps.length; i++) {
    const p = staticProps[i];
    if (!p || p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
    const pType = String(p.type || '');
    const spec =
      SEARCHLIGHT_SWEEP_SPECS[pType] || (/watchtower/i.test(pType) ? SEARCHLIGHT_SWEEP_SPECS.watchtower : undefined);
    if (!spec) continue;
    const x = p.x ?? ((p.tx ?? 0) + 0.5) * TILE_SIZE;
    const z = p.z ?? ((p.tz ?? 0) + 0.5) * TILE_SIZE;
    raw.push({ prop: p, spec, x, z });
  }
  raw.sort((a, b) => b.spec.priority - a.spec.priority);
  const minDistSq = sceneSpacing * sceneSpacing;
  const chosen: SearchlightPropCandidate[] = [];
  for (let i = 0; i < raw.length; i++) {
    const cand = raw[i];
    let withinScene = false;
    for (let j = 0; j < chosen.length; j++) {
      const dx = cand.x - chosen[j].x;
      const dz = cand.z - chosen[j].z;
      if (dx * dx + dz * dz < minDistSq) {
        withinScene = true;
        break;
      }
    }
    if (!withinScene) chosen.push(cand);
  }
  return chosen;
}

// ---- Deterministic per-light variety ----

/** Colour temperatures a light can lean toward: cool white, warm sodium, faint teal. */
export const SEARCHLIGHT_TINTS: Readonly<Record<'cool' | 'sodium' | 'teal', readonly [number, number, number]>> =
  Object.freeze({
    cool: [0.86, 0.93, 1.0],
    sodium: [1.0, 0.78, 0.48],
    teal: [0.66, 0.97, 0.92],
  });

export type SearchlightTint = keyof typeof SEARCHLIGHT_TINTS;

export interface SearchlightVariety {
  /** Multiplies the spec sweep speed, 0.6..1.5. */
  speedMul: number;
  /** Sweep phase offset in radians, 0..2pi. */
  phase: number;
  /** Multiplies the oscillation half-arc (0.95 rad), 0.6..1.35. */
  arcMul: number;
  /** Beam and pool brightness, 0.7..1.3. */
  intensity: number;
  /** Multiplies the beam width, 0.8..1.25. */
  widthMul: number;
  tint: SearchlightTint;
  /** Final beam colour: the spec colour pulled 65% toward the tint. */
  color: [number, number, number];
  /** Dust mote density, 0.3..1.0 (scaled by the tier's motes per beam). */
  dust: number;
  /** Whether this light turns to follow units. Lighthouses never do. */
  tracker: boolean;
  /** Max turn rate while acquiring or releasing a target, rad/s, 1.2..2.2. */
  turnRate: number;
  /** Lamp flicker frequency (Hz-ish) and depth. */
  flickerRate: number;
  flickerDepth: number;
  /** Stable seed for shader noise. */
  seed: number;
}

/** 32-bit integer hash of a prop's quantised position and id (no Math.random). */
export function searchlightHash(prop: SearchlightPropLike | null | undefined, x: number, z: number): number {
  let h = 0x811c9dc5 ^ (Math.round(x * 8) | 0);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= Math.round(z * 8) | 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  const id = prop?.id;
  if (typeof id === 'number' && Number.isFinite(id)) {
    h ^= id | 0;
  } else if (typeof id === 'string') {
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

function unitFloat(h: number, salt: number): number {
  let v = Math.imul(h ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  v = Math.imul(v ^ (v >>> 13), 0xc2b2ae35);
  v ^= v >>> 16;
  return (v >>> 0) / 4294967296;
}

/** Track chance by prop family: watchtowers often, cranes sometimes, lighthouses never. */
function trackChance(type: string): number {
  if (type === 'harborBeaconLighthouse') return 0;
  if (/crane/i.test(type)) return 0.35;
  return 0.6;
}

export function searchlightVariety(
  prop: SearchlightPropLike | null | undefined,
  spec: SearchlightSweepSpec,
  x: number,
  z: number
): SearchlightVariety {
  const h = searchlightHash(prop, x, z);
  const type = String(prop?.type || '');
  const tintRoll = unitFloat(h, 6);
  const tint: SearchlightTint =
    type === 'harborBeaconLighthouse'
      ? tintRoll < 0.5
        ? 'cool'
        : 'teal'
      : tintRoll < 0.45
        ? 'cool'
        : tintRoll < 0.8
          ? 'sodium'
          : 'teal';
  const tc = SEARCHLIGHT_TINTS[tint];
  return {
    speedMul: 0.6 + unitFloat(h, 1) * 0.9,
    phase: unitFloat(h, 2) * Math.PI * 2,
    arcMul: 0.6 + unitFloat(h, 3) * 0.75,
    intensity: 0.7 + unitFloat(h, 4) * 0.6,
    widthMul: 0.8 + unitFloat(h, 5) * 0.45,
    tint,
    color: [
      spec.color[0] * 0.35 + tc[0] * 0.65,
      spec.color[1] * 0.35 + tc[1] * 0.65,
      spec.color[2] * 0.35 + tc[2] * 0.65,
    ],
    dust: 0.3 + unitFloat(h, 7) * 0.7,
    tracker: unitFloat(h, 8) < trackChance(type),
    turnRate: 1.2 + unitFloat(h, 9) * 1.0,
    flickerRate: 3.0 + unitFloat(h, 10) * 9.0,
    flickerDepth: 0.02 + unitFloat(h, 11) * 0.06,
    seed: unitFloat(h, 12) * 100.0,
  };
}

// ---- Perf governor budget ----

export interface SearchlightBudget {
  /** Lights that may follow a unit at once (nearest the camera first). */
  maxTracking: number;
  /** Dust motes per beam at full dust density. */
  motesPerBeam: number;
  /** Searchlight pools that add a point light. */
  maxPoolLights: number;
}

const SEARCHLIGHT_BUDGETS: readonly SearchlightBudget[] = Object.freeze([
  Object.freeze({ maxTracking: 4, motesPerBeam: 6, maxPoolLights: 3 }),
  Object.freeze({ maxTracking: 3, motesPerBeam: 3, maxPoolLights: 2 }),
  Object.freeze({ maxTracking: 2, motesPerBeam: 1, maxPoolLights: 1 }),
  Object.freeze({ maxTracking: 1, motesPerBeam: 0, maxPoolLights: 0 }),
  Object.freeze({ maxTracking: 0, motesPerBeam: 0, maxPoolLights: 0 }),
]);

/** Searchlight budget for a perf governor relief level (0 = full quality, 4 = most relief). */
export function searchlightBudget(level: number | null | undefined): SearchlightBudget {
  const l = Math.max(0, Math.min(4, Math.floor(Number.isFinite(level) ? (level as number) : 0)));
  return SEARCHLIGHT_BUDGETS[l];
}

// ---- Target choice ----

export interface SearchlightUnitLike {
  id?: number | string;
  x?: number;
  z?: number;
  prevX?: number;
  prevZ?: number;
  hp?: number;
  team?: number;
  garrisonedIn?: unknown;
  [key: string]: unknown;
}

/**
 * Picks the unit a tracking light should follow: the current target while it stays eligible and
 * within 1.25x range, else the nearest eligible unit in range. `canTrack` decides eligibility and
 * must only accept units the local team can see (friendly, or visible and not concealed).
 */
export function pickSearchlightTarget(
  lampX: number,
  lampZ: number,
  range: number,
  units: readonly (SearchlightUnitLike | null | undefined)[] | null | undefined,
  alpha: number,
  canTrack: (unit: SearchlightUnitLike, wx: number, wz: number) => boolean,
  currentId: number | string | null = null,
  out?: { unit: SearchlightUnitLike; x: number; z: number }
): { unit: SearchlightUnitLike; x: number; z: number } | null {
  if (!Array.isArray(units) || units.length === 0 || !(range > 0)) return null;
  const keepR2 = range * range * 1.5625;
  const pickR2 = range * range;
  let bestUnit: SearchlightUnitLike | null = null;
  let bestX = 0;
  let bestZ = 0;
  let bestD2 = pickR2;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || (u.hp !== undefined && u.hp <= 0) || u.garrisonedIn != null) continue;
    const ux = u.x ?? 0;
    const uz = u.z ?? 0;
    const wx = (u.prevX ?? ux) + (ux - (u.prevX ?? ux)) * alpha;
    const wz = (u.prevZ ?? uz) + (uz - (u.prevZ ?? uz)) * alpha;
    const d2 = (wx - lampX) * (wx - lampX) + (wz - lampZ) * (wz - lampZ);
    if (d2 > keepR2) continue;
    const isCurrent = currentId !== null && u.id === currentId;
    if (!isCurrent && d2 > pickR2) continue;
    if (!canTrack(u, wx, wz)) continue;
    if (isCurrent) {
      if (out) {
        out.unit = u;
        out.x = wx;
        out.z = wz;
        return out;
      }
      return { unit: u, x: wx, z: wz };
    }
    if (d2 < bestD2) {
      bestD2 = d2;
      bestUnit = u;
      bestX = wx;
      bestZ = wz;
    }
  }
  if (!bestUnit) return null;
  if (out) {
    out.unit = bestUnit;
    out.x = bestX;
    out.z = bestZ;
    return out;
  }
  return { unit: bestUnit, x: bestX, z: bestZ };
}

// ---- Controller ----

export interface SearchlightBeam {
  lampX: number;
  lampY: number;
  lampZ: number;
  endX: number;
  endY: number;
  endZ: number;
  /** Ground direction of the beam (radians, x = cos, z = sin). */
  angle: number;
  halfWidth: number;
  color: [number, number, number];
  /** Brightness including flicker. */
  intensity: number;
  /** Dust motes to draw in this beam. */
  motes: number;
  seed: number;
  tracking: boolean;
  /** Ground pool half-width across the beam. */
  poolRadius: number;
}

export interface SearchlightPoolLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
}

export interface SearchlightStepInput {
  props: readonly SearchlightPropLike[] | null | undefined;
  units: readonly (SearchlightUnitLike | null | undefined)[] | null | undefined;
  /** Frame step in seconds; 0 while paused freezes sweeps and easing. */
  dt: number;
  /** Simulation interpolation alpha for unit positions. */
  alpha?: number;
  /** Perf governor relief level. */
  level?: number;
  /** Night amount 0..1 (pools light the ground more at night). */
  night?: number;
  camX?: number;
  camZ?: number;
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number } | null;
  /** Static scenery rule: a lamp shows on explored tiles. */
  isExplored: (wx: number, wz: number) => boolean;
  /** Live vision: pool lights are only added where the ground is visible. */
  isVisible: (wx: number, wz: number) => boolean;
  /** Whether the local team can currently see this unit (see `pickSearchlightTarget`). */
  canTrack: (unit: SearchlightUnitLike, wx: number, wz: number) => boolean;
  sampleHeight: (wx: number, wz: number) => number;
}

interface SearchlightEntry {
  cand: SearchlightPropCandidate;
  variety: SearchlightVariety;
  angle: number | null;
  length: number;
  targetId: number | string | null;
  hold: number;
  /** Locked onto the sweep pattern (not acquiring, holding or releasing a target). */
  locked: boolean;
}

/** Seconds a light holds its last aim after losing a target before it resumes sweeping. */
export const SEARCHLIGHT_HOLD_SECONDS = 1.4;
const OSCILLATE_HALF_ARC = 0.95;

function wrapAngle(a: number): number {
  let v = a % (Math.PI * 2);
  if (v > Math.PI) v -= Math.PI * 2;
  if (v < -Math.PI) v += Math.PI * 2;
  return v;
}

export class SearchlightController {
  beams: SearchlightBeam[] = [];
  poolLights: SearchlightPoolLight[] = [];
  clock = 0;
  private _propsRef: readonly SearchlightPropLike[] | null = null;
  private _propsLen = -1;
  private _entries: SearchlightEntry[] = [];
  private _order: Array<{ e: SearchlightEntry; d2: number }> = [];
  private _orderPool: Array<{ e: SearchlightEntry; d2: number }> = [];
  private _beamPool: SearchlightBeam[] = [];
  private _poolLightPool: SearchlightPoolLight[] = [];
  private _litPool: Array<{ beam: SearchlightBeam; idx: number }> = [];
  private _litScratch: Array<{ beam: SearchlightBeam; idx: number }> = [];
  private _pickScratch: { unit: SearchlightUnitLike; x: number; z: number } = {
    unit: null as unknown as SearchlightUnitLike,
    x: 0,
    z: 0,
  };

  /** Light entries for the current prop list (for tests and debugging). */
  get entries(): readonly SearchlightEntry[] {
    return this._entries;
  }

  private _sync(props: readonly SearchlightPropLike[] | null | undefined): void {
    const list = Array.isArray(props) ? props : null;
    if (list === this._propsRef && (list ? list.length : 0) === this._propsLen) return;
    this._propsRef = list;
    this._propsLen = list ? list.length : 0;
    this._entries = selectSearchlightSweepProps(list).map((cand) => ({
      cand,
      variety: searchlightVariety(cand.prop, cand.spec, cand.x, cand.z),
      angle: null,
      length: cand.spec.beamLen * (cand.prop.scale ?? 1.0),
      targetId: null,
      hold: 0,
      locked: true,
    }));
  }

  step(input: SearchlightStepInput): void {
    this._sync(input.props);
    const dt = Number.isFinite(input.dt) ? Math.max(0, Math.min(0.1, input.dt)) : 0;
    this.clock += dt;
    const alpha = input.alpha ?? 1;
    const budget = searchlightBudget(input.level ?? 0);
    const night = Math.max(0, Math.min(1, input.night ?? 0));
    const camX = input.camX ?? 0;
    const camZ = input.camZ ?? 0;
    const b = input.bounds ?? null;
    this.beams.length = 0;
    this.poolLights.length = 0;

    const order = this._order;
    order.length = 0;
    let orderCursor = 0;
    for (let i = 0; i < this._entries.length; i++) {
      const e = this._entries[i];
      const p = e.cand.prop;
      if (p.state === 'destroyed' || isDeadPropColorStyle(p.colorStyle)) continue;
      const px = e.cand.x;
      const pz = e.cand.z;
      if (b && (px + 28 < b.minX || px - 28 > b.maxX || pz + 28 < b.minZ || pz - 28 > b.maxZ)) continue;
      if (!input.isExplored(px, pz)) continue;
      const d2 = (px - camX) * (px - camX) + (pz - camZ) * (pz - camZ);
      let slot = this._orderPool[orderCursor];
      if (!slot) {
        slot = { e, d2 };
        this._orderPool[orderCursor] = slot;
      } else {
        slot.e = e;
        slot.d2 = d2;
      }
      orderCursor++;
      order.push(slot);
    }
    order.sort((a, c) => a.d2 - c.d2);

    let trackSlots = budget.maxTracking;
    let beamCursor = 0;
    for (let k = 0; k < order.length; k++) {
      const e = order[k].e;
      const { spec, prop: p } = e.cand;
      const v = e.variety;
      const sc = p.scale ?? 1.0;
      const px = e.cand.x;
      const pz = e.cand.z;
      const beamLen = spec.beamLen * sc;
      const speed = spec.speed * v.speedMul;
      const sweepAng = spec.oscillate
        ? (p.yaw ?? 0) + Math.sin(this.clock * speed + v.phase) * OSCILLATE_HALF_ARC * v.arcMul
        : this.clock * speed + v.phase;

      let target: { unit: SearchlightUnitLike; x: number; z: number } | null = null;
      if (v.tracker && trackSlots > 0) {
        target = pickSearchlightTarget(
          px,
          pz,
          beamLen * 1.1,
          input.units,
          alpha,
          input.canTrack,
          e.targetId,
          this._pickScratch
        );
        if (target) trackSlots--;
      }

      let desired: number;
      let desiredLen = beamLen;
      if (target) {
        e.targetId = target.unit.id ?? null;
        e.hold = SEARCHLIGHT_HOLD_SECONDS;
        e.locked = false;
        desired = Math.atan2(target.z - pz, target.x - px);
        desiredLen = Math.max(3.0, Math.min(beamLen * 1.2, Math.hypot(target.x - px, target.z - pz)));
      } else {
        e.targetId = null;
        if (e.hold > 0) {
          e.hold = Math.max(0, e.hold - dt);
          desired = e.angle ?? sweepAng;
          desiredLen = e.length;
        } else {
          desired = sweepAng;
        }
      }

      if (e.angle === null || (e.locked && !target && e.hold <= 0)) {
        e.angle = desired;
      } else {
        const diff = wrapAngle(desired - e.angle);
        const maxStep = v.turnRate * dt;
        const eased = diff * Math.min(1, dt * 5.0);
        e.angle = wrapAngle(e.angle + Math.max(-maxStep, Math.min(maxStep, eased)));
        if (!target && e.hold <= 0 && Math.abs(diff) < 0.03) e.locked = true;
      }
      e.length += (desiredLen - e.length) * Math.min(1, dt * 3.0);

      const angle = e.angle;
      const lampY = (p.y ?? input.sampleHeight(px, pz)) + spec.lanternYOffset * sc;
      const endX = px + Math.cos(angle) * e.length;
      const endZ = pz + Math.sin(angle) * e.length;
      const endY = input.sampleHeight(endX, endZ) + 0.25;
      const flicker = 1.0 + v.flickerDepth * Math.sin(this.clock * v.flickerRate + v.seed) * Math.sin(this.clock * 1.7);
      const halfWidth = spec.beamWidth * sc * v.widthMul;
      const motes = Math.round(budget.motesPerBeam * v.dust);
      const intensity = v.intensity * flicker;
      const tracking = Boolean(target);
      const poolRadius = halfWidth * 1.6 + 0.8;

      let beam = this._beamPool[beamCursor];
      if (!beam) {
        beam = {
          lampX: px,
          lampY,
          lampZ: pz,
          endX,
          endY,
          endZ,
          angle,
          halfWidth,
          color: v.color,
          intensity,
          motes,
          seed: v.seed,
          tracking,
          poolRadius,
        };
        this._beamPool[beamCursor] = beam;
      } else {
        beam.lampX = px;
        beam.lampY = lampY;
        beam.lampZ = pz;
        beam.endX = endX;
        beam.endY = endY;
        beam.endZ = endZ;
        beam.angle = angle;
        beam.halfWidth = halfWidth;
        beam.color = v.color;
        beam.intensity = intensity;
        beam.motes = motes;
        beam.seed = v.seed;
        beam.tracking = tracking;
        beam.poolRadius = poolRadius;
      }
      beamCursor++;
      this.beams.push(beam);
    }

    // Pools that add real light: tracked pools first, then nearest the camera, only on visible ground.
    if (budget.maxPoolLights > 0 && this.beams.length > 0) {
      const lit = this._litScratch;
      lit.length = 0;
      let litCursor = 0;
      for (let i = 0; i < this.beams.length; i++) {
        const beam = this.beams[i];
        if (!input.isVisible(beam.endX, beam.endZ)) continue;
        let slot = this._litPool[litCursor];
        if (!slot) {
          slot = { beam, idx: i };
          this._litPool[litCursor] = slot;
        } else {
          slot.beam = beam;
          slot.idx = i;
        }
        litCursor++;
        lit.push(slot);
      }
      if (lit.length > 1) {
        lit.sort((a, c) => (a.beam.tracking === c.beam.tracking ? a.idx - c.idx : a.beam.tracking ? -1 : 1));
      }
      let plCursor = 0;
      for (let i = 0; i < lit.length && this.poolLights.length < budget.maxPoolLights; i++) {
        const beam = lit[i].beam;
        const plIntensity = 0.9 * beam.intensity * (0.35 + 0.65 * night);
        let pl = this._poolLightPool[plCursor];
        if (!pl) {
          pl = {
            x: beam.endX,
            y: beam.endY + 1.6,
            z: beam.endZ,
            radius: beam.poolRadius * 2.4,
            r: beam.color[0],
            g: beam.color[1],
            b: beam.color[2],
            intensity: plIntensity,
          };
          this._poolLightPool[plCursor] = pl;
        } else {
          pl.x = beam.endX;
          pl.y = beam.endY + 1.6;
          pl.z = beam.endZ;
          pl.radius = beam.poolRadius * 2.4;
          pl.r = beam.color[0];
          pl.g = beam.color[1];
          pl.b = beam.color[2];
          pl.intensity = plIntensity;
        }
        plCursor++;
        this.poolLights.push(pl);
      }
    }
  }
}
