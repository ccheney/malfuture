import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAPS } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { DialogsController } from '../src/ui/dialogs.js';

const { adoptPreviewMap, _getCachedPreviewMap } = DialogsController.prototype;

const lobby = () => ({
  _previewMapCache: new Map<string, ReturnType<DialogsController['_getCachedPreviewMap']>>(),
  _getActivePlayerCount: () => 2,
  adoptPreviewMap,
  _getCachedPreviewMap,
});

test('lobby preview: the opening match lends its map, and the lobby draws the same picture', () => {
  const reused = lobby();
  const map = generateMap('rustbasin', 104729, { players: 2 });
  reused.adoptPreviewMap(map, 2);
  assert.equal(reused._previewMapCache.size, 1);
  const preview = reused._getCachedPreviewMap('rustbasin');
  assert.equal(reused._previewMapCache.size, 1, 'no second map');

  const generated = lobby()._getCachedPreviewMap('rustbasin');
  for (const key of Object.keys(preview) as Array<keyof typeof preview>) {
    assert.deepEqual(preview[key], generated[key], key);
  }

  map.heights.fill(9);
  map.initialCrystals[0].amount = -1;
  assert.deepEqual(preview.heights, generated.heights, 'the match cannot change the preview');
  assert.deepEqual(preview.initialCrystals, generated.initialCrystals);
});

test('lobby preview: a map made any other way is not reused', () => {
  const self = lobby();
  self.adoptPreviewMap(generateMap('rustbasin', 7), 2);
  self.adoptPreviewMap(generateMap('resonator_spire', undefined, { players: 1 }), 1);
  self.adoptPreviewMap(generateMap('procedural', 5, { players: 2 }), 2);
  // This one is drawn for however many players the lobby has, here two.
  const seats = MAPS.helios_commons.players;
  self.adoptPreviewMap(generateMap('helios_commons', undefined, { players: seats }), seats);
  assert.equal(self._previewMapCache.size, 0);
});
