import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { PRESET_MAP_THEMES } from '../src/game/map/mapThemes.js';
import { getSceneKitById } from '../src/game/map/sceneKits/index.js';
import { SCENIC_KITS_PER_MAP_MAX, SCENIC_KITS_PER_MAP_MIN } from '../src/game/map/sceneKits/selection.js';

const PRESET_IDS = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);

// Phase 3 (#78): each preset's scenes come from its MapTheme. Kits outside the theme stand only where
// they dress an anchor the map has (tunnel, edge portal, severed link, highway junction); the hero
// kit has at least one site; 10 to 14 scenic kits are used. Every failing preset is listed.
test('Phase 3 (#78): every preset draws its scenes from its MapTheme, places its hero and uses 10-14 kits', () => {
  const failures = [];
  for (const mapId of PRESET_IDS) {
    const theme = PRESET_MAP_THEMES[mapId];
    assert.ok(theme, `${mapId}: has a MapTheme`);
    const map = generateMap(mapId);
    assert.equal(map.mapTheme, theme, `${mapId}: map.mapTheme is its preset theme`);
    const inTheme = new Set([...theme.kits, theme.hero]);
    const scenic = (map.sceneSites || []).filter((s) => !s.rule && !s.hazardKind);
    const outside = [
      ...new Set(
        scenic.filter((s) => !inTheme.has(s.kitId) && !getSceneKitById(s.kitId)?.anchorBind).map((s) => s.kitId)
      ),
    ];
    if (outside.length > 0) failures.push(`${mapId}: kits outside theme ${theme.id}: ${outside.join(', ')}`);
    const heroSites = scenic.filter((s) => s.kitId === theme.hero).length;
    if (heroSites < 1) failures.push(`${mapId}: hero kit ${theme.hero} has no site`);
    const kits = new Set(scenic.map((s) => s.kitId)).size;
    if (kits < SCENIC_KITS_PER_MAP_MIN || kits > SCENIC_KITS_PER_MAP_MAX) {
      failures.push(`${mapId}: ${kits} scenic kits, outside ${SCENIC_KITS_PER_MAP_MIN}-${SCENIC_KITS_PER_MAP_MAX}`);
    }
  }
  assert.deepEqual(failures, [], `presets off their MapTheme:\n${failures.join('\n')}`);
});

// Phase 3 (#81): every preset spawn's default 16:9 start frame shows a lit scene's skyline sign at or
// beyond the base stand-off. The composer reserves one per spawn before the general fill; there is no
// nearer pass and no fallback mast. Every failing spawn is listed.
test('Phase 3 (#81): every preset spawn starts with a lit skyline sign in frame beyond the base stand-off', () => {
  const failures = [];
  for (const mapId of PRESET_IDS) {
    const map = generateMap(mapId);
    const report = auditMap(map);
    if (report.startViewSpawnsFilled !== map.spawns.length) {
      failures.push(`${mapId}: ${report.startViewSpawnsFilled}/${map.spawns.length} spawns`);
    }
  }
  assert.deepEqual(failures, [], `presets with an empty start view:\n${failures.join('\n')}`);
});
