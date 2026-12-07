// Battlefield column map title fit, and Acid Seep Surge rings anchored to the world.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getAcidSurgeFocus } from '../src/engine/expansionRenderer.js';
import { cssRuleBody, readRepoFile } from './uiBatchHelpers.js';

test('Battlefield preview gives up height before the map name, tag and specs do', () => {
  const css = readRepoFile('styles', 'hud', 'lobbyMaps.css');
  const pv = cssRuleBody(css, '.fs-pv');
  assert.match(pv, /flex:\s*0 1 auto/, 'the square preview may shrink');
  assert.match(pv, /min-height:\s*140px/);
  assert.match(
    cssRuleBody(css, '.fs-mapc > .fs-mnm,\n.fs-mapc > .fs-mtg,\n.fs-mapc > .fs-spec,\n.fs-mapc > .fs-mdesc'),
    /flex:\s*none/,
    'text rows never shrink below their line boxes'
  );
  const canvas = cssRuleBody(css, '#lobby-map-preview');
  assert.match(canvas, /aspect-ratio:\s*1/, 'the canvas stays square inside a shorter box');
  assert.match(canvas, /max-width:\s*100%/);
  assert.match(cssRuleBody(css, '#lobby-preview-name'), /line-height:\s*1\.25/, 'caps are not clipped');
});

test('acid surge effects anchor to the surge focal spot, never the camera', () => {
  assert.deepEqual(
    getAcidSurgeFocus({ cinematic: { active: true, type: 'acid_surge', focusX: 12, focusZ: 34 } }),
    { x: 12, z: 34 },
    'cinematic focus while it plays'
  );
  assert.deepEqual(
    getAcidSurgeFocus({ cinematic: null, activeDisaster: { type: 'acid_surge', wx: 259, wz: 319 } }),
    { x: 259, z: 319 },
    'getVisualState reports the focal spot as wx/wz'
  );
  assert.equal(
    getAcidSurgeFocus({ activeDisaster: { type: 'ion_storm', wx: 1, wz: 2 } }),
    null,
    'another disaster is no anchor'
  );
  assert.equal(getAcidSurgeFocus({ activeDisaster: null }), null, 'no known surge, no effect');
  assert.equal(getAcidSurgeFocus(null), null);

  const src = readRepoFile('src', 'engine', 'expansionRenderer.ts');
  assert.doesNotMatch(src, /cin\.focusX\s*:\s*\(camera/, 'rings no longer fall back to the camera target');
  assert.equal((src.match(/getAcidSurgeFocus\(dVis\)/g) || []).length, 2, 'rings and mist share the anchor');
});
