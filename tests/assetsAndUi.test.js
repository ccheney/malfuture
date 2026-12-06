import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeBuildShortfall, updatePerfGovernorPill } from '../src/ui/hud.js';
import {
  MANUAL_HOTKEYS,
  filterManualHotkeys,
  computeDebriefStats,
  createTwoStepSurrenderController,
} from '../src/ui/dialogs.js';
import { TILE_SIZE } from '../src/engine/math.js';
import {
  SIM_DT,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  FACTIONS,
  MAP_CATALOG,
  getDefName,
  getDefShort,
  getDefDesc,
  PLAYABLE_FACTIONS,
  getFactionCallsign,
  getYardTierName,
  getVetRankName,
  getDirectiveText,
  getUiTabLabel,
  getUiCategoryLabel,
  getTechTreeEraHeaders,
} from '../src/game/config.js';
import { DIRECTIVES, DOCTRINES } from '../src/game/strategySystem.js';
import { FACTION_LORE } from '../src/game/factionLore.js';
import { FACTION_HOLO_PROFILES } from '../src/ui/holoComms.js';
import { FACTION_AI_PERSONAS } from '../src/ai/localAi.js';
import { generateMap } from '../src/game/mapGen.js';
import { SOUNDTRACK_CATALOG, MusicEngine, THEME_MUSIC_PACKS, DISCOVERY_STINGERS } from '../src/engine/music.js';
import { VOICE_CUES } from '../src/engine/audio.js';
import { buildCpuModels, getBuildingModel, getUnitModel } from '../src/assets/models.js';
import { VALID_FACTIONS } from '../src/net/netSync.js';
import { EXPANSION_MODEL_IDS } from '../src/assets/expansionModels.js';
import { EXPANSION_SFX_MANIFEST, EXPANSION_VOICE_CUES, EXPANSION_MUSIC_TRACKS } from '../src/engine/expansionAudio.js';
import { WAVE2_BUILDING_IDS, WAVE2_UNIT_IDS, WAVE2_FEATURE_MODEL_IDS } from '../src/assets/wave2Models.js';
import { WAVE2_SFX_MANIFEST, WAVE2_FACTION_AUDIO_PROFILES, WAVE2_MUSIC_TRACKS } from '../src/engine/wave2Audio.js';
import { WAVE4_CITY_PROP_STATS } from '../src/assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../src/assets/cityPropsWave5.js';
import {
  WAVE7_CITY_PROP_STATS,
  WAVE7_NON_BUILDING_PROP_TYPES,
  WAVE7_NON_SHADOW_PROP_TYPES,
  WAVE7_PASSABLE_PROP_TYPES,
  WAVE7_PROP_LIGHT_SPECS,
  WAVE7_RECOLORABLE_PROP_TYPES,
  WAVE7_CRASHED_HULK_PARTS,
  buildWave7CityPropGeometry,
} from '../src/assets/cityPropsWave7.js';
import { PROP_SPECS } from '../src/game/sim/propsAndCraters.js';
import { ObserverHud, computeObserverSnapshot } from '../src/ui/observerHud.js';
import {
  NON_BUILDING_PROP_TYPES,
  NON_SHADOW_PROP_TYPES,
  WAVE7_LIGHT_EMITTERS,
  isCityBuildingProp,
} from '../src/engine/render/programsAndBuffers.js';
import { getInspectableMapObjects, describeMapObject, pickMapObjectAtScreen } from '../src/game/mapObjects.js';
import { getEntityInspectorData, getMultiSelectionSummary } from '../src/game/entityStats.js';
import { TERRAIN_CEL_FS, CRYSTAL_INSTANCED_FS } from '../src/engine/shaders.js';
import { getVaultTierSpecs } from '../src/game/relicSystem.js';
import { FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { syncFogMemory } from '../src/game/fogMemory.js';
import { RULE_OBJECTIVE_KITS } from '../src/game/map/sceneKits/ruleObjectives.js';
import { TIER1_VIGNETTE_KITS } from '../src/game/map/sceneKits/tier1Vignettes.js';
import { TIER2_SCATTER_KITS } from '../src/game/map/sceneKits/tier2Scatter.js';
import { ExpansionRenderer } from '../src/engine/expansionRenderer.js';
import { MinimapController, minimapViewOptions, resolveMinimapFogView } from '../src/ui/minimap.js';
import { ExpansionHud, collectOwnedAnchors } from '../src/ui/expansionHud.js';
import { Simulation } from '../src/game/simulation.js';
import { Wave2Renderer } from '../src/engine/wave2Renderer.js';
import { SIGNAGE_POSTERS, HtmlSignageAtlas, extractSignageStateFromSim } from '../src/engine/htmlSignageAtlas.js';
import { LAUNCHPAD_STACK } from '../src/game/launchpadStack.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { assertAllFinite, mp3DurationSeconds } from './helpers.js';

// 30 (Test #32). 75-Track OST Catalog (67 base + 8 Phase 4 Suno Theme Packs), 8 Discovery Stingers & Audio Asset Integrity
test('75-track OST catalog (49 ambient incl. 24+ beatless + 23 battle + 3 cataclysm), all 5 factions & 21 maps + theme packs mapped, and all 75 MP3s + 8 discovery stingers exist on disk', async () => {
  const tracks = Object.values(SOUNDTRACK_CATALOG.tracks);
  assert.equal(tracks.length, 75, `Expected 75 tracks in SOUNDTRACK_CATALOG, got ${tracks.length}`);

  let ambient = 0;
  let battle = 0;
  let cataclysm = 0;
  let beatless = 0;
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

  for (const t of tracks) {
    assert.equal(t.available, true, `Track ${t.id} must be available: true`);
    if (t.mood === 'ambient') ambient++;
    if (t.mood === 'battle') battle++;
    if (t.mood === 'cataclysm') cataclysm++;
    if (t.beatless) beatless++;

    const rel = t.url.replace(/^\.\//, '');
    const abs = path.join(rootDir, rel);
    assert.ok(fs.existsSync(abs), `MP3 file must exist on disk: ${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 1_000_000, `MP3 file ${rel} must be > 1 MB (got ${stat.size} bytes)`);
  }

  assert.equal(ambient, 49, `Expected 49 ambient tracks, got ${ambient}`);
  assert.equal(battle, 23, `Expected 23 battle tracks, got ${battle}`);
  assert.equal(cataclysm, 3, `Expected 3 cataclysm tracks, got ${cataclysm}`);
  assert.ok(beatless >= 24, `Expected >= 24 pure beatless ambient tracks, got ${beatless}`);

  // Phase 4 (#92): Theme-pack coverage + 8 two-second discovery stingers
  const { PRESET_MAP_THEMES, PROCEDURAL_MAP_THEMES } = await import('../src/game/map/mapThemes.js');
  for (const theme of [...Object.values(PRESET_MAP_THEMES), ...Object.values(PROCEDURAL_MAP_THEMES)]) {
    const slot = THEME_MUSIC_PACKS[theme.music];
    assert.ok(slot, `Missing THEME_MUSIC_PACKS entry for theme music '${theme.music}' (${theme.id})`);
    assert.equal(SOUNDTRACK_CATALOG.tracks[slot.ambient]?.mood, 'ambient');
    assert.equal(SOUNDTRACK_CATALOG.tracks[slot.beatless]?.beatless, true);
    assert.equal(SOUNDTRACK_CATALOG.tracks[slot.battle]?.mood, 'battle');
  }
  assert.equal(DISCOVERY_STINGERS.length, 8, `Expected 8 Tier-1 discovery stingers, got ${DISCOVERY_STINGERS.length}`);
  for (const stinger of DISCOVERY_STINGERS) {
    const abs = path.join(rootDir, stinger.url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs), `Discovery stinger MP3 must exist on disk: ${stinger.url}`);
    const seconds = mp3DurationSeconds(fs.readFileSync(abs));
    assert.ok(
      seconds >= 1.5 && seconds <= 2.5,
      `Discovery stinger ${stinger.url} must be a two-second cue (got ${seconds.toFixed(2)} s)`
    );
  }
  const prevAudio = globalThis.Audio;
  globalThis.Audio = class MockStingerAudio {
    constructor() {
      this.src = '';
      this.volume = 0;
      this.currentTime = 0;
      this.paused = true;
      this.dataset = {};
    }
    addEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  };
  try {
    const testMusic = new MusicEngine();
    testMusic.setContext({
      mode: 'ambient',
      mapId: 'blackout_megaplex',
      themeMusic: 'blackout_protocol',
      mapSeed: 7541,
    });
    assert.equal(
      testMusic.getState().trackId,
      SOUNDTRACK_CATALOG.maps.blackout_megaplex.ambient,
      "The map's own ambient slot plays first; its theme pack follows in the pool"
    );
    const explored = new Set();
    const mockSim = {
      tick: 40,
      map: { size: 64, sceneSites: [{ id: 's1', kitId: 'waterfront_cargo_harbor', tx: 10, tz: 10 }] },
      fog: { isExplored: (tx, tz) => explored.has(tz * 64 + tx) },
    };
    assert.equal(testMusic.checkLandmarkDiscovery(mockSim), null, 'Nothing explored yet');
    explored.add(10 * 64 + 10);
    assert.equal(testMusic.checkLandmarkDiscovery(mockSim), 'cargo-harbor');
    assert.equal(
      testMusic.checkLandmarkDiscovery(mockSim),
      null,
      'Discovery stinger should play at most once per match'
    );
  } finally {
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }

  const newAmbientIds = [
    'monolith-pulse',
    'sodium-rain',
    'verdigris-transit',
    'meridian-drift',
    'cobalt-conduit',
    'citadel-vespers',
    'rustwind-relay',
    'bioluminescent-tide',
    'overpass-lullaby',
    'halcyon-foundry',
  ];
  for (const id of newAmbientIds) {
    const tr = SOUNDTRACK_CATALOG.tracks[id];
    assert.ok(tr, `Missing new rhythmic ambient track ${id}`);
    assert.equal(tr.mood, 'ambient', `New track ${id} must have mood='ambient'`);
    assert.ok(!tr.beatless, `New rhythmic ambient track ${id} must not set beatless=true`);
  }

  const combatIds = [
    'voltage-riot',
    'swarm-blackout',
    'singularity-chase',
    'scrapyard-siege',
    'railgun-protocol',
    'prism-overdrive',
    'orbital-burn',
    'obsidian-breaker',
    'nomad-convoy',
    'meltdown-foundry',
    'megaplex-zero',
    'ironbloom-foundry',
    'ion-maelstrom',
    'glassbone-resonance',
    'dreadnought-fall',
    'crawler-crush',
    'chitin-stampede',
    'chasm-crossfire',
    'chain-detonation',
    'causeway-neon',
    'blast-plate-advance',
    'aurelia-citadel',
    'acid-harbor',
  ];
  for (const id of combatIds) {
    const tr = SOUNDTRACK_CATALOG.tracks[id];
    assert.ok(tr, `Missing combat track ${id}`);
    assert.ok(
      tr.mood === 'battle' || tr.mood === 'cataclysm',
      `Track ${id} must be combat (battle/cataclysm), got ${tr.mood}`
    );
  }

  for (const [key, slot] of [
    ...Object.entries(SOUNDTRACK_CATALOG.maps),
    ...Object.entries(SOUNDTRACK_CATALOG.factions),
  ]) {
    assert.equal(
      SOUNDTRACK_CATALOG.tracks[slot.ambient]?.mood,
      'ambient',
      `${key}.ambient (${slot.ambient}) must have mood='ambient'`
    );
    assert.equal(
      SOUNDTRACK_CATALOG.tracks[slot.beatless]?.mood,
      'ambient',
      `${key}.beatless (${slot.beatless}) must have mood='ambient'`
    );
    assert.equal(
      SOUNDTRACK_CATALOG.tracks[slot.beatless]?.beatless,
      true,
      `${key}.beatless (${slot.beatless}) must have beatless=true`
    );
    const battleMood = SOUNDTRACK_CATALOG.tracks[slot.battle]?.mood;
    assert.ok(
      battleMood === 'battle' || battleMood === 'cataclysm',
      `${key}.battle (${slot.battle}) must have mood='battle' or 'cataclysm'`
    );
  }

  for (const fId of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    assert.ok(SOUNDTRACK_CATALOG.factions[fId], `Faction ${fId} must be mapped in SOUNDTRACK_CATALOG.factions`);
  }
  const prebuiltIds = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
  for (const mId of prebuiltIds) {
    assert.ok(SOUNDTRACK_CATALOG.maps[mId], `Map ${mId} must be mapped in SOUNDTRACK_CATALOG.maps`);
  }
});

// ============================================================================
// PHASE 3: FACTION MODELS, INFLUENCE/RUBBLE/CRATERS, ON-GROUND BUILD, RETURNING SWARMS,
//          SAVE/RESTORE, RADAR ALERTS + 30 VOICES, AND P2P MULTIPLAYER SYNC
// ============================================================================

// 31 (Test #33). 135 Faction Buildings (27x5) + 90 Faction Units (18x5) + Debris Meshes
test('135 faction buildings (27x5), 90 non-humanoid faction units (18x5), and debris meshes: 0 NaNs & valid geometry per faction', () => {
  const lib = buildCpuModels();
  assert.ok(
    lib.buildingsByFaction && lib.unitsByFaction,
    'Model library must export buildingsByFaction & unitsByFaction'
  );
  assert.ok(
    lib.debris?.rubbleMound && lib.debris?.unitWreck,
    'Model library must export debris.rubbleMound & debris.unitWreck'
  );

  const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
  const buildingTypes = Object.keys(BUILDINGS);
  const unitTypes = Object.keys(UNITS);
  assert.equal(buildingTypes.length, 27);
  assert.equal(unitTypes.length, 18);

  const countModelVerts = (model) => {
    let total = 0;
    for (const part of Object.values(model.parts || {})) {
      if (!part?.mesh?.vertices) continue;
      assertAllFinite(part.mesh.vertices, `${model.id}.vertices`);
      total += part.mesh.vertices.length;
    }
    return total;
  };

  let bldCount = 0;
  for (const bType of buildingTypes) {
    const vertSigs = new Set();
    for (const f of factions) {
      const m = getBuildingModel(lib, bType, f);
      assert.ok(m && m.parts?.body, `Missing building model ${f}/${bType}`);
      const vc = countModelVerts(m);
      assert.ok(vc > 0, `Empty geometry for ${f}/${bType}`);
      vertSigs.add(vc);
      bldCount++;
    }
    assert.ok(vertSigs.size >= 2, `Building ${bType} must have distinct faction geometry across factions`);
  }
  assert.equal(bldCount, 135, 'All 135 faction buildings validated');
  assert.ok(lib.ambient?.orbital_booster?.parts?.body, 'Ambient orbital_booster mesh must exist');
  assert.ok(lib.ambient?.orbital_starship?.parts?.body, 'Ambient orbital_starship mesh must exist');
  assert.ok(countModelVerts(lib.ambient.orbital_booster) > 0, 'orbital_booster must have positive vertex count');
  assert.ok(countModelVerts(lib.ambient.orbital_starship) > 0, 'orbital_starship must have positive vertex count');
  for (const f of factions) {
    const padModel = getBuildingModel(lib, 'launchpad', f);
    assert.ok(padModel?.parts?.body, `${f}/launchpad must have body part`);
    assert.ok(padModel?.parts?.catchCarriage, `${f}/launchpad must have articulated catchCarriage part`);
    assert.equal(
      padModel?.parts?.chopstickL?.parent,
      'catchCarriage',
      `${f}/launchpad chopstickL must parent to catchCarriage`
    );
    assert.equal(
      padModel?.parts?.chopstickR?.parent,
      'catchCarriage',
      `${f}/launchpad chopstickR must parent to catchCarriage`
    );
    // The sim places the arms through this pivot: it must be the shared one for every faction
    assert.equal(
      padModel.parts.catchCarriage.pivot[1],
      LAUNCHPAD_STACK.carriagePivotY,
      `${f}/launchpad carriage pivot must sit at LAUNCHPAD_STACK.carriagePivotY`
    );
    assert.equal(padModel.parts.chopstickL.pivot[1], 0, `${f}/launchpad arms must hang at the carriage pivot height`);
  }
  // Stage heights and catch pins the sim flies and catches by
  const meshYRange = (model) => {
    const v = model.parts.body.mesh.vertices;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      minY = Math.min(minY, v[i + 1]);
      maxY = Math.max(maxY, v[i + 1]);
    }
    return [minY, maxY];
  };
  const [boosterMin, boosterMax] = meshYRange(lib.ambient.orbital_booster);
  assert.ok(Math.abs(boosterMin) < 0.02 && Math.abs(boosterMax - LAUNCHPAD_STACK.boosterHeight) < 0.02);
  const [shipMin, shipMax] = meshYRange(lib.ambient.orbital_starship);
  assert.ok(Math.abs(shipMin) < 0.02 && Math.abs(shipMax - LAUNCHPAD_STACK.shipHeight) < 0.02);
  // Catch pins stick out past the hull on both sides at the pin height the arms close on
  const pinVerts = (model, pinY, side) => {
    const v = model.parts.body.mesh.vertices;
    let n = 0;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
      if (Math.sign(v[i]) === side && Math.abs(v[i]) >= 0.58 && Math.abs(v[i + 1] - pinY) <= 0.07) n++;
    }
    return n;
  };
  for (const side of [-1, 1]) {
    assert.ok(pinVerts(lib.ambient.orbital_booster, LAUNCHPAD_STACK.boosterPinY, side) > 0, 'Booster catch pins');
    assert.ok(pinVerts(lib.ambient.orbital_starship, LAUNCHPAD_STACK.shipPinY, side) > 0, 'Starship catch pins');
  }
  assert.ok(lib.expansion?.maglev_car?.parts?.body, 'Expansion maglev_car mesh must exist');

  let unitCount = 0;
  for (const uType of unitTypes) {
    const vertSigs = new Set();
    for (const f of factions) {
      const m = getUnitModel(lib, uType, f);
      assert.ok(m && m.parts?.body, `Missing unit model ${f}/${uType}`);
      const vc = countModelVerts(m);
      assert.ok(vc > 0, `Empty geometry for ${f}/${uType}`);
      vertSigs.add(vc);
      unitCount++;
    }
    if (uType !== 'skimmer') {
      assert.ok(vertSigs.size >= 2, `Unit ${uType} must have distinct faction geometry across factions`);
    }
  }
  assert.equal(unitCount, 90, 'All 90 faction units validated');

  assert.ok(countModelVerts(lib.debris.rubbleMound) > 0);
  assert.ok(countModelVerts(lib.debris.unitWreck) > 0);
});

// 35 (Test #37). Tactical Radar Alert Pings, 32 ElevenLabs Voice Cues (190 MP3s) & 67-Track OST True Shuffle
test('Tactical radar alert pings, 190 ElevenLabs faction voice MP3s on disk, and 67-track OST true Fisher-Yates shuffle', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.drainAudioEvents(); // flush init events

  // Enemy entering live vision -> enemy_detected ping + announce event
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const intruder = sim.spawnUnit(1, 'scout', yard.x + 6, yard.z);
  sim.step(SIM_DT);
  const evs1 = sim.drainAudioEvents();
  assert.ok(
    sim.alertPings.some((p) => p.kind === 'enemy'),
    'Hostile unit in vision must push enemy radar alert ping'
  );
  assert.ok(
    evs1.some((e) => e.kind === 'announce' && e.cue === 'enemy_detected'),
    'Must emit enemy_detected voice cue'
  );
  assert.ok(sim.getLatestAlertPing(), 'getLatestAlertPing() must return latest alert');

  // Yard damage -> attack ping and announce event kept, but not voiced (yard_under_attack owns Yard speech)
  sim.damageBuilding(yard, 40);
  const evsYard = sim.drainAudioEvents();
  assert.ok(
    sim.alertPings.some((p) => p.kind === 'attack'),
    'Yard damage must push attack radar alert ping'
  );
  const yardAnnounce = evsYard.find((e) => e.kind === 'announce' && e.cue === 'under_attack');
  assert.ok(yardAnnounce, 'Yard damage keeps the under_attack event for its ping sound, toast and combat music');
  assert.equal(yardAnnounce.pingKind, 'attack');
  assert.equal(yardAnnounce.voiced, false, 'Yard damage must not voice the generic under_attack line');

  // Low power -> low_power announce
  const sw = sim.map.spawns[0];
  sim.placeBuilding(0, 'factory', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  const techBld = sim.placeBuilding(0, 'tech', sw.tx + 2, sw.tz + 4, { free: true, instant: true });
  sim.step(SIM_DT);
  const evs3 = sim.drainAudioEvents();
  assert.ok(
    evs3.some((e) => e.kind === 'announce' && e.cue === 'low_power'),
    'Power deficit must emit low_power voice cue'
  );

  // Non-yard building damage -> attack ping + under_attack announce event (far enough from previous attack ping)
  sim.time += 16;
  sim.damageBuilding(techBld, 40);
  const evs2 = sim.drainAudioEvents();
  const bldAnnounce = evs2.find((e) => e.kind === 'announce' && e.cue === 'under_attack');
  assert.ok(bldAnnounce, 'Non-yard building damage must emit under_attack voice cue');
  assert.notEqual(bldAnnounce.voiced, false, 'Non-yard building damage is voiced');

  // Silos full -> silos_full announce
  sim.teams[0].credits = sim.teams[0].storageCap;
  sim.depositCredits(0, 100, yard.x, yard.z);
  const evs4 = sim.drainAudioEvents();
  assert.ok(
    evs4.some((e) => e.kind === 'announce' && e.cue === 'silos_full'),
    'Full storage must emit silos_full voice cue'
  );

  // Enemy picking up a Singularity Core emits the enemy_relic announce cue
  const relicSim = new Simulation({ mapId: 'orbital_graveyard', enableAI: false });
  relicSim.drainAudioEvents();
  const relic = relicSim.relics.relics[0];
  assert.ok(relic, 'orbital_graveyard must spawn a Singularity Core');
  relic.cooldown = 0;
  const eUnit = relicSim.spawnUnit(1, 'engineer', relic.x, relic.z);
  eUnit.x = relic.x;
  eUnit.z = relic.z;
  assert.ok(relicSim.relics.tryPickup(eUnit, relic.id), 'enemy engineer must pick up the core');
  const rev = relicSim.drainAudioEvents();
  assert.ok(
    rev.some((e) => e.kind === 'announce' && e.cue === 'enemy_relic' && e.voiced !== false),
    'Enemy picking up relic must emit a voiced enemy_relic announce cue'
  );

  // Verify all 190 ElevenLabs faction voice MP3s (32 cues x 5 factions + 6 _v2 takes x 5 factions) exist on disk (> 10 KB)
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.equal(VOICE_CUES.length, 32, '32 voice cues per faction');
  assert.ok(VOICE_CUES.includes('victory_signoff'), 'VOICE_CUES must include victory_signoff');
  assert.ok(VOICE_CUES.includes('defeat_signoff'), 'VOICE_CUES must include defeat_signoff');
  const v2Cues = [
    'under_attack',
    'unit_under_attack',
    'construction_complete',
    'unit_ready',
    'enemy_detected',
    'enemy_relic',
  ];
  let voiceFiles = 0;
  for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    for (const cue of VOICE_CUES) {
      const abs = path.join(rootDir, 'assets', 'sfx', 'voices', faction, `${cue}.mp3`);
      assert.ok(fs.existsSync(abs), `Voice MP3 must exist: assets/sfx/voices/${faction}/${cue}.mp3`);
      assert.ok(fs.statSync(abs).size > 10_000, `Voice MP3 must be > 10 KB: ${faction}/${cue}.mp3`);
      voiceFiles++;
    }
    for (const cue of v2Cues) {
      const abs = path.join(rootDir, 'assets', 'sfx', 'voices', faction, `${cue}_v2.mp3`);
      assert.ok(fs.existsSync(abs), `Voice v2 MP3 must exist: assets/sfx/voices/${faction}/${cue}_v2.mp3`);
      assert.ok(fs.statSync(abs).size > 10_000, `Voice v2 MP3 must be > 10 KB: ${faction}/${cue}_v2.mp3`);
      voiceFiles++;
    }
  }
  assert.equal(voiceFiles, 190, 'All 190 ElevenLabs voice MP3s verified');

  // Verify MusicEngine true Fisher-Yates shuffle produces varied opening tracks across fresh starts
  const prevAudio = globalThis.Audio;
  globalThis.Audio = class MockAudio {
    constructor() {
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
    }
    addEventListener() {}
    removeEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  };
  try {
    const openers = new Set();
    for (let i = 0; i < 8; i++) {
      const eng = new MusicEngine();
      eng.setContext({ mode: 'ambient', mapId: 'procedural', factionId: 'ironbloom' });
      const first = eng._shuffleBags?.ambient?.[0] || eng.getState()?.trackId;
      if (first) openers.add(first);
    }
    assert.ok(
      openers.size >= 4,
      `True shuffle across 8 fresh starts must yield >= 4 distinct openers (got ${openers.size})`
    );
  } finally {
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
  assert.ok(intruder);
});

// 37 (Test #39). MusicEngine post-battle deck reuse & error-cascade guard
test('MusicEngine post-battle deck reuse, stale currentTime, and error-cascade guard', () => {
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.dataset = {};
      this.readyState = 0;
      this.currentTime = 0;
      this.duration = NaN;
      this.paused = true;
      this.ended = false;
      this.error = null;
      this.src = '';
      this.volume = 1;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    emit(type) {
      const set = this._listeners.get(type);
      if (!set) return;
      for (const fn of set) fn();
    }
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  }

  globalThis.Audio = MockAudio;
  let eng = null;
  try {
    eng = new MusicEngine();
    eng.unlock();
    eng.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    const deckA = eng._decks[eng._activeIdx];
    deckA.readyState = 4;
    deckA.duration = 200;
    deckA.currentTime = 50;
    deckA.emit('loadedmetadata');
    deckA.emit('canplay');

    // Enter battle mode and mark battle deck ready near end of track
    eng.notifyCombat(10, true);
    eng.update(0.1);
    assert.equal(eng.getState().mode, 'battle');
    for (let i = 0; i < 10; i++) eng.update(0.25);

    const battleDeck = eng._decks[eng._activeIdx];
    battleDeck.readyState = 4;
    battleDeck.duration = 200;
    battleDeck.currentTime = 198;
    battleDeck.emit('loadedmetadata');
    battleDeck.emit('canplay');

    // Transition back to ambient as occurs once combat calms down (reuses deck before metadata finishes loading)
    eng.combatHeat = 0;
    eng.sustainedCombatSec = 0;
    eng.calmSec = 14;
    eng._transitionMode('ambient');
    assert.equal(eng.getState().mode, 'ambient');
    const ambientId = eng.getState().trackId;
    const ambientDeck = eng._decks[eng._activeIdx];
    const inactiveDeck = eng._decks[1 - eng._activeIdx];

    // Simulate stale browser deck values on newly active ambient deck BEFORE loadedmetadata fires
    ambientDeck.readyState = 0;
    ambientDeck.currentTime = 198;
    ambientDeck.duration = 200;
    ambientDeck.paused = false;
    assert.equal(ambientDeck._ready, false);

    for (let i = 0; i < 150; i++) {
      eng.update(1 / 60);
    }
    assert.equal(eng.getState().trackId, ambientId, 'Unready deck with stale currentTime must not cascade tracks');

    // Premature ended/error events on unready or stale decks must not cascade or poison catalog
    ambientDeck.emit('ended');
    assert.equal(eng.getState().trackId, ambientId, 'Unready deck ended event must not advance track');

    ambientDeck.error = { code: 1 };
    ambientDeck.emit('error');
    inactiveDeck.error = { code: 4 };
    inactiveDeck.emit('error');
    assert.notEqual(
      SOUNDTRACK_CATALOG.tracks[ambientId].available,
      false,
      'MEDIA_ERR_ABORTED and stale deck errors must not poison track'
    );
    assert.equal(eng.getState().trackId, ambientId, 'Ignored errors must keep current trackId unchanged');

    // Simulate normal ready playback reaching the crossfade lead window
    ambientDeck.readyState = 4;
    ambientDeck.duration = 200;
    ambientDeck.currentTime = 198;
    ambientDeck.emit('loadedmetadata');
    ambientDeck.emit('canplay');
    eng.update(1 / 60);
    assert.notEqual(
      eng.getState().trackId,
      ambientId,
      'Ready deck reaching crossfade window must advance cleanly once'
    );
  } finally {
    eng?._clearErrorRetryTimer?.();
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
});

// 38 (Test #40). Ironbloom Syndicate Cybertruck naming & 3D mesh validation
test('Ironbloom Syndicate Cybertruck naming helpers and 3D origami mesh validation', () => {
  assert.equal(getDefName(UNITS.scout, 'ironbloom'), 'Cybertruck');
  assert.equal(getDefShort(UNITS.scout, 'ironbloom'), 'CYBERTRUCK');
  assert.ok(getDefDesc(UNITS.scout, 'ironbloom').toLowerCase().includes('stainless-steel wedge'));
  assert.equal(getDefName(UNITS.scout, 'cyberpunk-invalid-fallback'), 'Recon Buggy');
  assert.equal(getDefName(UNITS.scout, 'glassbone'), 'Refractor Delta-Bike');
  assert.equal(getDefName(UNITS.scout, 'chitin'), 'Locust Skimmer');
  assert.equal(getDefName(UNITS.scout, 'aurelia'), 'Outrider Coupe');
  assert.equal(getDefName(UNITS.scout, 'rustborn'), 'Dune-Ripper Technical');

  const lib = buildCpuModels();
  const ibScout = getUnitModel(lib, 'scout', 'ironbloom');
  const gbScout = getUnitModel(lib, 'scout', 'glassbone');
  assert.ok(ibScout && ibScout.parts, 'Ironbloom scout model must exist');

  for (const partName of ['body', 'turret', 'barrel']) {
    const part = ibScout.parts[partName];
    const mesh = part?.mesh;
    const vCount = mesh?.vertexCount ?? (mesh?.vertices ? mesh.vertices.length / 14 : 0);
    const iCount = mesh?.indexCount ?? (mesh?.indices ? mesh.indices.length : 0);
    assert.ok(mesh && vCount > 0 && iCount > 0, `Cybertruck part "${partName}" must have geometry`);
    assertAllFinite(mesh.vertices, `ironbloom.scout.${partName}.vertices`);
    for (let v = 0; v < vCount; v++) {
      const off = v * 14;
      const nLen = Math.hypot(mesh.vertices[off + 3], mesh.vertices[off + 4], mesh.vertices[off + 5]);
      assert.ok(Math.abs(nLen - 1.0) < 1e-2, `Cybertruck ${partName} normal must be unit length (got ${nLen})`);
    }
  }
  assert.notEqual(
    ibScout.parts.body.mesh.vertices.length,
    gbScout.parts.body.mesh.vertices.length,
    'Ironbloom Cybertruck hull vertex count must differ from Glassbone Recon Buggy'
  );
});

test('MusicEngine battle music persists briefly across reload gaps then fades out quickly once combat ends', () => {
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.dataset = {};
      this.readyState = 0;
      this.currentTime = 0;
      this.duration = NaN;
      this.paused = true;
      this.ended = false;
      this.error = null;
      this.src = '';
      this.volume = 1;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  }

  globalThis.Audio = MockAudio;
  let eng = null;
  try {
    eng = new MusicEngine();
    eng.unlock();
    eng.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    const deckA = eng._decks[eng._activeIdx];
    deckA.readyState = 4;
    deckA.duration = 200;
    deckA.paused = false;
    deckA._ready = true;

    // Escalate to max combat heat
    eng.notifyCombat(12, true);
    eng.update(0.1);
    assert.equal(eng.getState().mode, 'battle');
    const battleDeck = eng._decks[eng._activeIdx];
    battleDeck.readyState = 4;
    battleDeck.duration = 200;
    battleDeck.paused = false;
    battleDeck._ready = true;

    // 2.5s quiet lull (e.g. reload cycle) must NOT prematurely drop out of battle mode
    for (let i = 0; i < 10; i++) eng.update(0.25);
    assert.equal(eng.getState().mode, 'battle', 'Battle music should ride over brief 2.5s reload gaps');

    // After 5.5s total quiet, battle mode transitions back to ambient with a fast <= 1.2s exit fade
    for (let i = 0; i < 12; i++) eng.update(0.25);
    assert.equal(
      eng.getState().mode,
      'ambient',
      'Battle music should transition to ambient within ~5.5s after combat ends'
    );
    assert.equal(eng.getState().crossfading, true, 'Transition should begin an exit crossfade when decks are ready');
    assert.ok(eng._fade.duration <= 1.2, `Expected fast battle-exit crossfade <= 1.2s, got ${eng._fade.duration}`);

    // Finish the crossfade within 1.1s
    for (let i = 0; i < 5; i++) eng.update(0.22);
    assert.equal(eng.getState().crossfading, false, 'Battle-to-ambient fade should complete cleanly within 1.1s');
  } finally {
    eng?._clearErrorRetryTimer?.();
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
});

// 53. Faction & Prerequisite Naming Consistency Across Config, Research & Powers
test('Faction building/unit names, short labels, upgrades, and prereqs use consistent naming', () => {
  assert.equal(BUILDINGS.tech.name, 'Resonance Lab');
  assert.equal(BUILDINGS.tech.short, 'RES. LAB');
  assert.notEqual(
    RESEARCH.upg_sat_optics.short,
    BUILDINGS.radar.short,
    'Satellite Optics short tag must not collide with Sat-Link building'
  );

  const factions = ['ironbloom', 'glassbone', 'chitin'];
  const allDefs = [
    ...Object.values(BUILDINGS),
    ...Object.values(UNITS),
    ...Object.values(RESEARCH),
    ...Object.values(POWERS),
  ];
  for (const def of allDefs) {
    for (const p of def.prereq || []) {
      const pDef = BUILDINGS[p] || RESEARCH[p] || UNITS[p];
      assert.ok(pDef, `Prereq '${p}' on '${def.id}' must resolve to a valid definition`);
      for (const f of factions) {
        assert.ok(getDefName(pDef, f).length > 0, `Prereq '${p}' must have non-empty name for faction ${f}`);
      }
    }
  }

  assert.equal(getDefName(BUILDINGS.wall, 'ironbloom'), 'Blast Wall');
  assert.equal(getDefName(BUILDINGS.wallgate, 'ironbloom'), 'Blast Gatehouse');
  assert.equal(getDefName(BUILDINGS.wallturret, 'ironbloom'), 'Bastion Gun-Wall');
  assert.equal(getDefName(UNITS.scout, 'ironbloom'), 'Cybertruck');
  assert.ok(
    getDefDesc(BUILDINGS.factory, 'ironbloom').includes('Cybertruck'),
    'Ironbloom War Foundry desc must name Cybertrucks'
  );
  assert.ok(
    getDefDesc(RESEARCH.upg_wall_t2, 'ironbloom').includes('Blast Wall'),
    'Ironbloom T2 wall upgrade must name Blast Walls'
  );
  assert.ok(
    getDefDesc(RESEARCH.upg_wall_t3, 'chitin').includes('Carapace Rampart'),
    'Chitin T3 wall upgrade must name Carapace Ramparts'
  );
});

// 66. All 27 Wave 1 Expansion 3D Models Exist & Have Valid Finite Geometry (includes maglev_car)
test('All 27 Expansion 3D models in buildCpuModels().expansion contain finite non-empty geometry', () => {
  const lib = buildCpuModels();
  assert.ok(lib.expansion, 'Model library must expose expansion category');
  assert.equal(EXPANSION_MODEL_IDS.length, 27, 'Must define all 27 Wave 1 expansion model IDs');
  for (const id of EXPANSION_MODEL_IDS) {
    const m = lib.expansion[id];
    assert.ok(m && m.parts, `Missing expansion 3D model: ${id}`);
    let verts = 0;
    for (const part of Object.values(m.parts)) {
      if (!part?.mesh?.vertices) continue;
      assertAllFinite(part.mesh.vertices, `expansion.${id}.vertices`);
      verts += part.mesh.vertices.length;
    }
    assert.ok(verts > 0, `Expansion model ${id} must have non-empty vertex geometry`);
  }
});

// 67. Wave 1 ElevenLabs SFX (11 MP3s), 24 Expansion Voices & 3 Cataclysm Music MP3s Exist on Disk
test('Wave 1 ElevenLabs audio manifests (11 SFX, 24 faction voices, 3 Cataclysm music MP3s) exist locally on disk', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const sfxKeys = Object.keys(EXPANSION_SFX_MANIFEST);
  assert.equal(sfxKeys.length, 11);
  for (const k of sfxKeys) {
    const entry = EXPANSION_SFX_MANIFEST[k];
    const rel = Array.isArray(entry?.urls) ? entry.urls[0] : entry?.url || entry;
    const abs = path.join(rootDir, String(rel).replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 20_000, `Missing/empty Wave 1 SFX: ${abs}`);
  }
  assert.equal(EXPANSION_VOICE_CUES.length, 8);
  assert.equal(Object.keys(EXPANSION_MUSIC_TRACKS).length, 3);
  for (const t of Object.values(EXPANSION_MUSIC_TRACKS)) {
    const abs = path.join(rootDir, t.url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 1_000_000, `Missing/small Cataclysm track: ${abs}`);
  }
});

// 69. 5 Factions (Aurelia & Rustborn), Models, Audio Profiles, Voices & Wave 2 SFX/Music on Disk
test('Wave 2 Factions (aurelia, rustborn), models (135 blds / 85 units / 8 features), audio profiles & MP3 assets on disk', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const fId of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    assert.ok(FACTIONS[fId], `FACTIONS must contain ${fId}`);
    assert.ok(VALID_FACTIONS.has(fId), `netSync VALID_FACTIONS must include ${fId}`);
    assert.ok(getDefName(BUILDINGS.yard, fId).length > 0);
    assert.ok(getDefName(UNITS.towrig, fId).length > 0);
  }
  assert.ok(FACTIONS.aurelia.speedMult > 1.0 && FACTIONS.aurelia.powerOutputMult > 1.0);
  assert.ok(
    (FACTIONS.rustborn.unitCostMult ?? FACTIONS.rustborn.costMult) < 1.0 &&
      FACTIONS.rustborn.costMult === 1.0 &&
      FACTIONS.rustborn.salvageMult > 1.0
  );

  assert.equal(WAVE2_BUILDING_IDS.length, 5);
  assert.equal(WAVE2_UNIT_IDS.length, 3);
  const lib = buildCpuModels();
  for (const fid of WAVE2_FEATURE_MODEL_IDS) {
    assert.ok(lib.wave2?.[fid], `Missing wave2 feature model: ${fid}`);
  }

  for (const [k, entry] of Object.entries(WAVE2_SFX_MANIFEST)) {
    const rel = Array.isArray(entry?.urls) ? entry.urls[0] : entry?.url;
    const abs = path.join(rootDir, String(rel).replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 10_000, `Missing Wave 2 SFX ${k}: ${abs}`);
  }
  assert.ok(WAVE2_FACTION_AUDIO_PROFILES.aurelia && WAVE2_FACTION_AUDIO_PROFILES.rustborn);
  for (const fac of ['aurelia', 'rustborn']) {
    for (const cue of ['under_attack', 'unit_ready', 'construction_complete']) {
      const abs = path.join(rootDir, 'assets', 'sfx', 'voices', fac, `${cue}.mp3`);
      assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 10_000, `Missing voice cue ${fac}/${cue}.mp3`);
    }
  }
  for (const tr of Object.values(WAVE2_MUSIC_TRACKS)) {
    const abs = path.join(rootDir, tr.url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 1_000_000, `Missing Wave 2 music ${tr.id}`);
  }
});

// 85. MusicEngine 44-track Calm-Only Jukebox, Shuffled Playthroughs & Battle-Only Combat Pool
test('MusicEngine restricts jukebox & idle shuffle to calm ambient tracks and reserves battle tracks for combat', () => {
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.dataset = {};
      this.readyState = 4;
      this.currentTime = 0;
      this.duration = 180;
      this.paused = true;
      this.ended = false;
      this.error = null;
      this.src = '';
      this.volume = 1;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  }

  globalThis.Audio = MockAudio;
  try {
    const eng = new MusicEngine();
    eng.unlock();

    const catalog = eng.getCatalog();
    assert.equal(
      catalog.length,
      49,
      `getCatalog() must expose strictly the 49 calm ambient tracks (got ${catalog.length})`
    );
    assert.ok(
      catalog.every((t) => t.mood === 'ambient'),
      'Every track in player jukebox catalog must be mood=ambient'
    );

    // Battle/cataclysm tracks cannot be manually queued in the calm jukebox
    for (const battleId of [
      'scrapyard-siege',
      'causeway-neon',
      'ironbloom-foundry',
      'glassbone-resonance',
      'aurelia-citadel',
      'acid-harbor',
    ]) {
      assert.equal(
        eng.playTrack(battleId, { manual: true }),
        false,
        `Battle track ${battleId} must be excluded from manual jukebox`
      );
    }

    // Entering cataclysm mode must include battle + cataclysm combat tracks (>=15)
    eng.setContext({ mode: 'cataclysm' });
    const catPool = eng._resolvePool('cataclysm');
    assert.ok(catPool.length >= 15, `Cataclysm pool must span cataclysm + battle tracks (>=15, got ${catPool.length})`);

    // Outside combat, nextTrack() rotates through calm ambient tracks without ever playing battle/cataclysm tracks
    eng.setContext({ mode: 'ambient', mapId: 'megacity', mapSeed: 101 });
    const calmSeen = new Set();
    for (let i = 0; i < 24; i++) {
      eng.nextTrack();
      const id = eng.getState().trackId;
      calmSeen.add(id);
      assert.equal(
        SOUNDTRACK_CATALOG.tracks[id]?.mood,
        'ambient',
        `Idle nextTrack() must only play ambient tracks, got ${id}`
      );
    }
    assert.ok(
      calmSeen.size >= 18,
      `Calm nextTrack() shuffle must visit distinct ambient tracks (>=18, got ${calmSeen.size})`
    );

    // playTrack() selects any calm track and protects it in manualMode until setManualMode(false)
    const chosenId = 'neon-solstice';
    assert.equal(eng.playTrack(chosenId, { manual: true }), true);
    assert.equal(eng.getState().trackId, chosenId);
    assert.equal(eng.getState().manualMode, true);
    eng.notifyCombat(10, true);
    eng.update(0.2);
    assert.equal(eng.getState().trackId, chosenId, 'Manual track selection must not be hijacked by combat escalation');

    eng.setManualMode(false);
    assert.equal(eng.getState().manualMode, false);
  } finally {
    globalThis.Audio = prevAudio;
  }
});

// 87. Clickable Map Object Inspector & Discovery
test('Map object discovery, picking, FoW filtering & detailed tooltips work across maps', () => {
  for (const mapId of ['sunken_harbor', 'rustbasin']) {
    const sim = new Simulation({ mapId, difficulty: 'medium', enableAI: false, seed: 2026 });

    // Initially only explored objects around spawn are returned (unexplored deep-map vaults hidden)
    const fogVisible = getInspectableMapObjects(sim, 0);
    const hiddenVault = (sim.caches?.vaults || []).find((v) => !sim.getTeamFog(0).isWorldExplored(v.x, v.z));
    if (hiddenVault) {
      assert.equal(
        fogVisible.some((o) => o.kind === 'vault' && o.id === hiddenVault.id),
        false,
        `${mapId}: unexplored Vault should stay hidden behind Fog of War`
      );
    }

    // Reveal map and inspect every discoverable interactable object
    sim.getTeamFog(0).grid.fill(FOG_VISIBLE);
    const allObjects = getInspectableMapObjects(sim, 0);
    assert.ok(
      allObjects.length >= 6,
      `${mapId}: expected >= 6 inspectable map objects when revealed, got ${allObjects.length}`
    );
    assert.ok(
      allObjects.some((o) => o.kind === 'salvage_relay'),
      `${mapId}: expected salvage_relay objects`
    );

    for (const obj of allObjects) {
      const desc = describeMapObject(sim, obj, 0);
      assert.ok(desc, `${mapId}: describeMapObject returned null for ${obj.kind}:${obj.id}`);
      for (const field of ['title', 'subtitle', 'ringBadge', 'howToUse', 'benefit']) {
        assert.ok(
          typeof desc[field] === 'string' && desc[field].trim().length > 0,
          `${mapId}: ${obj.kind} missing ${field}`
        );
        assert.equal(
          /undefined|NaN/.test(desc[field]),
          false,
          `${mapId}: ${obj.kind}.${field} contains undefined/NaN: ${desc[field]}`
        );
      }
    }

    // Picking by world coordinate hits the targeted relay and misses empty space
    const relay = allObjects.find((o) => o.kind === 'salvage_relay');
    const picked = pickMapObjectAtScreen(sim, 0, 0, 0, null, 0, 0, { wx: relay.x, wz: relay.z });
    assert.ok(picked && picked.kind === 'salvage_relay' && picked.id === relay.id, `${mapId}: relay pick mismatch`);
    const miss = pickMapObjectAtScreen(sim, 0, 0, 0, null, 0, 0, { wx: -500, wz: -500 });
    assert.equal(miss, null, `${mapId}: far pick should return null`);
  }
});

// ============================================================================
// WAVE 4 TESTS (#88–#91): 192x192 AoE4 MACRO WORLD, DISTRICTS, 28 PROPS & SCALE
// ============================================================================

// 90. 28 New Wave 4 City Architecture & Infrastructure Prop Models
test('Wave 4 28 new non-skyscraper city architecture props: finite meshes & destructibility stats', () => {
  const lib = buildCpuModels();
  const wave4Keys = Object.keys(WAVE4_CITY_PROP_STATS);
  assert.equal(wave4Keys.length, 28, `Expected 28 Wave 4 city prop stats keys, got ${wave4Keys.length}`);
  assert.ok(
    Object.keys(lib.props).length >= 68,
    `Expected >= 68 total prop models, got ${Object.keys(lib.props).length}`
  );

  for (const key of wave4Keys) {
    const model = lib.props[key];
    assert.ok(model && model.parts?.body?.mesh, `Wave 4 prop "${key}" must exist in buildCpuModels().props`);
    const mesh = model.parts.body.mesh;
    assert.ok(mesh.vertices.length > 0 && mesh.indices.length > 0, `Wave 4 prop "${key}" must have non-zero triangles`);
    assertAllFinite(mesh.vertices, `wave4Props.${key}`);
  }
});

// 91. Monumental Varied Non-Square Player Buildings & 4x4 MCV Deploy
test('Wave 4 Monumental non-square building footprints, 135 valid faction models & 4x4 MCV deploy', () => {
  assert.equal(`${BUILDINGS.yard.w}x${BUILDINGS.yard.h}`, '4x4');
  assert.equal(`${BUILDINGS.wonder.w}x${BUILDINGS.wonder.h}`, '5x5');
  assert.equal(`${BUILDINGS.superweapon.w}x${BUILDINGS.superweapon.h}`, '5x4');
  assert.equal(`${BUILDINGS.factory.w}x${BUILDINGS.factory.h}`, '5x3');
  assert.equal(`${BUILDINGS.refinery.w}x${BUILDINGS.refinery.h}`, '4x3');
  assert.equal(`${BUILDINGS.droidbay.w}x${BUILDINGS.droidbay.h}`, '3x4');
  assert.equal(`${BUILDINGS.power.w}x${BUILDINGS.power.h}`, '3x2');
  assert.equal(`${BUILDINGS.silo.w}x${BUILDINGS.silo.h}`, '2x3');

  const lib = buildCpuModels();
  const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
  for (const fac of factions) {
    for (const [bKey, bDef] of Object.entries(BUILDINGS)) {
      const m = getBuildingModel(lib, bKey, fac);
      assert.ok(m && m.parts, `Missing building model ${fac}.${bKey}`);
      let verts = 0;
      const halfX = bDef.w * TILE_SIZE * 0.5;
      const halfZ = bDef.h * TILE_SIZE * 0.5;
      for (const [pName, part] of Object.entries(m.parts)) {
        const mv = part?.mesh?.vertices;
        if (!mv) continue;
        verts += mv.length / 14;
        assertAllFinite(mv, `${fac}.${bKey}.${pName}`);
      }
      assert.ok(verts > 0 && halfX >= 1 && halfZ >= 1, `${fac}.${bKey} must have vertices`);
    }
  }

  // Test packing 4x4 Yard -> moving MCV -> redeploying 4x4 Yard
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 6000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(sim.executeNetCommand(0, 'packYard', { buildingId: yard.id }), 'Pack 4x4 Yard to MCV');
  for (let i = 0; i < 65 && !sim.units.some((u) => u.team === 0 && u.type === 'mcv'); i++) sim.step(SIM_DT);
  const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(mcv, 'Yard must finish packing into MCV');
  assert.ok(sim.executeNetCommand(0, 'deployMcv', { unitIds: [mcv.id] }), 'Redeploy MCV back into 4x4 Yard');
  const newYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(newYard && newYard.w === 4 && newYard.h === 4, 'Redeployed Yard keeps 4x4 footprint');
});

// 93. Live Entity Stats Inspector (Units, Buildings & Research/Veterancy/Adjacency Modifiers)
test('Entity Stats Inspector: descriptions, live boosted stats & modifier badges for units and buildings', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected starting Yard');
  const yardInfo = getEntityInspectorData(sim, yard);
  assert.ok(yardInfo && yardInfo.description.length > 10, 'Yard must have non-empty description');
  assert.ok(yardInfo.maxHp > 0 && yardInfo.baseHp > 0, 'Yard must report live maxHp & baseHp');
  assert.ok(
    yardInfo.stats.some((s) => s.id === 'sight'),
    'Yard stats must include sight'
  );

  const tank = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z + 8);
  assert.ok(tank, 'Expected spawned Tank');
  const baseInfo = getEntityInspectorData(sim, tank);
  assert.ok(baseInfo.description.length > 10, 'Tank must have description');
  const dmgBase = baseInfo.stats.find((s) => s.id === 'dmg');
  const rngBase = baseInfo.stats.find((s) => s.id === 'range');
  const numOf = (s) => parseFloat(String(s?.value || '0'));
  assert.ok(dmgBase && numOf(dmgBase) > 0 && rngBase && numOf(rngBase) > 0, 'Tank must report positive dmg and range');

  // Unlock research upgrades & grant veterancy
  sim.teams[0].research.add('upg_voltaic_ammo');
  sim.teams[0].research.add('upg_armor_hp');
  sim.teams[0].research.add('upg_sat_optics');
  tank.vetRank = 2;
  tank.kills = 7;

  const boostedInfo = getEntityInspectorData(sim, tank);
  const dmgBoosted = boostedInfo.stats.find((s) => s.id === 'dmg');
  const rngBoosted = boostedInfo.stats.find((s) => s.id === 'range');
  assert.ok(
    numOf(dmgBoosted) > numOf(dmgBase) && dmgBoosted.state === 'buff',
    'Upgraded Tank dmg must show buff state'
  );
  assert.ok(
    numOf(rngBoosted) > numOf(rngBase) && rngBoosted.state === 'buff',
    'Optics Tank range must show buff state'
  );
  assert.ok(
    boostedInfo.buffs.some((m) => m.label.includes('Depleted-Slag Shells') || m.label.includes('STARSHIELD FC')),
    'Tank buffs list active faction-themed research'
  );

  // Upgraded T3 wall armor DR buff + multi-selection summary
  let wall = null;
  for (const [dx, dz] of [
    [-2, 0],
    [-3, 0],
    [0, -2],
    [5, -2],
    [-2, 4],
    [5, 4],
  ]) {
    wall = sim.placeBuilding(0, 'wall', yard.tx + dx, yard.tz + dz, { free: true, instant: true });
    if (wall) break;
  }
  assert.ok(wall, 'Expected placed wall');
  wall.wallTier = 3;
  const wallInfo = getEntityInspectorData(sim, wall);
  assert.ok(
    wallInfo.stats.some((s) => s.id === 'armor' && s.state === 'buff'),
    'Upgraded wall shows armor DR buff'
  );

  const tank2 = sim.spawnUnit(0, 'tank', yard.x + 10, yard.z + 8);
  const multi = getMultiSelectionSummary(sim, [tank, tank2], false);
  assert.ok(
    multi && multi.stats.some((s) => s.id === 'totdps' && s.label === 'SQUAD DPS'),
    'Multi-selection summarizes SQUAD DPS'
  );
});

// 96. Wave 5 Living Cyberpunk Buildings, Entity Stats Inspector & 24-Light Renderer Scaling
test('Wave 5 buildings (8 finite models), Entity Stats Inspector API & 24-light Renderer config', () => {
  const wave5Ids = Object.keys(WAVE5_CITY_PROP_STATS);
  assert.equal(wave5Ids.length, 8, `Expected 8 Wave 5 buildings, got ${wave5Ids.length}`);
  const lib = buildCpuModels();
  for (const id of wave5Ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts && Object.keys(model.parts).length >= 1, `Missing Wave 5 model in lib.props: ${id}`);
  }

  const sim = new Simulation(generateMap('rustbasin', 77), { enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const unit = sim.units.find((u) => u.team === 0);
  const bInfo = getEntityInspectorData(sim, yard);
  const uInfo = getEntityInspectorData(sim, unit);
  assert.ok(
    bInfo && bInfo.stats?.length >= 3 && bInfo.description?.length > 10,
    'Building inspector must return description & stats'
  );
  assert.ok(
    uInfo && uInfo.stats?.length >= 4 && uInfo.description?.length > 10,
    'Unit inspector must return description & stats'
  );

  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const rendererSrc = fs.readFileSync(path.join(rootDir, 'src/engine/renderer.ts'), 'utf8');
  assert.ok(/MAX_POINT_LIGHTS\s*=\s*24/.test(rendererSrc), 'Renderer must support MAX_POINT_LIGHTS = 24');
  assert.ok(/uPointLightPosRad\[24\]/.test(TERRAIN_CEL_FS), 'Shaders must declare 24 point lights');
});

// 100. Boot Splash Presence, Fog-of-War City Glow Shader/Renderer & Core Vault Bonus Clarity
test('Boot splash HTML/CSS/JS, Fog city glow shader/renderer config & Core Vault active bonus clarity', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const loadingCss = fs.readFileSync(path.join(rootDir, 'styles/loading.css'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(rootDir, 'src/engine/renderer.ts'), 'utf8');

  assert.ok(fs.existsSync(path.join(rootDir, 'assets/loading-bg.jpg')), 'assets/loading-bg.jpg must exist');
  assert.ok(
    loadingCss.includes('.boot-splash') && loadingCss.includes('body.is-booting'),
    'loading.css must style .boot-splash and body.is-booting'
  );
  for (const id of [
    'boot-splash',
    'boot-fx-canvas',
    'boot-progress-fill',
    'boot-progress-pct',
    'boot-stage-text',
    'boot-tip-text',
    'boot-audio-btn',
    'boot-audio-title',
    'res-pop-val',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  assert.ok(/<body[^>]*class="[^"]*is-booting/.test(html), 'index.html body must start with is-booting');

  const { BootSplashController, BOOT_TACTICAL_TIPS } = await import('../src/ui/bootSplash.js');
  assert.equal(typeof BootSplashController, 'function');
  assert.ok(Array.isArray(BOOT_TACTICAL_TIPS) && BOOT_TACTICAL_TIPS.length >= 6);

  assert.ok(/uniform\s+sampler2D\s+uCityGlowTex/.test(TERRAIN_CEL_FS), 'shaders.js must declare uCityGlowTex');
  assert.ok(/sampleFogCloud\s*\(/.test(TERRAIN_CEL_FS), 'shaders.js must define sampleFogCloud');
  assert.ok(
    /fogMasks\.x\s*<\s*0\.008\)\s*discard/.test(CRYSTAL_INSTANCED_FS),
    'shaders.js must discard prop/crystal silhouettes under unexplored FoW'
  );
  assert.ok(
    rendererSrc.includes('cityGlowTex') && rendererSrc.includes('_buildAndUploadCityGlowTex'),
    'renderer.js must build and upload cityGlowTex'
  );

  // Core Vault Wave-2 specs & socketed Yard entityStats bonus clarity
  const auSpecs = getVaultTierSpecs('aurelia');
  const rbSpecs = getVaultTierSpecs('rustborn');
  assert.equal(auSpecs.length, 3);
  assert.ok(
    auSpecs[1].summary.includes('Chain') || auSpecs[1].summary.includes('Armor'),
    'Aurelia T2 spec must describe Apex bonus'
  );
  assert.ok(
    rbSpecs[1].summary.includes('30%') || rbSpecs[1].summary.includes('Splash'),
    'Rustborn T2 spec must describe Apex bonus'
  );

  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const relic = sim.relics?.relics?.[0];
  assert.ok(yard && relic, 'Expected starting Yard and Singularity Core relic');
  relic.carrierId = null;
  relic.socketBuildingId = yard.id;
  relic.socketTeam = 0;

  const bonuses = sim.relics.getTeamBonuses(0);
  assert.equal(bonuses.coreCount, 1);
  assert.ok(
    Array.isArray(bonuses.activeEffects) && bonuses.activeEffects.length >= 2,
    'getTeamBonuses must include activeEffects list'
  );
  assert.ok(
    Array.isArray(bonuses.tiers) && bonuses.tiers[0].active === true && bonuses.tiers[1].active === false,
    'getTeamBonuses must include tier breakdown'
  );

  const yardInfo = getEntityInspectorData(sim, yard);
  assert.ok(
    yardInfo.buffs.some((b) => /1 Singularity Core/i.test(b.label)),
    'Socketed Yard stats must display socketed core count'
  );
  assert.ok(
    yardInfo.buffs.some((b) => /\+20% VTX/i.test(b.label)),
    'Socketed Yard stats must display concrete active Vault bonuses'
  );
});

test('boot music chip keeps one width whatever the state word, icon or track title', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const css = fs.readFileSync(path.join(rootDir, 'styles/loading.css'), 'utf8');
  const rule = (sel) => {
    const re = new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`);
    const m = css.match(re);
    assert.ok(m, `loading.css has a ${sel} rule`);
    return m[1];
  };
  const btn = rule('.boot-audio-btn');
  assert.match(btn, /\bwidth:\s*\d+px;/, 'the chip has a fixed px width');
  assert.match(btn, /box-sizing:\s*border-box;/, 'padding and borders sit inside that width');
  const width = Number(btn.match(/\bwidth:\s*(\d+)px;/)[1]);
  // Longest state label, CHILL OST · CLICK TO PLAY (25 mono chars at 8.5px, 0.12em spacing), plus
  // padding, borders, the 17px icon and the 11px gap.
  assert.ok(width >= 25 * 8.5 * 0.72 + 28 + 4 + 17 + 11, `width ${width}px fits the longest state label`);
  assert.match(rule('.boot-eq-bars'), /flex:\s*none;/, 'the icon box never grows or shrinks');
  assert.match(rule('.boot-eq-bars'), /\bwidth:\s*17px;/, 'the icon box is fixed');
  const meta = rule('.boot-audio-meta');
  assert.match(meta, /min-width:\s*0;/, 'the text column may shrink below its content');
  for (const sel of ['.boot-audio-kicker', '.boot-audio-title']) {
    const r = rule(sel);
    assert.match(r, /white-space:\s*nowrap;/, `${sel} stays on one line`);
    assert.match(r, /text-overflow:\s*ellipsis;/, `${sel} ellipsizes`);
  }
  // No state rule may change the chip's box or the text metrics.
  const stateRules = [...css.matchAll(/\.boot-audio-btn\.is-(?:muted|locked)[^{]*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(stateRules.length >= 3, 'muted and locked state rules exist');
  for (const body of stateRules) {
    assert.ok(
      !/(^|[\s;])(width|min-width|max-width|padding|gap|border-width|font-size|letter-spacing)\s*:/.test(body),
      `a state rule changes the chip size: ${body.trim()}`
    );
  }

  // Every state word, and the full title in a tooltip.
  const { BootSplashController } = await import('../src/ui/bootSplash.js');
  const mk = () => ({
    textContent: '',
    title: '',
    attrs: {},
    classes: new Set(),
    classList: {
      toggle(c, on) {
        this._s[on ? 'add' : 'delete'](c);
      },
      _s: new Set(),
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  });
  const ctl = Object.create(BootSplashController.prototype);
  ctl.audioBtn = mk();
  ctl.audioKickerEl = mk();
  ctl.audioTitleEl = mk();
  const states = [
    [{ title: 'Glassbone Resonance', unlocked: false, muted: false }, 'CHILL OST · CLICK TO PLAY'],
    [{ title: 'Sublevel Haze', unlocked: true, muted: false }, 'CHILL OST · PLAYING'],
    [{ title: 'Sublevel Haze', unlocked: true, muted: true }, 'CHILL OST · MUTED'],
    [{ title: 'Sublevel Haze', unlocked: false, muted: true }, 'CHILL OST · MUTED'],
  ];
  for (const [state, kicker] of states) {
    ctl.syncAudio(state);
    assert.equal(ctl.audioKickerEl.textContent, kicker);
    assert.ok(kicker.length <= 25, `${kicker} is no longer than the label the width is sized for`);
    assert.equal(ctl.audioTitleEl.title, state.title.toUpperCase(), 'the full title is in the tooltip');
  }
});

test('player-facing text names no build tech, but keeps the post-quantum callout', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  // Visible page text: the title plus the body, without comments, scripts and JSON-LD.
  const title = html.match(/<title>([^<]*)<\/title>/)[1];
  const body = html
    .slice(html.indexOf('<body'))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/g, '');
  // Case-insensitive names, plus SNAP/SDP/P2P as upper-case acronyms (a unit may still snap).
  const techWords =
    /WebGL|GLSL|shader|lockstep|20 ?Hz|WebRTC|SCTP|OPFS|IndexedDB|WebMCP|Vercel|TypeScript|Gemini|Prompt API|HTML-in-Canvas|Origin Trial/i;
  const tech = { test: (t) => techWords.test(t) || /\b(?:SNAP|SDP|P2P)\b/.test(t) };
  assert.ok(!tech.test(title), `<title> names build tech: ${title}`);
  const visible = body.replace(/<[^>]*\b(?:id|class|for|data-[\w-]+)="[^"]*"/g, '<x');
  const hit =
    visible.match(new RegExp(`.{0,40}(?:${techWords.source}).{0,40}`, 'i')) ||
    visible.match(/.{0,40}\b(?:SNAP|SDP|P2P)\b.{0,40}/);
  assert.ok(!hit, `index.html body names build tech: ${hit?.[0]}`);
  assert.ok(
    html.includes(
      '<span id="boot-pqc-info" title="Post-Quantum Cryptography: Hybrid X25519-ML-KEM-768 &amp; ML-DSA-65">POST-QUANTUM ML-KEM-768 / ML-DSA-65</span>'
    ),
    'the boot screen keeps its post-quantum callout'
  );

  const { BOOT_TACTICAL_TIPS } = await import('../src/ui/bootSplash.js');
  for (const tip of BOOT_TACTICAL_TIPS) assert.ok(!tech.test(tip), `boot tip names build tech: ${tip}`);
  const main = fs.readFileSync(path.join(rootDir, 'src/main.ts'), 'utf8');
  for (const m of main.matchAll(/bootSplash\.setStage\(\d+, '([^']*)'\)/g)) {
    assert.ok(!tech.test(m[1]), `boot stage names build tech: ${m[1]}`);
  }
});

test('Phase 5 Neon Atlas: HTML-in-Canvas 2048x2048 slots, callsign sanitization, building signage mounts & AI sector ticker', async () => {
  const {
    extractSignageStateFromSim,
    HtmlSignageAtlas,
    sanitizeCallsignForSignage,
    getHqSlotIndex,
    SIGNAGE_ATLAS_WIDTH,
    SIGNAGE_ATLAS_HEIGHT,
    SIGNAGE_SLOTS,
  } = await import('../src/engine/htmlSignageAtlas.js');
  const { BUILDING_SIGNAGE_MOUNTS, PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const { generateSectorTickerHeadline } = await import('../src/ai/localAi.js');
  const { PERF_RELIEF_LEVELS } = await import('../src/engine/perfGovernor.js');
  const { HUD2_LENSES, renderMinimapLensOverlay } = await import('../src/ui/hudV2.js');

  assert.equal(SIGNAGE_ATLAS_WIDTH, 2048);
  assert.equal(SIGNAGE_ATLAS_HEIGHT, 2048);
  assert.ok(SIGNAGE_SLOTS.length >= 28 && SIGNAGE_SLOTS.length <= 32);

  assert.equal(sanitizeCallsignForSignage('<script>alert(1)</script>'), 'ALERT 1');
  assert.equal(sanitizeCallsignForSignage('  <b onclick=x>nova_01</b>\u200B\n  '), 'NOVA_01');
  assert.equal(sanitizeCallsignForSignage('cyber_ace-99'), 'CYBER_ACE-99');
  assert.equal(sanitizeCallsignForSignage('   \u0000\u200B!!!   '), 'CMDR');
  assert.ok(sanitizeCallsignForSignage('ABCDEFGHIJKLMNOPQRSTUVWXYZ').length <= 16);
  assert.ok(getHqSlotIndex(0) >= 0 && getHqSlotIndex(1) >= 0);

  assert.ok(BUILDING_SIGNAGE_MOUNTS.yard?.length >= 1, 'Player Yard must define signage mounts');
  assert.ok(BUILDING_SIGNAGE_MOUNTS.refinery?.length >= 1, 'Refinery must define signage mounts');
  assert.ok(BUILDING_SIGNAGE_MOUNTS.superweapon?.length >= 1, 'Superweapon must define signage mounts');
  assert.ok(PROP_SIGNAGE_MOUNTS.highwayGantrySpan?.length >= 1, 'Wave 6 highwayGantrySpan must define signage mounts');

  const signageState = extractSignageStateFromSim({
    worldMechanics: { bridges: [{ state: 'destroyed' }] },
    hazards: { geoVents: [{ suppressed: false, tappedByTeam: -1, eruptionTimer: 8.2 }] },
  });
  assert.equal(signageState.bridgesDestroyed, 1);
  assert.ok(signageState.nextGeoEruptionSec <= 9);
  const fakeProto = { _economyHistory: [1.0, 1.1] };
  const descriptors = HtmlSignageAtlas.prototype._buildTileDescriptors.call(fakeProto, signageState);
  assert.ok(descriptors[16].title.includes('BRIDGE OUT'), 'wide_highway must react to destroyed bridges');
  assert.ok(descriptors[10].title.includes('ERUPTION'), 'sq_hazard must react to geo-vent eruption countdown');

  assert.ok(HUD2_LENSES.includes('transit'), 'HUD2_LENSES must include transit lens');
  assert.doesNotThrow(() =>
    renderMinimapLensOverlay(
      null,
      { map: { urbanDistricts: [{ id: 'd1', cx: 30, cz: 30, radius: 14, label: 'HELIOS' }] } },
      'transit',
      160,
      160,
      1.0
    )
  );

  const ticker = await generateSectorTickerHeadline({
    mapId: 'rustbasin',
    mapName: 'Rust Basin',
    districtNames: ['CORE PLAZA'],
    bridgeCount: 2,
    tunnelCount: 1,
    activeDisaster: 'Neon Rain',
  });
  assert.ok(typeof ticker.headline === 'string' && ticker.headline.length >= 6);
  assert.ok(
    Object.values(PERF_RELIEF_LEVELS).every(
      (t) => typeof t.signageIntervalMs === 'number' && typeof t.maxEnvLights === 'number'
    )
  );
});

test('Bugfix regressions: lighting parses hex ambientEmitters without NaN and minimap gates maglev/sacred under FoW', async () => {
  const { lightingMethods } = await import('../src/engine/render/lighting.js');
  const { MinimapController } = await import('../src/ui/minimap.js');

  const fakeRenderer = {
    ignoreFog: true,
    perfRelief: {},
    _envUniforms: { night: 0.4, wetness: 0.1 },
    _pointLightPosRad: new Float32Array(24 * 4),
    _pointLightColor: new Float32Array(24 * 4),
    _pointLightCount: 0,
    _cursorLight: { active: true, intensity: 1.0, worldX: 50, worldY: 0, worldZ: 50 },
    staticProps: [],
    crystalInstCount: 0,
    crystalInstData: new Float32Array(0),
    voltaicInstCount: 0,
    _voltaicInstData: new Float32Array(0),
    sampleTerrainHeight: () => 0,
    _isWorldVisible: () => true,
  };
  const fakeSim = {
    map: {
      ambientEmitters: [
        { x: 52, z: 52, kind: 'hologram', intensity: 1.0, color: '#38ecff' },
        { x: 54, z: 54, kind: 'flare', intensity: 0.9, color: '#ff6d2e' },
      ],
    },
  };
  lightingMethods._gatherPointLights.call(fakeRenderer, fakeSim, { targetX: 50, targetZ: 50 });
  assert.ok(fakeRenderer._pointLightCount >= 2, 'Expected cursor + ambient emitter point lights');
  for (let i = 0; i < fakeRenderer._pointLightCount * 4; i++) {
    assert.ok(Number.isFinite(fakeRenderer._pointLightPosRad[i]), 'Point light pos/rad must be finite');
    assert.ok(Number.isFinite(fakeRenderer._pointLightColor[i]), 'Point light color must never be NaN');
  }

  let drawCalls = 0;
  const mockCtx = {
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {
      drawCalls++;
    },
    closePath() {},
    stroke() {
      drawCalls++;
    },
    fill() {
      drawCalls++;
    },
    fillRect() {
      drawCalls++;
    },
    arc() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  const miniSim = {
    localTeam: 0,
    teams: [{ id: 0, faction: 'ironbloom' }],
    worldMechanics: {
      maglev: { active: true, train: { wx: 120, wz: 120, yaw: 0 } },
      maglevRoute: [
        { wx: 100, wz: 100 },
        { wx: 140, wz: 100 },
        { wx: 140, wz: 140 },
      ],
      bridges: [{ tx: 60, tz: 60, length: 6, axis: 'z', state: 'intact' }],
      sacredSites: [{ wx: 120, wz: 120, owner: -1 }],
    },
  };
  const hiddenFog = new Uint8Array(192 * 192);
  const miniProto = MinimapController.prototype;
  const ctxSelf = {
    _isTileExplored: miniProto._isTileExplored,
    _isTileVisible: miniProto._isTileVisible,
    _entityWorldPos: miniProto._entityWorldPos,
    _teamColorHex: () => '#ff6030',
  };
  miniProto._drawExpansionInfrastructure.call(ctxSelf, mockCtx, miniSim, hiddenFog, 228, 228, 1.0);
  miniProto._drawExpansionFeatures.call(ctxSelf, mockCtx, miniSim, hiddenFog, 0, 228, 228, 1.0);
  assert.equal(drawCalls, 0, 'Unexplored sacred sites, bridges, maglev track & train must stay hidden under FoW');

  const exploredOnlyFog = new Uint8Array(192 * 192).fill(1);
  drawCalls = 0;
  miniProto._drawExpansionFeatures.call(
    ctxSelf,
    mockCtx,
    {
      ...miniSim,
      worldMechanics: { ...miniSim.worldMechanics, sacredSites: [] },
    },
    exploredOnlyFog,
    0,
    228,
    228,
    1.0
  );
  assert.equal(drawCalls, 0, 'Moving maglev train must stay hidden in explored-but-unseen FoW');

  const visibleFog = new Uint8Array(192 * 192).fill(2);
  drawCalls = 0;
  miniProto._drawExpansionInfrastructure.call(ctxSelf, mockCtx, miniSim, visibleFog, 228, 228, 1.0);
  miniProto._drawExpansionFeatures.call(ctxSelf, mockCtx, miniSim, visibleFog, 0, 228, 228, 1.0);
  assert.ok(drawCalls > 0, 'Explored/visible sacred sites, bridges, maglev track & train must render on minimap');
});

test('Shadow cadence & GL depthMask regressions: outlines restore depthMask, passes enable depthMask before clear, and light matrix stays locked on skipped frames', async () => {
  const { entityPassMethods } = await import('../src/engine/render/entityPass.js');
  const { lightingMethods } = await import('../src/engine/render/lighting.js');
  const { ComicRenderer } = await import('../src/engine/renderer.js');

  const events = [];
  let depthMaskState = false;
  let blendEnabled = false;
  const mockGl = {
    TEXTURE0: 0x84c0,
    TEXTURE_2D: 0x0de1,
    FRAMEBUFFER: 0x8d40,
    DEPTH_TEST: 0x0b71,
    CULL_FACE: 0x0b44,
    BACK: 0x0405,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    ZERO: 0,
    ONE: 1,
    TRIANGLES: 4,
    UNSIGNED_INT: 0x1405,
    COLOR: 0x1800,
    DEPTH: 0x1801,
    DEPTH_BUFFER_BIT: 0x0100,
    bindFramebuffer() {},
    viewport() {},
    enable(cap) {
      if (cap === this.BLEND) blendEnabled = true;
    },
    disable(cap) {
      if (cap === this.BLEND) blendEnabled = false;
    },
    cullFace() {},
    colorMask() {},
    blendFunc() {},
    blendFuncSeparate() {},
    depthMask(flag) {
      depthMaskState = flag;
      events.push(`depthMask:${flag}`);
    },
    clear() {
      events.push(`clear:mask=${depthMaskState}`);
    },
    clearBufferfv(buf) {
      if (buf === this.DEPTH) {
        events.push(`clearDepthBuf:mask=${depthMaskState}`);
      }
    },
    useProgram() {},
    activeTexture() {},
    bindTexture() {},
    uniform1i() {},
    uniform1f() {},
    uniform2f() {},
    uniform3f() {},
    uniformMatrix4fv() {},
    bindVertexArray() {},
    drawElementsInstanced() {},
  };

  // 1. _drawUnitZoomOutlines must restore depthMask(true) and disable(BLEND)
  const outlineCtx = {
    gl: mockGl,
    width: 1280,
    height: 720,
    canvas: { clientWidth: 1280 },
    gbuffer: { fbo: {}, rt1: {}, width: 1280, height: 720 },
    programs: {
      unitOutline: {
        _uniforms: {
          uNormalDepthIdTex: 1,
          uResolution: 2,
          uViewProj: 3,
          uView: 4,
          uOutlineAlpha: 5,
          uOutlineRadiusNdc: 6,
          uOutlineColor: 7,
          uObjectId: 8,
          uModel: 9,
        },
      },
    },
    _modelMat: new Float32Array(16),
    _worldPartMat: new Float32Array(16),
    _stats: { drawCalls: 0, triangles: 0 },
    _shouldSkipPart: () => false,
    _computePartMatrix: () => {},
  };
  entityPassMethods._drawUnitZoomOutlines.call(
    outlineCtx,
    [
      {
        inCamera: true,
        isBuilding: false,
        entity: { team: 0 },
        factionColors: { primary: [0.9, 0.3, 0.2] },
        objectId: 0.25,
        wx: 10,
        wy: 0,
        wz: 10,
        yaw: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        model: { parts: [{ vao: {}, indexCount: 6 }] },
      },
    ],
    {},
    { height: 80, viewProj: new Float32Array(16), view: new Float32Array(16) },
    1.0
  );
  assert.equal(depthMaskState, true, '_drawUnitZoomOutlines must restore depthMask(true)');
  assert.equal(blendEnabled, false, '_drawUnitZoomOutlines must disable BLEND on exit');

  // 2. _drawShadowPass & _drawGBufferPass must enable depthMask(true) BEFORE clearing depth
  depthMaskState = false;
  events.length = 0;
  lightingMethods._drawShadowPass.call(
    {
      gl: mockGl,
      shadowFbo: {},
      programs: { shadowDepth: { _uniforms: { uLightViewProj: 1 } } },
      _lightViewProj: new Float32Array(16),
      _propBatches: [],
      _ambientBatches: {},
    },
    [],
    {},
    0
  );
  assert.ok(events.includes('clear:mask=true'), '_drawShadowPass must enable depthMask(true) before clear');

  depthMaskState = false;
  events.length = 0;
  entityPassMethods._drawGBufferPass.call(
    {
      gl: mockGl,
      gbuffer: { fbo: {}, width: 1280, height: 720 },
      _drawTerrainGBuffer() {},
      _drawEntitiesGBuffer() {},
      _drawInstancedGBuffer() {},
    },
    [],
    {},
    {},
    0
  );
  assert.ok(
    events.includes('clearDepthBuf:mask=true'),
    '_drawGBufferPass must enable depthMask(true) before clearing depth'
  );

  // 3. render() with shadowSkip=2 must keep _lightViewProj locked on skipped frames & refresh immediately on pan/zoom
  let updateLightCalls = 0;
  let drawShadowCalls = 0;
  const simCam = {
    targetX: 40,
    targetZ: 40,
    height: 48,
    eye: [40, 48, 70],
    view: new Float32Array(16),
    viewProj: new Float32Array(16),
    setAspect() {},
  };
  const fakeRenderer = Object.create(ComicRenderer.prototype);
  Object.assign(fakeRenderer, {
    _contextLost: false,
    _shadersReady: true,
    programs: { composite: {} },
    _stats: { drawCalls: 0, triangles: 0, fxVertices: 0, signageQuads: 0, crystalInstances: 0, pointLights: 0 },
    _lastRenderTime: 0,
    width: 1280,
    height: 720,
    mapWorldSize: 192,
    graphics: { shadows: true, bloom: false, rayTracing: false },
    perfRelief: { shadowSkip: 2 },
    _shadowFrameIdx: 0,
    _shadowDirty: true,
    _lastShadowTargetX: Number.NaN,
    _lastShadowTargetZ: Number.NaN,
    _lastShadowHalfSpan: Number.NaN,
    _lastShadowSunX: Number.NaN,
    _lastShadowSunY: Number.NaN,
    _lastShadowSunZ: Number.NaN,
    sunDir: new Float32Array([0.5, 0.8, 0.3]),
    _particles: [],
    crystalInstCount: 0,
    _pointLightCount: 0,
    _updateEnvironmentLighting() {},
    _updateCursorLight() {},
    _computeAmbientCullBounds: () => ({ minX: 0, maxX: 80, minZ: 0, maxZ: 80 }),
    _getShadowHalfSpan: (c) => Math.max(48, Math.min(128, (c?.height ?? 48) * 1.25)),
    _syncDynamicProps() {},
    _prepareVisiblePropBatches() {},
    _syncDynamicTerrain() {},
    _updateInfluenceAndCraterTex() {},
    _updateAmbientBatches() {},
    _updateDebrisBatches() {},
    _ingestAndStepParticles() {},
    _updateMapDataTextures() {},
    _gatherCrystalInstances() {},
    _gatherPointLights() {},
    _buildRenderables: () => [],
    _updateLightMatrix() {
      updateLightCalls++;
    },
    _drawShadowPass() {
      drawShadowCalls++;
    },
    _drawGBufferPass() {},
    _drawSignagePass() {},
    _drawCompositePass() {},
    _drawUnitZoomOutlines() {},
    _buildFxBatch() {},
    _drawFxPass() {},
  });

  // Frame 1: dirty -> updates matrix & renders shadow
  fakeRenderer.render({}, simCam, null, 0.016, 1);
  assert.equal(updateLightCalls, 1);
  assert.equal(drawShadowCalls, 1);

  // Frame 2: stationary camera -> skipped shadow pass does NOT desync _lightViewProj
  fakeRenderer.render({}, simCam, null, 0.032, 1);
  assert.equal(updateLightCalls, 1, '_updateLightMatrix must stay locked when shadow pass is skipped');
  assert.equal(drawShadowCalls, 1);

  // Frame 3: camera pans (even on even shadowSkip frame) -> immediately updates matrix + renders shadow
  simCam.targetX = 52;
  fakeRenderer.render({}, simCam, null, 0.048, 1);
  assert.equal(updateLightCalls, 2, 'Camera pan must immediately refresh _updateLightMatrix + shadow pass');
  assert.equal(drawShadowCalls, 2);
});

// 92. UI Hover Card Pass-Through, Sunbeam Gating, Cataclysm HUD, Fullscreen Cursor & Claimable Map Object States
test('HUD hover cards pass pointer events through, sunbeams gate on weather/night, cinema/RTS CSS & Vault inspector states stay accurate', () => {
  const cmdDockCss = fs.readFileSync(path.resolve('styles/hud/commandDock.css'), 'utf8');
  const hudV2Css = fs.readFileSync(path.resolve('styles/hudV2.css'), 'utf8');
  assert.match(cmdDockCss, /\.build-info-card\s*\{[\s\S]*pointer-events:\s*none;/);
  assert.match(hudV2Css, /\.hudv2-info-card\s*\{[\s\S]*pointer-events:\s*none;/);

  const rendererTs = fs.readFileSync(path.resolve('src/engine/renderer.ts'), 'utf8');
  const wave2Ts = fs.readFileSync(path.resolve('src/engine/wave2Renderer.ts'), 'utf8');
  assert.match(rendererTs, /wave2Renderer\?\.drawComposite\?\.\(\s*\{[^}]*viewProj:\s*camera\.viewProj/);
  assert.match(wave2Ts, /disasterEnv\.ionStorm\s*\?\?\s*0/);
  assert.match(wave2Ts, /nightAmt\s*\/\s*0\.32/);

  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const expCss = fs.readFileSync(path.resolve('styles/expansion.css'), 'utf8');
  const tokensCss = fs.readFileSync(path.resolve('styles/hud/tokens.css'), 'utf8');
  const holoCss = fs.readFileSync(path.resolve('styles/hud/holoComms.css'), 'utf8');
  assert.ok(html.includes('id="cataclysm-cinematic-overlay"'));
  assert.ok(html.includes('id="virtual-cursor-overlay"') && html.includes('z-index:10000'));
  assert.match(expCss, /\.cataclysm-cinematic-overlay\s*\{[\s\S]*pointer-events:\s*none;/);
  assert.match(tokensCss, /body\.rts-fullscreen-cursor\s*,/);
  assert.match(holoCss, /#holo-comms-panel[\s\S]*right:\s*354px;[\s\S]*bottom:\s*108px;/);

  const sim = new Simulation({ mapId: 'blackout_megaplex', difficulty: 'medium', enableAI: false, seed: 2026 });
  sim.getTeamFog(0).grid.fill(FOG_VISIBLE);
  const vault = sim.caches?.vaults?.[0];
  assert.ok(vault, 'Map must include a Pre-Fracture Vault');

  const lockedDesc = describeMapObject(sim, { kind: 'vault', id: vault.id }, 0);
  assert.ok(lockedDesc && lockedDesc.subtitle.includes('GUARDIAN'), 'Locked vault must show live guardian count');
  assert.equal(/\b0 ACTIVE\b/.test(lockedDesc.barText), false);

  for (const gid of vault.guardIds) {
    sim.caches.damageNeutralEntity(gid, 9999, { team: 0 });
  }
  const unlockedDesc = describeMapObject(sim, { kind: 'vault', id: vault.id }, 0);
  assert.ok(unlockedDesc && unlockedDesc.subtitle.includes('UNLOCKED'));

  vault.cracked = true;
  assert.equal(
    describeMapObject(sim, { kind: 'vault', id: vault.id }, 0),
    null,
    'Cracked vault must not inspect as claimable'
  );
  assert.equal(
    getInspectableMapObjects(sim, 0).some((o) => o.kind === 'vault' && o.id === vault.id),
    false,
    'Cracked vault must be omitted from getInspectableMapObjects'
  );
});

// 93. Wave2Renderer Pass Context Camera Resolution & Lighting Fallback
test('Wave2Renderer._resolvePassContext unwraps nested camera before direct camera and _bindLightingUniforms guards missing eye', () => {
  const cam = {
    viewProj: new Float32Array(16).fill(1),
    view: new Float32Array(16).fill(2),
    eye: new Float32Array([10, 44, 70]),
    targetX: 10,
    targetZ: 40,
    height: 44,
  };

  let forwardedCam = null;
  const fakeRenderer = {
    _ambientCullBounds: { minX: 0, maxX: 80, minZ: 0, maxZ: 80 },
    _bindCommonLightingUniforms(_program, activeCam) {
      forwardedCam = activeCam;
    },
  };
  const fakeGl = {
    uniformMatrix4fv() {},
  };

  const w2 = new Wave2Renderer(fakeGl, { renderer: fakeRenderer, deferPrograms: true });
  const program = { _uniforms: { uViewProj: {} } };

  // 1. Wrapper pass context containing { viewProj, view, camera, time } must resolve camera === cam (with eye)
  const wrapperCtx = { viewProj: cam.viewProj, view: cam.view, camera: cam, time: 1.5 };
  const resolvedWrapper = w2._resolvePassContext(wrapperCtx, null, 1.5);
  assert.equal(resolvedWrapper.camera, cam, 'Wrapper context must resolve inner camera rather than wrapper');
  assert.equal(resolvedWrapper.camera?.eye, cam.eye);

  // 2. Direct camera object with viewProj, view, eye must still resolve as camera === cam
  const resolvedDirect = w2._resolvePassContext(cam, null, 1.5);
  assert.equal(resolvedDirect.camera, cam, 'Direct camera object with eye must still resolve directly');

  // 3. _bindLightingUniforms forwards cam with valid eye from wrapper context, and falls back if eye is missing
  w2._bindLightingUniforms(program, resolvedWrapper.viewProj, resolvedWrapper.camera, 1.5, null);
  assert.equal(forwardedCam, cam);
  assert.ok(forwardedCam.eye instanceof Float32Array);

  const partialCam = { viewProj: cam.viewProj, view: cam.view, targetX: 25, targetZ: 35, height: 50 };
  w2._bindLightingUniforms(program, partialCam.viewProj, partialCam, 1.5, null);
  assert.equal(forwardedCam, w2._fallbackCamera, 'Partial camera lacking .eye must fall back to _fallbackCamera');
  assert.ok(forwardedCam.eye instanceof Float32Array);
  assert.equal(forwardedCam.eye[0], 25);
  assert.equal(forwardedCam.eye[1], 50);
  assert.equal(forwardedCam.eye[2], 65);
});

// 94. CommonLighting UBO Packing & Hardware-Instanced Entity / Shadow / Outline Batching
test('CommonLighting UBO uploads once per frame and entity G-buffer, shadow, and zoom-outline passes batch per mesh part', async () => {
  const { lightingMethods } = await import('../src/engine/render/lighting.js');
  const { entityPassMethods } = await import('../src/engine/render/entityPass.js');
  const { COMMON_LIGHTING_UBO_FLOATS } = await import('../src/engine/gl.js');

  let uboUploads = 0;
  let uniform3fvCalls = 0;
  let uniformMat4Calls = 0;
  let samplerSetCalls = 0;
  let bindBaseCalls = [];
  const divisors = new Map();
  const instancedDraws = [];
  let nonInstancedDraws = 0;
  let depthMaskState = true;
  let blendEnabled = false;

  const mockGl = {
    UNIFORM_BUFFER: 0x8a11,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    TRIANGLES: 0x0004,
    UNSIGNED_INT: 0x1405,
    DEPTH_TEST: 0x0b71,
    CULL_FACE: 0x0b44,
    BACK: 0x0405,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    ZERO: 0,
    ONE: 1,
    DEPTH_BUFFER_BIT: 0x0100,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TEXTURE2: 0x84c2,
    TEXTURE3: 0x84c3,
    TEXTURE10: 0x84ca,
    TEXTURE_2D: 0x0de1,
    FRAMEBUFFER: 0x8d40,
    createBuffer: () => ({ id: 'buf' }),
    createVertexArray: () => ({ id: 'vao' }),
    deleteBuffer() {},
    deleteVertexArray() {},
    bindBuffer() {},
    bindVertexArray() {},
    bufferData() {},
    bufferSubData(target, _offset, data) {
      if (target === mockGl.UNIFORM_BUFFER) uboUploads++;
      return data?.length;
    },
    bindBufferBase(target, index, buf) {
      bindBaseCalls.push({ target, index, buf });
    },
    enableVertexAttribArray() {},
    vertexAttribPointer() {},
    vertexAttribDivisor(loc, div) {
      divisors.set(loc, div);
    },
    useProgram() {},
    activeTexture() {},
    bindTexture() {},
    uniform1i() {
      samplerSetCalls++;
    },
    uniform1f() {},
    uniform2f() {},
    uniform3f() {},
    uniform4fv() {},
    uniform3fv() {
      uniform3fvCalls++;
    },
    uniformMatrix4fv() {
      uniformMat4Calls++;
    },
    bindFramebuffer() {},
    viewport() {},
    enable(cap) {
      if (cap === mockGl.BLEND) blendEnabled = true;
    },
    disable(cap) {
      if (cap === mockGl.BLEND) blendEnabled = false;
    },
    cullFace() {},
    depthMask(flag) {
      depthMaskState = flag;
    },
    blendFuncSeparate() {},
    clear() {},
    drawElements() {
      nonInstancedDraws++;
    },
    drawElementsInstanced(mode, count, type, offset, primcount) {
      instancedDraws.push({ mode, count, type, offset, primcount });
    },
  };

  const viewProj = new Float32Array(16).fill(2);
  const view = new Float32Array(16).fill(3);
  const lightViewProj = new Float32Array(16).fill(4);
  const cam = {
    viewProj,
    view,
    eye: new Float32Array([12, 48, 74]),
    height: 80,
  };

  const ctx = {
    gl: mockGl,
    width: 1280,
    height: 720,
    canvas: { clientWidth: 1280 },
    gbuffer: { fbo: {}, rt1: {}, width: 1280, height: 720 },
    shadowFbo: {},
    shadowDepthTex: {},
    fogTex: {},
    cityGlowTex: {},
    procTex: { hatchTex: {}, panelInkTex: {} },
    sunDir: new Float32Array([0.6, 0.7, 0.35]),
    sunColor: new Float32Array([1, 0.95, 0.9]),
    skyAmbient: new Float32Array([0.3, 0.35, 0.45]),
    shadowTint: new Float32Array([0.15, 0.18, 0.25]),
    inkColor: new Float32Array([0.05, 0.06, 0.08]),
    fogExploredTint: new Float32Array([0.12, 0.16, 0.24]),
    hazeColor: new Float32Array([0.2, 0.24, 0.32]),
    mapWorldSize: 240,
    ignoreFog: false,
    hdrActive: false,
    hdrColorSpace: 'srgb',
    graphics: { shadows: true },
    perfRelief: { enableWetCurbSsr: true },
    _envUniforms: {
      snow: 0.25,
      wetness: 0.5,
      night: 0.75,
      lightning: 0.1,
      disasterReentry: 0,
      ionStorm: 0,
      acidLevelOffset: 0,
    },
    _lightViewProj: lightViewProj,
    _pointLightPosRad: new Float32Array(96),
    _pointLightColor: new Float32Array(96),
    _pointLightCount: 2,
    _commonLightingUbo: null,
    _commonLightingData: new Float32Array(COMMON_LIGHTING_UBO_FLOATS),
    _frameRenderSeq: 1,
    _uboSyncedSeq: -1,
    _entityPartBatches: new Map(),
    _propBatches: [],
    _ambientBatches: {},
    _stats: { drawCalls: 0, triangles: 0 },
    programs: {
      shadowDepth: { _uniforms: { uLightViewProj: 1, uModel: 2 } },
      shadowMatrixInstanced: { _uniforms: { uLightViewProj: 1 } },
      meshCel: { _uniforms: { uTint: 1 } },
      meshCelInstanced: {
        _hasCommonLightingUbo: true,
        _uniforms: { uShadowMap: 1, uHatchTex: 2, uFogTex: 3, uPanelInkTex: 4, uCityGlowTex: 5 },
      },
      unitOutline: { _uniforms: {} },
      unitOutlineInstanced: {
        _hasCommonLightingUbo: true,
        _uniforms: { uNormalDepthIdTex: 1, uResolution: 2, uOutlineAlpha: 3, uOutlineRadiusNdc: 4 },
      },
    },
    _initCommonLightingUbo: lightingMethods._initCommonLightingUbo,
    _syncCommonLightingUbo: lightingMethods._syncCommonLightingUbo,
    _bindCommonLightingUniforms: lightingMethods._bindCommonLightingUniforms,
    _drawEntitiesShadowInstanced: entityPassMethods._drawEntitiesShadowInstanced,
    _ensurePartMats(item) {
      item._matsReady = true;
    },
  };
  ctx._pointLightPosRad.set([10, 2, 30, 8]);
  ctx._pointLightColor.set([0.2, 0.8, 1.0, 1.5]);

  ctx._initCommonLightingUbo();
  const progA = ctx.programs.meshCelInstanced;
  const progB = {
    _hasCommonLightingUbo: true,
    _uniforms: { uShadowMap: 1, uHatchTex: 2, uFogTex: 3, uPanelInkTex: 4, uCityGlowTex: 5 },
  };
  const progC = {
    _hasCommonLightingUbo: true,
    _uniforms: { uShadowMap: 1, uHatchTex: 2, uFogTex: 3, uPanelInkTex: 4, uCityGlowTex: 5 },
  };

  ctx._bindCommonLightingUniforms(progA, cam, 12.5);
  ctx._bindCommonLightingUniforms(progB, cam, 12.5);
  ctx._bindCommonLightingUniforms(progC, cam, 12.5);
  // Repeat on progA in same frame should not re-set samplers either
  ctx._bindCommonLightingUniforms(progA, cam, 12.5);

  assert.equal(uboUploads, 1, 'CommonLighting UBO must upload only once per frame across programs');
  assert.equal(uniform3fvCalls, 0, 'UBO-backed programs must not upload individual vec3 uniforms');
  assert.equal(uniformMat4Calls, 0, 'UBO-backed programs must not upload individual mat4 uniforms');
  assert.equal(samplerSetCalls, 15, '5 shared samplers bound once per unique UBO program (3 programs * 5 samplers)');
  assert.equal(bindBaseCalls[0]?.index, 0, 'CommonLighting UBO must bind to binding slot 0');
  assert.equal(ctx._commonLightingData[0], 2);
  assert.equal(ctx._commonLightingData[16], 3);
  assert.equal(ctx._commonLightingData[32], 4);
  assert.equal(ctx._commonLightingData[51], 240);
  assert.equal(ctx._commonLightingData[59], 12.5);
  assert.equal(ctx._commonLightingData[76], 12);
  assert.equal(ctx._commonLightingData[86], 2);
  assert.equal(ctx._commonLightingData[88], 10);
  assert.equal(ctx._commonLightingData[187], 1.5);

  // 3 units sharing 1 mesh part -> 1 G-buffer draw, 1 shadow draw, 1 zoom-outline draw (3*8=24 instances)
  const sharedPart = { vbo: {}, ebo: {}, vao: {}, indexCount: 12, indexType: mockGl.UNSIGNED_INT };
  const makeItem = (id, wx) => ({
    inCamera: true,
    inShadow: true,
    isBuilding: false,
    entity: { id, team: 0, type: 'tank' },
    factionColors: { primary: [0.2, 0.9, 1.0], secondary: [1, 1, 1], accent: [0.9, 0.4, 0.1] },
    objectId: id / 255,
    hitFlash: 0,
    emissiveBoost: 1,
    buildProgress: 1,
    wx,
    wy: 0,
    wz: 20,
    yaw: 0,
    sx: 1,
    sy: 1,
    sz: 1,
    model: { parts: [sharedPart] },
    _partMats: [new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, wx, 0, 20, 1])],
  });
  const items = [makeItem(1, 10), makeItem(2, 14), makeItem(3, 18)];

  entityPassMethods._drawEntitiesGBuffer.call(ctx, items, {}, cam, 12.5);
  lightingMethods._drawShadowPass.call(ctx, items, {}, 12.5);
  entityPassMethods._drawUnitZoomOutlines.call(ctx, items, {}, cam, 12.5);

  assert.equal(nonInstancedDraws, 0, 'All shared parts must use hardware instancing instead of drawElements');
  assert.equal(instancedDraws.length, 3, 'Expected 1 instanced draw each for G-buffer, shadow, and zoom outlines');
  assert.equal(instancedDraws[0].primcount, 3, 'G-buffer must instance all 3 units in 1 draw call');
  assert.equal(instancedDraws[1].primcount, 3, 'Shadow pass must instance all 3 units in 1 draw call');
  assert.equal(instancedDraws[2].primcount, 24, 'Zoom outlines must instance 3 units * 8 dirs = 24 in 1 draw call');
  assert.equal(divisors.get(13), 1, 'G-buffer instance attributes use divisor = 1');
  assert.equal(divisors.get(8), 8, 'Zoom outline instance attributes use divisor = 8');
  assert.equal(depthMaskState, true, '_drawUnitZoomOutlines must restore depthMask(true)');
  assert.equal(blendEnabled, false, '_drawUnitZoomOutlines must disable BLEND on exit');
});

test('SignagePass mounts sq_hazard (slot 10) only near hazards and bldg_power (slot 22) on explored tiles within 1024 quad cap', async () => {
  const { getAtlasSlotUv, SIGNAGE_SLOTS_BY_KIND } = await import('../src/engine/htmlSignageAtlas.js');
  const { PROP_SIGNAGE_MOUNTS, HAZARD_SIGN_RADIUS_TILES, collectVisibleSignageQuads, resolvePropSignageMounts } =
    await import('../src/engine/render/signagePass.js');

  assert.deepEqual(SIGNAGE_SLOTS_BY_KIND.hazard, [10]);
  assert.deepEqual(SIGNAGE_SLOTS_BY_KIND.power, [22]);

  const HAZARD_TYPES = [
    'jerseyBarrierRun',
    'checkpointBarricade',
    'concreteRetainingWall',
    'pipelineJunctionValve',
    'pipelineSegmentRun',
    'chevronPostRow',
  ];
  for (const propType of HAZARD_TYPES) {
    assert.ok(
      PROP_SIGNAGE_MOUNTS[propType]?.some((m) => m.slotType === 'hazard'),
      `${propType} must mount sq_hazard (slotType='hazard')`
    );
  }
  for (const propType of ['substationRelayTower', 'plasmaSubstation']) {
    assert.ok(
      PROP_SIGNAGE_MOUNTS[propType]?.some((m) => m.slotType === 'power'),
      `${propType} must mount bldg_power (slotType='power')`
    );
  }
  assert.equal(PROP_SIGNAGE_MOUNTS.utilityPowerPylon, undefined, 'pylon carries no bldg_power plate');

  const hazardUv = getAtlasSlotUv(10);
  const powerUv = getAtlasSlotUv(22);
  const uvMatches = (a, b) => a.every((v, idx) => Math.abs(v - b[idx]) < 1e-6);
  const hazardRadius = HAZARD_SIGN_RADIUS_TILES * TILE_SIZE;

  const sim = new Simulation({ mapId: 'blackout_megaplex', enableAI: false });
  // The gate uses the map hazards the wayfinding sign list puts boards beside, all six kinds (#100).
  const { collectMapHazards } = await import('../src/game/map/wayfindingSigns.js');
  const anchors = collectMapHazards(sim.map).map((h) => [(h.tx + 0.5) * TILE_SIZE, (h.tz + 0.5) * TILE_SIZE]);
  assert.ok(anchors.length > 0, 'Match must have hazards');
  const distToHazard = (x, z) => Math.min(...anchors.map(([ax, az]) => Math.hypot(x - ax, z - az)));

  // Synthetic props: a barrier beside a hazard, one far from any hazard, and fog-gated copies.
  const [hx, hz] = anchors[0];
  const nearX = hx + TILE_SIZE * 2;
  const nearZ = hz;
  const farX = sim.map.spawns[0].tx * TILE_SIZE;
  const farZ = sim.map.spawns[0].tz * TILE_SIZE;
  const unexpX = 20;
  const unexpZ = 20;
  assert.ok(distToHazard(farX, farZ) > hazardRadius, 'far barrier fixture must be away from every hazard');
  assert.ok(distToHazard(unexpX, unexpZ) > hazardRadius);
  sim.fog.grid.fill(0);
  sim.fog.revealCircle(nearX / TILE_SIZE, nearZ / TILE_SIZE, 6);
  sim.fog.revealCircle(farX / TILE_SIZE, farZ / TILE_SIZE, 12);

  const testProps = [
    { type: 'jerseyBarrierRun', x: unexpX, z: unexpZ, yaw: 0, scale: 1 },
    { type: 'substationRelayTower', x: unexpX + 4, z: unexpZ, yaw: 0, scale: 1 },
    { type: 'jerseyBarrierRun', x: nearX, z: nearZ, yaw: 0, scale: 1 },
    { type: 'jerseyBarrierRun', x: farX, z: farZ, yaw: 0, scale: 1 },
    { type: 'substationRelayTower', x: farX + 4, z: farZ, yaw: 0, scale: 1 },
  ];
  const quads = collectVisibleSignageQuads({
    staticProps: testProps,
    sim,
    camTargetX: farX,
    camTargetZ: farZ,
    maxDist: 1e6,
    ignoreFog: false,
  });
  const hazardQuads = quads.filter((q) => uvMatches(q.uv, hazardUv));
  const powerQuads = quads.filter((q) => uvMatches(q.uv, powerUv));
  assert.equal(hazardQuads.length, 1, 'Only the explored barrier beside a hazard emits sq_hazard');
  assert.ok(Math.hypot(hazardQuads[0].cx - nearX, hazardQuads[0].cz - nearZ) < 3, 'sq_hazard sits on the near barrier');
  assert.equal(powerQuads.length, 1, 'Only the explored substation emits bldg_power');
  assert.equal(quads.length, 2, 'A barrier far from any hazard and unexplored props emit nothing');

  // Real match props: the hazard mount follows distance to a hazard, not prop type.
  const candidates = sim.map.props.filter((p) => HAZARD_TYPES.includes(p.type));
  const near = candidates.filter((p) => distToHazard(p.x, p.z) <= hazardRadius);
  const far = candidates.filter((p) => distToHazard(p.x, p.z) > hazardRadius);
  assert.ok(near.length > 0 && far.length > 0, 'blackout_megaplex has framing props both near and far from hazards');
  for (const p of near) {
    assert.ok(resolvePropSignageMounts(p.type, p.x, p.z, anchors).some((m) => m.slotType === 'hazard'));
  }
  for (const p of far) {
    assert.equal(resolvePropSignageMounts(p.type, p.x, p.z, anchors).length, 0, `${p.type} far from hazards`);
  }

  // Verify a real match emits both slots when centred near a hazard / substation and stays <= 1024 quads
  const hazardProp = near[0];
  const powerProp = sim.map.props.find((p) => p.type === 'substationRelayTower' || p.type === 'plasmaSubstation');
  assert.ok(powerProp, 'Match must contain at least one substation/transformer prop');
  sim.fog.grid.fill(FOG_VISIBLE);
  const nearHazardQuads = collectVisibleSignageQuads({
    staticProps: sim.map.props,
    waystations: sim.map.waystations || [],
    buildings: sim.buildings,
    sim,
    camTargetX: hazardProp.x,
    camTargetZ: hazardProp.z,
    ignoreFog: false,
  });
  assert.ok(nearHazardQuads.length <= 1024, `Sign quad count must stay <= 1024 (got ${nearHazardQuads.length})`);
  assert.ok(
    nearHazardQuads.some((q) => uvMatches(q.uv, hazardUv)),
    'Match must emit sq_hazard (slot 10) quads near a hazard'
  );

  const nearPowerQuads = collectVisibleSignageQuads({
    staticProps: sim.map.props,
    waystations: sim.map.waystations || [],
    buildings: sim.buildings,
    sim,
    camTargetX: powerProp.x,
    camTargetZ: powerProp.z,
    ignoreFog: false,
  });
  assert.ok(nearPowerQuads.length <= 1024, `Sign quad count must stay <= 1024 (got ${nearPowerQuads.length})`);
  assert.ok(
    nearPowerQuads.some((q) => uvMatches(q.uv, powerUv)),
    'Match must emit bldg_power (slot 22) quads'
  );
});

test('MusicEngine._resolvePool prefers current map ambient, beatless, and battle slots across all 21 maps', () => {
  const prevAudio = globalThis.Audio;
  globalThis.Audio = class MockAudio {
    constructor() {
      this.volume = 1;
      this.currentTime = 0;
      this.paused = true;
    }
    addEventListener() {}
    removeEventListener() {}
    pause() {
      this.paused = true;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    load() {}
  };

  try {
    const prebuiltIds = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
    assert.equal(prebuiltIds.length, 21, 'Expected 21 prebuilt maps');

    const eng = new MusicEngine();
    for (const mapId of prebuiltIds) {
      const slot = SOUNDTRACK_CATALOG.maps[mapId];
      assert.ok(slot, `Missing soundtrack catalog entry for ${mapId}`);

      eng.setContext({ mode: 'ambient', mapId, factionId: 'ironbloom' });

      const ambientPool = eng._resolvePool('ambient');
      assert.equal(ambientPool[0], slot.ambient, `${mapId}: ambient pool must start with ${slot.ambient}`);
      if (slot.beatless && slot.beatless !== slot.ambient) {
        assert.equal(ambientPool[1], slot.beatless, `${mapId}: ambient pool second slot should be ${slot.beatless}`);
      }
      assert.ok(
        ambientPool.every((id) => SOUNDTRACK_CATALOG.tracks[id]?.mood === 'ambient'),
        `${mapId}: ambient pool must only contain ambient tracks`
      );

      const beatlessPool = eng._resolvePool('beatless');
      assert.equal(beatlessPool[0], slot.beatless, `${mapId}: beatless pool must start with ${slot.beatless}`);
      assert.ok(
        beatlessPool.every(
          (id) => SOUNDTRACK_CATALOG.tracks[id]?.mood === 'ambient' && SOUNDTRACK_CATALOG.tracks[id]?.beatless === true
        ),
        `${mapId}: beatless pool must only contain beatless ambient tracks`
      );

      const battlePool = eng._resolvePool('battle');
      assert.equal(battlePool[0], slot.battle, `${mapId}: battle pool must start with ${slot.battle}`);
      assert.ok(
        battlePool.every((id) => {
          const m = SOUNDTRACK_CATALOG.tracks[id]?.mood;
          return m === 'battle' || m === 'cataclysm';
        }),
        `${mapId}: battle pool must only contain battle/cataclysm tracks`
      );
    }

    // Graceful fallback for unmapped / procedural maps
    eng.setContext({ mode: 'ambient', mapId: 'procedural' });
    assert.ok(eng._resolvePool('ambient').length >= 20, 'Unmapped procedural map falls back to full ambient pool');
    assert.ok(eng._resolvePool('beatless').length >= 20, 'Unmapped procedural map falls back to full beatless pool');
    assert.ok(eng._resolvePool('battle').length >= 15, 'Unmapped procedural map falls back to full battle pool');
  } finally {
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
});

test('Objective visible tells: inspector cards (+90 geo & 6s hold) and minimap stealth/choke glyphs stay hidden until explored (#51)', async () => {
  const { MinimapController } = await import('../src/ui/minimap.js');
  const { ExpansionRenderer } = await import('../src/engine/expansionRenderer.js');

  const sim = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  const geo = sim.worldMechanics.techLandmarks.find((l) => l.type === 'geo_reactor');
  assert.ok(geo, 'Expected geo_reactor on shattered_causeway');

  // Unexplored fog hides waystations, chokes, stealth parks, and tech landmarks from inspector & minimap
  sim.fog.grid.fill(0);
  const hiddenObjs = getInspectableMapObjects(sim, 0);
  assert.equal(
    hiddenObjs.some(
      (o) => o.kind === 'tech_landmark' || o.kind === 'waystation' || o.kind === 'choke' || o.kind === 'stealth_park'
    ),
    false,
    'Unexplored objectives must not appear in getInspectableMapObjects'
  );

  // Explored fog exposes inspector cards cleanly
  sim.fog.grid.fill(FOG_VISIBLE);
  const visObjs = getInspectableMapObjects(sim, 0);
  assert.ok(
    visObjs.some((o) => o.kind === 'tech_landmark'),
    'Explored tech_landmark must be inspectable'
  );
  assert.ok(
    visObjs.some((o) => o.kind === 'waystation'),
    'Explored waystation must be inspectable'
  );
  assert.ok(
    visObjs.some((o) => o.kind === 'choke'),
    'Explored choke must be inspectable'
  );

  const geoDesc = describeMapObject(sim, { kind: 'tech_landmark', id: geo.id }, 0);
  assert.ok(geoDesc && geoDesc.benefit.includes('+90'), 'geo_reactor inspector card must report +90 power bonus');
  assert.ok(geoDesc.howToUse.includes('6s'), 'tech_landmark inspector card must document 6s hold');

  const wsObj = visObjs.find((o) => o.kind === 'waystation');
  const wsDesc = describeMapObject(sim, { kind: 'waystation', id: wsObj.id }, 0);
  assert.ok(wsDesc && wsDesc.title.includes('WAYSTATION'), 'waystation inspector card must render');

  const chObj = visObjs.find((o) => o.kind === 'choke');
  const chDesc = describeMapObject(sim, { kind: 'choke', id: chObj.id }, 0);
  assert.ok(chDesc && chDesc.title.includes('CHOKE'), 'choke inspector card must render');

  // Verify minimap _drawExpansionFeatures hides stealthParks and chokes under unexplored fog
  let drawOps = 0;
  const mockCtx = {
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    arc() {},
    moveTo() {},
    lineTo() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    stroke() {},
    fill() {
      drawOps++;
    },
    fillRect() {
      drawOps++;
    },
    strokeRect() {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  const miniSelf = {
    _isTileExplored: MinimapController.prototype._isTileExplored,
    _isTileVisible: MinimapController.prototype._isTileVisible,
    _entityWorldPos: MinimapController.prototype._entityWorldPos,
    _teamColorHex: () => '#48e6ff',
  };
  const miniSim = {
    ...sim,
    worldMechanics: {
      ...sim.worldMechanics,
      salvageNodes: [],
      techLandmarks: [],
      garrisons: [],
      maglev: { waystations: [] },
      collapsibleChokes: [{ id: 1, x: 180, z: 180, state: 'intact' }],
    },
    hazards: { stealthParks: [{ id: 1, x: 120, z: 120 }] },
    caches: { caches: [], vaults: [] },
    map: { ...sim.map, salvageNodes: [], vignettes: [] },
  };
  MinimapController.prototype._drawExpansionFeatures.call(
    miniSelf,
    mockCtx,
    miniSim,
    new Uint8Array(192 * 192),
    0,
    228,
    228,
    1
  );
  assert.equal(drawOps, 0, 'Minimap stealthParks & collapsibleChokes must stay hidden until explored');

  drawOps = 0;
  MinimapController.prototype._drawExpansionFeatures.call(
    miniSelf,
    mockCtx,
    miniSim,
    new Uint8Array(192 * 192).fill(1),
    0,
    228,
    228,
    1
  );
  assert.ok(drawOps >= 2, 'Explored stealthParks & collapsibleChokes must render minimap glyphs');

  // Verify ExpansionRenderer 5c capture rings & owner-tinted sign tells respect Fog of War
  const markCalls = [];
  const erSelf = {
    _lastTime: 0,
    _stepParticles() {},
    _computeCullBounds: () => ({ minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 }),
    _isExplored: ExpansionRenderer.prototype._isExplored,
    _isVisible: () => true,
    _sampleHeight: () => 0,
    _getTeamColors: (_sim, teamId) => ({
      primary: teamId === 0 ? [0.1, 0.9, 1.0] : [1.0, 0.3, 0.2],
      secondary: [1, 1, 1],
    }),
    _pushRing() {},
    _pushSiteMarking: (_sim, x, y, z, yaw, kind, state) => markCalls.push({ x, y, z, yaw, kind, state }),
    _pushBillboard() {},
    _pushGroundGlyph() {},
    _pushGroundLine() {},
    _pushBeamRibbon() {},
    _pushVerticalColumn() {},
    _pushFxQuad() {},
    _pushFxQuadRaw() {},
    _particles: [],
    _fxVertCount: 0,
  };
  const erSim = {
    time: 1.0,
    fog: sim.fog,
    worldMechanics: { techLandmarks: [{ ...geo, owner: 0, captureTeam: -1, captureProgress: 0 }] },
    map: {
      sceneSites: [
        {
          id: 'rule_geo_1',
          x: geo.x,
          z: geo.z,
          yaw: 0,
          rule: { host: 'techLandmark', type: 'geo_reactor' },
          anchorId: geo.id,
        },
      ],
    },
  };
  sim.fog.grid.fill(0);
  ExpansionRenderer.prototype._buildFxGeometry.call(erSelf, erSim, { time: 1.0, camera: null });
  assert.equal(markCalls.length, 0, 'Unexplored rule objectives must not emit ground markings');

  sim.fog.grid.fill(FOG_VISIBLE);
  ExpansionRenderer.prototype._buildFxGeometry.call(erSelf, erSim, { time: 1.0, camera: null });
  assert.ok(
    markCalls.some(
      (m) => m.kind === 'geo_reactor' && m.state.owner === 0 && Math.hypot(m.x - geo.x, m.z - geo.z) < 1.0
    ),
    'Explored owned rule objective must emit its geo reactor marking carrying the owner for the inlay'
  );
});

function createRuleTellTestHarness() {
  const markCalls = [];
  const erSelf = {
    _lastTime: 0,
    _stepParticles() {},
    _computeCullBounds: () => ({ minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 }),
    _isExplored: ExpansionRenderer.prototype._isExplored,
    _isVisible: () => true,
    _sampleHeight: () => 0,
    _getTeamColors: (_sim, teamId) => ({
      primary: teamId === 0 ? [0.1, 0.9, 1.0] : [1.0, 0.3, 0.2],
      secondary: [1, 1, 1],
    }),
    _pushRing() {},
    _pushSiteMarking: (_sim, x, y, z, yaw, kind, state) => markCalls.push({ x, y, z, yaw, kind, state }),
    _pushBillboard() {},
    _pushGroundGlyph() {},
    _pushGroundLine() {},
    _pushBeamRibbon() {},
    _pushVerticalColumn() {},
    _pushFxQuad() {},
    _pushFxQuadRaw() {},
    _particles: [],
    _fxVertCount: 0,
  };

  const drawColors = [];
  let drawOps = 0;
  let fillColor = '';
  let strokeColor = '';
  const mockCtx = {
    get fillStyle() {
      return fillColor;
    },
    set fillStyle(v) {
      fillColor = String(v);
    },
    get strokeStyle() {
      return strokeColor;
    },
    set strokeStyle(v) {
      strokeColor = String(v);
    },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'round',
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fillRect() {
      drawOps++;
      drawColors.push(fillColor);
    },
    strokeRect() {
      drawOps++;
      drawColors.push(strokeColor);
    },
    fill() {
      drawOps++;
      drawColors.push(fillColor);
    },
    stroke() {
      drawOps++;
      drawColors.push(strokeColor);
    },
  };
  const miniSelf = {
    _entityWorldPos: MinimapController.prototype._entityWorldPos,
    _isTileExplored: MinimapController.prototype._isTileExplored,
    _isTileVisible: MinimapController.prototype._isTileVisible,
    _teamColorHex: (_sim, teamId) => (teamId === 0 ? '#2cf6ff' : '#ff4757'),
    _drawExpansionInfrastructure: MinimapController.prototype._drawExpansionInfrastructure,
    _drawExpansionFeatures: MinimapController.prototype._drawExpansionFeatures,
    _drawExpansionRelics: MinimapController.prototype._drawExpansionRelics,
    _cachedMaglevRaw: null,
    _cachedMaglevLen: 0,
  };

  return {
    markCalls,
    erSelf,
    mockCtx,
    miniSelf,
    resetDraw() {
      drawOps = 0;
      drawColors.length = 0;
    },
    getDrawOps: () => drawOps,
    getDrawColors: () => [...drawColors],
  };
}

test('Issue #61: 100% of rule kits have ring, FoW-gated minimap glyph, and numeric inspector card while 0 decoration kits have rings or glyphs', () => {
  const h = createRuleTellTestHarness();
  const fogGrid = new Uint8Array(192 * 192);
  const fogObj = {
    size: 192,
    grid: fogGrid,
    isExplored: (tx, tz) => (fogGrid[tz * 192 + tx] ?? 0) >= 1,
    isWorldExplored: (wx, wz) => {
      const tx = Math.max(0, Math.min(191, Math.floor(wx / TILE_SIZE)));
      const tz = Math.max(0, Math.min(191, Math.floor(wz / TILE_SIZE)));
      return (fogGrid[tz * 192 + tx] ?? 0) >= 1;
    },
    isWorldVisible: (wx, wz) => {
      const tx = Math.max(0, Math.min(191, Math.floor(wx / TILE_SIZE)));
      const tz = Math.max(0, Math.min(191, Math.floor(wz / TILE_SIZE)));
      return (fogGrid[tz * 192 + tx] ?? 0) >= 2;
    },
  };

  const ruleSim = {
    time: 1.0,
    tick: 1,
    localTeam: 0,
    fog: fogObj,
    mutators: { sceneRules: true, bridges: true, relics: true },
    teams: [
      { id: 0, allianceTeam: 0, faction: 'ironbloom' },
      { id: 1, allianceTeam: 1, faction: 'vitrix' },
    ],
    isAllyTeam: (a, b) => a === b,
    isEnemyTeam: (a, b) => a !== b,
    salvageNodes: [{ id: 1, tx: 10, tz: 10, x: 42, z: 42, owner: 0, captureTeam: -1, captureProgress: 0 }],
    hazards: {
      cryoLeaks: [{ id: 1, x: 56, z: 56, pumpX: 60, pumpZ: 60, sealed: false, radius: 6.5 }],
      stealthParks: [{ id: 1, x: 74, z: 74, radius: 8.5 }],
      geoVents: [],
      streetTransformers: [],
    },
    caches: {
      caches: [{ id: 1, x: 88, z: 88, kind: 'alloy_pallet', type: 'alloy_pallet', collected: false }],
      vaults: [{ id: 1, x: 102, z: 102, unlocked: false, cracked: false, opened: false }],
      neutralEntities: [{ id: 91, vaultId: 1, x: 104, z: 102, hp: 300, maxHp: 300, type: 'rogue_turret' }],
    },
    relics: {
      relics: [{ id: 1, x: 116, z: 116, carrierId: null, socketBuildingId: null, exposed: false }],
    },
    worldMechanics: {
      techLandmarks: [
        { id: 1, type: 'substation', x: 130, z: 42, owner: 0, captureTeam: -1, captureProgress: 0 },
        { id: 2, type: 'watch_post', x: 146, z: 42, owner: 0, captureTeam: -1, captureProgress: 0 },
        { id: 3, type: 'overwatch_spire', x: 162, z: 42, owner: -1, captureTeam: -1, captureProgress: 0 },
        { id: 4, type: 'nano_gantry', x: 178, z: 42, owner: -1, captureTeam: -1, captureProgress: 0 },
        { id: 5, type: 'skydrop_pad', x: 194, z: 42, owner: -1, captureTeam: -1, captureProgress: 0 },
        { id: 6, type: 'geo_reactor', x: 210, z: 42, owner: -1, captureTeam: -1, captureProgress: 0 },
      ],
      garrisons: [
        {
          id: 1,
          type: 'fortified_ruin',
          x: 130,
          z: 66,
          hp: 900,
          maxHp: 900,
          maxOccupants: 3,
          occupants: [],
          owner: -1,
        },
        {
          id: 2,
          type: 'garrison_strongpoint',
          x: 146,
          z: 66,
          hp: 1200,
          maxHp: 1200,
          maxOccupants: 4,
          occupants: [],
          owner: -1,
        },
        {
          id: 3,
          type: 'precinct_bunker',
          x: 162,
          z: 66,
          hp: 1400,
          maxHp: 1400,
          maxOccupants: 4,
          occupants: [],
          owner: -1,
        },
      ],
      maglev: {
        active: false,
        waypoints: [],
        waystations: [{ id: 1, x: 130, z: 90, owner: 0, captureTeam: -1, captureProgress: 0 }],
      },
      sacredSites: [{ id: 1, x: 146, z: 90, owner: -1, captureTeam: -1, captureProgress: 0 }],
      bridges: [
        {
          id: 1,
          kind: 'bridge',
          x: 130,
          z: 114,
          tx: 31,
          tz: 28,
          length: 6,
          axis: 'x',
          state: 'intact',
          hp: 900,
          maxHp: 900,
        },
        {
          id: 2,
          kind: 'causeway',
          x: 158,
          z: 114,
          tx: 38,
          tz: 28,
          length: 6,
          axis: 'x',
          state: 'intact',
          hp: 900,
          maxHp: 900,
        },
        {
          id: 3,
          kind: 'viaduct',
          x: 186,
          z: 114,
          tx: 45,
          tz: 28,
          length: 6,
          axis: 'x',
          state: 'intact',
          hp: 900,
          maxHp: 900,
        },
      ],
      collapsibleChokes: [
        {
          id: 1,
          kind: 'gantry',
          type: 'collapsible_gantry',
          x: 130,
          z: 138,
          state: 'intact',
          hp: 420,
          maxHp: 420,
          clearTime: 45,
        },
        {
          id: 2,
          kind: 'tunnel',
          type: 'tunnel_portal',
          x: 158,
          z: 138,
          state: 'intact',
          hp: 420,
          maxHp: 420,
          clearTime: 45,
        },
      ],
    },
    map: {
      size: 192,
      sceneSites: RULE_OBJECTIVE_KITS.map((kit, idx) => {
        const host = kit.rule.host;
        const t = kit.rule.type;
        let x = 220;
        let z = 160 + idx * 14;
        let anchorId;
        if (host === 'relay') {
          x = 42;
          z = 42;
          anchorId = 1;
        } else if (host === 'hazardSource') {
          x = 60;
          z = 60;
          anchorId = 1;
        } else if (host === 'stealthPark') {
          x = 74;
          z = 74;
          anchorId = 1;
        } else if (host === 'cache') {
          x = 88;
          z = 88;
          anchorId = 1;
        } else if (host === 'vault') {
          x = 102;
          z = 102;
          anchorId = 1;
        } else if (host === 'relic') {
          x = 116;
          z = 116;
          anchorId = 1;
        } else if (host === 'techLandmark') {
          const match = [
            { type: 'substation', id: 1, x: 130, z: 42 },
            { type: 'watch_post', id: 2, x: 146, z: 42 },
            { type: 'overwatch_spire', id: 3, x: 162, z: 42 },
            { type: 'nano_gantry', id: 4, x: 178, z: 42 },
            { type: 'skydrop_pad', id: 5, x: 194, z: 42 },
            { type: 'geo_reactor', id: 6, x: 210, z: 42 },
          ].find((l) => l.type === t);
          if (match) {
            x = match.x;
            z = match.z;
            anchorId = match.id;
          }
        } else if (host === 'garrison') {
          const match = [
            { type: 'fortified_ruin', id: 1, x: 130, z: 66 },
            { type: 'garrison_strongpoint', id: 2, x: 146, z: 66 },
            { type: 'precinct_bunker', id: 3, x: 162, z: 66 },
          ].find((g) => g.type === t);
          if (match) {
            x = match.x;
            z = match.z;
            anchorId = match.id;
          }
        } else if (host === 'waystation') {
          x = 130;
          z = 90;
          anchorId = 1;
        } else if (host === 'bridge') {
          x = 130;
          z = 114;
          anchorId = 1;
        } else if (host === 'choke') {
          x = 130;
          z = 138;
          anchorId = 1;
        }
        return { id: kit.id, x, z, yaw: 0, rule: kit.rule, anchorId };
      }),
      bridges: [],
      viaducts: [],
      vignettes: [],
    },
  };

  // Unexplored FoW (all 0): 0 rings & 0 minimap glyphs
  h.resetDraw();
  ExpansionRenderer.prototype._buildFxGeometry.call(h.erSelf, ruleSim, { time: 1.0, camera: null });
  MinimapController.prototype._drawExpansionInfrastructure.call(h.miniSelf, h.mockCtx, ruleSim, fogGrid, 228, 228, 1);
  MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, ruleSim, fogGrid, 0, 228, 228, 1);
  MinimapController.prototype._drawExpansionRelics.call(h.miniSelf, h.mockCtx, ruleSim, fogGrid, 0, 228, 228, 1);
  assert.equal(h.markCalls.length, 0, 'Unexplored rule kits must emit 0 ground markings');
  assert.equal(h.getDrawOps(), 0, 'Unexplored rule kits must emit 0 minimap glyphs');

  // Explored FoW: every rule kit emits ring + minimap glyph + inspector card
  fogGrid.fill(FOG_VISIBLE);
  h.markCalls.length = 0;
  h.resetDraw();
  ExpansionRenderer.prototype._buildFxGeometry.call(h.erSelf, ruleSim, { time: 1.0, camera: null });
  MinimapController.prototype._drawExpansionInfrastructure.call(h.miniSelf, h.mockCtx, ruleSim, fogGrid, 228, 228, 1);
  MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, ruleSim, fogGrid, 0, 228, 228, 1);
  MinimapController.prototype._drawExpansionRelics.call(h.miniSelf, h.mockCtx, ruleSim, fogGrid, 0, 228, 228, 1);

  const ruleCenters = [
    { name: 'salvage_relay', x: 42, z: 42, marking: null },
    { name: 'cryo_pump_station', x: 60, z: 60, marking: 'cryo_pump' },
    { name: 'stealth_park', x: 74, z: 74, marking: 'stealth_park' },
    { name: 'cache', x: 88, z: 88, marking: 'cache' },
    { name: 'vault', x: 102, z: 102, marking: 'vault' },
    { name: 'relic', x: 116, z: 116, marking: 'relic' },
    { name: 'substation', x: 130, z: 42, marking: 'substation' },
    { name: 'watch_post', x: 146, z: 42, marking: 'watch_post' },
    { name: 'overwatch_spire', x: 162, z: 42, marking: 'overwatch_spire' },
    { name: 'nano_gantry', x: 178, z: 42, marking: 'nano_gantry' },
    { name: 'skydrop_pad', x: 194, z: 42, marking: 'skydrop_pad' },
    { name: 'geo_reactor', x: 210, z: 42, marking: 'geo_reactor' },
    { name: 'fortified_ruin', x: 130, z: 66, marking: 'garrison' },
    { name: 'garrison_strongpoint', x: 146, z: 66, marking: 'garrison' },
    { name: 'precinct_bunker', x: 162, z: 66, marking: 'garrison' },
    { name: 'waystation', x: 130, z: 90, marking: 'waystation' },
    { name: 'bridge', x: 130, z: 114, marking: 'bridge' },
    { name: 'causeway', x: 158, z: 114, marking: 'bridge' },
    { name: 'viaduct', x: 186, z: 114, marking: 'bridge' },
    { name: 'choke_gantry', x: 130, z: 138, marking: 'choke' },
    { name: 'tunnel_portal', x: 158, z: 138, marking: 'choke' },
  ];
  for (const rc of ruleCenters) {
    // Salvage relays are marked by the main renderer's relay pass (see the relay marking test).
    if (!rc.marking) continue;
    assert.ok(
      h.markCalls.some((r) => Math.hypot(r.x - rc.x, r.z - rc.z) <= 2.0 && r.kind === rc.marking),
      `Rule kit ${rc.name} at (${rc.x},${rc.z}) must have its own '${rc.marking}' ground marking`
    );
  }
  assert.ok(
    !h.markCalls.some((r) => Math.hypot(r.x - 42, r.z - 42) <= 2.0),
    'The relay site must not get a second marking from the expansion pass'
  );
  for (const rc of ruleCenters) {
    if (!rc.marking) continue;
    const here = h.markCalls.filter((r) => Math.hypot(r.x - rc.x, r.z - rc.z) <= 2.0);
    assert.equal(here.length, 1, `Rule kit ${rc.name} must get exactly one marking, got ${here.length}`);
  }
  assert.ok(h.getDrawOps() >= ruleCenters.length, 'All explored rule kits must render minimap glyphs');

  const stubs = getInspectableMapObjects(ruleSim, 0);
  assert.ok(
    stubs.some((s) => s.kind === 'cryo_pump_station'),
    'cryo_pump_station must be discoverable'
  );

  const cardChecks = [
    { ref: { kind: 'tech_landmark', id: 1 }, expect: /\+60/i },
    { ref: { kind: 'tech_landmark', id: 2 }, expect: /10-tile/i },
    { ref: { kind: 'tech_landmark', id: 3 }, expect: /24-tile/i },
    { ref: { kind: 'tech_landmark', id: 4 }, expect: /\+2\.5 HP\/s/i },
    { ref: { kind: 'tech_landmark', id: 5 }, expect: /90s/i },
    { ref: { kind: 'tech_landmark', id: 6 }, expect: /\+90/i },
    { ref: { kind: 'garrison', id: 1 }, expect: /3 infantry|\+20% armor/i },
    { ref: { kind: 'garrison', id: 2 }, expect: /4 infantry|\+35% armor/i },
    { ref: { kind: 'cryo_pump_station', id: 1 }, expect: /engineer/i },
    { ref: { kind: 'bridge', id: 1 }, expect: /destroy \/ hack crossing|45s/i },
    { ref: { kind: 'bridge', id: 2 }, expect: /causeway|destroy \/ hack crossing/i },
    { ref: { kind: 'bridge', id: 3 }, expect: /viaduct|destroy \/ hack crossing/i },
    { ref: { kind: 'choke', id: 1 }, expect: /45s/i },
    { ref: { kind: 'choke', id: 2 }, expect: /collapsible|tunnel/i },
    { ref: { kind: 'salvage_relay', id: 1 }, expect: /alloy\/s/i },
    { ref: { kind: 'sacred_site', id: 1 }, expect: /3 sacred resonators|4\.5s/i },
    { ref: { kind: 'waystation', id: 1 }, expect: /5u|freight/i },
    { ref: { kind: 'vault', id: 1 }, expect: /guard/i },
    { ref: { kind: 'cache', id: 1 }, expect: /\+220 alloy/i },
    { ref: { kind: 'relic', id: 1 }, expect: /\+20%|300s/i },
    { ref: { kind: 'stealth_park', id: 1 }, expect: /4\.5-tile/i },
  ];
  for (const cc of cardChecks) {
    const desc = describeMapObject(ruleSim, cc.ref, 0);
    assert.ok(desc, `Expected inspector card for ${cc.ref.kind}#${cc.ref.id}`);
    const fullText = `${desc.title} ${desc.subtitle} ${desc.ringBadge} ${desc.badges.join(' ')} ${desc.benefit} ${desc.howToUse}`;
    assert.match(fullText, cc.expect, `Inspector card for ${cc.ref.kind}#${cc.ref.id} must state numeric rule`);
  }

  // 0 decoration kits may emit a ring or minimap glyph
  const decoKits = [...TIER1_VIGNETTE_KITS, ...TIER2_SCATTER_KITS];
  assert.ok(decoKits.length >= 20, 'Expected full set of decoration kits');
  const decoSim = {
    time: 1.0,
    localTeam: 0,
    fog: fogObj,
    mutators: { sceneRules: true, bridges: false },
    worldMechanics: { techLandmarks: [], garrisons: [], bridges: [], collapsibleChokes: [], sacredSites: [] },
    salvageNodes: [],
    hazards: { cryoLeaks: [], stealthParks: [] },
    caches: { caches: [], vaults: [] },
    relics: { relics: [] },
    map: {
      size: 192,
      sceneSites: decoKits.map((kit, idx) => ({ id: kit.id, x: 40 + idx * 8, z: 40, yaw: 0 })),
      vignettes: decoKits.map((kit, idx) => ({ id: kit.id, kind: kit.id, x: 40 + idx * 8, z: 40 })),
    },
  };
  h.markCalls.length = 0;
  h.resetDraw();
  ExpansionRenderer.prototype._buildFxGeometry.call(h.erSelf, decoSim, { time: 1.0, camera: null });
  MinimapController.prototype._drawExpansionInfrastructure.call(h.miniSelf, h.mockCtx, decoSim, fogGrid, 228, 228, 1);
  MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, decoSim, fogGrid, 0, 228, 228, 1);
  MinimapController.prototype._drawExpansionRelics.call(h.miniSelf, h.mockCtx, decoSim, fogGrid, 0, 228, 228, 1);
  assert.equal(h.markCalls.length, 0, '0 decoration kits may emit ground markings');
  assert.equal(h.getDrawOps(), 0, '0 decoration kits may emit minimap glyphs');
});

test('Issue #61: explored-but-fogged rule kits display last-seen owner instead of unrevealed capture state, and sceneRules:false hides new rule tells', () => {
  const h = createRuleTellTestHarness();
  const fogGrid = new Uint8Array(192 * 192);
  const fogObj = {
    size: 192,
    grid: fogGrid,
    isExplored: (tx, tz) => (fogGrid[tz * 192 + tx] ?? 0) >= 1,
    isWorldExplored: (wx, wz) => {
      const tx = Math.max(0, Math.min(191, Math.floor(wx / TILE_SIZE)));
      const tz = Math.max(0, Math.min(191, Math.floor(wz / TILE_SIZE)));
      return (fogGrid[tz * 192 + tx] ?? 0) >= 1;
    },
    isWorldVisible: (wx, wz) => {
      const tx = Math.max(0, Math.min(191, Math.floor(wx / TILE_SIZE)));
      const tz = Math.max(0, Math.min(191, Math.floor(wz / TILE_SIZE)));
      return (fogGrid[tz * 192 + tx] ?? 0) >= 2;
    },
  };

  const lmSub = { id: 1, type: 'substation', x: 62, z: 62, owner: 0, captureTeam: -1, captureProgress: 0 };
  const wpWatch = { id: 2, type: 'watch_post', x: 94, z: 62, owner: 0, captureTeam: -1, captureProgress: 0 };
  const ruinG = {
    id: 1,
    type: 'fortified_ruin',
    x: 62,
    z: 94,
    hp: 900,
    maxHp: 900,
    maxOccupants: 3,
    occupants: [101],
    owner: 0,
  };
  const cryo1 = { id: 1, x: 94, z: 94, pumpX: 98, pumpZ: 98, sealed: false, radius: 6.5 };
  const br1 = {
    id: 1,
    kind: 'viaduct',
    x: 130,
    z: 62,
    tx: 31,
    tz: 15,
    length: 6,
    axis: 'x',
    state: 'intact',
    holoTeam: -1,
    hp: 900,
    maxHp: 900,
  };
  const tunnelCh = {
    id: 1,
    kind: 'tunnel',
    type: 'tunnel_portal',
    x: 130,
    z: 94,
    state: 'intact',
    hp: 420,
    maxHp: 420,
    clearTime: 45,
  };

  const sim = {
    time: 1.0,
    tick: 1,
    localTeam: 0,
    fog: fogObj,
    mutators: { sceneRules: true, bridges: true },
    teams: [
      { id: 0, allianceTeam: 0, faction: 'ironbloom' },
      { id: 1, allianceTeam: 1, faction: 'vitrix' },
    ],
    isAllyTeam: (a, b) => a === b,
    worldMechanics: {
      techLandmarks: [lmSub, wpWatch],
      garrisons: [ruinG],
      bridges: [br1],
      collapsibleChokes: [tunnelCh],
      maglev: { active: false, waypoints: [], waystations: [] },
      sacredSites: [],
    },
    hazards: { cryoLeaks: [cryo1], stealthParks: [] },
    salvageNodes: [{ id: 1, tx: 40, tz: 40, x: 162, z: 162, owner: 0, captureTeam: -1, captureProgress: 0 }],
    caches: { caches: [], vaults: [] },
    relics: { relics: [] },
    map: {
      size: 192,
      sceneSites: [
        {
          id: 'r_sub',
          x: lmSub.x,
          z: lmSub.z,
          yaw: 0,
          rule: { host: 'techLandmark', type: 'substation' },
          anchorId: 1,
        },
        {
          id: 'r_wp',
          x: wpWatch.x,
          z: wpWatch.z,
          yaw: 0,
          rule: { host: 'techLandmark', type: 'watch_post' },
          anchorId: 2,
        },
        {
          id: 'r_ruin',
          x: ruinG.x,
          z: ruinG.z,
          yaw: 0,
          rule: { host: 'garrison', type: 'fortified_ruin' },
          anchorId: 1,
        },
        {
          id: 'r_cryo',
          x: cryo1.pumpX,
          z: cryo1.pumpZ,
          yaw: 0,
          rule: { host: 'hazardSource', hazard: 'cryo' },
          anchorId: 1,
        },
      ],
    },
  };

  // Observe while visible -> team 0
  fogGrid.fill(FOG_VISIBLE);
  syncFogMemory(sim, 0, fogObj);

  // Drop under fog (explored = 1) and capture/destroy/seal everything out of sight by team 1
  fogGrid.fill(FOG_EXPLORED);
  lmSub.owner = 1;
  wpWatch.owner = 1;
  ruinG.owner = 1;
  ruinG.occupants = [201, 202];
  cryo1.sealed = true;
  br1.state = 'destroyed';
  br1.hp = 0;
  tunnelCh.state = 'collapsed';
  tunnelCh.hp = 0;
  sim.salvageNodes[0].owner = 1;

  h.markCalls.length = 0;
  h.resetDraw();
  ExpansionRenderer.prototype._buildFxGeometry.call(h.erSelf, sim, { time: 2.0, camera: null });
  MinimapController.prototype._drawExpansionInfrastructure.call(h.miniSelf, h.mockCtx, sim, fogGrid, 228, 228, 2);
  MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, sim, fogGrid, 0, 228, 228, 2);

  const subRingFog = h.markCalls.find((r) => Math.hypot(r.x - lmSub.x, r.z - lmSub.z) < 1.0);
  assert.ok(subRingFog, 'Fogged substation must still render its marking');
  assert.equal(subRingFog.kind, 'substation');
  assert.equal(subRingFog.state.owner, 0, 'Fogged substation must show last-seen owner team 0, not live enemy team 1');
  assert.ok(!h.getDrawColors().includes('#ff4757'), 'Minimap under fog must not leak live hostile #ff4757 state');
  assert.ok(h.getDrawColors().includes('#2cf6ff'), 'Minimap under fog must retain remembered friendly #2cf6ff owner');
  assert.equal(describeMapObject(sim, { kind: 'tech_landmark', id: 1 }, 0)?.subtitle, 'LANDMARK · YOUR CONTROL');
  assert.equal(describeMapObject(sim, { kind: 'cryo_pump_station', id: 1 }, 0)?.barText, 'ENGINEER TO SEAL');
  assert.equal(describeMapObject(sim, { kind: 'choke', id: 1 }, 0)?.barLabel, 'PORTAL HP');

  // Re-gain live visibility -> updates immediately to live team 1 / sealed / collapsed state
  fogGrid.fill(FOG_VISIBLE);
  h.markCalls.length = 0;
  h.resetDraw();
  ExpansionRenderer.prototype._buildFxGeometry.call(h.erSelf, sim, { time: 3.0, camera: null });
  MinimapController.prototype._drawExpansionInfrastructure.call(h.miniSelf, h.mockCtx, sim, fogGrid, 228, 228, 3);
  MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, sim, fogGrid, 0, 228, 228, 3);

  const subRingLive = h.markCalls.find((r) => Math.hypot(r.x - lmSub.x, r.z - lmSub.z) < 1.0);
  assert.equal(subRingLive.state.owner, 1, 'Visible substation must update to live enemy team 1');
  assert.ok(h.getDrawColors().includes('#ff4757'), 'Visible minimap must update to live hostile/collapsed color');
  assert.equal(describeMapObject(sim, { kind: 'tech_landmark', id: 1 }, 0)?.subtitle, 'LANDMARK · HOSTILE P2');
  assert.equal(describeMapObject(sim, { kind: 'cryo_pump_station', id: 1 }, 0)?.barText, 'SEALED');

  // sceneRules: false hides all new rule tells (substation, watch_post, fortified_ruin, cryo_pump_station, tunnel)
  sim.mutators.sceneRules = false;
  h.markCalls.length = 0;
  h.resetDraw();
  ExpansionRenderer.prototype._buildFxGeometry.call(h.erSelf, sim, { time: 4.0, camera: null });
  MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, sim, fogGrid, 0, 228, 228, 4);
  assert.ok(
    !h.markCalls.some((r) => Math.hypot(r.x - lmSub.x, r.z - lmSub.z) < 1.0),
    'sceneRules:false hides substation ring'
  );
  assert.ok(
    !h.markCalls.some((r) => Math.hypot(r.x - ruinG.x, r.z - ruinG.z) < 1.0),
    'sceneRules:false hides fortified_ruin ring'
  );
  assert.ok(
    !h.markCalls.some((r) => Math.hypot(r.x - cryo1.pumpX, r.z - cryo1.pumpZ) < 1.0),
    'sceneRules:false hides cryo pump ring'
  );
  assert.ok(
    !h.markCalls.some((r) => Math.hypot(r.x - tunnelCh.x, r.z - tunnelCh.z) < 1.0),
    'sceneRules:false hides tunnel ring'
  );
  assert.equal(h.getDrawOps(), 0, 'sceneRules:false hides all new scene-rule minimap glyphs');
  assert.equal(describeMapObject(sim, { kind: 'tech_landmark', id: 1 }, 0), null);
  assert.equal(describeMapObject(sim, { kind: 'garrison', id: 1 }, 0), null);
  assert.equal(describeMapObject(sim, { kind: 'cryo_pump_station', id: 1 }, 0), null);
  assert.equal(describeMapObject(sim, { kind: 'choke', id: 1 }, 0), null);
});

test('Issue #61: the minimap draws geothermal vents and street transformers as last seen, not live, under fog', () => {
  const h = createRuleTellTestHarness();
  const fogGrid = new Uint8Array(192 * 192);
  const fogObj = { size: 192, grid: fogGrid };
  const vent = { id: 7, x: 82, z: 82, suppressed: false, tappedBuildingId: null };
  const transformer = { id: 3, x: 122, z: 82, hp: 100, maxHp: 100, destroyed: false };
  const sim = {
    localTeam: 0,
    mutators: { sceneRules: true },
    teams: [{ id: 0, allianceTeam: 0 }],
    isAllyTeam: (a, b) => a === b,
    worldMechanics: { techLandmarks: [], garrisons: [], bridges: [], collapsibleChokes: [], sacredSites: [] },
    hazards: { cryoLeaks: [], stealthParks: [], geoVents: [vent], streetTransformers: [transformer] },
    salvageNodes: [],
    caches: { caches: [], vaults: [] },
    relics: { relics: [] },
    map: { size: 192, sceneSites: [] },
  };
  const draw = () => {
    h.resetDraw();
    MinimapController.prototype._drawExpansionFeatures.call(h.miniSelf, h.mockCtx, sim, fogGrid, 0, 228, 228, 1);
    return h.getDrawColors();
  };

  // Seen while visible: an active vent (amber) and a standing transformer (violet).
  fogGrid.fill(FOG_VISIBLE);
  syncFogMemory(sim, 0, fogObj);
  // Out of sight, the vent is tapped and the transformer destroyed.
  fogGrid.fill(FOG_EXPLORED);
  vent.tappedBuildingId = 55;
  transformer.destroyed = true;
  transformer.hp = 0;
  syncFogMemory(sim, 0, fogObj);
  const fogged = draw();
  assert.ok(fogged.includes('#ff9914'), 'a fogged vent keeps its last-seen active colour');
  assert.ok(!fogged.includes('#70c890'), 'a fogged vent does not show the tap made out of sight');
  assert.ok(fogged.includes('#b34dff'), 'a fogged transformer stays on the minimap until it is seen destroyed');

  // Seen again: both show their live state.
  fogGrid.fill(FOG_VISIBLE);
  syncFogMemory(sim, 0, fogObj);
  const live = draw();
  assert.ok(live.includes('#70c890'), 'a visible tapped vent shows the tapped colour');
  assert.ok(!live.includes('#b34dff'), 'a visible destroyed transformer is gone');
});

test('Issue #61: ExpansionHud owned-anchor readout lists player team anchors and respects sceneRules mutator', () => {
  const sim = {
    localTeam: 0,
    mutators: { sceneRules: true },
    teams: [
      { id: 0, allianceTeam: 0, faction: 'ironbloom' },
      { id: 1, allianceTeam: 1, faction: 'vitrix' },
    ],
    salvageNodes: [
      { id: 1, x: 40, z: 40, owner: 0 },
      { id: 2, x: 200, z: 200, owner: 1 },
    ],
    worldMechanics: {
      techLandmarks: [
        { id: 1, type: 'substation', x: 60, z: 60, owner: 0 },
        { id: 2, type: 'watch_post', x: 80, z: 80, owner: 0 },
        { id: 3, type: 'geo_reactor', x: 100, z: 100, owner: 1 },
      ],
      garrisons: [
        { id: 1, type: 'fortified_ruin', x: 120, z: 120, hp: 900, maxOccupants: 3, occupants: [1], owner: 0 },
      ],
      maglev: {
        waystations: [{ id: 1, x: 140, z: 140, owner: 0 }],
      },
      sacredSites: [{ id: 1, x: 160, z: 160, owner: 0 }],
    },
  };

  const owned = collectOwnedAnchors(sim, 0);
  assert.equal(owned.length, 6, 'Player team 0 owns 2 landmarks, 1 ruin garrison, 1 relay, 1 waystation, 1 resonator');
  assert.ok(owned.some((a) => a.label === 'SUBSTATION' && a.ruleTag === '+60 PWR'));
  assert.ok(owned.some((a) => a.label === 'WATCH POST' && a.ruleTag === '10T RADAR'));
  assert.ok(owned.some((a) => a.label === 'FORTIFIED RUIN'));
  assert.ok(!owned.some((a) => a.label === 'GEO REACTOR'), 'Enemy-owned geo_reactor must not appear');

  sim.mutators.sceneRules = false;
  const legacyOnly = collectOwnedAnchors(sim, 0);
  assert.equal(
    legacyOnly.length,
    3,
    'sceneRules:false excludes substation, watch_post, and fortified_ruin from owned anchors'
  );

  // Verify ExpansionHud._updateOwnedAnchorsStrip populates chips and toggles visibility
  sim.mutators.sceneRules = true;
  const prevDoc = globalThis.document;
  const makeNode = (tag) => ({
    tagName: tag,
    className: '',
    textContent: '',
    title: '',
    type: '',
    hidden: false,
    dataset: {},
    children: [],
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    replaceChildren() {
      this.children.length = 0;
    },
  });
  globalThis.document = {
    createElement: (tag) => makeNode(tag),
    getElementById: () => null,
  };
  try {
    const hud = new ExpansionHud();
    hud.anchorsEl = makeNode('div');
    hud.anchorsCountEl = makeNode('span');
    hud.anchorsListEl = makeNode('div');

    hud._updateOwnedAnchorsStrip(sim, 0);
    assert.equal(hud.anchorsEl.hidden, false);
    assert.equal(hud.anchorsCountEl.textContent, '6');
    assert.equal(hud.anchorsListEl.children.length, 6);
    assert.equal(hud.anchorsListEl.children[0].children[0].textContent, 'SUBSTATION');
    assert.equal(hud.anchorsListEl.children[0].children[1].textContent, '+60 PWR');

    hud._updateOwnedAnchorsStrip({ ...sim, worldMechanics: {}, salvageNodes: [] }, 0);
    assert.equal(hud.anchorsEl.hidden, true);
    assert.equal(hud.anchorsListEl.children.length, 0);
  } finally {
    globalThis.document = prevDoc;
  }

  const cssPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'styles', 'expansion.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /\.owned-anchors-strip/, 'expansion.css must style .owned-anchors-strip');
  assert.match(css, /\.owned-anchor-chip/, 'expansion.css must style .owned-anchor-chip');
});

test('ANCHORS panel lists only the own team, follows the observer POV, and shows no raw ids', async () => {
  const { resolveAnchorsTeam } = await import('../src/ui/expansionHud.js');
  const sim = {
    localTeam: 0,
    mutators: { sceneRules: true },
    teams: [
      { id: 0, allianceTeam: 0, faction: 'ironbloom' },
      { id: 1, allianceTeam: 0, faction: 'vitrix' },
      { id: 2, allianceTeam: 2, faction: 'chitin' },
    ],
    salvageNodes: [
      { id: 1, x: 40, z: 40, owner: 0 },
      { id: 2, x: 60, z: 60, owner: 0 },
      { id: 3, x: 80, z: 80, owner: 1 },
      { id: 4, x: 90, z: 90, owner: 2 },
    ],
    worldMechanics: {
      techLandmarks: [
        { id: 1, type: 'substation', x: 60, z: 60, owner: 1 },
        { id: 2, type: 'overwatch_spire', x: 70, z: 70, owner: 0 },
      ],
      garrisons: [{ id: 1, type: 'strongpoint', x: 120, z: 120, hp: 900, occupants: [1, 2], owner: 1 }],
      maglev: { waystations: [{ id: 'ws_3', x: 140, z: 140, owner: 0 }] },
      sacredSites: [
        { id: 'sacred_0', x: 160, z: 160, owner: 0 },
        { id: 'sacred_1', x: 170, z: 170, owner: 1 },
      ],
    },
  };

  // Own team only: an ally on the same alliance is left out, and so is the enemy.
  const own = collectOwnedAnchors(sim, 0);
  assert.deepEqual(own.map((a) => a.label).sort(), ['OVERWATCH', 'RELAY', 'RELAY', 'RESONATOR', 'WAYSTATION']);
  const ally = collectOwnedAnchors(sim, 1);
  assert.deepEqual(ally.map((a) => a.label).sort(), ['RELAY', 'RESONATOR', 'STRONGPOINT', 'SUBSTATION']);
  assert.equal(collectOwnedAnchors(sim, -1).length, 0, 'a team of -1 (no team) holds no anchors');

  for (const a of [...own, ...ally]) {
    assert.ok(!a.label.includes('#'), `${a.label} carries no # suffix`);
    assert.ok(!/sacred_|ws_\d/.test(a.label), `${a.label} shows no raw id`);
  }

  // A player reads its own team; an observer reads the POV team, and the all-map view reads none.
  assert.equal(resolveAnchorsTeam(sim, {}), 0);
  assert.equal(resolveAnchorsTeam(sim, { observerPovTeam: null }), 0);
  assert.equal(resolveAnchorsTeam(sim, { observerPovTeam: 2 }), 2);
  assert.equal(resolveAnchorsTeam(sim, { observerPovTeam: -1 }), -1);
  assert.equal(resolveAnchorsTeam({ localTeam: -1 }, {}), -1);
});

test('map object titles carry no #id suffix', () => {
  const src = fs.readFileSync(
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'game', 'mapObjects.ts'),
    'utf8'
  );
  assert.ok(!src.includes('#${'), 'mapObjects.ts builds no `#${id}` title');
  const hudSrc = fs.readFileSync(
    path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'ui', 'expansionHud.ts'),
    'utf8'
  );
  assert.ok(!hudSrc.includes('#${'), 'expansionHud.ts builds no `#${id}` label');
});

// HUD Redesign Epic #129 (#130-#145)
test('HUD Redesign (#130-#145): self-hosted fonts, tokens, 5-col lens strip, card states, vet.name, zero inline modal styles, popovers, reduced motion & PerfGovernor', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const fontsDir = path.join(rootDir, 'assets', 'fonts');
  for (const fontFile of [
    'barlow-400.woff2',
    'barlow-500.woff2',
    'barlow-600.woff2',
    'chakra-petch-500.woff2',
    'chakra-petch-600.woff2',
    'chakra-petch-700.woff2',
    'jetbrains-mono-variable.woff2',
    'OFL-Barlow.txt',
    'OFL-ChakraPetch.txt',
    'OFL-JetBrainsMono.txt',
  ]) {
    assert.ok(fs.existsSync(path.join(fontsDir, fontFile)), `Missing self-hosted font/license: ${fontFile}`);
  }

  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const cssFiles = [
    'styles/hud.css',
    'styles/hudV2.css',
    'styles/expansion.css',
    'styles/loading.css',
    ...fs
      .readdirSync(path.join(rootDir, 'styles', 'hud'))
      .filter((f) => f.endsWith('.css'))
      .map((f) => path.join('styles', 'hud', f)),
  ];
  for (const rel of ['index.html', ...cssFiles]) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.equal(
      /fonts\.googleapis\.com|fonts\.gstatic\.com/.test(content),
      false,
      `${rel} must not reference external Google Fonts CDN`
    );
  }

  // #130 & #132 tokens & 5-col lens strip
  const tokensCss = fs.readFileSync(path.join(rootDir, 'styles/hud/tokens.css'), 'utf8');
  assert.match(tokensCss, /--vermilion:\s*#ff5a45/);
  assert.match(tokensCss, /--orchid:\s*#d47bff/);
  assert.match(tokensCss, /\[data-perf-level/);
  const hudV2Css = fs.readFileSync(path.join(rootDir, 'styles/hudV2.css'), 'utf8');
  assert.match(hudV2Css, /\.hudv2-lens-strip\s*\{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);

  // #133 computeBuildShortfall & no READY badge regression on build/tech cards
  assert.deepEqual(computeBuildShortfall(600, 150, 250, 100), {
    shortVtx: 350,
    shortAlloy: 50,
    isShort: true,
    label: '-$350 -50A',
    toastDetail: 'short $350 and 50 Alloy',
  });
  assert.deepEqual(computeBuildShortfall(500, 0, 500, 0), {
    shortVtx: 0,
    shortAlloy: 0,
    isShort: false,
    label: '',
    toastDetail: '',
  });
  const hudTs = fs.readFileSync(path.join(rootDir, 'src/ui/hud.ts'), 'utf8');
  const dialogsTs = fs.readFileSync(path.join(rootDir, 'src/ui/dialogs.ts'), 'utf8');
  assert.match(hudTs, /placingPill\.textContent\s*=\s*['"]PLACING['"]/);
  assert.equal(
    /placingPill\.textContent\s*=\s*['"]READY['"]/.test(hudTs),
    false,
    'hud.ts build cards must use PLACING, never READY'
  );
  assert.equal(
    /readyTag\.textContent\s*=\s*['"]READY['"]/.test(hudTs),
    false,
    'hud.ts build cards must use PLACING, never READY'
  );
  assert.equal(/statusLabel\s*=\s*['"]READY['"]/.test(dialogsTs), false, 'dialogs.ts tech nodes must never use READY');

  // #134 vet.name resolves cleanly without undefined
  const insp = getEntityInspectorData(
    { teams: [{ faction: 'ironbloom', powerRatio: 1, credits: 500, alloy: 200 }] },
    { id: 1, type: 'tank', team: 0, hp: 300, maxHp: 300, kills: 12, vetRank: 2 }
  );
  assert.ok(insp && insp.buffs.length > 0, 'Inspector data should include veterancy buff for ranked unit');
  assert.equal(
    insp.buffs.some((b) => b.label.includes('undefined')),
    false,
    `Inspector buff must not contain undefined: ${JSON.stringify(insp.buffs)}`
  );
  assert.ok(
    insp.buffs.some((b) => /^[A-Za-z][A-Za-z -]*\s+\(\+\d+% HP/.test(b.label)),
    `Veterancy buff should use named rank instead of undefined: ${JSON.stringify(insp.buffs)}`
  );

  // #140 filterManualHotkeys
  assert.equal(filterManualHotkeys(MANUAL_HOTKEYS, '', 'ALL').length, MANUAL_HOTKEYS.length);
  const camOnly = filterManualHotkeys(MANUAL_HOTKEYS, '', 'CAMERA');
  assert.ok(camOnly.length >= 2 && camOnly.every((e) => e.category === 'CAMERA'));
  const satHits = filterManualHotkeys(MANUAL_HOTKEYS, 'sat-scan', 'ALL');
  assert.equal(satHits.length, 1);
  assert.equal(filterManualHotkeys(MANUAL_HOTKEYS, 'nonexistent_binding_xyz', 'ALL').length, 0);

  // #141 & #142 zero inline style="..." inside #replay-playback-bar, #saves-dialog, #endgame-dialog
  const extractSection = (startMarker, endMarker) => {
    const startIdx = html.indexOf(startMarker);
    assert.ok(startIdx >= 0, `Missing HTML marker: ${startMarker}`);
    const endIdx = html.indexOf(endMarker, startIdx);
    assert.ok(endIdx > startIdx, `Missing end marker ${endMarker} after ${startMarker}`);
    return html.slice(startIdx, endIdx);
  };
  const replaySection = extractSection('<div id="replay-playback-bar"', '<!-- Left-Edge 296px Intel Column');
  const endgameSection = extractSection('<dialog id="endgame-dialog"', '</dialog>');
  const savesSection = extractSection('<dialog id="saves-dialog"', '</dialog>');
  assert.equal(/\sstyle=/.test(replaySection), false, '#replay-playback-bar must have zero inline style=');
  assert.equal(/\sstyle=/.test(endgameSection), false, '#endgame-dialog must have zero inline style=');
  assert.equal(/\sstyle=/.test(savesSection), false, '#saves-dialog must have zero inline style=');

  // #142 computeDebriefStats zero denominators -> '—'
  const zeroStats = computeDebriefStats({
    duration: 0,
    creditsHarvested: 0,
    unitsTrained: 0,
    enemiesDestroyed: 0,
    buildingsBuilt: 0,
    unitsLost: 0,
  });
  assert.equal(zeroStats.length, 6);
  for (const tile of zeroStats) {
    assert.equal(tile.sub, '—', `${tile.label} zero-denominator sub must be em-dash`);
    assert.equal(/NaN|Infinity/.test(`${tile.value} ${tile.sub}`), false);
  }
  const activeStats = computeDebriefStats({
    duration: 120,
    creditsHarvested: 2400,
    unitsTrained: 10,
    enemiesDestroyed: 15,
    buildingsBuilt: 6,
    unitsLost: 5,
  });
  assert.equal(activeStats[3].sub, '3.0 : 1 TRADE');
  assert.equal(activeStats[5].sub, '50% OF TRAINED');

  // #143 #command-menu-dialog & 2-step 3s surrender controller
  assert.ok(html.includes('id="command-menu-dialog"'), 'index.html must define #command-menu-dialog');
  assert.ok(html.includes('id="btn-surrender"'), 'index.html must host #btn-surrender inside command menu');
  vi.useFakeTimers();
  try {
    let confirmedCount = 0;
    const states = [];
    const ctrl = createTwoStepSurrenderController({
      durationMs: 3000,
      onConfirm: () => confirmedCount++,
      onStateChange: (s) => states.push(s),
    });
    assert.equal(ctrl.trigger(), false, 'First click arms surrender instead of confirming');
    assert.equal(ctrl.getState().armed, true);
    vi.advanceTimersByTime(3000);
    assert.equal(ctrl.getState().armed, false, 'Arm expires back to unarmed after 3000ms');
    assert.equal(confirmedCount, 0);

    assert.equal(ctrl.trigger(), false);
    ctrl.cancel();
    assert.equal(ctrl.getState().armed, false, 'Cancel disarms cleanly');

    assert.equal(ctrl.trigger(), false);
    assert.equal(ctrl.trigger(), true, 'Second click within 3s confirms surrender');
    assert.equal(confirmedCount, 1);
    assert.equal(ctrl.getState().confirmed, true);
    assert.ok(states.length >= 4);
  } finally {
    vi.useRealTimers();
  }

  // #144 black-market popover="auto" & button trigger
  assert.match(html, /id="btn-alloy-market"[^>]*popovertarget="hudv2-market-bar"/);
  const hudV2Ts = fs.readFileSync(path.join(rootDir, 'src/ui/hudV2.ts'), 'utf8');
  assert.match(hudV2Ts, /el\.setAttribute\(['"]popover['"],\s*['"]auto['"]\)/);

  // #145 reduced-motion in every animated stylesheet + PerfGovernor data-perf-level
  for (const rel of [
    'styles/hud/tokens.css',
    'styles/hud/topbar.css',
    'styles/hud/inspector.css',
    'styles/hud/commandDock.css',
    'styles/hud/modals.css',
    'styles/hud/techTree.css',
    'styles/hud/holoComms.css',
    'styles/hudV2.css',
    'styles/expansion.css',
    'styles/loading.css',
  ]) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.match(
      content,
      /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
      `${rel} missing prefers-reduced-motion rule`
    );
  }

  const prevDoc = globalThis.document;
  const fakePill = {
    hidden: true,
    dataset: {},
    setAttribute() {},
    removeAttribute() {},
    replaceChildren() {},
    append() {},
    querySelector: (sel) => (sel === '.perf-pill-dot' ? { className: '' } : { textContent: '' }),
  };
  globalThis.document = { body: { dataset: {} }, getElementById: () => null, createElement: () => ({ className: '' }) };
  try {
    updatePerfGovernorPill({ enabled: true, level: 2, pressureState: 'high' }, fakePill);
    assert.equal(globalThis.document.body.dataset.perfLevel, '2');
    updatePerfGovernorPill({ enabled: true, level: 0, pressureState: 'nominal' }, fakePill);
    assert.equal(globalThis.document.body.dataset.perfLevel, '0');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Wave 7 scaffolding (#66): cityPropsWave7 exports, non-building 1.0x scale / no building glow, triangle budget, and match placement', () => {
  const lib = buildCpuModels();
  const w7Ids = Object.keys(WAVE7_CITY_PROP_STATS);
  assert.ok(w7Ids.length >= 1, 'Expected at least 1 starter Wave 7 prop in WAVE7_CITY_PROP_STATS');
  assert.equal(typeof buildWave7CityPropGeometry, 'function');
  assert.ok(WAVE7_PASSABLE_PROP_TYPES instanceof Set);
  assert.ok(WAVE7_NON_SHADOW_PROP_TYPES instanceof Set);
  assert.ok(WAVE7_NON_BUILDING_PROP_TYPES instanceof Set);
  assert.ok(Array.isArray(WAVE7_RECOLORABLE_PROP_TYPES));
  assert.equal(typeof WAVE7_PROP_LIGHT_SPECS, 'object');
  assert.equal(WAVE7_LIGHT_EMITTERS, WAVE7_PROP_LIGHT_SPECS);

  // Reused 3-piece crashed hulk exists in expansion models with no duplicate prop mesh
  for (const partId of WAVE7_CRASHED_HULK_PARTS) {
    assert.ok(lib.expansion?.[partId]?.parts?.body?.mesh, `Missing reused crashed hulk part: ${partId}`);
  }

  for (const id of w7Ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts?.body?.mesh, `Missing Wave 7 prop model in lib.props: ${id}`);
    const mesh = model.parts.body.mesh;
    assertAllFinite(mesh.vertices, `wave7.props.${id}.vertices`);
    assert.ok(
      mesh.triangleCount > 0 && mesh.triangleCount <= 2308,
      `Wave 7 prop ${id} tris out of bounds (${mesh.triangleCount})`
    );
    assert.ok(PROP_SPECS[id], `Missing PROP_SPECS entry for Wave 7 prop ${id}`);
    if (WAVE7_NON_BUILDING_PROP_TYPES.has(id)) {
      assert.ok(NON_BUILDING_PROP_TYPES.has(id), `${id} must be registered in NON_BUILDING_PROP_TYPES`);
      assert.equal(
        isCityBuildingProp(id),
        false,
        `${id} must not be classified as a city building (no 1.2x scale or building glow)`
      );
    }
    if (WAVE7_NON_SHADOW_PROP_TYPES.has(id)) {
      assert.ok(NON_SHADOW_PROP_TYPES.has(id), `${id} must be registered in NON_SHADOW_PROP_TYPES`);
    }
  }

  // Starter Wave 7 prop (barrelCluster) stays near median tri budget and spawns cleanly in a real match
  assert.ok(
    lib.props.barrelCluster.parts.body.mesh.triangleCount <= 350,
    `Expected starter barrelCluster <= 350 tris, got ${lib.props.barrelCluster.parts.body.mesh.triangleCount}`
  );
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const spawnedBarrel = sim.destructibleProps.find((p) => p.type === 'barrelCluster');
  assert.ok(spawnedBarrel, 'Expected starter Wave 7 prop barrelCluster to place in rustbasin match');
  assert.ok(
    Number.isFinite(spawnedBarrel.propId) && spawnedBarrel.propId !== 0 && spawnedBarrel.id === spawnedBarrel.propId,
    'Starter Wave 7 prop must receive stable non-zero propId'
  );
});

test('Wave 7 #67-#69: Energy/Signal, Extraction/Process & Logistics/Waste 25 props build cleanly within triangle budget', async () => {
  const { PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const lib = buildCpuModels();

  const energySignalIds = [
    'substationYard',
    'heliostatReceiverTower',
    'relayMast',
    'windTurbine',
    'batteryBank',
    'geothermalWellhead',
  ];
  const extractionProcessIds = [
    'refineryColumnCluster',
    'sphericalTank',
    'pumpHouse',
    'pipelineStraight',
    'pipelineElbow',
    'pipelineExpansionLoop',
    'quarryCrusher',
    'conveyorRun',
    'mineHeadframe',
    'outfallWeir',
  ];
  const logisticsWasteIds = [
    'gantryCrane',
    'containerStack',
    'magnetCrane',
    'scrapPileSmall',
    'scrapPileMedium',
    'scrapPileLarge',
    'crushedCarStack',
    'landfillMound',
    'droneChargingPad',
  ];
  const all25Ids = [...energySignalIds, ...extractionProcessIds, ...logisticsWasteIds];
  assert.equal(all25Ids.length, 25);

  const triCounts = [];
  for (const id of all25Ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts?.body?.mesh, `Missing Wave 7 prop model: ${id}`);
    const mesh = model.parts.body.mesh;
    assertAllFinite(mesh.vertices, `wave7.props.${id}.vertices`);
    assert.ok(
      mesh.triangleCount > 0 && mesh.triangleCount <= 2308,
      `Wave 7 prop ${id} tris out of budget (${mesh.triangleCount})`
    );
    triCounts.push(mesh.triangleCount);

    assert.ok(WAVE7_CITY_PROP_STATS[id], `Missing WAVE7_CITY_PROP_STATS row for ${id}`);
    assert.ok(PROP_SPECS[id], `Missing PROP_SPECS row for ${id}`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id} must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.ok(NON_BUILDING_PROP_TYPES.has(id), `${id} must be in NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id} must remain 1.0x non-building prop`);
  }

  triCounts.sort((a, b) => a - b);
  const medianTris = triCounts[Math.floor(triCounts.length / 2)];
  assert.ok(
    medianTris >= 150 && medianTris <= 350,
    `Expected median triangle count near ~232, got ${medianTris} (min=${triCounts[0]}, max=${triCounts[triCounts.length - 1]})`
  );

  // Passable & non-shadow registrations
  assert.ok(WAVE7_PASSABLE_PROP_TYPES.has('droneChargingPad'), 'droneChargingPad must be passable');
  assert.equal(PROP_SPECS.droneChargingPad.passable, true, 'PROP_SPECS.droneChargingPad.passable must be true');
  assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has('droneChargingPad'), 'droneChargingPad must be in NON_SHADOW');
  assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has('scrapPileSmall'), 'scrapPileSmall must be in NON_SHADOW');

  // Light emitters & signage mounts
  for (const litId of [
    'substationYard',
    'heliostatReceiverTower',
    'relayMast',
    'windTurbine',
    'batteryBank',
    'geothermalWellhead',
    'refineryColumnCluster',
    'sphericalTank',
    'pumpHouse',
    'quarryCrusher',
    'outfallWeir',
    'gantryCrane',
    'magnetCrane',
    'droneChargingPad',
  ]) {
    const spec = WAVE7_LIGHT_EMITTERS[litId];
    assert.ok(spec && spec.rad > 0 && spec.intensity > 0, `Missing WAVE7_LIGHT_EMITTERS spec for ${litId}`);
    assertAllFinite([spec.r, spec.g, spec.b, spec.rad, spec.y, spec.intensity], `light.${litId}`);
  }

  for (const signedId of ['substationYard', 'batteryBank', 'pumpHouse', 'gantryCrane', 'droneChargingPad']) {
    assert.ok(PROP_SIGNAGE_MOUNTS[signedId]?.length >= 1, `Missing PROP_SIGNAGE_MOUNTS for ${signedId}`);
  }
});

test('Wave 7 ruins & megastructure (#70): 8 prop models, median tri budget, dead sign mounts & fortified_ruin host', async () => {
  const { RUINS_MEGASTRUCTURE_PROP_STATS } = await import('../src/assets/wave7/ruinsMegastructure.js');
  const { PROP_SIGNAGE_MOUNTS, collectVisibleSignageQuads } = await import('../src/engine/render/signagePass.js');
  const lib = buildCpuModels();
  const ids = Object.keys(RUINS_MEGASTRUCTURE_PROP_STATS);
  assert.deepEqual(ids.sort(), [
    'brokenPylon',
    'collapsedSpan',
    'damSegment',
    'deadBillboardFrame',
    'fallenDeckSlab',
    'megastructureRib',
    'ruinedWallCorner',
    'signBoneyardHeap',
  ]);

  const tris = [];
  for (const id of ids) {
    const mesh = lib.props[id]?.parts?.body?.mesh;
    assert.ok(mesh && mesh.triangleCount > 0 && mesh.triangleCount <= 2308, `${id}: invalid tri count`);
    tris.push(mesh.triangleCount);
    assert.ok(PROP_SPECS[id], `${id}: missing PROP_SPECS entry`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id}: must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id}: must keep 1.0x scale with no building glow`);
  }
  tris.sort((a, b) => a - b);
  const medianTris = tris[Math.floor(tris.length / 2)];
  assert.ok(medianTris <= 350, `Expected ruins median tris near ~232, got ${medianTris} (${tris.join(', ')})`);

  assert.ok(WAVE7_PASSABLE_PROP_TYPES.has('megastructureRib'));
  assert.ok(WAVE7_PASSABLE_PROP_TYPES.has('fallenDeckSlab'));
  assert.ok(WAVE7_LIGHT_EMITTERS.megastructureRib, 'megastructureRib must expose surviving light row emitter');

  for (const deadId of ['deadBillboardFrame', 'signBoneyardHeap']) {
    const mounts = PROP_SIGNAGE_MOUNTS[deadId];
    assert.ok(Array.isArray(mounts) && mounts.length >= 1, `${deadId}: expected dead sign mount`);
    assert.equal(mounts[0].dead, true, `${deadId}: mount must be flagged dead`);
    const quads = collectVisibleSignageQuads({
      staticProps: [{ type: deadId, x: 100, y: 0, z: 100, yaw: 0, scale: 1 }],
      camTargetX: 100,
      camTargetZ: 100,
      ignoreFog: true,
    });
    assert.equal(quads.length, mounts.length, `${deadId}: dead sign mount must emit quad`);
    assert.equal(quads[0].emissive, 0, `${deadId}: dead sign quad must be unlit (emissive=0)`);
    assert.equal(quads[0].glitchAmt, 0, `${deadId}: a dead sign quad must not glitch (#77)`);
  }
  // signage.frag reads an emissive of exactly 0 as no glow, so a dead mount writes nothing to the
  // emissive target (no bloom) instead of the 0.25 floor live signs get (#77).
  const signageFrag = fs.readFileSync('src/engine/shaders/signage.frag', 'utf8');
  assert.match(signageFrag, /float emBoost = vFlags\.y <= 0\.0 \? 0\.0 : max\(0\.25, vFlags\.y\);/);

  const fortifiedRuinKit = RULE_OBJECTIVE_KITS.find((k) => k.id === 'rule_fortified_ruin');
  assert.equal(fortifiedRuinKit?.nucleus.propType, 'megastructureRib');
});

test('Wave 7 crossing hardware (#71): 6 prop models, crossing-plate mounts, causeway/tunnel placement & intact pathing', async () => {
  const { CROSSING_HARDWARE_PROP_STATS } = await import('../src/assets/wave7/crossingHardware.js');
  const { PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const { Pathfinder } = await import('../src/game/pathfinding.js');
  const lib = buildCpuModels();
  const ids = Object.keys(CROSSING_HARDWARE_PROP_STATS);
  assert.deepEqual(ids.sort(), [
    'causewayCulvert',
    'interchangeRamp',
    'reflectorPostRow',
    'roofedTunnelPortal',
    'viaductDeck',
    'viaductPier',
  ]);

  const tris = [];
  for (const id of ids) {
    const mesh = lib.props[id]?.parts?.body?.mesh;
    assert.ok(mesh && mesh.triangleCount > 0 && mesh.triangleCount <= 2308, `${id}: invalid tri count`);
    tris.push(mesh.triangleCount);
    assert.ok(PROP_SPECS[id], `${id}: missing PROP_SPECS entry`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id}: must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id}: must keep 1.0x scale with no building glow`);
  }
  tris.sort((a, b) => a - b);
  const medianTris = tris[Math.floor(tris.length / 2)];
  assert.ok(
    medianTris <= 350,
    `Expected crossing hardware median tris near ~232, got ${medianTris} (${tris.join(', ')})`
  );

  for (const passableId of [
    'viaductDeck',
    'roofedTunnelPortal',
    'causewayCulvert',
    'interchangeRamp',
    'reflectorPostRow',
  ]) {
    assert.ok(WAVE7_PASSABLE_PROP_TYPES.has(passableId), `${passableId}: must be passable`);
  }
  assert.equal(WAVE7_PASSABLE_PROP_TYPES.has('viaductPier'), false, 'viaductPier must remain non-passable off-lane');

  for (const signedId of [
    'bridgeSuspensionPylon',
    'viaductPier',
    'viaductDeck',
    'roofedTunnelPortal',
    'causewayCulvert',
  ]) {
    const mounts = PROP_SIGNAGE_MOUNTS[signedId];
    assert.ok(Array.isArray(mounts) && mounts.length >= 1, `${signedId}: expected crossing-plate sign mount`);
  }

  // Each half runs on a map that has the crossing at its played seed: tunnel portals on orbital_graveyard,
  // causeway culverts on rustbasin (orbital_graveyard has no causeway). Both keep the spawns A* connected.
  const { resolveMapSeed } = await import('../src/game/mapGen.js');
  for (const [mapId, type] of [
    ['orbital_graveyard', 'roofedTunnelPortal'],
    ['rustbasin', 'causewayCulvert'],
  ]) {
    const sim = new Simulation({ mapId, enableAI: false, seed: resolveMapSeed(mapId) });
    const placed = sim.destructibleProps.filter((p) => p.type === type);
    assert.ok(placed.length >= 1, `Expected ${type} on ${mapId} at its played seed`);
    for (const p of placed) {
      assert.equal(p.blocksPath, false, `${mapId}: ${p.type} must not block unit pathing over/under crossings`);
      assert.equal(p.blockedTiles.length, 0, `${mapId}: ${p.type} must have empty blockedTiles`);
    }
    const pf = new Pathfinder(sim.map);
    pf.updatePropObstacles(sim.destructibleProps);
    const [a, b] = sim.map.spawns;
    const path = pf.findPath(a.tx, a.tz, b.tx, b.tz);
    assert.ok(path.length >= 2, `${mapId}: crossings with Wave 7 hardware must keep the spawns A* connected`);
  }
});

test('Wave 7 settlement (#72): 8 prop models, median tri budget, light emitters, sign mounts & shrineGate passability', async () => {
  const { SETTLEMENT_PROP_STATS } = await import('../src/assets/wave7/settlement.js');
  const { PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const lib = buildCpuModels();
  const ids = Object.keys(SETTLEMENT_PROP_STATS);
  assert.deepEqual(ids.sort(), [
    'frontierBrazier',
    'frontierGreenhouseTunnel',
    'marketStall',
    'shantyHutA',
    'shantyHutB',
    'shrineGate',
    'stringLightPole',
    'waterCollector',
  ]);

  const tris = [];
  for (const id of ids) {
    const mesh = lib.props[id]?.parts?.body?.mesh;
    assert.ok(mesh && mesh.triangleCount > 0 && mesh.triangleCount <= 2308, `${id}: invalid tri count`);
    tris.push(mesh.triangleCount);
    assert.ok(PROP_SPECS[id], `${id}: missing PROP_SPECS entry`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id}: must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id}: must keep 1.0x scale with no building glow`);
  }
  tris.sort((a, b) => a - b);
  const medianTris = tris[Math.floor(tris.length / 2)];
  assert.ok(medianTris <= 350, `Expected settlement median tris near ~232, got ${medianTris} (${tris.join(', ')})`);

  assert.ok(WAVE7_PASSABLE_PROP_TYPES.has('shrineGate'), 'shrineGate must be passable');
  assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has('stringLightPole'));
  assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has('frontierBrazier'));
  assert.ok(NON_SHADOW_PROP_TYPES.has('stringLightPole'));
  assert.ok(NON_SHADOW_PROP_TYPES.has('frontierBrazier'));

  for (const litId of [
    'shantyHutA',
    'shantyHutB',
    'marketStall',
    'stringLightPole',
    'frontierGreenhouseTunnel',
    'frontierBrazier',
    'shrineGate',
  ]) {
    assert.ok(WAVE7_LIGHT_EMITTERS[litId], `${litId}: expected entry in WAVE7_LIGHT_EMITTERS`);
  }
  assert.equal(WAVE7_LIGHT_EMITTERS.waterCollector, undefined, 'waterCollector must stay unlit');
  assert.ok(PROP_SIGNAGE_MOUNTS.marketStall?.length >= 1, 'marketStall must have sign mount');
  assert.ok(PROP_SIGNAGE_MOUNTS.shrineGate?.length >= 1, 'shrineGate must have sign mount');

  // Verify overall median triangle count across all 22 Stage 3B-2 Wave 7 props stays near ~232
  const all22Ids = [
    'megastructureRib',
    'collapsedSpan',
    'fallenDeckSlab',
    'damSegment',
    'deadBillboardFrame',
    'signBoneyardHeap',
    'ruinedWallCorner',
    'brokenPylon',
    'viaductPier',
    'viaductDeck',
    'roofedTunnelPortal',
    'causewayCulvert',
    'interchangeRamp',
    'reflectorPostRow',
    ...ids,
  ];
  const allTris = all22Ids.map((id) => lib.props[id].parts.body.mesh.triangleCount).sort((a, b) => a - b);
  const overallMedian = allTris[Math.floor(allTris.length / 2)];
  assert.ok(overallMedian <= 320, `Expected Stage 3B-2 overall median <= 320, got ${overallMedian}`);
});

test('Wave 7 border and security props (#73): finite geometry, triangle budget, light emitters, and offLane non-building specs', () => {
  const lib = buildCpuModels();
  const ids = ['borderWallSegment', 'searchlightWatchtower', 'securityBarrierArm', 'chevronPostRow', 'tankTrapCluster'];

  const triCounts = [];
  for (const id of ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts?.body?.mesh, `Missing border/security prop model: ${id}`);
    const mesh = model.parts.body.mesh;
    assertAllFinite(mesh.vertices, `wave7.borderSecurity.${id}.vertices`);
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount <= 2308, `${id} tris out of bounds (${mesh.triangleCount})`);
    triCounts.push(mesh.triangleCount);

    assert.ok(WAVE7_CITY_PROP_STATS[id], `Missing WAVE7_CITY_PROP_STATS for ${id}`);
    assert.ok(PROP_SPECS[id], `Missing PROP_SPECS for ${id}`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id} must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.ok(NON_BUILDING_PROP_TYPES.has(id), `${id} must be in NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id} must not be classified as a city building`);
  }

  triCounts.sort((a, b) => a - b);
  const median = triCounts[Math.floor(triCounts.length / 2)];
  assert.ok(median <= 400, `Border/security median triangle count too high: ${median}`);

  assert.ok(WAVE7_PASSABLE_PROP_TYPES.has('chevronPostRow'), 'chevronPostRow must be passable');
  assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has('chevronPostRow'), 'chevronPostRow must be non-shadow');
  assert.ok(NON_SHADOW_PROP_TYPES.has('chevronPostRow'), 'chevronPostRow must be in NON_SHADOW_PROP_TYPES');

  assert.equal(WAVE7_PASSABLE_PROP_TYPES.has('borderWallSegment'), false, 'borderWallSegment blocks off-lane movement');
  assert.equal(WAVE7_PASSABLE_PROP_TYPES.has('tankTrapCluster'), false, 'tankTrapCluster blocks off-lane movement');

  for (const litId of ['searchlightWatchtower', 'securityBarrierArm']) {
    const emitter = WAVE7_LIGHT_EMITTERS[litId];
    assert.ok(emitter && emitter.rad > 0 && emitter.intensity > 0, `Expected light emitter for ${litId}`);
  }
});

test('Wave 7 natural variety props (#74): strictly unlit, non-building nature specs, passable/non-shadow scrub, and triangle budget', () => {
  const lib = buildCpuModels();
  const ids = [
    'deadTree',
    'stumpCluster',
    'boulderField',
    'rockSpire',
    'reedBed',
    'dryGrassTuft',
    'thornScrub',
    'marshFungus',
  ];
  const passableExpected = new Set(['reedBed', 'dryGrassTuft', 'thornScrub', 'marshFungus']);
  const triCounts = [];

  for (const id of ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts?.body?.mesh, `Missing natural variety prop model: ${id}`);
    const mesh = model.parts.body.mesh;
    assertAllFinite(mesh.vertices, `wave7.naturalVariety.${id}.vertices`);
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount <= 2308, `${id} tris out of bounds (${mesh.triangleCount})`);
    triCounts.push(mesh.triangleCount);

    // Verify every vertex is strictly unlit (emissive === 0 at offset +11 in 14-float stride)
    for (let v = 0; v < mesh.vertexCount; v++) {
      assert.equal(mesh.vertices[v * 14 + 11], 0, `${id} vertex ${v} must be strictly unlit (emissive === 0)`);
    }

    assert.equal(WAVE7_LIGHT_EMITTERS[id], undefined, `${id} must carry zero WAVE7_LIGHT_EMITTERS entries`);
    assert.equal(WAVE7_CITY_PROP_STATS[id]?.kind, 'nature', `${id} must have kind: 'nature'`);
    assert.ok(PROP_SPECS[id], `Missing PROP_SPECS for ${id}`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id} must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.ok(NON_BUILDING_PROP_TYPES.has(id), `${id} must be in NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id} must not be classified as a city building`);

    if (passableExpected.has(id)) {
      assert.ok(WAVE7_PASSABLE_PROP_TYPES.has(id), `${id} must be passable`);
      assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has(id), `${id} must be non-shadow`);
      assert.ok(NON_SHADOW_PROP_TYPES.has(id), `${id} must be in NON_SHADOW_PROP_TYPES`);
    } else {
      assert.equal(WAVE7_PASSABLE_PROP_TYPES.has(id), false, `${id} should remain a solid natural obstacle`);
    }
  }

  triCounts.sort((a, b) => a - b);
  const median = triCounts[Math.floor(triCounts.length / 2)];
  assert.ok(median <= 350, `Natural variety median triangle count too high: ${median}`);
});

test('Wave 7 ground clutter and ambient movers (#75): passable, non-shadow, non-building, zero pathing/buildable impact, and triangle budget', () => {
  const lib = buildCpuModels();
  const ids = [
    'barrelCluster',
    'tyreStack',
    'coneRow',
    'cableSpool',
    'palletStack',
    'tarpedCargo',
    'scavengerDroneFlock',
    'frontierHaulTruck',
    'dustDevilVortex',
    'ashMothSwarm',
  ];
  const triCounts = [];

  for (const id of ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts?.body?.mesh, `Missing ground clutter/mover model: ${id}`);
    const mesh = model.parts.body.mesh;
    assertAllFinite(mesh.vertices, `wave7.groundClutter.${id}.vertices`);
    assert.ok(mesh.triangleCount > 0 && mesh.triangleCount <= 2308, `${id} tris out of bounds (${mesh.triangleCount})`);
    triCounts.push(mesh.triangleCount);

    assert.ok(WAVE7_CITY_PROP_STATS[id], `Missing WAVE7_CITY_PROP_STATS for ${id}`);
    assert.ok(PROP_SPECS[id], `Missing PROP_SPECS for ${id}`);
    assert.ok(WAVE7_PASSABLE_PROP_TYPES.has(id), `${id} must be in WAVE7_PASSABLE_PROP_TYPES`);
    assert.ok(WAVE7_NON_SHADOW_PROP_TYPES.has(id), `${id} must be in WAVE7_NON_SHADOW_PROP_TYPES`);
    assert.ok(NON_SHADOW_PROP_TYPES.has(id), `${id} must be in NON_SHADOW_PROP_TYPES`);
    assert.ok(WAVE7_NON_BUILDING_PROP_TYPES.has(id), `${id} must be in WAVE7_NON_BUILDING_PROP_TYPES`);
    assert.ok(NON_BUILDING_PROP_TYPES.has(id), `${id} must be in NON_BUILDING_PROP_TYPES`);
    assert.equal(isCityBuildingProp(id), false, `${id} must not be classified as a city building`);
  }

  triCounts.sort((a, b) => a - b);
  const median = triCounts[Math.floor(triCounts.length / 2)];
  assert.ok(median <= 350, `Ground clutter median triangle count too high: ${median}`);

  // Verify clutter & ambient movers never block unit pathing or buildable land when initialized in Simulation
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const basePropGridSum = sim.pathfinder.propGrid.reduce((acc, v) => acc + v, 0);
  const extraClutter = ids.map((type, idx) => ({
    id: 990000 + idx,
    type,
    x: 40 + idx * 4,
    y: sim.map.getHeightAtWorld(40 + idx * 4, 40),
    z: 40,
    yaw: 0,
    scale: 1,
    stage: 'clutter_test',
  }));
  sim.map.props.push(...extraClutter);
  sim._initDestructibleProps();
  const afterPropGridSum = sim.pathfinder.propGrid.reduce((acc, v) => acc + v, 0);
  assert.equal(afterPropGridSum, basePropGridSum, 'Clutter and ambient movers must not change pathfinder propGrid');
  for (const cp of extraClutter) {
    assert.equal(cp.blocksPath, false, `${cp.type} must have blocksPath === false`);
    assert.equal(cp.blockedTiles.length, 0, `${cp.type} must have empty blockedTiles`);
  }
});

test('Phase 5 signage poster art (#98): all 8 PNGs are 256x256 on disk and wired into HtmlSignageAtlas with safe headless fallback', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const expectedFiles = [
    'assets/posters/poster_ironbloom_corp.png',
    'assets/posters/poster_glassbone_grid.png',
    'assets/posters/poster_chitin_covenant.png',
    'assets/posters/poster_vitrix_hazard.png',
    'assets/posters/poster_noodle_bazaar.png',
    'assets/posters/poster_salvage_depot.png',
    'assets/posters/poster_maglev_ringline.png',
    'assets/posters/poster_blackout_sector.png',
  ];

  assert.equal(SIGNAGE_POSTERS.length, 8, 'SIGNAGE_POSTERS must list all 8 poster sprites');
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  for (const rel of expectedFiles) {
    const abs = path.join(rootDir, rel);
    assert.ok(fs.existsSync(abs), `Missing poster PNG on disk: ${rel}`);
    const buf = fs.readFileSync(abs);
    assert.ok(buf.length >= 24, `Poster PNG too small: ${rel}`);
    assert.ok(buf.subarray(0, 8).equals(pngMagic), `Invalid PNG magic header for ${rel}`);
    assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `Expected IHDR chunk in ${rel}`);
    assert.equal(buf.readUInt32BE(16), 256, `Poster width must be 256px for ${rel}`);
    assert.equal(buf.readUInt32BE(20), 256, `Poster height must be 256px for ${rel}`);
  }

  const metaUrls = new Set(SIGNAGE_POSTERS.map((p) => p.url));
  for (const rel of expectedFiles) {
    assert.ok(metaUrls.has(`./${rel}`), `SIGNAGE_POSTERS must include ./${rel}`);
  }

  const mockGl = {
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR_MIPMAP_LINEAR: 0x2703,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    createTexture: () => ({}),
    bindTexture: () => {},
    texParameteri: () => {},
    texParameterf: () => {},
    texImage2D: () => {},
    texSubImage2D: () => {},
    generateMipmap: () => {},
    deleteTexture: () => {},
    isContextLost: () => false,
  };

  const atlas = new HtmlSignageAtlas(mockGl, null);
  assert.equal(atlas.useHtmlInCanvas, false, 'Headless Node without canvas must fall back cleanly');

  const wiredUrls = new Set();
  for (const faction of ['ironbloom', 'glassbone', 'chitin']) {
    const state = { ...extractSignageStateFromSim(null, null, 1.0), dominantFaction: faction };
    const descriptors = atlas._buildTileDescriptors(state);
    assert.equal(descriptors.length, 32);
    for (const d of descriptors) {
      if (d.posterUrl) wiredUrls.add(d.posterUrl);
    }
    atlas.updateState(state);
    atlas.update(null, null, 1.0, 200);
  }

  for (const rel of expectedFiles) {
    assert.ok(wiredUrls.has(`./${rel}`), `Poster ./${rel} must be actively wired into signage descriptors`);
  }
  atlas.dispose();
});

// ============================================================================
// Phase 5 (#99): Bespoke SceneKit Inspector Lore and place names
// ============================================================================
test('Phase 5 (#99): inspector shows site.name + bespoke kit lore', async () => {
  const { SCENE_KIT_LORE, getSceneKitLore } = await import('../src/game/mapObjects.js');
  const { TIER3_PLACE_KITS } = await import('../src/game/map/sceneKits/tier3Places.js');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 2027 });
  const places = sim.map.worldGraph?.places || [];
  const sites = sim.map.sceneSites || [];
  assert.ok(places.length > 0 && sites.length > 0, 'Expected worldGraph places and sceneSites on generated map');

  // 1. Every scenic and hazard SceneKit has bespoke authored lore (never generic). Rule kits have no
  // card of their own: the inspector shows the object that stands there.
  const { DEFAULT_SCENE_KITS } = await import('../src/game/map/sceneKits/index.js');
  const scenicKits = DEFAULT_SCENE_KITS.filter((k) => !k.id.startsWith('rule_'));
  assert.ok(scenicKits.length >= TIER1_VIGNETTE_KITS.length + TIER2_SCATTER_KITS.length + TIER3_PLACE_KITS.length + 6);
  const seenLore = new Set();
  for (const kit of scenicKits) {
    assert.ok(SCENE_KIT_LORE[kit.id], `Missing SCENE_KIT_LORE entry for SceneKit "${kit.id}"`);
    const entry = getSceneKitLore(kit.id, 'intact', 'industrial_fringe');
    assert.ok(entry.lore.length >= 25, `Kit "${kit.id}" lore too short`);
    assert.equal(entry.lore.includes('Dense megacity landmark'), false);
    assert.equal(entry.subtitle.includes('CIVIC INFRASTRUCTURE LANDMARK'), false);
    assert.equal(seenLore.has(entry.lore), false, `Duplicate lore detected on kit "${kit.id}"`);
    seenLore.add(entry.lore);
  }

  // 2. Inspector returns canonical site.name + bespoke kit lore + optional cosmetic localAi lore override
  sim.getTeamFog(0).grid.fill(FOG_VISIBLE);
  const scenicSite = sites.find((s) => !s.rule && !s.hazardKind && SCENE_KIT_LORE[s.kitId]);
  assert.ok(scenicSite, 'Expected at least one non-rule scenic SceneSite');
  const inspectables = getInspectableMapObjects(sim, 0);
  const vgStub = inspectables.find(
    (o) => o.kind === 'vignette' && Math.hypot(o.x - scenicSite.x, o.z - scenicSite.z) <= 2.0
  );
  assert.ok(vgStub, 'Expected inspectable vignette stub for scenic SceneSite');

  const desc = describeMapObject(sim, vgStub, 0);
  assert.ok(desc);
  assert.equal(desc.title, scenicSite.name, 'Inspector title must match canonical seeded site.name');
  assert.equal(desc.benefit, getSceneKitLore(scenicSite.kitId, scenicSite.state, scenicSite.zone).lore);
  assert.equal(desc.subtitle.includes('CIVIC INFRASTRUCTURE LANDMARK'), false);

  // Cosmetic localAi override replaces lore line cleanly without touching canonical place name
  sim.map.aiSiteLore = { [scenicSite.id]: '<b>Neon freight</b> drones idle beside the bay.' };
  const aiDesc = describeMapObject(sim, vgStub, 0);
  assert.ok(aiDesc);
  assert.equal(aiDesc.title, scenicSite.name, 'AI lore override must preserve canonical site.name');
  assert.equal(aiDesc.benefit, 'Neon freight drones idle beside the bay.');
});

test('Issue #125: Complete 5-faction lore coverage, Cybertruck & Starshield preservation, callsign parity & doctrine sync', () => {
  const bIds = Object.keys(BUILDINGS);
  const uIds = Object.keys(UNITS);
  const rIds = Object.keys(RESEARCH);
  const pIds = Object.keys(POWERS);
  const dIds = Object.keys(DIRECTIVES);

  assert.equal(PLAYABLE_FACTIONS.length, 5);
  assert.equal(bIds.length, 27);
  assert.equal(uIds.length, 18);
  assert.equal(rIds.length, 14);
  assert.equal(pIds.length, 3);
  assert.equal(dIds.length, 3);

  for (const fac of PLAYABLE_FACTIONS) {
    // Every id needs its own lore entry: getDefName falls back to the base name, so check FACTION_LORE itself.
    const lore = FACTION_LORE[fac];
    for (const [table, ids] of [
      ['buildings', bIds],
      ['units', uIds],
      ['research', rIds],
      ['powers', pIds],
      ['directives', dIds],
    ]) {
      for (const id of ids) {
        const entry = Object.hasOwn(lore[table], id) ? lore[table][id] : null;
        assert.ok(entry, `${fac} ${table}.${id} has no lore entry`);
        assert.ok(typeof entry.name === 'string' && entry.name.length > 0, `${fac} ${table}.${id} name`);
        assert.ok(typeof entry.short === 'string' && entry.short.length > 0, `${fac} ${table}.${id} short`);
        assert.ok(typeof entry.desc === 'string' && entry.desc.length > 10, `${fac} ${table}.${id} desc`);
      }
      assert.deepEqual(Object.keys(lore[table]).sort(), [...ids].sort(), `${fac} ${table} has no extra ids`);
    }
    // The edict research and the edict carry one name each (issue table D).
    for (const [researchId, directiveId] of [
      ['upg_edict_overdrive', 'martial_overdrive'],
      ['upg_edict_silent_grid', 'silent_grid'],
      ['upg_edict_scorched', 'scorched_earth'],
    ]) {
      assert.equal(lore.research[researchId].name, lore.directives[directiveId].name, `${fac} ${researchId} name`);
      assert.equal(lore.research[researchId].short, lore.directives[directiveId].short, `${fac} ${researchId} short`);
      assert.equal(getDirectiveText(directiveId, fac), lore.directives[directiveId]);
    }
    // 4 yard tiers, 3 vet ranks, 4 sidebar tabs, callsigns, era headers
    const tierNames = [1, 2, 3, 4].map((t) => getYardTierName(t, fac));
    assert.equal(new Set(tierNames).size, 4, `Yard tiers for ${fac} must be unique`);
    const vetNames = [0, 1, 2].map((r) => getVetRankName(r, fac));
    assert.equal(new Set(vetNames).size, 3, `Vet ranks for ${fac} must be unique`);
    const tabNames = ['structures', 'droids', 'vehicles', 'research'].map((t) => getUiTabLabel(t, fac));
    assert.equal(new Set(tabNames).size, 4, `Sidebar tabs for ${fac} must be unique`);
    assert.ok(getUiCategoryLabel('droids', 'combat', fac).length > 0);
    assert.equal(getTechTreeEraHeaders(fac).length, 7);

    // Unified callsigns between HoloComms and LocalAi
    const expectedCallsign = getFactionCallsign(fac);
    assert.equal(FACTION_HOLO_PROFILES[fac].callsign, expectedCallsign);
    assert.equal(FACTION_AI_PERSONAS[fac].callsign, expectedCallsign);

    // Starshield constraint preserved across all 5 factions
    assert.ok(getDefDesc(BUILDINGS.launchpad, fac).includes('Starshield'), `${fac} launchpad must preserve Starshield`);
    assert.ok(
      getDefName(RESEARCH.upg_sat_optics, fac).includes('Starshield') &&
        getDefDesc(RESEARCH.upg_sat_optics, fac).includes('Starshield'),
      `${fac} upg_sat_optics must preserve Starshield`
    );
  }

  // Distinct faction identity checks (no cross-faction collapse)
  assert.equal(new Set(PLAYABLE_FACTIONS.map((f) => getDefName(UNITS.droid, f))).size, 5);
  assert.equal(new Set(PLAYABLE_FACTIONS.map((f) => getDefName(UNITS.tank, f))).size, 5);
  assert.equal(new Set(PLAYABLE_FACTIONS.map((f) => getDefName(BUILDINGS.yard, f))).size, 5);
  assert.equal(new Set(PLAYABLE_FACTIONS.map((f) => getUiTabLabel('structures', f))).size, 5);

  // Cybertruck constraint preserved for Ironbloom
  assert.equal(getDefName(UNITS.scout, 'ironbloom'), 'Cybertruck');
  assert.equal(getDefShort(UNITS.scout, 'ironbloom'), 'CYBERTRUCK');

  // DOCTRINES (strategySystem) and DIRECTIVES are the only tables: the wave-2 copies are gone.
  assert.equal(Object.keys(DOCTRINES).length, 10);
});

test('Tech tree unlock chips come from the definitions: every chip lists its node as a prerequisite (#125)', async () => {
  const { TECH_TREE_LAYOUT, getTechTreeUnlocks } = await import('../src/ui/dialogs.js');
  const nodeIds = new Set(TECH_TREE_LAYOUT.map((n) => n.id));
  const unlocks = getTechTreeUnlocks(nodeIds);
  const seen = new Set();
  for (const [nodeId, chips] of unlocks) {
    assert.ok(nodeIds.has(nodeId), `${nodeId} is a tree node`);
    for (const chip of chips) {
      const def = chip.kind === 'unit' ? UNITS[chip.id] : BUILDINGS[chip.id];
      assert.ok(def, `${chip.id} has a definition`);
      assert.ok(def.prereq.includes(nodeId), `${chip.id} lists ${nodeId} as a prerequisite`);
      assert.equal(chip.needsMore, def.prereq.length > 1, `${chip.id} needsMore`);
      assert.ok(!nodeIds.has(chip.id), `${chip.id} is not also a node`);
      assert.ok(!seen.has(chip.id), `${chip.id} appears once`);
      seen.add(chip.id);
    }
  }
  const ids = (node) => (unlocks.get(node) || []).map((c) => c.id).sort();
  // The yard unlocks none of geotap / relay_pylon / sleeper; they sit under refinery, power and radar.
  assert.deepEqual(ids('yard'), ['wallgate']);
  assert.deepEqual(ids('refinery'), ['geotap']);
  assert.deepEqual(ids('power'), ['relay_pylon']);
  assert.ok(ids('radar').includes('sleeper'));
  assert.deepEqual(ids('droidbay'), ['droid', 'rocket']);
  assert.deepEqual(ids('helipad'), ['gunship']);
  // Every unit is reachable from some node.
  for (const id of Object.keys(UNITS)) assert.ok(seen.has(id), `${id} has a chip`);
});

test('Issue #125: FACTION_LORE matches the approved name tables A to E cell by cell', () => {
  const approved = JSON.parse(
    fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'factionLoreIssue125.json'), 'utf8')
  );
  const diffs = [];
  const cmp = (where, got, want) => {
    if (got !== want) diffs.push(`${where}: ${JSON.stringify(got)} (approved ${JSON.stringify(want)})`);
  };
  let cells = 0;
  for (const fac of PLAYABLE_FACTIONS) {
    const want = approved[fac];
    const lore = FACTION_LORE[fac];
    for (const table of ['units', 'buildings', 'powers', 'research', 'directives']) {
      for (const [id, entry] of Object.entries(want[table])) {
        cmp(`${fac} ${table}.${id}.name`, lore[table][id]?.name, entry.name);
        cmp(`${fac} ${table}.${id}.short`, lore[table][id]?.short, entry.short);
        cells += 2;
      }
    }
    for (const [tier, name] of Object.entries(want.yardTiers)) {
      cmp(`${fac} yardTiers.${tier}`, lore.yardTiers[tier], name);
      cells += 1;
    }
    want.veterancy.forEach((name, i) => cmp(`${fac} veterancy.${i}`, lore.veterancy[i], name));
    ['structures', 'droids', 'vehicles', 'research'].forEach((tab, i) =>
      cmp(`${fac} uiTabs.${tab}`, lore.uiTabs[tab], want.uiTabs[i])
    );
    cmp(`${fac} callsign`, lore.callsign, want.callsign);
    cells += 3 + 4 + 1;
  }
  assert.equal(cells, 5 * (2 * (18 + 27 + 3 + 14 + 3) + 4 + 8));
  assert.deepEqual(diffs, []);
});

test('Issue #125: doctrines and edicts have one table each; the HUD reads edict names from FACTION_LORE', async () => {
  const config = await import('../src/game/config.js');
  const wave2 = await import('../src/game/wave2Factions.js');
  for (const name of ['WAVE2_DOCTRINES', 'WAVE2_DOCTRINE_ORDER', 'WAVE2_DIRECTIVES', 'WAVE2_DIRECTIVE_ORDER']) {
    assert.ok(!(name in config), `config.ts no longer exports ${name}`);
    assert.ok(!(name in wave2), `wave2Factions.ts no longer exports ${name}`);
  }
  const hudV2Src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'ui', 'hudV2.ts'), 'utf8');
  const metaBlock = hudV2Src.slice(
    hudV2Src.indexOf('const DIRECTIVES_META'),
    hudV2Src.indexOf('const DOCTRINE_BRANCHES')
  );
  for (const generic of ['Martial Overdrive', 'Silent Grid', 'Scorched Earth', "short: '", "label: '"]) {
    assert.ok(!metaBlock.includes(generic), `DIRECTIVES_META carries no edict name (${generic})`);
  }
});

test('Issue #125: the population-cap alert and popup name the team yard', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].faction = 'chitin';
  sim._simInitialized = true;
  sim.canQueueProduction = () => false;
  sim.hasPrereqs = () => true;
  sim.getPopUsage = () => ({ used: 32, queued: 0, cap: 32 });
  sim.alerts.length = 0;
  assert.equal(sim.queueProduction(0, 'unit', 'droid'), false);
  assert.ok(
    sim.alerts.some((a) => a.type === 'popcap' && a.message === 'Population Cap reached — Upgrade Brood Nexus!'),
    'pop-cap alert names the Chitin yard'
  );
  assert.ok(sim.popups.some((p) => p.text === 'POP CAP — UPGRADE BROOD HUB!'));
});

test('Issue #125: no generic yard, silo, harvester or superweapon text is left in the in-match HUD sources', () => {
  const read = (...p) => fs.readFileSync(path.join(import.meta.dirname, '..', ...p), 'utf8');
  const main = read('src', 'main.ts');
  for (const generic of ['HARVESTER UNDER ATTACK', 'SILOS NEEDED', 'SUPERWEAPON READY']) {
    assert.ok(!main.includes(generic), `main.ts toasts do not hardcode ${generic}`);
  }
  assert.match(main, /THEMED_ANNOUNCE_TOASTS/);
  const holo = read('src', 'ui', 'holoComms.ts');
  for (const generic of [
    'YARD INTEGRITY CRITICAL',
    'DEFEND CONSTRUCTION YARD',
    'Escort carrier to Construction Yard',
  ]) {
    assert.ok(!holo.includes(generic), `holoComms.ts does not hardcode ${generic}`);
  }
  assert.ok(!read('src', 'game', 'input.ts').includes('Construction Yard cannot be sold'));
  assert.ok(!read('src', 'ui', 'hud.ts').includes('via Construction Yard Tiers'));
  assert.ok(!read('index.html').includes('EMP / Sat-Scan / Catalyst</dd>'));
});

test('Issue #125: veterancy, leviathan aura and Aegis shield chips use the owner faction names', async () => {
  const { HudV2 } = await import('../src/ui/hudV2.js');
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const tank = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z + 8);

  // Veterancy chip: the faction's rank name, never "undefined".
  tank.vetRank = 2;
  for (const [fac, rank] of [
    ['ironbloom', 'Forge-Elite'],
    ['chitin', 'Alpha-Brood'],
    ['aurelia', 'Executive'],
  ]) {
    sim.teams[0].faction = fac;
    const labels = getEntityInspectorData(sim, tank).buffs.map((m) => m.label);
    assert.ok(
      labels.some((l) => l.startsWith(`${rank} (+`)),
      `${fac} vet chip: ${labels.join(' | ')}`
    );
    assert.ok(!labels.some((l) => l.includes('undefined')), `${fac} has no undefined chip`);
  }
  tank.vetRank = 1;
  sim.teams[0].faction = 'rustborn';
  assert.ok(getEntityInspectorData(sim, tank).buffs.some((m) => m.label.startsWith('Road-Dog (+')));

  // Leviathan aura chip: the short name in title case.
  sim.strategy.getLeviathanAura = () => ({ damageMult: 1.15, armorMult: 1.15 });
  for (const [fac, aura] of [
    ['ironbloom', 'Ironclad Aura'],
    ['glassbone', 'Apex-Arc Aura'],
    ['chitin', 'Hive-Titan Aura'],
    ['aurelia', 'Sovereign Aura'],
    ['rustborn', 'War-Rig Aura'],
  ]) {
    sim.teams[0].faction = fac;
    const labels = getEntityInspectorData(sim, tank).buffs.map((m) => m.label);
    assert.ok(labels.includes(`${aura} (+15% DMG & Armor)`), `${fac} aura chip: ${labels.join(' | ')}`);
  }

  // Aegis shield badge: named from the building owner's faction, not the viewer's.
  sim.teams[0].faction = 'ironbloom';
  sim.teams[1].faction = 'chitin';
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  enemyYard.maxShieldHp = 400;
  enemyYard.shieldHp = 250;
  const hud2 = new HudV2({});
  const extras = hud2.getStrategyInspectorExtras(sim, { selectedIds: [enemyYard.id] });
  const shield = extras.badges.find((b) => b.id === 'aegis-shield');
  assert.ok(shield, 'shield badge shown');
  assert.equal(shield.title, 'Spore-Canopy Membrane Shield Pool');
});

test('Issue #125: the scrap-field how-to text names the viewer faction kit', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const scrapObj = getInspectableMapObjects(sim, 0, { includeHidden: true }).find((o) => o.kind === 'scrap_field');
  assert.ok(scrapObj, 'map has a scrap field');
  sim.teams[0].faction = 'glassbone';
  const desc = describeMapObject(sim, scrapObj, 0);
  assert.equal(
    desc.howToUse,
    'Build a Molecular Reclaimer (spawns 1 free Lattice Reclaimer) or train more at the Gull-Wing Hangar and right-click this scrap field.'
  );
  assert.equal(
    desc.benefit,
    'Each Lattice Reclaimer hauls up to 32 Alloy per trip back to your nearest Molecular Reclaimer (or Stealth Arcology fallback).'
  );
});

test('Issue #123 Phase 1: MinimapController ignoreFog bypasses shroud and ObserverHud renders 2P-6P telemetry cleanly', () => {
  const ops = [];
  const makeMockCtx = () => ({
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    setTransform() {},
    clearRect() {},
    createImageData(w, h) {
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    },
    putImageData() {},
    drawImage() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    closePath() {},
    fillRect(x, y, w, h) {
      ops.push({ kind: 'fillRect', fill: this.fillStyle, x, y, w, h });
    },
    strokeRect() {},
    fill() {
      ops.push({ kind: 'fill', fill: this.fillStyle });
    },
    stroke() {},
    save() {},
    restore() {},
    setLineDash() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
  });

  const makeMockCanvas = () => {
    const c = makeMockCtx();
    return {
      width: 456,
      height: 456,
      getContext() {
        return c;
      },
      addEventListener() {},
    };
  };

  const prevDoc = globalThis.document;
  const makeDomEl = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, force) =>
          force === undefined
            ? classes.has(c)
              ? classes.delete(c)
              : classes.add(c)
            : force
              ? classes.add(c)
              : classes.delete(c),
        contains: (c) => classes.has(c),
      },
      style: { setProperty() {} },
      dataset: {},
      children: [],
      hidden: false,
      innerHTML: '',
      textContent: '',
      value: '',
      append(...nodes) {
        for (const n of nodes) if (n) this.children.push(n);
      },
      appendChild(n) {
        this.children.push(n);
        return n;
      },
      replaceChildren() {
        this.children.length = 0;
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      addEventListener() {},
      querySelectorAll() {
        return [];
      },
      getContext: () => makeMockCtx(),
    };
    return el;
  };
  globalThis.document = {
    body: { classList: makeDomEl('body').classList },
    createElement: (tag) => (tag === 'canvas' ? makeMockCanvas() : makeDomEl(tag)),
    getElementById: () => null,
  };

  try {
    const mini = new MinimapController(makeMockCanvas());
    const shroud = new Uint8Array(144 * 144); // all 0 = completely unexplored for team 0
    const mockSim = {
      localTeam: 0,
      tick: 20,
      time: 1.0,
      fog: { version: 1, grid: shroud },
      teams: [
        {
          id: 0,
          name: 'Alpha',
          faction: 'ironbloom',
          allianceTeam: 1,
          colorIndex: 0,
          credits: 1200,
          alloy: 150,
          powerProduced: 80,
          powerConsumed: 40,
          queues: {},
        },
        {
          id: 1,
          name: 'Beta',
          faction: 'glassbone',
          allianceTeam: 2,
          colorIndex: 1,
          credits: 950,
          alloy: 80,
          powerProduced: 60,
          powerConsumed: 30,
          queues: {},
        },
        {
          id: 2,
          name: 'Gamma',
          faction: 'chitin',
          allianceTeam: 3,
          colorIndex: 2,
          credits: 800,
          alloy: 40,
          powerProduced: 50,
          powerConsumed: 60,
          lowPower: true,
          queues: {},
        },
      ],
      stats: [
        { earned: 1200, alloyEarned: 150, kills: 3, unitsLost: 1 },
        { earned: 950, alloyEarned: 80, kills: 1, unitsLost: 2 },
        { earned: 800, alloyEarned: 40, kills: 0, unitsLost: 4 },
      ],
      buildings: [
        { id: 1, type: 'yard', team: 0, tx: 10, tz: 10, w: 4, h: 4, hp: 2000, yardTier: 2 },
        { id: 2, type: 'yard', team: 1, tx: 120, tz: 120, w: 4, h: 4, hp: 2000, yardTier: 1 },
      ],
      units: [
        { id: 10, type: 'tank', team: 1, x: 480, z: 480, hp: 300 },
        { id: 11, type: 'harvester', team: 2, x: 240, z: 240, hp: 400 },
      ],
      salvageNodes: [],
      scrapFields: [],
      alertPings: [],
      getPopCap: () => 56,
      getPopUsage: (t) => ({ used: t === 0 ? 12 : 8, queued: 0, cap: 56, maxCap: 120 }),
    };

    // Masked by fog: enemy tank (team 1) and enemy yard (team 1) in unexplored zone are skipped
    ops.length = 0;
    mini.render(mockSim, null, 1.0, { ignoreFog: false, povTeam: 0 });
    const maskedDraws = ops.length;

    // Observer mode ignoreFog: true reveals all buildings and units across the map
    ops.length = 0;
    mini.render(mockSim, null, 1.0, { ignoreFog: true, povTeam: -1 });
    const observerDraws = ops.length;
    assert.ok(observerDraws > maskedDraws, 'ignoreFog: true must draw unexplored enemy buildings & units');

    // Pure snapshot helper covers all 3 teams cleanly
    const snaps = computeObserverSnapshot(mockSim);
    assert.equal(snaps.length, 3);
    assert.equal(snaps[0].name, 'Alpha');
    assert.equal(snaps[0].yardTier, 2);
    assert.equal(snaps[2].lowPower, true);
    assert.equal(snaps[2].harvesters, 1);

    // ObserverHud DOM renders scoreboard cards & switches caster tabs cleanly
    const root = makeDomEl('div');
    const briefing = makeDomEl('div');
    const obsHud = new ObserverHud(root, briefing);
    obsHud.enter('replay', 'observer');
    obsHud.update(mockSim, {
      playing: true,
      paused: false,
      ended: false,
      speed: 2,
      currentTick: 20,
      totalTicks: 200,
      elapsedSec: 1,
      totalSec: 10,
    });
    const scoreboard = root.children[0];
    assert.equal(scoreboard.children.length, 3, 'Scoreboard bar must render all 3 player cards');
    obsHud.setCasterTab('production');
    obsHud.setCasterTab('army');
    obsHud.setCasterTab('graphs');
    assert.equal(obsHud.activeTab, 'graphs');
    obsHud.exit();
    assert.equal(root.hidden, true);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Minimap draws no place-name text: the #99 labels were removed by owner decision', async () => {
  const minimapModule = await import('../src/ui/minimap.js');
  for (const name of ['collectExploredPlaceLabels', 'fitMinimapLabelText']) {
    assert.equal(minimapModule[name], undefined, `minimap exports no ${name}`);
  }
  assert.equal(typeof MinimapController.prototype._drawPlaceLabels, 'undefined');

  // A context that records every text draw; every other call is a no-op.
  const texts = [];
  const makeCtx = () =>
    new Proxy(
      {},
      {
        get(target, prop) {
          if (prop in target) return target[prop];
          if (prop === 'fillText' || prop === 'strokeText') return (t) => texts.push(String(t));
          if (prop === 'createImageData')
            return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
          if (prop === 'getImageData')
            return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
          if (prop === 'createRadialGradient' || prop === 'createLinearGradient') return () => ({ addColorStop() {} });
          if (prop === 'measureText') return (t) => ({ width: String(t).length * 4 });
          return () => {};
        },
        set(target, prop, value) {
          target[prop] = value;
          return true;
        },
      }
    );
  const makeCanvas = () => {
    const ctx = makeCtx();
    return { width: 456, height: 456, getContext: () => ctx, addEventListener() {} };
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: () => makeCanvas(), getElementById: () => null, body: null };
  try {
    const mini = new MinimapController(makeCanvas());
    const names = ['Meridian Staging', 'Ochre Lock', 'Amber Rift', 'Bypass 17', 'Drift Gate'];
    const sim = {
      localTeam: 0,
      tick: 20,
      time: 1,
      teams: [{ id: 0, faction: 'ironbloom', colorIndex: 0, allianceTeam: 1, queues: {} }],
      buildings: [],
      units: [],
      map: {
        id: 'labels_removed',
        size: 144,
        spawns: [{ tx: 20, tz: 20 }],
        worldGraph: {
          places: [
            { id: 0, kind: 'base', name: names[0], tx: 20, tz: 20 },
            { id: 1, kind: 'scene', name: names[1], tx: 70, tz: 30 },
            { id: 2, kind: 'district', name: names[2], tx: 40, tz: 100 },
            { id: 3, kind: 'junction', name: names[3], tx: 100, tz: 100 },
            { id: 4, kind: 'portal', name: names[4], tx: 130, tz: 70 },
          ],
          links: [],
        },
        urbanDistricts: [{ id: 'd0', label: names[2], cx: 40, cz: 100, radius: 10 }],
        sceneSites: [{ id: 's0', kitId: 'tier3_place', name: names[1], tx: 70, tz: 30, tier: 'hero' }],
      },
    };
    // The whole map explored (observer view) and the local team's fog: no place name is drawn.
    mini.render(sim, null, 1, { ignoreFog: true, povTeam: -1 });
    sim.fog = { version: 1, grid: new Uint8Array(144 * 144).fill(1) };
    mini.render(sim, null, 1, { ignoreFog: false });
    for (const name of names) {
      assert.equal(
        texts.some((t) => t.includes(name)),
        false,
        `the minimap must not draw "${name}"`
      );
    }
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Lobby roster renders peer callsigns as text, never as markup (#123)', async () => {
  const { DialogsController, fillLobbySlotIdentity } = await import('../src/ui/dialogs.js');
  const created = [];
  const makeEl = (tag) => {
    const el = {
      tagName: String(tag).toUpperCase(),
      className: '',
      title: '',
      value: '',
      selected: false,
      dataset: {},
      children: [],
      style: { setProperty() {}, background: '' },
      textContent: '',
      _html: '',
      get innerHTML() {
        return this._html;
      },
      set innerHTML(v) {
        this._html = String(v);
      },
      append(...nodes) {
        for (const n of nodes) this.children.push(typeof n === 'string' ? { textContent: n } : n);
      },
      appendChild(n) {
        this.children.push(n);
        return n;
      },
      replaceChildren(...nodes) {
        this.children.length = 0;
        this.append(...nodes);
      },
      setAttribute() {},
      addEventListener() {},
    };
    created.push(el);
    return el;
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: makeEl };
  try {
    const callsign = '<b>x</b><i>y</i>';
    const cell = makeEl('div');
    fillLobbySlotIdentity(cell, 0, { primaryHex: '#fff', glowHex: '#fff', name: 'Cyan' }, callsign, 'CONNECTED');
    assert.equal(cell.innerHTML, '');
    const titleEl = created.find((e) => e.className === 'lobby-slot-title');
    assert.equal(titleEl.textContent, callsign);

    created.length = 0;
    const roster = makeEl('div');
    const fake = {
      lobbyRosterList: roster,
      lobbyRosterCount: null,
      lobbyTeamPresets: null,
      mpState: {
        role: 'guest',
        localTeam: 1,
        isSpectatorHost: false,
        slots: [
          { type: 'human', name: callsign, faction: 'ironbloom', allianceTeam: 1, colorIndex: 0, ready: true },
          { type: 'human', name: 'Guest', faction: 'glassbone', allianceTeam: 2, colorIndex: 1, ready: false },
        ],
      },
      _getAllianceModeLabel: () => '1v1',
      _renderTeamPresets() {},
      onMultiplayerMySlotChange() {},
      onMultiplayerHostSlotChange() {},
      onFactionPreview() {},
      onUiClick() {},
    };
    DialogsController.prototype._renderMultiplayerRoster.call(fake);
    const titles = created.filter((e) => e.className === 'lobby-slot-title').map((e) => e.textContent);
    assert.deepEqual(titles, [callsign, 'Guest (YOU)']);
    for (const el of created) {
      assert.ok(!el.innerHTML.includes('<b>'), `no element may parse the callsign as markup (${el.className})`);
    }
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Replay publish panels hide with the hidden attribute: no inline display, and the stylesheet lets [hidden] win (#123)', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const css = fs.readFileSync(path.resolve('styles/hud/observer.css'), 'utf8');
  for (const id of ['endgame-publish-panel', 'endgame-publish-result', 'saves-publish-panel', 'saves-publish-result']) {
    const tag = html.match(new RegExp(`<div[^>]*id="${id}"[^>]*>`));
    assert.ok(tag, `${id} exists`);
    assert.match(tag[0], /\shidden[\s>]/, `${id} starts hidden`);
    assert.doesNotMatch(tag[0], /style=/, `${id} carries no inline layout that would override hidden`);
  }
  assert.match(css, /\.replay-publish-panel\[hidden\],\s*\.replay-publish-result\[hidden\]\s*\{\s*display:\s*none;/);
  assert.match(fs.readFileSync(path.resolve('styles/hud.css'), 'utf8'), /@import '\.\/hud\/observer\.css';/);
});

test('Observer HUD parts that set their own display still hide with the hidden attribute (#123)', () => {
  const css = fs.readFileSync(path.resolve('styles/hud/observer.css'), 'utf8');
  const src = fs.readFileSync(path.resolve('src/ui/observerHud.ts'), 'utf8');
  // One rule makes [hidden] win for every element under the HUD root.
  assert.match(css, /\.observer-hud-root \[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  // The two parts the review named set display: flex and are toggled with hidden.
  for (const cls of ['obs-live-pill', 'obs-divergence-banner']) {
    const rule = css.match(new RegExp(`\\.${cls}\\s*\\{([^}]*)\\}`));
    assert.ok(rule, `${cls} has a rule`);
    assert.match(rule[1], /display:\s*(inline-)?flex/, `${cls} sets its own display`);
    assert.ok(src.includes(`className = '${cls}'`), `${cls} is built by the observer HUD`);
  }
  assert.match(src, /this\._livePillEl\.hidden = /);
  assert.match(src, /this\._divergenceEl\.hidden = /);
  assert.match(src, /getElementById\('observer-hud-root'\)/, 'the HUD builds under #observer-hud-root');
  assert.match(
    fs.readFileSync(path.resolve('index.html'), 'utf8'),
    /id="observer-hud-root"[^>]*class="[^"]*observer-hud-root/
  );
});

test('The invite link opens the room from the app root, even after a shared replay rewrote the address (#123)', async () => {
  const { buildRoomInviteUrl } = await import('../src/ui/dialogs.js');
  const root = 'https://malfuture.com/';
  assert.equal(buildRoomInviteUrl('ABCD', root, 'https://malfuture.com/r/xyz123'), 'https://malfuture.com/?room=ABCD');
  assert.equal(
    buildRoomInviteUrl('ABCD', root, 'https://malfuture.com/?replay=xyz123#t=5'),
    'https://malfuture.com/?room=ABCD',
    'no replay query or hash carries over'
  );
  assert.equal(
    buildRoomInviteUrl('WXYZ', 'https://example.test/game/', 'https://example.test/r/abc'),
    'https://example.test/game/?room=WXYZ',
    'an app served under a sub-path keeps it'
  );
  assert.equal(
    buildRoomInviteUrl('ABCD', null, 'https://malfuture.com/r/xyz123'),
    'https://malfuture.com/?room=ABCD',
    'with no captured root, the site root'
  );
  const src = fs.readFileSync(path.resolve('src/ui/dialogs.ts'), 'utf8');
  assert.match(src, /buildRoomInviteUrl\(this\.mpState\.roomCode, getAssetRoot\(\), window\.location\.href\)/);
  assert.doesNotMatch(src, /location\.pathname\}\?room=/);
});

test('Observer mode hides the player HUD by real ids and keeps the minimap and system buttons (#123)', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const stylesDir = path.resolve('styles');
  const cssFiles = fs
    .readdirSync(stylesDir, { recursive: true })
    .filter((f) => String(f).endsWith('.css'))
    .map((f) => path.join(stylesDir, String(f)));
  const hudSrc = ['src/ui', 'src/main.ts']
    .flatMap((p) => {
      const abs = path.resolve(p);
      if (!fs.statSync(abs).isDirectory()) return [abs];
      return fs
        .readdirSync(abs, { recursive: true })
        .filter((f) => String(f).endsWith('.ts'))
        .map((f) => path.join(abs, String(f)));
    })
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  // Every id a body.observer-mode rule names exists in the page or is created by HUD code.
  const observerSelectors = [];
  for (const file of cssFiles) {
    const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{/g)) {
      for (const sel of m[1].split(',')) {
        if (sel.includes('body.observer-mode')) observerSelectors.push(sel.trim());
      }
    }
  }
  assert.ok(observerSelectors.length > 10, 'observer rules are found');
  const ids = new Set(observerSelectors.flatMap((sel) => [...sel.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1])));
  for (const id of ids) {
    const inPage = html.includes(`id="${id}"`);
    const inCode = new RegExp(`\\.id = ['"]${id}['"]|id="${id}"`).test(hudSrc);
    assert.ok(inPage || inCode, `#${id} named by an observer rule exists`);
  }

  // Every top-level HUD container is classified, so a new one cannot slip into the viewer's screen.
  const app = html.slice(html.indexOf('<div id="app">'), html.indexOf('<dialog id="skirmish-dialog"'));
  const topIds = [...app.matchAll(/^ {4}<[a-z]+\b[^>]*\bid="([^"]+)"/gm)].map((m) => m[1]);
  const hiddenWhole = ['hud-status-chips', 'hud-intel-column'];
  const trimmed = ['tactical-strip', 'command-sidebar', 'bottom-left-stack', 'top-left-hud'];
  const sharedWithViewers = [
    'game-canvas',
    'ui-overlay',
    'virtual-cursor-overlay',
    'holo-comms-panel',
    'cataclysm-cinematic-overlay',
    'defeat-signal-loss-overlay',
    'music-jukebox-popover',
    'placement-validity-tag',
    'build-info-card',
    'observer-hud-root',
    'replay-briefing-overlay',
  ];
  assert.deepEqual(
    [...topIds].sort(),
    [...hiddenWhole, ...trimmed, ...sharedWithViewers].sort(),
    'each top-level HUD container is hidden, trimmed or shared with viewers'
  );

  // The player-only parts sit in one display: none rule.
  const observerCss = fs.readFileSync(path.resolve('styles/hud/observer.css'), 'utf8');
  const hideRule = observerCss.match(
    /((?:body\.observer-mode [^,{]+,\s*)+body\.observer-mode [^,{]+)\{\s*display:\s*none !important;/
  );
  assert.ok(hideRule, 'one rule hides the player-only parts');
  const hidden = hideRule[1].split(',').map((s) => s.trim().replace(/^body\.observer-mode /, ''));
  for (const sel of [
    ...hiddenWhole.map((id) => `#${id}`),
    '#tactical-dock',
    '#powers-bar',
    '#command-sidebar > .build-tabs',
    '#btn-tech',
    '#production-grid',
    '#command-sidebar .sidebar-footer',
    '#tactical-strip > :not(#hud-system-bar)',
    '#replay-playback-bar',
    '#btn-surrender',
    '#inspector-actions',
  ]) {
    assert.ok(hidden.includes(sel), `observer mode hides ${sel}`);
  }
  // The squad tabs and the powers live in the hidden dock; the build rail parts live in the sidebar.
  const dock = html.slice(html.indexOf('id="tactical-dock"'), html.indexOf('id="placement-validity-tag"'));
  for (const id of ['hudv2-squad-tabs', 'quick-select-bar', 'powers-bar']) {
    assert.ok(dock.includes(`id="${id}"`), `#${id} sits in the tactical dock`);
  }
  const sidebar = html.slice(html.indexOf('<aside id="command-sidebar"'), html.indexOf('id="observer-hud-root"'));
  const shell = sidebar.slice(sidebar.indexOf('class="sidebar-shell'));
  const shellChildren = [...shell.matchAll(/^ {8}<[a-z]+\b([^>]*)>/gm)].map((m) => m[1]);
  assert.equal(shellChildren.length, 4, 'the sidebar shell holds the minimap, tech button, cards and footer');
  for (const attrs of shellChildren) {
    const kept = /class="minimap-frame"/.test(attrs);
    const covered = /id="btn-tech"|id="production-grid"|class="sidebar-footer"/.test(attrs);
    assert.ok(kept !== covered, `sidebar part ${attrs.trim()} is either the minimap or hidden`);
  }
  // The minimap and the system buttons stay: their containers are trimmed, never hidden whole.
  assert.ok(sidebar.includes('id="minimap-canvas"'));
  assert.ok(
    html
      .slice(html.indexOf('id="tactical-strip"'), html.indexOf('id="music-jukebox-popover"'))
      .includes('id="hud-system-bar"')
  );
  for (const keep of ['#command-sidebar', '#tactical-strip', '#hud-system-bar', '#minimap-canvas', '.minimap-frame']) {
    assert.ok(!hidden.includes(keep), `${keep} stays on screen for viewers`);
  }
  // The minimap sits bottom-left, clear of the replay bar that starts at x = 264.
  const sidebarRule = observerCss.match(/body\.observer-mode #command-sidebar \{([^}]*)\}/);
  assert.ok(sidebarRule);
  const left = Number(sidebarRule[1].match(/left:\s*(\d+)px/)[1]);
  const width = Number(sidebarRule[1].match(/width:\s*(\d+)px/)[1]);
  assert.ok(left + width <= 252, 'the minimap ends left of the replay bar');
  assert.match(observerCss, /\.obs-bottom-bar \{[^}]*left: 264px;/);
  // On narrow screens the minimap gives way to the replay bar.
  assert.match(
    observerCss,
    /@media \(max-width: 960px\) \{[\s\S]*body\.observer-mode #command-sidebar \{\s*display: none;/
  );
});

test('The phone gate stands aside while the spectate bypass is active (#123)', () => {
  const gateQuery = '@media (max-width: 960px), (pointer: coarse) and (max-height: 540px)';
  const blockOf = (css) => {
    const start = css.indexOf(gateQuery);
    assert.ok(start >= 0, 'the gate media block exists');
    let depth = 0;
    let i = css.indexOf('{', start);
    const open = i;
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && --depth === 0) break;
    }
    return css.slice(open + 1, i);
  };
  const rulesOf = (block) =>
    [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selectors: m[1].split(',').map((s) => s.trim()),
      body: m[2],
    }));
  const gateTargets = /(^|\s)(html|body|#app|dialog\.comic-dialog|\.mobile-gate|#boot-splash)\b/;
  for (const file of ['styles/hud/responsive.css', 'styles/loading.css']) {
    const rules = rulesOf(blockOf(fs.readFileSync(path.resolve(file), 'utf8')));
    let checked = 0;
    for (const rule of rules) {
      for (const sel of rule.selectors) {
        if (!gateTargets.test(sel)) continue;
        checked++;
        assert.match(sel, /^html:not\(\.spectate-bypass\)/, `${file}: "${sel}" holds only without the bypass`);
      }
    }
    assert.ok(checked > 0, `${file} has gate rules`);
  }
  const responsive = blockOf(fs.readFileSync(path.resolve('styles/hud/responsive.css'), 'utf8'));
  assert.match(responsive, /html:not\(\.spectate-bypass\) #app,[\s\S]*?display: none !important;/);

  const main = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  const sync = main.slice(main.indexOf('const syncGateState = '));
  assert.match(
    sync.slice(0, 400),
    /document\.documentElement\.classList\.toggle\('spectate-bypass', spectatorBypass\.active\)/,
    'the gate sync sets the bypass class from the bypass state'
  );
  // A modal opened on the way out of the bypass is closed, so the hidden dialog cannot leave the gate inert.
  const onChange = main.slice(main.indexOf('spectatorBypass.onChange = '));
  assert.match(onChange.slice(0, 1200), /if \(d\.matches\(':modal'\)\) d\.close\(\);/);
});

test('Minimap keeps the local team fog in a normal match; only an observer gets the all-map view', () => {
  const player = { localTeam: 1 };
  // A player: the POV team the observer code keeps at -1 must not reach the minimap.
  assert.deepEqual(resolveMinimapFogView(player, minimapViewOptions(false, -1, false)), {
    ignoreFog: false,
    playerTeam: 1,
  });
  assert.deepEqual(resolveMinimapFogView(player, minimapViewOptions(false, 2, false)), {
    ignoreFog: false,
    playerTeam: 1,
  });
  // An observer: -1 is the whole map; a chosen team is that team's fog.
  assert.deepEqual(resolveMinimapFogView(player, minimapViewOptions(true, -1, false)), {
    ignoreFog: true,
    playerTeam: -1,
  });
  assert.deepEqual(resolveMinimapFogView(player, minimapViewOptions(true, 2, false)), {
    ignoreFog: false,
    playerTeam: 2,
  });
  // A live spectator has no team of its own.
  assert.equal(resolveMinimapFogView({ localTeam: -1 }, minimapViewOptions(false, -1, false)).ignoreFog, true);
  // The frame loop builds the options with the helper, from the observer state.
  const main = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  const call = main.slice(main.indexOf('minimap.render('), main.indexOf('minimap.render(') + 400);
  assert.match(call, /minimapViewOptions\(isObserving\(\), povTeam, Boolean\(renderer\?\.ignoreFog\)\)/);
  assert.doesNotMatch(call, /povTeam:\s*isObserving\(\)\s*\?\s*povTeam\s*:\s*-1/);
});

/** Width and height of a WebP from its RIFF header (VP8, VP8L or VP8X chunk). */
function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1 };
  }
  throw new Error(`unknown WebP chunk ${chunk}`);
}

test('holo-comms portraits ship as 384x384 WebP and the vite copy skips the PNG sources', async () => {
  for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    const buf = fs.readFileSync(path.resolve(`assets/portraits/${fac}.webp`));
    assert.deepEqual(webpSize(buf), { w: 384, h: 384 }, `${fac}.webp is 384x384`);
    assert.ok(buf.length < 40_000, `${fac}.webp stays small (${buf.length} bytes)`);
    assert.ok(fs.existsSync(path.resolve(`assets/portraits/${fac}.png`)), `${fac}.png source stays in the repo`);
  }
  const { shouldCopyStaticAsset } = await import('../vite.config.js');
  const assetsDir = path.resolve('assets');
  const copies = (rel) => shouldCopyStaticAsset(path.join(assetsDir, ...rel.split('/')), assetsDir);
  for (const rel of [
    'portraits/ironbloom.png',
    'portraits/rustborn.png',
    'lobby-bg/lobby-bg.png',
    'lobby-bg/lobby-bg_alt1.png',
  ]) {
    assert.equal(copies(rel), false, `${rel} is source art and is not copied`);
  }
  for (const rel of [
    'og-image.png',
    'loading-bg.jpg',
    'apple-touch-icon.png',
    'portraits/ironbloom.webp',
    'lobby-bg/lobby-bg.webp',
    'posters/poster_01.png',
    'portraits',
    'lobby-bg',
    'fonts/OFL.txt',
  ]) {
    assert.equal(copies(rel), true, `${rel} is copied`);
  }
  assert.equal(copies('fonts/face.woff2'), false, 'hashed fonts still ship once');
});

test('Site markings: every claimable type has its own stencil mode, quiet paint at rest, and owner / capture layers', async () => {
  const {
    SITE_MARKING_KINDS,
    SITE_MARKING_MODE_BASE,
    SITE_MARKING_STYLES,
    emitSiteMarking,
    siteMarkingEmphasis,
    siteMarkingFocus,
    siteMarkingKindForTechLandmark,
    siteMarkingMode,
  } = await import('../src/engine/render/siteMarkings.js');

  // One distinct fxOverlay mode per kind, all inside the shader's marking range.
  const modes = SITE_MARKING_KINDS.map((k) => siteMarkingMode(k));
  assert.equal(new Set(modes).size, SITE_MARKING_KINDS.length, 'each marking kind needs its own stencil');
  assert.ok(modes.every((m) => m >= SITE_MARKING_MODE_BASE && Number.isInteger(m)));
  const frag = fs.readFileSync(path.resolve('src/engine/shaders/fxOverlay.frag'), 'utf8');
  assert.match(frag, /mode >= 17\.5/, 'fxOverlay must route modes 18+ to the marking stencils');
  assert.match(frag, /mode >= 16\.5 && mode < 17\.5/, 'mode 17 must be bounded so it does not swallow the markings');

  // Muted paint: no saturated neon (the old ring colours spread 0.68+ between channels).
  for (const kind of SITE_MARKING_KINDS) {
    const p = SITE_MARKING_STYLES[kind].paint;
    assert.ok(Math.max(...p) - Math.min(...p) <= 0.56, `${kind} paint must be muted, got ${p}`);
    assert.ok(Math.max(...p) <= 0.86, `${kind} paint must not be a bright neon`);
  }
  for (const t of ['substation', 'watch_post', 'overwatch_spire', 'nano_gantry', 'skydrop_pad', 'geo_reactor']) {
    assert.equal(siteMarkingKindForTechLandmark(t), t);
  }
  assert.equal(siteMarkingKindForTechLandmark('unknown_landmark'), 'overwatch_spire');

  const teamColor = (t) => (t === 0 ? [0.1, 0.9, 1.0] : [1.0, 0.3, 0.2]);
  const record = () => {
    const quads = [];
    const sink = (...a) =>
      quads.push({
        corners: a.slice(0, 12),
        col: a.slice(12, 15),
        emissive: a[15],
        alpha: a[16],
        mode: a[17],
        skip: a[18],
        py: a[19],
        pz: a[20],
      });
    return { quads, sink };
  };

  // Neutral, at rest: one quiet paint quad, depth-tested.
  let r = record();
  assert.equal(emitSiteMarking(r.sink, 10, 0, 10, 0, 'garrison', { owner: -1 }, teamColor), 1);
  // Readable at default zoom (the first pass at alpha 0.36 vanished on concrete), but no glow at rest.
  assert.ok(r.quads[0].alpha >= 0.6 && r.quads[0].alpha <= 0.85, 'resting paint must read without shouting');
  assert.ok(r.quads[0].emissive <= 0.35, 'resting paint must not glow');
  assert.equal(r.quads[0].skip, 0, 'markings must be depth-tested so buildings and units cover them');
  assert.equal(r.quads[0].mode, siteMarkingMode('garrison'));

  // Owned: paint + owner inlay in the owner's colour.
  r = record();
  assert.equal(emitSiteMarking(r.sink, 10, 0, 10, 0, 'substation', { owner: 0 }, teamColor), 2);
  assert.deepEqual(r.quads[1].col, [0.1, 0.9, 1.0]);
  assert.equal(Math.floor(r.quads[1].pz / 2), 1, 'second quad is the owner inlay layer');

  // Being captured by team 1: paint + capture bar in the capturer's colour with the progress.
  r = record();
  emitSiteMarking(r.sink, 10, 0, 10, 0, 'watch_post', { owner: -1, captureTeam: 1, captureProgress: 0.4 }, teamColor);
  assert.equal(r.quads.length, 2);
  assert.deepEqual(r.quads[1].col, [1.0, 0.3, 0.2]);
  assert.equal(Math.floor(r.quads[1].pz / 2), 2);
  assert.ok(Math.abs(r.quads[1].py - 0.4) < 1e-9);
  assert.ok(r.quads[0].alpha > 0.9 && r.quads[0].emissive > 0.6, 'capture in progress emphasises the paint');

  // Contested: owned by 0, being taken by 1 -> inlay (owner) + bar (capturer).
  r = record();
  emitSiteMarking(r.sink, 10, 0, 10, 0, 'waystation', { owner: 0, captureTeam: 1, captureProgress: 0.5 }, teamColor);
  assert.equal(r.quads.length, 3);

  // Emphasis only when relevant.
  assert.equal(siteMarkingEmphasis({ owner: 0 }), 0);
  assert.ok(siteMarkingEmphasis({ owner: 0, hovered: true }) > 0);
  assert.equal(siteMarkingEmphasis({ owner: 0, selected: true }), 1);
  assert.equal(
    siteMarkingEmphasis({ owner: 0, captureTeam: 0, captureProgress: 0.5 }),
    0,
    'own team topping up is not a capture'
  );
  const ui = { hoveredMapObject: { kind: 'garrison', id: 3 }, selectedMapObject: { kind: 'vault', id: 3 } };
  assert.deepEqual(siteMarkingFocus(ui, 'garrison', 3), { hovered: true, selected: false });
  assert.deepEqual(siteMarkingFocus(ui, 'vault', 3), { hovered: false, selected: true });
  assert.deepEqual(siteMarkingFocus(ui, 'garrison', 4), { hovered: false, selected: false });

  // The stencil follows the site yaw: local +X points along (cos yaw, -sin yaw).
  r = record();
  emitSiteMarking(r.sink, 0, 0, 0, Math.PI / 2, 'bridge', { owner: -1 }, teamColor);
  const [x0, , z0, x1, , z1] = r.quads[0].corners;
  assert.ok(Math.abs(x1 - x0) < 1e-6 && z1 - z0 < 0, 'uv.x must run along the rotated site axis');
});

test('Site markings: salvage relays paint the remembered owner and capture under fog, never the live state', async () => {
  const { fxPrimitivesMethods } = await import('../src/engine/render/fxPrimitives.js');
  const { siteMarkingMode } = await import('../src/engine/render/siteMarkings.js');
  const fogGrid = new Uint8Array(192 * 192);
  const fogObj = { size: 192, grid: fogGrid };
  const relay = { id: 7, tx: 20, tz: 20, x: 41, z: 41, owner: 0, captureTeam: -1, captureProgress: 0 };
  const sim = { localTeam: 0, fog: fogObj, salvageNodes: [relay], teams: [{ id: 0 }, { id: 1 }] };
  const quads = [];
  const self = {
    ignoreFog: false,
    _isBuildingExplored: (_s, tx, tz) => (fogGrid[tz * 192 + tx] ?? 0) >= FOG_EXPLORED,
    sampleTerrainHeight: () => 0,
    _getEntityTeamColors: (_s, e) => ({ primary: e.team === 0 ? [0.1, 0.9, 1.0] : [1.0, 0.3, 0.2] }),
    _pushFxQuadRaw: (...a) => quads.push({ col: a.slice(12, 15), mode: a[17], py: a[19], pz: a[20] }),
    _pushFxQuad() {},
    _pushRadarDisc() {},
    _pushRadarContactPings() {},
    _pushOrbitalLaunchAndBurnupFx() {},
    _isFriendlyTeam: () => true,
  };
  const draw = (uiState = null) => {
    quads.length = 0;
    fxPrimitivesMethods._pushTacticalMarkersFx.call(self, sim, { view: null }, uiState, 1.0);
    return quads.filter((q) => q.mode === siteMarkingMode('relay'));
  };

  assert.equal(draw().length, 0, 'an unexplored relay has no marking');

  fogGrid.fill(FOG_VISIBLE);
  syncFogMemory(sim, 0, fogObj);
  let marks = draw();
  assert.equal(marks.length, 2, 'a visible owned relay: paint + owner inlay');
  assert.deepEqual(marks[1].col, [0.1, 0.9, 1.0]);

  // Out of sight, team 1 starts taking it: nothing changes on screen.
  fogGrid.fill(FOG_EXPLORED);
  relay.captureTeam = 1;
  relay.captureProgress = 0.6;
  relay.owner = -1;
  marks = draw();
  assert.equal(marks.length, 2, 'fogged relay keeps its last-seen look');
  assert.deepEqual(marks[1].col, [0.1, 0.9, 1.0], 'fogged relay must not reveal the capture made out of sight');

  // Back in sight: the capture bar in team 1's colour appears.
  fogGrid.fill(FOG_VISIBLE);
  marks = draw({ hoveredMapObject: { kind: 'salvage_relay', id: 7 } });
  assert.equal(marks.length, 2);
  assert.deepEqual(marks[1].col, [1.0, 0.3, 0.2]);
  assert.equal(Math.floor(marks[1].pz / 2), 2, 'capture bar layer');
  assert.ok(marks[0].pz > 0, 'hovered / capturing relay paint is emphasised');
});

test('Issue #222: gunship/logistics_drone rotor pivots, wonder aerial crowns, stealth_biopark_tree, Wave 6 prop boundary, maglev_car, launchpad bounds & z-fighting offsets', async () => {
  const { Mat4 } = await import('../src/engine/math.js');
  const { entityPassMethods } = await import('../src/engine/render/entityPass.js');
  const { WAVE6_CITY_PROP_STATS, WAVE6_NON_BUILDING_PROP_TYPES } = await import('../src/assets/cityPropsWave6.js');
  const { NON_BUILDING_PROP_TYPES: ASSETS_NON_BUILDING, isCityBuildingProp: assetsIsCityBuilding } =
    await import('../src/assets/propClassification.js');

  const lib = buildCpuModels();

  // 1. gunship (rotorL/rotorR on Wave 2 aurelia/rustborn) and logistics_drone (rotor0..3) have centered nacelle pivots & counter-rotate
  for (const fac of ['aurelia', 'rustborn']) {
    const gunship = getUnitModel(lib, 'gunship', fac);
    assert.ok(gunship?.parts?.rotorL && gunship?.parts?.rotorR, `${fac} gunship must define rotorL & rotorR`);
    assert.equal(gunship.parts.rotor, undefined, `${fac} gunship must not use a single center rotor`);
    assert.deepEqual(gunship.parts.rotorL.pivot, [-0.82, 0.64, -0.04]);
    assert.deepEqual(gunship.parts.rotorR.pivot, [0.82, 0.64, -0.04]);
    for (const rKey of ['rotorL', 'rotorR']) {
      const verts = gunship.parts[rKey].mesh.vertices;
      for (let i = 0; i < verts.length; i += VERTEX_STRIDE) {
        assert.ok(Math.hypot(verts[i], verts[i + 2]) < 0.7, `${fac} gunship ${rKey} vertices must be local to pivot`);
      }
    }
  }

  const drone = lib.wave2.logistics_drone;
  assert.ok(drone?.parts, 'logistics_drone wave2 model must exist');
  assert.equal(drone.parts.rotor, undefined, 'logistics_drone must not use a single center rotor');
  for (let i = 0; i < 4; i++) {
    const rp = drone.parts[`rotor${i}`];
    assert.ok(rp, `logistics_drone must define rotor${i}`);
    assert.equal(Math.abs(rp.pivot[0]), 0.32);
    assert.equal(rp.pivot[1], 0.34);
    assert.equal(Math.abs(rp.pivot[2]), 0.26);
    const verts = rp.mesh.vertices;
    for (let j = 0; j < verts.length; j += VERTEX_STRIDE) {
      assert.ok(Math.hypot(verts[j], verts[j + 2]) < 0.3, `logistics_drone rotor${i} vertices must be local to pivot`);
    }
  }

  // EntityPass & Wave2Renderer both spin role.startsWith('rotor') with counter-rotation
  const epCtx = {
    _tmpMatA: Mat4.create(),
    _tmpMatB: Mat4.create(),
    _tmpMatC: Mat4.create(),
    _localPartMat: Mat4.create(),
    _modelMat: Mat4.create(),
  };
  const baseMat = Mat4.create();
  const itemStub = { entity: { hp: 100 }, isBuilding: false };
  const matL = Mat4.create();
  const matR = Mat4.create();
  entityPassMethods._computePartMatrix.call(
    epCtx,
    matL,
    baseMat,
    { role: 'rotorL', pivot: [-0.82, 0.64, -0.04] },
    itemStub.entity,
    false,
    0.05,
    null
  );
  entityPassMethods._computePartMatrix.call(
    epCtx,
    matR,
    baseMat,
    { role: 'rotorR', pivot: [0.82, 0.64, -0.04] },
    itemStub.entity,
    false,
    0.05,
    null
  );
  assert.ok(Math.abs(matL[12] - -0.82) < 1e-5 && Math.abs(matL[14] - -0.04) < 1e-5, 'rotorL spins around its pivot');
  assert.ok(Math.abs(matR[12] - 0.82) < 1e-5 && Math.abs(matR[14] - -0.04) < 1e-5, 'rotorR spins around its pivot');
  assert.ok(matL[2] * matR[2] < 0, 'rotorL and rotorR must counter-rotate');

  const w2Stub = Object.assign(Object.create(Wave2Renderer.prototype), {
    _tmpMatA: Mat4.create(),
    _tmpMatB: Mat4.create(),
    _tmpMatC: Mat4.create(),
    _localPartMat: Mat4.create(),
  });
  const w2L = Mat4.create();
  const w2R = Mat4.create();
  w2Stub._computePartMatrix(w2L, baseMat, { role: 'rotor0', pivot: [-0.32, 0.34, -0.26] }, itemStub, 0.05);
  w2Stub._computePartMatrix(w2R, baseMat, { role: 'rotor1', pivot: [0.32, 0.34, -0.26] }, itemStub, 0.05);
  assert.ok(Math.abs(w2L[12] - -0.32) < 1e-5 && w2L[2] * w2R[2] < 0, 'Wave2Renderer counter-rotates quad rotors');

  // 2. wonder_stage1..3 have pure aerial crown meshes (no ground slab near y=0 or 5.4x5.4 base pad) and animate crystal/beacon
  for (const wid of ['wonder_stage1', 'wonder_stage2', 'wonder_stage3']) {
    const model = lib.wave2[wid];
    assert.ok(model?.parts, `${wid} must exist`);
    let minWorldY = Infinity;
    let maxExtentXZ = 0;
    for (const part of Object.values(model.parts)) {
      const [px, py, pz] = part.pivot || [0, 0, 0];
      const verts = part.mesh.vertices;
      for (let i = 0; i < verts.length; i += VERTEX_STRIDE) {
        const wy = py + verts[i + 1];
        if (wy < minWorldY) minWorldY = wy;
        const ex = Math.max(Math.abs(px + verts[i]), Math.abs(pz + verts[i + 2]));
        if (ex > maxExtentXZ) maxExtentXZ = ex;
      }
    }
    assert.ok(minWorldY > 1.5, `${wid} must be elevated above the ground (minWorldY=${minWorldY})`);
    assert.ok(maxExtentXZ < 2.4, `${wid} must not retain a 5.4x5.4 ground slab (maxExtentXZ=${maxExtentXZ})`);
  }
  const c0 = Mat4.create();
  const c1 = Mat4.create();
  w2Stub._computePartMatrix(c0, baseMat, { role: 'crystal', pivot: [0, 3.5, 0] }, itemStub, 0.0);
  w2Stub._computePartMatrix(c1, baseMat, { role: 'crystal', pivot: [0, 3.5, 0] }, itemStub, 0.8);
  assert.notEqual(c0[13], c1[13], 'crystal part must bob smoothly in Y');
  assert.notEqual(c0[0], c1[0], 'crystal part must spin in yaw');
  const b0 = Mat4.create();
  const b1 = Mat4.create();
  w2Stub._computePartMatrix(b0, baseMat, { role: 'beacon', pivot: [0, 5.2, 0] }, itemStub, 0.0);
  w2Stub._computePartMatrix(b1, baseMat, { role: 'beacon', pivot: [0, 5.2, 0] }, itemStub, 0.4);
  assert.ok(b0[0] !== b1[0] || b0[5] !== b1[5], 'beacon part must animate scale/rotation');

  // 3. stealth_biopark_tree rendered in Wave2Renderer._collectWave2MeshItems for explored stealthParks
  let parkExplored = true;
  const collectCtx = Object.assign(Object.create(Wave2Renderer.prototype), {
    renderer: { _ambientCullBounds: null },
    models: { stealth_biopark_tree: { parts: [{ role: 'body', vao: {}, indexCount: 6 }] } },
    _sampleHeight: () => 0,
    _isVisible: () => true,
    _isExplored: () => parkExplored,
    _getTeamColors: () => ({ primary: [0.2, 0.9, 0.6], secondary: [0.1, 0.5, 0.4] }),
  });
  const parkSim = {
    localTeam: 0,
    buildings: [],
    units: [],
    hazards: { stealthParks: [{ id: 1, x: 50, z: 50, radius: 6 }] },
    bridgeCrossings: [],
    stealthNodes: [],
    wonderZones: [],
    tunnels: [],
  };
  const parkItems = collectCtx._collectWave2MeshItems(parkSim, 1.0, null, { minX: 0, maxX: 100, minZ: 0, maxZ: 100 });
  assert.ok(
    parkItems.some((it) => it.modelKey === 'stealth_biopark_tree'),
    'Explored stealthParks must collect stealth_biopark_tree mesh items'
  );
  parkExplored = false;
  assert.equal(
    collectCtx._collectWave2MeshItems(parkSim, 1.0, null, { minX: 0, maxX: 100, minZ: 0, maxZ: 100 }).length,
    0,
    'Unexplored stealthParks must stay hidden under fog'
  );

  // 4. Wave 6 props & hazardSystem import boundary
  assert.equal(WAVE6_NON_BUILDING_PROP_TYPES.size, Object.keys(WAVE6_CITY_PROP_STATS).length);
  for (const w6Type of Object.keys(WAVE6_CITY_PROP_STATS)) {
    assert.equal(ASSETS_NON_BUILDING.has(w6Type), true, `${w6Type} must be in NON_BUILDING_PROP_TYPES`);
    assert.equal(assetsIsCityBuilding(w6Type), false, `${w6Type} must not be classified as a city building prop`);
    assert.equal(isCityBuildingProp(w6Type), false);
  }
  const hazardSrc = fs.readFileSync(
    path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'game', 'hazardSystem.ts'),
    'utf8'
  );
  assert.doesNotMatch(hazardSrc, /engine\/render/, 'hazardSystem.ts must not import from engine/render/');

  // 5. maglev_car in EXPANSION_MODEL_IDS, core launchpad bounds, glassbone/railgun ring parent
  assert.ok(EXPANSION_MODEL_IDS.includes('maglev_car'));
  assert.ok(lib.expansion.maglev_car?.parts?.body, 'maglev_car expansion model must exist');
  for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    const pad = getBuildingModel(lib, 'launchpad', fac);
    assert.ok(pad.bounds && Number.isFinite(pad.bounds.maxY) && pad.bounds.maxY > 0, `${fac} launchpad needs bounds`);
  }
  const railgun = getUnitModel(lib, 'railgun', 'glassbone');
  assert.equal(railgun.parts.ring.parent, 'turret', 'glassbone railgun ring must parent to turret');
  assert.deepEqual(railgun.parts.ring.pivot, [0, 0.28, 0.38]);
});
