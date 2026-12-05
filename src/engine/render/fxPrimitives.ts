/**
 * Dynamic FX geometry batch primitives (quads, lines, billboards, vertical columns, radar discs),
 * construction scaffolding animation, tactical map markers (salvage relays, scrap ticks, yard brackets,
 * recon discs, satellite sweep, UI ripples/order markers), and FX overlay GL draw pass.
 */

import { TILE_SIZE, clamp } from '../math.js';
import { PALETTE, getPalette } from '../../assets/palette.js';
import { BUILDINGS } from '../../game/config.js';
import { getStarlinkPositions } from '../../game/sim/buildingsAndPowers.js';
import { LAUNCHPAD_STACK } from '../../game/launchpadStack.js';
import { VERTEX_STRIDE_FLOATS } from '../gl.js';
import { getRememberedSalvageNode, getRememberedScrapField } from '../../game/fogMemory.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  isIonStormActive,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { emitSiteMarking, siteMarkingFocus } from './siteMarkings.js';
import type {
  CameraLike,
  CullBounds,
  RenderEntityData,
  RenderSimulationLike,
  RenderUiStateLike,
  RendererContext,
  RgbTuple,
} from './programsAndBuffers.js';

function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

function strVal(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

const STARLINK_GLINT_COL: RgbTuple = [0.85, 0.99, 1.0];
const STARLINK_WING_COL: RgbTuple = [0.16, 0.72, 1.0];
const STARLINK_LASER_COL: RgbTuple = [0.25, 0.96, 1.0];
const FLAME_CORE_COL: RgbTuple = [1.0, 0.94, 0.72];
const FLAME_OUTER_COL: RgbTuple = [1.0, 0.48, 0.12];
const VACUUM_CORE_COL: RgbTuple = [0.76, 0.96, 1.0];
const VACUUM_OUTER_COL: RgbTuple = [0.28, 0.66, 1.0];
const LANDING_GOLD_COL: RgbTuple = [1.0, 0.84, 0.38];
const REENTRY_PLASMA_COL: RgbTuple = [1.0, 0.56, 0.14];
const REENTRY_CRIMSON_COL: RgbTuple = [1.0, 0.22, 0.08];

function pushAlignedGroundQuad(
  ctx: RendererContext,
  cx: number,
  y: number,
  cz: number,
  halfW: number,
  halfD: number,
  col: RgbTuple,
  emissive: number,
  alpha: number,
  mode: number,
  skipDepth = 0,
  paramY = 1,
  paramZ = 0
): void {
  ctx._pushFxQuadRaw(
    cx - halfW,
    y,
    cz - halfD,
    cx + halfW,
    y,
    cz - halfD,
    cx + halfW,
    y,
    cz + halfD,
    cx - halfW,
    y,
    cz + halfD,
    col[0],
    col[1],
    col[2],
    emissive,
    alpha,
    mode,
    skipDepth,
    paramY,
    paramZ
  );
}

const FACTION_FX_GLASSBONE = {
  primary: [0.16, 0.92, 1.0] as RgbTuple,
  core: [0.8, 0.98, 1.0] as RgbTuple,
  trail: [0.1, 0.58, 1.0] as RgbTuple,
};
const FACTION_FX_CHITIN = {
  primary: [0.78, 0.26, 1.0] as RgbTuple,
  core: [0.64, 1.0, 0.22] as RgbTuple,
  trail: [0.78, 0.26, 1.0] as RgbTuple,
};
const FACTION_FX_IRONBLOOM = {
  primary: [1.0, 0.6, 0.14] as RgbTuple,
  core: [1.0, 0.9, 0.44] as RgbTuple,
  trail: [0.96, 0.44, 0.1] as RgbTuple,
};

export const fxPrimitivesMethods = {
  _getFactionFxPalette(
    this: RendererContext,
    faction = 'ironbloom'
  ): { primary: RgbTuple; core: RgbTuple; trail: RgbTuple } {
    if (faction === 'glassbone') return FACTION_FX_GLASSBONE;
    if (faction === 'chitin') return FACTION_FX_CHITIN;
    return FACTION_FX_IRONBLOOM;
  },

  _ensureFxCapacity(this: RendererContext, extraVerts: number, extraIndices: number): void {
    if (this._fxVertCount + extraVerts > this._fxVerts.length / VERTEX_STRIDE_FLOATS) {
      const next = new Float32Array(this._fxVerts.length * 2);
      next.set(this._fxVerts);
      this._fxVerts = next;
    }
    if (this._fxIndexCount + extraIndices > this._fxIndices.length) {
      const next = new Uint32Array(this._fxIndices.length * 2);
      next.set(this._fxIndices);
      this._fxIndices = next;
    }
  },

  _pushFxVert(
    this: RendererContext,
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    r: number,
    g: number,
    b: number,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): number {
    const o = this._fxVertCount * VERTEX_STRIDE_FLOATS;
    const arr = this._fxVerts;
    arr[o] = x;
    arr[o + 1] = y;
    arr[o + 2] = z;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
    arr[o + 6] = u;
    arr[o + 7] = v;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;
    return this._fxVertCount++;
  },

  _pushFxQuadRaw(
    this: RendererContext,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    r: number,
    g: number,
    b: number,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    this._ensureFxCapacity(4, 6);
    const vBase = this._fxVertCount;
    let o = vBase * VERTEX_STRIDE_FLOATS;
    const arr = this._fxVerts;

    arr[o] = x0;
    arr[o + 1] = y0;
    arr[o + 2] = z0;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
    arr[o + 6] = 0;
    arr[o + 7] = 0;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;

    o += VERTEX_STRIDE_FLOATS;
    arr[o] = x1;
    arr[o + 1] = y1;
    arr[o + 2] = z1;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
    arr[o + 6] = 1;
    arr[o + 7] = 0;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;

    o += VERTEX_STRIDE_FLOATS;
    arr[o] = x2;
    arr[o + 1] = y2;
    arr[o + 2] = z2;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
    arr[o + 6] = 1;
    arr[o + 7] = 1;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;

    o += VERTEX_STRIDE_FLOATS;
    arr[o] = x3;
    arr[o + 1] = y3;
    arr[o + 2] = z3;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
    arr[o + 6] = 0;
    arr[o + 7] = 1;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;

    this._fxVertCount = vBase + 4;
    const idx = this._fxIndices;
    let ii = this._fxIndexCount;
    idx[ii++] = vBase;
    idx[ii++] = vBase + 1;
    idx[ii++] = vBase + 2;
    idx[ii++] = vBase;
    idx[ii++] = vBase + 2;
    idx[ii++] = vBase + 3;
    this._fxIndexCount = ii;
  },

  _pushFxQuad(
    this: RendererContext,
    p0: readonly [number, number, number] | number[],
    p1: readonly [number, number, number] | number[],
    p2: readonly [number, number, number] | number[],
    p3: readonly [number, number, number] | number[],
    col: RgbTuple,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    this._pushFxQuadRaw(
      p0[0],
      p0[1],
      p0[2],
      p1[0],
      p1[1],
      p1[2],
      p2[0],
      p2[1],
      p2[2],
      p3[0],
      p3[1],
      p3[2],
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
  },

  _pushRadarDisc(
    this: RendererContext,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    sweepSpeed = 1.25,
    sweepPhase = 0.0
  ): void {
    this._pushFxQuadRaw(
      cx - radius,
      cy,
      cz - radius,
      cx + radius,
      cy,
      cz - radius,
      cx + radius,
      cy,
      cz + radius,
      cx - radius,
      cy,
      cz + radius,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      7.0,
      1,
      sweepSpeed,
      sweepPhase
    );
  },

  _pushRadarContactPings(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    cx: number,
    cz: number,
    radius: number,
    sweepAngle: number,
    camera: CameraLike
  ): void {
    const r2 = radius * radius;
    const TWO_PI = Math.PI * 2;
    const emitBlip = (ex: number, ez: number, isBuilding: boolean): void => {
      const dx = ex - cx;
      const dz = ez - cz;
      if (dx * dx + dz * dz > r2) return;
      const ang = Math.atan2(dz, dx);
      let delta = (sweepAngle - ang) % TWO_PI;
      if (delta < 0) delta += TWO_PI;
      if (delta > 1.35) return;

      const glow = Math.exp(-delta * 2.2) * (1.0 - clamp((delta - 1.0) / 0.35, 0, 1));
      if (glow < 0.08) return;
      const by = this.sampleTerrainHeight(ex, ez) + (isBuilding ? 1.4 : 0.85);
      const pingR = (isBuilding ? 1.05 : 0.72) * (0.75 + (1.0 - glow) * 0.55);
      const alertRed = getPalette().fx.attackRed;
      // Bright phosphor contact blip + expanding target ring
      this._pushBillboardQuad(
        ex,
        by,
        ez,
        0.42 * (0.6 + 0.5 * glow),
        0.42 * (0.6 + 0.5 * glow),
        camera,
        alertRed,
        2.2,
        glow * 0.95,
        1.0
      );
      pushAlignedGroundQuad(this, ex, by - 0.55, ez, pingR, pingR, alertRed, 1.8, glow * 0.85, 3.0, 1);
    };

    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const visSim = sim as unknown as VisibilitySimLike | null | undefined;
    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || u.dead || (u.hp ?? 0) <= 0 || this._isFriendlyTeam(sim, numVal(u.team, 0))) continue;
      if (isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, this.ignoreFog)) continue;
      emitBlip(u.x ?? 0, u.z ?? 0, false);
    }
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || b.dead || (b.hp ?? 0) <= 0 || this._isFriendlyTeam(sim, numVal(b.team, 0))) continue;
      if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, this.ignoreFog))
        continue;
      emitBlip(b.x ?? 0, b.z ?? 0, true);
    }
  },

  _pushGroundLine(
    this: RendererContext,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    halfWidth: number,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    skipDepth = 0
  ): void {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;
    this._pushFxQuadRaw(
      ax - px,
      ay,
      az - pz,
      ax + px,
      ay,
      az + pz,
      bx + px,
      by,
      bz + pz,
      bx - px,
      by,
      bz - pz,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      0.0,
      skipDepth
    );
  },

  _pushTaperedBeam(
    this: RendererContext,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    widthA: number,
    widthB: number,
    camera: CameraLike,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0,
    phaseSeed = 0
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const dirX = dx / len;
    const dirY = dy / len;
    const dirZ = dz / len;

    const v = camera.view;
    const camX = v[2];
    const camY = v[6];
    const camZ = v[10];

    // Screen-aligned perpendicular = normalize(dir x camForward)
    let px = dirY * camZ - dirZ * camY;
    let py = dirZ * camX - dirX * camZ;
    let pz = dirX * camY - dirY * camX;
    let pLen = Math.hypot(px, py, pz);
    if (pLen < 1e-4) {
      px = v[0];
      py = v[4];
      pz = v[8];
      pLen = Math.hypot(px, py, pz) || 1;
    }
    px /= pLen;
    py /= pLen;
    pz /= pLen;

    this._pushFxQuadRaw(
      ax - px * widthA,
      ay - py * widthA,
      az - pz * widthA,
      ax + px * widthA,
      ay + py * widthA,
      az + pz * widthA,
      bx + px * widthB,
      by + py * widthB,
      bz + pz * widthB,
      bx - px * widthB,
      by - py * widthB,
      bz - pz * widthB,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      phaseSeed,
      0
    );
  },

  _pushOrbitalContactPings(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    cx: number,
    cz: number,
    dirX: number,
    dirZ: number,
    halfW: number,
    halfL: number,
    time: number,
    camera: CameraLike
  ): void {
    const perpX = -dirZ;
    const perpZ = dirX;
    const subPos = (time * 0.52) % 1.0;
    const emitBlip = (ex: number, ez: number, isBuilding: boolean): void => {
      const dx = ex - cx;
      const dz = ez - cz;
      const u = dx * perpX + dz * perpZ;
      const v = dx * dirX + dz * dirZ;
      if (Math.abs(u) > halfW * 0.92 || Math.abs(v) > halfL * 0.9) return;

      const vNorm = (v / Math.max(1, halfL)) * 0.5 + 0.5;
      let delta = vNorm - subPos;
      if (delta < 0) delta += 1.0;
      const glow = Math.max(0.22, Math.exp(-delta * 5.2));
      const by = this.sampleTerrainHeight(ex, ez) + (isBuilding ? 1.4 : 0.85);
      const pingR = (isBuilding ? 1.05 : 0.72) * (0.8 + (1.0 - glow) * 0.45);
      const alertRed = getPalette().fx.attackRed;
      this._pushBillboardQuad(
        ex,
        by,
        ez,
        0.4 * (0.65 + 0.45 * glow),
        0.4 * (0.65 + 0.45 * glow),
        camera,
        alertRed,
        2.2,
        glow * 0.92,
        1.0,
        1
      );
      pushAlignedGroundQuad(this, ex, by - 0.55, ez, pingR, pingR, alertRed, 1.8, glow * 0.78, 3.0, 1);
    };

    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const visSim = sim as unknown as VisibilitySimLike | null | undefined;
    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || u.dead || (u.hp ?? 0) <= 0 || this._isFriendlyTeam(sim, numVal(u.team, 0))) continue;
      if (isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, this.ignoreFog)) continue;
      emitBlip(u.x ?? 0, u.z ?? 0, false);
    }
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || b.dead || (b.hp ?? 0) <= 0 || this._isFriendlyTeam(sim, numVal(b.team, 0))) continue;
      if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, this.ignoreFog))
        continue;
      emitBlip(b.x ?? 0, b.z ?? 0, true);
    }
  },

  _pushOrbitalSatSwath(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    sat: NonNullable<RenderSimulationLike['orbitalSat']>,
    camera: CameraLike,
    time: number
  ): void {
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const satTeam = sat.team ?? localTeam;
    const researchSet = sim?.teams?.[satTeam]?.research as Set<string> | undefined;
    const hasOptics = Boolean(researchSet?.has?.('upg_sat_optics'));
    const sr = (hasOptics ? 30 : sat.radiusTiles || 22) * TILE_SIZE * 0.48;
    const hw = sr * 1.12;
    const hl = sr * 0.82;

    const dxRaw = (sat.endX ?? sat.x + 1) - (sat.startX ?? sat.x);
    const dzRaw = (sat.endZ ?? sat.z - 1) - (sat.startZ ?? sat.z);
    const dLen = Math.hypot(dxRaw, dzRaw);
    const dirX = dLen > 0.01 ? dxRaw / dLen : Math.SQRT1_2;
    const dirZ = dLen > 0.01 ? dzRaw / dLen : -Math.SQRT1_2;
    const perpX = -dirZ;
    const perpZ = dirX;

    const prog = sat.progress ?? 0.5;
    const isFinalPass = (sat.passesRemaining ?? 1) <= 1;
    const nodeFade = isFinalPass
      ? clamp(prog / 0.05, 0.0, 1.0)
      : clamp(Math.min(prog / 0.05, (1.0 - prog) / 0.05), 0.0, 1.0);
    if (nodeFade < 0.01) return;
    // Fade/flicker the ground SAR scan beam from 68% -> 75% on final pass to telegraph burn-up
    const decayFlicker =
      isFinalPass && prog > 0.68 ? clamp((0.75 - prog) / 0.07, 0.08, 1.0) * (0.72 + 0.28 * Math.sin(time * 36.0)) : 1.0;
    const edgeFade = nodeFade * decayFlicker;

    const sy = this.sampleTerrainHeight(sat.x, sat.z) + 0.18;

    // 1. Oriented Mode 15 LEO Starlink Phased-Array SAR Swath on ground (U = cross-track, V = along-track)
    const vm = PALETTE.vitrix.voltaicMid;
    this._pushFxQuadRaw(
      sat.x - perpX * hw - dirX * hl,
      sy,
      sat.z - perpZ * hw - dirZ * hl,
      sat.x + perpX * hw - dirX * hl,
      sy,
      sat.z + perpZ * hw - dirZ * hl,
      sat.x + perpX * hw + dirX * hl,
      sy,
      sat.z + perpZ * hw + dirZ * hl,
      sat.x - perpX * hw + dirX * hl,
      sy,
      sat.z - perpZ * hw + dirZ * hl,
      vm[0],
      vm[1],
      vm[2],
      1.25,
      0.74 * edgeFade,
      15.0,
      1,
      1.0,
      edgeFade
    );

    // 2. Subtle ground-track guide vector extending ahead & behind the swath
    const trackExtent = sr * 1.55;
    const tx0 = sat.x - dirX * trackExtent;
    const tz0 = sat.z - dirZ * trackExtent;
    const tx1 = sat.x + dirX * trackExtent;
    const tz1 = sat.z + dirZ * trackExtent;
    this._pushGroundLine(
      tx0,
      this.sampleTerrainHeight(tx0, tz0) + 0.16,
      tz0,
      tx1,
      this.sampleTerrainHeight(tx1, tz1) + 0.16,
      tz1,
      0.11,
      PALETTE.vitrix.voltaicMid,
      1.15,
      0.16 * edgeFade,
      1
    );

    // 3. Gossamer Mode 16 atmospheric downlink beam curtains from high orbit onto the leading SAR bar
    const leadX = sat.x + dirX * (hl * 0.76);
    const leadZ = sat.z + dirZ * (hl * 0.76);
    const leadY = this.sampleTerrainHeight(leadX, leadZ) + 0.22;
    const skyY = leadY + 56.0;
    const slantX = leadX + dirX * 10.0;
    const slantZ = leadZ + dirZ * 10.0;
    const beamHW = hw * 0.88;
    const beamTopHW = hw * 0.24;
    const vc = PALETTE.vitrix.voltaicCore;
    this._pushFxQuadRaw(
      leadX - perpX * beamHW,
      leadY,
      leadZ - perpZ * beamHW,
      leadX + perpX * beamHW,
      leadY,
      leadZ + perpZ * beamHW,
      slantX + perpX * beamTopHW,
      skyY,
      slantZ + perpZ * beamTopHW,
      slantX - perpX * beamTopHW,
      skyY,
      slantZ - perpZ * beamTopHW,
      vc[0],
      vc[1],
      vc[2],
      1.4,
      0.15 * edgeFade,
      16.0,
      1
    );
    const secHW = hw * 0.48;
    const secTopHW = hw * 0.14;
    this._pushFxQuadRaw(
      leadX - dirX * secHW,
      leadY,
      leadZ - dirZ * secHW,
      leadX + dirX * secHW,
      leadY,
      leadZ + dirZ * secHW,
      slantX + dirX * secTopHW,
      skyY,
      slantZ + dirZ * secTopHW,
      slantX - dirX * secTopHW,
      skyY,
      slantZ - dirZ * secTopHW,
      vm[0],
      vm[1],
      vm[2],
      1.3,
      0.09 * edgeFade,
      16.0,
      1
    );

    // 4. High-altitude 5-node Starlink orbital train + solar wings + optical laser links
    const satAltY = sy + 26.0;
    const glintCol = STARLINK_GLINT_COL;
    const wingCol = STARLINK_WING_COL;
    const laserCol = STARLINK_LASER_COL;
    const nodes = getStarlinkPositions({
      x: sat.x,
      z: sat.z,
      progress: prog,
      startX: sat.startX,
      startZ: sat.startZ,
      endX: sat.endX,
      endZ: sat.endZ,
      satCount: sat.satCount,
    });
    let prevX = 0;
    let prevY = 0;
    let prevZ = 0;
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k];
      const gx = n.x;
      const gz = n.z;
      const gy = satAltY + (k % 2 === 0 ? 0.9 : 0.0);
      const coreSize = k === 0 ? 0.62 : 0.46;
      this._pushBillboardQuad(gx, gy, gz, coreSize, coreSize, camera, glintCol, 2.35, 0.92 * nodeFade, 1.0, 1);
      // Faint downlink beam thread tying orbital nodes directly to the scanning SAR swath
      if (k === 0 || k === 2) {
        this._pushGroundLine(
          gx,
          gy,
          gz,
          sat.x + (k === 0 ? dirX * hl * 0.45 : -dirX * hl * 0.25),
          sy,
          sat.z + (k === 0 ? dirZ * hl * 0.45 : -dirZ * hl * 0.25),
          0.07,
          laserCol,
          1.4,
          0.14 * edgeFade,
          1
        );
      }
      // Twin Starlink solar-array wing panels
      const wingSpan = 1.65;
      const wingChord = 0.34;
      this._pushFxQuadRaw(
        gx - perpX * wingSpan - dirX * wingChord,
        gy,
        gz - perpZ * wingSpan - dirZ * wingChord,
        gx - perpX * 0.38 - dirX * wingChord,
        gy,
        gz - perpZ * 0.38 - dirZ * wingChord,
        gx - perpX * 0.38 + dirX * wingChord,
        gy,
        gz - perpZ * 0.38 + dirZ * wingChord,
        gx - perpX * wingSpan + dirX * wingChord,
        gy,
        gz - perpZ * wingSpan + dirZ * wingChord,
        wingCol[0],
        wingCol[1],
        wingCol[2],
        1.4,
        0.78 * nodeFade,
        0.0,
        1
      );
      this._pushFxQuadRaw(
        gx + perpX * 0.38 - dirX * wingChord,
        gy,
        gz + perpZ * 0.38 - dirZ * wingChord,
        gx + perpX * wingSpan - dirX * wingChord,
        gy,
        gz + perpZ * wingSpan - dirZ * wingChord,
        gx + perpX * wingSpan + dirX * wingChord,
        gy,
        gz + perpZ * wingSpan + dirZ * wingChord,
        gx + perpX * 0.38 + dirX * wingChord,
        gy,
        gz + perpZ * 0.38 + dirZ * wingChord,
        wingCol[0],
        wingCol[1],
        wingCol[2],
        1.4,
        0.78 * nodeFade,
        0.0,
        1
      );
      // Faint orbital micro-wake behind each constellation node
      this._pushGroundLine(
        gx - dirX * 6.0,
        gy,
        gz - dirZ * 6.0,
        gx,
        gy,
        gz,
        0.08,
        PALETTE.vitrix.voltaicCore,
        1.65,
        0.38 * nodeFade,
        1
      );
      // Inter-satellite optical laser link
      if (k > 0) {
        this._pushGroundLine(prevX, prevY, prevZ, gx, gy, gz, 0.055, laserCol, 1.9, 0.46 * nodeFade, 1);
      }
      prevX = gx;
      prevY = gy;
      prevZ = gz;
    }

    // 5. Synchronized SAR target-lock contact pings for enemies inside the swath
    this._pushOrbitalContactPings(sim, sat.x, sat.z, dirX, dirZ, hw, hl, time, camera);
  },

  _pushOrbitalLaunchAndBurnupFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number
  ): void {
    const sats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
    if (!sats.length) return;

    const flameCore = FLAME_CORE_COL;
    const flameOuter = FLAME_OUTER_COL;
    const vacuumCore = VACUUM_CORE_COL;
    const vacuumOuter = VACUUM_OUTER_COL;
    const landingGold = LANDING_GOLD_COL;
    const reEntryPlasma = REENTRY_PLASMA_COL;
    const reEntryCrimson = REENTRY_CRIMSON_COL;

    // Cryogenic pad venting wisps while stacked and armed for launch
    const buildings = sim?.buildings || [];
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      if (!b || (b.hp ?? 0) <= 0 || b.type !== 'launchpad' || (b.buildProgress ?? 1) < 0.99) continue;
      if (b.rocketStage !== 'ready_to_launch') continue;
      const bTeam = numVal(b.team, 0);
      if (!this._isFriendlyTeam(sim, bTeam) && !this._isBuildingExplored(sim, b.tx ?? 0, b.tz ?? 0, 4, 4)) continue;
      if (this._randP() < 0.32) {
        const bx = numVal(b.x, 0);
        const bz = numVal(b.z, 0);
        const vyOff = 1.6 + this._randP() * 3.4;
        const ang = this._randP() * Math.PI * 2;
        this._pushParticle({
          kind: 'smoke',
          x: bx + Math.cos(ang) * 0.45,
          y: (b.y ?? this.sampleTerrainHeight(bx, bz)) + vyOff,
          z: bz + Math.sin(ang) * 0.45,
          vx: Math.cos(ang) * 0.55 + 0.35,
          vy: 0.45 + this._randP() * 0.45,
          vz: Math.sin(ang) * 0.55,
          size: 0.28,
          endSize: 0.95,
          life: 0.95,
          maxLife: 0.95,
          gravity: -0.2,
          drag: 1.6,
          bounce: 0.0,
          rot: this._randP() * Math.PI * 2,
          vrot: 1.2,
          r: 0.86,
          g: 0.94,
          b: 1.0,
          emissive: 0.45,
          alpha: 0.3,
          fxMode: 1.0,
        });
      }
    }

    const drawStagePlume = (
      stage: {
        x: number;
        y: number;
        z: number;
        yaw: number;
        pitch: number;
        throttle: number;
        flameKind: string;
        crashed?: boolean;
        visible?: boolean;
      },
      seedIdx: number,
      baseLen: number
    ): void => {
      if (!stage || stage.crashed || stage.visible === false) return;
      const sinP = Math.sin(stage.pitch || 0);
      const cosP = Math.cos(stage.pitch || 0);
      const ux = Math.sin(stage.yaw || 0);
      const uz = Math.cos(stage.yaw || 0);
      const ex = -ux * sinP;
      const ey = -cosP;
      const ez = -uz * sinP;
      const groundY = this.sampleTerrainHeight(stage.x, stage.z);
      const alt = Math.max(0, stage.y - groundY);
      const flicker = 0.85 + 0.15 * Math.sin(time * 28.0 + seedIdx * 2.1);

      if (stage.flameKind === 'reentry_plasma' && stage.throttle > 0.05) {
        // Belly thermal shield plasma glow (+Z local belly faces down during +80 deg pitch)
        const bx = stage.x + ux * cosP * 0.42;
        const by = stage.y - sinP * 0.42;
        const bz = stage.z + uz * cosP * 0.42;
        const pScale = stage.throttle;
        this._pushBillboardQuad(
          bx,
          by,
          bz,
          1.45 * flicker * pScale,
          1.45 * flicker * pScale,
          camera,
          reEntryPlasma,
          3.4,
          0.78 * pScale,
          1.0,
          1
        );
        this._pushBillboardQuad(
          bx,
          by,
          bz,
          2.25 * flicker * pScale,
          2.25 * flicker * pScale,
          camera,
          reEntryCrimson,
          2.4,
          0.42 * pScale,
          1.0,
          1
        );
        this._pushTaperedBeam(
          bx,
          by,
          bz,
          bx + ux * 2.4,
          by + 2.8,
          bz + uz * 2.4,
          0.78 * pScale,
          0.12,
          camera,
          reEntryPlasma,
          2.9,
          0.65 * pScale,
          1
        );
        if (this._randP() < 0.65) {
          this._pushParticle({
            kind: 'spark',
            x: bx + (this._randP() - 0.5) * 0.7,
            y: by + (this._randP() - 0.5) * 0.4,
            z: bz + (this._randP() - 0.5) * 0.7,
            vx: ux * (2.2 + this._randP() * 2.5) + (this._randP() - 0.5) * 1.4,
            vy: 1.8 + this._randP() * 2.2,
            vz: uz * (2.2 + this._randP() * 2.5) + (this._randP() - 0.5) * 1.4,
            size: 0.24,
            endSize: 0.05,
            life: 0.48,
            maxLife: 0.48,
            gravity: 1.5,
            drag: 1.4,
            bounce: 0,
            rot: 0,
            vrot: 4.0,
            r: 1.0,
            g: 0.52,
            b: 0.14,
            emissive: 3.0,
            alpha: 0.9 * pScale,
            fxMode: 1.0,
          });
        }
        return;
      }

      const thr = stage.throttle || 0;
      if (thr <= 0.02 || stage.flameKind === 'none') return;

      const isVac = stage.flameKind === 'vacuum_cyan';
      const isLand = stage.flameKind === 'landing_gold';
      const outerCol = isVac ? vacuumOuter : isLand ? flameOuter : flameOuter;
      const coreCol = isVac ? vacuumCore : isLand ? landingGold : flameCore;
      const plumeLen = clamp(baseLen * (0.45 + 0.55 * thr) * flicker, 1.2, Math.max(1.2, alt * 0.92));
      const tx = stage.x + ex * plumeLen;
      const ty = Math.max(groundY + 0.15, stage.y + ey * plumeLen);
      const tz = stage.z + ez * plumeLen;

      this._pushTaperedBeam(
        stage.x,
        stage.y,
        stage.z,
        tx,
        ty,
        tz,
        (isVac ? 0.52 : 0.76) * flicker,
        (isVac ? 0.92 : 0.28) * flicker,
        camera,
        outerCol,
        isVac ? 3.1 : 2.9,
        0.88 * thr,
        1
      );
      this._pushTaperedBeam(
        stage.x,
        stage.y,
        stage.z,
        stage.x + ex * (plumeLen * 0.58),
        Math.max(groundY + 0.2, stage.y + ey * (plumeLen * 0.58)),
        stage.z + ez * (plumeLen * 0.58),
        (isVac ? 0.3 : 0.4) * flicker,
        0.14 * flicker,
        camera,
        coreCol,
        3.6,
        0.95 * thr,
        1
      );
      this._pushBillboardQuad(
        stage.x + ex * 0.15,
        Math.max(groundY + 0.3, stage.y + ey * 0.15),
        stage.z + ez * 0.15,
        1.15 * flicker,
        1.15 * flicker,
        camera,
        coreCol,
        3.2,
        0.9 * thr,
        1.0,
        0
      );

      if (alt < 12.0 && !isVac) {
        const padFade = (1.0 - alt / 12.0) * thr;
        const shockR = 2.4 + alt * 0.55;
        const gy = groundY + 0.24;
        pushAlignedGroundQuad(this, stage.x, gy, stage.z, shockR, shockR, flameOuter, 2.1, 0.46 * padFade, 2.0, 0);
      }

      if (this._randP() < 0.72 * thr) {
        const ang = this._randP() * Math.PI * 2;
        const radSpd = 0.6 + this._randP() * 2.2;
        this._pushParticle({
          kind: 'spark',
          x: stage.x + (this._randP() - 0.5) * 0.5,
          y: Math.max(groundY + 0.3, stage.y + ey * 0.4),
          z: stage.z + (this._randP() - 0.5) * 0.5,
          vx: ex * 3.5 + Math.cos(ang) * radSpd,
          vy: ey * 3.5,
          vz: ez * 3.5 + Math.sin(ang) * radSpd,
          size: 0.26,
          endSize: 0.08,
          life: 0.4,
          maxLife: 0.4,
          gravity: 3.0,
          drag: 1.8,
          bounce: 0.25,
          rot: this._randP() * Math.PI * 2,
          vrot: 5.0,
          r: coreCol[0],
          g: coreCol[1],
          b: coreCol[2],
          emissive: 2.8,
          alpha: 0.95,
          fxMode: 1.0,
        });
      }
      if (!isVac && alt < 10.0 && this._randP() < 0.6 * thr) {
        const ang = this._randP() * Math.PI * 2;
        const radSpd = 2.4 + this._randP() * 3.4;
        this._pushParticle({
          kind: 'smoke',
          x: stage.x + Math.cos(ang) * 0.4,
          y: groundY + 0.6,
          z: stage.z + Math.sin(ang) * 0.4,
          vx: Math.cos(ang) * radSpd,
          vy: 0.8 + this._randP() * 1.3,
          vz: Math.sin(ang) * radSpd,
          size: 0.95,
          endSize: 2.35,
          life: 0.85,
          maxLife: 0.85,
          gravity: -0.5,
          drag: 2.4,
          bounce: 0.1,
          rot: this._randP() * Math.PI * 2,
          vrot: 1.6,
          r: 0.82,
          g: 0.84,
          b: 0.88,
          emissive: 0.3,
          alpha: 0.42,
          fxMode: 1.0,
        });
      }
    };

    for (let sIdx = 0; sIdx < sats.length; sIdx++) {
      const sat = sats[sIdx];
      if (!sat) continue;

      // Two-stage Starship flight FX (directional plumes, stage-sep ring, 5 ejected pods, catch sparks)
      const rockets = sat.launchingRockets || [];
      for (let i = 0; i < rockets.length; i++) {
        const r = rockets[i];
        if (!r) continue;
        const rTeam = numVal(r.team ?? sat.team, 0);
        if (!this.ignoreFog && !this._isFriendlyTeam(sim, rTeam) && !this._isWorldVisible(sim, r.x, r.z)) continue;

        if (r.booster) {
          drawStagePlume(r.booster, i * 2, 4.8);
        }
        if (r.ship) {
          drawStagePlume(r.ship, i * 2 + 1, 3.8);
        }

        const age = numVal(r.age, 0);
        // Hot-stage separation flash ring
        if (age >= 4.0 && age <= 4.75 && r.ship) {
          const ringU = clamp((age - 4.0) / 0.75, 0, 1);
          const ringR = 1.0 + ringU * 4.5;
          pushAlignedGroundQuad(
            this,
            r.ship.x,
            r.ship.y,
            r.ship.z,
            ringR,
            ringR,
            vacuumCore,
            3.4,
            (1.0 - ringU) * 0.9,
            3.0,
            1
          );
        }

        // 5 glowing Starlink payload pods visibly ejected near apogee (T+9.5..12.2s)
        if (age >= 9.5 && age <= 12.2 && r.ship) {
          const deployU = clamp((age - 9.5) / 2.7, 0, 1);
          const ux = numVal(r.dirX, Math.SQRT1_2);
          const uz = numVal(r.dirZ, Math.SQRT1_2);
          const px = -uz;
          const pz = ux;
          const fade = Math.sin(Math.min(1, deployU * 4) * Math.PI * 0.5) * (1.0 - deployU * deployU);
          for (let k = 0; k < 5; k++) {
            const sideSign = k === 0 ? 0 : k % 2 === 1 ? 1 : -1;
            const dAlong = (2.5 + k * 2.1) * deployU;
            const dLat = sideSign * (1.2 + Math.floor(k / 2) * 0.85) * deployU;
            const gx = r.ship.x + ux * dAlong + px * dLat;
            const gy = r.ship.y + 1.2 * deployU + (k % 2) * 0.35;
            const gz = r.ship.z + uz * dAlong + pz * dLat;
            this._pushBillboardQuad(gx, gy, gz, 0.52, 0.52, camera, vacuumCore, 3.4, 0.95 * fade, 1.0, 1);
          }
        }

        // Flip-and-burn Mach shock ring
        if (age >= 16.5 && age <= 17.5 && r.ship) {
          const ringU = clamp((age - 16.5) / 1.0, 0, 1);
          const ringR = 1.2 + ringU * 5.0;
          pushAlignedGroundQuad(
            this,
            r.ship.x,
            r.ship.y,
            r.ship.z,
            ringR,
            ringR,
            landingGold,
            3.0,
            (1.0 - ringU) * 0.78,
            3.0,
            1
          );
        }

        // Hydraulic catch sparks on Mechazilla chopstick clamp
        const isBoosterClamp = !r.padDestroyed && age >= 12.85 && age <= 13.45;
        const isShipClamp = !r.padDestroyed && age >= 19.95 && age <= 20.55;
        if ((isBoosterClamp || isShipClamp) && this._randP() < 0.75) {
          const cy =
            (r.padY ?? this.sampleTerrainHeight(r.x, r.z)) +
            (isShipClamp
              ? LAUNCHPAD_STACK.shipHoverY + LAUNCHPAD_STACK.shipPinY
              : LAUNCHPAD_STACK.boosterHoverY + LAUNCHPAD_STACK.boosterPinY);
          const ang = this._randP() * Math.PI * 2;
          this._pushParticle({
            kind: 'spark',
            x: (r.padX ?? r.x) + (this._randP() - 0.5) * 0.9,
            y: cy + (this._randP() - 0.5) * 0.4,
            z: (r.padZ ?? r.z) + (this._randP() - 0.5) * 0.9,
            vx: Math.cos(ang) * (1.5 + this._randP() * 2.5),
            vy: 0.6 + this._randP() * 1.4,
            vz: Math.sin(ang) * (1.5 + this._randP() * 2.5),
            size: 0.24,
            endSize: 0.05,
            life: 0.38,
            maxLife: 0.38,
            gravity: 4.5,
            drag: 1.8,
            bounce: 0.2,
            rot: 0,
            vrot: 6,
            r: 1.0,
            g: 0.85,
            b: 0.32,
            emissive: 3.2,
            alpha: 0.95,
            fxMode: 1.0,
          });
        }
      }

      // Atmospheric re-entry burn-up satellites: blazing plasma fireball + fiery falling streak + mid-air breakup
      const burnups = sat.burnupSats || [];
      for (let i = 0; i < burnups.length; i++) {
        const bs = burnups[i];
        if (!bs) continue;
        const bsTeam = numVal(bs.team ?? sat.team, 0);
        if (!this.ignoreFog && !this._isFriendlyTeam(sim, bsTeam) && !this._isWorldVisible(sim, bs.x, bs.z)) continue;
        const rawAge = numVal(bs.age, 0);
        if (rawAge < 0) continue;
        const duration = Math.max(0.5, numVal(bs.duration, 4.6));
        const age = clamp(rawAge, 0, duration);
        const t = age / duration;
        if (t >= 1.0) continue;
        const fade = Math.sin(Math.min(1.0, t * 4.5) * Math.PI * 0.5) * (1.0 - t * t);
        const bx = bs.x;
        const by = bs.y;
        const bz = bs.z;

        const vx = numVal(bs.vx, 8.0);
        const vy = numVal(bs.vy, -5.8);
        const vz = numVal(bs.vz, 8.0);
        const vLen = Math.hypot(vx, vy, vz) || 1.0;
        const tx = -vx / vLen;
        const ty = -vy / vLen;
        const tz = -vz / vLen;
        const tailLen = 17.5 + 4.5 * Math.sin(time * 18.0 + i);

        // Multi-stage plasma streak behind the tumbling hull (white-gold core -> orange sheath -> crimson ionization tail)
        this._pushGroundLine(
          bx,
          by,
          bz,
          bx + tx * (tailLen * 0.42),
          by + ty * (tailLen * 0.42),
          bz + tz * (tailLen * 0.42),
          0.42,
          flameCore,
          3.8,
          0.95 * fade,
          1
        );
        this._pushGroundLine(
          bx + tx * (tailLen * 0.2),
          by + ty * (tailLen * 0.2),
          bz + tz * (tailLen * 0.2),
          bx + tx * (tailLen * 0.72),
          by + ty * (tailLen * 0.72),
          bz + tz * (tailLen * 0.72),
          0.32,
          reEntryPlasma,
          3.0,
          0.78 * fade,
          1
        );
        this._pushGroundLine(
          bx + tx * (tailLen * 0.45),
          by + ty * (tailLen * 0.45),
          bz + tz * (tailLen * 0.45),
          bx + tx * tailLen,
          by + ty * tailLen,
          bz + tz * tailLen,
          0.22,
          reEntryCrimson,
          2.4,
          0.55 * fade,
          1
        );

        // Incandescent atmospheric bow-shock fireball head + outer heat-shield flare
        const headSz = 1.25 * (0.85 + 0.28 * Math.sin(time * 24.0 + i));
        this._pushBillboardQuad(bx, by, bz, headSz, headSz, camera, flameCore, 3.8, 0.98 * fade, 1.0, 1);
        this._pushBillboardQuad(
          bx,
          by,
          bz,
          headSz * 2.15,
          headSz * 2.15,
          camera,
          reEntryPlasma,
          2.5,
          0.54 * fade,
          1.0,
          1
        );

        // Thermal upper-atmosphere breakup flash ring in the final 18% of burn-up
        if (t > 0.82) {
          const popT = clamp((t - 0.82) / 0.18, 0, 1);
          const popR = 1.4 + popT * 4.2;
          pushAlignedGroundQuad(this, bx, by, bz, popR, popR, flameCore, 3.2, (1.0 - popT) * 0.85, 3.0, 1);
        }

        // Tumbling glowing debris & flaking solar-wing fragments trailing the plasma wake
        for (let f = 1; f <= 3; f++) {
          const dist = 2.6 * f + Math.sin(time * 9.0 + f * 1.7 + i) * 0.45;
          const wobble = Math.sin(time * 13.0 + f * 3.1 + i) * (0.52 * f);
          const fx = bx + tx * dist + wobble;
          const fy = by + ty * dist + wobble * 0.4;
          const fz = bz + tz * dist - wobble * 0.7;
          const fSz = Math.max(0.24, 0.56 - f * 0.1);
          this._pushBillboardQuad(fx, fy, fz, fSz, fSz, camera, reEntryPlasma, 2.9, 0.78 * fade, 1.0, 1);
        }

        // Trailing ember sparks + fiery smoke plumes shedding off the heat shield
        if (this._randP() < 0.82) {
          this._pushParticle({
            kind: 'spark',
            x: bx + (this._randP() - 0.5) * 0.9,
            y: by + (this._randP() - 0.5) * 0.9,
            z: bz + (this._randP() - 0.5) * 0.9,
            vx: tx * (3.2 + this._randP() * 4.8) + (this._randP() - 0.5) * 3.2,
            vy: ty * (2.6 + this._randP() * 3.6) + (this._randP() - 0.5) * 2.2,
            vz: tz * (3.2 + this._randP() * 4.8) + (this._randP() - 0.5) * 3.2,
            size: 0.3,
            endSize: 0.06,
            life: 0.6,
            maxLife: 0.6,
            gravity: 2.5,
            drag: 1.4,
            bounce: 0.0,
            rot: this._randP() * Math.PI * 2,
            vrot: 7.0,
            r: 1.0,
            g: 0.48 + this._randP() * 0.38,
            b: 0.14,
            emissive: 3.1,
            alpha: 0.94 * fade,
            fxMode: 1.0,
          });
        }
        if (this._randP() < 0.45) {
          this._pushParticle({
            kind: 'smoke',
            x: bx + tx * 2.2 + (this._randP() - 0.5) * 0.8,
            y: by + ty * 2.2 + (this._randP() - 0.5) * 0.6,
            z: bz + tz * 2.2 + (this._randP() - 0.5) * 0.8,
            vx: tx * 1.4 + (this._randP() - 0.5) * 0.9,
            vy: 0.6 + this._randP() * 0.9,
            vz: tz * 1.4 + (this._randP() - 0.5) * 0.9,
            size: 0.65,
            endSize: 2.2,
            life: 1.15,
            maxLife: 1.15,
            gravity: -0.35,
            drag: 1.8,
            bounce: 0.0,
            rot: this._randP() * Math.PI * 2,
            vrot: 1.8,
            r: 0.72,
            g: 0.34,
            b: 0.18,
            emissive: 0.6,
            alpha: 0.36 * fade,
            fxMode: 2.0,
          });
        }
      }
    }
  },

  _pushBillboardQuad(
    this: RendererContext,
    cx: number,
    cy: number,
    cz: number,
    halfW: number,
    halfH: number,
    camera: CameraLike,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    mode: number,
    skipDepth = 0
  ): void {
    // Extract camera right & up vectors from view matrix rows
    const v = camera.view;
    const rx = v[0],
      ry = v[4],
      rz = v[8];
    const ux = v[1],
      uy = v[5],
      uz = v[9];
    this._pushFxQuadRaw(
      cx - rx * halfW - ux * halfH,
      cy - ry * halfW - uy * halfH,
      cz - rz * halfW - uz * halfH,
      cx + rx * halfW - ux * halfH,
      cy + ry * halfW - uy * halfH,
      cz + rz * halfW - uz * halfH,
      cx + rx * halfW + ux * halfH,
      cy + ry * halfW + uy * halfH,
      cz + rz * halfW + uz * halfH,
      cx - rx * halfW + ux * halfH,
      cy - ry * halfW + uy * halfH,
      cz - rz * halfW + uz * halfH,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth
    );
  },

  _pushVerticalColumn(
    this: RendererContext,
    cx: number,
    baseY: number,
    cz: number,
    height: number,
    halfW: number,
    camera: CameraLike,
    col: RgbTuple,
    emissive: number,
    alpha: number
  ): void {
    const v = camera.view;
    const rx = v[0];
    const rz = v[8];
    const hLen = Math.hypot(rx, rz) || 1;
    const hx = (rx / hLen) * halfW;
    const hz = (rz / hLen) * halfW;
    this._pushFxQuadRaw(
      cx - hx,
      baseY,
      cz - hz,
      cx + hx,
      baseY,
      cz + hz,
      cx + hx,
      baseY + height,
      cz + hz,
      cx - hx,
      baseY + height,
      cz - hz,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      6.0,
      0
    );
  },

  _pushConstructionFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    fxBounds: CullBounds
  ): void {
    // 2b. Per-Faction On-Ground Building Construction Animation (scaffolding lasers + rising scan plane + sparks)
    const buildings = sim?.buildings || [];
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0)) continue;
      const buildProg = optNum(b.buildProgress) ?? (b.built === false ? 0.5 : 1.0);
      if (buildProg >= 1.0) continue;

      const bType = strVal(b.type);
      const bTeam = numVal(b.team, 0);
      const def = BUILDINGS[bType] || { w: 2, h: 2 };
      const bwTiles = b.w ?? def.w;
      const bhTiles = b.h ?? def.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bwTiles * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bhTiles * 0.5);
      const wx = b.x ?? (btx + bwTiles * 0.5) * TILE_SIZE;
      const wz = b.z ?? (btz + bhTiles * 0.5) * TILE_SIZE;
      const padMargin = Math.max(bwTiles, bhTiles) * TILE_SIZE + 4.0;
      if (wx + padMargin < fxMinX || wx - padMargin > fxMaxX || wz + padMargin < fxMinZ || wz - padMargin > fxMaxZ)
        continue;
      if (!this._isFriendlyTeam(sim, bTeam) && !this._isBuildingExplored(sim, btx, btz, bwTiles, bhTiles)) continue;

      const teamFaction = strVal(b.faction) || strVal(sim?.teams?.[bTeam]?.faction) || 'ironbloom';
      const fPal = this._getFactionFxPalette(teamFaction);
      const groundY = b.y ?? this.sampleTerrainHeight(wx, wz);
      const hw = bwTiles * TILE_SIZE * 0.5 + 0.18;
      const hh = bhTiles * TILE_SIZE * 0.5 + 0.18;
      const estHeight = Math.max(
        2.6,
        Math.min(
          6.2,
          Math.max(bwTiles, bhTiles) * 1.12 +
            (bType === 'superweapon' || bType === 'obelisk' || bType === 'radar' || bType === 'tech' ? 1.8 : 0.7)
        )
      );
      const pulse = 0.72 + 0.28 * Math.sin(time * 8.5 + i * 1.7);
      const padY = groundY + 0.1;
      const topY = groundY + estHeight;
      const scanY = groundY + 0.14 + buildProg * estHeight;

      const x0 = wx - hw;
      const x1 = wx + hw;
      const z0 = wz - hh;
      const z1 = wz + hh;

      // Glowing foundation perimeter pad + crisp outer border lines
      pushAlignedGroundQuad(this, wx, padY, wz, hw, hh, fPal.primary, 1.15, 0.22 * pulse, 4.0, 1);
      this._pushGroundLine(x0, padY, z0, x1, padY, z0, 0.1, fPal.primary, 1.5, 0.85, 1);
      this._pushGroundLine(x1, padY, z0, x1, padY, z1, 0.1, fPal.primary, 1.5, 0.85, 1);
      this._pushGroundLine(x1, padY, z1, x0, padY, z1, 0.1, fPal.primary, 1.5, 0.85, 1);
      this._pushGroundLine(x0, padY, z1, x0, padY, z0, 0.1, fPal.primary, 1.5, 0.85, 1);

      // 4 vertical holographic laser-scaffolding corner beams + top gantry frame
      for (let c = 0; c < 4; c++) {
        const cx = c === 0 || c === 3 ? x0 : x1;
        const cz = c < 2 ? z0 : z1;
        this._pushVerticalColumn(cx, padY, cz, estHeight, 0.12, camera, fPal.primary, 1.85, 0.78);
        this._pushBillboardQuad(cx, padY + 0.08, cz, 0.34, 0.34, camera, fPal.core, 2.0, 0.9, 1.0);
        this._pushBillboardQuad(cx, scanY, cz, 0.38 * pulse, 0.38 * pulse, camera, fPal.core, 2.2, 0.95, 1.0);
      }
      // Subtle top gantry frame
      this._pushGroundLine(x0, topY, z0, x1, topY, z0, 0.06, fPal.primary, 1.3, 0.42, 0);
      this._pushGroundLine(x1, topY, z0, x1, topY, z1, 0.06, fPal.primary, 1.3, 0.42, 0);
      this._pushGroundLine(x1, topY, z1, x0, topY, z1, 0.06, fPal.primary, 1.3, 0.42, 0);
      this._pushGroundLine(x0, topY, z1, x0, topY, z0, 0.06, fPal.primary, 1.3, 0.42, 0);

      // Horizontal rising construction laser-weld / nano-print scan plane
      pushAlignedGroundQuad(this, wx, scanY, wz, hw, hh, fPal.core, 1.55, 0.22 + 0.1 * pulse, 0.0, 0);
      this._pushGroundLine(wx - hw, scanY, wz - hh, wx + hw, scanY, wz - hh, 0.09, fPal.core, 2.1, 0.96, 0);
      this._pushGroundLine(wx + hw, scanY, wz - hh, wx + hw, scanY, wz + hh, 0.09, fPal.core, 2.1, 0.96, 0);
      this._pushGroundLine(wx + hw, scanY, wz + hh, wx - hw, scanY, wz + hh, 0.09, fPal.core, 2.1, 0.96, 0);
      this._pushGroundLine(wx - hw, scanY, wz + hh, wx - hw, scanY, wz - hh, 0.09, fPal.core, 2.1, 0.96, 0);

      // Dual sweeping laser welder / nano-printer beams traveling across the rising scan plane
      const sweepU = Math.sin(time * 3.1 + i * 2.3) * (hw * 0.85);
      const sweepV = Math.cos(time * 2.7 + i * 1.9) * (hh * 0.85);
      this._pushGroundLine(
        wx + sweepU,
        scanY + 0.03,
        wz - hh,
        wx + sweepU,
        scanY + 0.03,
        wz + hh,
        0.08,
        fPal.core,
        2.3,
        0.92,
        0
      );
      this._pushGroundLine(
        wx - hw,
        scanY + 0.03,
        wz + sweepV,
        wx + hw,
        scanY + 0.03,
        wz + sweepV,
        0.08,
        fPal.primary,
        2.0,
        0.86,
        0
      );

      // Faction-themed active weld / voxel / bio-tendril sparks at the beam intersection & perimeter
      const ix = wx + sweepU;
      const iz = wz + sweepV;
      this._pushBillboardQuad(ix, scanY + 0.08, iz, 0.56 * pulse, 0.56 * pulse, camera, fPal.core, 2.4, 0.96, 1.0);
      for (let sp = 0; sp < 5; sp++) {
        const ang = time * (9.5 + sp * 2.1) + sp * 1.25 + i;
        const dist = 0.25 + ((sp * 0.31 + time * 1.4) % 0.95);
        const sx = ix + Math.cos(ang) * dist;
        const sz = iz + Math.sin(ang) * dist;
        const sy =
          teamFaction === 'ironbloom'
            ? scanY + 0.28 - dist * 0.55
            : teamFaction === 'glassbone'
              ? scanY + 0.08 + dist * 0.55
              : scanY + Math.sin(ang * 1.6) * 0.35;
        const spCol = sp % 2 === 0 ? fPal.core : fPal.primary;
        this._pushBillboardQuad(sx, Math.max(padY, sy), sz, 0.2, 0.2, camera, spCol, 2.2, 0.9, 1.0);
      }

      // Throttled live physics sparks emitted into particle pool
      if (this._randP() < 0.32) {
        const ang = this._randP() * Math.PI * 2;
        const spd = 1.6 + this._randP() * 2.8;
        const vy =
          teamFaction === 'ironbloom'
            ? 2.2 + this._randP() * 2.4
            : teamFaction === 'glassbone'
              ? 1.5 + this._randP() * 2.2
              : 1.0 + this._randP() * 1.8;
        const gravity = teamFaction === 'ironbloom' ? 9.5 : teamFaction === 'glassbone' ? -0.6 : 1.8;
        const pCol = this._randP() > 0.45 ? fPal.core : fPal.primary;
        const maxLife = 0.34 + this._randP() * 0.28;
        const sz = teamFaction === 'glassbone' ? 0.19 : 0.15;
        this._pushParticle({
          kind: 'spark',
          x: ix,
          y: scanY + 0.08,
          z: iz,
          vx: Math.cos(ang) * spd,
          vy,
          vz: Math.sin(ang) * spd,
          size: sz,
          endSize: sz * 0.35,
          life: maxLife,
          maxLife,
          gravity,
          drag: 1.4,
          bounce: 0.25,
          rot: this._randP() * Math.PI * 2,
          vrot: 6.0,
          r: pCol[0],
          g: pCol[1],
          b: pCol[2],
          emissive: 2.2,
          alpha: 0.95,
          fxMode: 1.0,
        });
      }
    }
  },

  _pushTacticalMarkersFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    uiState: RenderUiStateLike | null | undefined,
    time: number
  ): void {
    // 5. Salvage Relay loading-bay ground marking (remembered owner and capture under fog)
    //    + Explored Scrap Field Ticks + Tiered Yard Brackets
    const salvageList = sim?.salvageNodes || [];
    const relayTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    for (let i = 0; i < salvageList.length; i++) {
      const sn = salvageList[i];
      if (!sn) continue;
      const snTx = sn.tx ?? Math.floor(sn.x / TILE_SIZE);
      const snTz = sn.tz ?? Math.floor(sn.z / TILE_SIZE);
      if (!this._isBuildingExplored(sim, snTx, snTz, 1, 1)) continue;
      const y = (sn.y ?? this.sampleTerrainHeight(sn.x, sn.z)) + 0.07;
      const mem = getRememberedSalvageNode(sim, sn, relayTeam, this.ignoreFog);
      const focus = siteMarkingFocus(uiState, 'salvage_relay', sn.id);
      emitSiteMarking(
        (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, r, g, b, emissive, alpha, mode, skipDepth, paramY, paramZ) =>
          this._pushFxQuadRaw(
            x0,
            y0,
            z0,
            x1,
            y1,
            z1,
            x2,
            y2,
            z2,
            x3,
            y3,
            z3,
            r,
            g,
            b,
            emissive,
            alpha,
            mode,
            skipDepth,
            paramY,
            paramZ
          ),
        sn.x,
        y,
        sn.z,
        0,
        'relay',
        {
          owner: mem.owner,
          captureTeam: mem.captureTeam,
          captureProgress: mem.captureProgress,
          hovered: focus.hovered,
          selected: focus.selected,
        },
        (team) => this._getEntityTeamColors(sim, { team }).primary
      );
    }

    // Explored Scrap Field industrial caution ticks & Tier 2-4 Construction Yard architectural brackets
    const scrapList = sim?.scrapFields || [];
    for (let i = 0; i < scrapList.length; i++) {
      const sf = scrapList[i];
      if (!sf) continue;
      const sx = sf.x ?? ((sf.tx ?? 0) + 0.5) * TILE_SIZE;
      const sz = sf.z ?? ((sf.tz ?? 0) + 0.5) * TILE_SIZE;
      const tx = sf.tx ?? Math.floor(sx / TILE_SIZE);
      const tz = sf.tz ?? Math.floor(sz / TILE_SIZE);
      if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
      const memSf = getRememberedScrapField(sim, sf, relayTeam, this.ignoreFog);
      if (memSf.depleted || memSf.amount <= 0) continue;
      const sy = (sf.y ?? this.sampleTerrainHeight(sx, sz)) + 0.06;
      const frac = clamp(memSf.amount / Math.max(1, sf.maxAmount || 3200), 0, 1);
      const r = 1.95 * (0.45 + 0.55 * frac);
      pushAlignedGroundQuad(this, sx, sy, sz, r, r, PALETTE.fx.explosionCore, 0.65, 0.42, 14.0, 1, 0.0, frac);
    }

    const yardBldgs = sim?.buildings || [];
    for (let i = 0; i < yardBldgs.length; i++) {
      const b = yardBldgs[i] as RenderEntityData | undefined;
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0) || b.type !== 'yard') continue;
      const tier = numVal(b.yardTier, 1);
      const buildProg = optNum(b.buildProgress);
      if (tier < 2 || (buildProg !== undefined && buildProg < 0.99)) continue;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - 1.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - 1.5);
      if (!this._isFriendlyTeam(sim, numVal(b.team, 0)) && !this._isBuildingExplored(sim, btx, btz, b.w ?? 3, b.h ?? 3))
        continue;
      const bx = b.x ?? (btx + 1.5) * TILE_SIZE;
      const bz = b.z ?? (btz + 1.5) * TILE_SIZE;
      const by = (b.y ?? this.sampleTerrainHeight(bx, bz)) + 0.07;
      const r = 3.45 + (tier - 1) * 0.16;
      const tierCol = tier >= 4 ? PALETTE.vitrix.voltaicCore : getPalette().fx.gold;
      const pulse = 0.42 + 0.08 * tier + 0.06 * Math.sin(time * 2.4 + i);
      pushAlignedGroundQuad(this, bx, by, bz, r, r, tierCol, 0.85 + (tier - 1) * 0.15, pulse, 14.0, 1, 1.0, tier / 4.0);
    }

    // Active Recon Sweep Tactical Phosphor Radar Discs + Enemy Contact Pings
    const stormActive = isIonStormActive(sim as unknown as VisibilitySimLike);
    const reconZones = sim?.reconZones || [];
    for (let i = 0; i < reconZones.length; i++) {
      const z = reconZones[i];
      if (!z || (z.life != null && z.life <= 0)) continue;
      if (z.team != null && !this._isFriendlyTeam(sim, z.team)) continue;
      const zx = z.x ?? z.wx ?? 0;
      const zz = z.z ?? z.wz ?? 0;
      const zy = this.sampleTerrainHeight(zx, zz) + 0.18;
      const baseZr = z.radius ?? (z.radiusTiles ?? 13) * TILE_SIZE;
      const zr = stormActive ? baseZr * 0.5 : baseZr;
      const fade = z.life != null && z.life < 1.2 ? clamp(z.life / 1.2, 0.1, 1.0) : 1.0;
      const sweepSpeed = 1.95;
      const sweepPhase = i * 1.7;
      this._pushRadarDisc(zx, zy, zz, zr, PALETTE.vitrix.voltaicCore, 1.45, 0.78 * fade, sweepSpeed, sweepPhase);
      this._pushRadarContactPings(sim, zx, zz, zr, time * sweepSpeed + sweepPhase, camera);
    }

    // Orbiting LEO Starlink Constellation Phased-Array SAR Swath + Contact Pings
    const orbitalSats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
    for (let sIdx = 0; sIdx < orbitalSats.length; sIdx++) {
      const sat = orbitalSats[sIdx];
      if (!sat || !sat.active) continue;
      if (!this.ignoreFog && !this._isFriendlyTeam(sim, numVal(sat.team, 0))) continue;
      this._pushOrbitalSatSwath(sim, sat, camera, time);
    }
    this._pushOrbitalLaunchAndBurnupFx(sim, camera, time);

    const fxPal = getPalette().fx;
    const uiRipples = uiState?.ripples || [];
    for (let i = 0; i < uiRipples.length; i++) {
      const rp = uiRipples[i];
      if (!rp) continue;
      const age = time - (rp.startTime ?? time);
      const dur = rp.duration ?? 0.55;
      if (age < 0 || age > dur) continue;
      const t = age / dur;
      const fade = 1 - t;
      const r = (rp.radius ?? 1.4) * (0.4 + 0.8 * t);
      const y = this.sampleTerrainHeight(rp.x, rp.z) + 0.1;
      const col = rp.color || fxPal.selectGreen;
      pushAlignedGroundQuad(this, rp.x, y, rp.z, r, r, col, 1.1, fade, 3.0, 1);
    }
    const orderMarkers = uiState?.orderMarkers || [];
    for (let i = 0; i < orderMarkers.length; i++) {
      const om = orderMarkers[i];
      if (!om) continue;
      const age = time - (om.bornAt ?? time);
      const dur = 0.65;
      if (age < 0 || age > dur) continue;
      const t = age / dur;
      const fade = 1 - t;
      const r = 1.3 * (0.35 + 0.85 * t);
      const y = (om.wy ?? this.sampleTerrainHeight(om.wx, om.wz)) + 0.12;
      const col =
        om.kind === 'attack' ? fxPal.attackRed : om.kind === 'harvest' ? fxPal.harvestCyan : fxPal.selectGreen;
      pushAlignedGroundQuad(this, om.wx, y, om.wz, r, r, col, 1.2, fade, 3.0, 1);
    }
  },

  _drawFxPass(this: RendererContext, camera: CameraLike, time = 0): void {
    if (this._fxIndexCount === 0) return;
    const gl = this.gl;
    const prog = this.programs.fxOverlay;
    const gb = this.gbuffer;
    if (!prog || !gb) return;

    this.fxBatch.update(this._fxVerts, this._fxVertCount, this._fxIndices, this._fxIndexCount);

    const u = prog._uniforms;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);

    gl.useProgram(prog);
    gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
    gl.uniformMatrix4fv(u.uView, false, camera.view);
    gl.uniform2f(u.uResolution, this.width, this.height);
    gl.uniform3fv(u.uInkColor, this.inkColor);
    if (u.uTime) gl.uniform1f(u.uTime, time);
    if (u.uHdrEnabled) gl.uniform1f(u.uHdrEnabled, this.hdrActive ? 1.0 : 0.0);
    if (u.uHdrP3) gl.uniform1f(u.uHdrP3, this.hdrActive && this.hdrColorSpace === 'display-p3-linear' ? 1.0 : 0.0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt1);
    gl.uniform1i(u.uDepthTex, 0);

    gl.bindVertexArray(this.fxBatch.vao);
    gl.drawElements(gl.TRIANGLES, this._fxIndexCount, gl.UNSIGNED_INT, 0);

    this._stats.drawCalls++;
    this._stats.triangles += this._fxIndexCount / 3;
    this._stats.fxVertices = this._fxVertCount;

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  },
};
