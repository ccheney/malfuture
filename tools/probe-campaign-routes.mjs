#!/usr/bin/env bun
/**
 * bun tools/probe-campaign-routes.mjs [mission-id] [--difficulty=gentle|standard|hard] [--first-fit]
 *
 * Measure how little play can satisfy each live mission. Use only ordinary movement
 * and paid building orders. No scripted victories, enemy deletion, gifts or teleporting.
 * This is a pacing diagnostic. A win is not proof that the mission's story played.
 */
import { parseArgs } from 'node:util';
import { runPilot } from './campaign/runPilot.js';
import { WATCHES } from '../src/game/campaign/runtime/fieldRules.js';
import { MAP_SIZE, clamp } from '../src/engine/math.js';
import { CAMPAIGN_CATALOG } from '../src/game/campaign/catalog.js';
import {
  attachCampaignChapterRoster,
  createCampaignChapterRosterFromPlans,
} from '../src/game/campaign/chapterRoster.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import {
  buildLiveCampaignScenarioDef,
  collectCampaignWorldMarkers,
} from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { BUILDINGS, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: { difficulty: { type: 'string', default: 'standard' }, 'first-fit': { type: 'boolean' } },
  allowPositionals: true,
});
const { difficulty } = values;
const ai = { gentle: 'easy', standard: 'normal', hard: 'hard' };
if (!Object.hasOwn(ai, difficulty) || positionals.length > 1)
  throw new Error('Expected one optional mission ID and --difficulty=gentle, standard or hard');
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

// Match the command desk's deterministic seed for this difficulty.
function launchSeed(mission) {
  let h = 2166136261;
  for (const ch of [mission.commandId, mission.id, difficulty].join(':'))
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
  const finish = (site) => {
    waitUntil(sim, 1200, () => site.hp <= 0 || (site.buildProgress ?? 1) >= 1);
    return site.hp > 0 && (site.buildProgress ?? 1) >= 1;
  };
  const engine = sim.campaignRuntime;
  if (!values['first-fit'] && engine.scenarioId.endsWith('-02')) {
    const marker = collectCampaignWorldMarkers(engine, sim.map).find(
      (m) => m.id === 'ch2:' + engine.scenarioId + ':' + type
    );
    if (!marker) throw new Error(engine.scenarioId + ' has no site for ' + type);
    const site = sim.placeBuilding(0, type, engine.getFlag('construction:tx'), engine.getFlag('construction:tz'));
    if (!site || site.x !== marker.x || site.z !== marker.z) throw new Error('Cannot build at ' + marker.id);
    return finish(site);
  }
  for (let r = 2; r <= 24; r++)
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const tx = clamp(yard.tx + dx, 2, MAP_SIZE - (def.w || 3) - 2);
        const tz = clamp(yard.tz + dz, 2, MAP_SIZE - (def.h || 3) - 2);
        if (sim.getPlacementFailureReason(0, type, tx, tz) !== null) continue;
        const site = sim.placeBuilding(0, type, tx, tz);
        if (!site) continue;
        return finish(site);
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
    difficulty: ai[difficulty],
    localTeam: 0,
    enableAI: true,
    campaignScenario: { ...scenario, difficulty },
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
      const near = (u) => Math.hypot(u.x - x, u.z - z) <= (buses ? 11 : 8);
      const cargo = alive.find((u) => u.id === engine.getFlag('cargo:unit'));
      if (
        !alive.length ||
        (buses ? alive.every(near) : cargo && !mission.id.endsWith('-09') ? near(cargo) : alive.some(near))
      )
        break;
      if (cargo && i % 100 === 99 && !near(cargo)) sim.issueMove(cargo.id, x, z);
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
    if (mission.id === 'glassbone-01') {
      march('B5');
      waitUntil(sim, 100, () => engine.getFlag('gb:mirror'));
    }
    for (let pass = 0; pass < 6 && !sim.gameOver; pass++) {
      const state = engine.getState();
      for (const def of engine.definition.objectives) {
        if (sim.gameOver || state.objectives[def.id]?.status !== 'active') continue;
        if (runPilot({ sim, map, def, build: (type) => build(sim, type) })) {
          waitUntil(sim, 40, () => engine.getState().objectives[def.id]?.status !== 'active');
          continue;
        }
        if (def.kind === 'research') {
          const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard' && b.hp > 0);
          if (!yard) break;
          for (const type of ['extractor', 'power', 'factory', 'droidbay']) {
            if (type === 'droidbay' && mission.commandId !== 'chitin') continue;
            if (!sim.buildings.some((b) => b.team === 0 && b.hp > 0 && b.type === type)) build(sim, type);
            if (type === 'extractor' && !engine.getFlag('workshop:kit')) march(def.targetCoords.at(-1));
          }
          waitUntil(sim, 2400, () => yard.yardTier >= 2 || sim.upgradeYard(0, yard.id));
          waitUntil(sim, 1200, () => yard.yardTier >= 2);
          const tech = mission.chapterPlans.research[0];
          waitUntil(sim, 2400, () => sim.teams[0].research.has(tech) || sim.queueResearch(0, tech));
          waitUntil(sim, 1200, () => sim.teams[0].research.has(tech));
          if (!sim.teams[0].research.has(tech)) break;
          continue;
        }
        if (def.kind === 'build') {
          for (const type of buildOrders(mission.index, def.id)) if (!build(sim, type)) break;
          if (mission.id === 'aurelia-07') {
            const tower = sim.buildings.find((b) => b.team === 0 && b.type === 'wonder');
            for (const c of ['A2', 'C4']) {
              march(c);
              waitUntil(sim, 50, () => engine.getFlag('spire:shipment:' + c));
              if (tower) sim.strategy.advanceWonder(0, tower.id);
            }
          }
          waitUntil(sim, 10, () => false);
          continue;
        }
        if (def.kind === 'defend') {
          const plan = WATCHES[mission.id];
          const posts = plan.posts.slice(0, plan.needed);
          for (
            let t = 0;
            t < (plan.seconds + 120) * 20 && !sim.gameOver && engine.getState().objectives[def.id]?.status === 'active';
            t++
          ) {
            if (t % 100 === 0) {
              const units = squad().filter((u) => !u.flying);
              if (units.length < posts.length * 3 + 2) sim.queueProduction(0, 'droid', 'droid');
              posts.forEach((coord, i) => {
                const { x, z } = map.campaign.cells[coord].worldCenter;
                const ids = units
                  .filter((u, n) => n % posts.length === i && Math.hypot(u.x - x, u.z - z) > 10)
                  .map((u) => u.id);
                if (ids.length) sim.issueMove(ids, x, z);
              });
            }
            sim.step(SIM_DT);
          }
          continue;
        }
        if (mission.id === 'rustborn-02' && squad().length < 6) {
          for (let i = 0; i < 4; i++) sim.queueProduction(0, 'droid', 'droid');
          waitUntil(sim, 800, () => squad().length >= 6);
        }
        if (engine.getFlag('cargo:dropped')) {
          sim.issueMove(
            squad().map((u) => u.id),
            engine.getFlag('cargo:x'),
            engine.getFlag('cargo:z')
          );
          waitUntil(sim, 1800, () => !engine.getFlag('cargo:dropped'));
        }
        for (const coord of def.targetCoords ?? []) {
          if (engine.getFlag('obj:' + def.id + ':coord:' + coord) && def.kind !== 'clear') continue;
          if (sim.gameOver) break;
          march(coord);
          const carrier = engine.getFlag('cargo:unit');
          if (carrier && ['escort', 'relay_handoff', 'deliver'].includes(def.kind)) {
            const p = map.campaign.cells[coord].worldCenter;
            sim.issueMove(carrier, p.x, p.z);
          }
          waitUntil(
            sim,
            500,
            () =>
              engine.getFlag('obj:' + def.id + ':coord:' + coord) ||
              engine.getState().objectives[def.id]?.status !== 'active'
          );
        }
      }
    }
  }
  const state = engine.getState();
  const pending = Object.values(state.objectives).filter((x) => x.status === 'active').length;
  return { id: mission.id, seed, difficulty, outcome: state.outcome, seconds: Math.round(sim.time), pending };
}
const [filter] = positionals;
const missions = CAMPAIGN_CATALOG.commandOrder
  .flatMap((c) => CAMPAIGN_CATALOG.commands[c].missions)
  .filter((m) => !filter || m.id === filter);
if (!missions.length) throw new Error('No such mission: ' + filter);
const results = missions.map(probe);
await Bun.write(Bun.stdout, results.map((result) => JSON.stringify(result)).join('\n') + '\n');
// The browser simulation can leave handles open under Bun. The output is fully flushed here.
process.exit(results.some((result) => result.outcome !== 'victory') ? 1 : 0);
