import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'vite-plus/test';
import { MAPS } from '../src/game/config.js';
import { generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import {
  generateMapData,
  keepMap,
  keptMap,
  lobbyMap,
  mapKey,
  matchMap,
  type MapRequest,
} from '../src/game/matchMap.js';

/** A match's copy gets its functions after everything else, which tells it from a map just generated. */
const copied = (...request: MapRequest) => typeof Object.values(matchMap(...request)).at(-1) === 'function';

test('lobby preview: the opening match lends its map, untouched by the match', () => {
  const map = matchMap('rustbasin', resolveMapSeed('rustbasin'), { players: 2 });
  map.heights.fill(9);
  map.initialCrystals[0].amount = -1;
  const preview = lobbyMap('rustbasin');
  assert.equal(preview, keptMap(mapKey('rustbasin')), 'no second map');
  assert.ok(isDeepStrictEqual(preview, generateMapData('rustbasin')));
});

test('lobby preview: the map it draws is the one a match then copies', () => {
  assert.equal(copied('caldera'), false);
  keepMap(mapKey('bridgehead'), generateMapData('bridgehead'));
  assert.equal(copied('bridgehead', resolveMapSeed('bridgehead'), { players: 2 }), true);

  // The match passes along everything the lobby knows of a drawn map, and names its seed twice.
  const drawn = { players: 3, theme: 'wasteland', resources: 'rich', urbanDensity: 'dense', waterLevel: 'dry' };
  lobbyMap('procedural', 5, { ...drawn, seed: 5 });
  const wanted = { enabled: true, seedText: '5', ...drawn, seed: 5 };
  assert.equal(copied('procedural', 5, wanted), true);
  for (const other of [{ players: 4 }, { theme: 'megacity' }, { resources: 'scarce' }, { urbanDensity: 'sparse' }]) {
    assert.notEqual(mapKey('procedural', 5, { ...wanted, ...other }), mapKey('procedural', 5, wanted));
  }
  assert.notEqual(mapKey('procedural', 5, { ...wanted, waterLevel: 'islands' }), mapKey('procedural', 5, wanted));
  assert.notEqual(mapKey('procedural', 6, wanted), mapKey('procedural', 5, wanted));
});

test('lobby preview: a map made any other way is not reused', () => {
  const usual = mapKey('monolith_citadel', undefined, { players: 3, siegeSplit: '1v2' });
  assert.notEqual(mapKey('monolith_citadel', undefined, { players: 3, siegeSplit: '2v1' }), usual);
  assert.notEqual(mapKey('monolith_citadel', undefined, { players: 4, siegeSplit: '1v2' }), usual);
  assert.notEqual(mapKey('monolith_citadel', 7, { players: 3, siegeSplit: '1v2' }), usual);
  // A map that is not in the catalog can read its seed from either place.
  assert.notEqual(mapKey('elsewhere', undefined, { seed: 1 }), mapKey('elsewhere', undefined, { seed: 2 }));
  assert.notEqual(mapKey('elsewhere', 1), mapKey('elsewhere'));
});

test('lobby preview: naming the usual number of players gives the same map', () => {
  for (const [id, { players, expansion }] of Object.entries(MAPS)) {
    if (id === 'procedural' || expansion) continue;
    assert.equal(mapKey(id, undefined, { players }), mapKey(id));
    const [named, usual] = [{ players, previewOnly: true }, { previewOnly: true }].map((opts) => {
      const { heights, biomes, walkGrid, buildGrid, initialCrystals, salvageNodes, spawns, worldGraph } = generateMap(
        id,
        undefined,
        opts
      );
      return { heights, biomes, walkGrid, buildGrid, initialCrystals, salvageNodes, spawns, worldGraph };
    });
    assert.ok(isDeepStrictEqual(named, usual), id);
  }
});

test('lobby preview: only the last few maps are kept', () => {
  const ids = ['one', 'two', 'three', 'four', 'five'];
  for (const id of ids.slice(0, 4)) keepMap(id, {} as never);
  assert.ok(keptMap('one'), 'looking at a map makes it the newest');
  keepMap('five', {} as never);
  assert.deepEqual(
    ids.filter((id) => keptMap(id)),
    ['one', 'three', 'four', 'five']
  );
});
