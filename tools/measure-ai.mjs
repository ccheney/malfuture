/**
 * bun tools/measure-ai.mjs [--difficulty hard] [--map six_sector_ring] [--seed 31781] [--random] [--idle] [--credits 1000] [--rotate 2] [--chaos]
 * bun tools/measure-ai.mjs --stress --ticks 2400
 *
 * Six-way skirmish at 20 Hz, ending at victory or 40 minutes by default. The optional
 * idle human occupies seat zero. Use --stress only for profiling simultaneous fights.
 */
import { parseArgs } from 'node:util';
import { SeededRNG } from '../src/engine/math.js';
import { AI_DIFFICULTIES, FACTION_ORDER, SIM_DT, SIM_TICK_HZ, STARTING_CREDITS } from '../src/game/config.js';
import { MUTATOR_DEFAULTS } from '../src/game/expansionConfig.js';
import { trackVictoryClocks } from './bench/victoryClocks.mjs';
import { Simulation } from '../src/game/simulation.js';
import { deployBattlefronts, matchConfig } from './bench/scenarios.mjs';

const { values } = parseArgs({
  options: {
    map: { type: 'string', default: 'helios_commons' },
    difficulty: { type: 'string', default: 'brutal' },
    seed: { type: 'string', default: '1337' },
    ticks: { type: 'string', default: String(40 * 60 * SIM_TICK_HZ) },
    random: { type: 'boolean' },
    idle: { type: 'boolean' },
    stress: { type: 'boolean' },
    credits: { type: 'string', default: String(STARTING_CREDITS) },
    rotate: { type: 'string', default: '0' },
    chaos: { type: 'boolean' },
  },
});
const { difficulty, map } = values;
const seed = Number(values.seed);
const ticks = Number(values.ticks);
if (!Object.hasOwn(AI_DIFFICULTIES, difficulty)) throw new Error('Unknown difficulty');
if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new Error('Expected a positive 32-bit seed');
if (!Number.isSafeInteger(ticks) || ticks <= 0) throw new Error('Expected a positive tick count');

const config = matchConfig(6, map, !!values.idle);
config.seed = seed;
config.startingCredits = Number(values.credits);
if (![1000, 1500, 3000, 7500].includes(config.startingCredits)) throw new Error('Use a lobby starting credit option');
const rotation = Number(values.rotate);
if (!Number.isSafeInteger(rotation) || rotation < 0 || (rotation && values.random)) {
  throw new Error('Use a nonnegative faction rotation or --random');
}
config.mutators = {
  ...MUTATOR_DEFAULTS,
  ...(values.chaos ? { caches: 'chaos', disasters: 'chaos' } : {}),
};
// Spectate all-AI games so the elimination of seat zero does not end the match.
config.localTeam = values.idle ? 0 : -1;
const rng = new SeededRNG(seed);
for (const [i, slot] of config.slots.entries()) {
  slot.difficulty = difficulty;
  slot.faction = FACTION_ORDER[values.random ? rng.int(0, FACTION_ORDER.length - 1) : (i + rotation) % FACTION_ORDER.length];
}
const sim = new Simulation(config);
if (sim.teams.length !== 6 || sim.aiControllers.length !== (values.idle ? 5 : 6)) {
  throw new Error('Expected a six-player skirmish');
}
if (sim.teams.some((team) => team.credits !== config.startingCredits) ||
    Object.values(config.mutators).some((v) => v === false || v === 'off') ||
    Object.entries(config.mutators).some(([key, v]) => sim.mutators[key] !== v)) {
  throw new Error('Expected all features and the requested starting balance');
}
if (values.stress) deployBattlefronts(sim);

const homes = sim.teams.map((team) => sim.buildings.find((b) => b.team === team.id && b.type === 'yard'));
const starters = sim.scrapFields.filter((f) => f.isStarter);
if (!starters.length || homes.some((yard) => !yard)) throw new Error('Expected starter scrap and construction yards');
const piles = homes.map((yard) => {
  const distance = (f) => Math.hypot(f.x - yard.x, f.z - yard.z);
  return starters.reduce((a, b) => distance(a) < distance(b) ? a : b);
});
if (new Set(piles).size !== 6) throw new Error('Expected a separate starter pile at each base');

const teams = sim.teams.map(({ id, faction, isHuman }) => ({
  id, faction, isHuman,
  homeScrapMined: 0, firstScrapSec: null, firstArmorSec: null,
  trained: {}, peakWorkers: { harvester: 0, salvager: 0 }, maxTier: {}, researchSec: {}, paidResearchSec: {},
  corePickups: 0, coresDelivered: 0, siteCaptures: 0, peakSites: 0,
  firstPushSec: null, biggestPush: 0, pressureSeconds: 0, firstYardHitSec: null, yardLostSec: null,
}));
const armor = new Set(['tank', 'siege', 'railgun', 'leviathan']);
const seconds = () => Math.round(sim.tick * SIM_DT * 100) / 100;
const clocks = trackVictoryClocks(sim, seconds);

// Free discoveries at guarded vaults also appear in the team's research set.
// Track actual investment separately from the time a bonus becomes active.
const research = sim.queueResearch.bind(sim);
sim.queueResearch = (team, id) => {
  const ordered = research(team, id);
  if (ordered) teams[team].paidResearchSec[id] = seconds();
  return ordered;
};
for (const [method, counter] of [['tryPickup', 'corePickups'], ['trySocket', 'coresDelivered']]) {
  const transfer = sim.relics[method].bind(sim.relics);
  sim.relics[method] = (unit, target) => {
    const core = transfer(unit, target);
    if (core) teams[unit.team][counter]++;
    return core;
  };
}

// Count units as they leave their trainers. A generic spawn hook would also count
// garrison exits, airlift passengers, cache rewards and decoys as new production.
const produce = sim._updateProduction.bind(sim);
sim._updateProduction = (dt) => {
  const first = sim.units.length;
  produce(dt);
  for (let i = first; i < sim.units.length; i++) {
    const { team, type } = sim.units[i];
    const tr = teams[team];
    tr.trained[type] = (tr.trained[type] ?? 0) + 1;
    if (armor.has(type)) tr.firstArmorSec ??= seconds();
  }
};

// After a base falls someone else can strip the deposit. Only credit the original owner.
const gather = sim._updateSalvager.bind(sim);
sim._updateSalvager = (unit, dt) => {
  const pile = piles[unit.team];
  const before = pile.amount;
  gather(unit, dt);
  if (pile.amount < before) {
    const tr = teams[unit.team];
    tr.homeScrapMined += before - pile.amount;
    tr.firstScrapSec ??= seconds();
  }
};

const damage = sim.damageBuilding.bind(sim);
sim.damageBuilding = (building, amount, attacker, meta) => {
  const hp = building?.hp;
  const result = damage(building, amount, attacker, meta);
  if (building?.type === 'wonder' && building.hp < hp) clocks.recordDamage(building, attacker, hp);
  if (building?.type === 'yard' && building.hp < hp && teams[attacker?.team] && attacker.team !== building.team) {
    teams[attacker.team].firstYardHitSec ??= seconds();
  }
  return result;
};

const timing = [];
const checkpoints = [];
let peakUnits = sim.units.length;
let peakProjectiles = 0;
let contestedSiteSeconds = 0;
const sites = sim.worldMechanics.sacredSites;
const previousOwners = sites.map((site) => site.owner);
function observeSecond() {
  const visitors = teams.map(() => new Uint16Array(teams.length));
  const workers = teams.map(() => ({ harvester: 0, salvager: 0 }));
  const nearby = sites.map(() => new Set());
  for (const u of sim.units) {
    if (u.hp <= 0 || u.isDecoy || u.garrisonedIn != null || !teams[u.team]) continue;
    if (u.type === 'harvester' || u.type === 'salvager') workers[u.team][u.type]++;
    if (!u.weapon || u.weapon.airOnly) continue;
    for (const [i, site] of sites.entries()) {
      if (Math.hypot(u.x - site.x, u.z - site.z) <= 16) nearby[i].add(u.team);
    }
    for (const yard of homes) {
      if (yard.hp > 0 && yard.team !== u.team && Math.hypot(u.x - yard.x, u.z - yard.z) <= 40) {
        visitors[u.team][yard.team]++;
      }
    }
  }
  const held = teams.map(() => 0);
  for (const [i, site] of sites.entries()) {
    if (teams[site.owner]) {
      held[site.owner]++;
      if (previousOwners[i] !== site.owner) teams[site.owner].siteCaptures++;
    }
    previousOwners[i] = site.owner;
    if (nearby[i].size >= 2) contestedSiteSeconds++;
  }
  for (const b of sim.buildings) {
    if (b.hp <= 0 || b.buildProgress < 1 || !['yard', 'refinery', 'extractor', 'silo', 'alloysilo'].includes(b.type)) continue;
    const tiers = teams[b.team].maxTier;
    tiers[b.type] = Math.max(tiers[b.type] ?? 0, b.yardTier || 1);
  }
  for (const tr of teams) {
    tr.peakSites = Math.max(tr.peakSites, held[tr.id]);
    for (const id of sim.teams[tr.id].research) tr.researchSec[id] ??= seconds();
    for (const role of ['harvester', 'salvager']) {
      tr.peakWorkers[role] = Math.max(tr.peakWorkers[role], workers[tr.id][role]);
    }
    // Count bodies actually present around a live enemy yard, not issued orders.
    const count = Math.max(...visitors[tr.id]);
    tr.biggestPush = Math.max(tr.biggestPush, count);
    if (count >= 5) {
      tr.firstPushSec ??= seconds();
      tr.pressureSeconds++;
    }
  }
}

function report() {
  return teams.map((tr) => {
    const st = sim.stats[tr.id];
    return {
      ...tr, starterLeft: piles[tr.id].amount, kills: st.kills,
      structuresLost: st.buildingsLost, defeated: sim.teams[tr.id].defeated,
      vtxEarned: Math.round(st.earned), alloyEarned: Math.round(st.alloyEarned),
      trained: { ...tr.trained }, peakWorkers: { ...tr.peakWorkers }, maxTier: { ...tr.maxTier },
      researchSec: { ...tr.researchSec }, paidResearchSec: { ...tr.paidResearchSec },
    };
  });
}

while (sim.tick < ticks && !sim.gameOver) {
  const start = performance.now();
  sim.step(SIM_DT);
  timing.push(performance.now() - start);
  clocks.update(sim.tick % SIM_TICK_HZ === 0);
  peakUnits = Math.max(peakUnits, sim.units.length);
  peakProjectiles = Math.max(peakProjectiles, sim.projectiles.length);
  // Losing the local yard can end the game between whole-second observations.
  for (const tr of teams) {
    const yard = homes[tr.id];
    if (yard.hp <= 0 || yard.team !== tr.id) tr.yardLostSec ??= seconds();
  }
  if (sim.tick % SIM_TICK_HZ === 0) observeSecond();
  if (sim.tick % (300 * SIM_TICK_HZ) === 0 && !sim.gameOver && sim.tick < ticks) {
    checkpoints.push({ seconds: seconds(), contestedSiteSeconds, teams: report() });
  }
}

timing.sort((a, b) => a - b);
const percentile = (p) => timing[Math.ceil(timing.length * p) - 1];
const result = {
  map, seed, difficulty, stress: !!values.stress, ticks: sim.tick, seconds: seconds(),
  startingCredits: config.startingCredits, mutators: sim.mutators, clocks: clocks.finish(),
  gameOver: sim.gameOver, winningTeam: sim.winningTeam, victoryReason: sim.victoryReason,
  peakUnits, peakProjectiles, contestedSiteSeconds,
  stepMs: {
    median: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: percentile(1),
    overBudget: timing.filter((v) => v > 1000 * SIM_DT).length,
  },
  teams: report(), checkpoints,
};
process.stdout.write(JSON.stringify(result, null, 2) + '\n', () => process.exit(0));
