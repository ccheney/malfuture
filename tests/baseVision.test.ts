import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { BUILDINGS, POWERS, SIM_DT } from '../src/game/config.js';
import {
  FOG_EXPLORED,
  FOG_UNEXPLORED,
  FOG_VISIBLE,
  FogOfWar,
  HIGH_GROUND_SIGHT_BONUS,
  computeObserverSightTiles,
  hasTerrainLineOfSight,
} from '../src/game/fogOfWar.js';
import { reconstructFullNetSnapshot, type NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { Simulation, type SimFog } from '../src/game/simulation.js';
import { must } from './simBatchHelpers.js';

function makeSim(extraOpts: Record<string, unknown> = {}): Simulation {
  return new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'rustborn',
    aiFaction: 'aurelia',
    enableAI: false,
    ...extraOpts,
  });
}

/**
 * Finds an unobstructed tile `dist` tiles from `team`'s yard, with that team's units removed
 * so only base structure vision reveals it.
 */
function tileNearYard(sim: Simulation, team: number, dist: number): { tx: number; tz: number } {
  for (const u of sim.units) if (u.team === team) u.hp = 0;
  const yard = must(
    sim.buildings.find((b) => b.team === team && b.type === 'yard'),
    'team yard'
  );
  const cx = yard.tx + yard.w * 0.5;
  const cz = yard.tz + yard.h * 0.5;
  const yardElev = sim.map.heights[Math.floor(cz) * MAP_SIZE + Math.floor(cx)];
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    const tx = Math.floor(cx + Math.cos(ang) * dist);
    const tz = Math.floor(cz + Math.sin(ang) * dist);
    if (tx < 2 || tz < 2 || tx >= MAP_SIZE - 2 || tz >= MAP_SIZE - 2) continue;
    // Skip tiles perched above a cliff relative to the Yard so this test isolates radius coverage.
    if (sim.map.heights[tz * MAP_SIZE + tx] >= yardElev + 1.0) continue;
    const nearOtherBld = sim.buildings.some((b) => {
      if (b.team !== team || b.hp <= 0 || b.type === 'yard') return false;
      const d = Math.hypot(tx + 0.5 - (b.tx + b.w * 0.5), tz + 0.5 - (b.tz + b.h * 0.5));
      return d <= (b.sight || 8) + 1;
    });
    if (!nearOtherBld) return { tx, tz };
  }
  return assert.fail('no valid probe tile found at requested distance from yard');
}

function isVisible(fog: SimFog, at: { tx: number; tz: number }): boolean {
  return fog.grid[at.tz * MAP_SIZE + at.tx] === FOG_VISIBLE;
}

function spawnAt(sim: Simulation, team: number, at: { tx: number; tz: number }): void {
  must(sim.spawnUnit(team, 'droid', (at.tx + 0.5) * TILE_SIZE, (at.tz + 0.5) * TILE_SIZE, 0), 'unit spawned');
}

test('yard sight is unified with its 22-tile influence radius and reveals enemies inside the ring', () => {
  assert.equal(BUILDINGS.yard.sight, 22);
  assert.equal(BUILDINGS.yard.sight, BUILDINGS.yard.influenceRadius);
  assert.equal(POWERS.recon_sweep.radiusTiles, 18);
  assert.equal(POWERS.recon_sweep.duration, 15);

  const sim = makeSim();
  const lt = sim.localTeam ?? 0;
  const enemyTeam = lt === 0 ? 1 : 0;
  const spot = tileNearYard(sim, lt, 17);
  spawnAt(sim, enemyTeam, spot);
  sim._updateFog();
  assert.equal(isVisible(sim.fog, spot), true, 'the local player sees an enemy inside the unified 22T yard ring');

  const outside = tileNearYard(sim, lt, 30);
  sim._updateFog();
  assert.equal(isVisible(sim.fog, outside), false, 'vision ends beyond the 22T ring');
});

test('AI teams see their own unified 22-tile yard ring too', () => {
  const sim = makeSim();
  const lt = sim.localTeam ?? 0;
  const aiTeam = lt === 0 ? 1 : 0;
  const spot = tileNearYard(sim, aiTeam, 17);
  spawnAt(sim, lt, spot);
  const fog = sim.updateTeamFog(aiTeam);
  assert.notEqual(fog, sim.fog, 'the AI team has its own fog');
  assert.equal(isVisible(fog, spot), true);

  const outside = tileNearYard(sim, aiTeam, 30);
  assert.equal(isVisible(fog, outside), false);
});

test('low-sight structures use their own sight rather than over-revealing via influenceRadius', () => {
  const sim = makeSim();
  const lt = sim.localTeam ?? 0;
  const yard = must(
    sim.buildings.find((b) => b.team === lt && b.type === 'yard'),
    'yard'
  );
  // Place a wall inside Yard influence while Yard is alive, then remove all other assets.
  let wall = null;
  for (let dx = 5; dx <= 12 && !wall; dx++) {
    wall = sim.placeBuilding(lt, 'wall', yard.tx + dx, yard.tz, { free: true, instant: true });
  }
  const placedWall = must(wall, 'wall placed inside yard influence');
  assert.equal(placedWall.sight, 7);
  for (const u of sim.units) if (u.team === lt) u.hp = 0;
  for (const b of sim.buildings) if (b.team === lt && b.id !== placedWall.id) b.hp = 0;

  sim._updateFog();
  assert.equal(
    isVisible(sim.fog, { tx: placedWall.tx + 6, tz: placedWall.tz }),
    true,
    'tile inside wall 7T sight is visible'
  );
  assert.equal(
    isVisible(sim.fog, { tx: placedWall.tx + 8, tz: placedWall.tz }),
    false,
    'tile at influence edge beyond wall 7T sight is not visible'
  );
});

test('high-ground +3T sight bonus and AoE4 cliff LoS block uphill while leaving downhill & air clear', () => {
  const size = 48;
  const heights = new Float32Array(size * size);
  const walkGrid = new Uint8Array(size * size).fill(1);
  // Flat low ground (0.2) everywhere except a plateau mesa at x in [20..30], z in [16..32] at height 2.4.
  heights.fill(0.2);
  for (let z = 16; z <= 32; z++) {
    for (let x = 20; x <= 30; x++) {
      heights[z * size + x] = 2.4;
    }
  }
  const syntheticMap = { size, heights, walkGrid };

  // Low ground gets no bonus; plateau gets +3T; air gets no terrain high-ground bonus.
  assert.equal(computeObserverSightTiles(14, syntheticMap, 16, 24, false), 14);
  assert.equal(computeObserverSightTiles(14, syntheticMap, 25, 24, false), 14 + HIGH_GROUND_SIGHT_BONUS);
  assert.equal(computeObserverSightTiles(18, syntheticMap, 25, 24, true), 18);

  // Uphill LoS from low ground (16, 24) onto plateau (22, 24) and behind plateau (33, 24) is blocked.
  assert.equal(
    hasTerrainLineOfSight(syntheticMap, 16.5 * TILE_SIZE, 24.5 * TILE_SIZE, 22.5 * TILE_SIZE, 24.5 * TILE_SIZE),
    false
  );
  assert.equal(
    hasTerrainLineOfSight(syntheticMap, 16.5 * TILE_SIZE, 24.5 * TILE_SIZE, 33.5 * TILE_SIZE, 24.5 * TILE_SIZE),
    false
  );
  // Downhill LoS from plateau (22, 24) down to valley (16, 24) and same-plateau (22->28) are clear.
  assert.equal(
    hasTerrainLineOfSight(syntheticMap, 22.5 * TILE_SIZE, 24.5 * TILE_SIZE, 16.5 * TILE_SIZE, 24.5 * TILE_SIZE),
    true
  );
  assert.equal(
    hasTerrainLineOfSight(syntheticMap, 22.5 * TILE_SIZE, 24.5 * TILE_SIZE, 28.5 * TILE_SIZE, 24.5 * TILE_SIZE),
    true
  );

  // FogOfWar terrain reveal blocks low-ground ground unit across cliff, but NOT downhill or flying unit.
  const fogLow = new FogOfWar(size, { trackTexture: false });
  fogLow.revealObserver(16.5, 24.5, 20, syntheticMap, false, 0.15);
  assert.equal(fogLow.isVisible(16, 24), true, 'observer tile always visible');
  assert.equal(fogLow.isVisible(19, 24), true, 'low-ground tile before cliff is visible');
  assert.equal(fogLow.isVisible(22, 24), false, 'plateau tile is blocked from below');
  assert.equal(fogLow.isVisible(33, 24), false, 'tile behind plateau is blocked from below');

  const fogHigh = new FogOfWar(size, { trackTexture: false });
  fogHigh.revealObserver(25.5, 24.5, 10, syntheticMap, false, 0.15);
  assert.equal(fogHigh.isVisible(13, 24), true, 'high-ground +3T bonus extends sight to 13 tiles downhill');

  const fogAir = new FogOfWar(size, { trackTexture: false });
  fogAir.revealObserver(16.5, 24.5, 20, syntheticMap, true, 0.15);
  assert.equal(fogAir.isVisible(22, 24), true, 'flying unit sees right over cliffs');
  assert.equal(fogAir.isVisible(33, 24), true, 'flying unit sees behind cliffs');
});

test('fire-from-fog reveal, unit death vision linger, vision-gated targeting, exploredMap, and save/net parity', () => {
  const sim = makeSim({ mutators: { exploredMap: true } });
  const lt = sim.localTeam ?? 0;
  const enemyTeam = lt === 0 ? 1 : 0;

  // Explored Map mutator reveals terrain memory (FOG_EXPLORED) everywhere without exposing enemy base live.
  const enemyYard = must(
    sim.buildings.find((b) => b.team === enemyTeam && b.type === 'yard'),
    'enemy yard'
  );
  assert.equal(sim.fog.grid[enemyYard.tz * MAP_SIZE + enemyYard.tx], FOG_EXPLORED);
  assert.equal(sim.fog.grid.includes(FOG_UNEXPLORED), false, 'no unexplored shroud tiles remain with exploredMap');

  // Center of map is far from corner spawns, so it starts FOG_EXPLORED (not FOG_VISIBLE).
  const cx = 140;
  const cz = 140;
  sim._updateFog();
  assert.equal(sim.fog.isWorldVisible?.(cx, cz), false);

  // Vision-gated targeting: anchored Siege Strider cannot acquire/shoot an unseen enemy beyond its 14T (28u) sight
  // even though anchored range (28.35u + radius) reaches it, UNTIL a spotter or firing reveals the target!
  const siege = must(sim.spawnUnit(lt, 'siege', cx, cz, 0), 'siege spawned');
  siege.anchored = true;
  (siege as { anchorTarget?: boolean }).anchorTarget = true;
  siege.anchorProgress = 1.0;
  // Place enemy target 29.0 world units away (beyond 14T + radius = 28.82u sight, inside anchored 28.35 + 0.82 = 29.17u reach).
  const enemyTank = must(sim.spawnUnit(enemyTeam, 'tank', siege.x + 29.0, siege.z, 0), 'enemy tank spawned');
  enemyTank.x = siege.x + 29.0;
  enemyTank.z = siege.z;
  sim._rebuildUnitSpatialGrid();
  sim._updateFog();
  const effRange = sim._getEffectiveRange(lt, siege.weapon, siege);
  assert.ok(
    effRange + enemyTank.radius > 29.0,
    `anchored siege reach (${effRange + enemyTank.radius}) should exceed 29u`
  );
  assert.equal(
    sim._findBestTarget(siege.x, siege.z, lt, effRange, siege.weapon, siege),
    null,
    'anchored siege cannot target unseen enemy in fog beyond its own sight'
  );

  // Fire-from-Fog Reveal: when the hidden enemy fires at our siege, its position is revealed for 3.0s (4T).
  sim._fireWeapon(enemyTank, enemyTank.weapon!, siege);
  assert.ok(
    sim.visionReveals.some((r) => r.team === lt && r.kind === 'fire' && r.radiusTiles === 4 && r.timer >= 2.9),
    'firing from fog adds a 4T / 3.0s fire vision reveal'
  );
  sim._updateFog();
  assert.equal(sim.fog.isWorldVisible?.(enemyTank.x, enemyTank.z), true, 'fire reveal exposes shooter in fog');
  assert.equal(
    sim._findBestTarget(siege.x, siege.z, lt, effRange, siege.weapon, siege)?.id,
    enemyTank.id,
    'once revealed by firing, anchored siege can immediately acquire the target'
  );

  // Unit Death Vision Linger: killing a real unit leaves 6T vision for 2.5s.
  const scout = must(sim.spawnUnit(lt, 'scout', cx - 50, cz - 50, 0), 'scout spawned');
  sim.killUnit(scout, enemyTank);
  assert.ok(
    sim.visionReveals.some((r) => r.team === lt && r.kind === 'death' && r.radiusTiles === 6 && r.timer >= 2.4),
    'unit death adds a 6T / 2.5s death vision linger'
  );
  sim._updateFog();
  assert.equal(sim.fog.isWorldVisible?.(scout.x, scout.z), true, 'death linger keeps tile visible after unit dies');

  // Save/Restore parity for visionReveals
  const saved = sim.serializeState();
  const restoredSim = makeSim();
  assert.equal(restoredSim.restoreState(saved as unknown as Record<string, unknown>), true);
  assert.equal(restoredSim.visionReveals.length, sim.visionReveals.length, 'visionReveals round-trip through save');

  // Net Snapshot & Delta parity for visionReveals
  const fullSnap = sim.packNetSnapshot(0);
  assert.equal(fullSnap.visionReveals?.length, sim.visionReveals.length, 'visionReveals packed in full net snapshot');
  const guestSim = makeSim({ isNetClient: true });
  assert.equal(guestSim.applyNetSnapshot(fullSnap, Date.now()), true);
  assert.equal(guestSim.visionReveals.length, sim.visionReveals.length, 'visionReveals applied on net client');

  // Disarm the two center test units before stepping 3.2s so no new shots extend the reveal timer.
  siege.weapon = null;
  enemyTank.weapon = null;
  for (let i = 0; i < Math.ceil(3.2 / SIM_DT); i++) sim.step(SIM_DT);
  assert.equal(sim.visionReveals.length, 0, 'visionReveals decay and expire cleanly');
  const deltaSnap = sim.packNetSnapshot(0, fullSnap) as unknown as NetDeltaSnapshot;
  const rebuilt = reconstructFullNetSnapshot(fullSnap, deltaSnap);
  assert.equal(rebuilt.visionReveals?.length, 0, 'delta snapshot clears expired visionReveals');
});
