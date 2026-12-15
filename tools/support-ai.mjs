/**
 * bun tools/support-ai.mjs
 * Observe two actual AI commanders from an ordinary opening and a stocked base.
 * The script never issues orders. Count unique active drones and covered allies,
 * so a single long repair does not inflate the totals every tick.
 */
import { SIM_DT, SIM_TICK_HZ } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { isSupportVehicle } from '../src/game/sim/supportOrders.js';
import { placeNearSpawn } from '../tests/helpers.js';

function stockBase(sim, team) {
  const yard = sim.buildings.find((b) => b.type === 'yard' && b.team === team.id);
  const plants = [
    'power', 'power', 'power', 'power', 'factory', 'droidbay', 'radar', 'tech',
    'silo', 'silo', 'silo', 'alloysilo', 'refinery', 'extractor',
  ];
  for (const kind of plants) {
    if (!placeNearSpawn(sim, team.id, kind)) throw new Error('Cannot place ' + kind);
  }
  for (let i = 0; i < 14; i++) {
    sim.spawnUnit(team.id, 'tank', yard.x + 6 + (i % 4) * 2, yard.z + 2 + Math.floor(i / 4) * 2);
  }
  for (let i = 0; i < 5; i++) sim.spawnUnit(team.id, 'harvester', yard.x + 12 + i, yard.z + 8);
  Object.assign(sim.relics.relics[team.id], {
    socketBuildingId: yard.id, socketTeam: team.id, x: yard.x, z: yard.z, exposed: true,
  });
  Object.assign(team, { credits: 20000, alloy: 5500 });
}

function observe(stocked) {
  const sim = new Simulation({
    mapId: 'rustbasin', seed: 2925, localTeam: -1, gameMode: 'skirmish', enableAI: true,
    startingCredits: 7500, mutators: { relics: true, relicVictory: true },
    slots: ['ironbloom', 'glassbone'].map((faction, seat) => ({
      faction, difficulty: 'brutal', isHuman: false, allianceTeam: seat + 1,
    })),
  });
  if (sim.aiControllers.length !== 2) throw new Error('Both commanders must be active');
  if (stocked) for (const team of sim.teams) stockBase(sim, team);
  const built = new Map();
  const covered = new Set();
  const repairing = new Set();
  const seconds = stocked ? 200 : 900;
  while (sim.tick < seconds * SIM_TICK_HZ && !sim.gameOver) {
    sim.step(SIM_DT);
    for (const u of sim.units) {
      if (isSupportVehicle(u.type) && !built.has(u.id)) {
        if (u.weapon || (u.type === 'leviathan' && (!u.hasRelicId || u.popCost !== 0))) {
          throw new Error('Unexpected support loadout');
        }
        built.set(u.id, { faction: sim.teams[u.team].faction, type: u.type, seconds: sim.tick / SIM_TICK_HZ });
      }
      if (u.weapon && sim.strategy.getLeviathanAura(u).active) covered.add(u.id);
    }
    for (const d of sim.repairDrones) if (d.ownerUnitId != null && d.beamActive) repairing.add(d.id);
  }
  return {
    stocked, seconds: sim.tick / SIM_TICK_HZ, winner: sim.winner, built: [...built.values()],
    coveredFighters: covered.size, repairingDrones: repairing.size,
  };
}
process.stdout.write(JSON.stringify([observe(true), observe(false)], null, 2) + '\n', () => process.exit(0));
