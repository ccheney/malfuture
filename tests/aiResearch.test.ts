import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AI_DIFFICULTIES, resolveResearchDef, SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';

const processing = ['upg_harv_boost', 'upg_crystal_cracking', 'upg_scrap_smelting'];
const field = ['upg_armor_hp', 'upg_voltaic_ammo', 'upg_sat_optics', 'upg_ai_telemetry'];

function establishedBase() {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, aiFaction: 'ironbloom', enableAI: false });
  const ts = sim.teams[1];
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  for (const type of ['power', 'power', 'power', 'refinery', 'extractor', 'factory', 'droidbay', 'radar', 'tech']) {
    assert.ok(placeNearSpawn(sim, 1, type), type);
  }
  const buildings = sim.buildings.filter((b) => b.team === 1);
  const yard = buildings.find((b) => b.type === 'yard')!;
  for (const type of ['harvester', 'salvager', 'tank', 'tank', 'tank', 'tank']) {
    assert.ok(sim.spawnUnit(1, type, yard.x + 9, yard.z));
  }
  const units = sim.units.filter((u) => u.team === 1);
  const choose = () => solver.chooseNextResearch(ts, buildings, units);
  return { sim, ts, solver, units, choose };
}

test('Hard pays for harvesting, processing and army buffs and applies them to the existing force', () => {
  const { sim, ts, units, choose } = establishedBase();
  const tank = units.find((u) => u.type === 'tank')!;
  const crawler = units.find((u) => u.type === 'salvager')!;
  const hp = tank.maxHp;
  const sight = tank.sight;
  const cargo = crawler.cargoCapacity!;
  const planned = [...processing, ...field];
  for (let i = 0; i < planned.length; i++) {
    ts.credits = 1750;
    ts.alloy = 600;
    const id = choose();
    assert.ok(id && (i < processing.length ? processing : field).includes(id), 'expected a useful buff, saw ' + id);
    const def = resolveResearchDef(id, ts.faction)!;
    assert.ok(sim.queueResearch(1, id));
    assert.equal(ts.credits, 1750 - def.cost);
    assert.equal(ts.alloy, 600 - (def.alloyCost || 0));
    assert.equal(choose(), null, 'only one project at a time');
    for (let tick = 0; tick < 120 / SIM_DT && !ts.research.has(id); tick++) sim._updateProduction(SIM_DT);
    assert.ok(ts.research.has(id));
  }
  assert.deepEqual(ts.research, new Set(planned));
  assert.equal(crawler.cargoCapacity, cargo + 15);
  assert.ok(Math.abs(tank.maxHp - hp * 1.2) <= 1);
  assert.equal(tank.sight, sight + 4);
});

test('a short research reserve prevents cheap distractions and expires when smelting stops', () => {
  const { sim, ts, solver, choose } = establishedBase();
  for (const id of processing) ts.research.add(id);
  Object.assign(ts, { credits: 840, alloy: 270, vtxProcessRate: 10, alloyIncome: 4 });
  assert.ok(sim.canQueueResearch(1, 'upg_sensors'));
  assert.equal(choose(), null);
  assert.deepEqual(solver._savingForResearch, { id: 'upg_armor_hp', credits: 950, alloy: 290 });
  ts.alloyIncome = 0;
  assert.ok(choose(), 'do not wait for alloy that cannot arrive');
  assert.equal(solver._savingForResearch, null);
  ts.alloyIncome = 4;
  solver._savingForBuilding = { type: 'facility_upgrade', tier: 2, credits: 650, alloy: 190 };
  assert.equal(choose(), null);
  assert.equal(solver._savingForResearch, null);
});

test('a discounted project can use surplus funds while leaving the yard upgrade fully funded', () => {
  const { sim, ts, solver, choose } = establishedBase();
  for (const id of [...processing, 'upg_edict_silent_grid']) ts.research.add(id);
  assert.ok(sim.strategy.activateDirective?.(1, 'silent_grid'));
  solver._savingForYard = { type: 'yard_upgrade', tier: 2, credits: 1000, alloy: 400 };
  ts.credits = 1000 + Math.round(950 * 0.75);
  ts.alloy = 400 + 290;
  const id = choose();
  assert.equal(id, 'upg_armor_hp');
  assert.ok(sim.queueResearch(1, id));
  assert.deepEqual([ts.credits, ts.alloy], [1000, 400]);
});
