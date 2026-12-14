import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import type { AICommander } from '../src/game/ai.js';

function createHardRustbasinSim(seed: number) {
  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'hard', enableAI: true, seed });
  const ai = sim.aiControllers.find((c) => c.team === 1) as AICommander | undefined;
  assert.ok(ai, 'expected Hard AI controller on team 1');
  const playerYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const aiYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(playerYard && aiYard, 'expected both yards');
  return { sim, ai, playerYard, aiYard };
}

function socketAllRelicsForAscendance(
  sim: Simulation,
  vault: { id: number; x: number; z: number },
  timeLeft: number
): void {
  const relics = sim.relics?.relics || [];
  assert.ok(relics.length >= 3, 'expected at least 3 Singularity Cores on map');
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    r.carrierId = null;
    r.carrierTeam = -1;
    r.socketBuildingId = vault.id;
    r.socketTeam = 0;
    r.x = vault.x;
    r.z = vault.z;
    r.exposed = true;
  }
  if (sim.relics?.ascendance) {
    sim.relics.ascendance.active = true;
    sim.relics.ascendance.team = 0;
    sim.relics.ascendance.alliance = sim.teams[0].allianceTeam ?? 1;
    sim.relics.ascendance.timeLeft = timeLeft;
    sim.relics.ascendance.totalCores = relics.length;
  }
}

test('Hard AI mobilizes a cohesive combined-arms assault against a player holding all 3 Singularity Cores', () => {
  const { sim, ai, playerYard, aiYard } = createHardRustbasinSim(90210);

  // Give player all 3 Singularity Cores socketed in their Construction Yard and set countdown to 140s (mobilize stage)
  socketAllRelicsForAscendance(sim, playerYard, 140);

  // Give Hard AI a realistic mid-game combined-arms force + a stray enemy scout poking its base
  // (verifies defense lock-out & cover staging cannot paralyze the crisis push)
  const aiForceTypes = [
    'tank',
    'tank',
    'tank',
    'tank',
    'siege',
    'siege',
    'empwalker',
    'railgun',
    'droid',
    'droid',
    'rocket',
    'rocket',
  ];
  for (let i = 0; i < aiForceTypes.length; i++) {
    const ang = (i / aiForceTypes.length) * Math.PI * 2;
    sim.spawnUnit(1, aiForceTypes[i], aiYard.x + Math.cos(ang) * 7, aiYard.z + Math.sin(ang) * 7, 0);
  }
  // Stray harassing scout near AI base
  sim.spawnUnit(0, 'scout', aiYard.x + 18, aiYard.z + 18, 0);

  // Track assault wave moves headed toward the player's core-holding Yard
  const assaultWaves: Array<{ count: number; distToVault: number }> = [];
  const committed = new Set<number>();
  const origMove = sim.issueMove.bind(sim);
  sim.issueMove = (ids, x, z, opts) => {
    const list = Array.isArray(ids) ? ids : [ids];
    const first = sim.units.find((u) => u.id === list[0]);
    // A visible vault gets a non-chasing approach followed by direct fire.
    // Count the initial commitment once, excluding individual route resumes.
    if (first?.team === 1 && (opts?.attackMove || (opts?.queue && ai.squads.lastWaveIds.has(first.id)))) {
      const distToVault = Math.hypot(x - playerYard.x, z - playerYard.z);
      if (distToVault < 45 && list.some((id) => !committed.has(id))) {
        const fresh = list.filter((id) => !committed.has(id));
        assaultWaves.push({ count: fresh.length, distToVault });
        for (const id of fresh) committed.add(id);
      }
    }
    return origMove(ids, x, z, opts);
  };

  // Step 25 seconds of simulation
  for (let t = 0; t < 500; t++) {
    sim.step(SIM_DT);
  }

  assert.equal(ai.lastGoal.crisisStage, 'mobilize', 'Hard AI should be in mobilize crisis stage at ~115-140s left');
  const distance = (p: { x: number; z: number }) => Math.hypot(p.x - playerYard.x, p.z - playerYard.z);
  const advancing = sim.units.filter((u) => committed.has(u.id) && distance(u) < distance(aiYard) - 20);
  assert.ok(advancing.length >= 5, 'the column must actually advance toward the vault');
  assert.ok(
    assaultWaves.some((w) => w.count >= 8),
    `expected Hard AI to launch a cohesive >= 8-unit assault wave toward player core vault, saw: ${JSON.stringify(assaultWaves)}`
  );
  assert.ok(
    !assaultWaves.some((w) => w.count <= 4),
    `Hard AI must not trickle <= 4 units during mobilize stage, saw: ${JSON.stringify(assaultWaves)}`
  );
});

test('Hard AI Sapper targets a core-holding enemy Tech Lab via issueEngineerAction (Core Heist)', () => {
  const { sim, playerYard } = createHardRustbasinSim(90211);

  const tech = sim.placeBuilding(0, 'tech', playerYard.tx + 4, playerYard.tz, {
    instant: true,
    free: true,
    ignoreInfluence: true,
  });
  assert.ok(tech, 'expected player Tech Lab');

  socketAllRelicsForAscendance(sim, tech, 100);

  // Place an AI Sapper + allied tank near the Tech Lab so it is in live FoW and supported
  const sapper = sim.spawnUnit(1, 'engineer', tech.x - 8, tech.z, 0);
  sim.spawnUnit(1, 'tank', tech.x - 10, tech.z + 2, 0);
  assert.ok(sapper, 'expected AI sapper');

  const engineerOrders: Array<{ unitIds: number[]; buildingId: string | number }> = [];
  const origEng = sim.issueEngineerAction.bind(sim);
  sim.issueEngineerAction = (ids, buildingId) => {
    engineerOrders.push({ unitIds: Array.isArray(ids) ? ids : [ids], buildingId });
    return origEng(ids, buildingId);
  };

  for (let t = 0; t < 60; t++) {
    sim.step(SIM_DT);
  }

  assert.ok(
    engineerOrders.some((o) => o.buildingId === tech.id && o.unitIds.includes(sapper.id)),
    `expected Hard AI Sapper to run Core Heist on enemy Tech Lab #${tech.id}, orders: ${JSON.stringify(engineerOrders)}`
  );
});

test('Aurelia AI casts global EMP Shockwave with only an online Radar (no EMP Tower)', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    difficulty: 'hard',
    enableAI: true,
    playerFaction: 'ironbloom',
    aiFaction: 'aurelia',
    seed: 90212,
  });

  const aiYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  const playerYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(aiYard && playerYard, 'expected yards');

  const power = sim.placeBuilding(1, 'power', aiYard.tx - 4, aiYard.tz, {
    instant: true,
    free: true,
    ignoreInfluence: true,
  });
  const radar = sim.placeBuilding(1, 'radar', aiYard.tx + 4, aiYard.tz, {
    instant: true,
    free: true,
    ignoreInfluence: true,
  });
  assert.ok(power && radar, 'expected Aurelia power and radar');
  sim.teams[1].powerCooldowns.emp_shockwave = 0;

  // Give Aurelia live FoW vision over a cluster of enemy tanks
  sim.spawnUnit(1, 'scout', playerYard.x + 12, playerYard.z + 12, 0);
  sim.spawnUnit(0, 'tank', playerYard.x + 8, playerYard.z + 8, 0);
  sim.spawnUnit(0, 'tank', playerYard.x + 10, playerYard.z + 8, 0);
  sim.spawnUnit(0, 'railgun', playerYard.x + 9, playerYard.z + 10, 0);

  const casts: string[] = [];
  const origCast = sim.castPower.bind(sim);
  sim.castPower = (team, powerId, wx, wz) => {
    if (team === 1) casts.push(powerId);
    return origCast(team, powerId, wx, wz);
  };

  for (let t = 0; t < 80; t++) {
    sim.step(SIM_DT);
  }

  assert.ok(
    casts.includes('emp_shockwave'),
    `expected Aurelia AI to cast emp_shockwave using Radar without emptower, casts: ${JSON.stringify(casts)}`
  );
});
