import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation, type SimFog } from '../src/game/simulation.js';
import { must } from './simBatchHelpers.js';

function makeSim(): Simulation {
  return new Simulation({ mapId: 'rustbasin', playerFaction: 'rustborn', aiFaction: 'aurelia', enableAI: false });
}

/**
 * A tile `dist` tiles from `team`'s yard that none of that team's structures can see by its own sight,
 * so only the influence ring can reveal it. The team's units are removed so they reveal nothing.
 */
function blindSpotNearYard(sim: Simulation, team: number, dist: number): { tx: number; tz: number } {
  for (const u of sim.units) if (u.team === team) u.hp = 0;
  const yard = must(
    sim.buildings.find((b) => b.team === team && b.type === 'yard'),
    'team yard'
  );
  const cx = yard.tx + yard.w * 0.5;
  const cz = yard.tz + yard.h * 0.5;
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    const tx = Math.floor(cx + Math.cos(ang) * dist);
    const tz = Math.floor(cz + Math.sin(ang) * dist);
    if (tx < 2 || tz < 2 || tx >= MAP_SIZE - 2 || tz >= MAP_SIZE - 2) continue;
    const seenBySight = sim.buildings.some((b) => {
      if (b.team !== team || b.hp <= 0) return false;
      const d = Math.hypot(tx + 0.5 - (b.tx + b.w * 0.5), tz + 0.5 - (b.tz + b.h * 0.5));
      return d <= (b.sight || 8) + 1;
    });
    if (!seenBySight) return { tx, tz };
  }
  return assert.fail('no blind spot inside the yard influence ring');
}

function isVisible(fog: SimFog, at: { tx: number; tz: number }): boolean {
  return fog.grid[at.tz * MAP_SIZE + at.tx] === FOG_VISIBLE;
}

function spawnAt(sim: Simulation, team: number, at: { tx: number; tz: number }): void {
  must(sim.spawnUnit(team, 'droid', (at.tx + 0.5) * TILE_SIZE, (at.tz + 0.5) * TILE_SIZE, 0), 'unit spawned');
}

test('an enemy inside the base influence ring is visible before it nears a structure', () => {
  const sim = makeSim();
  const lt = sim.localTeam ?? 0;
  const enemyTeam = lt === 0 ? 1 : 0;
  // The yard's sight (11 tiles) is half its influence radius (22): 17 tiles out is ring, not sight.
  const spot = blindSpotNearYard(sim, lt, 17);
  spawnAt(sim, enemyTeam, spot);
  sim._updateFog();
  assert.equal(isVisible(sim.fog, spot), true, 'the local player sees an enemy inside the ring');

  const outside = blindSpotNearYard(sim, lt, 30);
  sim._updateFog();
  assert.equal(isVisible(sim.fog, outside), false, 'vision still ends at the edge of the ring');
});

test('AI teams see their own influence ring too', () => {
  const sim = makeSim();
  const lt = sim.localTeam ?? 0;
  const aiTeam = lt === 0 ? 1 : 0;
  const spot = blindSpotNearYard(sim, aiTeam, 17);
  spawnAt(sim, lt, spot);
  const fog = sim.updateTeamFog(aiTeam);
  assert.notEqual(fog, sim.fog, 'the AI team has its own fog');
  assert.equal(isVisible(fog, spot), true);
});
