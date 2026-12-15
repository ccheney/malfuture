#!/usr/bin/env bun
/**
 * bun tools/probe-campaign-routes.mjs [mission-id]
 *
 * Measure how little play can satisfy each live mission. Use only ordinary movement
 * and paid building orders. No scripted victories, enemy deletion, gifts or teleporting.
 * This is a pacing diagnostic. A win is not proof that the mission's story played.
 */
import { MAP_SIZE, clamp } from '../src/engine/math.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef } from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { BUILDINGS, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

const rivals = {
  ironbloom: 'aurelia',
  glassbone: 'chitin',
  chitin: 'glassbone',
  aurelia: 'rustborn',
  rustborn: 'aurelia',
};
const construction = {
  'ironbloom-07:power-halls': ['relay_pylon', 'relay_pylon'],
  'chitin-07:establish-twin-nests': ['refinery'],
  'rustborn-07:claim-middle-island': ['refinery'],
  'aurelia-06:launch-starshields': ['launchpad'],
  'aurelia-07:build-sovereign-spire': ['wonder'],
  'rustborn-08:barricade-cheap-lane': ['wall', 'wall', 'wall'],
};
function buildOrders(chapter, objective) {
  if (construction[objective]) return construction[objective];
  if (chapter === 2) return ['power', 'refinery', 'droidbay'];
  if (chapter === 4) return ['radar'];
  if (chapter === 5) return ['tech'];
  return ['power', 'refinery'];
}

// Match the command desk's deterministic standard-difficulty seed.
function launchSeed(mission) {
  let h = 2166136261;
  for (const ch of [mission.commandId, mission.id, 'standard'].join(':'))
    h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h % 900000) + 10000;
}

function waitUntil(sim, limit, condition) {
  for (let i = 0; i < limit && !sim.gameOver && !condition(); i++) sim.step(SIM_DT);
}

function build(sim, type) {
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard' && b.hp > 0);
  if (!yard) return false;
  const def = BUILDINGS[type];
  waitUntil(sim, 1800, () => sim.teams[0].credits >= def.cost && sim.teams[0].alloy >= (def.alloyCost ?? 0));
  if (sim.gameOver) return false;
  for (let r = 2; r <= 24; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const tx = clamp(yard.tx + dx, 2, MAP_SIZE - (def.w || 3) - 2);
        const tz = clamp(yard.tz + dz, 2, MAP_SIZE - (def.h || 3) - 2);
        if (sim.getPlacementFailureReason(0, type, tx, tz) !== null) continue;
        const site = sim.placeBuilding(0, type, tx, tz);
        if (!site) continue;
        waitUntil(sim, 1200, () => site.hp <= 0 || (site.buildProgress ?? 1) >= 1);
        return site.hp > 0 && (site.buildProgress ?? 1) >= 1;
      }
  return false;
}

function probe(mission) {
  const seed = launchSeed(mission);
  const command = mission.commandId;
  const map = loadAuthoredCampaignMissionMap(mission.id, { seed });
  const scenario = buildLiveCampaignScenarioDef(mission, map);
  const sim = new Simulation(map, {
    seed,
    playerFaction: command,
    aiFaction: rivals[command],
    difficulty: 'normal',
    localTeam: 0,
    enableAI: true,
    campaignScenario: scenario,
  });
  attachCampaignChapterRoster(
    sim,
    createCampaignChapterRosterFromPlans(command, mission.index, mission.chapterPlans, {
      detachmentOnly: !map.campaign.starterBase,
    })
  );
  const engine = sim.campaignRuntime;
  const buses = mission.id === 'ironbloom-01';
  const squad = () =>
    sim.units.filter(
      (u) => u.team === 0 && !u.dead && u.hp > 0 && (buses || !['harvester', 'salvager'].includes(u.type))
    );
  const march = (coord, limit = 2600) => {
    const { x, z } = map.campaign.cells[coord].worldCenter;
    const units = squad();
    const send = () =>
      sim.issueMove(
        units.filter((u) => !u.dead && u.hp > 0).map((u) => u.id),
        x,
        z,
        { attackMove: true }
      );
    if (!units.length) return;
    send();
    for (let i = 0; i < limit && !sim.gameOver; i++) {
      sim.step(SIM_DT);
      const alive = units.filter((u) => !u.dead && u.hp > 0);
      const near = (u) => Math.hypot(u.x - x, u.z - z) <= (buses ? 11 : 9.5);
      if (!alive.length || (buses ? alive.every(near) : alive.some(near))) break;
      if (i > 0 && i % 60 === 0 && alive.every((u) => u.state === 'IDLE')) send();
    }
  };
  sim.step(SIM_DT);
  if (buses) {
    for (const coord of ['B3', 'E2', 'D4', 'B1']) {
      march(coord);
      if (coord === 'E2' || coord === 'D4') waitUntil(sim, 20, () => false);
    }
  } else {
    // The opening guard is vulnerable while placing structures. Move it to the warm house first.
    if (mission.id === 'aurelia-02') {
      const p = map.campaign.cells.B2.worldCenter;
      sim.issueMove(
        squad().map((u) => u.id),
        p.x,
        p.z,
        { attackMove: true }
      );
    }
    for (let pass = 0; pass < 6 && !sim.gameOver; pass++) {
      const state = engine.getState();
      for (const def of engine.definition.objectives) {
        if (sim.gameOver || state.objectives[def.id]?.status !== 'active') continue;
        if (def.kind === 'build') {
          for (const type of buildOrders(mission.index, def.id)) if (!build(sim, type)) break;
          waitUntil(sim, 10, () => false);
          continue;
        }
        for (const coord of def.targetCoords ?? []) {
          if (sim.gameOver) break;
          march(coord);
          if (def.kind === 'defend')
            waitUntil(sim, 280, () => engine.getState().objectives[def.id]?.status !== 'active');
          else waitUntil(sim, 10, () => false);
        }
      }
    }
  }
  const state = engine.getState();
  const pending = Object.values(state.objectives).filter((x) => x.status === 'active').length;
  return { id: mission.id, seed, outcome: state.outcome, seconds: Math.round(sim.time), pending };
}
const filter = process.argv[2];
const missions = CAMPAIGN_CATALOG.commandOrder
  .flatMap((c) => CAMPAIGN_CATALOG.commands[c].missions)
  .filter((m) => !filter || m.id === filter);
if (!missions.length) throw new Error('No such mission: ' + filter);
const results = missions.map(probe);
await Bun.write(Bun.stdout, results.map((result) => JSON.stringify(result)).join('\n') + '\n');
// The browser simulation can leave handles open under Bun. The output is fully flushed here.
process.exit(results.some((result) => result.outcome !== 'victory') ? 1 : 0);
