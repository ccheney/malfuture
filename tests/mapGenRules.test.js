import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { Simulation } from '../src/game/simulation.js';

// Phase 2b (#56-#64) scene rule map tests: rule anchors, the contested set and tunnel portals.

test('Phase 2b (#56-#59): mirrored tech landmarks, contested fortified ruins, pump-paired cryo leaks & crossing audit rows', () => {
  for (const mapId of ['rustbasin', 'orbital_graveyard', 'terrace_mesa']) {
    const map = generateMap(mapId, resolveMapSeed(mapId));
    const report = auditMap(map);
    const pCount = map.spawns.length;

    const subs = map.techLandmarks.filter((l) => l.type === 'substation');
    const wps = map.techLandmarks.filter((l) => l.type === 'watch_post');
    assert.equal(subs.length, pCount, `${mapId}: expected 1 substation per player`);
    assert.equal(wps.length, pCount, `${mapId}: expected 1 watch_post per player`);
    assert.equal(new Set(map.techLandmarks.map((l) => l.id)).size, map.techLandmarks.length);

    const ruins = map.garrisons.filter((g) => g.type === 'fortified_ruin');
    assert.ok(ruins.length >= 2 && ruins.length <= 3, `${mapId}: expected 2-3 fortified_ruin anchors`);
    for (const r of ruins) {
      assert.equal(r.maxOccupants, 3, `${mapId}: fortified_ruin maxOccupants must be 3`);
      const anchor = report.anchorFairness.anchors.find((a) => a.kind === 'garrison' && a.id === r.id);
      assert.ok(anchor, `${mapId}: missing fairness report entry for ${r.id}`);
      assert.ok(anchor.nearestSpawnDistance >= 18, `${mapId}: ${r.id} spawn standoff >= 18t`);
      assert.ok(
        anchor.contestedDiffRatio <= 0.15,
        `${mapId}: ${r.id} contestedDiff <= 15% (${anchor.contestedDiffRatio})`
      );
    }

    const hazardSites = new Set(
      map.sceneSites.filter((s) => s.rule?.host === 'hazardSource').map((s) => String(s.anchorId))
    );
    for (const cl of map.cryoLeaks || []) {
      assert.ok(
        Number.isFinite(cl.pumpTx) && Number.isFinite(cl.pumpTz),
        `${mapId}: cryoLeak ${cl.id} needs pumpTx/Tz`
      );
      assert.ok(hazardSites.has(String(cl.id)), `${mapId}: cryoLeak ${cl.id} must be hosted by hazardSource rule site`);
    }

    assert.equal(report.cutCrossingsDisconnectingSpawnsCount, 0, `${mapId}: no crossing may cut two spawns apart`);
    assert.equal(report.crossingsNamedByNoLink, 0, `${mapId}: every span and tunnel is named by a link crossing`);
  }
});

/** Steps of the shortest 8-neighbour walk from `from` to `to` on `walk` (no corner cutting), -1 if none. */
function walkSteps(walk, size, from, to, allow = null) {
  const dist = new Int32Array(size * size).fill(-1);
  const queue = [from];
  dist[from] = 0;
  for (let h = 0; h < queue.length; h++) {
    const c = queue[h];
    if (c === to) return dist[c];
    const x = c % size;
    const z = (c - x) / size;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const nx = x + dx;
      const nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const n = nz * size + nx;
      if (dist[n] >= 0 || walk[n] !== 1 || (allow && !allow.has(n))) continue;
      if (dx && dz && (walk[z * size + nx] !== 1 || walk[nz * size + x] !== 1)) continue;
      dist[n] = dist[c] + 1;
      queue.push(n);
    }
  }
  return -1;
}

// #59: a collapsed portal closes the tunnel across its width and severs exactly the link through it.
// Measured on orbital_graveyard (the only preset with tunnels): the portal-to-portal walk goes from
// 6 to 73 steps on tunnel_0 and 8 to 30 on tunnel_1. With only the centreline blocked it went to 8
// and 10 (units walked round the blocked tiles inside the tunnel) and 3-4 more links were severed.
test('Phase 2b (#59): a collapsed tunnel blocks its whole footprint, severs one link, and clearing restores both', () => {
  const tunnelPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural').filter(
    (m) => (generateMap(m.id, resolveMapSeed(m.id)).tunnels || []).length > 0
  );
  assert.ok(tunnelPresets.length >= 1, 'expected at least one preset with tunnels');
  for (const { id: mapId } of tunnelPresets) {
    const sim = new Simulation({ mapId, seed: resolveMapSeed(mapId), enableAI: false });
    const { map, worldMechanics: wm } = sim;
    const size = Math.round(Math.sqrt(map.walkGrid.length));
    const severedCount = () => map.worldGraph.links.filter((l) => l.state === 'severed').length;
    for (const tunnel of map.tunnels) {
      const choke = wm.collapsibleChokes.find((c) => c.id === tunnel.id);
      assert.ok(choke, `${mapId}: ${tunnel.id} has a collapsible choke`);
      assert.equal(choke.kind, 'tunnel');
      const footprint = new Set(choke.tiles.map((t) => t.tz * size + t.tx));
      for (const t of tunnel.tiles) {
        assert.ok(footprint.has(t.tz * size + t.tx), `${mapId}: ${tunnel.id} footprint holds its centreline`);
      }
      const first = tunnel.tiles[0];
      const last = tunnel.tiles[tunnel.tiles.length - 1];
      const endA = first.tz * size + first.tx;
      const endB = last.tz * size + last.tx;
      // Portal tiles: the first walkable tile outside the footprint beyond each end of the centreline.
      const sx = Math.sign(last.tx - first.tx);
      const sz = Math.sign(last.tz - first.tz);
      const outside = (t, dir) => {
        for (let k = 1; k <= 5; k++) {
          const idx = (t.tz + sz * k * dir) * size + (t.tx + sx * k * dir);
          if (!footprint.has(idx) && map.walkGrid[idx] === 1) return idx;
        }
        return -1;
      };
      const portalA = outside(first, -1);
      const portalB = outside(last, 1);
      assert.ok(portalA >= 0 && portalB >= 0, `${mapId}: ${tunnel.id} has walkable ground beyond both portals`);

      const walkBefore = new Uint8Array(map.walkGrid);
      const severedBefore = severedCount();
      assert.ok(walkSteps(map.walkGrid, size, endA, endB, footprint) >= 0, `${mapId}: ${tunnel.id} open inside`);
      const stepsBefore = walkSteps(map.walkGrid, size, portalA, portalB);

      assert.equal(wm.collapseChoke(choke.id), true, `${mapId}: ${tunnel.id} collapses`);
      for (const idx of footprint) assert.equal(map.walkGrid[idx], 0, `${mapId}: ${tunnel.id} tile ${idx} blocked`);
      assert.equal(walkSteps(map.walkGrid, size, endA, endB, footprint), -1, `${mapId}: no path inside ${tunnel.id}`);
      const stepsAfter = walkSteps(map.walkGrid, size, portalA, portalB);
      assert.ok(
        stepsAfter === -1 || stepsAfter > stepsBefore + 10,
        `${mapId}: ${tunnel.id} portal-to-portal walk ${stepsBefore} -> ${stepsAfter} must be a detour`
      );
      assert.equal(severedCount(), severedBefore + 1, `${mapId}: ${tunnel.id} severs exactly one more link`);
      const cut = map.worldGraph.links.filter(
        (l) => l.state === 'severed' && l.crossings.some((cr) => cr.bridgeId === tunnel.id)
      );
      assert.equal(cut.length, 1, `${mapId}: the severed link is the one whose crossing names ${tunnel.id}`);

      assert.equal(wm.clearChoke(choke.id), true, `${mapId}: ${tunnel.id} clears`);
      assert.deepEqual(
        new Uint8Array(map.walkGrid),
        walkBefore,
        `${mapId}: clearing ${tunnel.id} restores the walk grid`
      );
      assert.equal(severedCount(), severedBefore, `${mapId}: clearing ${tunnel.id} restores the link`);
      assert.equal(cut[0].state, 'intact');
    }
  }
});
