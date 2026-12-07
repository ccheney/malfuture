import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { OCTO_DIRS } from '../src/game/map/constants.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { Simulation } from '../src/game/simulation.js';

// Phase 2b (#56-#64) scene rule map tests: rule anchors, the contested set and tunnel portals.

test('Phase 2b (#56-#59): mirrored tech landmarks, contested fortified ruins, pump-paired cryo leaks & crossing audit rows', () => {
  for (const mapId of ['rustbasin', 'orbital_graveyard', 'terrace_mesa']) {
    const map = generateMap(mapId, resolveMapSeed(mapId));
    const report = auditMap(map);
    const pCount = map.spawns.length;

    const techLandmarks = map.techLandmarks ?? [];
    const subs = techLandmarks.filter((l) => l.type === 'substation');
    const wps = techLandmarks.filter((l) => l.type === 'watch_post');
    assert.equal(subs.length, pCount, `${mapId}: expected 1 substation per player`);
    assert.equal(wps.length, pCount, `${mapId}: expected 1 watch_post per player`);
    assert.equal(new Set(techLandmarks.map((l) => l.id)).size, techLandmarks.length);

    const ruins = (map.garrisons ?? []).filter((g) => g.type === 'fortified_ruin');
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
      (map.sceneSites ?? []).filter((s) => s.rule?.host === 'hazardSource').map((s) => String(s.anchorId))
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
function walkSteps(walk: Uint8Array, size: number, from: number, to: number, allow: Set<number> | null = null): number {
  const dist = new Int32Array(size * size).fill(-1);
  const queue = [from];
  dist[from] = 0;
  for (let h = 0; h < queue.length; h++) {
    const c = queue[h];
    if (c === to) return dist[c];
    const x = c % size;
    const z = (c - x) / size;
    for (const [dx, dz] of OCTO_DIRS) {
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
// With the whole footprint closed, the portal-to-portal walk must grow by more than the tunnel's own
// width (footprint tiles over centreline tiles): a walk round a tunnel blocked on its centreline only
// went round inside it and added 2 steps. Measured at the played seeds, the same on master's generator:
// orbital_graveyard 6 -> 72, 7 -> 15 (tunnel_1, width 5: a short ridge with a walk round it) and 7 -> 24;
// resonator_spire 7 -> 22; terrace_mesa 7 -> 96. Every failing tunnel is listed.
test('Phase 2b (#59): a collapsed tunnel blocks its whole footprint, severs one link, and clearing restores both', () => {
  const tunnelPresets = MAP_CATALOG.filter((m) => m.id !== 'procedural').filter(
    (m) => (generateMap(m.id, resolveMapSeed(m.id)).tunnels || []).length > 0
  );
  assert.ok(tunnelPresets.length >= 1, 'expected at least one preset with tunnels');
  const failures: string[] = [];
  const check = (ok: boolean, msg: string): void => {
    if (!ok) failures.push(msg);
  };
  for (const { id: mapId } of tunnelPresets) {
    const sim = new Simulation({ mapId, seed: resolveMapSeed(mapId), enableAI: false });
    const { map, worldMechanics: wm } = sim;
    const size = Math.round(Math.sqrt(map.walkGrid.length));
    const wg = map.worldGraph as unknown as {
      links: Array<{ state: string; crossings: Array<{ bridgeId?: string | null }> }>;
    };
    const tunnels = (map.tunnels ?? []) as Array<{ id: string; tiles: Array<{ tx: number; tz: number }> }>;
    const chokes = wm.collapsibleChokes as unknown as Array<{
      id: string;
      kind: string;
      tiles: Array<{ tx: number; tz: number }>;
    }>;
    const collapseChoke = wm.collapseChoke as unknown as (id: string) => boolean;
    const clearChoke = wm.clearChoke as unknown as (id: string) => boolean;
    const severedCount = (): number => wg.links.filter((l) => l.state === 'severed').length;
    for (const tunnel of tunnels) {
      const choke = chokes.find((c) => c.id === tunnel.id);
      if (!choke) {
        failures.push(`${mapId}: ${tunnel.id} has no collapsible choke`);
        continue;
      }
      check(choke.kind === 'tunnel', `${mapId}: ${tunnel.id} choke kind ${choke.kind}`);
      const footprint = new Set(choke.tiles.map((t) => t.tz * size + t.tx));
      check(
        tunnel.tiles.every((t) => footprint.has(t.tz * size + t.tx)),
        `${mapId}: ${tunnel.id} footprint holds its centreline`
      );
      const width = Math.round(footprint.size / tunnel.tiles.length);
      const first = tunnel.tiles[0];
      const last = tunnel.tiles[tunnel.tiles.length - 1];
      const endA = first.tz * size + first.tx;
      const endB = last.tz * size + last.tx;
      // Portal tiles: the first walkable tile outside the footprint beyond each end of the centreline.
      const sx = Math.sign(last.tx - first.tx);
      const sz = Math.sign(last.tz - first.tz);
      const outside = (t: { tx: number; tz: number }, dir: number): number => {
        for (let k = 1; k <= 5; k++) {
          const idx = (t.tz + sz * k * dir) * size + (t.tx + sx * k * dir);
          if (!footprint.has(idx) && map.walkGrid[idx] === 1) return idx;
        }
        return -1;
      };
      const portalA = outside(first, -1);
      const portalB = outside(last, 1);
      if (portalA < 0 || portalB < 0) {
        failures.push(`${mapId}: ${tunnel.id} has no walkable ground beyond a portal`);
        continue;
      }

      const walkBefore = new Uint8Array(map.walkGrid);
      const severedBefore = severedCount();
      check(walkSteps(map.walkGrid, size, endA, endB, footprint) >= 0, `${mapId}: ${tunnel.id} not open inside`);
      const stepsBefore = walkSteps(map.walkGrid, size, portalA, portalB);

      if (!collapseChoke.call(wm, choke.id)) {
        failures.push(`${mapId}: ${tunnel.id} does not collapse`);
        continue;
      }
      const open = [...footprint].filter((idx) => map.walkGrid[idx] !== 0);
      check(open.length === 0, `${mapId}: ${tunnel.id} tiles ${open.join(', ')} still walkable`);
      check(walkSteps(map.walkGrid, size, endA, endB, footprint) === -1, `${mapId}: a path inside ${tunnel.id}`);
      const stepsAfter = walkSteps(map.walkGrid, size, portalA, portalB);
      check(
        stepsAfter === -1 || stepsAfter > stepsBefore + width,
        `${mapId}: ${tunnel.id} portal-to-portal walk ${stepsBefore} -> ${stepsAfter} is not a detour past its width ${width}`
      );
      check(severedCount() === severedBefore + 1, `${mapId}: ${tunnel.id} does not sever exactly one more link`);
      const cut = wg.links.filter((l) => l.state === 'severed' && l.crossings.some((cr) => cr.bridgeId === tunnel.id));
      check(cut.length === 1, `${mapId}: ${cut.length} severed links name ${tunnel.id}`);

      check(clearChoke.call(wm, choke.id) === true, `${mapId}: ${tunnel.id} does not clear`);
      const restored = new Uint8Array(map.walkGrid).every((v, i) => v === walkBefore[i]);
      check(restored, `${mapId}: clearing ${tunnel.id} does not restore the walk grid`);
      check(severedCount() === severedBefore, `${mapId}: clearing ${tunnel.id} does not restore the link`);
      check(cut.length !== 1 || cut[0].state === 'intact', `${mapId}: ${tunnel.id} link not intact after clearing`);
    }
  }
  assert.deepEqual(failures, [], `tunnel collapse:\n${failures.join('\n')}`);
});
