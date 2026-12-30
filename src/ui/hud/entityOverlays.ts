import { reportText } from '../../i18n/warReports.js';
import { BUILDINGS, UNITS, POWERS } from '../../game/config.js';
import { getActiveColorblindMode, getSemanticPalette } from '../../assets/palette.js';
import { TILE_SIZE, clamp, lerp, projectToScreen } from '../../engine/math.js';
import { visibleBridgeSurface } from '../../engine/render/bridgeSurface.js';
import { renderGroundY, renderX, renderZ } from '../../engine/render/motion.js';
import type { RenderSimulationLike } from '../../engine/render/programsAndBuffers.js';
import { PICK_HEIGHT } from '../../game/mapObjects.js';
import { paintSiteReadout, siteReadout } from '../siteReadout.js';
import { drawAirliftRange } from '../airliftHud.js';
import { collectCampaignWorldMarkers } from '../../game/campaign/runtime/fieldView.js';
import type { CampaignScenarioEngine } from '../../game/campaign/runtime/scenarioEngine.js';
import { type CampaignGameMap } from '../../game/map/campaign/types.js';
import { t } from '../../i18n/format.js';
import { formatSimPopup } from '../../i18n/simFormat.js';
import { drawRankGlints, drawConditionGlints, drawScanGlint, traceOrderTicks } from '../unitGlints.js';
import {
  isEnemySleeperHiddenToViewer,
  isEnemyUnitConcealedToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
  type VisibilityUnitLike,
} from '../../game/visibilityHelpers.js';
import { buildingFootprintVisible } from '../../game/fogMemory.js';
import { formatPopupText } from '../domUtils.js';
import { type SimulationLike, type UnitState } from '../../game/types.js';
import { getVisibleDoomsdayStrikes, type HudSimLike, getOrderPathPoints } from './viewModels.js';
import type { HUDController } from './controller.js';

// Only moving, drawn units need a new height sample. Keep explicit world
// heights in static previews and avoid reading terrain behind the fog.
function overlayHeight(
  sim: HudSimLike,
  u: Record<string, any>,
  x: number,
  z: number,
  bridgeY: ReturnType<typeof visibleBridgeSurface>,
  enemy = false
): number | null {
  const y = u.wy ?? u.y ?? 0;
  if (x === (u.wx ?? u.x) && z === (u.wz ?? u.z)) return y;
  if (sim.fog?.isWorldVisible?.(x, z) === false) return enemy ? null : y;
  const terrain = sim.map?.getHeightAtWorld?.(x, z);
  if (terrain == null) return y;
  const def = UNITS[u.type];
  if (u.flying || def?.flying) return terrain + (u.hoverHeight ?? def?.hoverHeight ?? 3.8);
  return renderGroundY(u, x, z, terrain, bridgeY);
}

export function drawEntityOverlays(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  alpha = 1
): void {
  const selectedSet = this._populateOverlaySelectedSet(uiState);
  const groupLookup = uiState.unitToGroup || new Map();
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const isVisibleWorld = (wx: number, wz: number): boolean =>
    !sim.fog || typeof sim.fog.isWorldVisible !== 'function' ? true : Boolean(sim.fog.isWorldVisible(wx, wz));
  const hasAiMesh = Boolean(
    sim.hasResearch?.(playerTeam, 'upg_ai_telemetry') ?? sim.teams?.[playerTeam]?.research?.has?.('upg_ai_telemetry')
  );
  drawUnitOverlays.call(
    this,
    sim,
    playerTeam,
    isVisibleWorld,
    uiState,
    selectedSet,
    groupLookup,
    hasAiMesh,
    viewProj,
    w,
    h,
    ctx,
    alpha
  );

  // Selected / damaged building health bar + rally line
  // Enemy building bars only appear when the building's footprint is in live vision (FOG_VISIBLE) or ignoreFog.
  const ignoreFog = Boolean(uiState.ignoreFog) || playerTeam < 0;
  const visSim = sim as unknown as VisibilitySimLike;
  for (const b of sim.buildings || []) {
    if (!b || b.dead || b.hp <= 0) continue;
    const isEnemy = this._isEnemyTeam(sim, playerTeam, b.team);
    if (isEnemy && !ignoreFog) {
      if (isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, playerTeam, false)) {
        continue;
      }
      if (sim.fog && !buildingFootprintVisible(sim.fog, b)) {
        continue;
      }
    }

    const isSelected = selectedSet.has(b.id);
    const maxHp = b.maxHp || BUILDINGS[b.type]?.hp || 500;
    const damaged = b.hp < maxHp * 0.99;
    const isConstructing = b.buildProgress !== undefined && b.buildProgress < 1.0;
    const bMaxShield = !isConstructing && b.type !== 'aegis_dome' ? Number(b.maxShieldHp ?? 0) : 0;
    const bCurShield = bMaxShield > 0 ? clamp(Number(b.shieldHp ?? 0), 0, bMaxShield) : 0;
    const bShieldDamaged = bMaxShield > 0 && bCurShield < bMaxShield * 0.99;
    const isHive =
      !isConstructing && (b.type === 'hive' || b.type === 'repairbay') && (b.droneMax || BUILDINGS[b.type]?.droneMax);
    const hiveMax = isHive ? (b.droneMax ?? BUILDINGS[b.type]?.droneMax ?? (b.type === 'repairbay' ? 6 : 80)) : 0;
    const hiveRes = isHive ? Math.floor(b.droneReserve ?? hiveMax) : 0;
    const showHiveDrones = isHive && (isSelected || hiveRes < hiveMax);
    if (!isSelected && !damaged && !bShieldDamaged && !isConstructing && !showHiveDrones) continue;

    const wx = b.wx ?? b.x ?? 0;
    const wy = (b.wy ?? b.y ?? 0) + 3.0;
    const wz = b.wz ?? b.z ?? 0;
    const scr = projectToScreen(wx, wy, wz, viewProj, w, h, this._projScratch);
    if (scr && scr.visible) {
      const bw = isConstructing ? 56 : 42;
      const bx = Math.round(scr.x - bw / 2);
      const by = Math.round(scr.y - 10);

      if (isConstructing) {
        const prog = clamp(b.buildProgress, 0, 1);
        const pct = Math.round(prog * 100);
        const fac = b.faction || sim.teams?.[b.team]?.faction || 'ironbloom';
        const barCol = fac === 'glassbone' ? '#3ef7ff' : fac === 'chitin' ? '#c842ff' : '#f5c438';

        ctx.fillStyle = '#111318';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 8);
        ctx.fillStyle = '#242c38';
        ctx.fillRect(bx, by, bw, 6);
        ctx.fillStyle = barCol;
        ctx.fillRect(bx, by, Math.round(bw * prog), 6);

        ctx.save();
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#111318';
        const label = t('uiHud.overlay.buildingPct', { pct }, `BUILDING ${pct}%`);
        ctx.strokeText(label, scr.x, by - 3);
        ctx.fillStyle = barCol;
        ctx.fillText(label, scr.x, by - 3);
        ctx.restore();
      } else {
        const sem = getSemanticPalette();
        if (bMaxShield > 0 && (isSelected || bShieldDamaged || damaged)) {
          this._drawOverlayShieldBar(ctx, bx, by, bw, clamp(bCurShield / bMaxShield, 0, 1));
        }
        const ratio = clamp(b.hp / maxHp, 0, 1);
        ctx.fillStyle = '#111318';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
        ctx.fillStyle = this._resolveHpBarFillColor(sim, b.team, playerTeam, isEnemy, ratio, sem);
        const fillW = Math.round(bw * ratio);
        ctx.fillRect(bx, by, fillW, 5);
        if (ratio <= 0.25 && fillW > 3) {
          ctx.fillStyle = 'rgba(17, 19, 24, 0.55)';
          for (let sx = bx + 2; sx < bx + fillW; sx += 6) {
            ctx.fillRect(sx, by, 2, 5);
          }
        }
        if (isEnemy) {
          ctx.fillStyle = sem.enemyHex;
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(bx - 5, by + 2.5);
          ctx.lineTo(bx - 1, by - 0.5);
          ctx.lineTo(bx - 1, by + 5.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        if (showHiveDrones && hiveMax > 0) {
          const dRatio = clamp(hiveRes / hiveMax, 0, 1);
          const isRepDepot = b.type === 'repairbay';
          this._drawOverlayDroneReserveBar(
            ctx,
            bx,
            by + 7,
            bw,
            scr.x,
            dRatio,
            dRatio < 0.2 ? '#ff6b3d' : isRepDepot ? '#8bff54' : '#3ef7ff',
            dRatio < 0.2 ? '#ff8b5c' : isRepDepot ? '#a8ff7a' : '#9cf8ff',
            isRepDepot
              ? t('uiHud.overlay.repairDrones', { cur: hiveRes, max: hiveMax }, `REPAIR ${hiveRes}/${hiveMax}`)
              : t('uiHud.overlay.drones', { cur: hiveRes, max: hiveMax }, `DRONES ${hiveRes}/${hiveMax}`),
            isSelected || dRatio < 0.99
          );
        }
      }
    }

    const rally = b.rallyPoint || b.rally;
    if (isSelected && b.team === playerTeam && rally) {
      const startScr = projectToScreen(wx, b.y ?? b.wy ?? 0.4, wz, viewProj, w, h, this._projScratch);
      const endScr = projectToScreen(rally.x ?? rally.wx, 0.3, rally.z ?? rally.wz, viewProj, w, h, this._projScratch2);
      if (startScr && endScr) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(startScr.x, startScr.y);
        ctx.lineTo(endScr.x, endScr.y);
        ctx.stroke();

        ctx.strokeStyle = '#f5c438';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#f5c438';
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 2;
        ctx.beginPath();
        this._traceOverlayDiamond(ctx, endScr.x, endScr.y, 4.3);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Floating HP bars above damaged destroyable Repair Depot Drones
  const semDr = getSemanticPalette();
  const repDrones = sim.repairDrones || [];
  for (let i = 0; i < repDrones.length; i++) {
    const dr = repDrones[i];
    if (!dr || dr.hp <= 0 || dr.hp >= (dr.maxHp || 65)) continue;
    if (dr.team !== playerTeam && !isVisibleWorld(dr.x, dr.z)) continue;
    const dx = renderX(dr, alpha);
    const dz = renderZ(dr, alpha);
    if (dr.team !== playerTeam && (dr.x !== dx || dr.z !== dz) && !isVisibleWorld(dx, dz)) continue;
    const dy = lerp(dr.prevY ?? dr.y ?? 2.4, dr.y ?? 2.4, alpha);
    const scr = projectToScreen(dx, dy + 0.55, dz, viewProj, w, h, this._projScratch);
    if (!scr || !scr.visible) continue;
    const bw = 18;
    const bx = Math.round(scr.x - bw / 2);
    const by = Math.round(scr.y - 6);
    const ratio = clamp(dr.hp / Math.max(1, dr.maxHp || 65), 0, 1);
    ctx.fillStyle = '#111318';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
    ctx.fillStyle =
      dr.team === playerTeam ? semDr.hpHighHex : getActiveColorblindMode() === 'normal' ? '#e25236' : semDr.enemyHex;
    ctx.fillRect(bx, by, Math.round(bw * ratio), 2);
  }
}

function drawUnitOverlays(
  this: HUDController,
  sim: HudSimLike,
  playerTeam: number,
  isVisibleWorld: (wx: number, wz: number) => boolean,
  uiState: Record<string, any>,
  selectedSet: Set<number>,
  groupLookup: any,
  hasAiMesh: boolean,
  viewProj: number[] | Float32Array<ArrayBufferLike>,
  w: number,
  h: number,
  ctx: CanvasRenderingContext2D,
  alpha: number
): void {
  const bridgeY = visibleBridgeSurface(sim as unknown as RenderSimulationLike, Boolean(uiState.ignoreFog));
  // Draw control group badges, veterancy stars, AI Telemetry locks & micro HP bars
  for (const u of sim.units || []) {
    if (!u || u.dead || u.hp <= 0) continue;
    const isEnemy = this._isEnemyTeam(sim, playerTeam, u.team);
    if (
      isEnemy &&
      (!isVisibleWorld(u.wx ?? u.x ?? 0, u.wz ?? u.z ?? 0) ||
        isEnemyUnitConcealedToViewer(
          u as VisibilityUnitLike,
          sim as unknown as VisibilitySimLike,
          playerTeam,
          Boolean(uiState.ignoreFog)
        ))
    )
      continue;

    const isSelected = selectedSet.has(u.id);
    const groupNum = groupLookup.get(u.id);
    const vetRank = this._getUnitVetRank(u, false);
    const maxHp = u.maxHp || UNITS[u.type]?.hp || 100;
    const damaged = u.hp < maxHp * 0.99;
    const maxShield = Number(u.maxShieldHp ?? 0);
    const curShield = maxShield > 0 ? clamp(Number(u.shieldHp ?? 0), 0, maxShield) : 0;
    const shieldDamaged = maxShield > 0 && curShield < maxShield * 0.99;
    const hasRad = Boolean(u.takingRad || u.takingRadDamage || u.irradiated || u.corroding || (u.corrosion ?? 0) > 0);
    const isEmp = (u.empTimer ?? 0) > 0.05;
    const isSwarmer = u.type === 'swarmer' && (u.droneMax || UNITS.swarmer?.droneMax);
    const swMax = isSwarmer ? (u.droneMax ?? UNITS.swarmer?.droneMax ?? 120) : 0;
    const swRes = isSwarmer ? Math.floor(u.droneReserve ?? swMax) : 0;
    const showDroneBar = isSwarmer && (isSelected || swRes < swMax);
    const showAiLock = hasAiMesh && isEnemy;
    if (
      !isSelected &&
      !groupNum &&
      !damaged &&
      !shieldDamaged &&
      !hasRad &&
      !isEmp &&
      !showAiLock &&
      !showDroneBar &&
      vetRank <= 0
    )
      continue;

    const wx = renderX(u, alpha);
    const wz = renderZ(u, alpha);
    const base = overlayHeight(sim, u, wx, wz, bridgeY, isEnemy);
    if (base == null) continue;
    const wy = base + (UNITS[u.type]?.flying ? 1.25 : 1.8);
    const scr = projectToScreen(wx, wy, wz, viewProj, w, h, this._projScratch);
    if (!scr || !scr.visible) continue;

    if (showAiLock) {
      ctx.save();
      ctx.strokeStyle = 'rgba(136,239,255,0.64)';
      ctx.lineWidth = 1.1;
      const bsz = 12;
      ctx.beginPath();
      ctx.moveTo(scr.x - bsz, scr.y - 5);
      ctx.lineTo(scr.x - bsz, scr.y - bsz);
      ctx.lineTo(scr.x - 5, scr.y - bsz);
      ctx.moveTo(scr.x + 5, scr.y - bsz);
      ctx.lineTo(scr.x + bsz, scr.y - bsz);
      ctx.lineTo(scr.x + bsz, scr.y - 5);
      ctx.moveTo(scr.x - bsz, scr.y + 5);
      ctx.lineTo(scr.x - bsz, scr.y + bsz);
      ctx.lineTo(scr.x - 5, scr.y + bsz);
      ctx.moveTo(scr.x + 5, scr.y + bsz);
      ctx.lineTo(scr.x + bsz, scr.y + bsz);
      ctx.lineTo(scr.x + bsz, scr.y + 5);
      ctx.stroke();
      ctx.restore();
    }

    if (isSelected || damaged || shieldDamaged || hasRad || showDroneBar) {
      const sem = getSemanticPalette();
      // Only selected units get the full, framed bar. A damaged unit of yours that is not selected gets a slim one.
      const slim = !isSelected && !isEnemy && !showDroneBar;
      const wide = u.type === 'harvester' || u.type === 'siege' || isSwarmer;
      const bw = (wide ? 36 : 26) - (slim ? 10 : 0);
      const bh = slim ? 2 : 4;
      const bx = Math.round(scr.x - bw / 2);
      const by = Math.round(scr.y - 12);
      if (isSelected) {
        const top = by - (maxShield > 0 ? 4 : 0);
        ctx.fillStyle = u.team === playerTeam ? sem.friendlyHex : isEnemy ? sem.enemyHex : sem.allyHex;
        ctx.fillRect(bx - 3, top - 3, bw + 6, by + bh - top + 6);
      }
      if (maxShield > 0 && (isSelected || shieldDamaged || damaged)) {
        this._drawOverlayShieldBar(ctx, bx, by, bw, clamp(curShield / maxShield, 0, 1));
      }
      const ratio = clamp(u.hp / maxHp, 0, 1);
      ctx.fillStyle = '#111318';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = this._resolveHpBarFillColor(sim, u.team, playerTeam, isEnemy, ratio, sem);
      const fillW = Math.round(bw * ratio);
      ctx.fillRect(bx, by, fillW, bh);

      // Shape/pattern fallbacks so red/green is never the sole carrier
      if (ratio <= 0.25 && fillW > 2) {
        ctx.fillStyle = 'rgba(17, 19, 24, 0.55)';
        for (let sx = bx + 2; sx < bx + fillW; sx += 5) {
          ctx.fillRect(sx, by, 2, bh);
        }
      }
      if (isEnemy) {
        ctx.fillStyle = sem.enemyHex;
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx - 4, by + 2);
        ctx.lineTo(bx - 1, by - 1);
        ctx.lineTo(bx - 1, by + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (u.team !== playerTeam) {
        ctx.fillStyle = sem.allyHex;
        ctx.fillRect(bx - 4, by + 1, 3, 2);
      }

      if (showDroneBar && swMax > 0) {
        const dRatio = clamp(swRes / swMax, 0, 1);
        this._drawOverlayDroneReserveBar(
          ctx,
          bx,
          by + 6,
          bw,
          scr.x,
          dRatio,
          dRatio < 0.2 ? '#ff6b3d' : '#3ef7ff',
          dRatio < 0.2 ? '#ff8b5c' : '#9cf8ff',
          t('uiHud.overlay.drones', { cur: swRes, max: swMax }, `DRONES ${swRes}/${swMax}`),
          isSelected || dRatio < 0.99
        );
      }

      if (hasRad || isEmp) drawConditionGlints(ctx, bx + bw + 5, by + 2, hasRad, isEmp);
    }

    if (vetRank > 0) drawRankGlints(ctx, scr.x, scr.y - (maxShield > 0 ? 22.5 : 17.5), vetRank);

    if (groupNum) {
      ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const gx = Math.round(scr.x - 18);
      const gy = Math.round(scr.y - 12);
      ctx.fillStyle = '#111318';
      ctx.fillRect(gx - 6, gy - 6, 12, 12);
      ctx.strokeStyle = '#f5c438';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(gx - 6, gy - 6, 12, 12);
      ctx.fillStyle = '#f5c438';
      ctx.fillText(String(groupNum), gx, gy + 0.5);
    }
  }
}

export function drawHarvesterTethers(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  alpha = 1
): void {
  const selIds: number[] = uiState.selectedIds || [];
  if (selIds.length === 0) return;
  const selectedSet = this._overlaySelectedSet;
  selectedSet.clear();
  for (let i = 0; i < selIds.length; i++) selectedSet.add(selIds[i]);
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const buildings = sim.buildings || [];
  const sem = getSemanticPalette();
  const bridgeY = visibleBridgeSurface(sim as unknown as RenderSimulationLike, Boolean(uiState.ignoreFog));

  for (const u of sim.units || []) {
    if (!u || u.dead || u.hp <= 0 || u.type !== 'harvester' || u.team !== playerTeam || !selectedSet.has(u.id)) {
      continue;
    }
    const ux = renderX(u, alpha);
    const uz = renderZ(u, alpha);

    let ref: Record<string, any> | null = null;
    if (u.targetRefineryId != null) {
      for (const b of buildings) {
        if (b && !b.dead && b.hp > 0 && b.type === 'refinery' && b.id === u.targetRefineryId) {
          ref = b;
          break;
        }
      }
    }
    if (!ref) {
      let bestDist = Infinity;
      for (const b of buildings) {
        if (!b || b.dead || b.hp <= 0 || b.team !== u.team || b.type !== 'refinery') continue;
        if (b.buildProgress !== undefined && b.buildProgress < 1.0) continue;
        const bx = b.wx ?? b.x ?? 0;
        const bz = b.wz ?? b.z ?? 0;
        const d = Math.hypot(bx - ux, bz - uz);
        if (d < bestDist) {
          bestDist = d;
          ref = b;
        }
      }
    }
    if (!ref) continue;

    const uy = (overlayHeight(sim, u, ux, uz, bridgeY) ?? 0) + 0.65;
    const rx = ref.wx ?? ref.x ?? 0;
    const rz = ref.wz ?? ref.z ?? 0;
    const ry = (ref.wy ?? ref.y ?? 0) + 0.9;
    const uScr = projectToScreen(ux, uy, uz, viewProj, w, h, this._projScratch);
    const rScr = projectToScreen(rx, ry, rz, viewProj, w, h, this._projScratch2);
    if (!uScr || !rScr) continue;
    if (!uScr.visible && !rScr.visible) continue;

    const returning = u.state === 'RETURN_REFINERY' || u.state === 'UNLOADING';
    const lineColor = returning ? sem.neutralHex : sem.allyHex;

    ctx.save();
    ctx.globalAlpha = 0.68;
    ctx.setLineDash([4, 6]);
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(7, 11, 17, 0.72)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(uScr.x, uScr.y);
    ctx.lineTo(rScr.x, rScr.y);
    ctx.stroke();

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.setLineDash([]);

    // Small diamond anchor at assigned Refinery
    if (rScr.visible) {
      const d = 4.5;
      ctx.fillStyle = lineColor;
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rScr.x, rScr.y - d);
      ctx.lineTo(rScr.x + d, rScr.y);
      ctx.lineTo(rScr.x, rScr.y + d);
      ctx.lineTo(rScr.x - d, rScr.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawWaypointAndPatrolPaths(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  alpha = 1
): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const selectedSet = this._populateOverlaySelectedSet(uiState);
  if (selectedSet.size === 0) return;

  for (const u of sim.units || []) {
    if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam || !selectedSet.has(u.id)) continue;

    // Hidden terrain changes must not bend the flight boundary or landing marker.
    const flightHeight =
      u.type === 'dropship'
        ? (x: number, z: number) =>
            sim.fog && !sim.fog.isWorldVisible?.(x, z)
              ? (u.y ?? 0) - (u.hoverHeight ?? 0)
              : (sim.map?.getHeightAtWorld?.(x, z) ?? 0)
        : null;
    if (flightHeight && !this.readOnlyMode) {
      drawAirliftRange(ctx, u as UnitState, viewProj, w, h, flightHeight, this._projScratch, alpha);
    }

    const uy = (u.wy ?? u.y ?? 0) + 0.35;
    const pts = getOrderPathPoints(u, sim, alpha);
    if (pts.length < 2) continue;
    const projected = [];
    for (const p of pts) {
      const py = flightHeight
        ? flightHeight(p.x, p.z)
        : sim.fog?.isWorldVisible?.(p.x, p.z) === false
          ? uy
          : (sim.map?.getHeightAtWorld?.(p.x, p.z) ?? uy);
      const scr = projectToScreen(p.x, py + 0.35, p.z, viewProj, w, h);
      if (scr) projected.push(scr);
    }
    if (projected.length < 2) continue;

    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#111318';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(projected[0].x, projected[0].y);
    for (let i = 1; i < projected.length; i++) {
      ctx.lineTo(projected[i].x, projected[i].y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#2cf6ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 1; i < projected.length; i++) {
      const pt = projected[i];
      if (!pt.visible) continue;
      ctx.fillStyle = '#2cf6ff';
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      this._traceOverlayDiamond(ctx, pt.x, pt.y, 3.3);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function drawFloatingPopups(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  viewProj: Float32Array | number[],
  w: number,
  h: number
): void {
  const popups = sim.popups || sim.floatingTexts;
  if (!popups?.length) return;
  let drawing = false;
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  for (const p of popups) {
    const wx = p.wx ?? p.x ?? 0;
    const wz = p.wz ?? p.z ?? 0;
    if (
      p.team !== undefined &&
      this._isEnemyTeam(sim, playerTeam, p.team) &&
      sim.fog?.isWorldVisible &&
      !sim.fog.isWorldVisible(wx, wz)
    ) {
      continue;
    }
    const life = p.life ?? 1.2;
    const age = p.age ?? (p.maxLife ? p.maxLife - life : 0);
    const frac = p.maxLife ? clamp(age / p.maxLife, 0, 1) : clamp(1 - life / 1.4, 0, 1);
    const wy = (p.wy ?? p.y ?? 1.5) + frac * 2.2;
    const scr = projectToScreen(wx, wy, wz, viewProj, w, h, this._projScratch);
    if (!scr || !scr.visible) continue;

    // Resolving a canvas font can flush pending HUD styles. Defer it
    // until a popup has passed both fog and depth checks.
    if (!drawing) {
      drawing = true;
      ctx.save();
      ctx.font = '900 15px "Arial Black", "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#111318';
    }
    ctx.globalAlpha = clamp(1 - Math.pow(frac, 2), 0, 1);
    const text = formatPopupText(formatSimPopup(p));
    ctx.strokeText(text, scr.x, scr.y);
    ctx.fillStyle = p.color || '#f5c438';
    ctx.fillText(text, scr.x, scr.y);
  }
  if (drawing) ctx.restore();
}

export function drawOrderMarkers(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  timeSec: number
): void {
  const markers = uiState.orderMarkers || [];
  const sem = getSemanticPalette();
  // The diamond is an additional attack cue in colour-vision modes.
  const stdColors = getActiveColorblindMode() === 'normal';
  for (let i = markers.length - 1; i >= 0; i--) {
    const m = markers[i];
    const age = timeSec - m.bornAt;
    if (age > 0.85) {
      markers.splice(i, 1);
      continue;
    }
    const t = clamp(age / 0.85, 0, 1);
    const scr = projectToScreen(m.wx, m.wy ?? 0.2, m.wz, viewProj, w, h, this._projScratch);
    if (!scr || !scr.visible) continue;

    if (m.kind === 'sat_scan') {
      drawScanGlint(ctx, scr.x, scr.y, age);
      continue;
    }

    const isAttack = m.kind === 'attack' || m.kind === 'catalyst';
    const isScan = m.kind === 'harvest' || m.kind === 'patrol' || m.kind === 'recon';
    const diamond = isAttack && !stdColors;
    const color = isAttack
      ? sem.enemyHex
      : isScan
        ? stdColors
          ? '#2cf6ff'
          : sem.allyHex
        : m.kind === 'rally'
          ? sem.neutralHex
          : sem.friendlyHex;
    const r = uiState.reducedMotion ? 7 : 5 + 8 * (1 - t) * (1 - t);
    ctx.save();
    ctx.globalAlpha = 0.78 * (1 - t * t);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (diamond) this._traceOverlayDiamond(ctx, scr.x, scr.y, r);
    else traceOrderTicks(ctx, scr.x, scr.y, r, isAttack);
    ctx.strokeStyle = '#111318';
    ctx.lineWidth = 2.65;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }
}

/** Renders world-space tactical objective beacons, offscreen chevrons, and named actor pills for campaign missions. */

export function drawCampaignObjectivePins(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  timeSec: number,
  alpha = 1
): void {
  const rawSim = sim as unknown as {
    campaignRuntime?: CampaignScenarioEngine | null;
    map?: (CampaignGameMap & { isCampaignMap?: boolean }) | null;
    units?: Array<{ id: number; x: number; y?: number; z: number; hp: number; dead?: boolean; team: number }>;
  };
  const engine = rawSim.campaignRuntime;
  const cmap = rawSim.map;
  if (!engine || !cmap?.isCampaignMap || w <= 0 || h <= 0) return;

  const reducedMotion = Boolean(uiState?.reducedMotion);
  const bounds = this._getPlayfieldOverlayBounds(w, h);
  const { minX, maxX, minY, maxY } = bounds;
  const markers = collectCampaignWorldMarkers(
    engine,
    cmap,
    (sim as { fog?: { isWorldVisible?: (x: number, z: number) => boolean } }).fog
  );

  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    const wy = (cmap.getHeightAtWorld?.(m.x, m.z) ?? 0) + (m.height ?? 0.75);
    const scr = projectToScreen(m.x, wy, m.z, viewProj, w, h, this._projScratch);
    const isPrimary = m.tone === 'primary' || m.tone === 'extract';
    const fillHex =
      m.tone === 'extract'
        ? '#9eff38'
        : m.tone === 'primary'
          ? '#2cf6ff'
          : m.tone === 'discovery'
            ? '#ffd878'
            : '#f5b93b';

    if (scr && scr.visible && scr.x >= minX && scr.x <= maxX && scr.y >= minY && scr.y <= maxY) {
      const pulse = reducedMotion ? 0 : Math.sin(timeSec * 3.8 + i * 1.1) * 3.0;
      const r = (isPrimary ? 15 : 11) + pulse;

      ctx.save();
      ctx.strokeStyle = 'rgba(6, 12, 20, 0.9)';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      this._traceOverlayDiamond(ctx, scr.x, scr.y, r);
      ctx.stroke();

      ctx.strokeStyle = fillHex;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const label = m.sourceLabel
        ? reportText(m.sourceLabel).toUpperCase()
        : m.evidenceKey
          ? t(m.evidenceKey, undefined, m.label)
          : m.label;
      const text = m.sublabel ? `${label} · ${m.sublabel}` : label;
      ctx.font = '700 11px "Chakra Petch", "JetBrains Mono", monospace';
      const tw = ctx.measureText(text).width;
      const pw = tw + 16;
      const ph = 22;
      const px = clamp(scr.x - pw * 0.5, minX + 4, maxX - pw - 4);
      const py = clamp(scr.y - r - ph - 8, minY + 4, maxY - ph - 4);

      ctx.fillStyle = isPrimary ? fillHex : 'rgba(8, 15, 24, 0.92)';
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = isPrimary ? '#06121a' : fillHex;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px, py, pw, ph);

      ctx.fillStyle = isPrimary ? '#06121a' : fillHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + pw * 0.5, py + ph * 0.5 + 0.5);
      ctx.restore();
    } else if (isPrimary) {
      const { ax, ay, angle } = this._computeOffscreenEdgeAnchor(scr, m.x, wy, m.z, viewProj, bounds);
      this._drawOffscreenChevron(ctx, ax, ay, angle, fillHex, '#06121a', 11);

      ctx.save();
      ctx.font = '700 10px "JetBrains Mono", monospace';
      const tag = `${m.coord}`;
      const tw = ctx.measureText(tag).width + 10;
      const tx = clamp(ax - Math.cos(angle) * 20 - tw * 0.5, minX + 4, maxX - tw - 4);
      const ty = clamp(ay - Math.sin(angle) * 20 - 9, minY + 4, maxY - 20);
      ctx.fillStyle = fillHex;
      ctx.fillRect(tx, ty, tw, 18);
      ctx.strokeStyle = '#06121a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(tx, ty, tw, 18);
      ctx.fillStyle = '#06121a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, tx + tw * 0.5, ty + 9.5);
      ctx.restore();
    }
  }

  const flags = engine.getState().flags;
  const namedUnits: Array<{ id: number; label: string }> = [
    { id: Number(flags['ib01:may_bus_unit_id'] ?? 0), label: 'MAY · SHIFT BUS' },
    { id: Number(flags['ib01:brother_bus_unit_id'] ?? 0), label: 'BROTHER · SHIFT BUS' },
    { id: Number(flags['ib01:tack_unit_id'] ?? 0), label: 'TACK' },
  ];
  for (const [k, v] of Object.entries(flags)) {
    if (k.startsWith('campaign:named_unit:') && typeof v === 'string' && v.length > 0) {
      const uid = Number(k.slice('campaign:named_unit:'.length));
      if (uid > 0 && !namedUnits.some((n) => n.id === uid)) {
        namedUnits.push({ id: uid, label: flags['dw:revision'] ? reportText(v).toUpperCase() : v });
      }
    }
  }
  const labelRects: { x: number; y: number; w: number }[] = [];
  for (const nu of namedUnits) {
    // Ordinary numbered squad members already have selection rings. Reserve
    // overhead labels for the named people, couriers and vehicles in the story.
    if (!nu.id || / (?:#?\d+|ALPHA|BETA)$/.test(nu.label) || nu.label === 'CYBERTRUCK SCOUT') continue;
    const unit = rawSim.units?.find((u) => u && !u.dead && u.hp > 0 && u.id === nu.id);
    if (!unit || unit.team !== engine.playerTeam) continue;
    const x = renderX(unit, alpha);
    const z = renderZ(unit, alpha);
    const ground = sim.fog?.isWorldVisible?.(x, z) === false ? unit.y : cmap.getHeightAtWorld?.(x, z);
    const uy = (ground ?? 0) + 2.8;
    const scr = projectToScreen(x, uy, z, viewProj, w, h, this._projScratch);
    if (!scr || !scr.visible || scr.x < minX || scr.x > maxX || scr.y < minY || scr.y > maxY) continue;
    ctx.save();
    ctx.font = '700 10px "Chakra Petch", "JetBrains Mono", monospace';
    const tw = ctx.measureText(nu.label).width + 12;
    const px = clamp(scr.x - tw * 0.5, minX, maxX - tw);
    let py = scr.y - 24;
    while (py >= minY && labelRects.some((r) => Math.abs(py - r.y) < 21 && px < r.x + r.w + 4 && px + tw + 4 > r.x))
      py -= 21;
    if (py < minY) {
      ctx.restore();
      continue;
    }
    labelRects.push({ x: px, y: py, w: tw });
    ctx.fillStyle = 'rgba(6, 18, 26, 0.9)';
    ctx.fillRect(px, py, tw, 18);
    ctx.strokeStyle = '#9eff38';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px, py, tw, 18);
    ctx.fillStyle = '#9eff38';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nu.label, px + tw * 0.5, py + 9.5);
    ctx.restore();
  }
}

/**
 * Renders pulsing red/amber 2D screen-space warning reticles & off-screen chevrons
 * during the 2.5s pre-impact Catalyst Strike windup (#206). Strictly FoW-gated.
 */

export function drawDoomsdayStrikeReticles(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  timeSec: number
): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const ignoreFog = Boolean(uiState?.ignoreFog || playerTeam < 0);
  const strikes = getVisibleDoomsdayStrikes(sim, playerTeam, ignoreFog);
  if (strikes.length === 0 || w <= 0 || h <= 0) return;

  const sem = getSemanticPalette();
  const stdColors = getActiveColorblindMode() === 'normal';
  const redHex = stdColors ? '#ff4757' : sem.enemyHex;
  const amberHex = stdColors ? '#f5b93b' : sem.warningHex;
  const reducedMotion = Boolean(uiState?.reducedMotion);
  const blastRadius = (POWERS.catalyst_strike?.radiusTiles ?? 3.75) * TILE_SIZE;
  const bounds = this._getPlayfieldOverlayBounds(w, h);
  const { minX, maxX, minY, maxY } = bounds;

  for (let sIdx = 0; sIdx < strikes.length; sIdx++) {
    const s = strikes[sIdx];
    const sx = s.x as number;
    const sz = s.z as number;
    const wy = (sim.map?.getHeightAtWorld?.(sx, sz) ?? 0) + 0.35;
    const totalDelay = Math.max(0.1, s.totalDelay || 2.5);
    const rem = Math.max(0, s.delayRemaining);
    const frac = clamp(1 - rem / totalDelay, 0, 1);
    const pulse = reducedMotion ? 0.75 : 0.5 + 0.5 * Math.sin(timeSec * 14 + sIdx * 1.1);
    const col = pulse > 0.5 ? redHex : amberHex;

    const centerScr = projectToScreen(sx, wy, sz, viewProj, w, h, this._projScratch);
    const ringPts: Array<{ x: number; y: number }> = [];
    const steps = 28;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const px = sx + Math.cos(ang) * blastRadius;
      const pz = sz + Math.sin(ang) * blastRadius;
      const py = (sim.map?.getHeightAtWorld?.(px, pz) ?? wy - 0.35) + 0.35;
      const scr = projectToScreen(px, py, pz, viewProj, w, h, this._projScratch2);
      if (scr && scr.visible) ringPts.push({ x: scr.x, y: scr.y });
    }

    if (ringPts.length >= 3 || (centerScr && centerScr.visible)) {
      ctx.save();
      if (ringPts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(ringPts[0].x, ringPts[0].y);
        for (let i = 1; i < ringPts.length; i++) ctx.lineTo(ringPts[i].x, ringPts[i].y);
        ctx.closePath();
        ctx.fillStyle = `rgba(255, 71, 87, ${(0.08 + 0.1 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(7, 11, 17, 0.88)';
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Contracting convergence ring from 1.8x -> 1.0x blastRadius
      const convScale = 1.85 - frac * 0.85;
      const convPts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * Math.PI * 2;
        const px = sx + Math.cos(ang) * blastRadius * convScale;
        const pz = sz + Math.sin(ang) * blastRadius * convScale;
        const py = (sim.map?.getHeightAtWorld?.(px, pz) ?? wy - 0.35) + 0.35;
        const scr = projectToScreen(px, py, pz, viewProj, w, h, this._projScratch2);
        if (scr && scr.visible) convPts.push({ x: scr.x, y: scr.y });
      }
      if (convPts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(convPts[0].x, convPts[0].y);
        for (let i = 1; i < convPts.length; i++) ctx.lineTo(convPts[i].x, convPts[i].y);
        ctx.closePath();
        ctx.strokeStyle = amberHex;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      if (centerScr && centerScr.visible) {
        const cx = centerScr.x;
        const cy = centerScr.y;
        const r = 14 + pulse * 4;
        ctx.strokeStyle = '#070b11';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(cx - r - 5, cy);
        ctx.lineTo(cx - 5, cy);
        ctx.moveTo(cx + 5, cy);
        ctx.lineTo(cx + r + 5, cy);
        ctx.moveTo(cx, cy - r - 5);
        ctx.lineTo(cx, cy - 5);
        ctx.moveTo(cx, cy + 5);
        ctx.lineTo(cx, cy + r + 5);
        ctx.stroke();

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        const tag = t('uiHud.overlay.strikeCountdown', { sec: rem.toFixed(1) }, `STRIKE T-${rem.toFixed(1)}s`);
        ctx.font = '800 11px "Chakra Petch", "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = ctx.measureText(tag).width;
        const pw = tw + 14;
        const bx = cx - pw * 0.5;
        const by = cy - r - 22;
        ctx.fillStyle = 'rgba(10, 14, 22, 0.9)';
        ctx.fillRect(bx, by, pw, 18);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.strokeRect(bx, by, pw, 18);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(tag, cx, by + 9);
      }
      ctx.restore();
    }

    // Off-screen directional warning chevron so defenders can jump or react immediately
    const inFrame =
      centerScr &&
      centerScr.visible &&
      centerScr.x >= minX &&
      centerScr.x <= maxX &&
      centerScr.y >= minY &&
      centerScr.y <= maxY;
    if (!inFrame) {
      const { ax, ay, angle } = this._computeOffscreenEdgeAnchor(centerScr, sx, wy, sz, viewProj, bounds);

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(angle);
      ctx.fillStyle = col;
      ctx.strokeStyle = '#070b11';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -8);
      ctx.lineTo(-3, 0);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
  }
}

export function drawMapObjectOverlay(
  this: HUDController,
  ctx: CanvasRenderingContext2D,
  sim: HudSimLike,
  uiState: Record<string, any>,
  viewProj: Float32Array | number[],
  w: number,
  h: number,
  timeSec = 0
): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const isObserver = this.readOnlyMode || playerTeam < 0;
  const sel = uiState?.selectedMapObject || null;
  const hov = uiState?.hoveredMapObject || null;

  const focus = (ref: typeof sel, selected: boolean) => {
    const info = siteReadout(sim as unknown as SimulationLike, ref, playerTeam, isObserver);
    if (!info) return;
    if (info.cover) this._drawCoverFieldPerimeter(ctx, sim, info.cover, viewProj, w, h, selected);
    const scr = projectToScreen(info.x, info.y, info.z, viewProj, w, h, this._projScratch);
    if (!scr?.visible) return;
    const baseX = scr.x,
      baseY = scr.y;
    const crown = projectToScreen(
      info.x,
      info.y + (PICK_HEIGHT[info.kind] ?? 2),
      info.z,
      viewProj,
      w,
      h,
      this._projScratch
    );
    const crownY = Math.min(baseY - 18, crown?.y ?? baseY);
    if (!selected) {
      paintSiteReadout(ctx, info, baseX, baseY, w, h, crownY);
      return;
    }
    // The selected structure gets a restrained locator. The lower HUD
    // carries the full description, leaving the playfield clear.
    const pulse = uiState.reducedMotion ? 0 : Math.sin(timeSec * 3) * 1.5;
    const x = Math.round(baseX),
      y = Math.round(crownY - 10 + pulse);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 4);
    ctx.lineTo(x, y);
    ctx.lineTo(x + 7, y - 4);
    ctx.strokeStyle = '#08131c';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = info.accentColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  };
  if (sel) focus(sel, true);
  if (hov && (!sel || hov.kind !== sel.kind || hov.id !== sel.id)) focus(hov, false);
}
