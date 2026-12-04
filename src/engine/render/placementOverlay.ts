/**
 * Building placement footprint grid, blocked exit apron boxes, influence zone contours,
 * selection brackets, rally lines, dashed waypoint/patrol paths, and unit status auras.
 */

import { TILE_SIZE, MAP_SIZE, lerp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { BUILDINGS, UNITS } from '../../game/config.js';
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

function numVal(v: unknown, fallback = 0): number {
  return typeof v === 'number' ? v : fallback;
}

function optNum(v: unknown): number | undefined {
  return typeof v === 'number' ? v : undefined;
}

function strVal(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

interface PathPointLike {
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
  tx?: number;
  tz?: number;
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

  _pushDashedGroundPath(
    this: RendererContext,
    startX: number,
    startZ: number,
    rawPoints: Array<unknown>,
    col: RgbTuple,
    closeLoop = false
  ): void {
    if (!Array.isArray(rawPoints) || rawPoints.length === 0) return;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < rawPoints.length; i++) {
      const pt = rawPoints[i];
      if (!pt) continue;
      if (Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
        pts.push([pt[0], pt[1]]);
      } else if (typeof pt === 'object') {
        const obj = pt as PathPointLike;
        if (obj.x !== undefined && obj.z !== undefined) pts.push([obj.x, obj.z]);
        else if (obj.wx !== undefined && obj.wz !== undefined) pts.push([obj.wx, obj.wz]);
        else if (obj.tx !== undefined && obj.tz !== undefined) {
          pts.push([(obj.tx + 0.5) * TILE_SIZE, (obj.tz + 0.5) * TILE_SIZE]);
        }
      }
    }
    if (pts.length === 0) return;

    const dashLen = 0.65;
    const gapLen = 0.45;
    const stepLen = dashLen + gapLen;
    let prevX = startX;
    let prevZ = startZ;

    const drawSeg = (ax: number, az: number, bx: number, bz: number): void => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) return;
      for (let d = 0; d < len; d += stepLen) {
        const t0 = d / len;
        const t1 = Math.min(1.0, (d + dashLen) / len);
        const sx0 = lerp(ax, bx, t0);
        const sz0 = lerp(az, bz, t0);
        const sx1 = lerp(ax, bx, t1);
        const sz1 = lerp(az, bz, t1);
        const sy0 = this.sampleTerrainHeight(sx0, sz0) + 0.14;
        const sy1 = this.sampleTerrainHeight(sx1, sz1) + 0.14;
        this._pushGroundLine(sx0, sy0, sz0, sx1, sy1, sz1, 0.065, col, 1.0, 0.88, 1);
      }
    };

    for (let i = 0; i < pts.length; i++) {
      const [nx, nz] = pts[i];
      drawSeg(prevX, prevZ, nx, nz);
      const ny = this.sampleTerrainHeight(nx, nz) + 0.14;
      const r = 0.42;
      this._pushFxQuad(
        [nx - r, ny, nz - r],
        [nx + r, ny, nz - r],
        [nx + r, ny, nz + r],
        [nx - r, ny, nz + r],
        col,
        1.1,
        0.9,
        3.0,
        1
      );
      prevX = nx;
      prevZ = nz;
    }
    if (closeLoop && pts.length >= 2) {
      drawSeg(prevX, prevZ, pts[0][0], pts[0][1]);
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
    const corners: Array<[number, number]> = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = corners[i];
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
    const selectedSet = uiState?.selectedIds instanceof Set ? uiState.selectedIds : null;
    const buildings = sim?.buildings || [];

    // 1. Selection brackets (ref_hud_vfx.png corner bracket style) & Rally lines
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i] as RenderEntityData | undefined;
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const isSelected = Boolean(b.selected || (selectedSet && b.id !== undefined && selectedSet.has(b.id)));
      if (!isSelected) continue;

      const bType = strVal(b.type);
      const bTeam = numVal(b.team, 0);
      const def = BUILDINGS[bType] || { w: 2, h: 2 };
      const bw = (b.w ?? def.w) * TILE_SIZE * 0.5 + 0.25;
      const bd = (b.h ?? def.h) * TILE_SIZE * 0.5 + 0.25;
      const bx = b.x ?? ((b.tx ?? 0) + (b.w ?? def.w) * 0.5) * TILE_SIZE;
      const bz = b.z ?? ((b.tz ?? 0) + (b.h ?? def.h) * 0.5) * TILE_SIZE;
      const by = b.y ?? this.sampleTerrainHeight(bx, bz);
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const bCol =
        bTeam === localTeam
          ? PALETTE.fx.selectGreen
          : this._isFriendlyTeam(sim, bTeam)
            ? PALETTE.fx.harvestCyan
            : PALETTE.fx.attackRed;
      this._pushSelectionBrackets(bx, by, bz, bw, bd, bCol, 0.96);

      // Rally line for Droid Assembly / War Foundry
      const rallyX = optNum(b.rallyX);
      const rallyZ = optNum(b.rallyZ);
      if (rallyX !== undefined && rallyZ !== undefined) {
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
            PALETTE.fx.harvestCyan,
            0.9,
            0.85,
            1
          );
        }
        this._pushFxQuad(
          [rallyX - 0.8, ry, rallyZ - 0.8],
          [rallyX + 0.8, ry, rallyZ - 0.8],
          [rallyX + 0.8, ry, rallyZ + 0.8],
          [rallyX - 0.8, ry, rallyZ + 0.8],
          PALETTE.fx.harvestCyan,
          1.0,
          0.95,
          3.0,
          1
        );
      }
    }

    const { minX: fxMinX, maxX: fxMaxX, minZ: fxMinZ, maxZ: fxMaxZ } = fxBounds;
    const units = sim?.units || [];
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
      const visible = isFriendly || this._isWorldVisible(sim, ux, uz);
      if (!visible) continue;

      const uType = strVal(u.type);
      const groundY = this.sampleTerrainHeight(ux, uz);
      const isFlying = Boolean(u.flying || UNITS[uType]?.flying);
      const uy = isFlying ? groundY : (optNum(u.y) ?? groundY);
      const rad = (u.radius ?? UNITS[uType]?.radius ?? 0.65) * getUnitVisualScale(uType) + 0.2;

      // Crisp dark-ink oval drop shadow & hover ring beneath flying gunships or maglev units
      if (isFlying) {
        const sw = rad * 1.05;
        const sd = rad * 0.82;
        const sy = groundY + 0.05;
        this._pushFxQuad(
          [ux - sw, sy, uz - sd],
          [ux + sw, sy, uz - sd],
          [ux + sw, sy, uz + sd],
          [ux - sw, sy, uz + sd],
          PALETTE.ink,
          0.0,
          0.46,
          5.0,
          0
        );
        const hr = rad * 1.12;
        this._pushFxQuad(
          [ux - hr, sy + 0.02, uz - hr],
          [ux + hr, sy + 0.02, uz - hr],
          [ux + hr, sy + 0.02, uz + hr],
          [ux - hr, sy + 0.02, uz + hr],
          PALETTE.vitrix.voltaicMid,
          0.9,
          0.32,
          3.0,
          0
        );
      } else if (u.maglev || UNITS[uType]?.maglev) {
        const sy = groundY + 0.05;
        const hr = rad * 0.95;
        this._pushFxQuad(
          [ux - hr, sy, uz - hr],
          [ux + hr, sy, uz - hr],
          [ux + hr, sy, uz + hr],
          [ux - hr, sy, uz + hr],
          PALETTE.vitrix.voltaicMid,
          0.85,
          0.35 + 0.12 * Math.sin(time * 8 + i),
          3.0,
          0
        );
      }

      // EMP disruption arcs around stunned units
      if (numVal(u.empTimer, 0) > 0 && visible) {
        const er = rad * 0.95;
        const ay = uy + (isFlying ? 0.6 : 0.9);
        const ang = time * 14 + i * 1.7;
        this._pushGroundLine(
          ux + Math.cos(ang) * er * 0.4,
          ay + 0.3,
          uz + Math.sin(ang) * er * 0.4,
          ux - Math.cos(ang) * er * 0.5,
          ay - 0.1,
          uz - Math.sin(ang) * er * 0.5,
          0.06,
          PALETTE.vitrix.voltaicCore,
          1.9,
          0.9,
          0
        );
      }

      if (isSelected) {
        const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
        const col =
          uTeam === localTeam
            ? uType === 'harvester'
              ? PALETTE.fx.harvestCyan
              : PALETTE.fx.selectGreen
            : isFriendly
              ? PALETTE.fx.harvestCyan
              : PALETTE.fx.attackRed;
        this._pushSelectionBrackets(ux, uy, uz, rad, rad, col, 0.95);
        if (uTeam === localTeam && Array.isArray(u.waypoints) && u.waypoints.length > 0) {
          this._pushDashedGroundPath(ux, uz, u.waypoints, PALETTE.fx.harvestCyan, false);
        }
        if (uTeam === localTeam && Array.isArray(u.patrolPoints) && u.patrolPoints.length > 0) {
          this._pushDashedGroundPath(ux, uz, u.patrolPoints, PALETTE.fx.gold, true);
        }
      }

      // Vitrix corrosion hazard ring beneath unshielded droids taking crystal damage (skip if in fog)
      if (u.irradiated && visible) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 8.0 + i);
        const r = rad * (1.1 + 0.15 * pulse);
        this._pushFxQuad(
          [ux - r, uy + 0.06, uz - r],
          [ux + r, uy + 0.06, uz - r],
          [ux + r, uy + 0.06, uz + r],
          [ux - r, uy + 0.06, uz + r],
          PALETTE.vitrix.viridianCore,
          1.1,
          0.7 * pulse,
          3.0,
          0
        );
      }
    }
  },

  _pushPlacementOverlay(
    this: RendererContext,
    sim: RenderSimulationLike | null | undefined,
    uiState: RenderUiStateLike | null | undefined,
    time: number
  ): void {
    // 2. Building Placement Footprint Ghost (uiState.placement)
    const placement = uiState?.placement;
    if (!placement || placement.tx === undefined || placement.tz === undefined) return;

    const buildings = sim?.buildings || [];
    const def = BUILDINGS[placement.type] || { w: placement.w || 2, h: placement.h || 2, influenceRadius: 0 };
    const pw = placement.w ?? def.w;
    const ph = placement.h ?? def.h;
    const validCol = PALETTE.fx.selectGreen;
    const bulldozeCol: RgbTuple = [1.0, 0.78, 0.24];
    const badCol = PALETTE.fx.attackRed;

    if (Array.isArray(placement.lineTiles) && placement.lineTiles.length > 0) {
      for (let lt = 0; lt < placement.lineTiles.length; lt++) {
        const item = placement.lineTiles[lt];
        const x0 = item.tx * TILE_SIZE + 0.06;
        const x1 = (item.tx + 1) * TILE_SIZE - 0.06;
        const z0 = item.tz * TILE_SIZE + 0.06;
        const z1 = (item.tz + 1) * TILE_SIZE - 0.06;
        const y = this.sampleTerrainHeight((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.14;
        const col = !item.valid ? badCol : item.willBulldoze ? bulldozeCol : validCol;
        this._pushFxQuad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col, 0.9, 0.9, 4.0, 1);
      }
    } else {
      for (let dz = 0; dz < ph; dz++) {
        for (let dx = 0; dx < pw; dx++) {
          const tx = placement.tx + dx;
          const tz = placement.tz + dz;
          const x0 = tx * TILE_SIZE + 0.06;
          const x1 = (tx + 1) * TILE_SIZE - 0.06;
          const z0 = tz * TILE_SIZE + 0.06;
          const z1 = (tz + 1) * TILE_SIZE - 0.06;
          const y = this.sampleTerrainHeight((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.12;
          const tileValid = placement.tileMask ? Boolean(placement.tileMask[dz * pw + dx]) : Boolean(placement.valid);
          const col = !tileValid ? badCol : placement.willBulldoze ? bulldozeCol : validCol;
          this._pushFxQuad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col, 0.85, 0.88, 4.0, 1);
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
      const apronCol: RgbTuple = [1.0, 0.72, 0.16];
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
      for (let bi = 0; bi < buildings.length; bi++) {
        const b = buildings[bi] as RenderEntityData | undefined;
        const bType = strVal(b?.type);
        if (!b || (b.hp ?? 0) <= 0 || !sim?.hasExitApron?.(bType)) continue;
        const bw = b.w ?? BUILDINGS[bType]?.w ?? 2;
        const bh = b.h ?? BUILDINGS[bType]?.h ?? 2;
        const btx = b.tx ?? 0;
        const btz = b.tz ?? 0;
        if (Math.hypot(btx + bw * 0.5 - gcx, btz + bh * 0.5 - gcz) <= 24) {
          pushApronBox(btx, btz + bh, bw);
        }
      }
    }

    // Ghost Expansion Preview Ring showing how much NEW territory this structure will add
    const infRadTiles = ('influenceRadius' in def ? def.influenceRadius : 0) || 0;
    if (infRadTiles > 0) {
      const cx = (placement.tx + pw * 0.5) * TILE_SIZE;
      const cz = (placement.tz + ph * 0.5) * TILE_SIZE;
      const r = infRadTiles * TILE_SIZE;
      const ringCol = placement.valid ? PALETTE.fx.harvestCyan : PALETTE.fx.attackRed;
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
