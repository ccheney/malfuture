import { test } from 'vitest';
import assert from 'node:assert/strict';
import { MAP_CATALOG } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { auditMap } from '../src/game/map/mapAudit.js';
import {
  WAVE7_CRASHED_HULK_PARTS,
  WAVE7_LIGHT_EMITTERS,
  WAVE7_PASSABLE_PROP_TYPES,
} from '../src/assets/cityPropsWave7.js';
import { DISTRICT_STYLE_NEONS } from '../src/assets/palette.js';
import { isCityBuildingProp } from '../src/engine/render/programsAndBuffers.js';
import { RTSCamera } from '../src/engine/camera.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { EXPANSION_PROP_SPECS, PROP_SPECS } from '../src/game/sim/propsAndCraters.js';
import { Simulation } from '../src/game/simulation.js';
import {
  getThemeNaturalSet,
  hazardFamiliesOnMap,
  isStyleClearOfHazards,
  MAP_REGION_COUNT,
  PRESET_MAP_THEMES,
  regionStylesForMap,
} from '../src/game/map/mapThemes.js';
import {
  DEAD_COLOR_STYLE,
  HAZARD_SOURCE_PROP_TYPES,
  hazardHueBandOf,
  isTileInStartViewport,
  SKYLINE_SIGN_PROP_TYPES,
} from '../src/game/map/constants.js';
import { blockingFootprintSize, blockingFootprintTiles, isWalkBlockingProp } from '../src/game/map/propPlacement.js';
import { HAZARD_BOARD_FALLBACK_PROP } from '../src/game/map/hazardBoards.js';
import { DEFAULT_SCENE_KITS, getSceneKitById, HAZARD_GROUNDING_KITS } from '../src/game/map/sceneKits/index.js';
import { SCENIC_KITS_PER_MAP_MAX, SHARED_SMALL_KIT_IDS } from '../src/game/map/sceneKits/selection.js';
import {
  buildSceneProps,
  finalizeSceneSites,
  planSceneSites,
  SCENE_BASE_KEEPOUT_RADIUS,
} from '../src/game/map/sceneComposer.js';
import { DISTRICT_STYLE_HEX } from '../src/ui/minimap.js';
import { REGISTERED_PROP_TYPES } from './helpers.js';

const PRESET_IDS = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);

// Each preset is generated and audited once at its played seed and shared by the tests below, so the
// file stays well under 60 s when run alone.
let presetCache = null;
function presets() {
  if (!presetCache) {
    presetCache = PRESET_IDS.map((mapId) => {
      const map = generateMap(mapId);
      return { mapId, map, report: auditMap(map) };
    });
  }
  return presetCache;
}

// Dressing the composer adds around a kit's parts: the edge portal's shoulder barriers and light pylons
// (`composePortalKit`), and the passable warning sign a hazard site stands alone where its cause prop fits nowhere
// (`composeHazardKits`).
const COMPOSER_DRESSING = {
  sector_edge_blast_portal: ['jerseyBarrierRun', 'highwayLightPylon'],
  ...Object.fromEntries(HAZARD_GROUNDING_KITS.map((k) => [k.id, ['chevronPostRow']])),
};

/** Every prop type a scene kit can stand: nucleus, satellites, signs, landmark and composer dressing. */
function kitPartTypes(kit) {
  const out = new Set([kit.nucleus.propType, ...kit.satellites.map((p) => p.propType)]);
  for (const t of COMPOSER_DRESSING[kit.id] || []) out.add(t);
  for (const sg of kit.signs || []) out.add(sg.propType ?? 'cantileverSignMast');
  if (kit.landmark) out.add(kit.landmark.propType);
  return out;
}

// Phase 3 (#78, #55): each preset's scenes come from its MapTheme. Kits outside the theme stand only
// where they dress an anchor the map has (tunnel, edge portal, severed link, highway junction) or come
// from the shared small-kit tail, which is drawn after the theme's kits; the hero kit has at least one
// site; 12 to 14 scenic kits are used. Every failing preset is listed.
const PRESET_SCENIC_KITS_MIN = 12;
test('Phase 3 (#78): every preset draws its scenes from its MapTheme, places its hero and uses 12-14 kits', () => {
  const failures = [];
  for (const { mapId, map } of presets()) {
    const theme = PRESET_MAP_THEMES[mapId];
    assert.ok(theme, `${mapId}: has a MapTheme`);
    assert.equal(map.mapTheme, theme, `${mapId}: map.mapTheme is its preset theme`);
    const inTheme = new Set([...theme.kits, theme.hero, ...SHARED_SMALL_KIT_IDS]);
    // The small start-view kit (#81) is in no theme, but it is a kind of scene and counts toward the maximum.
    const scenic = (map.sceneSites || []).filter((s) => !s.rule && !s.hazardKind);
    const outside = [
      ...new Set(
        scenic
          .filter((s) => {
            const kit = getSceneKitById(s.kitId);
            return !inTheme.has(s.kitId) && !kit?.anchorBind && !kit?.startViewOnly;
          })
          .map((s) => s.kitId)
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
// beyond the base stand-off. 16:9 is the only frame this contract covers. The composer reserves one per
// spawn before the general fill; there is no nearer pass and no fallback mast.
//
// The pass tries the theme's own start-view kits, then the passable 3x3 skyline_sign_kiosk on every
// outskirts tile of the frame. The spawns below are still unserved. Each is named with the count of
// frame tiles beyond the stand-off where the kiosk's centre may stand (outskirts, off structure and
// resource keep-outs) and the rule that refuses each of them, the first that applies: `spacing`, too near
// a site already placed; then a footprint tile that is inside the 18-tile base stand-off (`standoff`), on
// a road (`asphalt`), in a resource or structure keep-out, or taken. (169, 21) on bridgehead and caldera
// has no candidate: its frame tiles are district or within four tiles of the map edge. Measured at the
// played seeds; the list must match exactly.
const START_VIEW_UNSERVED = {
  'bridgehead (169, 21)': '0 candidates',
  'caldera (169, 21)': '0 candidates',
  'triad_foundry (33, 132)': '10 candidates: standoff 8, asphalt 2',
  'hex_crossing (45, 147)': '1 candidate: standoff 1',
  'slag_delta (33, 132)': '42 candidates: standoff 17, asphalt 11, resource 7, spacing 4, structure 3',
  'grand_causeway (24, 96)': '41 candidates: spacing 18, standoff 12, asphalt 6, structure 3, taken 2',
  'sunken_harbor (24, 165)': '20 candidates: spacing 13, standoff 7',
  'neon_undercity (24, 167)': '19 candidates: spacing 12, standoff 7',
  'nomad_badlands (32, 133)': '11 candidates: spacing 6, standoff 4, structure 1',
  'nomad_badlands (32, 59)': '33 candidates: spacing 14, standoff 10, asphalt 9',
};
test('Phase 3 (#81): every preset spawn starts with a lit skyline sign in its 16:9 frame beyond the base stand-off', () => {
  const unserved = [];
  let spawns = 0;
  for (const { mapId, map, report } of presets()) {
    spawns += map.spawns.length;
    const signs = startViewSignTiles(map);
    const keep2 = SCENE_BASE_KEEPOUT_RADIUS * SCENE_BASE_KEEPOUT_RADIUS;
    let filled = 0;
    for (const sp of map.spawns) {
      const ok = signs.some(
        (t) => (t.tx - sp.tx) ** 2 + (t.tz - sp.tz) ** 2 >= keep2 && isTileInStartViewport(sp.tx, sp.tz, t.tx, t.tz)
      );
      if (ok) filled++;
      else unserved.push(`${mapId} (${sp.tx}, ${sp.tz})`);
    }
    assert.equal(filled, report.startViewSpawnsFilled, `${mapId}: the audit counts the same spawns`);
  }
  assert.deepEqual(unserved.sort(), Object.keys(START_VIEW_UNSERVED).sort(), 'unserved spawns are the named ones');
  assert.equal(spawns - unserved.length, 67, 'presets serve 67 of 77 spawns');
});

/** Skyline sign tiles of lit scene sites that are not abandoned, overgrown or ruined (the audit's rule). */
function startViewSignTiles(map) {
  const ids = new Set();
  for (const site of map.sceneSites || []) {
    if (site.rule || site.hazardKind) continue;
    if (site.state === 'abandoned' || site.state === 'overgrown' || site.state === 'ruined') continue;
    if ((getSceneKitById(site.kitId)?.lights.length ?? 0) === 0) continue;
    for (const id of site.propIds) ids.add(id);
  }
  return map.props
    .filter((p) => ids.has(p.id) && SKYLINE_SIGN_PROP_TYPES.has(p.type))
    .map((p) => ({ tx: Math.floor(p.x / TILE_SIZE), tz: Math.floor(p.z / TILE_SIZE) }));
}

// #81 review: the start-view test reads a copy of the camera defaults. It must agree with the real
// camera, centred on a spawn at the default height, yaw and 16:9 aspect, on a grid of tiles.
test('Phase 3 (#81): isTileInStartViewport agrees with RTSCamera.worldToScreen on a tile grid', () => {
  const W = 1600;
  const H = 900;
  const spTx = 96;
  const spTz = 96;
  const cam = new RTSCamera({ targetX: (spTx + 0.5) * TILE_SIZE, targetZ: (spTz + 0.5) * TILE_SIZE, aspect: W / H });
  cam.updateMatrices();
  const disagree = [];
  let inside = 0;
  for (let tz = spTz - 45; tz <= spTz + 45; tz++) {
    for (let tx = spTx - 45; tx <= spTx + 45; tx++) {
      const p = cam.worldToScreen((tx + 0.5) * TILE_SIZE, 0, (tz + 0.5) * TILE_SIZE, W, H);
      const ndcX = p ? (p.x / W) * 2 - 1 : Infinity;
      const ndcY = p ? 1 - (p.y / H) * 2 : Infinity;
      // Tiles within a hair of the frame edge can round either way; they are not counted.
      const edge = Math.min(Math.abs(Math.abs(ndcX) - 0.95), Math.abs(Math.abs(ndcY) - 0.95));
      if (edge < 1e-6) continue;
      const cameraSays = Boolean(p && p.visible) && Math.abs(ndcX) <= 0.95 && Math.abs(ndcY) <= 0.95;
      const tableSays = isTileInStartViewport(spTx, spTz, tx, tz);
      if (cameraSays) inside++;
      if (cameraSays !== tableSays) disagree.push(`(${tx - spTx},${tz - spTz}) camera ${cameraSays}`);
    }
  }
  assert.ok(inside > 500, `the frame covers tiles (${inside})`);
  assert.deepEqual(disagree.slice(0, 20), [], `${disagree.length} tiles disagree`);
});

// #80: every hazard of the six families has a scene site within reach, and no hazard feeder starts at
// a base. Where the blocking cause prop fits on no tile within reach the site stands its passable warning
// sign alone. What is still ungrounded is held at the count measured at the played seed: bridgehead's
// two acid seeps, with no free tile in reach. Open, not allowed.
const HAZARDS_WITHOUT_SITE_MAX = { bridgehead: 2 };
test('Phase 3 (#80): hazards of all six families are grounded in scenes, fed from no base', () => {
  const failures = [];
  for (const { mapId, report } of presets()) {
    if (report.hazardFeedersFromBase !== 0) failures.push(`${mapId}: ${report.hazardFeedersFromBase} base feeders`);
    const max = HAZARDS_WITHOUT_SITE_MAX[mapId] ?? 0;
    if (report.hazardsWithoutSite > max) failures.push(`${mapId}: ${report.hazardsWithoutSite} ungrounded > ${max}`);
  }
  assert.deepEqual(failures, [], `hazard grounding:\n${failures.join('\n')}`);
});

// #67, #68: the substation yard and the pump house stand as their rule kit's blocking landmark outside
// the capture ring. Where none fits on a preset the count is held at the played seed's value (open).
const RULE_LANDMARKS_MISSING_MAX = {
  rustbasin: 1,
  bridgehead: 1,
  triad_foundry: 1,
  slag_delta: 2,
  six_sector_ring: 2,
  spire_citadel_hex: 1,
  grand_causeway: 1,
  orbital_graveyard: 1,
  maglev_ringline: 1,
  resonator_spire: 1,
};
test('Phase 3 (#67, #68): substation and cryo pump rule sites stand their Wave 7 landmark', () => {
  const failures = [];
  for (const { mapId, report } of presets()) {
    const max = RULE_LANDMARKS_MISSING_MAX[mapId] ?? 0;
    if (report.ruleLandmarksMissing > max) failures.push(`${mapId}: ${report.ruleLandmarksMissing} missing > ${max}`);
  }
  assert.deepEqual(failures, [], `rule landmarks:\n${failures.join('\n')}`);
});

// #80, #14 review: no scenery colour sits in a hazard hue band (within 6 degrees of acid, cryo, heat or
// EMP at saturation above 0.5). Checked: every Wave 7 light row except the hazard source props, the
// lights and emitter colours of every scene kit, and per preset the district neons and minimap colours of
// the region styles in use. A hazard's own grounding kit keeps its family hue: the four hazard_* kits and
// the cryo pump rule kit, whose pump house is the cryo hazard's rule building. No other exception.
const OWN_HAZARD_KIT_FAMILY = {
  hazard_geo_wellhead: 'heat',
  hazard_cryo_rupture: 'cryo',
  hazard_transformer_node: 'emp',
  hazard_acid_outfall: 'acid',
  rule_cryo_pump_station: 'cryo',
};
test('Phase 3 (#80): scenery light rows, kit lights and region colours stay out of the hazard hue bands', () => {
  const failures = [];
  for (const [type, e] of Object.entries(WAVE7_LIGHT_EMITTERS)) {
    if (HAZARD_SOURCE_PROP_TYPES.has(type)) continue;
    const band = hazardHueBandOf([e.r, e.g, e.b]);
    if (band) failures.push(`light row ${type} in the ${band} band`);
  }
  for (const kit of DEFAULT_SCENE_KITS) {
    const colours = [...kit.lights.map((l) => l.color), ...kit.emitters.map((em) => em.color).filter(Boolean)];
    for (const c of colours) {
      const band = hazardHueBandOf(c);
      if (band && OWN_HAZARD_KIT_FAMILY[kit.id] !== band)
        failures.push(`kit ${kit.id} colour ${c} in the ${band} band`);
    }
  }
  for (const { mapId, map } of presets()) {
    const families = hazardFamiliesOnMap(map);
    for (const style of regionStylesForMap(map)) {
      if (!isStyleClearOfHazards(style, families)) failures.push(`${mapId}: region style ${style} neon in a band`);
      const band = hazardHueBandOf(DISTRICT_STYLE_HEX[style]);
      if (band && families.has(band)) failures.push(`${mapId}: minimap colour of style ${style} in the ${band} band`);
    }
  }
  assert.deepEqual(failures, [], `hazard hue bands:\n${failures.join('\n')}`);
});

// #78 review: players tell the four regions of a map apart by colour. Each preset has four regions with
// four different district styles, and every style is one the renderer has neons for.
test('Phase 3 (#78): every preset has four regions with four different district styles', () => {
  const failures = [];
  for (const { mapId, map } of presets()) {
    const styles = regionStylesForMap(map);
    if (styles.length !== MAP_REGION_COUNT) failures.push(`${mapId}: ${styles.length} regions`);
    if (new Set(styles).size !== styles.length) failures.push(`${mapId}: styles repeat (${styles.join(', ')})`);
    for (const s of styles) if (!DISTRICT_STYLE_NEONS[s]) failures.push(`${mapId}: style ${s} has no neons`);
  }
  assert.deepEqual(failures, [], `region styles:\n${failures.join('\n')}`);
});

// #78 "Tests to replace": every registered prop type appears on at least one preset at its played
// seed, apart from the named exceptions; each preset places at least its theme's stored floor of
// types; scene props come from the kit that placed them and natural props from the theme's natural set.
const TYPES_ON_NO_PRESET = new Map([
  ['viaductPier', 'waits for a viaduct crossing kind in the world graph (#71)'],
  ['viaductDeck', 'waits for a viaduct crossing kind in the world graph (#71)'],
]);
const NATURAL_STAGES = {
  acid_islet: 'isletProps',
  rock_crag: 'rockProps',
  tree_cluster: 'treeProps',
  spore_fern: 'fernProps',
  bush_moss: 'bushProps',
};
const NATURAL_STAGE_DEFAULTS = {
  rock_crag: 'rockCrag',
  tree_cluster: 'treeCluster',
  spore_fern: 'sporeFern',
  bush_moss: 'bushMoss',
};
test('Phase 3 (#78): prop types per registry, per theme floor, per kit and per natural set', () => {
  const failures = [];
  const seen = new Set();
  for (const { mapId, map } of presets()) {
    const theme = map.mapTheme;
    const types = new Set(map.props.map((p) => p.type));
    for (const t of types) seen.add(t);
    if (!(theme.propTypeFloor > 0)) failures.push(`${mapId}: theme ${theme.id} stores no prop-type floor`);
    else if (types.size < theme.propTypeFloor) failures.push(`${mapId}: ${types.size} types < ${theme.propTypeFloor}`);
    const naturalSet = getThemeNaturalSet(theme);
    const bad = new Set();
    for (const p of map.props) {
      const stage = String(p.stage || '');
      if (stage.startsWith('scene_')) {
        const kit = getSceneKitById(stage.slice('scene_'.length));
        // #100's fallback hazard board belongs to the nearest site, so its stage may hold one.
        if (kit && !kitPartTypes(kit).has(p.type) && p.type !== HAZARD_BOARD_FALLBACK_PROP) {
          bad.add(`${p.type} in ${stage}`);
        }
      } else if (NATURAL_STAGES[stage]) {
        const pool = naturalSet[NATURAL_STAGES[stage]];
        const allowed = pool.length > 0 ? pool : [NATURAL_STAGE_DEFAULTS[stage]];
        if (!allowed.includes(p.type)) bad.add(`${p.type} in ${stage}`);
      }
    }
    if (bad.size > 0) failures.push(`${mapId}: types outside theme: ${[...bad].join(', ')}`);
  }
  const registry = new Set([...REGISTERED_PROP_TYPES, ...WAVE7_CRASHED_HULK_PARTS]);
  const nowhere = [...registry].filter((t) => !seen.has(t) && !TYPES_ON_NO_PRESET.has(t)).sort();
  if (nowhere.length > 0) failures.push(`on no preset: ${nowhere.join(', ')}`);
  for (const t of TYPES_ON_NO_PRESET.keys()) if (seen.has(t)) failures.push(`${t} is placed now; drop its exception`);
  assert.deepEqual(failures, [], `prop types:\n${failures.join('\n')}`);
});

// #74: natural props scatter by terrain mask with their spacing measured against every kind their pool
// can draw, not one type, so two rocks of different kinds never stand on neighbouring tiles.
const NATURAL_STAGE_SPACING = { acid_islet: 6.2, rock_crag: 5.2, tree_cluster: 4.8, spore_fern: 5.5, bush_moss: 5.5 };
test('Phase 3 (#74): natural props of one pool keep the pool spacing whatever their kind', () => {
  const failures = [];
  for (const { mapId, map } of presets()) {
    for (const [stage, minDist] of Object.entries(NATURAL_STAGE_SPACING)) {
      const pts = map.props.filter((p) => p.stage === stage);
      let close = 0;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dx = pts[i].x - pts[j].x;
          const dz = pts[i].z - pts[j].z;
          // Placement measures from the tile centre; a prop is jittered at most 0.4 u from it.
          const lim = minDist - 0.8;
          if (dx * dx + dz * dz < lim * lim) close++;
        }
      }
      if (close > 0) failures.push(`${mapId}: ${close} ${stage} pairs closer than ${minDist} u`);
    }
  }
  assert.deepEqual(failures, [], `natural spacing:\n${failures.join('\n')}`);
});

// #75: Wave 7 blockers wider than a tile block the footprint they cover in the generator and the sim,
// and the small pieces are passable.
test('Phase 3 (#75): wide Wave 7 blockers block their footprint; small pieces are passable', () => {
  for (const t of ['collapsedSpan', 'damSegment', 'windTurbine', 'geothermalWellhead', 'borderWallSegment']) {
    assert.equal(PROP_SPECS[t].footprint, 2, `${t}: the sim blocks 2x2`);
    assert.equal(blockingFootprintSize(t), 2, `${t}: the generator blocks 2x2`);
    assert.equal(blockingFootprintTiles(t, 50, 50, 192).length, 4, `${t}: four tiles`);
    assert.equal(isWalkBlockingProp(t), true, `${t}: blocks`);
  }
  for (const t of ['stringLightPole', 'frontierBrazier', 'scrapPileSmall']) {
    assert.equal(WAVE7_PASSABLE_PROP_TYPES.has(t), true, `${t}: passable`);
    assert.equal(isWalkBlockingProp(t), false, `${t}: does not block`);
  }
  const sim = new Simulation({ mapId: 'terrace_mesa', enableAI: false });
  const size = Math.round(Math.sqrt(sim.map.walkGrid.length));
  const wide = sim.destructibleProps.filter((p) => blockingFootprintSize(p.type) === 2);
  assert.ok(wide.length >= 1, 'terrace_mesa places a wide Wave 7 blocker');
  for (const p of wide) {
    const t = sim.map.worldToTile(p.x, p.z);
    const want = new Set(blockingFootprintTiles(p.type, t.tx, t.tz, size));
    for (const idx of p.blockedTiles)
      assert.ok(want.has(idx), `${p.type}: sim tile ${idx} is in the generator footprint`);
  }
});

// #75 path row: every spawn pair, with every walk-blocking prop on its footprint tiles, against the bare
// walk grid at the played seed. The rise is held per preset in tests/fixtures/mapAuditBaseline.json
// (`spawnToSpawnPropPathDeltaRatio`); here no pair may lose its path.
test('Phase 3 (#75): with every prop blocker in place each spawn pair still walks', () => {
  const failures = [];
  for (const { mapId, report } of presets()) {
    if (!Number.isFinite(report.spawnToSpawnPropPathDeltaRatio)) failures.push(`${mapId}: a spawn pair is cut off`);
  }
  assert.deepEqual(failures, [], `prop path row:\n${failures.join('\n')}`);
});

// #8 review (#77): a site whose power need is unmet stands dead: every prop it places takes the dead
// colour style and it adds no emitter.
test('Phase 3 (#77): an unmet power need leaves every prop of the site dead and adds no emitter', () => {
  const map = generateMap('rustbasin', undefined, { previewOnly: true });
  map.sceneSites = [];
  map.props = [];
  map.ambientEmitters = [];
  const kit = {
    id: 'test_needs_power',
    name: 'Relay Hut',
    zones: ['industrial_fringe', 'scrap_wastes', 'open_flats', 'energy_belt', 'border', 'waterfront', 'market_fringe'],
    tier: 'minor',
    site: { want: [['flat', 2]], veto: ['spawnZone', 'resourceKeepout'], spacing: 20, footprint: [3, 3] },
    access: 'none',
    nucleus: { propType: 'supplyHelipad', dx: 0, dz: 0, surface: 'land', blocksPath: false },
    satellites: [{ propType: 'cyberCrateCluster', dx: 1, dz: 1, surface: 'land', blocksPath: false }],
    ground: { padRadius: 0, padBiome: 'none' },
    needs: ['power'],
    lights: [{ dx: 0, dz: 1, color: '#45c2ff', radius: 8, intensity: 0.9, dynamic: true }],
    emitters: [{ dx: 0, dz: 0, kind: 'steam', intensity: 0.8 }],
    signs: [{ dx: 1, dz: 0, propType: 'cantileverSignMast' }],
    states: ['intact', 'abandoned'],
    blocking: 'none',
    maxCount: 1,
  };
  const plan = planSceneSites(map, [kit]);
  assert.equal(plan.sites.length, 1, 'the power-fed kit is sited beside a power line');
  map.worldGraph.links = map.worldGraph.links.filter((l) => l.cls !== 'power').map((l, i) => ({ ...l, id: i }));
  finalizeSceneSites(map, plan);
  buildSceneProps(map, plan);
  assert.equal(plan.sites[0].site.state, 'abandoned', 'the unfed site is abandoned');
  const siteProps = map.props.filter((p) => plan.sites[0].site.propIds.includes(p.id));
  assert.ok(siteProps.length >= 2, `the site places its props (${siteProps.length})`);
  for (const p of siteProps) assert.equal(p.colorStyle, DEAD_COLOR_STYLE, `${p.type} is dead`);
  assert.equal(map.ambientEmitters.length, 0, 'a dead site adds no emitter');
});

// Review item 2: a theme moves and dresses resources but does not change what they are worth. Every
// contested salvage yard on every preset holds 3,200 Alloy and every starter deposit 1,400, as on master.
test('Phase 3 (#79): every contested salvage yard on every preset holds the same reserve', () => {
  const failures = [];
  for (const { mapId, map } of presets()) {
    const fields = map.scrapFields || [];
    const contested = fields.filter((f) => !f.isStarter);
    if (contested.length < 4) failures.push(`${mapId}: ${contested.length} contested yards`);
    for (const f of fields) {
      const want = f.isStarter ? 1400 : 3200;
      if (f.maxAmount !== want) failures.push(`${mapId}: yard ${f.id} holds ${f.maxAmount}, not ${want}`);
    }
  }
  assert.deepEqual(failures, [], `salvage reserves:\n${failures.join('\n')}`);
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
