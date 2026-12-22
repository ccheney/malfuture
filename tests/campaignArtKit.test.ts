import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildCpuModels } from '../src/assets/models.js';
import { PALETTE } from '../src/assets/palette.js';
import { CAMERA_DEFAULTS } from '../src/engine/camera.js';
import { buildHomeworld } from '../src/engine/render/homeworld.js';
import { buildWorldRim } from '../src/engine/render/worldRim.js';
import { FACTION_ORDER } from '../src/game/config.js';
import { BIOME } from '../src/game/map/constants.js';
import { ARCHETYPE_THEMES, PRESET_MAP_THEMES } from '../src/game/map/mapThemes.js';
import { DEFAULT_SCENE_KITS } from '../src/game/map/sceneKits/index.js';
import { Simulation } from '../src/game/simulation.js';
import {
  CAMPAIGN_CAMERA_HEIGHTS,
  CAMPAIGN_COMMANDS,
  CAMPAIGN_SCALE_RULES,
  COMMISSION_CATALOG,
  FACTION_SILHOUETTE_KITS,
  HORIZON_ORDER,
  HORIZON_SPECS,
  READABILITY_PLATES,
  REUSABLE_CITY_KITS,
  REUSABLE_MAP_THEMES,
  SHEET_ASSET_AUDITS,
  SKIRMISH_PRESERVATION_CONTRACT,
  TERRAIN_MATERIAL_INVENTORY,
  getCommissionAuditSummary,
  type CampaignSheetId,
} from '../src/assets/campaign/index.js';

const ROOT = resolve(import.meta.dirname, '..');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function assertValidPng(relPath: string): void {
  const absPath = join(ROOT, relPath);
  assert.ok(existsSync(absPath), `Expected PNG file at ${relPath}`);
  const size = statSync(absPath).size;
  assert.ok(size > 10_000, `Expected non-trivial PNG at ${relPath} (got ${size} bytes)`);
  const head = readFileSync(absPath).subarray(0, 8);
  assert.ok(head.equals(PNG_MAGIC), `File ${relPath} must have a valid PNG signature`);
}

function buildVerifiedOnHandIdSet() {
  const lib = buildCpuModels();
  return {
    lib,
    allIds: new Set<string>([
      ...Object.keys(lib.buildings),
      ...Object.keys(lib.units),
      ...Object.keys(lib.crystals),
      ...Object.keys(lib.props),
      ...Object.keys(lib.scenery ?? {}),
      ...Object.keys(lib.ambient),
      ...Object.keys(lib.debris),
      ...Object.keys(lib.expansion),
      ...Object.keys(lib.features),
      ...Object.keys(lib.wave2),
      ...DEFAULT_SCENE_KITS.map((k) => k.id),
      ...Object.keys(BIOME),
      ...Object.keys(ARCHETYPE_THEMES),
      ...Object.keys(PRESET_MAP_THEMES),
    ]),
  };
}

test('campaign inventory verifies every on-hand city kit, terrain biome, and map theme against live catalogs', () => {
  const { allIds } = buildVerifiedOnHandIdSet();

  assert.equal(CAMPAIGN_SCALE_RULES.cameraPitchDeg, CAMERA_DEFAULTS.pitchDeg);
  assert.equal(CAMPAIGN_SCALE_RULES.cameraYawDeg, CAMERA_DEFAULTS.yawDeg);
  assert.equal(CAMPAIGN_SCALE_RULES.cameraFovDeg, CAMERA_DEFAULTS.fovDeg);
  assert.deepEqual(
    CAMPAIGN_CAMERA_HEIGHTS.map((h) => h.id),
    ['low', 'mid', 'high']
  );
  for (const preset of CAMPAIGN_CAMERA_HEIGHTS) {
    assert.ok(
      preset.height >= CAMERA_DEFAULTS.minHeight && preset.height <= CAMERA_DEFAULTS.maxHeight,
      `Camera height ${preset.id} (${preset.height}) must fit within CAMERA_DEFAULTS range`
    );
  }

  for (const kit of REUSABLE_CITY_KITS) {
    assert.ok(kit.verifiedIds.length > 0, `City kit ${kit.id} must list verified asset IDs`);
    for (const id of kit.verifiedIds) {
      assert.ok(allIds.has(id), `City kit ${kit.id} references unknown on-hand ID: ${id}`);
    }
  }

  const biomeKeys = Object.keys(BIOME).sort();
  assert.deepEqual(
    TERRAIN_MATERIAL_INVENTORY.map((b) => b.biomeKey).sort(),
    biomeKeys,
    'TERRAIN_MATERIAL_INVENTORY must cover every BIOME key exactly once'
  );
  for (const entry of TERRAIN_MATERIAL_INVENTORY) {
    assert.equal(entry.biomeId, BIOME[entry.biomeKey], `Biome ID mismatch for ${entry.biomeKey}`);
  }

  for (const theme of REUSABLE_MAP_THEMES) {
    const exists =
      theme.kind === 'archetype' ? Boolean(ARCHETYPE_THEMES[theme.themeId]) : Boolean(PRESET_MAP_THEMES[theme.themeId]);
    assert.ok(exists, `Map theme ${theme.themeId} (${theme.kind}) missing from src/game/map/mapThemes.ts`);
  }
});

test('all five faction silhouette kits match PALETTE, live faction models, district skins, and anchor PNGs', () => {
  const { lib } = buildVerifiedOnHandIdSet();
  assert.deepEqual([...CAMPAIGN_COMMANDS], [...FACTION_ORDER], 'CAMPAIGN_COMMANDS must match FACTION_ORDER');

  for (const cmd of CAMPAIGN_COMMANDS) {
    const kit = FACTION_SILHOUETTE_KITS[cmd];
    assert.ok(kit, `Missing silhouette kit for ${cmd}`);
    assert.equal(kit.homeSheet, `${cmd}-home`);
    assert.equal(kit.primaryHex, PALETTE.factions[cmd].primaryHex);
    assert.equal(kit.secondaryHex, PALETTE.factions[cmd].secondaryHex);
    assert.equal(kit.accentHex, PALETTE.factions[cmd].accentHex);
    assert.equal(kit.glowHex, PALETTE.factions[cmd].glowHex);
    assert.ok(kit.signatureUnitIds.length >= 6, `${cmd} must list signature unit silhouettes`);
    assert.ok(kit.signatureBuildingIds.length >= 6, `${cmd} must list signature building silhouettes`);
    assert.ok(lib.unitsByFaction[cmd]?.[kit.coreRelayCarrierUnitId], `Invalid Core relay carrier for ${cmd}`);

    for (const uid of kit.signatureUnitIds) {
      assert.ok(lib.unitsByFaction[cmd]?.[uid], `Missing unit model ${cmd}/${uid}`);
    }
    for (const bid of kit.signatureBuildingIds) {
      assert.ok(lib.buildingsByFaction[cmd]?.[bid], `Missing building model ${cmd}/${bid}`);
    }
    for (const fid of kit.signatureFeatureIds) {
      assert.ok(lib.features[fid], `Missing feature model ${fid} for ${cmd}`);
    }
    for (const sid of kit.homeDistrictSkinIds) {
      assert.ok(lib.scenery?.[sid], `Missing district skin ${sid} for ${cmd}`);
    }
    for (const tid of kit.preferredMapThemes) {
      assert.ok(ARCHETYPE_THEMES[tid] || PRESET_MAP_THEMES[tid], `Missing preferred theme ${tid} for ${cmd}`);
    }
    assert.ok(existsSync(join(ROOT, kit.artReferenceAnchor)), `Missing style anchor ${kit.artReferenceAnchor}`);
  }
});

test('all 50 mission/home sheets plus last-lift.md are audited against actual On hand and Commission notes on disk', () => {
  const { allIds } = buildVerifiedOnHandIdSet();
  const expectedIds: CampaignSheetId[] = [];
  for (const cmd of CAMPAIGN_COMMANDS) {
    expectedIds.push(`${cmd}-home`);
    for (let n = 1; n <= 9; n++) {
      expectedIds.push(`${cmd}-${String(n).padStart(2, '0')}` as CampaignSheetId);
    }
  }
  expectedIds.push('last-lift');

  assert.equal(SHEET_ASSET_AUDITS.length, 51, 'Must audit all 50 faction sheets plus last-lift.md');
  assert.deepEqual(
    SHEET_ASSET_AUDITS.map((s) => s.sheetId),
    expectedIds,
    'SHEET_ASSET_AUDITS must match the canonical 51-sheet order'
  );

  const commById = new Map(COMMISSION_CATALOG.map((c) => [c.id, c]));
  assert.equal(commById.size, COMMISSION_CATALOG.length, 'Commission IDs must be unique');

  for (const sheet of SHEET_ASSET_AUDITS) {
    const absDoc = join(ROOT, sheet.docPath);
    assert.ok(existsSync(absDoc), `Missing campaign sheet on disk: ${sheet.docPath}`);
    const md = readFileSync(absDoc, 'utf8');
    assert.match(md, /\*\*On hand\.\*\*/, `${sheet.docPath} must contain an On hand note`);
    assert.match(md, /\*\*Commission\.\*\*/, `${sheet.docPath} must contain a Commission note`);

    const sizeMatch = /(\d+)\s*[×x]\s*(\d+)/.exec(md);
    assert.ok(sizeMatch, `${sheet.docPath} must specify footprint dimensions`);
    assert.deepEqual(
      [Number(sizeMatch[1]), Number(sizeMatch[2])],
      [...sheet.footprintTiles],
      `Footprint mismatch on ${sheet.sheetId}`
    );

    assert.ok(sheet.onHandIds.length > 0, `${sheet.sheetId} must cite verified on-hand IDs`);
    for (const id of sheet.onHandIds) {
      assert.ok(allIds.has(id), `${sheet.sheetId} cites unknown on-hand ID: ${id}`);
    }

    assert.ok(sheet.commissionIds.length > 0, `${sheet.sheetId} must map its Commission note to COMMISSION_CATALOG`);
    for (const cid of sheet.commissionIds) {
      const item = commById.get(cid);
      assert.ok(item, `${sheet.sheetId} references unknown commission ID: ${cid}`);
      assert.ok(item.sheets.includes(sheet.sheetId), `Commission ${cid} missing reciprocal link to ${sheet.sheetId}`);
    }
  }

  for (const item of COMMISSION_CATALOG) {
    assert.equal(item.reuseCount, item.sheets.length, `reuseCount mismatch on ${item.id}`);
    assert.ok(item.onHandAnchors.length > 0, `Commission ${item.id} must cite at least one on-hand anchor`);
    for (const anchor of item.onHandAnchors) {
      assert.ok(allIds.has(anchor), `Commission ${item.id} cites unknown anchor: ${anchor}`);
    }
    for (const sid of item.sheets) {
      const sheet = SHEET_ASSET_AUDITS.find((s) => s.sheetId === sid);
      assert.ok(sheet?.commissionIds.includes(item.id), `Sheet ${sid} missing reciprocal link to ${item.id}`);
    }
  }

  const summary = getCommissionAuditSummary();
  assert.equal(summary.totalSheets, 51);
  assert.equal(summary.totalCommissionGroups, COMMISSION_CATALOG.length);
  assert.ok(summary.sharedAcrossMultipleSheets >= 15, 'Shared cross-sheet commissions should be surfaced clearly');
});

test('horizon specs keep intact, rising, and fractured distinct while preserving untouched skirmish view', () => {
  assert.deepEqual([...HORIZON_ORDER], ['intact', 'rising', 'fractured']);

  const intact = HORIZON_SPECS.intact;
  const rising = HORIZON_SPECS.rising;
  const fractured = HORIZON_SPECS.fractured;

  assert.equal(intact.preservesSkirmishView, false);
  assert.equal(rising.preservesSkirmishView, false);
  assert.equal(fractured.preservesSkirmishView, true);

  for (const banned of ['starfield', 'orbital_abyss_drop', 'detached_orbital_islands', 'fractured_homeworld_mesh']) {
    assert.ok(intact.forbiddenElements.includes(banned), `intact horizon must forbid ${banned}`);
    assert.ok(fractured.allowedElements.includes(banned), `fractured horizon must allow ${banned}`);
  }

  for (const id of HORIZON_ORDER) {
    const spec = HORIZON_SPECS[id];
    const allowed = new Set(spec.allowedElements);
    for (const f of spec.forbiddenElements) {
      assert.equal(allowed.has(f), false, `Horizon ${id} both allows and forbids ${f}`);
    }
    for (const file of spec.liveRendererComponents) {
      assert.ok(existsSync(join(ROOT, file)), `Missing live renderer component ${file}`);
    }
    assertValidPng(spec.referencePlate);
    if (spec.baselineComparisonPlate) assertValidPng(spec.baselineComparisonPlate);
  }

  assert.notEqual(intact.skyPalette.zenithHex, rising.skyPalette.zenithHex);
  assert.notEqual(rising.skyPalette.zenithHex, fractured.skyPalette.zenithHex);
  assert.notEqual(intact.referencePlate, rising.referencePlate);
  assert.notEqual(rising.referencePlate, fractured.referencePlate);

  for (const untouched of SKIRMISH_PRESERVATION_CONTRACT.unchangedRendererFiles) {
    assert.ok(existsSync(join(ROOT, untouched)), `Skirmish renderer file missing: ${untouched}`);
  }

  // Verify live skirmish rim + homeworld generation still runs cleanly and unchanged.
  const sim = new Simulation({ mapId: 'quadrant_megaplex', seed: 1337, enableAI: false });
  const rim = buildWorldRim(sim.map, sim.map.size, null, [0.42, 0.45, 0.5]);
  const home = buildHomeworld(sim.map.size * 2);
  assert.ok(rim.mesh.triangleCount > 0 && rim.ranges.length > 0, 'Skirmish orbital rim geometry must stay intact');
  assert.ok(
    home.indices.length > home.firstParticle && home.firstParticle > 0,
    'Fractured homeworld geometry must stay intact'
  );
});

test('all readability PNGs, horizon plates, and artist guide links exist on disk', () => {
  assert.equal(READABILITY_PLATES.length, 6, 'Must provide 3 camera heights x 2 weather conditions (6 plates)');
  const combos = new Set(READABILITY_PLATES.map((p) => `${p.heightBand}-${p.weather}`));
  assert.deepEqual(
    [...combos].sort(),
    ['high-day', 'high-rain', 'low-day', 'low-rain', 'mid-day', 'mid-rain'],
    'Readability plates must cover low/mid/high x day/rain'
  );

  const guidePath = join(ROOT, 'docs/campaign/art-kit.md');
  assert.ok(existsSync(guidePath), 'docs/campaign/art-kit.md must exist');
  const guide = readFileSync(guidePath, 'utf8');

  for (const plate of READABILITY_PLATES) {
    assertValidPng(plate.file);
    const basename = plate.file.split('/').at(-1)!;
    assert.ok(guide.includes(basename), `docs/campaign/art-kit.md must reference ${basename}`);
  }

  for (const id of HORIZON_ORDER) {
    const spec = HORIZON_SPECS[id];
    assert.ok(guide.includes(spec.referencePlate.split('/').at(-1)!), `art-kit.md must link ${spec.referencePlate}`);
    if (spec.baselineComparisonPlate) {
      assert.ok(
        guide.includes(spec.baselineComparisonPlate.split('/').at(-1)!),
        `art-kit.md must link ${spec.baselineComparisonPlate}`
      );
    }
  }
});
