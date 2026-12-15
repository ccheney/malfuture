/**
 * bun tools/support-balance.mjs [--seeds 2] [--faction chitin] [--filter regroup] [--host] [--air-cover] [--artillery] [--json]
 *
 * Deterministic 20 Hz field trials, using ordinary combat, movement, fog and upkeep.
 * Armies are deployed directly. The neutral lane removes the economy, map control,
 * and the cost of taking a Core out of the vault as explanations for a result.
 * Both teams use the same faction. Swap ends to control for tick order and terrain.
 * The default spectator sees both teams. Use --host to exercise a non-local provider.
 * A battle ends at the loss of one side's last armed unit or the time limit.
 * In the regroup case both sides get 30 seconds to repair before fighting.
 * Those repairs count toward Alloy spent, but the battle clock starts after regrouping.
 *
 * To compare against the armed Leviathan, export src/ from 70e192ad and copy
 * this file into tools/ next to that src/. Run both with the same arguments.
 */
import { parseArgs } from 'node:util';
import { MAP_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { FACTION_ORDER, SIM_DT, SIM_TICK_HZ, UNITS } from '../src/game/config.js';
import { allocateMapTileArrays, buildCoreMapSpatialFields } from '../src/game/map/roadStage.js';
import { createMapObject } from '../src/game/map/terrainSculpting.js';
import { Simulation } from '../src/game/simulation.js';

const { values } = parseArgs({
  options: {
    seeds: { type: 'string', default: '1' },
    faction: { type: 'string' },
    filter: { type: 'string', default: '' },
    host: { type: 'boolean' },
    'air-cover': { type: 'boolean' },
    artillery: { type: 'boolean' },
    json: { type: 'boolean' },
  },
});
const seeds = Number(values.seeds);
if (!Number.isSafeInteger(seeds) || seeds < 1 || seeds > 100) throw new Error('Expected 1 to 100 seeds');
if (values.faction && !FACTION_ORDER.includes(values.faction)) throw new Error('Unknown faction');
const factions = values.faction ? [values.faction] : FACTION_ORDER;
const center = WORLD_SIZE / 2;
const maxSeconds = 120;
const hasRig = !!UNITS.logistics;
const round = (n) => Math.round(n * 1000) / 1000;

function arena(faction, seed) {
  const tiles = allocateMapTileArrays();
  tiles.walkGrid.fill(1);
  tiles.buildGrid.fill(1);
  const corners = new Float32Array((MAP_SIZE + 1) ** 2);
  const map = createMapObject({
    id: 'rustbasin',
    relicSpawns: [],
    seed,
    ...buildCoreMapSpatialFields({
      ...tiles,
      cornerHeights: corners,
      baseCornerHeights: corners.slice(),
      craterDepth: new Float32Array(MAP_SIZE ** 2),
      seepNodes: [],
      salvageNodes: [],
      initialCrystals: [],
      props: [],
      urbanDistricts: [],
      highwayPlan: { tunnels: [], edgePortals: [] },
      spawns: [
        { tx: 22, tz: 22 },
        { tx: MAP_SIZE - 22, tz: MAP_SIZE - 22 },
      ],
    }),
  });
  return new Simulation(map, {
    seed,
    enableAI: false,
    localTeam: values.host ? 0 : -1,
    dayNightEnabled: false,
    weatherEnabled: false,
    mutators: { disasters: 'off', caches: 'off', relicVictory: false, sacredVictory: false, diplomacy: false },
    slots: [1, 2].map((allianceTeam) => ({ faction, allianceTeam, isHuman: true })),
  });
}

// Positions are relative to the center, in the deploying team's frame.
function spawn(sim, team, type, depth, offset) {
  const side = team === 0 ? -1 : 1;
  const unit = sim.spawnUnit(team, type, center + side * depth, center + side * offset, -side * Math.PI / 2);
  if (!unit) throw new Error('Could not deploy ' + type);
  return unit;
}

function deploy(sim, team, size, rigs, commands, columns, gap, spacing) {
  const line = [];
  for (let i = 0; i < size; i++) {
    const depth = gap + spacing * Math.floor(i / columns);
    const offset = (i % columns - (columns - 1) / 2) * spacing;
    line.push(spawn(sim, team, 'tank', depth, offset));
  }
  const rear = gap + spacing * Math.floor((size - 1) / columns);
  for (let i = 0; i < rigs; i++) line.push(spawn(sim, team, 'logistics', rear + 3, (i - (rigs - 1) / 2) * 4));
  for (let i = 0; i < commands; i++) line.push(spawn(sim, team, 'leviathan', rear + 7, i * 4));
  return line;
}

// One unarmed MCV under three tank locks. Hold the back line outside
// return-fire range, including when running the original armed command hull.
function focus(sim, team, rigs, commands) {
  const target = spawn(sim, team, 'mcv', 0, 0);
  sim.issueStop([target.id]);
  const escorts = [];
  for (let i = 0; i < rigs; i++) escorts.push(spawn(sim, team, 'logistics', 5, 3 * i));
  for (let i = 0; i < commands; i++) escorts.push(spawn(sim, team, 'leviathan', 11.5, i ? 1.8 : -1.8));
  sim.setUnitStance(escorts.map((u) => u.id), 'hold');
  const attackers = [-3, 0, 3].map((z) => spawn(sim, 1 - team, 'tank', 10.5, z));
  // Identical pressure on the MCV. The interceptor can only target aircraft.
  if(values['air-cover']) spawn(sim,1-team,'interceptor',4.5,1);
  sim.issueAttack(attackers.map((u) => u.id), target.id);
  return [[target], attackers];
}

// Fund the opposing army with the same VTX and Alloy. Use as many whole
// additional tanks as both resources permit. Leave any change unspent.
function extraTanks(sim, team, rigs, commands) {
  const price = (type, key) => sim.getEffectiveCost(team, UNITS[type][key], 'unit');
  const counts = ['cost', 'alloyCost'].map((key) => {
    const spend = (rigs ? rigs * price('logistics', key) : 0) + commands * price('leviathan', key);
    return Math.floor(spend / price('tank', key));
  });
  return Math.min(...counts);
}

function run(spec, faction, seed, team) {
  const { name, size = 0, rigs = 0, commands = 0, equalBudget = false } = spec;
  const sim = arena(faction, seed);
  const extra = equalBudget ? extraTanks(sim, team, rigs, commands) : 0;
  let lines;
  let repairAlloy = 0;
  let commandShots = 0;
  let droneLosses = 0;
  const killDrone=sim.killRepairDrone.bind(sim);
  sim.killRepairDrone=(d,attacker)=>{
    if(d.ownerUnitId!=null && !d._deadHandled) droneLosses++;
    killDrone(d,attacker);
  };
  const fire = sim._fireWeapon.bind(sim);
  sim._fireWeapon = (attacker, weapon, target) => {
    if (attacker.type === 'leviathan') commandShots++;
    if (attacker.type === 'logistics') throw new Error('Armed logistics unit');
    fire(attacker, weapon, target);
  };
  if (!size) {
    lines = focus(sim, team, rigs, commands);
  } else {
    const formation = [Math.ceil(Math.sqrt(1.5 * size)), 7 + seed % 4, 2.4 + (seed % 3) * 0.2];
    lines = [0, 1].map((side) =>
      side === team
        ? deploy(sim, team, size, rigs, commands, ...formation)
        : deploy(sim, side, size + extra, 0, 0, ...formation)
    );
    // For the second engagement, both sides bring six damaged survivors.
    // The rig or fresh replacement tank joins them during a 30-second regroup.
    if (spec.regroup) {
      for (const line of lines) {
        sim.setUnitStance(line.map((u) => u.id), 'hold');
        for (const unit of line.slice(0, size)) unit.hp *= 0.7;
      }
      for (let i = 0; i < 30 * SIM_TICK_HZ; i++) {
        sim.step(SIM_DT);
        if (sim.projectiles.length) throw new Error('Armies exchanged fire during the regroup');
        repairAlloy += sim.teams[team].alloyDrain * SIM_DT;
      }
      for (const line of lines) sim.setUnitStance(line.map((u) => u.id), 'aggressive');
    }
    lines.forEach((line, side) => {
      sim.issueMove(line.map((u) => u.id), center + (side ? -12 : 12), center, { attackMove: true });
    });
    if (team === 1) lines.reverse();
  }
  const [ours, theirs] = lines.map((line) => line.filter((unit) => !size || unit.weapon));
  const start = sim.tick;
  let peakLocks = 0;
  let peakRate = 0;
  let ourDeaths = 0;
  let theirDeaths = 0;
  let firstLossSec = null;
  const casualties = (line) => line.reduce((n, unit) => n + Number(unit.hp <= 0), 0);
  while (sim.tick - start < maxSeconds * SIM_TICK_HZ) {
    sim.step(SIM_DT);
    if (sim.gameOver) throw new Error('A base was eliminated during a field trial');
    // The repair meter includes ordinary self-repair and excludes income and upkeep.
    repairAlloy += sim.teams[team].alloyDrain * SIM_DT;
    if (!size) {
      const locks = sim.repairDrones.filter((d) => d.beamActive && d.targetId === ours[0].id);
      peakLocks = Math.max(peakLocks, locks.length);
      peakRate = Math.max(peakRate, locks.reduce((sum, d) => sum + d.healRate, 0));
    }
    ourDeaths = casualties(ours);
    theirDeaths = casualties(theirs);
    if (ourDeaths) firstLossSec ??= round((sim.tick - start) * SIM_DT);
    if (ourDeaths === ours.length || theirDeaths === theirs.length) break;
  }
  for (const unit of lines.flat()) {
    if (![unit.x, unit.z, unit.hp].every(Number.isFinite)) throw new Error('Invalid unit state in ' + name);
  }
  if (!Number.isFinite(repairAlloy) || peakLocks > 2 || peakRate > 30) throw new Error('Invalid repair state in ' + name);
  if (commandShots && (!size || hasRig)) throw new Error('Unexpected command fire in ' + name);
  if (!size && (theirDeaths || ourDeaths !== 1 || (rigs && peakLocks !== 2))) {
    throw new Error(`Unexpected focus-fire outcome in ${name} for ${faction} side ${team}, ${peakLocks} locks`);
  }
  return {
    name, faction, seed, team, extra, commandShots,droneLosses,
    seconds: round((sim.tick - start) * SIM_DT),
    firstLossSec, ourDeaths, theirDeaths, repairAlloy: round(repairAlloy), peakLocks, peakRate,
    outcome: ourDeaths === ours.length
      ? (theirDeaths === theirs.length ? 'draw' : 'loss')
      : (theirDeaths === theirs.length ? 'win' : 'timeout'),
  };
}

// Same formation on each side. Count wounded bays once even if a damaged
// drone docks and relaunches with a new ID. Exclude crashes after rig loss.
function flightLosses(faction, seed, striders) {
  const sim = arena(faction, seed);
  const lines = [[], []];
  for (const side of [0, 1]) {
    const line = lines[side];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 7; col++) {
        const type = row === 2 && col < striders ? 'siege' : 'tank';
        line.push(spawn(sim, side, type, 11.6 + row * 2.7, 3.05 * (col - 3) + 0.6 * (row % 2)));
      }
    }
    for (let i = -2; i <= 2; i++) line.push(spawn(sim, side, 'logistics', 20.2, i * 4.25));
    sim.teams[side].alloy = 3700;
    sim.issueMove(line.map((u) => u.id), center + (side ? -12 : 12), center, { attackMove: true });
  }
  const wounded = new Set();
  let destroyed = 0;
  const damage = sim.damageRepairDrone.bind(sim);
  sim.damageRepairDrone = (d, ...args) => {
    const before = d.hp;
    damage(d, ...args);
    if (d.ownerUnitId == null || d.hp >= before) return;
    wounded.add(d.ownerUnitId + '/' + d.slotIndex);
    if (!d.hp) destroyed++;
  };
  while (sim.tick < 60 * SIM_TICK_HZ) {
    sim.step(SIM_DT);
    if (lines.some((line) => !line.some((u) => u.hp > 0 && u.weapon))) break;
  }
  return { faction, seed, striders, wounded: wounded.size, destroyed, seconds: sim.tick / SIM_TICK_HZ };
}

if (values.artillery) {
  const results = [];
  const summary = [0, 3, 5].map((striders) => {
    const rows = [];
    for (const faction of factions) {
      for (let i = 0; i < seeds; i++) rows.push(flightLosses(faction, 1337 + 97 * i, striders));
    }
    results.push(...rows);
    const mean = (key) => round(rows.reduce((sum, row) => sum + row[key], 0) / rows.length);
    return { striders, n: rows.length, wounded: mean('wounded'), destroyed: mean('destroyed'), seconds: mean('seconds') };
  });
  if (values.json) {
    await new Promise((resolve) => process.stdout.write(JSON.stringify({ summary, results }) + '\n', resolve));
  } else console.table(summary);
  process.exit(0);
}

const trials = [
  { name: 'Focus / alone' },
  { name: 'Focus / rig', rigs: 1 },
  { name: 'Focus / two rigs', rigs: 2 },
  { name: 'Focus / command', commands: 1 },
  { name: 'Focus / two commands', commands: 2 },
  { name: 'Focus / both roles', rigs: 1, commands: 1 },
  { name: '6 tanks vs 6', size: 6 },
  { name: '6 + rig vs 6', size: 6, rigs: 1 },
  { name: '6 + rig / budget', size: 6, rigs: 1, equalBudget: true },
  { name: '6 + rig / regroup / budget', size: 6, rigs: 1, equalBudget: true, regroup: true },
  { name: '12 + two rigs / budget', size: 12, rigs: 2, equalBudget: true },
  { name: '12 + command vs 12', size: 12, commands: 1 },
  { name: '12 + command / budget', size: 12, commands: 1, equalBudget: true },
  { name: '24 + command / budget', size: 24, commands: 1, equalBudget: true },
  { name: '40 + command / budget', size: 40, commands: 1, equalBudget: true },
  { name: '60 + command / budget', size: 60, commands: 1, equalBudget: true },
  { name: '40 + command + 6 rigs / budget', size: 40, commands: 1, rigs: 6, equalBudget: true },
].filter((trial) => (!values['air-cover'] || !trial.size) && (!trial.rigs || hasRig) && trial.name.toLowerCase().includes(values.filter.toLowerCase()));
if (!trials.length) throw new Error('No matching trials');

const results = [];
for (const trial of trials) {
  for (const faction of factions) {
    for (let i = 0; i < seeds; i++) {
      for (const side of [0, 1]) results.push(run(trial, faction, 1337 + 97 * i, side));
    }
  }
}

const summary = trials.map(({ name, size }) => {
  const rows = results.filter((r) => r.name === name);
  const mean = (key) => {
    const samples = rows.filter((r) => r[key] !== null);
    return samples.length ? round(samples.reduce((n, r) => n + r[key], 0) / samples.length) : null;
  };
  const count = (result) => (size ? rows.filter((r) => r.outcome === result).length : null);
  return {
    name, n: rows.length, extra: mean('extra'), wins: count('win'), losses: count('loss'),
    draws: count('draw'), timeouts: count('timeout'), seconds: mean('seconds'), firstLossSec: mean('firstLossSec'),
    ourDeaths: mean('ourDeaths'), theirDeaths: mean('theirDeaths'), repairAlloy: mean('repairAlloy'),
    peakLocks: size ? null : mean('peakLocks'), peakRate: size ? null : mean('peakRate'),
    droneLosses:mean('droneLosses'),
  };
});

if (values.json) {
  process.stdout.write(JSON.stringify({ summary, results }) + '\n', () => process.exit(0));
} else {
  const pressure = summary.filter((r) => r.wins === null);
  const battles = summary.filter((r) => r.wins !== null);
  if (pressure.length) {
    console.log('MCV under fire from three tanks. Mean survival, repair Alloy and peak heavy repairs (HP/s).');
    if(values['air-cover'])console.log('One hostile interceptor overhead.');
    console.table(pressure.map(({ name, n, seconds, repairAlloy, peakLocks, peakRate,droneLosses }) => ({
      name, n, seconds, repairAlloy, peakLocks, peakRate,droneLosses,
    })));
  }
  if (battles.length) {
    console.log('Extra = additional opposing tanks. Mean durations, armed casualties and repair Alloy.');
    console.table(battles.map(({ peakLocks, peakRate, firstLossSec, ...battle }) => battle));
  }
  process.exit(0);
}
