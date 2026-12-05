import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { WAVE7_CRASHED_HULK_PARTS } from '../src/assets/cityPropsWave7.js';
import { isCityBuildingProp } from '../src/engine/render/programsAndBuffers.js';
import { EXPANSION_PROP_SPECS } from '../src/game/sim/propsAndCraters.js';
import { Simulation } from '../src/game/simulation.js';
import { PRESET_MAP_THEMES } from '../src/game/map/mapThemes.js';
import { getSceneKitById } from '../src/game/map/sceneKits/index.js';
import { SCENIC_KITS_PER_MAP_MAX, SHARED_SMALL_KIT_IDS } from '../src/game/map/sceneKits/selection.js';

const PRESET_IDS = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);

// Phase 3 (#78, #55): each preset's scenes come from its MapTheme. Kits outside the theme stand only
// where they dress an anchor the map has (tunnel, edge portal, severed link, highway junction) or come
// from the shared small-kit tail, which is drawn after the theme's kits; the hero kit has at least one
// site; 12 to 14 scenic kits are used. Every failing preset is listed.
const PRESET_SCENIC_KITS_MIN = 12;
test('Phase 3 (#78): every preset draws its scenes from its MapTheme, places its hero and uses 12-14 kits', () => {
  const failures = [];
  for (const mapId of PRESET_IDS) {
    const theme = PRESET_MAP_THEMES[mapId];
    assert.ok(theme, `${mapId}: has a MapTheme`);
    const map = generateMap(mapId);
    assert.equal(map.mapTheme, theme, `${mapId}: map.mapTheme is its preset theme`);
    const inTheme = new Set([...theme.kits, theme.hero, ...SHARED_SMALL_KIT_IDS]);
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
    if (kits < PRESET_SCENIC_KITS_MIN || kits > SCENIC_KITS_PER_MAP_MAX) {
      failures.push(`${mapId}: ${kits} scenic kits, outside ${PRESET_SCENIC_KITS_MIN}-${SCENIC_KITS_PER_MAP_MAX}`);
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

// #66: the crashed ship's hulk parts are wreckage drawn at 1.0x with no building glow, and each blocks
// the 3x3 tiles its hull covers instead of one tile.
test('Phase 3 (#66, #76): crashed hulk parts are non-building props that block the tiles their hull covers', () => {
  for (const part of WAVE7_CRASHED_HULK_PARTS) {
    assert.equal(isCityBuildingProp(part), false, `${part}: must not draw as a building`);
    assert.equal(EXPANSION_PROP_SPECS[part].footprint, 3, `${part}: 3x3 footprint`);
  }
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const hulks = sim.destructibleProps.filter((p) => WAVE7_CRASHED_HULK_PARTS.includes(p.type));
  assert.ok(hulks.length >= 1, 'rustbasin places its crashed ship');
  const size = Math.round(Math.sqrt(sim.map.walkGrid.length));
  for (const p of hulks) {
    assert.ok(p.blockedTiles.length > 1 && p.blockedTiles.length <= 9, `${p.type}: blocks ${p.blockedTiles.length}`);
    const t = sim.map.worldToTile(p.x, p.z);
    for (const idx of p.blockedTiles) {
      const tx = idx % size;
      const tz = Math.floor(idx / size);
      assert.ok(Math.abs(tx - t.tx) <= 1 && Math.abs(tz - t.tz) <= 1, `${p.type}: blocked tile inside its 3x3`);
    }
  }
});
