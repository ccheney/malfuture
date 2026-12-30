/**
 * Dynamic FX geometry batch primitives (quads, lines, billboards, vertical columns, radar discs),
 * construction scaffolding animation, tactical map markers (salvage relays, scrap ticks, yard brackets,
 * recon discs, satellite sweep, UI ripples/order markers), and FX overlay GL draw pass.
 */

import { storyCast } from './story/roles.js';
import { satScanField } from './satScan.js';
import { renderX, renderZ, snapshotDelay } from './motion.js';
import { burnupPose, launchPose, satellitePose } from './orbitalMotion.js';
import { isRenderReducedMotion } from './postProcess.js';
import { TILE_SIZE, clamp } from '../math.js';
import { PALETTE, getPalette } from '../../assets/palette.js';
import { BUILDINGS } from '../../game/config.js';
import { getStarshieldPositions } from '../../game/sim/buildingsAndPowers.js';
import { LAUNCHPAD_STACK } from '../../game/launchpadStack.js';
import { setStaticSampler } from '../gl.js';
import { buildingFootprintVisible, getRememberedSalvageNode, getRememberedScrapField } from '../../game/fogMemory.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  isIonStormActive,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { entranceYaw } from './siteContext.js';
import { emitSiteMarking, isSiteMarkingCapturing, siteMarkingFocus } from './siteMarkings.js';
import {
  beginFxOverlayBlend,
  emitFxBillboard,
  emitFxQuadPoints,
  isLiveEntity,
  numVal,
  optNum,
  strVal,
  type FxQuadFn,
} from './subRendererCommon.js';
import type {
  CameraLike,
  CullBounds,
  RenderEntityData,
  RenderSimulationLike,
  RenderUiStateLike,
  RendererContext,
  RgbTuple,
  TaperedBeamFn,
} from './programsAndBuffers.js';

const STARSHIELD_GLINT_COL: RgbTuple = [0.85, 0.99, 1.0];
const STARSHIELD_WING_COL: RgbTuple = [0.16, 0.72, 1.0];
const STARSHIELD_LASER_COL: RgbTuple = [0.25, 0.96, 1.0];
const FLAME_CORE_COL: RgbTuple = [1.0, 0.94, 0.72];
const FLAME_OUTER_COL: RgbTuple = [1.0, 0.48, 0.12];
const VACUUM_CORE_COL: RgbTuple = [0.76, 0.96, 1.0];
const VACUUM_OUTER_COL: RgbTuple = [0.28, 0.66, 1.0];
const LANDING_GOLD_COL: RgbTuple = [1.0, 0.84, 0.38];
const REENTRY_PLASMA_COL: RgbTuple = [1.0, 0.56, 0.14];
const REENTRY_CRIMSON_COL: RgbTuple = [1.0, 0.22, 0.08];

export function pushAlignedGroundQuad(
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

function forEachVisibleEnemyContact(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  alpha: number,
  emitBlip: (ex: number, ez: number, isBuilding: boolean) => void
): void {
  const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
  const visSim = sim as unknown as VisibilitySimLike | null | undefined;
  const units = sim?.units || [];
  for (let i = 0; i < units.length; i++) {
    const u = units[i] as RenderEntityData | undefined;
    if (!u || !isLiveEntity(u) || ctx._isFriendlyTeam(sim, numVal(u.team, 0))) continue;
    if (isEnemyUnitConcealedToViewer(u as unknown as VisibilityUnitLike, visSim, localTeam, ctx.ignoreFog)) continue;
    const x = renderX(u, alpha);
    const z = renderZ(u, alpha);
    if (!ctx.ignoreFog && (!ctx._isWorldVisible(sim, u.x ?? x, u.z ?? z) || !ctx._isWorldVisible(sim, x, z))) continue;
    emitBlip(x, z, false);
  }
  const buildings = sim?.buildings || [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i] as RenderEntityData | undefined;
    if (!b || !isLiveEntity(b) || ctx._isFriendlyTeam(sim, numVal(b.team, 0))) continue;
    if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, ctx.ignoreFog))
      continue;
    if (!ctx.ignoreFog && !ctx._isWorldVisible(sim, b.x ?? 0, b.z ?? 0)) continue;
    emitBlip(b.x ?? 0, b.z ?? 0, true);
  }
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

  _pushFxQuad: function (
    this: RendererContext,
    p0,
    p1,
    p2,
    p3,
    col,
    emissive,
    alpha,
    mode,
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    emitFxQuadPoints(this._pushFxQuadRaw, p0, p1, p2, p3, col, emissive, alpha, mode, skipDepth, paramY, paramZ);
  } satisfies FxQuadFn,

  _pushRadarDisc(
    this: RendererContext,
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    col: RgbTuple,
    emissive: number,
    alpha: number,
    angle: number,
    age: number
  ): void {
    pushAlignedGroundQuad(this, cx, cy, cz, radius, radius, col, emissive, alpha, 7, 1, angle, age);
  },

  _pushRadarContactPings(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    cx: number,
    cz: number,
    radius: number,
    sweepAngle: number,
    camera: CameraLike,
    fade = 1,
    reduced = false,
    alpha = 1
  ): void {
    const r2 = radius * radius;
    const TWO_PI = Math.PI * 2;
    const emitBlip = (ex: number, ez: number, isBuilding: boolean): void => {
      const dx = ex - cx;
      const dz = ez - cz;
      if (dx * dx + dz * dz > r2) return;
      const delta = (sweepAngle - Math.atan2(dz, dx) + TWO_PI * 2) % TWO_PI;
      if (!reduced && delta > 1.35) return;
      const glow = fade * (reduced ? 0.46 : Math.exp(-delta * 2.2));
      if (glow < 0.06) return;
      const by = this.sampleTerrainHeight(ex, ez) + (isBuilding ? 1.6 : 0.93);
      const size = (isBuilding ? 1.7 : 1.08) * (0.76 + glow * 0.36);
      const color = getPalette().fx.attackRed;
      this._pushBillboardQuad(ex, by, ez, size, size, camera, color, 0.55, glow * 0.63, 1, 1);
      this._pushBillboardQuad(ex, by, ez, size * 1.5, size * 0.47, camera, color, 0.45, glow, 46, 1);
    };

    forEachVisibleEnemyContact(this, sim, alpha, emitBlip);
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

  _pushTaperedBeam: function (
    this: RendererContext,
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    widthA,
    widthB,
    camera,
    col,
    emissive,
    alpha,
    mode,
    skipDepth = 0,
    phaseSeed = 0,
    detail = 0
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
      detail
    );
  } satisfies TaperedBeamFn,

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
    camera: CameraLike,
    alpha = 1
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
      pushAlignedGroundQuad(this, ex, by - 0.55, ez, pingR, pingR, alertRed, 1.8, glow * 0.78, 74, 1);
    };

    forEachVisibleEnemyContact(this, sim, alpha, emitBlip);
  },

  _pushOrbitalSatSwath(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    source: NonNullable<RenderSimulationLike['orbitalSat']>,
    camera: CameraLike,
    time: number,
    alpha = 1
  ): void {
    const sat = satellitePose(source, snapshotDelay(sim, alpha));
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

    // 1. Oriented Mode 15 LEO Starshield Phased-Array SAR Swath on ground (U = cross-track, V = along-track)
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

    // 4. High-altitude 5-node Starshield orbital train + solar wings + optical laser links
    const satAltY = sy + 26.0;
    const glintCol = STARSHIELD_GLINT_COL;
    const wingCol = STARSHIELD_WING_COL;
    const laserCol = STARSHIELD_LASER_COL;
    const nodes = getStarshieldPositions({ ...sat, progress: prog });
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
      // Twin Starshield solar-array wing panels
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
    this._pushOrbitalContactPings(sim, sat.x, sat.z, dirX, dirZ, hw, hl, time, camera, alpha);
  },

  _pushOrbitalLaunchAndBurnupFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    time: number,
    alpha = 1
  ): void {
    const sats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
    if (!sats.length) return;
    const delay = snapshotDelay(sim, alpha);

    // The story clock samples venting, ejecta and smoke separately, even on a seek.
    const live = !sim || !storyCast(sim);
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
      if (live && this._randP() < 0.32) {
        const bx = numVal(b.x, 0);
        const bz = numVal(b.z, 0);
        const vyOff = 1.6 + this._randP() * 3.4;
        const ang = this._randP() * Math.PI * 2;
        this._emitPooledParticle(
          'smoke',
          bx + Math.cos(ang) * 0.45,
          (b.y ?? this.sampleTerrainHeight(bx, bz)) + vyOff,
          bz + Math.sin(ang) * 0.45,
          Math.cos(ang) * 0.55 + 0.35,
          0.45 + this._randP() * 0.45,
          Math.sin(ang) * 0.55,
          0.28,
          0.95,
          0.95,
          -0.2,
          1.6,
          0.0,
          this._randP() * Math.PI * 2,
          1.2,
          0.86,
          0.94,
          1.0,
          0.45,
          0.3,
          1.0
        );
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
      baseLen: number,
      scale = 1,
      padY?: number
    ): void => {
      if (!stage || stage.crashed || stage.visible === false) return;
      const sinP = Math.sin(stage.pitch || 0);
      const cosP = Math.cos(stage.pitch || 0);
      const ux = Math.sin(stage.yaw || 0);
      const uz = Math.cos(stage.yaw || 0);
      const ex = -ux * sinP;
      const ey = -cosP;
      const ez = -uz * sinP;
      const groundY = padY ?? this.sampleTerrainHeight(stage.x, stage.z);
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
        if (live && this._randP() < 0.65) {
          this._emitPooledParticle(
            'spark',
            bx + (this._randP() - 0.5) * 0.7,
            by + (this._randP() - 0.5) * 0.4,
            bz + (this._randP() - 0.5) * 0.7,
            ux * (2.2 + this._randP() * 2.5) + (this._randP() - 0.5) * 1.4,
            1.8 + this._randP() * 2.2,
            uz * (2.2 + this._randP() * 2.5) + (this._randP() - 0.5) * 1.4,
            0.24,
            0.05,
            0.48,
            1.5,
            1.4,
            0,
            0,
            4.0,
            1.0,
            0.52,
            0.14,
            3.0,
            0.9 * pScale,
            1.0
          );
        }
        return;
      }

      const thr = stage.throttle || 0;
      if (thr <= 0.02 || stage.flameKind === 'none') return;

      const isVac = stage.flameKind === 'vacuum_cyan';
      const isLand = stage.flameKind === 'landing_gold';
      const outerCol = isVac ? vacuumOuter : isLand ? flameOuter : flameOuter;
      const coreCol = isVac ? vacuumCore : isLand ? landingGold : flameCore;
      const plumeLen = clamp(
        scale * baseLen * (0.45 + 0.55 * thr) * flicker,
        1.2 * scale,
        Math.max(1.2 * scale, alt * 0.92)
      );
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
        (isVac ? 0.52 : 0.76) * flicker * scale,
        (isVac ? 0.92 : 0.28) * flicker * scale,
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
        (isVac ? 0.3 : 0.4) * flicker * scale,
        0.14 * flicker * scale,
        camera,
        coreCol,
        3.6,
        0.95 * thr,
        1
      );
      // At window height the tactical flare can cover the lower stage.
      const flare = (live ? 1.15 : 0.49) * flicker * scale;
      this._pushBillboardQuad(
        stage.x + ex * 0.15,
        Math.max(groundY + 0.3, stage.y + ey * 0.15),
        stage.z + ez * 0.15,
        flare,
        flare,
        camera,
        coreCol,
        3.2,
        0.9 * thr,
        1.0,
        0
      );

      if (alt < 12.0 * scale && !isVac) {
        const padFade = (1.0 - alt / (12.0 * scale)) * thr;
        const shockR = 2.4 * scale + alt * 0.55;
        const gy = groundY + 0.24;
        pushAlignedGroundQuad(this, stage.x, gy, stage.z, shockR, shockR, flameOuter, 2.1, 0.46 * padFade, 2.0, 0);
      }

      if (live && this._randP() < 0.72 * thr) {
        const ang = this._randP() * Math.PI * 2;
        const radSpd = 0.6 + this._randP() * 2.2;
        this._emitPooledParticle(
          'spark',
          stage.x + (this._randP() - 0.5) * 0.5,
          Math.max(groundY + 0.3, stage.y + ey * 0.4),
          stage.z + (this._randP() - 0.5) * 0.5,
          ex * 3.5 + Math.cos(ang) * radSpd,
          ey * 3.5,
          ez * 3.5 + Math.sin(ang) * radSpd,
          0.26,
          0.08,
          0.4,
          3.0,
          1.8,
          0.25,
          this._randP() * Math.PI * 2,
          5.0,
          coreCol[0],
          coreCol[1],
          coreCol[2],
          2.8,
          0.95,
          1.0
        );
      }
      if (live && !isVac && alt < 10.0 && this._randP() < 0.6 * thr) {
        const ang = this._randP() * Math.PI * 2;
        const radSpd = 2.4 + this._randP() * 3.4;
        this._emitPooledParticle(
          'smoke',
          stage.x + Math.cos(ang) * 0.4,
          groundY + 0.6,
          stage.z + Math.sin(ang) * 0.4,
          Math.cos(ang) * radSpd,
          0.8 + this._randP() * 1.3,
          Math.sin(ang) * radSpd,
          0.95,
          2.35,
          0.85,
          -0.5,
          2.4,
          0.1,
          this._randP() * Math.PI * 2,
          1.6,
          0.82,
          0.84,
          0.88,
          0.3,
          0.42,
          1.0
        );
      }
    };

    for (let sIdx = 0; sIdx < sats.length; sIdx++) {
      const sat = sats[sIdx];
      if (!sat) continue;

      // Two-stage Starship flight FX (directional plumes, stage-sep ring, 5 ejected pods, catch sparks)
      const rockets = sat.launchingRockets || [];
      for (let i = 0; i < rockets.length; i++) {
        const source = rockets[i];
        if (!source) continue;
        const r = launchPose(source, delay);
        const rTeam = numVal(r.team ?? sat.team, 0);
        if (
          !this.ignoreFog &&
          !this._isFriendlyTeam(sim, rTeam) &&
          (!this._isWorldVisible(sim, source.x, source.z) || !this._isWorldVisible(sim, r.x, r.z))
        )
          continue;

        if (r.booster) {
          drawStagePlume(r.booster, i * 2, 4.8, r.storyScale, r.storyScale ? r.padY : undefined);
        }
        if (r.ship) {
          drawStagePlume(r.ship, i * 2 + 1, 3.8, r.storyScale, r.storyScale ? r.padY : undefined);
        }

        const age = numVal(r.age, 0);
        // Hot-stage separation flash ring
        if (age >= 4.0 && age <= 4.75 && r.ship) {
          const ringU = clamp((age - 4.0) / 0.75, 0, 1);
          const ringR = (1.0 + ringU * 4.5) * (r.storyScale ?? 1);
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

        // 5 glowing Starshield payload pods visibly ejected near apogee (T+9.5..12.2s)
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
        if (live && (isBoosterClamp || isShipClamp) && this._randP() < 0.75) {
          const cy =
            (r.padY ?? this.sampleTerrainHeight(r.x, r.z)) +
            (isShipClamp
              ? LAUNCHPAD_STACK.shipHoverY + LAUNCHPAD_STACK.shipPinY
              : LAUNCHPAD_STACK.boosterHoverY + LAUNCHPAD_STACK.boosterPinY);
          const ang = this._randP() * Math.PI * 2;
          this._emitPooledParticle(
            'spark',
            (r.padX ?? r.x) + (this._randP() - 0.5) * 0.9,
            cy + (this._randP() - 0.5) * 0.4,
            (r.padZ ?? r.z) + (this._randP() - 0.5) * 0.9,
            Math.cos(ang) * (1.5 + this._randP() * 2.5),
            0.6 + this._randP() * 1.4,
            Math.sin(ang) * (1.5 + this._randP() * 2.5),
            0.24,
            0.05,
            0.38,
            4.5,
            1.8,
            0.2,
            0,
            6,
            1.0,
            0.85,
            0.32,
            3.2,
            0.95,
            1.0
          );
        }
      }

      // Atmospheric re-entry burn-up satellites: blazing plasma fireball + fiery falling streak + mid-air breakup
      const burnups = sat.burnupSats || [];
      for (let i = 0; i < burnups.length; i++) {
        const source = burnups[i];
        if (!source) continue;
        const bs = burnupPose(source, delay);
        const bsTeam = numVal(bs.team ?? sat.team, 0);
        if (
          !this.ignoreFog &&
          !this._isFriendlyTeam(sim, bsTeam) &&
          (!this._isWorldVisible(sim, source.x, source.z) || !this._isWorldVisible(sim, bs.x, bs.z))
        )
          continue;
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
        if (live && this._randP() < 0.82) {
          this._emitPooledParticle(
            'spark',
            bx + (this._randP() - 0.5) * 0.9,
            by + (this._randP() - 0.5) * 0.9,
            bz + (this._randP() - 0.5) * 0.9,
            tx * (3.2 + this._randP() * 4.8) + (this._randP() - 0.5) * 3.2,
            ty * (2.6 + this._randP() * 3.6) + (this._randP() - 0.5) * 2.2,
            tz * (3.2 + this._randP() * 4.8) + (this._randP() - 0.5) * 3.2,
            0.3,
            0.06,
            0.6,
            2.5,
            1.4,
            0.0,
            this._randP() * Math.PI * 2,
            7.0,
            1.0,
            0.48 + this._randP() * 0.38,
            0.14,
            3.1,
            0.94 * fade,
            1.0
          );
        }
        if (live && this._randP() < 0.45) {
          this._emitPooledParticle(
            'smoke',
            bx + tx * 2.2 + (this._randP() - 0.5) * 0.8,
            by + ty * 2.2 + (this._randP() - 0.5) * 0.6,
            bz + tz * 2.2 + (this._randP() - 0.5) * 0.8,
            tx * 1.4 + (this._randP() - 0.5) * 0.9,
            0.6 + this._randP() * 0.9,
            tz * 1.4 + (this._randP() - 0.5) * 0.9,
            0.65,
            2.2,
            1.15,
            -0.35,
            1.8,
            0.0,
            this._randP() * Math.PI * 2,
            1.8,
            0.72,
            0.34,
            0.18,
            0.6,
            0.36 * fade,
            2.0
          );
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
    skipDepth = 0,
    paramY = 1,
    paramZ = 0
  ): void {
    emitFxBillboard(
      (this._billboardSink ??= (x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, c, em, al, mo, sd, py, pz) =>
        this._pushFxQuadRaw(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3, c[0], c[1], c[2], em, al, mo, sd, py, pz)),
      cx,
      cy,
      cz,
      halfW,
      halfH,
      camera,
      col,
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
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
    alpha: number,
    mode = 6,
    age = 0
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
      mode,
      0,
      age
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
      if (!b || !isLiveEntity(b)) continue;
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
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const visSim = sim as unknown as VisibilitySimLike | null | undefined;
      if (!this.ignoreFog && !this._isFriendlyTeam(sim, bTeam)) {
        if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, localTeam, false)) continue;
        const footprintLive = sim?.fog
          ? buildingFootprintVisible(sim.fog, { type: bType, tx: btx, tz: btz, w: bwTiles, h: bhTiles, x: wx, z: wz })
          : this._isWorldVisible
            ? this._isWorldVisible(sim, wx, wz)
            : true;
        if (!footprintLive) continue;
      }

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
        this._emitPooledParticle(
          'spark',
          ix,
          scanY + 0.08,
          iz,
          Math.cos(ang) * spd,
          vy,
          Math.sin(ang) * spd,
          sz,
          sz * 0.35,
          maxLife,
          gravity,
          1.4,
          0.25,
          this._randP() * Math.PI * 2,
          6.0,
          pCol[0],
          pCol[1],
          pCol[2],
          2.2,
          0.95,
          1.0
        );
      }
    }
  },

  _pushTacticalMarkersFx(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    camera: CameraLike,
    uiState: RenderUiStateLike | null | undefined,
    time: number,
    alpha = 1
  ): void {
    // 5. Salvage Relay loading-bay ground marking (remembered owner and capture under fog)
    //    + Focused Scrap Fields + Tiered Yard Brackets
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
      if (mem.owner < 0 && !isSiteMarkingCapturing(mem) && !focus.selected && !focus.hovered) continue;
      emitSiteMarking(
        (...args) => this._pushFxQuadRaw(...args),
        sn.x,
        y,
        sn.z,
        entranceYaw(this.map, sn.x, sn.z),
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

    // Only resolve a scrap field under inspection. Its visible stockpile
    // already communicates the resource when no one is interacting with it.
    const hover = uiState?.hoveredMapObject;
    const selection = uiState?.selectedMapObject;
    const scrapList = (hover?.kind === 'scrap_field' || selection?.kind === 'scrap_field') && sim?.scrapFields;
    for (let i = 0; scrapList && i < scrapList.length; i++) {
      const sf = scrapList[i];
      if (
        !sf ||
        !(
          (hover?.kind === 'scrap_field' && hover.id === sf.id) ||
          (selection?.kind === 'scrap_field' && selection.id === sf.id)
        )
      )
        continue;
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
      pushAlignedGroundQuad(this, sx, sy, sz, r, r, PALETTE.fx.explosionCore, 0.39, 0.52, 14.0, 0, 0.0, frac);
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

    // The click-to-reveal Sat-Scan uses only live, allied recon zones.
    const stormActive = isIonStormActive(sim as unknown as VisibilitySimLike);
    const reconZones = sim?.reconZones || [];
    for (let i = 0; i < reconZones.length; i++) {
      const z = reconZones[i];
      if (!z || (z.life != null && z.life <= 0)) continue;
      if (z.team != null && !this._isFriendlyTeam(sim, z.team)) continue;
      const reduced = isRenderReducedMotion(this) || Boolean(uiState?.reducedMotion);
      const field = satScanField(z, time, stormActive, reduced, snapshotDelay(sim, alpha));
      const { x, z: cz, radius, age, angle, fade } = field;
      const y = this.sampleTerrainHeight(x, cz) + 0.18;
      const cyan = PALETTE.vitrix.voltaicMid;
      this._pushRadarDisc(x, y, cz, radius, cyan, 0, 0.92 * fade, angle, age);
      if (age >= 0 && age < 1.8) {
        const flash = fade * (1 - age / 1.8);
        const height = Math.min(radius * 1.45, 38);
        this._pushVerticalColumn(x, y, cz, height, 2.6, camera, cyan, 0, flash, 49, age);
        this._pushBillboardQuad(x, y, cz, 3.8, 3.8, camera, cyan, 0.9, 0.77 * flash, 1, 1);
        this._pushBillboardQuad(x, y, cz, 5.5, 1.25, camera, cyan, 1, flash, 46, 1);
      }
      this._pushRadarContactPings(sim, x, cz, radius, angle, camera, fade, reduced, alpha);
    }

    // Orbiting LEO Starshield Constellation Phased-Array SAR Swath + Contact Pings
    const orbitalSats = sim?.orbitalSats || (sim?.orbitalSat ? [sim.orbitalSat] : []);
    for (let sIdx = 0; sIdx < orbitalSats.length; sIdx++) {
      const sat = orbitalSats[sIdx];
      if (!sat || !sat.active) continue;
      if (!this.ignoreFog && !this._isFriendlyTeam(sim, numVal(sat.team, 0))) continue;
      this._pushOrbitalSatSwath(sim, sat, camera, time, alpha);
    }
    this._pushOrbitalLaunchAndBurnupFx(sim, camera, time, alpha);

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
    // Screen-space order feedback is drawn once by HUDController.
  },

  _drawFxPass(this: RendererContext, camera: CameraLike, time = 0): void {
    if (this._fxBuf.count === 0) return;
    const gl = this.gl;
    const prog = this.programs.fxOverlay;
    const gb = this.gbuffer;
    if (!prog || !gb) return;

    const u = prog._uniforms;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    beginFxOverlayBlend(gl);

    gl.useProgram(prog);
    const uboOk = Boolean(prog._hasCommonLightingUbo && this._syncCommonLightingUbo?.(camera, time));
    gl.uniform2f(u.uResolution, this.width, this.height);
    if (!uboOk) {
      gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
      gl.uniformMatrix4fv(u.uView, false, camera.view);
      gl.uniform3fv(u.uInkColor, this.inkColor);
      if (u.uTime) gl.uniform1f(u.uTime, time);
    }

    if (u.uFxNoise && this.procTex?.noiseTex) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.procTex.noiseTex);
      setStaticSampler(gl, prog, 'uFxNoise', u.uFxNoise, 4);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gb.rt1);
    setStaticSampler(gl, prog, 'uDepthTex', u.uDepthTex, 0);

    this.fxBatch.draw(this._fxBuf, this._stats);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  },
};
