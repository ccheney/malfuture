/**
 * Starting forces, opening vista reveal, per-team Fog-of-War updates, day/night cycle, and weather.
 */

import { popupText } from '../simTextKeys.js';
import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp } from '../../engine/math.js';
import { BUILDINGS, UNITS, splitGauntletLoadout } from '../config.js';
import { isNewSceneRuleItem } from '../expansionConfig.js';
import { getLandmarkRadarRadiusTiles } from '../worldSystemHelpers.js';
import type { SimBuildingState, SimFog, Simulation } from '../simulation.js';
import type { SimVisionReveal } from '../types.js';
import { BUILDING_LOS_EYE_OFFSET, UNIT_LOS_EYE_OFFSET, decayVisibility } from '../fogOfWar.js';
import { syncFogMemory } from '../fogMemory.js';
import { shouldEnterDefeatedObserver } from '../observerGate.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer, isIonStormActive } from '../visibilityHelpers.js';
import { PROP_HASH_CELL } from './propsAndCraters.js';
import { getStarshieldPositions } from './buildingsAndPowers.js';
import { revealQuarryCameras } from './operations/quarry.js';
import { initCampaignStartingForces, isCampaignSim } from './campaignMissionRuntime.js';
import { forEachIntactPropInCellRange } from './simHelpers.js';

const WONDER_COUNTDOWN_REVEAL_RADIUS = 10;
const SALVAGE_RELAY_VISION_TILES = 16;
const MAX_VISION_REVEALS = 96;
const VISION_REVEAL_MERGE_DIST2 = 9.0;

function collectSiegeRoleTeams(sim: Simulation): { defenderTeams: number[]; attackerTeams: number[] } {
  const defenderTeams: number[] = [];
  const attackerTeams: number[] = [];
  for (let t = 0; t < sim.teams.length; t++) {
    const ts = sim.teams[t];
    if (!ts || ts.isWaveDirector) continue;
    if (ts.siegeRole === 'defender') defenderTeams.push(t);
    else attackerTeams.push(t);
  }
  return { defenderTeams, attackerTeams };
}

/**
 * Reveals vision for buildings and units allied with `teamId` using terrain-aware cliff LoS
 * and high-ground bonuses (air units remain unblocked).
 */
function revealAlliedEntities(sim: Simulation, fog: SimFog, teamId: number, skipSelfTeam: boolean): void {
  const map = sim.map;
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!b || b.hp <= 0) continue;
    if (skipSelfTeam ? b.team === teamId || !sim.isAllyTeam(teamId, b.team) : !sim.isAllyTeam(teamId, b.team)) continue;
    const sight = b.sight || BUILDINGS[b.type]?.sight || 8;
    const cx = b.tx + b.w * 0.5;
    const cz = b.tz + b.h * 0.5;
    if (fog.revealObserver) {
      fog.revealObserver(cx, cz, sight, map, false, BUILDING_LOS_EYE_OFFSET, b.sightJamTimer, b.sightJamMult);
    } else {
      fog.revealCircle(cx, cz, sight);
    }
  }
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.hp <= 0) continue;
    if (skipSelfTeam ? u.team === teamId || !sim.isAllyTeam(teamId, u.team) : !sim.isAllyTeam(teamId, u.team)) continue;
    if (u.isDecoy && !u.sight) continue;
    const sight = u.sight || UNITS[u.type]?.sight || 8;
    const ux = u.x / TILE_SIZE;
    const uz = u.z / TILE_SIZE;
    if (fog.revealObserver) {
      fog.revealObserver(ux, uz, sight, map, Boolean(u.flying), UNIT_LOS_EYE_OFFSET, u.sightJamTimer, u.sightJamMult);
    } else {
      fog.revealCircle(ux, uz, sight);
    }
  }
}

/**
 * Completed buildings rely on their own `b.sight` (including sensor upgrades, high-ground bonus,
 * and cliff LoS) so low-sight structures like walls and turbines do not over-reveal via influence.
 * Captured Salvage Relays and non-building strategic influence relays still project vision here.
 */
function revealTeamInfluence(sim: Simulation, fog: SimFog, teamId: number): void {
  const salvageR = Math.max(sim._getSalvageInfluenceRadius(), SALVAGE_RELAY_VISION_TILES);
  if (Array.isArray(sim.salvageNodes)) {
    for (let i = 0; i < sim.salvageNodes.length; i++) {
      const sn = sim.salvageNodes[i];
      if (!sn || sn.owner < 0 || !sim.isAllyTeam(teamId, sn.owner)) continue;
      fog.revealCircle(sn.tx + 0.5, sn.tz + 0.5, salvageR);
    }
  }
  for (let t = 0; t < sim.teams.length; t++) {
    if (t !== teamId && !sim.isAllyTeam(teamId, t)) continue;
    const extra = sim.strategy?.getExtraInfluenceSources?.(t);
    if (!Array.isArray(extra) || extra.length === 0) continue;
    for (let i = 0; i < extra.length; i++) {
      const s = extra[i];
      if (!s) continue;
      // Living buildings (such as Relay Pylons) already reveal through `b.sight` + sensor upgrades.
      const extraBuildingId = (s as { buildingId?: unknown }).buildingId;
      if (typeof extraBuildingId === 'number' && sim.buildingById?.has(extraBuildingId)) continue;
      const tx = Number.isFinite(s.tx) ? s.tx : s.x / TILE_SIZE;
      const tz = Number.isFinite(s.tz) ? s.tz : s.z / TILE_SIZE;
      const r = Number.isFinite(s.radiusTiles) ? s.radiusTiles : (s.radiusWorld ?? 0) / TILE_SIZE;
      if (Number.isFinite(tx) && Number.isFinite(tz) && r > 0) fog.revealCircle(tx, tz, r);
    }
  }
}

// The player's noncombat home has a staffed public square. Give the public
// district its own sight, even on visits where the party arrives elsewhere.
function revealHomeDistrict(sim: Simulation, fog: SimFog, teamId: number) {
  if (teamId !== 0 || !isCampaignSim(sim)) return;
  const visit = sim.map.campaign.spec.homeVisitId;
  if (!visit || visit !== sim.campaignRuntime?.definition.id) return;
  const entry = sim.map.campaign.factionSpawns.find((s) => s.team === teamId);
  if (entry) fog.revealCircle(entry.tx + 0.5, entry.tz + 0.5, 65);
}

function revealSharedTeamVision(sim: Simulation, fog: SimFog, teamId: number, fallbackSingleSat: boolean): void {
  revealTeamInfluence(sim, fog, teamId);
  revealHomeDistrict(sim, fog, teamId);
  if (teamId === 0 && sim.campaignRuntime?.scenarioId === 'ironbloom-06' && isCampaignSim(sim))
    revealQuarryCameras(sim, fog);
  if (sim.orbitalSats && sim.orbitalSats.length > 0) {
    for (let t = 0; t < sim.orbitalSats.length; t++) {
      const sat = sim.orbitalSats[t];
      if (!sat || !sat.active || !sim.isAllyTeam(teamId, t)) continue;
      const satR = sim.teams[t]?.research?.has('upg_sat_optics') ? 26 : Math.round((sat.radiusTiles || 22) * 0.85);
      const nodes = getStarshieldPositions(sat);
      for (let k = 0; k < nodes.length; k++) {
        fog.revealCircle(nodes[k].x / TILE_SIZE, nodes[k].z / TILE_SIZE, satR);
      }
    }
  } else if (fallbackSingleSat && sim.orbitalSat?.active) {
    const satR = sim.teams[teamId]?.research?.has('upg_sat_optics')
      ? 26
      : Math.round((sim.orbitalSat.radiusTiles || 22) * 0.85);
    const nodes = getStarshieldPositions(sim.orbitalSat);
    for (let k = 0; k < nodes.length; k++) {
      fog.revealCircle(nodes[k].x / TILE_SIZE, nodes[k].z / TILE_SIZE, satR);
    }
  }

  const stormActive = isIonStormActive(sim);
  if (sim.reconZones.length > 0) {
    for (let i = 0; i < sim.reconZones.length; i++) {
      const rz = sim.reconZones[i];
      if (rz.life <= 0 || !sim.isAllyTeam(teamId, rz.team)) continue;
      fog.revealCircle(
        rz.tx + 0.5,
        rz.tz + 0.5,
        stormActive ? Math.max(1, Math.round(rz.radiusTiles * 0.5)) : rz.radiusTiles
      );
    }
  }
  if (Array.isArray(sim.visionReveals) && sim.visionReveals.length > 0) {
    for (let i = 0; i < sim.visionReveals.length; i++) {
      const vr = sim.visionReveals[i];
      if (!vr || vr.timer <= 0 || !sim.isAllyTeam(teamId, vr.team)) continue;
      fog.revealCircle(vr.x / TILE_SIZE, vr.z / TILE_SIZE, vr.radiusTiles);
    }
  }
  if (sim.worldMechanics?.techLandmarks) {
    for (let i = 0; i < sim.worldMechanics.techLandmarks.length; i++) {
      const lm = sim.worldMechanics.techLandmarks[i];
      if (!lm || lm.owner < 0 || !sim.isAllyTeam(teamId, lm.owner)) continue;
      if (sim.mutators?.sceneRules === false && isNewSceneRuleItem('techLandmark', lm)) continue;
      const baseRadius = getLandmarkRadarRadiusTiles(lm);
      if (baseRadius > 0) {
        fog.revealCircle(lm.x / TILE_SIZE, lm.z / TILE_SIZE, stormActive ? Math.round(baseRadius * 0.5) : baseRadius);
      }
    }
  }
  if (sim.worldMechanics?.garrisons) {
    for (let i = 0; i < sim.worldMechanics.garrisons.length; i++) {
      const g = sim.worldMechanics.garrisons[i];
      if (g && !g.destroyed && g.owner >= 0 && sim.isAllyTeam(teamId, g.owner)) {
        fog.revealCircle(g.x / TILE_SIZE, g.z / TILE_SIZE, 7);
      }
    }
  }
  if (sim.relics?.relics && sim.campaignRuntime?.getFlag('dw:storyCore') !== true) {
    for (let i = 0; i < sim.relics.relics.length; i++) {
      const r = sim.relics.relics[i];
      if (r && (r.exposed || r.carrierId != null)) {
        // Bound Cores are silent. A Leviathan has a public beacon but grants no sight either.
        if (
          r.carrierId != null &&
          (sim.legends?.bound(r.carrierId) || sim.unitById.get(r.carrierId)?.type === 'leviathan')
        )
          continue;
        fog.revealCircle(r.x / TILE_SIZE, r.z / TILE_SIZE, 3);
      }
    }
  }

  const cin = sim.disasters?.cinematic;
  if (cin && cin.active && cin.timeLeft > 0) {
    fog.revealCircle(cin.focusX / TILE_SIZE, cin.focusZ / TILE_SIZE, cin.revealRadius || 18);
  }

  const wonderVictory = sim.strategy?.wonderVictory;
  if (wonderVictory && wonderVictory.active) {
    const byId = wonderVictory.buildingId != null ? sim.buildingById?.get(wonderVictory.buildingId) : undefined;
    const wonderBld =
      byId && byId.hp > 0
        ? byId
        : sim.buildings.find(
            (b) =>
              b &&
              b.hp > 0 &&
              b.type === 'wonder' &&
              (wonderVictory.buildingId != null ? b.id === wonderVictory.buildingId : b.team === wonderVictory.team)
          );
    if (wonderBld && wonderBld.hp > 0) {
      fog.revealCircle(
        wonderBld.tx + wonderBld.w * 0.5,
        wonderBld.tz + wonderBld.h * 0.5,
        WONDER_COUNTDOWN_REVEAL_RADIUS
      );
    }
  }
}

function triggerWindCrash(
  sim: Simulation,
  u: { x: number; y: number; z: number; team: number; maxHp: number },
  damageTarget: () => void
): void {
  sim.popups.push({
    ...popupText('popup.windCrash'),
    x: u.x,
    y: u.y + 1.4,
    z: u.z,
    team: u.team,
    color: '#ff5d6c',
    life: 1.5,
    maxLife: 1.5,
  });
  damageTarget();
  sim.damageUnit(u as never, u.maxHp + 500, null);
}

function resolveTeamSpawns(sim: Simulation): Array<{ tx: number; tz: number } | undefined> {
  const spawns = sim.map.spawns || [];
  const out: Array<{ tx: number; tz: number } | undefined> = new Array(sim.teams.length);
  if (sim.gameMode === 'monolith_siege') {
    const roleSpawns = sim.map.roleSpawns;
    const defList = Array.isArray(roleSpawns?.defender) && roleSpawns.defender.length > 0 ? roleSpawns.defender : null;
    const atkList = Array.isArray(roleSpawns?.attacker) && roleSpawns.attacker.length > 0 ? roleSpawns.attacker : null;
    if (defList || atkList) {
      let defIdx = 0;
      let atkIdx = 0;
      const usedKeys = new Set<string>();
      const claimSpawn = (sp: { tx: number; tz: number } | undefined): { tx: number; tz: number } | undefined => {
        if (!sp) return undefined;
        usedKeys.add(`${sp.tx}:${sp.tz}`);
        return sp;
      };
      const nextUnusedSpawn = (): { tx: number; tz: number } | undefined => {
        for (let i = 0; i < spawns.length; i++) {
          const sp = spawns[i];
          if (sp && !usedKeys.has(`${sp.tx}:${sp.tz}`)) return claimSpawn(sp);
        }
        return undefined;
      };
      const { defenderTeams, attackerTeams } = collectSiegeRoleTeams(sim);
      for (const t of defenderTeams) {
        out[t] = claimSpawn(defList?.[defIdx++]) ?? nextUnusedSpawn();
      }
      for (const t of attackerTeams) {
        out[t] = claimSpawn(atkList?.[atkIdx++]) ?? nextUnusedSpawn();
      }
      return out;
    }
    // Skirmish-map fallback: Defenders claim Spawn 0.. first; Attackers take outer spawns
    const { defenderTeams, attackerTeams } = collectSiegeRoleTeams(sim);
    let idx = 0;
    for (let i = 0; i < defenderTeams.length; i++) out[defenderTeams[i]] = spawns[idx++];
    for (let i = 0; i < attackerTeams.length; i++) out[attackerTeams[i]] = spawns[idx++];
    return out;
  }

  if (sim.gameMode === 'tactical_gauntlet') {
    const playerTeams: number[] = [];
    for (let t = 0; t < sim.teams.length; t++) {
      const ts = sim.teams[t];
      if (ts && !ts.isWaveDirector && ts.isHuman) playerTeams.push(t);
    }
    if (playerTeams.length === 0 && sim.teams.length > 0 && !sim.teams[0]?.isWaveDirector) {
      playerTeams.push(0);
      for (let t = 1; t < sim.teams.length; t++) {
        const ts = sim.teams[t];
        if (ts && !ts.isWaveDirector && ts.allianceTeam === sim.teams[0].allianceTeam) {
          playerTeams.push(t);
        }
      }
    }
    let hostileSpawnIdx = 1;
    for (let t = 0; t < sim.teams.length; t++) {
      if (sim.teams[t]?.isWaveDirector) continue;
      if (playerTeams.includes(t)) {
        out[t] = spawns[0];
      } else {
        out[t] = spawns[Math.min(hostileSpawnIdx, Math.max(0, spawns.length - 1))];
        hostileSpawnIdx++;
      }
    }
    return out;
  }

  let spawnIdx = 0;
  for (let t = 0; t < sim.teams.length; t++) {
    if (sim.teams[t]?.isWaveDirector) continue;
    out[t] = spawns[spawnIdx++];
  }
  return out;
}

export const environmentAndFogMethods = {
  _initStartingForces(this: Simulation): void {
    if (initCampaignStartingForces(this)) return;
    const spawns = this.map.spawns || [];
    const teamSpawns = resolveTeamSpawns(this);
    const centerTile = MAP_SIZE * 0.5;
    const yw = BUILDINGS.yard?.w || 4;
    const yh = BUILDINGS.yard?.h || 4;
    const rw = BUILDINGS.refinery?.w || 4;
    const rh = BUILDINGS.refinery?.h || 3;

    let gauntletPlayerTeams: number[] = [];
    let gauntletBuckets: string[][] = [];
    if (this.gameMode === 'tactical_gauntlet') {
      for (let t = 0; t < this.teams.length; t++) {
        const ts = this.teams[t];
        if (ts && !ts.isWaveDirector && ts.isHuman) gauntletPlayerTeams.push(t);
      }
      if (gauntletPlayerTeams.length === 0 && this.teams.length > 0 && !this.teams[0]?.isWaveDirector) {
        gauntletPlayerTeams.push(0);
        for (let t = 1; t < this.teams.length; t++) {
          const ts = this.teams[t];
          if (ts && !ts.isWaveDirector && ts.allianceTeam === this.teams[0].allianceTeam) {
            gauntletPlayerTeams.push(t);
          }
        }
      }
      gauntletBuckets = splitGauntletLoadout(this.gauntletConfig?.loadout, Math.max(1, gauntletPlayerTeams.length));
    }

    for (let team = 0; team < this.teams.length; team++) {
      if (this.teams[team]?.isWaveDirector) continue;
      const spawn = teamSpawns[team];
      if (!spawn) continue;

      const dxCenter = centerTile - spawn.tx;
      const dzCenter = centerTile - spawn.tz;
      const dLen = Math.hypot(dxCenter, dzCenter) || 1;
      const ux = dxCenter / dLen;
      const uz = dzCenter / dLen;
      const yaw = Math.atan2(ux, uz);
      const px = -uz;
      const pz = ux;

      const isClearEscortPos = (wx: number, wz: number, pad = 1.2): boolean => {
        const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
        if (this.map?.walkGrid && this.map.walkGrid[tz * MAP_SIZE + tx] !== 1) return false;
        for (let bi = 0; bi < this.buildings.length; bi++) {
          const b = this.buildings[bi];
          if (!b || b.team !== team || b.hp <= 0) continue;
          const minX = b.tx * TILE_SIZE - pad;
          const maxX = (b.tx + b.w) * TILE_SIZE + pad;
          const minZ = b.tz * TILE_SIZE - pad;
          const maxZ = (b.tz + b.h) * TILE_SIZE + pad;
          if (wx >= minX && wx <= maxX && wz >= minZ && wz <= maxZ) return false;
        }
        return true;
      };
      const resolveClearEscortPos = (wx: number, wz: number): [number, number] => {
        const cx0 = clamp(wx, 4, WORLD_SIZE - 4);
        const cz0 = clamp(wz, 4, WORLD_SIZE - 4);
        if (isClearEscortPos(cx0, cz0)) return [cx0, cz0];
        for (let step = 1; step <= 8; step++) {
          const d = step * TILE_SIZE;
          const probes: Array<[number, number]> = [
            [cx0 + ux * d, cz0 + uz * d],
            [cx0 + px * d, cz0 + pz * d],
            [cx0 - px * d, cz0 - pz * d],
            [cx0 + (ux + px) * d * 0.75, cz0 + (uz + pz) * d * 0.75],
            [cx0 + (ux - px) * d * 0.75, cz0 + (uz - pz) * d * 0.75],
          ];
          for (let pi = 0; pi < probes.length; pi++) {
            const cx = clamp(probes[pi][0], 4, WORLD_SIZE - 4);
            const cz = clamp(probes[pi][1], 4, WORLD_SIZE - 4);
            if (isClearEscortPos(cx, cz)) return [cx, cz];
          }
        }
        return [cx0, cz0];
      };

      // Tactical Gauntlet: zero-base mode — suppress Yard/Refinery/default escorts; spawn split Strike Loadout for player teams
      if (this.gameMode === 'tactical_gauntlet') {
        const playerIdx = gauntletPlayerTeams.indexOf(team);
        if (playerIdx >= 0) {
          const unitList = gauntletBuckets[playerIdx] || [];
          const lateralBase = (playerIdx - (gauntletPlayerTeams.length - 1) * 0.5) * 6.5;
          const anchorX = (spawn.tx + 0.5) * TILE_SIZE + px * lateralBase;
          const anchorZ = (spawn.tz + 0.5) * TILE_SIZE + pz * lateralBase;
          const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(unitList.length))));
          for (let ui = 0; ui < unitList.length; ui++) {
            const row = Math.floor(ui / cols);
            const col = ui % cols;
            const lat = (col - (cols - 1) * 0.5) * 2.4;
            const fwd = (row - 0.5) * -2.4;
            const [uxPos, uzPos] = resolveClearEscortPos(anchorX + px * lat + ux * fwd, anchorZ + pz * lat + uz * fwd);
            this.spawnUnit(team, unitList[ui], uxPos, uzPos, yaw);
          }
        }
        continue;
      }

      // Nomadic Protocol: Caravan Start — undeployed MCV + harvester, salvager, scout, and 2 droid escorts
      if (this.gameMode === 'nomadic_mcv') {
        const [mx, mz] = resolveClearEscortPos((spawn.tx + 0.5) * TILE_SIZE, (spawn.tz + 0.5) * TILE_SIZE);
        const mcv = this.spawnUnit(team, 'mcv', mx, mz, yaw);
        if (mcv) {
          mcv.yardTier = 1;
        }
        const fx = clamp((spawn.tx + ux * 5.5) * TILE_SIZE, 4, WORLD_SIZE - 4);
        const fz = clamp((spawn.tz + uz * 5.5) * TILE_SIZE, 4, WORLD_SIZE - 4);
        const [d1x, d1z] = resolveClearEscortPos(fx - px * 1.4, fz - pz * 1.4);
        const [d2x, d2z] = resolveClearEscortPos(fx + px * 1.4, fz + pz * 1.4);
        const [scx, scz] = resolveClearEscortPos(fx + ux * 2.2, fz + uz * 2.2);
        const [hx, hz] = resolveClearEscortPos(fx - ux * 2.0 - px * 2.4, fz - uz * 2.0 - pz * 2.4);
        const [sx, sz] = resolveClearEscortPos(fx - ux * 2.0 + px * 2.4, fz - uz * 2.0 + pz * 2.4);

        this.spawnUnit(team, 'droid', d1x, d1z, yaw);
        this.spawnUnit(team, 'droid', d2x, d2z, yaw);
        this.spawnUnit(team, 'scout', scx, scz, yaw);
        this.spawnUnit(team, 'harvester', hx, hz, yaw);
        this.spawnUnit(team, 'salvager', sx, sz, yaw);
        continue;
      }

      // Construction Yard (BUILDINGS.yard.w x BUILDINGS.yard.h, e.g. 4x4) centered at spawn
      const yardTx = clamp(spawn.tx - Math.floor(yw / 2), 1, MAP_SIZE - yw - 1);
      const yardTz = clamp(spawn.tz - Math.floor(yh / 2), 1, MAP_SIZE - yh - 1);
      this.placeBuilding(team, 'yard', yardTx, yardTz, { free: true, instant: true });

      // Starting Refinery (BUILDINGS.refinery.w x BUILDINGS.refinery.h, e.g. 4x3) adjacent without overlapping Yard
      const isClassic2P =
        this.gameMode !== 'monolith_siege' &&
        spawns.length === 2 &&
        this.teams.length === 2 &&
        (team === 0 || team === 1);

      let refPlaced: SimBuildingState | null = null;
      const midTz = clamp(spawn.tz - Math.floor(rh / 2), 1, MAP_SIZE - rh - 1);
      const midTx = clamp(spawn.tx - Math.floor(rw / 2), 1, MAP_SIZE - rw - 1);
      if (isClassic2P) {
        const refTx = team === 0 ? spawn.tx + Math.ceil(yw / 2) + 1 : spawn.tx - Math.floor(yw / 2) - 1 - rw;
        refPlaced = this.placeBuilding(team, 'refinery', refTx, midTz, { free: true, instant: true });
      }
      if (!refPlaced) {
        // General N-player & obstructed fallback: probe non-overlapping slots around Yard
        const rightTx = yardTx + yw + 1;
        const leftTx = yardTx - 1 - rw;
        const downTz = yardTz + yh + 1;
        const upTz = yardTz - 1 - rh;
        const prefTx = ux >= 0 ? rightTx : leftTx;
        const altTx = ux >= 0 ? leftTx : rightTx;
        const prefTz = uz >= 0 ? downTz : upTz;
        const altTz = uz >= 0 ? upTz : downTz;
        const offsets: Array<[number, number]> = [
          [prefTx, midTz],
          [midTx, prefTz],
          [prefTx, yardTz],
          [yardTx, prefTz],
          [altTx, midTz],
          [midTx, altTz],
          [prefTx, prefTz],
          [altTx, prefTz],
          [prefTx, altTz],
        ];
        for (let oi = 0; oi < offsets.length && !refPlaced; oi++) {
          const rx = offsets[oi][0];
          const rz = offsets[oi][1];
          refPlaced = this.placeBuilding(team, 'refinery', rx, rz, { free: true, instant: true });
        }
        if (!refPlaced) {
          for (let r = 3; r <= 9 && !refPlaced; r++) {
            for (let dz = -r; dz <= r && !refPlaced; dz++) {
              for (let dx = -r; dx <= r && !refPlaced; dx++) {
                if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
                refPlaced = this.placeBuilding(team, 'refinery', spawn.tx + dx, spawn.tz + dz, {
                  free: true,
                  instant: true,
                });
              }
            }
          }
        }
      }

      // Starting escort units (2 Enforcer Droids + 1 Recon Buggy) placed outside BOTH Yard & Refinery footprints
      const fx = clamp((spawn.tx + ux * 6.5) * TILE_SIZE, 4, WORLD_SIZE - 4);
      const fz = clamp((spawn.tz + uz * 6.5) * TILE_SIZE, 4, WORLD_SIZE - 4);
      const [d1x, d1z] = resolveClearEscortPos(fx - px * 1.4, fz - pz * 1.4);
      const [d2x, d2z] = resolveClearEscortPos(fx + px * 1.4, fz + pz * 1.4);
      const [scx, scz] = resolveClearEscortPos(fx + ux * 2.2, fz + uz * 2.2);

      this.spawnUnit(team, 'droid', d1x, d1z, yaw);
      this.spawnUnit(team, 'droid', d2x, d2z, yaw);
      this.spawnUnit(team, 'scout', scx, scz, yaw);
    }
  },

  addVisionReveal(
    this: Simulation,
    team: number,
    x: number,
    z: number,
    radiusTiles: number,
    durationSec: number,
    kind?: 'fire' | 'death'
  ): void {
    if (
      team < 0 ||
      !Number.isFinite(x) ||
      !Number.isFinite(z) ||
      !Number.isFinite(radiusTiles) ||
      radiusTiles <= 0 ||
      !Number.isFinite(durationSec) ||
      durationSec <= 0
    ) {
      return;
    }
    if (!Array.isArray(this.visionReveals)) this.visionReveals = [];
    const list = this.visionReveals;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || r.team !== team) continue;
      const dx = r.x - x;
      const dz = r.z - z;
      if (dx * dx + dz * dz <= VISION_REVEAL_MERGE_DIST2) {
        r.timer = Math.max(r.timer, durationSec);
        r.radiusTiles = Math.max(r.radiusTiles, radiusTiles);
        r.x = x;
        r.z = z;
        if (kind) r.kind = kind;
        return;
      }
    }
    const entry: SimVisionReveal = kind
      ? { team, x, z, radiusTiles, timer: durationSec, kind }
      : { team, x, z, radiusTiles, timer: durationSec };
    if (list.length >= MAX_VISION_REVEALS) {
      let minIdx = 0;
      let minTimer = list[0]?.timer ?? Infinity;
      for (let i = 1; i < list.length; i++) {
        const t = list[i]?.timer ?? -Infinity;
        if (t < minTimer) {
          minTimer = t;
          minIdx = i;
        }
      }
      list[minIdx] = entry;
      return;
    }
    list.push(entry);
  },

  _decayVisionReveals(this: Simulation, dt: number): void {
    const list = this.visionReveals;
    if (!Array.isArray(list) || list.length === 0) return;
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].timer -= dt;
      if (list[i].timer <= 0) {
        list.splice(i, 1);
      }
    }
  },

  _revealOpeningVista(this: Simulation): void {
    const lt = this.localTeam ?? 0;
    const teamSpawns = resolveTeamSpawns(this);
    if (this.mutators?.exploredMap) {
      this.fog?.revealAllExplored?.();
      if (Array.isArray(this.teamFogs)) {
        for (let t = 0; t < this.teamFogs.length; t++) {
          this.teamFogs[t]?.revealAllExplored?.();
        }
      }
    }
    if (lt >= 0) {
      this.fog.update(this, lt);
      const spawnLocal = teamSpawns[lt] || this.map.spawns?.[lt] || this.map.spawns?.[0];
      if (spawnLocal) {
        revealHomeDistrict(this, this.fog, lt);
        // Reveal 20-tile radius around local team's spawn
        this.fog.revealCircle(spawnLocal.tx + 0.5, spawnLocal.tz + 0.5, 20);

        // Reveal nearest bio-mineral Vitrix field
        let bestCrystal: { tx: number; tz: number } | null = null;
        let bestDist = Infinity;
        for (let i = 0; i < this.map.initialCrystals.length; i++) {
          const c = this.map.initialCrystals[i];
          const d = Math.hypot(c.tx - spawnLocal.tx, c.tz - spawnLocal.tz);
          if (d < bestDist) {
            bestDist = d;
            bestCrystal = c;
          }
        }
        if (bestCrystal) {
          this.fog.revealCircle(bestCrystal.tx + 0.5, bestCrystal.tz + 0.5, 10);
        }

        // Reveal nearest Salvage Relay
        let bestSalvage: { tx: number; tz: number } | null = null;
        let bestSalvageDist = Infinity;
        for (let i = 0; i < this.salvageNodes.length; i++) {
          const s = this.salvageNodes[i];
          const d = Math.hypot(s.tx - spawnLocal.tx, s.tz - spawnLocal.tz);
          if (d < bestSalvageDist) {
            bestSalvageDist = d;
            bestSalvage = s;
          }
        }
        if (bestSalvage) {
          this.fog.revealCircle(bestSalvage.tx + 0.5, bestSalvage.tz + 0.5, 9);
        }

        const localSat = this.orbitalSats?.[lt] || this.orbitalSat;
        if (localSat?.active) {
          const nodes = getStarshieldPositions(localSat);
          for (let k = 0; k < nodes.length; k++) {
            this.fog.revealCircle(
              nodes[k].x / TILE_SIZE,
              nodes[k].z / TILE_SIZE,
              Math.round((localSat.radiusTiles || 22) * 0.85)
            );
          }
        }

        this.fog.syncTexData();
        this.fog.version++;
        syncFogMemory(this, lt, this.fog);
      }
    }

    // Initialize fair per-team Fog of War for AI & non-local teams around their own spawn
    for (let t = 0; t < this.teams.length; t++) {
      const isDirector = Boolean(this.teams[t]?.isWaveDirector);
      const sp = isDirector ? undefined : teamSpawns[t];
      if (t === lt || isDirector) continue;
      const tFog = this.teamFogs?.[t];
      if (!tFog) continue;
      tFog.update(this, t);
      if (sp) tFog.revealCircle(sp.tx + 0.5, sp.tz + 0.5, 16);
      tFog.version++;
    }
  },

  getTeamFog(this: Simulation, teamId = 0): SimFog {
    if (this.localTeam >= 0 && teamId === (this.localTeam ?? 0)) return this.fog;
    return this.teamFogs?.[teamId] || this.fog;
  },

  updateTeamFog(this: Simulation, teamId = 0): SimFog {
    const lt = this.localTeam ?? 0;
    if (lt >= 0 && teamId === lt) {
      this._updateFog();
      return this.fog;
    }
    const tFog = this.teamFogs?.[teamId];
    if (!tFog) return this.fog;

    decayVisibility(tFog.grid);

    revealAlliedEntities(this, tFog, teamId, false);
    revealSharedTeamVision(this, tFog, teamId, false);
    tFog.syncTexData();
    tFog.version++;
    syncFogMemory(this, teamId, tFog);
    return tFog;
  },

  _updateFog(this: Simulation): void {
    const lt = this.localTeam ?? 0;
    if (lt < 0) {
      for (let t = 0; t < this.teams.length; t++) {
        this.updateTeamFog(t);
      }
      return;
    }
    if (this._simInitialized) {
      syncFogMemory(this, lt, this.fog);
    }
    this.fog.update(this, lt, 0, true);

    // Shared allied Fog of War vision for localTeam's alliance partners
    revealAlliedEntities(this, this.fog, lt, true);

    revealSharedTeamVision(this, this.fog, lt, true);

    this.fog.syncTexData();
    this.fog.version++;
    syncFogMemory(this, lt, this.fog);

    // Keep all living non-wave-director teams' fogs fresh on hosts/offline so vision-gated
    // targeting works for every commander (human & AI); once eliminated with no living allies,
    // also refresh all teams on guests so per-team observer POV switching stays live.
    const defeatedObserver = shouldEnterDefeatedObserver(this);
    if (defeatedObserver || !this.isNetClient) {
      for (let t = 0; t < this.teams.length; t++) {
        if (t === lt) continue;
        const ts = this.teams[t];
        if (!defeatedObserver && (!ts || ts.defeated || ts.isWaveDirector)) continue;
        this.updateTeamFog(t);
      }
    }

    // Enemy Detected radar ping: trigger when hostile units/buildings first enter live local vision
    // with 15s fog-edge hysteresis so flickering units do not re-trigger
    if (this._simInitialized && !this.teams[lt]?.defeated) {
      const grid = this.fog.grid;
      for (let i = 0; i < this.units.length; i++) {
        const u = this.units[i];
        if (!u || u.hp <= 0 || !this.isEnemyTeam(lt, u.team)) continue;
        const tx = clamp(Math.floor(u.x / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(u.z / TILE_SIZE), 0, MAP_SIZE - 1);
        const visible = grid[tz * MAP_SIZE + tx] === 2 && !isEnemyUnitConcealedToViewer(u, this, lt, false);
        if (visible) {
          u.lastSeenLocalTime = this.time;
          if (!u.wasVisibleToLocal) {
            u.wasVisibleToLocal = true;
            if (
              (this.gameMode === 'nomadic_mcv' || this.nomadic?.active) &&
              (u.type === 'mcv' || UNITS[u.type]?.isMcv)
            ) {
              this.pushAlertPing('mcv_transit', u.x, u.z, 'HOSTILE MCV IN TRANSIT', 'mcv_transit', 8.0);
            } else {
              this.pushAlertPing('enemy', u.x, u.z, 'ENEMY DETECTED', 'enemy_detected');
            }
          }
        } else if (u.wasVisibleToLocal) {
          const lastSeen = typeof u.lastSeenLocalTime === 'number' ? u.lastSeenLocalTime : -999;
          if (this.time - lastSeen >= 15.0) {
            u.wasVisibleToLocal = false;
          }
        }
      }
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || !this.isEnemyTeam(lt, b.team)) continue;
        const tx = clamp(Math.floor(b.x / TILE_SIZE), 0, MAP_SIZE - 1);
        const tz = clamp(Math.floor(b.z / TILE_SIZE), 0, MAP_SIZE - 1);
        const visible = grid[tz * MAP_SIZE + tx] === 2 && !isEnemySleeperHiddenToViewer(b, this, lt, false);
        if (visible) {
          b.lastSeenLocalTime = this.time;
          if (!b.wasVisibleToLocal) {
            b.wasVisibleToLocal = true;
            this.pushAlertPing('enemy', b.x, b.z, 'ENEMY DETECTED', 'enemy_detected');
          }
        } else if (b.wasVisibleToLocal) {
          const lastSeen = typeof b.lastSeenLocalTime === 'number' ? b.lastSeenLocalTime : -999;
          if (this.time - lastSeen >= 15.0) {
            b.wasVisibleToLocal = false;
          }
        }
      }
    }
  },

  setDayNightEnabled(this: Simulation, enabled: boolean): void {
    if (!this.dayNight) return;
    this.dayNight.enabled = this.dayNight.forceNight ? true : Boolean(enabled);
  },

  setTimeOfDay(this: Simulation, timeOfDay: number): void {
    if (!this.dayNight || !Number.isFinite(timeOfDay)) return;
    if (this.dayNight.forceNight) return;
    this.dayNight.timeOfDay = ((timeOfDay % 1) + 1) % 1;
  },

  setWeatherEnabled(this: Simulation, enabled: boolean): void {
    if (!this.weather) return;
    this.weather.enabled = this.weather.neonRain ? true : Boolean(enabled);
    if (!this.weather.enabled) {
      this.weather.targetType = 'clear';
      this.weather.type = 'clear';
    }
  },

  setWeather(this: Simulation, type: string, { instant = false }: { instant?: boolean } = {}): void {
    if (!this.weather) return;
    const valid = new Set(['clear', 'rain', 'downpour', 'snow', 'blizzard', 'windstorm']);
    let next = valid.has(type) ? type : 'clear';
    if (this.weather.neonRain && next !== 'rain' && next !== 'downpour') {
      next = 'rain';
    }
    this.weather.targetType = next;
    this.weather.type = next;
    this.weather.transitionTimer = 72;
    if (next === 'windstorm' || next === 'blizzard') {
      this.weather.windAngle = (this.rng.next() * Math.PI * 2 + Math.PI * 2) % (Math.PI * 2);
    }
    if (instant) {
      this.weather.precipIntensity =
        next === 'downpour' || next === 'blizzard'
          ? 1.0
          : next === 'rain' || next === 'snow'
            ? 0.65
            : next === 'windstorm'
              ? 0.35
              : 0.0;
      this.weather.snowDepth = next === 'blizzard' ? 1.0 : next === 'snow' ? 0.72 : 0.0;
      this.weather.wetness = next === 'downpour' ? 1.0 : next === 'rain' ? 0.72 : 0.0;
      const targetWind =
        next === 'windstorm'
          ? 14.5
          : next === 'blizzard'
            ? 12.2
            : next === 'downpour'
              ? 7.8
              : next === 'snow'
                ? 3.8
                : next === 'rain'
                  ? 4.2
                  : 1.4;
      this.weather.windSpeed = targetWind;
      this.weather.windX = Math.cos(this.weather.windAngle) * targetWind;
      this.weather.windZ = Math.sin(this.weather.windAngle) * targetWind;
      this.weather.intensity = Math.max(this.weather.precipIntensity, next === 'windstorm' ? 0.85 : 0);
      if (this.weather.snowDepth < 0.02 && this.snowTrackGrid) {
        this.snowTrackGrid.fill(0);
        this.snowTrackVersion++;
      }
    }
  },

  _updateEnvironment(this: Simulation, dt: number): void {
    if (this.dayNight) {
      if (this.dayNight.forceNight) {
        this.dayNight.enabled = true;
        this.dayNight.timeOfDay = 0.85;
      } else if (this.dayNight.enabled) {
        this.dayNight.timeOfDay =
          (this.dayNight.timeOfDay + dt / Math.max(30, this.dayNight.cycleDurationSec || 240)) % 1.0;
      } else {
        // Settle smoothly toward bright midday tactical lighting (0.28)
        let diff = 0.28 - this.dayNight.timeOfDay;
        if (diff > 0.5) diff -= 1.0;
        if (diff < -0.5) diff += 1.0;
        this.dayNight.timeOfDay = (((this.dayNight.timeOfDay + diff * Math.min(1, dt * 1.4)) % 1) + 1) % 1;
      }
    }

    const w = this.weather;
    if (!w) return;

    if (w.neonRain) {
      w.enabled = true;
      if (w.targetType !== 'rain' && w.targetType !== 'downpour') {
        w.targetType = 'rain';
        w.type = 'rain';
      }
    }

    if (w.enabled) {
      w.transitionTimer -= dt;
      if (w.transitionTimer <= 0) {
        const prev = w.targetType || w.type;
        const bias = typeof w.bias === 'string' ? w.bias : null;
        const basePool = ['clear', 'clear', 'rain', 'downpour', 'snow', 'blizzard', 'windstorm'];
        const pool = w.neonRain
          ? ['rain', 'rain', 'downpour']
          : bias && basePool.includes(bias)
            ? [bias, bias, bias, ...basePool]
            : basePool;
        let next = pool[this.rng.int(0, pool.length - 1)];
        if (next === prev) {
          next = w.neonRain ? (next === 'rain' ? 'downpour' : 'rain') : next === 'clear' ? 'rain' : 'clear';
        }
        w.targetType = next;
        w.type = next;
        w.transitionTimer = 60 + this.rng.range(0, 35);
        w.windAngle = (w.windAngle + this.rng.range(-1.1, 1.1) + Math.PI * 2) % (Math.PI * 2);
      }
    } else {
      w.targetType = 'clear';
      w.type = 'clear';
    }

    const tgt = w.enabled ? w.targetType || 'clear' : 'clear';
    const targetPrecip =
      tgt === 'downpour' || tgt === 'blizzard'
        ? 1.0
        : tgt === 'rain' || tgt === 'snow'
          ? 0.65
          : tgt === 'windstorm'
            ? 0.32
            : 0.0;
    const targetSnow = tgt === 'blizzard' ? 1.0 : tgt === 'snow' ? 0.78 : 0.0;
    const targetWet = tgt === 'downpour' ? 1.0 : tgt === 'rain' ? 0.72 : 0.0;
    const targetWind =
      tgt === 'windstorm'
        ? 14.5
        : tgt === 'blizzard'
          ? 12.2
          : tgt === 'downpour'
            ? 7.8
            : tgt === 'rain'
              ? 4.2
              : tgt === 'snow'
                ? 3.8
                : 1.4;

    const rate = Math.min(1, dt * 0.45);
    w.precipIntensity = lerp(w.precipIntensity, targetPrecip, rate);
    w.intensity = Math.max(w.precipIntensity, tgt === 'windstorm' ? 0.85 : 0);

    // Snow accumulates noticeably but realistically and melts under rain/sun
    if (targetSnow > w.snowDepth) {
      w.snowDepth = Math.min(targetSnow, w.snowDepth + (tgt === 'blizzard' ? 0.065 : 0.04) * dt);
    } else {
      const meltSpeed = tgt === 'rain' || tgt === 'downpour' ? 0.09 : 0.045;
      w.snowDepth = Math.max(0, w.snowDepth - meltSpeed * dt);
    }

    if (targetWet > w.wetness) {
      w.wetness = Math.min(targetWet, w.wetness + (tgt === 'downpour' ? 0.14 : 0.08) * dt);
    } else {
      w.wetness = Math.max(0, w.wetness - 0.035 * dt);
    }

    w.gustPhase = (w.gustPhase || 0) + dt * (tgt === 'windstorm' || tgt === 'blizzard' ? 1.65 : 0.8);
    const gustMult = 1.0 + Math.sin(w.gustPhase) * (tgt === 'windstorm' || tgt === 'blizzard' ? 0.28 : 0.12);
    w.windSpeed = lerp(w.windSpeed, targetWind * gustMult, Math.min(1, dt * 0.85));
    w.windX = Math.cos(w.windAngle) * w.windSpeed;
    w.windZ = Math.sin(w.windAngle) * w.windSpeed;

    // Lightning flashes during downpours
    w.lightningFlash = Math.max(0, (w.lightningFlash || 0) - dt * 2.8);
    if (w.enabled && tgt === 'downpour') {
      w.lightningCooldown = (w.lightningCooldown || 0) - dt;
      if (w.lightningCooldown <= 0) {
        w.lightningCooldown = 5.5 + this.rng.range(0, 9.5);
        w.lightningFlash = 1.0;
      }
    }

    // Fill/clear snow tracks smoothly over time
    if (this.snowTrackGrid) {
      if (w.snowDepth < 0.02) {
        if (this._snowTrackHasAny) {
          this.snowTrackGrid.fill(0);
          this._snowTrackHasAny = false;
          this._snowTrackDirty = true;
        }
      } else if (tgt === 'snow' || tgt === 'blizzard') {
        this._snowTrackDecayAccum += dt;
        if (this._snowTrackDecayAccum >= 1.2) {
          this._snowTrackDecayAccum = 0;
          const decay = tgt === 'blizzard' ? 28 : 14;
          let changed = false;
          for (let i = 0; i < this.snowTrackGrid.length; i++) {
            const v = this.snowTrackGrid[i];
            if (v > 0) {
              this.snowTrackGrid[i] = Math.max(0, v - decay);
              changed = true;
            }
          }
          if (changed) this._snowTrackDirty = true;
        }
      }
      this._snowTrackUploadAccum += dt;
      if (this._snowTrackDirty && this._snowTrackUploadAccum >= 0.2) {
        this._snowTrackDirty = false;
        this._snowTrackUploadAccum = 0;
        this.snowTrackVersion++;
      }
    }
  },

  _stampSnowTrack(
    this: Simulation,
    u: { flying?: boolean; yaw?: number; category?: string; x: number; z: number; radius?: number }
  ): void {
    if (!this.snowTrackGrid || !this.weather || this.weather.snowDepth <= 0.08 || u.flying) return;
    const sz = this.snowTrackSize || 256;
    const stampPoint = (wx: number, wz: number, val: number): void => {
      const gx = clamp(Math.floor((wx / WORLD_SIZE) * sz), 0, sz - 1);
      const gz = clamp(Math.floor((wz / WORLD_SIZE) * sz), 0, sz - 1);
      const idx = gz * sz + gx;
      if (this.snowTrackGrid[idx] < val) {
        this.snowTrackGrid[idx] = val;
        this._snowTrackHasAny = true;
        this._snowTrackDirty = true;
      }
    };
    const rx = Math.cos(u.yaw || 0);
    const rz = -Math.sin(u.yaw || 0);
    if (u.category === 'droid') {
      stampPoint(u.x, u.z, 210);
    } else {
      const halfAxle = Math.max(0.28, (u.radius || 0.7) * 0.56);
      stampPoint(u.x - rx * halfAxle, u.z - rz * halfAxle, 255);
      stampPoint(u.x + rx * halfAxle, u.z + rz * halfAxle, 255);
    }
  },

  _applyWindToFlyingUnit(
    this: Simulation,
    u: {
      id: number;
      type?: string;
      state?: string;
      empTimer?: number;
      flying?: boolean;
      hp: number;
      x: number;
      y: number;
      z: number;
      team: number;
      maxHp: number;
      radius?: number;
      hoverHeight?: number;
      windRoll?: number;
    },
    dt: number
  ): void {
    if (!u || !u.flying || u.hp <= 0) return;
    const w = this.weather;
    if (!w || !w.enabled || w.windSpeed < 5.5) {
      u.windRoll = (u.windRoll || 0) * Math.exp(-dt * 6);
      return;
    }
    const excess = Math.max(0, w.windSpeed - 5.2);
    const turb = 0.8 + 0.35 * Math.sin(this.time * 2.4 + u.id * 1.7);
    const pushScale = excess * 0.42 * turb;
    const dirLen = Math.hypot(w.windX, w.windZ) || 1;
    const ux = w.windX / dirLen;
    const uz = w.windZ / dirLen;
    const perpX = -uz;
    const perpZ = ux;
    const sway = Math.sin(this.time * 3.1 + u.id * 2.3) * excess * 0.14;

    // An idle transport holds station for infantry. Keep the visible buffeting and
    // tower collision checks, and lose station keeping when disabled by EMP.
    const driftDt = u.type === 'dropship' && u.state === 'IDLE' && !u.empTimer ? 0 : dt;
    const nx = clamp(u.x + (ux * pushScale + perpX * sway) * driftDt, 1.0, WORLD_SIZE - 1.0);
    const nz = clamp(u.z + (uz * pushScale + perpZ * sway) * driftDt, 1.0, WORLD_SIZE - 1.0);
    u.x = nx;
    u.z = nz;
    u.y = this.map.getHeightAtWorld(u.x, u.z) + (u.hoverHeight || 3.8);
    u.windRoll = clamp(Math.sin(this.time * 4.5 + u.id) * excess * 0.045, -0.35, 0.35);

    // Extreme windstorm / blizzard gusts can slam aircraft into tall megacity towers or base buildings
    // The command barge cruises above the towers on its scripted approach.
    // Gusts can push it off course, but only combat can end the sortie.
    if (u.type === 'dropship' && this.campaignRuntime?.getFlag('dw:site:barge') === u.id) return;
    if (w.windSpeed >= 10.5) {
      const matchedBuildings = this._acquireAoeBuildingsBuf();
      let crashedBuilding: SimBuildingState | null = null;
      try {
        this._querySpatialBuildings(u.x, u.z, (u.radius || 0.7) * 0.5 + 4.5, matchedBuildings);
        for (let i = 0; i < matchedBuildings.length; i++) {
          const b = matchedBuildings[i];
          if (!b || b.hp <= 0) continue;
          const def = BUILDINGS[b.type];
          // A low flight deck is clear for aircraft taking off, including in a gust.
          if (def?.isWall || b.type === 'helipad') continue;
          const hitR = Math.max(b.w || 2, b.h || 2) * TILE_SIZE * 0.42 + (u.radius || 0.7) * 0.5;
          if (Math.hypot(u.x - b.x, u.z - b.z) < hitR) {
            crashedBuilding = b;
            break;
          }
        }
      } finally {
        this._releaseAoeBuildingsBuf(matchedBuildings);
      }
      if (crashedBuilding) {
        triggerWindCrash(this, u, () => this.damageBuilding(crashedBuilding!, 45, null));
        return;
      }

      if (this._propHash) {
        const pcx = Math.floor(u.x / PROP_HASH_CELL);
        const pcz = Math.floor(u.z / PROP_HASH_CELL);
        forEachIntactPropInCellRange(this._propHash, pcx - 1, pcx + 1, pcz - 1, pcz + 1, (p) => {
          if ((p.maxHp || 0) < 250) return;
          const hitR = (p.radius || 1.2) + (u.radius || 0.7) * 0.45;
          if (Math.hypot(u.x - p.x, u.z - p.z) < hitR) {
            triggerWindCrash(this, u, () => this.damageProp(p, 55, null));
            return true;
          }
        });
      }
    }
  },
};
