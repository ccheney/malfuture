/**
 * Live Simulation Campaign Mission Spawner & Runtime Objective Stepper.
 *
 * Keeps `src/game/simulation.ts` and `src/game/sim/environmentAndFog.ts` thin while
 * handling:
 *  - Zero-production Chapter 1 & walkable-home authored detachment spawning
 *    (no Construction Yard / Refinery / Power Plant on detachment-only chapters)
 *  - Base-building Chapters 2–9 starter base & rival outpost placement
 *  - Per-tick proximity, rescue, loose-wheel trade, escort, clear, hold, build,
 *    discovery, side-job, checkpoint, and defeat checks synced straight into
 *    `sim.campaignRuntime` (inheriting full save/checkpoint/replay parity)
 */

import { updateBasePlan } from './operations/basePlan.js';
import { sideJobStory } from '../campaign/runtime/sideJobStories.js';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { favorSupplies } from '../campaign/runtime/favorSupport.js';
import { legendAppearance } from '../campaign/runtime/legendAppearances.js';
import { operationGoals } from './operations/index.js';
import { runOperation } from './operations/director.js';
import { LEGENDS } from '../legendRoster.js';
import { getCampaignMission } from '../campaign/catalog.js';
import { getAuthoredCampaignMission } from '../campaign/content/index.js';
import { getHomeOutingSpec, getWalkableHomeSpec } from '../campaign/homes/index.js';
import {
  isCampaignHomeVisitId,
  objectiveCoordVisitedFlag,
  objectiveDoneFlag,
  resolveCampaignCellWorldCenter,
  resolveEndingWhiteAndLatheCoords,
} from '../campaign/runtime/liveMissionBuilder.js';
import {
  CAMPAIGN_ENDING_ID,
  type CampaignBasePreset,
  type CampaignCommandId,
  type CampaignHomeVisitId,
  type CampaignMissionDef,
  type SurveyGridCoord,
} from '../campaign/types.js';
import {
  cargoStop,
  followCargo,
  initFieldActors,
  stepFirstShift,
  stepStreetEyes,
  stepWatch,
} from './campaignFieldOps.js';
import { FOUNDRY_RAIDS, isDelivery } from '../campaign/runtime/fieldRules.js';
import { BUILDINGS } from '../config.js';
import type { CampaignGameMap } from '../map/campaign/types.js';
import type { Simulation, SimUnitState } from '../simulation.js';

export function isCampaignSim(sim: Simulation): sim is Simulation & { map: CampaignGameMap } {
  return Boolean(sim.campaignRuntime && (sim.map as { isCampaignMap?: boolean } | null)?.isCampaignMap);
}

function isWalkableClear(sim: Simulation, wx: number, wz: number, pad = 1.0): boolean {
  const tx = clamp(Math.floor(wx / TILE_SIZE), 1, MAP_SIZE - 2);
  const tz = clamp(Math.floor(wz / TILE_SIZE), 1, MAP_SIZE - 2);
  if (sim.map?.walkGrid && sim.map.walkGrid[tz * MAP_SIZE + tx] !== 1) return false;
  return !sim.buildings.some((b) => {
    if (!b || b.hp <= 0) return false;
    return (
      wx >= b.tx * TILE_SIZE - pad &&
      wx <= (b.tx + b.w) * TILE_SIZE + pad &&
      wz >= b.tz * TILE_SIZE - pad &&
      wz <= (b.tz + b.h) * TILE_SIZE + pad
    );
  });
}

function resolveClearCampaignPos(sim: Simulation, wx: number, wz: number): [number, number] {
  const cx0 = clamp(wx, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
  const cz0 = clamp(wz, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
  if (isWalkableClear(sim, cx0, cz0)) return [cx0, cz0];
  for (let r = 1; r <= 10; r++) {
    const step = r * TILE_SIZE;
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const px = clamp(cx0 + Math.cos(ang) * step, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
      const pz = clamp(cz0 + Math.sin(ang) * step, TILE_SIZE * 2, WORLD_SIZE - TILE_SIZE * 2);
      if (isWalkableClear(sim, px, pz)) return [px, pz];
    }
  }
  return [cx0, cz0];
}

function spawnDetachmentFormation(
  sim: Simulation,
  team: number,
  unitTypes: readonly string[],
  centerX: number,
  centerZ: number,
  yaw: number,
  opts: { holdPosition?: boolean } = {}
): SimUnitState[] {
  const spawned: SimUnitState[] = [];
  const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(unitTypes.length))));
  for (let i = 0; i < unitTypes.length; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const ox = (col - (cols - 1) * 0.5) * 2.5;
    const oz = (row - 0.5) * 2.5;
    const [ux, uz] = resolveClearCampaignPos(sim, centerX + ox, centerZ + oz);
    const u = sim.spawnUnit(team, unitTypes[i], ux, uz, yaw) as SimUnitState | null;
    if (u) {
      if (opts.holdPosition) {
        u.holdPosition = true;
      }
      spawned.push(u);
    }
  }
  return spawned;
}

function tryPlaceStructureNear(
  sim: Simulation,
  team: number,
  type: string,
  anchorTx: number,
  anchorTz: number,
  opts: { yardTier?: number; maxRadius?: number } = {}
): boolean {
  const def = BUILDINGS[type];
  const bw = def?.w || 3;
  const bh = def?.h || 3;
  const maxR = opts.maxRadius ?? 14;
  const placeOpts = {
    free: true,
    instant: true,
    ...(opts.yardTier !== undefined ? { yardTier: opts.yardTier } : {}),
  };
  const baseTx = clamp(anchorTx - Math.floor(bw / 2), 2, MAP_SIZE - bw - 2);
  const baseTz = clamp(anchorTz - Math.floor(bh / 2), 2, MAP_SIZE - bh - 2);
  if (sim.placeBuilding(team, type, baseTx, baseTz, placeOpts)) return true;
  for (let r = 1; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = clamp(baseTx + dx, 2, MAP_SIZE - bw - 2);
        const tz = clamp(baseTz + dz, 2, MAP_SIZE - bh - 2);
        if (sim.placeBuilding(team, type, tx, tz, placeOpts)) return true;
      }
    }
  }
  return false;
}

function getStarterYardTier(preset: CampaignBasePreset | undefined): number {
  switch (preset) {
    case 'works':
      return 2;
    case 'district':
    case 'citadel':
      return 3;
    case 'citadel_t4':
      return 4;
    default:
      return 1;
  }
}

function getStarterPowerCount(preset: CampaignBasePreset | undefined): number {
  switch (preset) {
    case 'working_yard':
      return 1;
    case 'works':
    case 'district':
      return 2;
    case 'citadel':
    case 'citadel_t4':
      return 3;
    default:
      return 0;
  }
}

const STARTER_BASE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [5, 0],
  [-6, 0],
  [5, -5],
  [-6, -5],
  [0, -6],
  [0, 6],
  [7, 5],
  [-7, 5],
  [9, -2],
  [-9, -2],
  [4, 8],
  [-4, 8],
];

function maybeCaptureNextAuthoredCheckpoint(sim: Simulation): void {
  const engine = sim.campaignRuntime;
  if (!engine) return;
  const defs = engine.definition.checkpoints ?? [];
  if (defs.length === 0) return;
  const savedIds = new Set(engine.getState().checkpoints.map((cp) => cp.checkpointId));
  for (const cp of defs) {
    if (!cp.triggerObjectiveId && !savedIds.has(cp.id)) {
      engine.requestCheckpoint(cp.id, sim as unknown as Parameters<typeof engine.requestCheckpoint>[1]);
      return;
    }
  }
}
function emitCampaignNotice(sim: Simulation, text: string, x: number, z: number): void {
  // One navigable event in the standard alert feed. World labels already mark the location.
  sim.pushAlert?.('campaign', text, x, z, 0);
}

const CORE_CARRIER_UNIT_BY_COMMAND: Readonly<Record<CampaignCommandId, string>> = Object.freeze({
  ironbloom: 'droid',
  glassbone: 'engineer',
  chitin: 'droid',
  aurelia: 'skimmer',
  rustborn: 'scout',
});

function registerNamedHeroUnit(sim: Simulation, unit: SimUnitState | null | undefined, rawLabel: string): void {
  if (!unit || !sim.campaignRuntime) return;
  const cleaned = rawLabel
    .replace(/\s*\([^)]*\)\s*/g, '')
    .trim()
    .toUpperCase()
    .slice(0, 38);
  if (!cleaned) return;
  sim.campaignRuntime.setFlag(`campaign:named_unit:${unit.id}`, cleaned);
}

function findFriendlyUnitsNear(
  sim: Simulation,
  x: number,
  z: number,
  radius: number,
  infantryOnly = false
): SimUnitState[] {
  const r2 = radius * radius;
  const out: SimUnitState[] = [];
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.dead || u.hp <= 0 || u.team !== 0 || u.isDecoy) continue;
    if (infantryOnly && u.type !== 'droid' && u.type !== 'engineer' && u.type !== 'saboteur') continue;
    const dx = u.x - x;
    const dz = u.z - z;
    if (dx * dx + dz * dz <= r2) out.push(u);
  }
  return out;
}

function countHostilesNear(sim: Simulation, x: number, z: number, radius: number): number {
  const r2 = radius * radius;
  let count = 0;
  for (let i = 0; i < sim.units.length; i++) {
    const u = sim.units[i];
    if (!u || u.dead || u.hp <= 0 || u.team === 0 || !sim.isEnemyTeam(0, u.team)) continue;
    const dx = u.x - x;
    const dz = u.z - z;
    if (dx * dx + dz * dz <= r2) count++;
  }
  for (let i = 0; i < sim.buildings.length; i++) {
    const b = sim.buildings[i];
    if (!b || b.hp <= 0 || b.team === 0 || !sim.isEnemyTeam(0, b.team)) continue;
    const dx = b.x - x;
    const dz = b.z - z;
    if (dx * dx + dz * dz <= r2) count++;
  }
  return count;
}

function collectProtectedSideJobCoords(mission: CampaignMissionDef | undefined): Set<SurveyGridCoord> {
  const protectedCoords = new Set<SurveyGridCoord>();
  if (mission?.sideJob) {
    protectedCoords.add(mission.sideJob.acceptCoord);
    if (mission.sideJob.returnCoord) protectedCoords.add(mission.sideJob.returnCoord);
  }
  return protectedCoords;
}

function collectCombatObjectiveCoords(mission: CampaignMissionDef | undefined): SurveyGridCoord[] {
  return (mission?.objectives ?? [])
    .filter((o) => o.kind === 'clear' || o.kind === 'defend')
    .flatMap((o) => o.targetCoords ?? []);
}

/**
 * Spawns authored campaign forces (detachment-only zero-production Chapter 1 / walkable homes,
 * or chapter starter base + rival outpost for Chapters 2–9). Returns `true` when handled.
 */
export function initCampaignStartingForces(sim: Simulation): boolean {
  if (!isCampaignSim(sim)) return false;

  const cmap = sim.map;
  const engine = sim.campaignRuntime!;
  const scenarioId = engine.definition.id;
  const mission = getCampaignMission(scenarioId);
  const playerSpawn = cmap.campaign.factionSpawns.find((sp) => sp.team === 0) ?? cmap.campaign.factionSpawns[0] ?? null;
  const startX = playerSpawn ? (playerSpawn.tx + 0.5) * TILE_SIZE : WORLD_SIZE * 0.5;
  const startZ = playerSpawn ? (playerSpawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE * 0.5;
  const startYaw = playerSpawn?.facingYaw ?? 0;

  // Apply authored chapter starting resources (clean 0/0 on zero-production Chapter 1).
  // All five Chapter 2 bare-yard starts include a startup infrastructure grant (+1000 VTX -> 3500 VTX)
  // so placing Power (550), Refinery (2000), and Barracks/Bunker (900) flows cleanly without softlocks
  // or a 2-minute idle stall waiting for the first harvester dropoff.
  if (sim.teams[0]) {
    if (mission) {
      const ch2StartupGrant =
        mission.index === 2 && mission.economy.basePreset === 'yard' ? (BUILDINGS.power?.cost ?? 550) + 450 : 0;
      sim.teams[0].credits = mission.economy.credits + ch2StartupGrant;
      sim.teams[0].alloy = mission.economy.alloy;
    } else if (!cmap.campaign.starterBase) {
      sim.teams[0].credits = 0;
      sim.teams[0].alloy = 0;
    }
  }

  const starterBase = cmap.campaign.starterBase;
  const authored = mission ? getAuthoredCampaignMission(mission.id) : null;

  // Case 0: Day-12 Finale ("The Fracture & The Last Lift") — ceremonial Core delivery detachment (0 hostiles)
  if (scenarioId === CAMPAIGN_ENDING_ID) {
    if (sim.teams[0]) {
      sim.teams[0].credits = 0;
      sim.teams[0].alloy = 0;
    }
    const carrierType = CORE_CARRIER_UNIT_BY_COMMAND[engine.definition.commandId] ?? 'scout';
    const squad = spawnDetachmentFormation(sim, 0, [carrierType, 'scout', 'droid', 'droid'], startX, startZ, startYaw);
    if (squad[0]) {
      squad[0].maxHp = Math.max(squad[0].maxHp || 600, 950);
      squad[0].hp = squad[0].maxHp;
      registerNamedHeroUnit(sim, squad[0], 'SINGULARITY CORE · 31 KG');
      engine.setFlag('ending:carrier_id', squad[0].id);
    }
    return true;
  }

  // Case 1: Zero-production chapters (all Chapter 1 missions, detachment chapters like Glassbone 08) & walkable homes
  if (!starterBase) {
    if (isCampaignHomeVisitId(scenarioId)) {
      if (/-visit-[123]$/.test(scenarioId)) {
        const outing = getHomeOutingSpec(scenarioId as CampaignHomeVisitId);
        const det = outing?.detachment ?? [];
        for (let i = 0; i < det.length; i++) {
          const spec = det[i];
          const pos = resolveCampaignCellWorldCenter(cmap, spec.coord);
          const wx = pos ? pos.x + (i % 2 === 0 ? -1.4 : 1.4) : startX + i * 2.2;
          const wz = pos ? pos.z + Math.floor(i / 2) * 2.2 : startZ;
          const [ux, uz] = resolveClearCampaignPos(sim, wx, wz);
          const u = sim.spawnUnit(0, spec.unitType, ux, uz, startYaw) as SimUnitState | null;
          if (u) {
            registerNamedHeroUnit(sim, u, spec.callsign);
          }
        }
        return true;
      }
      spawnDetachmentFormation(sim, 0, ['scout'], startX, startZ, startYaw);
      return true;
    }

    if (scenarioId === 'ironbloom-01') {
      // Exact canon detachment from 01.md: three K-9 Strikers and one Cybertruck at B2
      const ibSquad = spawnDetachmentFormation(sim, 0, ['droid', 'droid', 'droid', 'scout'], startX, startZ, startYaw);
      const cyber = ibSquad.find((u) => u.type === 'scout');
      if (cyber) registerNamedHeroUnit(sim, cyber, 'CYBERTRUCK SCOUT');

      // Authored Scrap Gang pickets at Brother's Pit (D4) and Old Bus Wash (E2), scaled by difficulty
      if (sim.teams.length > 1) {
        const pitPos = resolveCampaignCellWorldCenter(cmap, 'D4');
        const washPos = resolveCampaignCellWorldCenter(cmap, 'E2');
        const diff = engine.difficulty;
        const pitUnits =
          diff === 'gentle' ? ['droid'] : diff === 'hard' ? ['droid', 'droid', 'scout'] : ['droid', 'droid'];
        if (pitPos) {
          spawnDetachmentFormation(sim, 1, pitUnits, pitPos.x, pitPos.z, -Math.PI * 0.5, { holdPosition: true });
        }
        if (washPos && diff !== 'gentle') {
          spawnDetachmentFormation(sim, 1, ['droid'], washPos.x, washPos.z, Math.PI, { holdPosition: true });
        }
      }
      return true;
    }

    // Authored detachment-only operations (Glassbone 01, Chitin 01, Aurelia 01, Rustborn 01, Glassbone 08)
    let playerDetachmentCount = 0;
    const actors: SimUnitState[] = [];
    if (authored && authored.startingDetachment.length > 0) {
      for (let i = 0; i < authored.startingDetachment.length; i++) {
        const spec = authored.startingDetachment[i];
        const pos = resolveCampaignCellWorldCenter(cmap, spec.coord);
        const ox = ((i % 3) - 1) * 2.2;
        const oz = Math.floor(i / 3) * 2.2;
        const [ux, uz] = resolveClearCampaignPos(sim, (pos?.x ?? startX) + ox, (pos?.z ?? startZ) + oz);
        // Pell already has a municipal inspection chassis in this roster.
        // Reuse its original position and ID in the nine-unit party.
        const inspection = scenarioId === 'glassbone-08' && spec.id === 809;
        const u = sim.spawnUnit(0, inspection ? 'scout' : spec.type, ux, uz, startYaw) as SimUnitState | null;
        if (inspection && u) engine.setFlag('legend:inspection', u.id);
        if (u) {
          const heroMax = Math.max(u.maxHp || 300, spec.maxHp || 0, 520);
          u.maxHp = heroMax;
          u.hp = spec.hp && spec.maxHp && spec.hp < spec.maxHp ? Math.max(360, Math.round(heroMax * 0.78)) : heroMax;
          if (i < 4 && spec.label) registerNamedHeroUnit(sim, u, spec.label);
          actors.push(u);
          playerDetachmentCount++;
        }
      }
    }
    initFieldActors(sim, actors);
    if (playerDetachmentCount === 0) {
      playerDetachmentCount = spawnDetachmentFormation(
        sim,
        0,
        ['droid', 'droid', 'droid', 'scout', 'engineer'],
        startX,
        startZ,
        startYaw
      ).length;
    }

    if (sim.teams.length > 1) {
      const diff = engine.difficulty;
      const smallPlayerSquad = playerDetachmentCount <= 3;
      const protectedCoords = collectProtectedSideJobCoords(mission);
      const clearCoords = collectCombatObjectiveCoords(mission);
      const enemySpawn = cmap.campaign.factionSpawns.find((sp) => sp.team !== 0);
      const encCoords: SurveyGridCoord[] = [];
      for (const c of clearCoords) {
        if (!protectedCoords.has(c) && !encCoords.includes(c)) encCoords.push(c);
      }
      if (encCoords.length === 0 && enemySpawn && !protectedCoords.has(enemySpawn.coord)) {
        encCoords.push(enemySpawn.coord);
      }
      for (let ei = 0; ei < Math.min(smallPlayerSquad ? 1 : 2, encCoords.length); ei++) {
        const pos = resolveCampaignCellWorldCenter(cmap, encCoords[ei]);
        if (!pos || Math.hypot(pos.x - startX, pos.z - startZ) < TILE_SIZE * 14) continue;
        const picket =
          diff === 'gentle' || smallPlayerSquad
            ? ['droid']
            : diff === 'hard'
              ? ['droid', 'droid', 'scout']
              : ['droid', 'droid'];
        spawnDetachmentFormation(sim, 1, picket, pos.x, pos.z, 0, { holdPosition: true });
      }
    }
    return true;
  }

  // Case 2: Base-building chapters (Chapters 2–9)
  // Apply returning Home Visit favors (+350 VTX / +150 Alloy field support per active favor + route reveal)
  const favorCount = Number(engine.getState().flags['home_favor:count'] ?? 0);
  if (favorCount > 0 && sim.teams[0]) {
    const support = favorSupplies(favorCount);
    sim.teams[0].credits += support.vitrix;
    sim.teams[0].alloy = (sim.teams[0].alloy ?? 0) + support.alloy;
    const revealCoord = engine.getState().flags['home_favor:reveal_coord'];
    if (typeof revealCoord === 'string') {
      const rPos = resolveCampaignCellWorldCenter(cmap, revealCoord as SurveyGridCoord);
      if (rPos) {
        sim.getTeamFog?.(0)?.revealCircle?.(rPos.x / TILE_SIZE, rPos.z / TILE_SIZE, 14);
      }
    }
  }

  if (scenarioId === 'ironbloom-02' && engine.getFlag('ironbloom.laundry') === true) {
    const gate = cmap.campaign.cells.A2.center;
    sim.getTeamFog(0).revealCircle(gate.tx + 0.5, gate.tz + 0.5, 10);
  }
  const preset = mission?.economy.basePreset;
  const yardTier = getStarterYardTier(preset);
  tryPlaceStructureNear(sim, 0, 'yard', starterBase.anchorTx, starterBase.anchorTz, { yardTier, maxRadius: 16 });
  let placedNonYard = 0;
  if (mission && mission.index >= 3 && preset !== 'yard') {
    const promised = starterBase.promisedStructures.filter((s) => s !== 'yard');
    const desiredPower = Math.max(promised.filter((s) => s === 'power').length, getStarterPowerCount(preset));
    const toPlace: string[] = [];
    for (let p = 0; p < desiredPower; p++) toPlace.push('power');
    for (const s of promised) {
      if (s !== 'power') toPlace.push(s);
    }
    for (let i = 0; i < toPlace.length; i++) {
      const [ox, oz] = STARTER_BASE_OFFSETS[i % STARTER_BASE_OFFSETS.length];
      if (
        tryPlaceStructureNear(sim, 0, toPlace[i], starterBase.anchorTx + ox, starterBase.anchorTz + oz, {
          maxRadius: 18,
        })
      ) {
        placedNonYard++;
      }
    }
  }
  engine.setFlag('campaign:starter_building_count', placedNonYard);

  const combatDetachmentSpecs = (authored?.startingDetachment ?? []).filter(
    (s) => s.type !== 'harvester' && s.type !== 'salvager'
  );
  if (combatDetachmentSpecs.length > 0) {
    const leadSpecs = combatDetachmentSpecs.slice(0, scenarioId === 'rustborn-07' ? 5 : 4);
    const unitTypes = leadSpecs.map((s) => s.type);
    while (unitTypes.length < 3) unitTypes.push('droid');
    if (!unitTypes.includes('scout') && !unitTypes.includes('airscout') && unitTypes.length < 5) {
      unitTypes.push('scout');
    }
    const spawned = spawnDetachmentFormation(sim, 0, unitTypes, startX, startZ + TILE_SIZE * 3, startYaw);
    if (spawned[0] && leadSpecs[0]?.label) {
      registerNamedHeroUnit(sim, spawned[0], leadSpecs[0].label);
    }
  } else {
    spawnDetachmentFormation(sim, 0, ['droid', 'droid', 'scout'], startX, startZ + TILE_SIZE * 3, startYaw);
  }

  // Spawn authored tactical encounter picket strictly on explicit clear/defend combat cells (clear of base & side streets)
  if (sim.teams.length > 1 && authored && authored.encounters.length > 0) {
    const protectedCoords = collectProtectedSideJobCoords(mission);
    const combatObjCoords = new Set<SurveyGridCoord>(collectCombatObjectiveCoords(mission));
    for (const enc of authored.encounters) {
      if (protectedCoords.has(enc.coord) || !combatObjCoords.has(enc.coord)) continue;
      const pos = resolveCampaignCellWorldCenter(cmap, enc.coord);
      if (!pos || Math.hypot(pos.x - startX, pos.z - startZ) < TILE_SIZE * 24) continue;
      spawnDetachmentFormation(sim, 1, ['droid'], pos.x, pos.z, Math.PI, { holdPosition: true });
      break;
    }
  }

  // Keeping Heat is a timed defense against three arriving shifts. A full
  // skirmish base on the western approach would endlessly reinforce those raids.
  if (scenarioId === 'ironbloom-02') return true;

  // Rival outpost for Chapters 2–9
  if (sim.teams.length > 1) {
    const enemySpawn = cmap.campaign.factionSpawns.find((sp) => sp.team !== 0);
    const enemyCoord: SurveyGridCoord = enemySpawn?.coord ?? 'E1';
    const enemyPos = resolveCampaignCellWorldCenter(cmap, enemyCoord);
    const ex = enemySpawn ? enemySpawn.tx : enemyPos ? Math.floor(enemyPos.x / TILE_SIZE) : MAP_SIZE - 12;
    const ez = enemySpawn ? enemySpawn.tz : enemyPos ? Math.floor(enemyPos.z / TILE_SIZE) : 12;
    tryPlaceStructureNear(sim, 1, 'yard', ex, ez);
    tryPlaceStructureNear(sim, 1, 'power', ex - 4, ez);
    tryPlaceStructureNear(sim, 1, 'droidbay', ex, ez + 4);
    const ewx = (ex + 0.5) * TILE_SIZE;
    const ewz = (ez + 0.5) * TILE_SIZE;
    spawnDetachmentFormation(sim, 1, ['droid', 'droid', 'scout'], ewx, ewz + TILE_SIZE * 3, Math.PI, {
      holdPosition: true,
    });
  }

  return true;
}

function stepCampaignDiscoveries(
  sim: Simulation & { map: CampaignGameMap },
  resolveWitnessLabel?: (u: SimUnitState) => string
): void {
  const engine = sim.campaignRuntime!;
  const cmap = sim.map;
  const state = engine.getState();
  for (const disc of engine.definition.discoveries ?? []) {
    if (state.discoveries[disc.id]?.discovered) continue;
    const pos = resolveCampaignCellWorldCenter(cmap, disc.coord);
    if (!pos || !sim.fog?.isWorldVisible?.(pos.x, pos.z)) continue;
    const near = findFriendlyUnitsNear(sim, pos.x, pos.z, 8.5);
    if (near.length === 0) continue;
    const witness = near[0];
    const recorded = engine.recordDiscovery(disc.id, {
      witnessUnitId: witness.id,
      ...(resolveWitnessLabel ? { witnessLabel: resolveWitnessLabel(witness) } : {}),
    });
    if (recorded) {
      emitCampaignNotice(sim, `DISCOVERY [${disc.coord}]: ${disc.title.toUpperCase()}`, pos.x, pos.z);
    }
  }
}

// The scenario engine handles funds, overflow and the once-per-checkpoint
// receipt. Physical aid uses that same receipt so loading or retrying cannot
// spawn a second shift or repair the same vehicles again.
function finishJob(sim: Simulation & { map: CampaignGameMap }, jobId: string, step: string, where: SurveyGridCoord) {
  const engine = sim.campaignRuntime!;
  const story = sideJobStory(engine.scenarioId, engine.getState().flags);
  const result = engine.progressSideJob(jobId, step, story?.thanks ?? step, 1);
  if (!result.completed || !story) return;
  engine.setFlag('side:paid-now', result.paidNow);
  if (!result.paidNow) return;
  const { repair, scout, guards } = story.grant;
  const p = sim.map.campaign.cells[where].worldCenter;
  if (repair)
    for (const u of sim.units) {
      if (u.team === 0 && u.hp > 0 && !u.dead && !u.isDecoy) u.hp = Math.min(u.maxHp, u.hp + repair);
    }
  if (scout) {
    const { tx, tz } = sim.map.campaign.cells[scout].center;
    sim.getTeamFog(0).revealCircle(tx + 0.5, tz + 0.5, 11);
  }
  if (guards) {
    const type = engine.scenarioId === 'aurelia-08' ? 'engineer' : 'droid';
    spawnDetachmentFormation(
      sim,
      0,
      Array.from({ length: guards }, () => type),
      p.x,
      p.z,
      0
    );
  }
  if (engine.scenarioId === 'glassbone-02' && engine.getFlag('glassbone.m2.rill_released') === false)
    engine.grantOneTimeReward('gb02:payment', jobId);
  const reward = scout ? sim.map.campaign.cells[scout].name + ' revealed' : story.reward;
  emitCampaignNotice(sim, reward, p.x, p.z);
}

function stepIronbloom01(sim: Simulation & { map: CampaignGameMap }): void {
  const engine = sim.campaignRuntime!;
  const cmap = sim.map;
  const state = engine.getState();

  // 1. Archive discoveries (A2, C1, B3)
  stepCampaignDiscoveries(sim, (w) => (w.type === 'scout' ? 'Cybertruck' : 'K-9 Striker'));

  // 2. Find May at B3 (May's lay-by)
  const mayFound = Boolean(state.flags['ib01:may_found']);
  const brotherFound = Boolean(state.flags['ib01:brother_found']);
  if (!mayFound) {
    const b3 = resolveCampaignCellWorldCenter(cmap, 'B3');
    if (b3 && findFriendlyUnitsNear(sim, b3.x, b3.z, 9.5).length > 0) {
      engine.setFlag('ib01:may_found', true);
      const [bx, bz] = resolveClearCampaignPos(sim, b3.x, b3.z);
      const mayBus = sim.spawnUnit(0, 'harvester', bx, bz, 0) as SimUnitState | null;
      if (mayBus) {
        mayBus.maxHp = 1200;
        mayBus.hp = 1200;
        mayBus.speed = Math.max(mayBus.speed || 5.5, 7.0);
        engine.setFlag('ib01:may_bus_unit_id', mayBus.id);
      }
      if (!brotherFound) {
        engine.requestCheckpoint(
          'ironbloom-01:cp:first-driver',
          sim as unknown as Parameters<typeof engine.requestCheckpoint>[1]
        );
      }
      emitCampaignNotice(sim, 'MAY · B3', b3.x, b3.z);
    }
  }

  // 3. Find Brother at D4 (Brother's pit)
  if (!brotherFound) {
    const d4 = resolveCampaignCellWorldCenter(cmap, 'D4');
    if (d4 && findFriendlyUnitsNear(sim, d4.x, d4.z, 11.5).length > 0) {
      engine.setFlag('ib01:brother_found', true);
      if (!mayFound) {
        engine.requestCheckpoint(
          'ironbloom-01:cp:first-driver',
          sim as unknown as Parameters<typeof engine.requestCheckpoint>[1]
        );
      }
      emitCampaignNotice(sim, 'BROTHER’S PIT · D4', d4.x, d4.z);
    }
  }

  // Objective 1 completion: both May & Brother located
  const latestFlags = engine.getState().flags;
  if (
    latestFlags['ib01:may_found'] === true &&
    latestFlags['ib01:brother_found'] === true &&
    latestFlags[objectiveDoneFlag('ironbloom-01:find-buses')] !== true
  ) {
    engine.setFlag(objectiveDoneFlag('ironbloom-01:find-buses'), true);
  }

  // 4. Optional Loose Wheel pickup at E2 (Old bus wash)
  if (latestFlags['ib01:wheel_picked'] !== true && latestFlags['ib01:brother_freed'] !== true) {
    const e2 = resolveCampaignCellWorldCenter(cmap, 'E2');
    if (e2) {
      const nearE2 = findFriendlyUnitsNear(sim, e2.x, e2.z, 8.5);
      if (nearE2.length > 0 && countHostilesNear(sim, e2.x, e2.z, 7.0) === 0) {
        engine.setFlag('ib01:wheel_picked', true);
        engine.setAttachedParcel(`unit_${nearE2[0].id}`, 'loose-bus-wheel');
        emitCampaignNotice(sim, 'SPARE WHEEL · E2', e2.x, e2.z);
      }
    }
  }

  // 5. Free Brother at D4 (either clear D4 scrap gang OR trade loose wheel on scales)
  if (latestFlags['ib01:brother_found'] === true && latestFlags['ib01:brother_freed'] !== true) {
    const d4 = resolveCampaignCellWorldCenter(cmap, 'D4');
    if (d4) {
      const nearD4 = findFriendlyUnitsNear(sim, d4.x, d4.z, 12.0);
      const hostilesAtD4 = countHostilesNear(sim, d4.x, d4.z, 15.0);
      const wheelTrade = nearD4.length > 0 && latestFlags['ib01:wheel_picked'] === true;
      const clearedByForce = nearD4.length > 0 && hostilesAtD4 === 0;
      if (wheelTrade || clearedByForce) {
        if (wheelTrade)
          for (const [holder, cargo] of Object.entries(engine.getState().attachedParcels)) {
            if (cargo === 'loose-bus-wheel') engine.setAttachedParcel(holder, null);
          }
        // On peaceful wheel trade, dismiss remaining D4 scrap gang cleanly
        if (wheelTrade && hostilesAtD4 > 0) {
          for (let i = 0; i < sim.units.length; i++) {
            const u = sim.units[i];
            if (!u || u.dead || u.hp <= 0 || u.team === 0) continue;
            if (Math.hypot(u.x - d4.x, u.z - d4.z) <= 16.0) {
              u.hp = 0;
              u.dead = true;
            }
          }
        }
        engine.setFlag('ib01:pit_cleared', true);
        engine.setFlag('ib01:brother_freed', true);
        engine.setFlag(objectiveDoneFlag('ironbloom-01:clear-pit'), true);
        const [bx, bz] = resolveClearCampaignPos(sim, d4.x, d4.z);
        const brotherBus = sim.spawnUnit(0, 'harvester', bx, bz, 0) as SimUnitState | null;
        if (brotherBus) {
          brotherBus.maxHp = 1200;
          brotherBus.hp = 1200;
          brotherBus.speed = Math.max(brotherBus.speed || 5.5, 7.0);
          engine.setFlag('ib01:brother_bus_unit_id', brotherBus.id);
        }
        const [tx, tz] = resolveClearCampaignPos(sim, d4.x + 2.4, d4.z);
        const tack = sim.spawnUnit(0, 'engineer', tx, tz, 0) as SimUnitState | null;
        if (tack) {
          engine.setFlag('ib01:tack_unit_id', tack.id);
        }
        emitCampaignNotice(sim, wheelTrade ? 'WHEEL TRADED · BROTHER FREE' : 'PIT CLEAR · BROTHER FREE', d4.x, d4.z);
      }
    }
  }

  // 6. Optional Side Job: Lunch for the downhill gang (B5 -> B4)
  const sjDef = engine.definition.sideJobs?.[0];
  if (sjDef) {
    const sjState = engine.getState().sideJobs[sjDef.spec.id];
    if (sjState && sjState.status !== 'completed' && sjState.status !== 'abandoned') {
      if (engine.getState().flags['ib01:tins_picked'] !== true) {
        const b5 = resolveCampaignCellWorldCenter(cmap, 'B5');
        if (b5) {
          const footUnits = findFriendlyUnitsNear(sim, b5.x, b5.z, 8.5, true);
          if (footUnits.length > 0) {
            if (sjState.status === 'available') {
              engine.acceptSideJob(sjDef.spec.id, footUnits[0].id);
            }
            engine.progressSideJob(sjDef.spec.id, 'tins_picked', 'Dinner tins collected under low awning', 1);
            engine.setFlag('ib01:tins_picked', true);
            emitCampaignNotice(sim, 'Dinner tins aboard · Clothing line', b5.x, b5.z);
          }
        }
      } else if (engine.getState().flags['ib01:tins_delivered'] !== true) {
        const b4 = resolveCampaignCellWorldCenter(cmap, 'B4');
        if (b4 && findFriendlyUnitsNear(sim, b4.x, b4.z, 9.0).length > 0) {
          engine.setFlag('ib01:tins_delivered', true);
          finishJob(sim, sjDef.spec.id, 'tins_delivered', 'B4');
        }
      }
    }
  }

  // Only members of the original search party can escort a bus. An absent bus
  // used to pass the distance check, allowing an empty gate to win the mission.
  const postFlags = engine.getState().flags;
  const mayId = Number(postFlags['ib01:may_bus_unit_id']);
  const broId = Number(postFlags['ib01:brother_bus_unit_id']);
  const searcher = (u: SimUnitState) =>
    u.team === 0 && !u.dead && u.hp > 0 && (u.type === 'droid' || u.type === 'scout');
  if (!sim.units.some(searcher)) {
    engine.setFlag('campaign:all_friendly_lost', true);
    return;
  }
  const busAlive = (id: number) => sim.units.find((u) => u.id === id && !u.dead && u.hp > 0);
  const mayUnit = busAlive(mayId);
  const broUnit = busAlive(broId);
  if ((mayId > 0 && !mayUnit) || (broId > 0 && !broUnit)) {
    engine.setFlag('ib01:bus_lost', true);
    return;
  }
  if (
    postFlags['ib01:may_found'] === true &&
    postFlags['ib01:brother_freed'] === true &&
    postFlags[objectiveDoneFlag('ironbloom-01:return-buses')] !== true
  ) {
    const b1 = resolveCampaignCellWorldCenter(cmap, 'B1');
    if (b1) {
      const mayAtGate = mayUnit && Math.hypot(mayUnit.x - b1.x, mayUnit.z - b1.z) <= 12.0;
      const broAtGate = broUnit && Math.hypot(broUnit.x - b1.x, broUnit.z - b1.z) <= 12.0;
      const anyFriendlyAtGate = findFriendlyUnitsNear(sim, b1.x, b1.z, 12.0).some(searcher);
      if (anyFriendlyAtGate && mayAtGate && broAtGate) {
        engine.setFlag(objectiveDoneFlag('ironbloom-01:return-buses'), true);
        emitCampaignNotice(sim, 'GATE 47 · 10.00 TONS + LUNCH · SHIFT SAVED', b1.x, b1.z);
      }
    }
  }
}

function stepGenericCampaignMission(sim: Simulation & { map: CampaignGameMap }, dt: number): void {
  const engine = sim.campaignRuntime!;
  const cmap = sim.map;
  const state = engine.getState();

  stepCampaignDiscoveries(sim);

  // Walkable Home Visits (2-step outing + resident greetings + departure bay commit)
  if (isCampaignHomeVisitId(engine.definition.id)) {
    const visitId = engine.definition.id as CampaignHomeVisitId;
    if (/-visit-[123]$/.test(visitId)) {
      const outing = getHomeOutingSpec(visitId);
      const homeSpec = getWalkableHomeSpec(engine.definition.commandId);

      // Resident proximity greetings
      for (const res of homeSpec.residents) {
        const resFlag = `home:resident_talked:${res.id}`;
        if (!state.flags[resFlag]) {
          const rPos = resolveCampaignCellWorldCenter(cmap, res.coord);
          if (rPos && findFriendlyUnitsNear(sim, rPos.x, rPos.z, 8.5).length > 0) {
            engine.setFlag(resFlag, true);
            emitCampaignNotice(sim, `${res.name} is nearby`, rPos.x, rPos.z);
          }
        }
      }

      // Step 0 -> Step 1 -> Ready to Return
      const steps = outing?.steps ?? [];
      const choices = outing?.choices ?? [];
      const markOutingReady = () => {
        engine.setFlag('home:step:1:done', true);
        engine.setFlag('home:outing_ready', true);
      };
      if (!state.flags['home:step:0:done'] && steps[0]) {
        const s0 = steps[0];
        const p0 = resolveCampaignCellWorldCenter(cmap, s0.coord);
        if (p0 && findFriendlyUnitsNear(sim, p0.x, p0.z, 9.5).length > 0) {
          engine.setFlag('home:step:0:done', true);
          emitCampaignNotice(sim, s0.label, p0.x, p0.z);
          if (steps.length < 2) {
            markOutingReady();
          }
        }
      } else if (state.flags['home:step:0:done'] && !state.flags['home:step:1:done'] && steps[1]) {
        const s1 = steps[1];
        const p1 = resolveCampaignCellWorldCenter(cmap, s1.coord);
        if (p1 && findFriendlyUnitsNear(sim, p1.x, p1.z, 9.5).length > 0) {
          markOutingReady();
          emitCampaignNotice(sim, 'The crew is waiting for your decision', p1.x, p1.z);
        }
      }

      const latest = engine.getState().flags;
      // Walking through the departure bay cannot choose a reward. The
      // player confirms a particular outcome, or explicitly skips the visit.
      const selected = latest['home:selected_choice_id'];
      if (
        latest['home:depart_requested'] === true &&
        (selected === '__declined__' ||
          (latest['home:outing_ready'] === true && choices.some((choice) => choice.id === selected)))
      )
        engine.setFlag(`${visitId}:completed`, true);
      return;
    }

    const objCoord = engine.definition.objectives[0]?.targetCoords?.[0];
    const targetCoord = objCoord ?? cmap.campaign.accessTargets[0]?.coord;
    if (targetCoord) {
      const pos = resolveCampaignCellWorldCenter(cmap, targetCoord);
      if (pos && findFriendlyUnitsNear(sim, pos.x, pos.z, 9.5).length > 0) {
        engine.setFlag(`${engine.definition.id}:completed`, true);
        emitCampaignNotice(sim, `HOME VISIT COMPLETE [${targetCoord}]`, pos.x, pos.z);
      }
    }
    return;
  }

  // Day-12 Finale ("The Fracture & The Last Lift") — explicit white-line hold & explicit dock order (#402)
  if (engine.definition.id === CAMPAIGN_ENDING_ID) {
    const { whiteCoord, latheCoord } = resolveEndingWhiteAndLatheCoords(engine);
    const carrierId = state.flags['ending:carrier_id'];
    const whitePos = resolveCampaignCellWorldCenter(cmap, whiteCoord);
    const lathePos = resolveCampaignCellWorldCenter(cmap, latheCoord);

    if (
      !state.flags['ending:at_white_line'] &&
      whitePos &&
      findFriendlyUnitsNear(sim, whitePos.x, whitePos.z, 10.5).some((u) => u.id === carrierId)
    ) {
      engine.setFlag('ending:at_white_line', true);
      engine.setFlag('ending:white_line_tick', sim.tick);
      emitCampaignNotice(sim, `WHITE LINE · ${whiteCoord}`, whitePos.x, whitePos.z);
      if (whiteCoord === latheCoord && !state.flags['ending:interactive_booth_active']) {
        // Legacy single-coord map fallback when interactive booth UI is absent
        engine.setFlag('ending:explicit_dock_ordered', true);
        engine.setFlag(`${CAMPAIGN_ENDING_ID}:docked`, true);
      }
      return;
    }

    const latest = engine.getState().flags;
    if (latest['ending:at_white_line'] === true && latest['ending:explicit_dock_ordered'] !== true) {
      const whiteTick = Number(latest['ending:white_line_tick'] ?? 0);
      // Explicit move across the white line onto the distinct C2 Joint Yard Lathe cradle after arriving at C3
      if (
        whiteCoord !== latheCoord &&
        sim.tick >= whiteTick + 8 &&
        lathePos &&
        !latest['ending:interactive_booth_active'] &&
        findFriendlyUnitsNear(sim, lathePos.x, lathePos.z, 9.0).some((u) => u.id === carrierId)
      ) {
        engine.setFlag('ending:explicit_dock_ordered', true);
        emitCampaignNotice(sim, `CORE DOCKED · ${latheCoord}`, lathePos.x, lathePos.z);
      }
    }

    const post = engine.getState().flags;
    if (post['ending:explicit_dock_ordered'] === true && post['ending:interactive_booth_active'] !== true) {
      engine.setFlag(`${CAMPAIGN_ENDING_ID}:docked`, true);
    }
    return;
  }

  if (engine.scenarioId.endsWith('-01')) stepFirstShift(sim, state, dt);
  followCargo(sim, state);
  // Active objectives
  for (const def of engine.definition.objectives) {
    const st = state.objectives[def.id];
    if (!st || st.status !== 'active') continue;
    const doneFlag = objectiveDoneFlag(def.id);
    if (state.flags[doneFlag] === true) continue;

    if (def.kind === 'research') {
      // The salvage crew releases its first kit only once the extractor is running.
      // This keeps a depleted field from locking the tier and research purchases.
      const workshop = getCampaignMission(engine.scenarioId);
      const upgrade = workshop?.chapterPlans.research[0];
      const built = (type: string) =>
        sim.buildings.some((b) => b.team === 0 && b.hp > 0 && b.type === type && (b.buildProgress ?? 1) >= 1);
      const raised = sim.buildings.some((b) => b.team === 0 && b.type === 'yard' && b.hp > 0 && (b.yardTier ?? 1) >= 2);
      const pickup = def.targetCoords?.at(-1);
      const machineShop = built('extractor');
      if (machineShop && pickup && !state.flags['workshop:kit']) {
        const point = cmap.campaign.cells[pickup].worldCenter;
        if (
          findFriendlyUnitsNear(sim, point.x, point.z, 10).some((u) => u.type !== 'harvester' && u.type !== 'salvager')
        ) {
          engine.setFlag('workshop:kit', true);
          sim.teams[0].alloy = (sim.teams[0].alloy ?? 0) + 650;
          sim.teams[0].credits += 1800;
          emitCampaignNotice(sim, 'Recovered workshop stock · 650 Alloy and 1,800 Vitrix', point.x, point.z);
        }
      }
      const advanced = built('factory');
      const trained = !!upgrade && sim.teams[0].research.has(upgrade);
      engine.setCounter('workshop:tasks', Number(machineShop) + Number(advanced) + Number(raised) + Number(trained));
      if (machineShop && advanced && raised && trained) {
        engine.setFlag(doneFlag, true);
        maybeCaptureNextAuthoredCheckpoint(sim);
      }
      continue;
    }

    if (def.kind === 'build') {
      const allCompleted = sim.buildings.filter((b) => b && b.hp > 0 && b.team === 0 && (b.buildProgress ?? 1) >= 1);
      const completed = allCompleted.filter((b) => b.type !== 'yard');
      const countType = (t: string): number => allCompleted.filter((b) => b.type === t).length;
      const isCh2BareYard =
        def.id === 'ironbloom-02:bring-foundry-online' ||
        def.id === 'glassbone-02:open-pavilion' ||
        def.id === 'chitin-02:graft-nursery' ||
        def.id === 'aurelia-02:power-glasshouses' ||
        def.id === 'rustborn-02:open-turnout';

      let satisfied = false;
      if (isCh2BareYard) {
        updateBasePlan(sim);
        const hasPower = countType('power') >= 1;
        const hasRefinery = countType('refinery') >= 1;
        const hasDroidbay = countType('droidbay') >= 1;
        if (hasPower !== Boolean(state.flags['ch2:has_power'])) engine.setFlag('ch2:has_power', hasPower);
        if (hasRefinery !== Boolean(state.flags['ch2:has_refinery'])) engine.setFlag('ch2:has_refinery', hasRefinery);
        if (hasDroidbay !== Boolean(state.flags['ch2:has_droidbay'])) engine.setFlag('ch2:has_droidbay', hasDroidbay);
        satisfied = hasPower && hasRefinery && hasDroidbay;
      } else if (
        def.id === 'ironbloom-04:scan-escort' ||
        def.id === 'glassbone-04:scan-archive-car' ||
        def.id === 'chitin-04:echo-shafts' ||
        def.id === 'aurelia-04:scan-deed-office'
      ) {
        satisfied = countType('radar') >= 1;
      } else if (
        def.id === 'glassbone-05:lab-and-doctrine' ||
        def.id === 'chitin-05:power-cathedral' ||
        def.id === 'aurelia-05:fit-platforms' ||
        def.id === 'rustborn-05:choose-doctrine-pack'
      ) {
        satisfied = countType('tech') >= 1;
      } else if (def.id === 'aurelia-06:launch-starshields') {
        satisfied = countType('launchpad') >= 1;
      } else if (def.id === 'aurelia-07:build-sovereign-spire') {
        const spire = allCompleted.find((b) => b.type === 'wonder');
        const stage = spire ? (spire.wonderStage ?? 1) : 0;
        if (stage !== state.counters['spire:stage']) engine.setCounter('spire:stage', stage);
        // The makers' and wheel yards release a pallet with each rise of the mast.
        for (const [index, coord] of (['A2', 'C4'] as const).entries()) {
          const flag = 'spire:shipment:' + coord;
          const p = cmap.campaign.cells[coord].worldCenter;
          if (stage <= index || state.flags[flag] || !findFriendlyUnitsNear(sim, p.x, p.z, 10.5).length) continue;
          engine.setFlag(flag, true);
          sim.teams[0].alloy = (sim.teams[0].alloy ?? 0) + 750;
          sim.teams[0].credits += 1200;
          emitCampaignNotice(sim, 'Workshop shipment · 750 Alloy and 1,200 Vitrix', p.x, p.z);
        }
        satisfied = stage >= 3;
      } else if (def.id === 'ironbloom-07:power-halls') {
        satisfied = countType('relay_pylon') >= 2;
      } else if (def.id === 'chitin-07:establish-twin-nests' || def.id === 'rustborn-07:claim-middle-island') {
        satisfied = countType('refinery') >= 2 || countType('yard') >= 2;
      } else if (def.id === 'rustborn-08:barricade-cheap-lane') {
        satisfied = countType('wall') + countType('wallgate') + countType('wallturret') >= 3;
      } else {
        const starterCount = Number(state.flags['campaign:starter_building_count'] ?? 0);
        satisfied = completed.length >= starterCount + 2;
      }
      if (satisfied) {
        engine.setFlag(doneFlag, true);
        maybeCaptureNextAuthoredCheckpoint(sim);
        const homePos = sim.buildings.find((b) => b.team === 0 && b.hp > 0);
        emitCampaignNotice(sim, `OBJECTIVE COMPLETE: ${def.title.toUpperCase()}`, homePos?.x ?? 0, homePos?.z ?? 0);
      }
      continue;
    }

    const coords = def.targetCoords && def.targetCoords.length > 0 ? def.targetCoords : [];
    if (coords.length === 0) continue;

    const chapter = engine.scenarioId;

    if (def.id === 'ironbloom-08:shear-third-rod') {
      const cab = cmap.campaign.cells.E2.worldCenter,
        rod = cmap.campaign.cells.E3.worldCenter;
      const intact = state.flags['ib08:secured'] === true || findFriendlyUnitsNear(sim, cab.x, cab.z, 9).length > 0;
      if (intact && !state.flags['ib08:secured']) {
        engine.setFlag('ib08:secured', true);
        engine.setFlag(objectiveCoordVisitedFlag(def.id, 'E2'), true);
        emitCampaignNotice(sim, 'Cab secured · Venn is coming with us', cab.x, cab.z);
      }
      if (findFriendlyUnitsNear(sim, rod.x, rod.z, 9).length) {
        engine.setFlag('ironbloom.venn_alive', intact);
        engine.setFlag(doneFlag, true);
        maybeCaptureNextAuthoredCheckpoint(sim);
      }
      continue;
    }
    let complete: boolean | undefined;
    const operation = operationGoals[def.id];
    if (operation) {
      complete = runOperation(operation, sim, def, state, dt, (coord, radius = 15) => {
        const p = cmap.campaign.cells[coord].worldCenter;
        return countHostilesNear(sim, p.x, p.z, radius) > 0;
      });
    } else if (def.kind === 'defend') {
      complete = stepWatch(
        sim,
        state,
        def,
        dt,
        (p) => countHostilesNear(sim, p.x, p.z, 14) > 0,
        (target, index) => {
          if (!sim.teams[1]) return;
          if (chapter === 'ironbloom-02') {
            const size = engine.difficulty === 'hard' || (index === 0 && engine.difficulty !== 'gentle') ? 2 : 1;
            for (const [from, to] of FOUNDRY_RAIDS[index].lanes) {
              const entry = cmap.campaign.cells[from].worldCenter;
              const bed = cmap.campaign.cells[to].worldCenter;
              const crew = Array.from({ length: size }, (_, n) => (n === 0 && to === 'D3' ? 'scout' : 'droid'));
              const wave = spawnDetachmentFormation(sim, 1, crew, entry.x, entry.z, 0);
              if (wave.length)
                sim.issueMove(
                  wave.map((u) => u.id),
                  bed.x,
                  bed.z,
                  { attackMove: true }
                );
            }
            return;
          }
          const approaches = cmap.campaign.factionSpawns.filter((p) => p.team !== 0);
          const donor = approaches[index % approaches.length];
          if (!donor) return;
          const strength = engine.difficulty === 'hard' ? 2 : 1;
          const attackers = spawnDetachmentFormation(
            sim,
            1,
            Array.from({ length: strength }, () => (index % 2 ? 'scout' : 'droid')),
            (donor.tx + 0.5) * TILE_SIZE,
            (donor.tz + 0.5) * TILE_SIZE,
            0
          );
          if (attackers.length)
            sim.issueMove(
              attackers.map((u) => u.id),
              target.x,
              target.z,
              { attackMove: true }
            );
        }
      );
    } else if (chapter === 'glassbone-01' && def.kind === 'reach') {
      complete = stepStreetEyes(sim, state, def);
    } else if (isDelivery(chapter, def)) {
      complete = cargoStop(sim, state, def, coords, dt);
    }
    if (complete !== undefined) {
      if (complete) {
        engine.setFlag(doneFlag, true);
        maybeCaptureNextAuthoredCheckpoint(sim);
        // Field actions may finish on an alternate route, at a moving stop,
        // or at the base. Their own dispatch pins the actual event.
        if (operation) continue;
        const point = cmap.campaign.cells[coords.at(-1)!];
        emitCampaignNotice(
          sim,
          point.name + ' · ' + (def.kind === 'defend' ? 'Position secured' : 'Route complete'),
          point.worldCenter.x,
          point.worldCenter.z
        );
      }
      continue;
    }
    let allSatisfied = true;
    for (const coord of coords) {
      const pos = resolveCampaignCellWorldCenter(cmap, coord);
      if (!pos) continue;
      const vFlag = objectiveCoordVisitedFlag(def.id, coord);
      const near = findFriendlyUnitsNear(sim, pos.x, pos.z, 10.5);
      const canVisit =
        chapter !== 'chitin-01' ||
        near.some((u) => state.flags['stalker:' + u.id] && (def.id !== 'chitin-01:heal-on-green' || u.hp >= u.maxHp));
      if (near.length && canVisit && state.flags[vFlag] !== true) engine.setFlag(vFlag, true);
      const visited = engine.getState().flags[vFlag] === true;
      if (def.kind === 'clear') {
        const hostiles = countHostilesNear(sim, pos.x, pos.z, 15.0);
        if (!visited || hostiles > 0) allSatisfied = false;
      } else if (!visited) {
        allSatisfied = false;
      }
    }
    if (allSatisfied) {
      engine.setFlag(doneFlag, true);
      maybeCaptureNextAuthoredCheckpoint(sim);
      const pos = resolveCampaignCellWorldCenter(cmap, coords[0]);
      emitCampaignNotice(sim, `OBJECTIVE COMPLETE: ${def.title.toUpperCase()}`, pos?.x ?? 0, pos?.z ?? 0);
    }
  }

  // Side jobs
  for (const sjDef of engine.definition.sideJobs ?? []) {
    const sjState = engine.getState().sideJobs[sjDef.spec.id];
    if (!sjState || (sjState.status !== 'available' && sjState.status !== 'active')) continue;
    if (sjState.status === 'active' && engine.scenarioId === 'glassbone-02') {
      const key = cmap.campaign.cells.D5.worldCenter,
        shop = cmap.campaign.cells.B3.worldCenter;
      if (findFriendlyUnitsNear(sim, key.x, key.z, 9).length && !state.flags['gb02:key']) {
        engine.setFlag('gb02:key', true);
        emitCampaignNotice(sim, 'Found the notched bottle · take it to Blue Dose for Rill’s release', key.x, key.z);
      }
      if (findFriendlyUnitsNear(sim, shop.x, shop.z, 9.5).length) {
        const released = engine.getFlag('gb02:key') === true;
        engine.setFlag('glassbone.m2.rill_released', released);
      }
    }
    if (sjState.status === 'available') {
      const acceptPos = resolveCampaignCellWorldCenter(cmap, sjDef.spec.acceptCoord);
      if (acceptPos) {
        const near = findFriendlyUnitsNear(sim, acceptPos.x, acceptPos.z, 9.0);
        if (near.length > 0) {
          engine.acceptSideJob(sjDef.spec.id, near[0].id);
          if (engine.scenarioId === 'glassbone-02')
            emitCampaignNotice(
              sim,
              'Find the notched bottle before Blue Dose, or take payment for Rill’s silence',
              acceptPos.x,
              acceptPos.z
            );
          if (!sjDef.spec.returnCoord || sjDef.spec.returnCoord === sjDef.spec.acceptCoord) {
            finishJob(sim, sjDef.spec.id, 'completed', sjDef.spec.acceptCoord);
          } else {
            engine.progressSideJob(sjDef.spec.id, 'accepted', sjDef.spec.title, 1);
            emitCampaignNotice(
              sim,
              sjDef.spec.title + ' · ' + cmap.campaign.cells[sjDef.spec.returnCoord].name,
              acceptPos.x,
              acceptPos.z
            );
          }
        }
      }
    } else if (sjState.status === 'active' && sjDef.spec.returnCoord) {
      const retPos = resolveCampaignCellWorldCenter(cmap, sjDef.spec.returnCoord);
      if (retPos && findFriendlyUnitsNear(sim, retPos.x, retPos.z, 9.5).length > 0) {
        finishJob(sim, sjDef.spec.id, 'delivered', sjDef.spec.returnCoord);
      }
    }
  }
}

// The first playable step follows the briefing and precedes the arrival
// checkpoint. A disabled guest still has a roster slot, including on retry.
function introduceLegend(sim: Simulation & { map: CampaignGameMap }) {
  const engine = sim.campaignRuntime!;
  const { id, commandId } = engine.definition;
  if (
    !legendAppearance(commandId, id) ||
    sim.legends.active ||
    sim.map.campaign.spec.missionId !== id ||
    sim.teams[0]?.faction !== commandId
  )
    return;
  const squad = sim.units.filter(
    (u) =>
      u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && !u.flying && u.type !== 'harvester' && u.type !== 'salvager'
  );
  const tractor = commandId === 'rustborn' ? squad.find((u) => u.type === 'towrig') : undefined;
  const lead = tractor ?? squad[0];
  if (!lead) return;
  const [x, z] = resolveClearCampaignPos(sim, lead.x - 2 * TILE_SIZE, lead.z);
  const inspection = sim.legends.unit(Number(engine.getFlag('legend:inspection')));
  const guest = sim.legends.joinStory({ x, z }, inspection);
  if (!guest) return;
  if (tractor && sim.tick <= 2) {
    // The workshop has a real job on arrival. One repair restores the
    // damage, and ignoring it still leaves both tractors fully mobile.
    tractor.hp = Math.min(tractor.hp, tractor.maxHp - 50);
  }
  const name = LEGENDS[commandId].name;
  registerNamedHeroUnit(sim, sim.legends.unit(guest.id), name);
  engine.setFlag('legend:arrival', sim.time);
  emitCampaignNotice(sim, name + ' joined the crew', guest.x, guest.z);
}

/**
 * Steps live unit-to-objective interactions on authored campaign maps every tick.
 */
export function stepCampaignMissionRuntime(sim: Simulation, dt: number): void {
  if (!isCampaignSim(sim) || sim.gameOver) return;
  const engine = sim.campaignRuntime!;
  if (engine.getState().outcome !== 'running' || engine.briefingPaused) return;

  introduceLegend(sim);
  if (engine.definition.id === 'ironbloom-01') {
    stepIronbloom01(sim);
  } else {
    stepGenericCampaignMission(sim, dt);
  }

  // Only arrival checkpoints belong here. The engine saves objective checkpoints on completion.
  if (sim.tick === 2 && engine.getState().checkpoints.length === 0) {
    maybeCaptureNextAuthoredCheckpoint(sim);
  }

  // Defeat condition check: all friendly units & buildings eliminated after match starts
  if (sim.tick > 10) {
    const anyFriendly =
      sim.units.some((u) => Boolean(u && !u.dead && !u.isDecoy && u.hp > 0 && u.team === 0)) ||
      sim.buildings.some((b) => Boolean(b && b.hp > 0 && b.team === 0));
    if (!anyFriendly) {
      engine.setFlag('campaign:all_friendly_lost', true);
    }
  }
}
