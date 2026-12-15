/**
 * bun tools/support-ai.mjs [--series | --leg=a | --leg=b] [--stocked] [--seed=2925] [--seconds=900]
 * Observe two actual AI commanders from an ordinary opening and a stocked base.
 * The script never issues orders. Count each unit once and track simultaneous
 * rigs separately so replacing a loss doesn't inflate field strength.
 */
import { FACTION_ORDER, SIM_DT, SIM_TICK_HZ } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { isSupportVehicle } from '../src/game/sim/supportOrders.js';
import { placeNearSpawn } from '../tests/helpers.js';

function stockBase(sim, team) {
  const yard = sim.buildings.find((b) => b.type === 'yard' && b.team === team.id);
  const plants = [
    'power',
    'power',
    'power',
    'power',
    'factory',
    'droidbay',
    'radar',
    'tech',
    'silo',
    'silo',
    'silo',
    'alloysilo',
    'refinery',
    'extractor',
  ];
  for (const kind of plants) {
    if (!placeNearSpawn(sim, team.id, kind)) throw new Error('Cannot place ' + kind);
  }
  for (let i = 0; i < 14; i++) {
    sim.spawnUnit(team.id, 'tank', yard.x + 6 + (i % 4) * 2, yard.z + 2 + Math.floor(i / 4) * 2);
  }
  for (let i = 0; i < 5; i++) sim.spawnUnit(team.id, 'harvester', yard.x + 12 + i, yard.z + 8);
  Object.assign(sim.relics.relics[team.id], {
    socketBuildingId: yard.id,
    socketTeam: team.id,
    x: yard.x,
    z: yard.z,
    exposed: true,
  });
  Object.assign(team, { credits: 20000, alloy: 5500 });
}

function observe(stocked, factions = ['ironbloom', 'glassbone'], seed = 2925) {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed,
    localTeam: -1,
    gameMode: 'skirmish',
    enableAI: true,
    startingCredits: 7500,
    mutators: { relics: true, relicVictory: true },
    slots: factions.map((faction, seat) => ({
      faction,
      difficulty: 'brutal',
      isHuman: false,
      allianceTeam: seat + 1,
    })),
  });
  if (sim.aiControllers.length !== 2) throw new Error('Both commanders must be active');
  if (stocked) for (const team of sim.teams) stockBase(sim, team);
  const built = new Map();
  const covered = new Set();
  const repairing = new Set();
  const rigs = factions.map((faction) => ({ faction, built: 0, first: null, peak: 0, alive: 0, activeTicks: 0 }));
  const seconds = duration ?? (stocked ? 200 : 900);
  while (sim.tick < seconds * SIM_TICK_HZ && !sim.gameOver) {
    sim.step(SIM_DT);
    for (const row of rigs) row.alive = 0;
    for (const u of sim.units) {
      if (u.hp <= 0 || u.isDecoy) continue;
      if (u.type === 'logistics') {
        const row = rigs[u.team];
        row.alive++;
        if (!built.has(u.id)) {
          row.built++;
          row.first ??= sim.tick / SIM_TICK_HZ;
        }
      }
      if (isSupportVehicle(u.type) && !built.has(u.id)) {
        if (u.weapon || (u.type === 'leviathan' && (!u.hasRelicId || u.popCost !== 0))) {
          throw new Error('Unexpected support loadout');
        }
        built.set(u.id, { faction: sim.teams[u.team].faction, type: u.type, seconds: sim.tick / SIM_TICK_HZ });
      }
      if (u.weapon && sim.strategy.getLeviathanAura(u).active) covered.add(u.id);
    }
    for (const [team, row] of rigs.entries()) {
      const pending = sim.teams[team].queues.vehicle.filter((q) => q.type === 'logistics').length;
      if (row.alive + pending > 8) {
        throw new Error(`${row.faction} has ${row.alive} rigs and ${pending} orders at tick ${sim.tick}`);
      }
      row.peak = Math.max(row.peak, row.alive);
      row.activeTicks += row.alive;
    }
    for (const d of sim.repairDrones) if (d.ownerUnitId != null && d.beamActive) repairing.add(d.id);
  }
  return {
    seed,
    rigs,
    stocked,
    seconds: sim.tick / SIM_TICK_HZ,
    winner: sim.winner,
    built: [...built.values()],
    coveredFighters: covered.size,
    repairingDrones: repairing.size,
  };
}
// Rotate the five matchups and swap the seats on the same seed for each pair.
const series = process.argv.includes('--series');
const stocked = process.argv.includes('--stocked');
const seed = Number(process.argv.find((arg) => arg.startsWith('--seed='))?.slice(7) ?? 2925);
if (!Number.isSafeInteger(seed)) throw new Error('Expected an integer seed');
const limit = process.argv.find((arg) => arg.startsWith('--seconds='));
const duration = limit ? Number(limit.slice(10)) : undefined;
if (limit && (!Number.isSafeInteger(duration) || duration < 1)) throw new Error('Expected a positive duration');
const legs = ['a', 'b'].filter((leg) => series || process.argv.includes('--leg=' + leg));
const results = [];
for (const leg of legs) {
  for (const [index, faction] of FACTION_ORDER.entries()) {
    const pair = [faction, FACTION_ORDER[(index + 1) % FACTION_ORDER.length]];
    const game = observe(stocked, leg === 'a' ? pair : pair.reverse(), seed + 97 * index);
    results.push(game);
    console.error(leg, index + 1, game.seconds, game.rigs.map((r) => r.faction + '=' + r.built).join(' '));
  }
}
if (!legs.length) {
  results.push(observe(true, undefined, seed));
  if (!stocked) results.push(observe(false, undefined, seed));
} else {
  const rows = results.flatMap((game) => game.rigs);
  const mean = (key) => rows.reduce((sum, r) => sum + r[key], 0) / rows.length;
  console.error({
    players: rows.length,
    meanBuilt: mean('built'),
    meanPeak: mean('peak'),
    meanSurviving: mean('alive'),
    reachedFour: rows.filter((r) => r.peak >= 4).length,
    maxFielded: Math.max(...rows.map((r) => r.peak)),
  });
}
process.stdout.write(JSON.stringify(results, null, 2) + '\n', () => process.exit(0));
