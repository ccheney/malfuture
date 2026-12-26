/**
 * Full End-to-End Live Simulation Campaign Suite.
 *
 * Plays all 65 live campaign scenarios (5 commands × [9 missions + 3 walkable home
 * visits + 1 Day-12 finale]) through the real `Simulation` engine, real authored
 * maps, real chapter roster locks, real paid building placement, real `issueMove`
 * pathfinding, real Vitrix crystal harvesting, real defeat/checkpoint recovery,
 * and strict `CampaignProfileStore` progression.
 */

import { runPilot } from '../tools/campaign/runPilot.js';
import { WATCHES } from '../src/game/campaign/runtime/fieldRules.js';
import { describe, expect, it } from 'vitest';

import { MAP_SIZE, clamp } from '../src/engine/math.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { homeMapForVisit } from '../src/game/campaign/content/homeMaps.js';
import { loadAuthoredCampaignMissionMap, loadLastLiftCampaignMap } from '../src/game/campaign/content/index.js';
import {
  getHomeFavorsForMission,
  getHomeOutingSpec,
  openHomeSessionFromStore,
} from '../src/game/campaign/homes/index.js';
import {
  createFreshCampaignProfileStore,
  recordLastFreightCard,
  recordMissionVictory,
  startCampaignRun,
} from '../src/game/campaign/profiles.js';
import {
  buildLiveCampaignScenarioDef,
  buildLiveEndingScenarioDef,
  buildLiveHomeVisitScenarioDef,
  collectCampaignWorldMarkers,
  isCampaignDetachmentSelectionMode,
  resolveCampaignCellWorldCenter,
} from '../src/game/campaign/runtime/index.js';
import type { CampaignCommandId } from '../src/game/campaign/types.js';
import { BUILDINGS, SIM_DT, UNITS } from '../src/game/config.js';
import { loadCampaignMap, type CampaignGameMap } from '../src/game/map/campaign/index.js';
import { Simulation } from '../src/game/simulation.js';

const REQUIRED_BUILD_PLAN: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'ironbloom-02:bring-foundry-online': ['power', 'refinery', 'droidbay'],
  'glassbone-02:open-pavilion': ['power', 'refinery', 'droidbay'],
  'chitin-02:graft-nursery': ['power', 'refinery', 'droidbay'],
  'aurelia-02:power-glasshouses': ['power', 'refinery', 'droidbay'],
  'rustborn-02:open-turnout': ['power', 'refinery', 'droidbay'],
  'ironbloom-04:scan-escort': ['radar'],
  'glassbone-04:scan-archive-car': ['radar'],
  'chitin-04:echo-shafts': ['radar'],
  'aurelia-04:scan-deed-office': ['radar'],
  'glassbone-05:lab-and-doctrine': ['tech'],
  'chitin-05:power-cathedral': ['tech'],
  'aurelia-05:fit-platforms': ['tech'],
  'rustborn-05:choose-doctrine-pack': ['tech'],
  'aurelia-06:launch-starshields': ['launchpad'],
  'aurelia-07:build-sovereign-spire': ['wonder'],
  'ironbloom-07:power-halls': ['relay_pylon', 'relay_pylon'],
  'chitin-07:establish-twin-nests': ['refinery'],
  'rustborn-07:claim-middle-island': ['refinery'],
  'rustborn-08:barricade-cheap-lane': ['wall', 'wall', 'wall'],
});

function countInPlayCampaignProps(map: CampaignGameMap): number {
  return map.props.filter((p) => p.stage === 'campaign_cell').length;
}

function countSkirmishClutter(map: CampaignGameMap): number {
  return (
    (map.relicSpawns?.length ?? 0) +
    (map.cacheSpawns?.length ?? 0) +
    (map.vaultSpawns?.length ?? 0) +
    (map.techLandmarks?.length ?? 0) +
    (map.sacredSites?.length ?? 0) +
    (map.streetTransformers?.length ?? 0) +
    (map.geoVents?.length ?? 0) +
    (map.cryoLeaks?.length ?? 0)
  );
}

function clearEnemiesNear(sim: Simulation, wx: number, wz: number, radius = 16.0): void {
  for (const u of sim.units) {
    if (
      u &&
      !u.dead &&
      u.hp > 0 &&
      u.team !== 0 &&
      sim.isEnemyTeam(0, u.team) &&
      Math.hypot(u.x - wx, u.z - wz) <= radius
    ) {
      u.hp = 0;
      u.dead = true;
    }
  }
  for (const b of sim.buildings) {
    if (b && b.hp > 0 && b.team !== 0 && sim.isEnemyTeam(0, b.team) && Math.hypot(b.x - wx, b.z - wz) <= radius) {
      b.hp = 0;
    }
  }
}

function walkTeamTo(sim: Simulation, wx: number, wz: number, maxTicks = 2400, arriveRadius = 9.0): boolean {
  const isIb01 = sim.campaignRuntime?.definition.id === 'ironbloom-01';
  const movers = sim.units.filter(
    (u) => u && !u.dead && u.hp > 0 && u.team === 0 && (isIb01 || (u.type !== 'harvester' && u.type !== 'salvager'))
  );
  if (movers.length === 0) return false;
  sim.issueMove(
    movers.map((u) => u.id),
    wx,
    wz,
    { attackMove: true }
  );
  for (let t = 0; t < maxTicks; t++) {
    sim.step(SIM_DT);
    if (sim.campaignRuntime?.getState().outcome !== 'running') return true;
    const alive = movers.filter((u) => !u.dead && u.hp > 0);
    if (alive.length === 0) return false;
    // A fast escort can enter the destination before the carrier. Keep
    // the delivery order on the actual unit holding the parcel.
    const carrier = alive.find((u) => u.id === sim.campaignRuntime?.getFlag('cargo:unit'));
    if (carrier && Math.hypot(carrier.x - wx, carrier.z - wz) > arriveRadius) {
      if (t % 100 === 0) sim.issueMove(carrier.id, wx, wz);
      continue;
    }
    if (isIb01 && arriveRadius <= 9.0) {
      if (alive.every((u) => Math.hypot(u.x - wx, u.z - wz) <= 11.0)) return true;
    } else if (alive.some((u) => Math.hypot(u.x - wx, u.z - wz) <= arriveRadius)) {
      return true;
    }
    if (t > 0 && t % 60 === 0 && alive.every((u) => u.state === 'IDLE')) {
      sim.issueMove(
        alive.map((u) => u.id),
        wx,
        wz,
        { attackMove: true }
      );
    }
  }
  return movers.some((u) => !u.dead && u.hp > 0 && Math.hypot(u.x - wx, u.z - wz) <= arriveRadius + 3.0);
}

function placeBuildingWithRealFunds(sim: Simulation, type: string): { ok: boolean; reason: string | null } {
  const yard =
    sim.buildings.find((b) => b.team === 0 && b.hp > 0 && b.type === 'yard') ??
    sim.buildings.find((b) => b.team === 0 && b.hp > 0);
  if (!yard) return { ok: false, reason: 'no_yard' };
  const def = BUILDINGS[type];
  if (!def) return { ok: false, reason: `unknown_building:${type}` };

  const needVtx = def.cost ?? 0;
  const needAlloy = def.alloyCost ?? 0;
  for (let t = 0; t < 1800 && (sim.teams[0].credits < needVtx || (sim.teams[0].alloy ?? 0) < needAlloy); t++) {
    sim.step(SIM_DT);
  }
  if (sim.teams[0].credits < needVtx || (sim.teams[0].alloy ?? 0) < needAlloy) {
    return {
      ok: false,
      reason: `insufficient_funds(${type}: need ${needVtx}v/${needAlloy}a, have ${Math.round(sim.teams[0].credits)}v/${Math.round(sim.teams[0].alloy ?? 0)}a)`,
    };
  }

  let firstReason: string | null = null;
  for (let r = 2; r <= 24; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = clamp(yard.tx + dx, 2, MAP_SIZE - (def.w || 3) - 2);
        const tz = clamp(yard.tz + dz, 2, MAP_SIZE - (def.h || 3) - 2);
        const fail = sim.getPlacementFailureReason(0, type, tx, tz);
        if (fail === null) {
          const placed = sim.placeBuilding(0, type, tx, tz);
          if (placed) {
            for (let t = 0; t < 1200 && (placed.buildProgress ?? 1) < 1 && placed.hp > 0; t++) {
              sim.step(SIM_DT);
            }
            return (placed.buildProgress ?? 1) >= 1 && placed.hp > 0
              ? { ok: true, reason: null }
              : { ok: false, reason: `build_stalled(${type})` };
          }
        } else if (!firstReason) {
          firstReason = fail;
        }
      }
    }
  }
  return { ok: false, reason: `no_spot(${type}:${firstReason ?? 'unknown'})` };
}

function playCommandEndToEnd(commandId: CampaignCommandId): void {
  const cmd = CAMPAIGN_CATALOG.commands[commandId];
  let store = createFreshCampaignProfileStore('2026-12-14T12:00:00Z');
  const visitsByAfterMissionId = new Map(cmd.home.visits.map((v) => [v.unlockedAfterMissionId, v]));

  for (const mission of cmd.missions) {
    const seed = 40000 + mission.index * 100;
    const map = loadAuthoredCampaignMissionMap(mission.id, { seed });
    const profile = store.commands[commandId];
    const favorEffects = getHomeFavorsForMission(profile, mission.id);
    const scenarioDef = buildLiveCampaignScenarioDef(mission, map, {
      favorEffects,
      storyFlags: profile.localStoryFlags,
    });
    const sim = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
      playerFaction: commandId,
      aiFaction: commandId === 'aurelia' ? 'rustborn' : 'aurelia',
      difficulty: 'normal',
      seed,
      localTeam: 0,
      enableAI: false,
      campaignScenario: scenarioDef,
    });
    const detachmentOnly = !map.campaign.starterBase;
    attachCampaignChapterRoster(
      sim,
      createCampaignChapterRosterFromPlans(commandId, mission.index, mission.chapterPlans, { detachmentOnly })
    );

    sim.step(SIM_DT);
    const rt = sim.campaignRuntime!;

    expect(countSkirmishClutter(map), `${mission.id} skirmish clutter`).toBe(0);
    expect(countInPlayCampaignProps(map), `${mission.id} 3D district set-dressing`).toBeGreaterThanOrEqual(40);
    expect(scenarioDef.discoveries?.length ?? 0, `${mission.id} authored field discoveries`).toBeGreaterThan(0);
    expect(sim.teams[0].upkeepPerMinute ?? 0, `${mission.id} upkeep disabled`).toBe(0);
    expect(isCampaignDetachmentSelectionMode(sim), `${mission.id} detachment mode`).toBe(detachmentOnly);

    const startMarkers = collectCampaignWorldMarkers(rt, map);
    expect(startMarkers.length, `${mission.id} start markers`).toBeGreaterThan(0);
    expect(
      startMarkers.some((mk) => /plinth/i.test(mk.label)),
      `${mission.id} no generic plinth label`
    ).toBe(false);

    if (!detachmentOnly) {
      expect(sim.crystalSim.activeCrystalCount, `${mission.id} active harvestable Vitrix crystals`).toBeGreaterThan(0);
      if (mission.index >= 3) {
        expect(sim.teams[0].powerProduced ?? 0, `${mission.id} starter power surplus`).toBeGreaterThanOrEqual(
          sim.teams[0].powerConsumed ?? 0
        );
      }
    }

    for (const o of mission.objectives) {
      if (o.kind === 'build') {
        expect(rt.getState().objectives[o.id]?.status, `${mission.id} ${o.id} not auto-completed on tick 1`).not.toBe(
          'completed'
        );
      }
    }

    // Exercise optional side job via real unit movement
    if (mission.sideJob) {
      const acc = resolveCampaignCellWorldCenter(map, mission.sideJob.acceptCoord);
      if (acc) {
        if (mission.id === 'ironbloom-01') {
          const foot = sim.units.filter((u) => u.team === 0 && !u.dead && u.type === 'droid');
          sim.issueMove(
            foot.map((u) => u.id),
            acc.x,
            acc.z
          );
          for (let t = 0; t < 1800 && rt.getState().flags['ib01:tins_picked'] !== true; t++) sim.step(SIM_DT);
        } else {
          walkTeamTo(sim, acc.x, acc.z, 2000, 8.0);
        }
      }
      if (mission.sideJob.returnCoord && mission.sideJob.returnCoord !== mission.sideJob.acceptCoord) {
        const ret = resolveCampaignCellWorldCenter(map, mission.sideJob.returnCoord);
        if (ret) {
          clearEnemiesNear(sim, ret.x, ret.z, 24.0);
          walkTeamTo(sim, ret.x, ret.z, 2600, 8.5);
        }
      }
      expect(rt.getState().sideJobs[mission.sideJob.id]?.status, `${mission.id} side job completed`).toBe('completed');
      expect(rt.getFlag('side:paid-now'), mission.id + ' delivered its aid').toBe(true);
    }

    // Play primary objectives to victory
    if (mission.id === 'ironbloom-01') {
      const b3 = resolveCampaignCellWorldCenter(map, 'B3')!;
      const e2 = resolveCampaignCellWorldCenter(map, 'E2')!;
      const d4 = resolveCampaignCellWorldCenter(map, 'D4')!;
      const b1 = resolveCampaignCellWorldCenter(map, 'B1')!;
      walkTeamTo(sim, b3.x, b3.z, 2200, 8.0);
      walkTeamTo(sim, e2.x, e2.z, 2200, 7.5);
      clearEnemiesNear(sim, e2.x, e2.z, 8.0);
      for (let t = 0; t < 20; t++) sim.step(SIM_DT);
      walkTeamTo(sim, d4.x, d4.z, 2400, 9.0);
      for (let t = 0; t < 20; t++) sim.step(SIM_DT);
      walkTeamTo(sim, b1.x, b1.z, 2600, 9.0);
    } else {
      if (mission.id === 'glassbone-01') {
        const mirror = map.campaign.cells.B5.worldCenter;
        walkTeamTo(sim, mirror.x, mirror.z, 2400, 7.5);
        expect(rt.getFlag('gb:mirror')).toBe(true);
      }
      for (let pass = 0; pass < 6 && rt.getState().outcome === 'running'; pass++) {
        const st = rt.getState();
        let progressed = false;
        for (const def of rt.definition.objectives) {
          if (st.objectives[def.id]?.status !== 'active') continue;
          if (runPilot({ sim, map, def, build: (type) => placeBuildingWithRealFunds(sim, type).ok })) {
            for (let step = 0; step < 40 && rt.getState().objectives[def.id]?.status === 'active'; step++)
              sim.step(SIM_DT);
            progressed = true;
            continue;
          }
          if (def.kind === 'research') {
            const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard' && b.hp > 0)!;
            for (const type of ['extractor', 'factory', ...(commandId === 'chitin' ? ['droidbay'] : [])]) {
              const placed = placeBuildingWithRealFunds(sim, type);
              expect(placed.ok, mission.id + ' ' + placed.reason).toBe(true);
              if (type === 'extractor') {
                const pickup = map.campaign.cells[def.targetCoords!.at(-1)!].worldCenter;
                walkTeamTo(sim, pickup.x, pickup.z, 2600, 8);
                expect(rt.getFlag('workshop:kit'), mission.id).toBe(true);
              }
            }
            for (let i = 0; i < 3600 && !sim.upgradeYard(0, yard.id); i++) sim.step(SIM_DT);
            for (let i = 0; i < 1200 && (yard.yardTier ?? 1) < 2; i++) sim.step(SIM_DT);
            expect(yard.yardTier).toBe(2);
            const research = mission.chapterPlans.research[0];
            for (let i = 0; i < 3600 && !sim.queueResearch(0, research); i++) sim.step(SIM_DT);
            for (let i = 0; i < 1200 && !sim.teams[0].research.has(research); i++) sim.step(SIM_DT);
            expect(sim.teams[0].research.has(research), mission.id).toBe(true);
            sim.step(SIM_DT);
            progressed = true;
            continue;
          }
          if (def.kind === 'build') {
            const plan = REQUIRED_BUILD_PLAN[def.id] ?? ['power', 'refinery'];
            for (const bType of plan) {
              const placed = placeBuildingWithRealFunds(sim, bType);
              expect(placed.ok, `${mission.id} ${def.id} place ${bType}: ${placed.reason}`).toBe(true);
            }
            if (mission.id === 'aurelia-07') {
              const tower = sim.buildings.find((b) => b.team === 0 && b.type === 'wonder')!;
              for (const c of ['A2', 'C4'] as const) {
                const p = map.campaign.cells[c].worldCenter;
                walkTeamTo(sim, p.x, p.z, 2400, 8);
                for (let t = 0; t < 20; t++) sim.step(SIM_DT);
                expect(rt.getFlag('spire:shipment:' + c)).toBe(true);
                expect(sim.strategy.advanceWonder?.(0, tower.id)).toBeTruthy();
              }
            }
            for (let t = 0; t < 10; t++) sim.step(SIM_DT);
            progressed = true;
            continue;
          }
          if (def.kind === 'defend') {
            // Split the detachment. A single squad visiting one pin no longer holds a district.
            if (rt.getState().outcome !== 'running') break;
            const watch = WATCHES[mission.id];
            const posts = watch.posts.slice(0, watch.needed);
            for (const coord of posts) {
              const p = map.campaign.cells[coord].worldCenter;
              clearEnemiesNear(sim, p.x, p.z);
            }
            for (
              let tick = 0;
              tick < (watch.seconds + 260) * 20 && rt.getState().objectives[def.id].status === 'active';
              tick++
            ) {
              if (tick % 100 === 0) {
                const units = sim.units.filter(
                  (u) =>
                    u.team === 0 &&
                    u.hp > 0 &&
                    !u.dead &&
                    !UNITS[u.type]?.flying &&
                    u.type !== 'harvester' &&
                    u.type !== 'salvager'
                );
                if (units.length < posts.length * 3 + 2) {
                  sim.queueProduction(0, 'droid', 'droid');
                  if (mission.id === 'chitin-07') sim.queueProduction(0, 'vehicle', 'tank');
                }
                for (const [i, coord] of posts.entries()) {
                  const p = map.campaign.cells[coord].worldCenter;
                  const ids = units
                    .filter((u, n) => n % posts.length === i && Math.hypot(u.x - p.x, u.z - p.z) > 10)
                    .map((u) => u.id);
                  if (ids.length) sim.issueMove(ids, p.x, p.z, { attackMove: !rt.getFlag('guard:' + coord) });
                }
              }
              sim.step(SIM_DT);
            }
            expect(rt.getState().counters['hold_ms:' + def.id] ?? 0, mission.id).toBeGreaterThanOrEqual(
              watch.seconds * 1000
            );
          } else
            for (const coord of def.targetCoords ?? []) {
              if (rt.getState().outcome !== 'running') break;
              const pos = resolveCampaignCellWorldCenter(map, coord);
              if (!pos) continue;
              walkTeamTo(sim, pos.x, pos.z, 2600, 9.5);
              if (def.kind === 'clear') clearEnemiesNear(sim, pos.x, pos.z, 16);
              for (
                let t = 0;
                t < 200 &&
                rt.getState().objectives[def.id]?.status === 'active' &&
                !rt.getFlag('obj:' + def.id + ':coord:' + coord);
                t++
              )
                sim.step(SIM_DT);
              for (let t = 0; t < 10; t++) sim.step(SIM_DT);
            }
          progressed = true;
        }
        if (!progressed) break;
      }
    }

    expect(rt.getState().outcome, `${mission.id} outcome`).toBe('victory');
    expect(sim.gameOver, `${mission.id} gameOver`).toBe(true);

    // Strict sequential profile progression
    const started = startCampaignRun(store, {
      commandId,
      kind: 'mission',
      scenarioId: mission.id,
      runId: `e2e-${mission.id}`,
      difficulty: 'standard',
      timestampIso: '2026-12-14T12:01:00Z',
    });
    store = recordMissionVictory(started.store, {
      missionId: mission.id,
      commandId,
      difficulty: 'standard',
      durationSec: Math.max(1, Math.round(sim.time)),
      timestampIso: '2026-12-14T12:05:00Z',
    }).store;

    // Walkable home visits after chapters 1, 4, and 7
    const visit = visitsByAfterMissionId.get(mission.id);
    if (visit) {
      const homeMap = loadCampaignMap(homeMapForVisit(visit.id), { seed: 42000 + mission.index, strict: true });
      const homeDef = buildLiveHomeVisitScenarioDef(commandId, visit.id, homeMap);
      const hSim = new Simulation(homeMap as unknown as ConstructorParameters<typeof Simulation>[0], {
        playerFaction: commandId,
        aiFaction: 'aurelia',
        difficulty: 'normal',
        seed: 42000 + mission.index,
        localTeam: 0,
        enableAI: false,
        campaignScenario: homeDef,
      });
      const hall = homeMap.props.find((p) => p.type === 'campaign_home_' + commandId)!;
      expect(hSim.fog.isWorldExplored(hall.x, hall.z), visit.id + ' home square visible').toBe(true);
      expect(hSim.fog.isExplored(0, 0), visit.id + ' outside district').toBe(false);
      expect(countSkirmishClutter(homeMap), `${visit.id} clutter`).toBe(0);
      expect(countInPlayCampaignProps(homeMap), `${visit.id} 3D compound props`).toBeGreaterThanOrEqual(35);
      expect(isCampaignDetachmentSelectionMode(hSim), `${visit.id} detachment mode`).toBe(true);
      expect(
        collectCampaignWorldMarkers(hSim.campaignRuntime!, homeMap).length,
        `${visit.id} markers`
      ).toBeGreaterThanOrEqual(1);
      expect(hSim.units.filter((u) => u.team !== 0).length, `${visit.id} peaceful`).toBe(0);

      for (const hCoord of homeDef.objectives[0].targetCoords ?? []) {
        if (hSim.campaignRuntime!.getState().outcome !== 'running') break;
        const hPos = resolveCampaignCellWorldCenter(homeMap, hCoord)!;
        walkTeamTo(hSim, hPos.x, hPos.z, 1800, 8.0);
        for (let t = 0; t < 18 && hSim.campaignRuntime!.getState().outcome === 'running'; t++) {
          hSim.step(SIM_DT);
        }
      }
      const outing = getHomeOutingSpec(visit.id)!;
      const chosenFavorId = outing.choices[0].id;
      const runtime = hSim.campaignRuntime!;
      expect(runtime.getFlag('home:outing_ready'), visit.id).toBe(true);
      expect(runtime.getState().outcome, visit.id + ' waits for the decision even at the departure bay').toBe(
        'running'
      );
      expect(runtime.getFlag('home:selected_choice_id')).toBe('');
      runtime.setFlag('home:selected_choice_id', chosenFavorId);
      runtime.setFlag('home:depart_requested', true);
      for (let step = 0; step < 18 && !hSim.gameOver; step++) hSim.step(SIM_DT);
      expect(runtime.getState().outcome, `${visit.id} outcome`).toBe('victory');
      expect(hSim.gameOver, `${visit.id} gameOver`).toBe(true);

      const homeSession = openHomeSessionFromStore(store, commandId, visit.id);
      const leadId = homeSession.getUnits()[0]?.id ?? 1;
      homeSession.moveUnitToZone(leadId, 'job_accept_spot');
      homeSession.acceptOuting(leadId);
      homeSession.stageOutingOutcome(chosenFavorId);
      store = homeSession.returnAndCommitOuting(store, '2026-12-14T12:10:00Z').store;
      expect(store.commands[commandId].homeVisitRecords[visit.id].choiceId, `${visit.id} real favor choice`).toBe(
        chosenFavorId
      );
    }
  }

  // Day-12 Finale ("The Fracture & The Last Lift") on bespoke 55x50 Pentad Joint Yard
  const jointYardMap = loadLastLiftCampaignMap(commandId, { seed: 49900 });
  expect(jointYardMap.campaign.spec.id).toBe('last-lift');
  expect(countInPlayCampaignProps(jointYardMap), `${commandId} Joint Yard 3D props`).toBeGreaterThanOrEqual(50);
  const endDef = buildLiveEndingScenarioDef(commandId, jointYardMap);
  const eSim = new Simulation(jointYardMap as unknown as ConstructorParameters<typeof Simulation>[0], {
    playerFaction: commandId,
    aiFaction: 'aurelia',
    difficulty: 'normal',
    seed: 49900,
    localTeam: 0,
    enableAI: false,
    campaignScenario: endDef,
  });
  expect(isCampaignDetachmentSelectionMode(eSim), `${commandId} ending detachment mode`).toBe(true);
  expect(eSim.units.filter((u) => u.team !== 0).length, `${commandId} Joint Yard 0 enemies`).toBe(0);
  expect(
    collectCampaignWorldMarkers(eSim.campaignRuntime!, jointYardMap).length,
    `${commandId} ending markers`
  ).toBeGreaterThanOrEqual(1);

  // Step 1: Reach White Line [C3] — carrier must hold indefinitely (`autoDockAllowed: false`)
  const [whiteLineCoord, latheCoord] = endDef.objectives[0].targetCoords!;
  const whitePos = resolveCampaignCellWorldCenter(jointYardMap, whiteLineCoord)!;
  const carrierId = eSim.campaignRuntime!.getFlag('ending:carrier_id');
  const escort = eSim.units.find((u) => u.team === 0 && u.id !== carrierId)!;
  eSim.issueMove([escort.id], whitePos.x, whitePos.z);
  for (let t = 0; t < 1800 && Math.hypot(escort.x - whitePos.x, escort.z - whitePos.z) > 8; t++) eSim.step(SIM_DT);
  expect(Math.hypot(escort.x - whitePos.x, escort.z - whitePos.z)).toBeLessThanOrEqual(8);
  expect(eSim.campaignRuntime!.getFlag('ending:at_white_line')).toBe(false);
  expect(typeof carrierId).toBe('number');
  const deliverCore = (pos: { x: number; z: number }) => {
    const carrier = eSim.units.find((u) => u.id === carrierId)!;
    eSim.issueMove([carrier.id], pos.x, pos.z);
    for (let t = 0; t < 1800 && Math.hypot(carrier.x - pos.x, carrier.z - pos.z) > 8 && !eSim.gameOver; t++)
      eSim.step(SIM_DT);
  };
  deliverCore(whitePos);
  for (let t = 0; t < 25; t++) eSim.step(SIM_DT);
  expect(eSim.campaignRuntime!.getState().flags['ending:at_white_line'], `${commandId} white-line hold`).toBe(true);
  expect(eSim.campaignRuntime!.getState().outcome, `${commandId} never auto-docks at white line`).toBe('running');

  // Step 2: Issue explicit return order across the white line onto Lathe [C2]
  const lathePos = resolveCampaignCellWorldCenter(jointYardMap, latheCoord)!;
  deliverCore(lathePos);
  for (let t = 0; t < 15 && eSim.campaignRuntime!.getState().outcome === 'running'; t++) {
    eSim.step(SIM_DT);
  }
  expect(eSim.campaignRuntime!.getState().outcome, `${commandId} ending outcome`).toBe('victory');
  expect(eSim.gameOver, `${commandId} ending gameOver`).toBe(true);

  const optionId = CAMPAIGN_CATALOG.ending.roadChoices[commandId].options[0].id;
  store = recordLastFreightCard(store, {
    commandId,
    optionId,
    timestampIso: '2026-12-14T12:30:00Z',
  }).store;
  expect(store.commands[commandId].endingCompleted, `${commandId} endingCompleted`).toBe(true);
}

describe('Campaign full end-to-end live simulation (all 65 scenarios)', () => {
  for (const commandId of CAMPAIGN_CATALOG.commandOrder) {
    it(`completes all 9 missions, 3 home visits, side jobs, and Day-12 ending for ${commandId}`, () => {
      playCommandEndToEnd(commandId);
    }, 30_000);
  }

  it('restores live Simulation world units & buildings on defeat retryFromCheckpoint', () => {
    const m = CAMPAIGN_CATALOG.commands.ironbloom.missions[0];
    const map = loadAuthoredCampaignMissionMap(m.id, { seed: 40100 });
    const sim = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
      playerFaction: 'ironbloom',
      aiFaction: 'aurelia',
      difficulty: 'normal',
      seed: 40100,
      localTeam: 0,
      enableAI: false,
      campaignScenario: buildLiveCampaignScenarioDef(m, map),
    });
    const rt = sim.campaignRuntime!;
    const b3 = resolveCampaignCellWorldCenter(map, 'B3')!;
    walkTeamTo(sim, b3.x, b3.z, 1800, 8.5);
    expect(rt.getState().flags['ib01:may_found']).toBe(true);
    const aliveAtCheckpoint = sim.units.filter((u) => u.team === 0 && !u.dead && u.hp > 0).length;
    expect(aliveAtCheckpoint).toBeGreaterThanOrEqual(4);

    // Trigger total detachment wipe -> defeat
    for (const u of sim.units) {
      if (u.team === 0) {
        u.hp = 0;
        u.dead = true;
      }
    }
    for (let t = 0; t < 20; t++) sim.step(SIM_DT);
    expect(rt.getState().outcome).toBe('defeat');
    expect(sim.gameOver).toBe(true);

    // Retry from checkpoint must restore the live detachment and stay running
    expect(rt.retryFromCheckpoint(undefined, sim as unknown as Parameters<typeof rt.retryFromCheckpoint>[1])).toBe(
      true
    );
    for (let t = 0; t < 30; t++) sim.step(SIM_DT);
    expect(rt.getState().outcome).toBe('running');
    expect(sim.gameOver).toBe(false);
    expect(sim.units.filter((u) => u.team === 0 && !u.dead && u.hp > 0).length).toBe(aliveAtCheckpoint);
  });

  it('allows Sovereign Spire Wonder placement & Stage 1->3 upgrades in aurelia-07 without skirmish Ascendance victory', () => {
    const m = CAMPAIGN_CATALOG.commands.aurelia.missions[6]; // aurelia-07
    const map = loadAuthoredCampaignMissionMap(m.id, { seed: 40700 });
    const sim = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
      playerFaction: 'aurelia',
      aiFaction: 'rustborn',
      difficulty: 'normal',
      seed: 40700,
      localTeam: 0,
      enableAI: true,
      campaignScenario: buildLiveCampaignScenarioDef(m, map),
    });
    attachCampaignChapterRoster(
      sim,
      createCampaignChapterRosterFromPlans('aurelia', 7, m.chapterPlans, { detachmentOnly: false })
    );

    const placed = placeBuildingWithRealFunds(sim, 'wonder');
    expect(placed.ok, placed.reason ?? 'wonder placed').toBe(true);
    const wonder = sim.buildings.find((b) => b.team === 0 && b.type === 'wonder')!;
    expect(wonder).toBeTruthy();

    sim.teams[0].credits = 20_000;
    sim.teams[0].alloy = 10_000;
    expect(Boolean(sim.strategy.advanceWonder?.(0, wonder.id))).toBe(true);
    expect(wonder.wonderStage).toBe(2);
    expect(Boolean(sim.strategy.advanceWonder?.(0, wonder.id))).toBe(true);
    expect(wonder.wonderStage).toBe(3);
    sim.step(SIM_DT);
    expect(sim.strategy.wonderVictory?.active).toBe(false);

    // Verify save/restore preserves Wonder objective completion
    const snap = sim.serializeState();
    const sim2 = new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
      playerFaction: 'aurelia',
      aiFaction: 'rustborn',
      difficulty: 'normal',
      seed: 40700,
      localTeam: 0,
      enableAI: false,
      campaignScenario: buildLiveCampaignScenarioDef(m, map),
    });
    expect(sim2.restoreState(snap)).toBe(true);
    expect(sim2.campaignRuntime!.getState().objectives['aurelia-07:build-sovereign-spire']?.status).toBe('completed');
  });
});
