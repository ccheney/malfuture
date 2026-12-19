/**
 * Building placement footprint grid, blocked exit apron boxes, influence zone contours,
 * selection brackets, rally lines, and unit status auras.
 */

import { TILE_SIZE, MAP_SIZE, lerp } from '../math.js';
import { PALETTE, getActiveColorblindMode, getPalette, getSemanticPalette } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
import { buildingFootprintVisible, getRememberedEnemyBuildings } from '../../game/fogMemory.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { STATUS } from './unitStatus.js';
import { visibleBridgeSurface } from './bridgeSurface.js';
import { groundLift } from '../../game/sim/movementHeight.js';
import { isRenderReducedMotion } from './postProcess.js';
import { pushAlignedGroundQuad } from './fxPrimitives.js';
import { isLiveEntity, numVal, optNum, strVal } from './subRendererCommon.js';
import {
  getUnitVisualScale,
  type CullBounds,
  type ProgramLike,
  type RenderEntityData,
  type RenderSimulationLike,
  type RenderUiStateLike,
  type RendererContext,
  type RgbTuple,
} from './programsAndBuffers.js';

const BRACKET_CORNERS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const BULLDOZE_COL: RgbTuple = [1.0, 0.78, 0.24];
const APRON_COL: RgbTuple = [1.0, 0.72, 0.16];

interface PendingPlacementGhost {
  type: string;
  tx: number;
  tz: number;
  createdAtMs: number;
}

const PENDING_PLACEMENT_TTL_MS = 2000;

function isPlacementTypeMatch(ghostType: string, buildingType: string): boolean {
  if (buildingType === ghostType) return true;
  if (ghostType === 'wall' && (buildingType === 'wallgate' || buildingType === 'wallturret')) return true;
  if (ghostType === 'gate' && buildingType === 'wallgate') return true;
  return false;
}

/**
 * Guest: drop the pending placement ghost for `type` at (tx, tz) at once, when the host refused the
 * placement (the 2 s timeout stays as the fallback for hosts that never answer). True if one was removed.
 */
export function clearPendingPlacementGhost(uiState: unknown, type: unknown, tx: unknown, tz: unknown): boolean {
  const pending = (uiState as { pendingPlacements?: PendingPlacementGhost[] } | null | undefined)?.pendingPlacements;
  if (!Array.isArray(pending)) return false;
  for (let i = pending.length - 1; i >= 0; i--) {
    const g = pending[i];
    if (
      g &&
      g.tx === tx &&
      g.tz === tz &&
      (g.type === type ||
        (typeof type === 'string' && typeof g.type === 'string' && isPlacementTypeMatch(g.type, type)))
    ) {
      pending.splice(i, 1);
      return true;
    }
  }
  return false;
}

// Each corner follows the same ground as the eventual building. A single
// height at tile centre cuts the uphill half of a placement preview away.
function pushPlacementTile(
  ctx: RendererContext,
  tx: number,
  tz: number,
  col: RgbTuple,
  alpha: number,
  line = false
): void {
  const x0 = tx * TILE_SIZE + 0.06;
  const x1 = (tx + 1) * TILE_SIZE - 0.06;
  const z0 = tz * TILE_SIZE + 0.06;
  const z1 = (tz + 1) * TILE_SIZE - 0.06;
  const lift = line ? 0.14 : 0.12;
  ctx._pushFxQuadRaw(
    x0,
    ctx.sampleTerrainHeight(x0, z0) + lift,
    z0,
    x1,
    ctx.sampleTerrainHeight(x1, z0) + lift,
    z0,
    x1,
    ctx.sampleTerrainHeight(x1, z1) + lift,
    z1,
    x0,
    ctx.sampleTerrainHeight(x0, z1) + lift,
    z1,
    col[0],
    col[1],
    col[2],
    line ? 0.9 : 0.85,
    alpha,
    4.0,
    1
  );
}

function pushPendingPlacementGhosts(
  ctx: RendererContext,
  sim: RenderSimulationLike | null | undefined,
  uiState: RenderUiStateLike | null | undefined,
  time: number
): void {
  const pending = (uiState as (RenderUiStateLike & { pendingPlacements?: PendingPlacementGhost[] }) | null | undefined)
    ?.pendingPlacements;
  if (!Array.isArray(pending) || pending.length === 0) return;

  if (!sim || !(sim as { isNetClient?: boolean }).isNetClient) {
    pending.length = 0;
    return;
  }

  const nowMs = Date.now();
  const localTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const buildings = sim.buildings || [];
  const ghostCol = getPalette().fx.harvestCyan;
  const pulse = 0.78 + 0.22 * Math.sin(time * 9.0);

  for (let i = pending.length - 1; i >= 0; i--) {
    const g = pending[i];
    if (!g || nowMs - g.createdAtMs >= PENDING_PLACEMENT_TTL_MS) {
      pending.splice(i, 1);
      continue;
    }
    let confirmed = false;
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi] as RenderEntityData | undefined;
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      if (
        b.tx === g.tx &&
        b.tz === g.tz &&
        typeof b.type === 'string' &&
        isPlacementTypeMatch(g.type, b.type) &&
        (b.team === undefined || b.team === localTeam)
      ) {
        confirmed = true;
        break;
      }
    }
    if (confirmed) {
      pending.splice(i, 1);
      continue;
    }

    const def = BUILDINGS[g.type] || { w: 2, h: 2 };
    const pw = def.w || 1;
    const ph = def.h || 1;
    const ageRatio = Math.max(0, Math.min(1, (nowMs - g.createdAtMs) / PENDING_PLACEMENT_TTL_MS));
    const alpha = 0.56 * (1.0 - ageRatio * 0.45) * pulse;
    for (let dz = 0; dz < ph; dz++) {
      for (let dx = 0; dx < pw; dx++) {
        pushPlacementTile(ctx, g.tx + dx, g.tz + dz, ghostCol, alpha);
      }
    }
  }
}

export const placementOverlayMethods = {
  _applyTerrainPlacementUniforms(
    this: RendererContext,
    tProg: ProgramLike,
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined
  ): void {
    const gl = this.gl;
    const placement = uiState?.placement;
    const showGrid = Boolean(placement && placement.tx !== undefined && placement.tz !== undefined);
    if (tProg._uniforms.uShowPlacementGrid) {
      gl.uniform1f(tProg._uniforms.uShowPlacementGrid, showGrid ? 1.0 : 0.0);
    }
    if (tProg._uniforms.uPlacementCenter) {
      const bDef = showGrid && placement ? BUILDINGS[placement.type] : null;
      const pw = placement?.w ?? bDef?.w ?? 2;
      const ph = placement?.h ?? bDef?.h ?? 2;
      const cx = showGrid && placement?.tx !== undefined ? (placement.tx + pw * 0.5) * TILE_SIZE : 0;
      const cz = showGrid && placement?.tz !== undefined ? (placement.tz + ph * 0.5) * TILE_SIZE : 0;
      gl.uniform2f(tProg._uniforms.uPlacementCenter, cx, cz);
    }

    let showInfluence = 0.0;
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    if (showGrid) {
      showInfluence = 1.0;
    } else if (uiState?.selectedIds && uiState.selectedIds.size > 0 && sim?.buildings) {
      for (let i = 0; i < sim.buildings.length; i++) {
        const b = sim.buildings[i] as RenderEntityData | undefined;
        if (!b || b.dead || (b.hp ?? 0) <= 0 || numVal(b.team, -1) !== localTeam) continue;
        if (b.id === undefined || !uiState.selectedIds.has(b.id)) continue;
        const bType = strVal(b.type);
        if (bType === 'yard' || BUILDINGS[bType]?.trains) {
          showInfluence = 0.28;
          break;
        }
      }
    }
    if (tProg._uniforms.uShowInfluence) {
      gl.uniform1f(tProg._uniforms.uShowInfluence, showInfluence);
    }
    if (tProg._uniforms.uInfluenceColor) {
      const pCol = this._getEntityTeamColors(sim, { team: localTeam }).primary;
      gl.uniform3fv(tProg._uniforms.uInfluenceColor, pCol);
    }
  },

  _pushSelectionBrackets(
    this: RendererContext,
    cx: number,
    cy: number,
    cz: number,
    halfW: number,
    halfD: number,
    col: RgbTuple,
    alpha = 0.95
  ): void {
    const cornerLen = Math.min(halfW, halfD) * 0.45;
    const lw = 0.08;
    const y = cy + 0.08;
    for (let i = 0; i < 4; i++) {
      const sx = BRACKET_CORNERS[i][0];
      const sz = BRACKET_CORNERS[i][1];
      const vx = cx + sx * halfW;
      const vz = cz + sz * halfD;
      // Horizontal arm
      this._pushGroundLine(vx, y, vz, vx - sx * cornerLen, y, vz, lw, col, 0.85, alpha, 0);
      // Vertical arm
      this._pushGroundLine(vx, y, vz, vx, y, vz - sz * cornerLen, lw, col, 0.85, alpha, 0);
    }
  },

  _pushSelectionAndUnitAuras(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined,
    time: number,
    alpha: number,
    fxBounds: CullBounds
  ): void {
    const phaseTime = isRenderReducedMotion(this) || uiState?.reducedMotion ? 0 : time;
    const selectedSet = uiState?.selectedIds instanceof Set ? uiState.selectedIds : null;
    const buildings = sim?.buildings || [];
    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;

    // 1. Selection brackets (ref_hud_vfx.png corner bracket style) & Rally lines
    const checkFogEnemy = !this.ignoreFog && localTeam >= 0;
    let drawnEnemyBuildingIds: Set<number> | null = null;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || !isLiveEntity(b)) continue;
      const isSelected = Boolean(b.selected || (selectedSet && b.id !== undefined && selectedSet.has(b.id)));
      // No per-building ground quad: the model plinth, the sun shadow and the height-field contact AO in
      // terrainCel.frag already ground every building, and the old radial quad showed about 3% at the footprint edge.
      if (!isSelected) continue;

      const bType = strVal(b.type);
      const bTeam = numVal(b.team, 0);
      const def = BUILDINGS[bType] || { w: 2, h: 2 };
      const wTiles = b.w ?? def.w;
      const hTiles = b.h ?? def.h;
      const bwHalf = wTiles * TILE_SIZE * 0.5;
      const bdHalf = hTiles * TILE_SIZE * 0.5;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - wTiles * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - hTiles * 0.5);
      const bx = b.x ?? (btx + wTiles * 0.5) * TILE_SIZE;
      const bz = b.z ?? (btz + hTiles * 0.5) * TILE_SIZE;
      const by = b.y ?? this.sampleTerrainHeight(bx, bz);
      const friendly = bTeam === localTeam || this._isFriendlyTeam(sim, bTeam);
      if (checkFogEnemy && !friendly) {
        if (
          isEnemySleeperHiddenToViewer(
            b as unknown as VisibilityBuildingLike,
            sim as unknown as VisibilitySimLike,
            localTeam,
            false
          )
        ) {
          continue;
        }
        const liveVis = sim?.fog
          ? buildingFootprintVisible(sim.fog, { type: bType, tx: btx, tz: btz, w: wTiles, h: hTiles, x: bx, z: bz })
          : this._isWorldVisible
            ? this._isWorldVisible(sim, bx, bz)
            : true;
        if (!liveVis) {
          continue;
        }
        if (typeof b.id === 'number') (drawnEnemyBuildingIds ??= new Set()).add(b.id);
      }

      const bw = bwHalf + 0.25;
      const bd = bdHalf + 0.25;
      const selFx = getPalette().fx; // Standard mode: PALETTE.fx; colour-vision modes: their friend/foe colours
      const bCol = bTeam === localTeam ? selFx.selectGreen : friendly ? selFx.harvestCyan : selFx.attackRed;
      this._pushSelectionBrackets(bx, by, bz, bw, bd, bCol, 0.96);

      // Rally line for Droid Assembly / War Foundry
      const rallyX = optNum(b.rallyX);
      const rallyZ = optNum(b.rallyZ);
      if ((friendly || this.ignoreFog) && rallyX !== undefined && rallyZ !== undefined) {
        const ry = this.sampleTerrainHeight(rallyX, rallyZ) + 0.1;
        const segments = 10;
        for (let s = 0; s < segments; s += 2) {
          const t0 = s / segments;
          const t1 = (s + 1) / segments;
          this._pushGroundLine(
            lerp(bx, rallyX, t0),
            lerp(by + 0.2, ry, t0),
            lerp(bz, rallyZ, t0),
            lerp(bx, rallyX, t1),
            lerp(by + 0.2, ry, t1),
            lerp(bz, rallyZ, t1),
            0.07,
            selFx.harvestCyan,
            0.9,
            0.85,
            1
          );
        }
        const hc = selFx.harvestCyan;
        this._pushFxQuadRaw(
          rallyX - 0.8,
          ry,
          rallyZ - 0.8,
          rallyX + 0.8,
          ry,
          rallyZ - 0.8,
          rallyX + 0.8,
          ry,
          rallyZ + 0.8,
          rallyX - 0.8,
          ry,
          rallyZ + 0.8,
          hc[0],
          hc[1],
          hc[2],
          1.0,
          0.95,
          3.0,
          1
        );
      }
    }

    // Selection brackets for selected remembered enemy building ghosts under FOG_EXPLORED (no rally lines)
    if (checkFogEnemy && sim?.fog && selectedSet && selectedSet.size > 0) {
      const ghosts = getRememberedEnemyBuildings(sim, localTeam);
      const selFx = getPalette().fx;
      for (let i = 0; i < ghosts.length; i++) {
        const g = ghosts[i];
        if (!selectedSet.has(g.id) || drawnEnemyBuildingIds?.has(g.id)) continue;
        const gy = Number.isFinite(g.y) ? g.y : this.sampleTerrainHeight(g.x, g.z);
        this._pushSelectionBrackets(
          g.x,
          gy,
          g.z,
          g.w * TILE_SIZE * 0.5 + 0.25,
          g.h * TILE_SIZE * 0.5 + 0.25,
          selFx.attackRed,
          0.78
        );
      }
    }

    const units = sim?.units || [];
    const bridgeY = visibleBridgeSurface(sim, this.ignoreFog);
    for (let i = 0; i < units.length; i++) {
      const u = units[i] as RenderEntityData | undefined;
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const uXVal = numVal(u.x, 0);
      const uZVal = numVal(u.z, 0);
      const ux = lerp(numVal(u.prevX, uXVal), uXVal, alpha);
      const uz = lerp(numVal(u.prevZ, uZVal), uZVal, alpha);
      const isSelected = Boolean(u.selected || (selectedSet && u.id !== undefined && selectedSet.has(u.id)));
      if (!isSelected && (ux < fxMinX || ux > fxMaxX || uz < fxMinZ || uz > fxMaxZ)) continue;
      const uTeam = numVal(u.team, 0);
      const isFriendly = this._isFriendlyTeam(sim, uTeam);
      const visible =
        isFriendly ||
        this.ignoreFog ||
        (this._isWorldVisible(sim, ux, uz) &&
          !isEnemyUnitConcealedToViewer(
            u as unknown as VisibilityUnitLike,
            sim as unknown as VisibilitySimLike,
            localTeam,
            false
          ));
      if (!visible) continue;

      const uType = strVal(u.type);
      const unitDef = UNITS[uType];
      const terrainY = this.sampleTerrainHeight(ux, uz);
      const deck = bridgeY?.(ux, uz, terrainY, groundLift(u) > 0);
      const groundY = deck ?? terrainY;
      const isFlying = Boolean(u.flying || unitDef?.flying);
      const uy = isFlying || deck !== undefined ? groundY : (optNum(u.y) ?? groundY);
      const rawRad = u.radius ?? unitDef?.radius ?? 0.65;
      const rad = rawRad * getUnitVisualScale(uType) + 0.2;

      // Crisp dark-ink oval drop shadow & hover light beneath flying gunships, maglev, or heavy ground units
      if (isFlying) {
        const sy = groundY + 0.05;
        pushAlignedGroundQuad(this, ux, sy, uz, rad * 1.05, rad * 0.82, PALETTE.ink, 0.0, 0.46, 5.0, 0);
        const hr = rad * 1.12;
        pushAlignedGroundQuad(
          this,
          ux,
          sy + 0.02,
          uz,
          hr,
          hr,
          PALETTE.vitrix.voltaicMid,
          0,
          0.51,
          STATUS.lift,
          0,
          phaseTime + (u.id ?? i) * 0.73
        );
      } else {
        if (rawRad >= 0.72) {
          const isMaglev = Boolean(u.maglev || unitDef?.maglev);
          pushAlignedGroundQuad(
            this,
            ux,
            groundY + 0.03,
            uz,
            rad * 1.04,
            rad * 0.86,
            PALETTE.ink,
            0.0,
            isMaglev ? 0.34 : 0.28,
            5.0,
            0
          );
        }
        if (u.maglev || unitDef?.maglev) {
          const sy = groundY + 0.04;
          const hr = rad * 0.72;
          const vm = PALETTE.vitrix.voltaicMid;
          this._pushFxQuadRaw(
            ux - hr,
            sy,
            uz - hr,
            ux + hr,
            sy,
            uz - hr,
            ux + hr,
            sy,
            uz + hr,
            ux - hr,
            sy,
            uz + hr,
            vm[0],
            vm[1],
            vm[2],
            0.65,
            0.2 + 0.05 * Math.sin(phaseTime * 2 + i),
            1.0,
            0
          );
        }
      }

      if (isSelected) {
        const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
        const selFx = getPalette().fx; // Standard mode: PALETTE.fx; colour-vision modes: their friend/foe colours
        const col =
          uTeam === localTeam
            ? uType === 'harvester'
              ? selFx.harvestCyan
              : selFx.selectGreen
            : isFriendly
              ? selFx.harvestCyan
              : selFx.attackRed;
        this._pushSelectionBrackets(ux, uy, uz, rad, rad, col, 0.95);
        // Queued move and patrol paths are drawn once, by the HUD overlay (getOrderPathPoints in src/ui/hud.ts).
      }
    }
  },

  _pushPlacementOverlay(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined,
    time: number
  ): void {
    pushPendingPlacementGhosts(this, sim, uiState, time);

    // 2. Building Placement Footprint Ghost (uiState.placement)
    const placement = uiState?.placement;
    if (!placement || placement.tx === undefined || placement.tz === undefined) return;

    const buildings = sim?.buildings || [];
    const def = BUILDINGS[placement.type] || { w: placement.w || 2, h: placement.h || 2, influenceRadius: 0 };
    const pw = placement.w ?? def.w;
    const ph = placement.h ?? def.h;
    // Standard mode keeps the green and red footprint; the colour-vision modes use their valid and
    // invalid colours.
    const sem = getActiveColorblindMode() === 'normal' ? null : getSemanticPalette();
    const validCol = sem ? sem.validRgb : PALETTE.fx.selectGreen;
    const bulldozeCol = BULLDOZE_COL;
    const badCol = sem ? sem.invalidRgb : PALETTE.fx.attackRed;

    if (Array.isArray(placement.lineTiles) && placement.lineTiles.length > 0) {
      for (let lt = 0; lt < placement.lineTiles.length; lt++) {
        const item = placement.lineTiles[lt];
        const col = !item.valid ? badCol : item.willBulldoze ? bulldozeCol : validCol;
        pushPlacementTile(this, item.tx, item.tz, col, 0.9, true);
      }
    } else {
      for (let dz = 0; dz < ph; dz++) {
        for (let dx = 0; dx < pw; dx++) {
          const tx = placement.tx + dx;
          const tz = placement.tz + dz;
          const tileValid = placement.tileMask ? Boolean(placement.tileMask[dz * pw + dx]) : Boolean(placement.valid);
          const col = !tileValid ? badCol : placement.willBulldoze ? bulldozeCol : validCol;
          pushPlacementTile(this, tx, tz, col, 0.88);
        }
      }
      const fpX0 = placement.tx * TILE_SIZE + 0.04;
      const fpX1 = (placement.tx + pw) * TILE_SIZE - 0.04;
      const fpZ0 = placement.tz * TILE_SIZE + 0.04;
      const fpZ1 = (placement.tz + ph) * TILE_SIZE - 0.04;
      const fpY00 = this.sampleTerrainHeight(fpX0, fpZ0) + 0.16;
      const fpY10 = this.sampleTerrainHeight(fpX1, fpZ0) + 0.16;
      const fpY11 = this.sampleTerrainHeight(fpX1, fpZ1) + 0.16;
      const fpY01 = this.sampleTerrainHeight(fpX0, fpZ1) + 0.16;
      const fpCol = !placement.valid ? badCol : placement.willBulldoze ? bulldozeCol : validCol;
      this._pushGroundLine(fpX0, fpY00, fpZ0, fpX1, fpY10, fpZ0, 0.09, fpCol, 1.15, 0.92, 1);
      this._pushGroundLine(fpX1, fpY10, fpZ0, fpX1, fpY11, fpZ1, 0.09, fpCol, 1.15, 0.92, 1);
      this._pushGroundLine(fpX1, fpY11, fpZ1, fpX0, fpY01, fpZ1, 0.09, fpCol, 1.15, 0.92, 1);
      this._pushGroundLine(fpX0, fpY01, fpZ1, fpX0, fpY00, fpZ0, 0.09, fpCol, 1.15, 0.92, 1);

      // Draw reserved South Unit Exit / Harvester Dock keep-clear apron for ghost and nearby structures
      const apronCol = APRON_COL;
      const pushApronBox = (atx: number, atz: number, apw: number): void => {
        if (atz < 0 || atz >= MAP_SIZE) return;
        const ax0 = atx * TILE_SIZE + 0.08;
        const ax1 = (atx + apw) * TILE_SIZE - 0.08;
        const az0 = atz * TILE_SIZE + 0.08;
        const az1 = (atz + 1) * TILE_SIZE - 0.08;
        const y00 = this.sampleTerrainHeight(ax0, az0) + 0.15;
        const y10 = this.sampleTerrainHeight(ax1, az0) + 0.15;
        const y11 = this.sampleTerrainHeight(ax1, az1) + 0.15;
        const y01 = this.sampleTerrainHeight(ax0, az1) + 0.15;
        this._pushGroundLine(ax0, y00, az0, ax1, y10, az0, 0.06, apronCol, 1.0, 0.72, 1);
        this._pushGroundLine(ax1, y10, az0, ax1, y11, az1, 0.06, apronCol, 1.0, 0.72, 1);
        this._pushGroundLine(ax1, y11, az1, ax0, y01, az1, 0.06, apronCol, 1.0, 0.72, 1);
        this._pushGroundLine(ax0, y01, az1, ax0, y00, az0, 0.06, apronCol, 1.0, 0.72, 1);
        for (let dx = 1; dx < apw; dx++) {
          const mx = (atx + dx) * TILE_SIZE;
          const ym0 = this.sampleTerrainHeight(mx, az0) + 0.14;
          const ym1 = this.sampleTerrainHeight(mx, az1) + 0.14;
          this._pushGroundLine(mx, ym0, az0, mx, ym1, az1, 0.04, apronCol, 0.85, 0.48, 1);
        }
      };

      if (sim?.hasExitApron?.(placement.type)) {
        pushApronBox(placement.tx, placement.tz + ph, pw);
      }
      const gcx = placement.tx + pw * 0.5;
      const gcz = placement.tz + ph * 0.5;
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const checkFogEnemy = !this.ignoreFog && localTeam >= 0;
      let drawnApronEnemyIds: Set<number> | null = null;
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi] as RenderEntityData | undefined;
        const bType = strVal(b?.type);
        if (!b || b.dead || (b.hp ?? 0) <= 0 || !sim?.hasExitApron?.(bType)) continue;
        const bw = b.w ?? BUILDINGS[bType]?.w ?? 2;
        const bh = b.h ?? BUILDINGS[bType]?.h ?? 2;
        const btx = b.tx ?? 0;
        const btz = b.tz ?? 0;
        const bTeam = numVal(b.team, 0);
        if (checkFogEnemy && !this._isFriendlyTeam(sim, bTeam)) {
          const liveVis = sim?.fog
            ? buildingFootprintVisible(sim.fog, { type: bType, tx: btx, tz: btz, w: bw, h: bh, x: b.x, z: b.z })
            : this._isWorldVisible
              ? this._isWorldVisible(sim, b.x ?? (btx + bw * 0.5) * TILE_SIZE, b.z ?? (btz + bh * 0.5) * TILE_SIZE)
              : true;
          if (!liveVis) continue;
          if (typeof b.id === 'number') (drawnApronEnemyIds ??= new Set()).add(b.id);
        }
        if (Math.hypot(btx + bw * 0.5 - gcx, btz + bh * 0.5 - gcz) <= 24) {
          pushApronBox(btx, btz + bh, bw);
        }
      }
      if (checkFogEnemy && sim?.fog) {
        const ghosts = getRememberedEnemyBuildings(sim, localTeam);
        for (let gi = 0; gi < ghosts.length; gi++) {
          const g = ghosts[gi];
          if (drawnApronEnemyIds?.has(g.id) || !sim?.hasExitApron?.(g.type)) continue;
          if (Math.hypot(g.tx + g.w * 0.5 - gcx, g.tz + g.h * 0.5 - gcz) <= 24) {
            pushApronBox(g.tx, g.tz + g.h, g.w);
          }
        }
      }
    }

    // Ghost Expansion Preview Ring showing how much NEW territory this structure will add
    const infRadTiles = ('influenceRadius' in def ? def.influenceRadius : 0) || 0;
    if (infRadTiles > 0) {
      const cx = (placement.tx + pw * 0.5) * TILE_SIZE;
      const cz = (placement.tz + ph * 0.5) * TILE_SIZE;
      const r = infRadTiles * TILE_SIZE;
      const ringCol = placement.valid ? (sem ? sem.allyRgb : PALETTE.fx.harvestCyan) : badCol;
      const ringAlpha = placement.valid ? 0.72 : 0.42;
      const segs = 36;
      const spinOff = time * 0.22;
      for (let s = 0; s < segs; s++) {
        const a0 = (s / segs) * Math.PI * 2 + spinOff;
        const a1 = ((s + 0.58) / segs) * Math.PI * 2 + spinOff;
        const x0 = cx + Math.cos(a0) * r;
        const z0 = cz + Math.sin(a0) * r;
        const x1 = cx + Math.cos(a1) * r;
        const z1 = cz + Math.sin(a1) * r;
        const y0 = this.sampleTerrainHeight(x0, z0) + 0.16;
        const y1 = this.sampleTerrainHeight(x1, z1) + 0.16;
        this._pushGroundLine(x0, y0, z0, x1, y1, z1, 0.11, ringCol, 1.35, ringAlpha, 1);
      }
    }
  },
};
