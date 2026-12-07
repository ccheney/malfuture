import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { PRESETS, assertCoverRows } from './mapAuditCoverShared.js';

// Cover field audit rows (#112), kept out of the long map audit sweep.
// Every preset has at least one field; every field set is fair to every spawn: the spread of each
// spawn's walk distance to its nearest field, (max - min) / mean, is at most 0.15 (#64).

test('cover audit (#112): every preset at its played seed has a fair cover field', { timeout: 120000 }, () => {
  assert.equal(PRESETS.length, 21);
  for (const preset of PRESETS) {
    const map = generateMap(preset.id);
    assertCoverRows(`${preset.id}`, map, auditMap(map), true);
  }
});
