/**
 * bun tools/population-balance.mjs [--seeds 4] [--max] [--json]
 * Equal population with independent resource costs. Copy this tool into a source export
 * to repeat the same deployments with the previous roster and simulation.
 */
import { parseArgs } from 'node:util';
import { MAP_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { FACTION_ORDER, SIM_DT, SIM_TICK_HZ, UNITS } from '../src/game/config.js';
import { allocateMapTileArrays } from '../src/game/map/roadStage.js';
import { createMapObject } from '../src/game/map/terrainSculpting.js';
import { Simulation } from '../src/game/simulation.js';

const { values } = parseArgs({
  options: { seeds: { type: 'string', default: '1' }, json: { type: 'boolean' }, max: { type: 'boolean' } },
});
const seeds = Number(values.seeds);
if (!Number.isSafeInteger(seeds) || seeds < 1 || seeds > 30) throw new Error('Use 1 to 30 seeds');
const center = WORLD_SIZE / 2;
const scenarios = values.max
  ? [{ name: 'Three-yard mirror', tier: 4, rigs: 6, command: 'core', mirror: true }]
  : [
      { name: 'Rigs', tier: 1, rigs: 2, trade: true },
      { name: 'Early sealed', tier: 1, rigs: 2, command: 'sealed' },
      { name: 'Air wing', tier: 2, rigs: 3, air: true },
      { name: 'Core', tier: 2, rigs: 3, command: 'core' },
      { name: 'Sealed', tier: 2, rigs: 3, command: 'sealed' },
      { name: 'Full mirror', tier: 4, rigs: 6, command: 'core', mirror: true },
    ];

function field(faction, seed, scenario) {
  const flat = allocateMapTileArrays();
  flat.walkGrid.fill(1);
  flat.buildGrid.fill(1);
  const corners = new Float32Array((MAP_SIZE + 1) ** 2);
  const pads = [20, MAP_SIZE - 20].map((tx) => ({ tx, tz: tx }));
  const map = createMapObject({
    ...flat,
    id: 'rustbasin',
    seed,
    size: MAP_SIZE,
    spawns: pads,
    relicSpawns: pads,
    initialCrystals: [],
    props: [],
    seepNodes: [],
    salvageNodes: [],
    cornerHeights: corners,
    baseCornerHeights: corners.slice(),
  });
  return new Simulation(map, {
    slots: pads.map((_, i) => ({ faction, isHuman: true, allianceTeam: i + 1 })),
    seed,
    localTeam: -1,
    enableAI: false,
    weatherEnabled: false,
    dayNightEnabled: false,
    mutators: { relics: scenario.command !== 'sealed', disasters: 'off', caches: 'off', sacredVictory: false },
  });
}

function deploy(sim, team, scenario, main) {
  const sign = team ? -1 : 1;
  const yard = sim.buildings.find((b) => b.team === team && b.type === 'yard');
  yard.yardTier = scenario.tier;
  if (values.max) {
    for (const delta of [-10, 10]) {
      const extra = sim.placeBuilding(team, 'yard', yard.tx + delta, yard.tz, {
        ignoreInfluence: true,
        instant: true,
        free: true,
      });
      if (!extra) throw new Error('Cannot deploy an expansion');
    }
    if (sim.getPopCap(team) !== 340) throw new Error('Expected a 340-cap base');
  }
  // Complete the starting crew to four harvesters and four salvagers per side.
  for (let i = 0; i < 7; i++) sim.spawnUnit(team, i < 3 ? 'harvester' : 'salvager', yard.x + 10, yard.z + 3 * i);
  const { used, cap } = sim.getPopUsage(team);
  const command = main || scenario.mirror ? scenario.command : null;
  const support = Array(scenario.rigs).fill('logistics');
  if (command) support.push('leviathan');
  const slots = (types) => types.reduce((sum, type) => sum + UNITS[type].popCost, 0);
  let remaining = cap - used - slots(support) + (command === 'core' ? UNITS.leviathan.popCost : 0);
  // Buy half-slot units in pairs. Replace only the first tank pair in each air wing squad.
  const pair = main && scenario.air ? 'gunship' : 'tank';
  const groups = [
    [pair, pair],
    ['rocket'],
    ['flamer'],
    ['droid'],
    ['swarmer', 'interceptor'],
    ['railgun'],
    ['siege'],
    ['tank', 'tank'],
    ['empwalker'],
    ['rocket'],
  ];
  const line = [];
  for (let i = 0; remaining > 0; i++) {
    const next = groups[i % groups.length];
    const group = slots(next) <= remaining ? next : ['rocket'];
    line.push(...group);
    remaining -= slots(group);
  }
  // Keep the common front line identical. Spend exactly the rig allocation
  // on rocket droids, which also threaten exposed repair drones.
  if (!main && scenario.trade) {
    const replacements = slots(support) / UNITS.rocket.popCost;
    line.push(...Array(replacements).fill('rocket'));
    support.length = 0;
  }
  const width = Math.ceil(Math.sqrt(cap / 2));
  const front = 13 + (sim.seed % 3);
  const army = line.concat(support).map((type, i) => {
    const rear = i - line.length;
    const depth = rear < 0 ? 2.5 * Math.floor(i / width) : 2.5 * Math.ceil(line.length / width) + 2;
    const offset = rear < 0 ? ((i % width) - (width - 1) / 2) * 2.5 : (rear - (support.length - 1) / 2) * 3.5;
    const u = sim.spawnUnit(team, type, center - sign * (front + depth), center + sign * offset, (sign * Math.PI) / 2);
    if (!u) throw new Error('Cannot deploy ' + type);
    if (type === 'leviathan' && command === 'core') {
      const core = sim.relics.relics[team];
      core.socketBuildingId = yard.id;
      core.socketTeam = team;
      if (!sim.relics.installCommandCore(u, core.id)) throw new Error('Core installation failed');
    }
    return u;
  });
  if (sim.getPopUsage(team).used !== cap || remaining !== 0) throw new Error('Population mismatch');
  sim.issueMove(
    army.map((u) => u.id),
    center + sign * 18,
    center,
    { attackMove: true }
  );
  return army;
}

function battle(scenario, faction, seed, side, times) {
  const sim = field(faction, seed, scenario);
  const armies = [0, 1].map((team) => deploy(sim, team, scenario, team === side));
  const [a, b] = [armies[side], armies[1 - side]];
  const fighting = (line) => line.some((u) => u.hp > 0 && u.weapon && !u.weapon.airOnly);
  let alloy = 0;
  while (sim.tick < 90 * SIM_TICK_HZ && fighting(a) && fighting(b)) {
    const before = performance.now();
    sim.step(SIM_DT);
    times.push(performance.now() - before);
    if (sim.gameOver) throw new Error('Unexpected match end');
    alloy += sim.teams[side].alloyDrain * SIM_DT;
  }
  const outcome = fighting(a) ? (fighting(b) ? 'cap' : 'win') : fighting(b) ? 'loss' : 'draw';
  return { faction, seed, side, outcome, pop: sim.getPopCap(side), a: a.length, b: b.length, seconds: sim.time, alloy };
}

const summary = [],
  trials = [];
for (const scenario of scenarios) {
  const timing = [];
  const rows = [];
  for (const faction of FACTION_ORDER) {
    for (let i = 0; i < seeds; i++) {
      for (const side of [0, 1]) rows.push(battle(scenario, faction, 887 + i * 47, side, timing));
    }
  }
  timing.sort((a, b) => a - b);
  const percentile = (q) => Number(timing[Math.ceil(timing.length * q) - 1].toFixed(3));
  const mean = (key) => Number((rows.reduce((sum, row) => sum + row[key], 0) / rows.length).toFixed(2));
  const count = (key) => rows.filter((row) => row.outcome === key).length;
  summary.push({
    case: scenario.name,
    pop: mean('pop'),
    a: mean('a'),
    b: mean('b'),
    wins: count('win'),
    losses: count('loss'),
    draws: count('draw'),
    capped: count('cap'),
    seconds: mean('seconds'),
    alloy: mean('alloy'),
    p50ms: percentile(0.5),
    p95ms: percentile(0.95),
    over50ms: timing.filter((t) => t > 50).length,
    ticks: timing.length,
  });
  trials.push({ case: scenario.name, rows });
}
if (values.json) process.stdout.write(JSON.stringify({ summary, trials }) + '\n', () => process.exit(0));
else {
  console.table(summary);
  process.exit(0);
}
