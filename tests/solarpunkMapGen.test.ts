import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import { runLegacyMapRecipe } from '../src/game/map/legacyMaps.js';
import { BIOME, computeRegularSpawns, hazardHueBandOf } from '../src/game/map/constants.js';
import { ALL_SOLARPUNK_PROP_SET, ALL_SOLARPUNK_PROP_TYPES } from '../src/game/map/solarpunkPools.js';
import { ALL_SOLARPUNK_SCENE_KITS } from '../src/game/map/sceneKits/solarpunkKits.js';
import { PRESET_MAP_THEMES } from '../src/game/map/mapThemes.js';

test('Helios Commons: all Solarpunk scene kit lights and emitters stay outside hazard hue bands', () => {
  const violations: string[] = [];
  for (const kit of ALL_SOLARPUNK_SCENE_KITS) {
    for (const light of kit.lights) {
      const band = hazardHueBandOf(light.color);
      if (band) violations.push(`${kit.id} light ${light.color} -> ${band}`);
    }
    for (const em of kit.emitters) {
      if (!em.color) continue;
      const band = hazardHueBandOf(em.color);
      if (band) violations.push(`${kit.id} emitter ${em.color} -> ${band}`);
    }
  }
  assert.deepEqual(violations, []);
});

test('Helios Commons: 5-player recipe builds true 72-degree regular pentagon with zero acid seep tiles', () => {
  const spawns5 = computeRegularSpawns(5, 53, 126, 144);
  assert.equal(spawns5.length, 5);
  const center = 72;
  const radii = spawns5.map((s) => Math.hypot(s.tx - center, s.tz - center));
  for (const r of radii) {
    assert.ok(Math.abs(r - 53) <= 1.2, `expected radius ~53, got ${r}`);
  }

  const recipe = runLegacyMapRecipe('helios_commons', 24101, 5, 144);
  assert.equal(recipe.spawns.length, 5);
  assert.equal(recipe.theme, 'solarpunk');
  let seepTiles = 0;
  for (let i = 0; i < recipe.genBiomes.length; i++) {
    if (recipe.genBiomes[i] === BIOME.SEEP) seepTiles++;
  }
  assert.equal(seepTiles, 0, 'helios_commons must contain zero BIOME.SEEP tiles');
  assert.equal(recipe.salvageNodes.length, 5, '5P layout has 5 symmetric mid-ring relays');
  assert.equal(recipe.expansionHints.explicitBridges?.length, 5, '5P layout has 5 radial canal bridges');
});

test('Helios Commons: 100% Solarpunk prop purity, all 48 sp* props placed, zero acid tiles, and clean audit across player counts', () => {
  const theme = PRESET_MAP_THEMES.helios_commons;
  assert.ok(theme, 'helios_commons theme registered');
  assert.equal(theme.assetPack, 'solarpunk');
  assert.deepEqual(theme.districtStyles, [11, 12, 13, 14]);
  assert.equal(theme.naturalSet, 'solarpunk_garden');
  assert.equal(theme.signTone, 'solarpunk');

  const forbiddenPlaceWords = /\b(slag|smelter|shanty|boneyard|bunker|fob|tollgate)\b/i;

  for (const players of [2, 3, 4, 5, 6]) {
    const map = generateMap('helios_commons', undefined, { players });
    assert.equal(map.spawns.length, players, `P=${players}: spawn count matches`);
    assert.equal(map.mapTheme?.assetPack, 'solarpunk', `P=${players}: solarpunk assetPack`);

    // Zero toxic acid biome tiles
    let seepCount = 0;
    for (let i = 0; i < map.biomes.length; i++) {
      if (map.biomes[i] === BIOME.SEEP) seepCount++;
    }
    assert.equal(seepCount, 0, `P=${players}: zero BIOME.SEEP tiles`);

    // 100% Solarpunk prop purity + all 48 canonical props placed
    const placedTypes = new Set(map.props.map((p) => p.type));
    const leakedCyberpunk = [...placedTypes].filter((t) => !ALL_SOLARPUNK_PROP_SET.has(t));
    assert.deepEqual(leakedCyberpunk, [], `P=${players}: zero cyberpunk prop leakage`);

    const missingSp = ALL_SOLARPUNK_PROP_TYPES.filter((t) => !placedTypes.has(t));
    assert.deepEqual(missingSp, [], `P=${players}: all 48 canonical Solarpunk prop IDs placed`);

    // Place names are authentically Solarpunk
    for (const place of map.worldGraph?.places || []) {
      assert.equal(
        forbiddenPlaceWords.test(place.name),
        false,
        `P=${players}: place name "${place.name}" must be Solarpunk`
      );
    }

    // Map audit invariants
    const report = auditMap(map);
    const scenicSites = (map.sceneSites || []).filter((s) => !s.rule && !s.hazardKind);
    const scenicKitCount = new Set(scenicSites.map((s) => s.kitId)).size;
    const heroSites = scenicSites.filter((s) => s.kitId === 'sp_helios_conservatory').length;

    assert.ok(heroSites >= 1, `P=${players}: hero kit placed (${heroSites})`);
    assert.ok(scenicKitCount >= 12 && scenicKitCount <= 14, `P=${players}: ${scenicKitCount} scenic kits in 12..14`);
    assert.equal(report.startViewSpawnsFilled, players, `P=${players}: every spawn has a lit skyline sign`);
    assert.equal(report.hazardsWithoutSite, 0, `P=${players}: all anchors grounded`);
    assert.equal(report.hazardFeedersFromBase, 0, `P=${players}: zero base feeders`);
    assert.equal(report.standaloneBridgePropsCount, 0, `P=${players}: zero standalone bridge props`);
    assert.equal(report.powerPylonsNotOnLink, 0, `P=${players}: all solar relay pylons on power links`);
    assert.equal(report.pipelineCrossingsWithoutBridge, 0, `P=${players}: all aqueduct crossings bridged`);
    assert.equal(
      report.pipeBridgesWithoutPipeOnBothApproaches,
      0,
      `P=${players}: aqueduct spans approached both sides`
    );
    assert.equal(report.powerLinksWithFewerThanTwoPylons, 0, `P=${players}: all power links dressed`);
    assert.ok(
      Number.isFinite(report.spawnToSpawnPropPathDeltaRatio),
      `P=${players}: all spawns remain walkable with props`
    );
  }
});
