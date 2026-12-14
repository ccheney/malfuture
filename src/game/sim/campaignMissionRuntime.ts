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

import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { getCampaignMission } from '../campaign/catalog.js';
import {
  objectiveCoordVisitedFlag,
  objectiveDoneFlag,
  resolveCampaignCellWorldCenter,
} from '../campaign/runtime/liveMissionBuilder.js';
import type { SurveyGridCoord } from '../campaign/types.js';
import { BUILDINGS } from '../config.js';
import type { CampaignGameMap } from '../map/campaign/types.js';
import type { Simulation, SimUnitState } from '../simulation.js';

function isCampaignSim(sim: Simulation): sim is Simulation & { map: CampaignGameMap } {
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
  anchorTz: number
): boolean {
  const def = BUILDINGS[type];
  const bw = def?.w || 3;
  const bh = def?.h || 3;
  const baseTx = clamp(anchorTx - Math.floor(bw / 2), 2, MAP_SIZE - bw - 2);
  const baseTz = clamp(anchorTz - Math.floor(bh / 2), 2, MAP_SIZE - bh - 2);
  if (sim.placeBuilding(team, type, baseTx, baseTz, { free: true, instant: true })) return true;
  for (let r = 1; r <= 10; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = clamp(baseTx + dx, 2, MAP_SIZE - bw - 2);
        const tz = clamp(baseTz + dz, 2, MAP_SIZE - bh - 2);
        if (sim.placeBuilding(team, type, tx, tz, { free: true, instant: true })) return true;
      }
    }
  }
  return false;
}

function emitCampaignNotice(sim: Simulation, text: string, x: number, z: number, color = '#2cf6ff'): void {
  const y = (sim.map?.getHeightAtWorld?.(x, z) ?? 0) + 3.2;
  sim.popups?.push({
    text,
    x,
    y,
    z,
    color,
    life: 3.4,
    maxLife: 3.4,
    team: 0,
  });
  sim.pushAlert?.('campaign', text, x, z, 0);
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
    if (!u || u.dead || u.hp <= 0 || u.team !== 0) continue;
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
  // All five Chapter 2 bare-yard starts include a prepaid/waived first power structure (+550 VTX + 100 reserve)
  // so placing power before the $2000 refinery never softlocks the player at $1950 with zero income.
  if (sim.teams[0]) {
    if (mission) {
      const ch2PowerWaiver =
        mission.index === 2 && mission.economy.basePreset === 'yard' ? (BUILDINGS.power?.cost ?? 550) + 100 : 0;
      sim.teams[0].credits = mission.economy.credits + ch2PowerWaiver;
      sim.teams[0].alloy = mission.economy.alloy;
    } else if (!cmap.campaign.starterBase) {
      sim.teams[0].credits = 0;
      sim.teams[0].alloy = 0;
    }
  }

  const starterBase = cmap.campaign.starterBase;

  // Case 1: Zero-production chapters (all Chapter 1 missions) & walkable homes
  if (!starterBase) {
    if (scenarioId.includes(':home:')) {
      spawnDetachmentFormation(sim, 0, ['scout'], startX, startZ, startYaw);
      return true;
    }

    if (scenarioId === 'ironbloom-01') {
      // Exact canon detachment from 01.md: three K-9 Strikers and one Cybertruck at B2
      spawnDetachmentFormation(sim, 0, ['droid', 'droid', 'droid', 'scout'], startX, startZ, startYaw);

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

    // Other Chapter 1 detachment-only operations (Glassbone 01, Chitin 01, Aurelia 01, Rustborn 01)
    spawnDetachmentFormation(sim, 0, ['droid', 'droid', 'droid', 'scout', 'engineer'], startX, startZ, startYaw);
    if (sim.teams.length > 1) {
      const clearCoords = (mission?.objectives ?? [])
        .filter((o) => o.kind === 'clear' || o.kind === 'defend')
        .flatMap((o) => o.targetCoords ?? []);
      const enemySpawn = cmap.campaign.factionSpawns.find((sp) => sp.team !== 0);
      const picketCoord = clearCoords[0] ?? enemySpawn?.coord ?? 'D4';
      const pos = resolveCampaignCellWorldCenter(cmap, picketCoord);
      if (pos) {
        const diff = engine.difficulty;
        const picket =
          diff === 'gentle' ? ['droid'] : diff === 'hard' ? ['droid', 'droid', 'scout'] : ['droid', 'droid'];
        spawnDetachmentFormation(sim, 1, picket, pos.x, pos.z, 0, { holdPosition: true });
      }
    }
    return true;
  }

  // Case 2: Base-building chapters (Chapters 2–9)
  tryPlaceStructureNear(sim, 0, 'yard', starterBase.anchorTx, starterBase.anchorTz);
  if (mission && mission.index >= 3) {
    if (starterBase.promisedStructures.includes('power')) {
      tryPlaceStructureNear(sim, 0, 'power', starterBase.anchorTx + 5, starterBase.anchorTz);
    }
    if (starterBase.promisedStructures.includes('refinery')) {
      tryPlaceStructureNear(sim, 0, 'refinery', starterBase.anchorTx - 5, starterBase.anchorTz);
    }
  }
  spawnDetachmentFormation(sim, 0, ['droid', 'droid', 'scout'], startX, startZ + TILE_SIZE * 3, startYaw);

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
    if (!pos) continue;
    const near = findFriendlyUnitsNear(sim, pos.x, pos.z, 8.5);
    if (near.length === 0) continue;
    const witness = near[0];
    const recorded = engine.recordDiscovery(disc.id, {
      witnessUnitId: witness.id,
      ...(resolveWitnessLabel ? { witnessLabel: resolveWitnessLabel(witness) } : {}),
    });
    if (recorded) {
      emitCampaignNotice(sim, `DISCOVERY [${disc.coord}]: ${disc.title.toUpperCase()}`, pos.x, pos.z, '#9eff38');
    }
  }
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
        engine.requestCheckpoint('ironbloom-01:cp:first-driver');
      }
      emitCampaignNotice(sim, 'MAY FOUND [B3] · SHIFT BUS JOINED DETACHMENT', b3.x, b3.z, '#2cf6ff');
    }
  }

  // 3. Find Brother at D4 (Brother's pit)
  if (!brotherFound) {
    const d4 = resolveCampaignCellWorldCenter(cmap, 'D4');
    if (d4 && findFriendlyUnitsNear(sim, d4.x, d4.z, 11.5).length > 0) {
      engine.setFlag('ib01:brother_found', true);
      if (!mayFound) {
        engine.requestCheckpoint('ironbloom-01:cp:first-driver');
      }
      emitCampaignNotice(sim, "BROTHER'S PIT [D4] · CLEAR SCRAP GANG OR BRING WHEEL [E2]", d4.x, d4.z, '#f5b93b');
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
        emitCampaignNotice(sim, 'LOOSE WHEEL RECOVERED [E2] · DELIVER TO BROTHER [D4]', e2.x, e2.z, '#2cf6ff');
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
        emitCampaignNotice(
          sim,
          wheelTrade
            ? 'WHEEL TRADED ON SCALES · BROTHER FREED — ESCORT BUSES TO GATE 47 [B1]'
            : 'SCRAP GANG CLEARED · BROTHER FREED — ESCORT BUSES TO GATE 47 [B1]',
          d4.x,
          d4.z,
          '#9eff38'
        );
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
            emitCampaignNotice(sim, 'DINNER TINS COLLECTED [B5] · BRING TO CLOTHING LINE [B4]', b5.x, b5.z, '#f5b93b');
          }
        }
      } else if (engine.getState().flags['ib01:tins_delivered'] !== true) {
        const b4 = resolveCampaignCellWorldCenter(cmap, 'B4');
        if (b4 && findFriendlyUnitsNear(sim, b4.x, b4.z, 9.0).length > 0) {
          engine.progressSideJob(sjDef.spec.id, 'tins_delivered', 'Downhill gang fed; clothesline lowered', 1);
          engine.setFlag('ib01:tins_delivered', true);
          // Nano-Repair Kit field reward: restore HP across friendly detachment
          sim.units.forEach((u) => {
            if (u && !u.dead && u.hp > 0 && u.team === 0) {
              u.hp = Math.min(u.maxHp, u.hp + 180);
            }
          });
          emitCampaignNotice(sim, 'SIDE JOB COMPLETE · NANO-REPAIR KIT APPLIED', b4.x, b4.z, '#9eff38');
        }
      }
    }
  }

  // 7. Extract both shift buses through Gate 47 (B1)
  const postFlags = engine.getState().flags;
  if (
    postFlags['ib01:may_found'] === true &&
    postFlags['ib01:brother_freed'] === true &&
    postFlags[objectiveDoneFlag('ironbloom-01:return-buses')] !== true
  ) {
    const b1 = resolveCampaignCellWorldCenter(cmap, 'B1');
    if (b1) {
      const mayId = Number(postFlags['ib01:may_bus_unit_id'] ?? 0);
      const broId = Number(postFlags['ib01:brother_bus_unit_id'] ?? 0);
      const mayUnit = mayId > 0 ? sim.units.find((u) => u && !u.dead && u.hp > 0 && u.id === mayId) : null;
      const broUnit = broId > 0 ? sim.units.find((u) => u && !u.dead && u.hp > 0 && u.id === broId) : null;
      const mayAtGate = !mayUnit || Math.hypot(mayUnit.x - b1.x, mayUnit.z - b1.z) <= 12.0;
      const broAtGate = !broUnit || Math.hypot(broUnit.x - b1.x, broUnit.z - b1.z) <= 12.0;
      const anyFriendlyAtGate = findFriendlyUnitsNear(sim, b1.x, b1.z, 12.0).length > 0;
      if (anyFriendlyAtGate && mayAtGate && broAtGate) {
        engine.setFlag(objectiveDoneFlag('ironbloom-01:return-buses'), true);
        emitCampaignNotice(sim, 'GATE 47 · 10.00 TONS + LUNCH · SHIFT SAVED', b1.x, b1.z, '#9eff38');
      }
    }
  }
}

function stepGenericCampaignMission(sim: Simulation & { map: CampaignGameMap }, dt: number): void {
  const engine = sim.campaignRuntime!;
  const cmap = sim.map;
  const state = engine.getState();

  stepCampaignDiscoveries(sim);

  // Home visits
  if (engine.definition.id.includes(':home:')) {
    const firstTarget = cmap.campaign.accessTargets[0];
    if (firstTarget) {
      const pos = resolveCampaignCellWorldCenter(cmap, firstTarget.coord);
      if (pos && findFriendlyUnitsNear(sim, pos.x, pos.z, 9.5).length > 0) {
        engine.setFlag(`${engine.definition.id}:completed`, true);
      }
    }
    return;
  }

  // Active objectives
  for (const def of engine.definition.objectives) {
    const st = state.objectives[def.id];
    if (!st || st.status !== 'active') continue;
    const doneFlag = objectiveDoneFlag(def.id);
    if (state.flags[doneFlag] === true) continue;

    if (def.kind === 'build') {
      const completed = sim.buildings.filter(
        (b) => b && b.hp > 0 && b.team === 0 && b.type !== 'yard' && (b.buildProgress ?? 1) >= 1
      );
      const isIb02Online = def.id === 'ironbloom-02:bring-foundry-online';
      const hasPower = completed.some((b) => b.type === 'power');
      const hasRefinery = completed.some((b) => b.type === 'refinery');
      const hasDroidbay = completed.some((b) => b.type === 'droidbay');
      if (isIb02Online) {
        if (hasPower !== Boolean(state.flags['ib02:has_power'])) engine.setFlag('ib02:has_power', hasPower);
        if (hasRefinery !== Boolean(state.flags['ib02:has_refinery'])) engine.setFlag('ib02:has_refinery', hasRefinery);
        if (hasDroidbay !== Boolean(state.flags['ib02:has_droidbay'])) engine.setFlag('ib02:has_droidbay', hasDroidbay);
      }
      const satisfied = isIb02Online ? hasPower && hasRefinery && hasDroidbay : completed.length >= 2;
      if (satisfied) {
        engine.setFlag(doneFlag, true);
        const homePos = sim.buildings.find((b) => b.team === 0 && b.hp > 0);
        emitCampaignNotice(
          sim,
          `OBJECTIVE COMPLETE: ${def.title.toUpperCase()}`,
          homePos?.x ?? 0,
          homePos?.z ?? 0,
          '#9eff38'
        );
      }
      continue;
    }

    const coords = def.targetCoords && def.targetCoords.length > 0 ? def.targetCoords : [];
    if (coords.length === 0) continue;

    if (def.kind === 'defend') {
      let holdingAny = false;
      for (const coord of coords) {
        const pos = resolveCampaignCellWorldCenter(cmap, coord);
        if (!pos) continue;
        if (
          findFriendlyUnitsNear(sim, pos.x, pos.z, 12.0).length > 0 &&
          countHostilesNear(sim, pos.x, pos.z, 14.0) === 0
        ) {
          holdingAny = true;
          break;
        }
      }
      if (holdingAny) {
        const key = `hold_ms:${def.id}`;
        engine.setCounter(key, Math.round(dt * 1000), 'add');
        if ((engine.getState().counters[key] ?? 0) >= 12000) {
          engine.setFlag(doneFlag, true);
          const pos = resolveCampaignCellWorldCenter(cmap, coords[0]);
          emitCampaignNotice(sim, `HOLD COMPLETE: ${def.title.toUpperCase()}`, pos?.x ?? 0, pos?.z ?? 0, '#9eff38');
        }
      }
      continue;
    }

    let allSatisfied = true;
    for (const coord of coords) {
      const pos = resolveCampaignCellWorldCenter(cmap, coord);
      if (!pos) continue;
      const vFlag = objectiveCoordVisitedFlag(def.id, coord);
      const nearCount = findFriendlyUnitsNear(sim, pos.x, pos.z, 10.5).length;
      if (nearCount > 0 && state.flags[vFlag] !== true) {
        engine.setFlag(vFlag, true);
      }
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
      const pos = resolveCampaignCellWorldCenter(cmap, coords[0]);
      emitCampaignNotice(sim, `OBJECTIVE COMPLETE: ${def.title.toUpperCase()}`, pos?.x ?? 0, pos?.z ?? 0, '#9eff38');
    }
  }

  // Side jobs
  for (const sjDef of engine.definition.sideJobs ?? []) {
    const sjState = engine.getState().sideJobs[sjDef.spec.id];
    if (!sjState || (sjState.status !== 'available' && sjState.status !== 'active')) continue;
    if (sjState.status === 'available') {
      const acceptPos = resolveCampaignCellWorldCenter(cmap, sjDef.spec.acceptCoord);
      if (acceptPos) {
        const near = findFriendlyUnitsNear(sim, acceptPos.x, acceptPos.z, 9.0);
        if (near.length > 0) {
          engine.acceptSideJob(sjDef.spec.id, near[0].id);
          if (!sjDef.spec.returnCoord || sjDef.spec.returnCoord === sjDef.spec.acceptCoord) {
            engine.progressSideJob(sjDef.spec.id, 'completed', sjDef.spec.title, 1);
            emitCampaignNotice(
              sim,
              `SIDE JOB COMPLETE: ${sjDef.spec.title.toUpperCase()}`,
              acceptPos.x,
              acceptPos.z,
              '#9eff38'
            );
          } else {
            engine.progressSideJob(sjDef.spec.id, 'accepted', sjDef.spec.title, 1);
            emitCampaignNotice(
              sim,
              `SIDE JOB ACTIVE · DELIVER TO [${sjDef.spec.returnCoord}]`,
              acceptPos.x,
              acceptPos.z,
              '#f5b93b'
            );
          }
        }
      }
    } else if (sjState.status === 'active' && sjDef.spec.returnCoord) {
      const retPos = resolveCampaignCellWorldCenter(cmap, sjDef.spec.returnCoord);
      if (retPos && findFriendlyUnitsNear(sim, retPos.x, retPos.z, 9.5).length > 0) {
        engine.progressSideJob(sjDef.spec.id, 'delivered', sjDef.spec.title, 1);
        emitCampaignNotice(sim, `SIDE JOB COMPLETE: ${sjDef.spec.title.toUpperCase()}`, retPos.x, retPos.z, '#9eff38');
      }
    }
  }
}

/**
 * Steps live unit-to-objective interactions on authored campaign maps every tick.
 */
export function stepCampaignMissionRuntime(sim: Simulation, dt: number): void {
  if (!isCampaignSim(sim) || sim.gameOver) return;
  const engine = sim.campaignRuntime!;
  if (engine.getState().outcome !== 'running' || engine.briefingPaused) return;

  if (engine.definition.id === 'ironbloom-01') {
    stepIronbloom01(sim);
  } else {
    stepGenericCampaignMission(sim, dt);
  }

  // Defeat condition check: all friendly units & buildings eliminated after match starts
  if (sim.tick > 10) {
    const anyFriendly =
      sim.units.some((u) => Boolean(u && !u.dead && u.hp > 0 && u.team === 0)) ||
      sim.buildings.some((b) => Boolean(b && b.hp > 0 && b.team === 0));
    if (!anyFriendly) {
      engine.setFlag('campaign:all_friendly_lost', true);
    }
  }
}
