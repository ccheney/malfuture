import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AIPerception, type AIUnitState } from '../src/game/ai/perception.js';

const yard = { id: 1, type: 'yard', team: 0, x: 20, z: 20, tx: 8, tz: 8, w: 4, h: 4, hp: 100, maxHp: 100 };
const fog = { isWorldVisible: (x: number) => x < 120 };

test('nearby enemy outposts retain separate owners and hidden yards stay unknown', () => {
  const buildings = [
    yard,
    { ...yard, team: 1, id: 2, x: 88 },
    { ...yard, team: 1, id: 3, x: 98, type: 'factory' },
    { ...yard, team: 2, id: 4, x: 100 },
    { ...yard, team: 3, id: 5, x: 121 },
  ];
  const ai = new AIPerception({ fog, buildings }, 0);
  const bases = ai.perceive()?.inferredEnemyBases.filter((b) => b.confirmed);
  assert.deepEqual(
    bases?.map((b) => [b.team, b.buildingCount, b.hasYard]),
    [
      [1, 2, true],
      [2, 1, true],
    ]
  );
});

test('enemy collectors do not lock down the army but attacks on a friendly crawler raise the alarm', () => {
  const crawler = { id: 2, type: 'salvager', team: 0, x: 84, z: 20, hp: 100, maxHp: 100 };
  const units: AIUnitState[] = [
    crawler,
    { ...crawler, id: 3, team: 1, x: 24 },
    { ...crawler, id: 4, team: 2, x: 22, type: 'harvester' },
    { ...crawler, id: 5, team: 2, x: 23, type: 'tank', isDecoy: true },
  ];
  const ai = new AIPerception({ fog, buildings: [yard], units }, 0);
  assert.equal(ai.perceive()?.underAttack, false);
  units.push({ ...crawler, id: 6, team: 1, type: 'tank', x: 92 });
  assert.deepEqual(ai.perceive(true)?.baseThreatPos, { x: 92, z: 20 });
  units.pop();
  crawler.hp -= 20;
  assert.deepEqual(ai.perceive(true)?.baseThreatPos, { x: 84, z: 20 });
  ai.sim.time = 6;
  assert.equal(ai.perceive()?.underAttack, false);
});

test('dynamic drops need live sight and stay frozen until their location is seen again', () => {
  let visible = false;
  const at = { id: 1, x: 90, z: 90 };
  const sim = {
    time: 5,
    fog: { isWorldVisible: () => visible, isWorldExplored: () => true },
    caches: { caches: [at, { ...at, id: 2, isDropPod: true }] },
    worldMechanics: { maglev: { cargoDrops: [at] } },
    scrapFields: [{ ...at, amount: 40 }],
    wreckage: [at],
    disasters: { crashedHulks: [at] },
  };
  const ai = new AIPerception(sim, 0);
  const survey = () => {
    const snap = ai.perceive(true)!;
    return [snap.knownCaches, snap.knownCargoDrops, snap.knownScrapFields, snap.knownWreckage, snap.knownCrashedHulks];
  };
  const empty = [[], [], [], [], []];
  assert.deepEqual(survey(), empty);
  visible = true;
  const seen = survey();
  assert.deepEqual(
    seen.map((s) => s.length),
    [2, 1, 1, 1, 1]
  );
  visible = false;
  sim.time++;
  sim.scrapFields[0].amount = 10;
  sim.caches.caches.length =
    sim.worldMechanics.maglev.cargoDrops.length =
    sim.wreckage.length =
    sim.disasters.crashedHulks.length =
      0;
  assert.deepEqual(survey(), seen);
  sim.scrapFields.length = 0;
  assert.deepEqual(survey(), seen);
  visible = true;
  assert.deepEqual(survey(), empty);
});

test('alliance metadata cannot identify unexplored spawn locations', () => {
  const ai = new AIPerception(
    {
      fog: { isWorldVisible: () => false, isWorldExplored: () => false },
      buildings: [yard],
      map: {
        spawns: [
          { tx: 10, tz: 10 },
          { tx: 90, tz: 90 },
          { tx: 165, tz: 165 },
        ],
      },
      teams: [{ allianceTeam: 1 }, { allianceTeam: 1 }, { allianceTeam: 2 }],
    },
    0
  );
  const candidates = ai.perceive()!.inferredEnemySpawns;
  assert.deepEqual(candidates.map((s) => s.spawnIndex).sort(), [1, 2]);
});
