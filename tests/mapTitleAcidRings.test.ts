// Battlefield column map title fit, and Acid Seep Surge rings anchored to the world.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getAcidSurgeFocus } from '../src/engine/expansionRenderer.js';
import { cssRuleBody, cssRules, readRepoFile } from './uiBatchHelpers.js';

const MAP_SHEETS = ['lobbyMaps.css', 'multiplayer.css', 'responsive.css'] as const;

function rulesFor(sheet: string, selector: string): string[] {
  return cssRules(readRepoFile('styles', 'hud', sheet))
    .filter((r) => r.selectors.includes(selector))
    .map((r) => r.body);
}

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
  assert.match(canvas, /width:\s*100%/);
  assert.match(canvas, /height:\s*100%/);
  assert.match(canvas, /object-fit:\s*contain/, 'the square bitmap scales to fit whatever box it gets');
  assert.match(cssRuleBody(css, '#lobby-preview-name'), /line-height:\s*1\.25/, 'caps are not clipped');
});

test('room and breakpoint overrides never pin the preview canvas to a fixed size', () => {
  for (const sheet of MAP_SHEETS) {
    for (const body of rulesFor(sheet, "#match-setup[data-room='true'] #lobby-map-preview")) {
      assert.doesNotMatch(body, /(?:^|[\s;])(?:width|height):\s*\d+px/, `${sheet}: room canvas scales to its box`);
    }
    for (const body of rulesFor(sheet, '#lobby-map-preview')) {
      assert.doesNotMatch(body, /(?:^|[\s;])(?:width|height):\s*\d+px/, `${sheet}: canvas scales to its box`);
    }
  }
  const roomBox = rulesFor('multiplayer.css', "#match-setup[data-room='true'] .fs-pv");
  assert.ok(
    roomBox.some((b) => /height:\s*308px/.test(b)),
    'the room preview box stays capped at 308px'
  );
});

test('Map Browser detail title and tag keep their line boxes while the panel scrolls', () => {
  const css = readRepoFile('styles', 'hud', 'lobbyMaps.css');
  for (const sel of ['.maps-detail-map > .fs-mnm', '.maps-detail-map > .fs-mtg']) {
    const bodies = rulesFor('lobbyMaps.css', sel);
    assert.ok(
      bodies.some((b) => /flex:\s*none/.test(b)),
      `${sel} does not shrink`
    );
  }
  assert.match(cssRuleBody(css, '.maps-detail-map'), /overflow-y:\s*auto/);
});

test('acid surge effects anchor to the surge focal spot, never the camera', () => {
  assert.deepEqual(
    getAcidSurgeFocus({ cinematic: null, activeDisaster: { type: 'acid_surge', wx: 259, wz: 319 } }),
    { x: 259, z: 319 },
    'getVisualState reports the focal spot as wx/wz'
  );
  assert.deepEqual(
    getAcidSurgeFocus({
      cinematic: { active: true, type: 'acid_surge', focusX: 372, focusZ: 372 },
      activeDisaster: { type: 'acid_surge', wx: 380, wz: 384 },
    }),
    { x: 380, z: 384 },
    'the unclamped focal spot wins over the clamped cinematic focus, so the rings hold still when it ends'
  );
  assert.deepEqual(
    getAcidSurgeFocus({
      cinematic: { active: true, type: 'acid_surge', focusX: 12, focusZ: 34 },
      activeDisaster: { type: 'acid_surge' },
    }),
    { x: 12, z: 34 },
    'cinematic focus when the focal spot is unknown'
  );
  assert.equal(
    getAcidSurgeFocus({ activeDisaster: { type: 'ion_storm', wx: 1, wz: 2 } }),
    null,
    'another disaster is no anchor'
  );
  assert.equal(getAcidSurgeFocus({ activeDisaster: null }), null, 'no known surge, no effect');
  assert.equal(getAcidSurgeFocus(null), null);

  const src = readRepoFile('src', 'engine', 'expansionRenderer.ts');
  const acidSites = [...src.matchAll(/acidSurgeActive/g)].map((m) => m.index);
  assert.ok(acidSites.length >= 2, 'rings and mist both gate on the surge');
  for (const at of acidSites) {
    const block = src.slice(at, at + 600);
    assert.match(block, /getAcidSurgeFocus\(/, 'each acid effect takes its centre from the shared anchor');
    assert.doesNotMatch(block, /camera\??\.target[XZ]/, 'no acid effect centres on the camera target');
  }
});
