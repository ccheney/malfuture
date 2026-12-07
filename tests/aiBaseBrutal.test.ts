import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS } from '../src/game/config.js';
import { resolveMapSeed } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';

// 51. Full AI RTS Behavior (Brutal half): Base Expansion, Walls/Defenses, Research, Relay Capture & Zero Trickle Attacks
// Runs on the played quadrant_megaplex map: no explicit seed, so resolveMapSeed gives the preset seed
// that players get. The seed used to be 741287, a map nobody plays, where the Brutal AI's research
// turned on small decoration changes far from its base. The Brutal and Easy halves of this test sit
// in aiBaseBrutal.test.js and aiBaseEasy.test.js so each file finishes in under 60 s when run alone.
test('Brutal AI builds full base with walls/defenses/research, captures Salvage Relays, and avoids tiny trickle waves', () => {
  // Check Brutal AI over 12 minutes (14,400 ticks) on quadrant_megaplex
  const simBrutal = new Simulation({
    mapId: 'quadrant_megaplex',
    difficulty: 'brutal',
    enableAI: true,
  });
  assert.equal(simBrutal.seed, resolveMapSeed('quadrant_megaplex'), 'test must run on the played map seed');
  const sp0B = simBrutal.map.tileToWorld(simBrutal.map.spawns[0].tx, simBrutal.map.spawns[0].tz);
  const tinyWavesBrutal: Array<{ time: number; count: number }> = [];
  const origMoveB = simBrutal.issueMove.bind(simBrutal);
  simBrutal.issueMove = (ids, x, z, opts) => {
    const idList = Array.isArray(ids) ? ids : [ids];
    if (opts?.attackMove && idList.length >= 1 && idList.length <= 3) {
      const first = simBrutal.units.find((u) => u.id === idList[0]);
      if (first?.team === 1 && Math.hypot(x - sp0B.x, z - sp0B.z) < 28) {
        tinyWavesBrutal.push({ time: simBrutal.time, count: idList.length });
      }
    }
    return origMoveB(ids, x, z, opts);
  };
  let maxBrutalRelays = 0;
  for (let t = 0; t < 14400; t++) {
    simBrutal.step(SIM_DT);
    if (t % 200 === 0 || t === 14399) {
      const ownedNow = simBrutal.salvageNodes.filter((n) => n.owner === 1).length;
      if (ownedNow > maxBrutalRelays) maxBrutalRelays = ownedNow;
    }
  }

  const brutalBlds = simBrutal.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const brutalWallBlds = brutalBlds.filter((b) => BUILDINGS[b.type]?.isWall);
  const brutalWalls = brutalWallBlds.length;
  const brutalDefs = brutalBlds.filter((b) => BUILDINGS[b.type]?.weapon).length;
  assert.ok(
    brutalBlds.length >= 14,
    `Brutal AI should expand a fortified base (>=14 structures, got ${brutalBlds.length})`
  );
  assert.ok(brutalWalls >= 4, `Brutal AI should fortify with perimeter walls (got ${brutalWalls})`);
  assert.ok(brutalDefs >= 2, `Brutal AI should build turrets/defenses (got ${brutalDefs})`);
  assert.ok(
    simBrutal.teams[1].research.size >= 1,
    `Brutal AI must research upgrades (got ${simBrutal.teams[1].research.size})`
  );
  assert.ok(maxBrutalRelays >= 1, `Brutal AI must capture Salvage Relays (peak got ${maxBrutalRelays})`);
  assert.equal(
    tinyWavesBrutal.length,
    0,
    `Brutal AI must not send tiny 1-3 unit trickle attacks (${JSON.stringify(tinyWavesBrutal)})`
  );

  // Verify AI builds crisp 1-tile-thick perimeter walls (zero 2x2 wall blocks or waffle grids)
  const bYard = brutalBlds.find((b) => b.type === 'yard') || brutalBlds[0];
  const wallSetB = new Set(brutalWallBlds.map((w) => w.tz * MAP_SIZE + w.tx));
  let wall2x2Count = 0;
  let distSum = 0;
  for (const w of brutalWallBlds) {
    distSum += Math.hypot(w.tx - bYard.tx, w.tz - bYard.tz);
    if (
      wallSetB.has(w.tz * MAP_SIZE + w.tx + 1) &&
      wallSetB.has((w.tz + 1) * MAP_SIZE + w.tx) &&
      wallSetB.has((w.tz + 1) * MAP_SIZE + w.tx + 1)
    ) {
      wall2x2Count++;
    }
  }
  const avgWallDist = brutalWallBlds.length > 0 ? distSum / brutalWallBlds.length : 0;
  assert.equal(wall2x2Count, 0, `AI must never build 2x2 wall blobs or waffle grids (found ${wall2x2Count})`);
  assert.ok(avgWallDist >= 8, `AI walls must sit on the base perimeter (avgDist=${avgWallDist.toFixed(1)})`);
});
