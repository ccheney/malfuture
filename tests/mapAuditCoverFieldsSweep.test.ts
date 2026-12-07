import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { PROCEDURAL_SWEEP, assertCoverRows } from './mapAuditCoverShared.js';

// Cover field fairness row (#112) on the 24 curated procedural sweep configs, kept out of the long map audit sweep.

test(
  'cover audit (#112): the fairness row holds on the curated procedural sweep configs wherever a field exists',
  { timeout: 120000 },
  () => {
    assert.equal(PROCEDURAL_SWEEP.length, 24);
    for (const cfg of PROCEDURAL_SWEEP) {
      const map = generateMap('procedural', cfg.seed, cfg);
      assertCoverRows(`procedural(${cfg.seed})`, map, auditMap(map), false);
    }
  }
);
