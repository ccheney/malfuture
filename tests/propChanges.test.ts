import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { instancedBatchesMethods } from '../src/engine/render/instancedBatches.js';
import { composeNeighborhoods, ScenicLot } from '../src/engine/render/neighborhoods.js';
import type { RenderMapLike } from '../src/engine/render/programsAndBuffers.js';
import { SIM_DT } from '../src/game/config.js';
import { propsChangedSince, publishPropChange } from '../src/game/sim/propChanges.js';
import { Simulation } from '../src/game/simulation.js';

type Sync = typeof instancedBatchesMethods._syncDynamicProps;

test('prop history ends at version steps with no prop, and at its limit', () => {
  const sim = { map: {}, propsVersion: 1 };
  assert.equal(propsChangedSince(sim.map, 1, 1), null);
  const props = Array.from({ length: 80 }, (_, i) => ({ i }));
  for (let i = 0; i < 3; i++) publishPropChange(sim, props[i]);
  assert.equal(sim.propsVersion, 4);
  assert.deepEqual(propsChangedSince(sim.map, 1, 4), [props[0], props[1], props[2]]);
  assert.deepEqual(propsChangedSince(sim.map, 3, 4), [props[2]]);
  assert.equal(propsChangedSince(sim.map, 0, 4), null, 'a view from before the first change');
  assert.equal(propsChangedSince(sim.map, -1, 4), null, 'a new view');
  assert.equal(propsChangedSince(sim.map, 5, 4), null, 'a view of another timeline');
  assert.equal(propsChangedSince({}, 3, 4), null, 'another map');

  sim.propsVersion++; // a dev tool that edits props itself
  assert.equal(propsChangedSince(sim.map, 4, 5), null);
  sim.propsVersion = 40; // a restored replay
  assert.equal(propsChangedSince(sim.map, 4, 40), null);
  publishPropChange(sim, props[3]);
  assert.equal(propsChangedSince(sim.map, 4, 41), null);
  assert.deepEqual(propsChangedSince(sim.map, 40, 41), [props[3]]);

  for (const prop of props) publishPropChange(sim, prop);
  assert.deepEqual(propsChangedSince(sim.map, 121 - 64, 121), props.slice(16));
  assert.equal(propsChangedSince(sim.map, 121 - 65, 121), null);
});

// Most of the garden map's buildings are drawn as stand-in models that wrap the map's own prop.
test.each(['rustbasin', 'helios_commons'])(
  'refreshing only changed props matches rechecking all of them: %s',
  (mapId) => {
    const sim = new Simulation({ mapId, enableAI: false });
    const guest = new Simulation({ mapId, enableAI: false, isNetClient: true });
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;

    let refreshed = 0;
    const view = (world: Simulation, recheck: boolean) => {
      const scenery = composeNeighborhoods(world.map as unknown as RenderMapLike);
      assert.ok(scenery.filter((p) => p instanceof ScenicLot).length > 100, 'stand-ins are in play');
      const groups = new Map<string, typeof scenery>();
      for (const p of scenery) {
        const list = groups.get(p.type);
        if (list) list.push(p);
        else groups.set(p.type, [p]);
      }
      const batches = [...groups].map(([type, props]) => {
        const chunks = [];
        for (let i = 0; i < props.length; i += 24) {
          const part = props.slice(i, i + 24);
          chunks.push({ props: part, data: new Float32Array(part.length * 8) });
        }
        return { type, chunks, scaleMult: 1.2, _dirty: false };
      });
      const ctx = { _propBatches: batches, _lastPropsVersion: -1 };
      const sync = () => {
        if (recheck) ctx._lastPropsVersion = -1;
        else if (propsChangedSince(world.map, ctx._lastPropsVersion, world.propsVersion)) refreshed++;
        instancedBatchesMethods._syncDynamicProps.call(
          ctx as unknown as ThisParameterType<Sync>,
          world as unknown as Parameters<Sync>[0]
        );
      };
      // Hidden rows are never drawn, so only their scale matters.
      const drawn = () =>
        batches.map((b) => b.chunks.map((c) => c.data.map((v, i) => (c.data[i - (i % 8) + 3] || i % 8 === 3 ? v : 0))));
      return { sync, drawn };
    };
    const pairs = [sim, guest].map((world) => ({ live: view(world, false), full: view(world, true) }));
    const slow = view(sim, false); // draws rarely, so it falls behind the history
    const compare = (step: string) => {
      pairs.forEach(({ live, full }, i) => {
        live.sync();
        full.sync();
        assert.deepEqual(live.drawn(), full.drawn(), `${step}, ${i ? 'guest' : 'host'}`);
      });
    };
    compare('start');

    const standing = () => sim.destructibleProps.filter((p) => p.state === 'intact');
    const before = standing().length;
    let frame = sim.captureKeyframe();
    let placed = 0;
    for (let step = 0; step < 90; step++) {
      const props = standing();
      for (let n = random(4); n > 0; n--) sim.damageProp(props[random(props.length)], 1e6, null);
      if (step % 6 === 5) {
        const p = props[random(props.length)];
        const { tx, tz } = sim.map.worldToTile(p.x, p.z);
        if (sim.placeBuilding(0, 'power', tx, tz, { free: true, ignoreInfluence: true })) placed++;
      }
      if (step === 40) frame = sim.captureKeyframe();
      if (step === 60) assert.ok(sim.restoreKeyframe(frame));
      for (let n = random(8); n > 0; n--) sim.step(SIM_DT);
      guest.applyNetSnapshot(sim.packNetSnapshot(0));
      guest.step(SIM_DT);
      if (step % 3) compare(`step ${step}`);
      if (step % 45 === 44) {
        slow.sync();
        pairs[0].full.sync();
        assert.deepEqual(slow.drawn(), pairs[0].full.drawn(), `slow view, step ${step}`);
      }
    }
    assert.ok(placed > 3, `buildings crushed some props (${placed})`);
    assert.ok(before - standing().length > 60, 'enough props fell');
    assert.ok(guest.destructibleProps.some((p) => p.state === 'destroyed'));
    assert.ok(refreshed > 40, `most updates took the short path (${refreshed})`);
  }
);
