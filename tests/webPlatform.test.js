import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TILE_SIZE } from '../src/engine/math.js';
import { Simulation } from '../src/game/simulation.js';
import { FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import {
  WebMcpBridge,
  buildVisibleSnapshot,
  WEBMCP_TOOL_NAMES,
  WEBMCP_READONLY_TOOL_NAMES,
  WEBMCP_DEV_TOOL_NAMES,
  WEBMCP_ACTION_TOOL_NAMES,
} from '../src/net/webmcp.js';
import {
  LocalAiManager,
  SUPPORTED_AI_FACTIONS,
  AI_COPY_SLOT_LIMITS,
  BANTER_JSON_SCHEMA,
  TICKER_JSON_SCHEMA,
  DEBRIEF_JSON_SCHEMA,
  SIGNAGE_BATCH_JSON_SCHEMA,
  sanitizePlainText,
  buildDeterministicOrbitalDebrief,
  buildDeterministicSectorHeadline,
  buildDeterministicMatchSignageCopy,
} from '../src/ai/localAi.js';
import {
  NetSession,
  encodeManualToken,
  decodeManualToken,
  hasSnapSdpAttribute,
  inspectSnapNegotiation,
} from '../src/net/netSync.js';
import { P2PRoom } from '../src/net/p2p.js';
import {
  HtmlSignageAtlas,
  SIGNAGE_ATLAS_WIDTH,
  SIGNAGE_ATLAS_HEIGHT,
  getAtlasSlotUv,
  extractSignageStateFromSim,
} from '../src/engine/htmlSignageAtlas.js';
import { collectVisibleSignageQuads } from '../src/engine/render/signagePass.js';
import {
  ShaderRegistry,
  compileProgramsAsync,
  detectDisplayColorCaps,
  configureHdrDrawingBuffer,
} from '../src/engine/gl.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { COMPOSITE_FS, RT_GI_FS } from '../src/engine/shaders.js';
import { InputController, NATIVE_RTS_LOCK_KEYS } from '../src/game/input.js';
import { PerfGovernor, PERF_RELIEF_LEVELS } from '../src/engine/perfGovernor.js';
import { WakeLockManager } from '../src/engine/wakeLock.js';
import {
  supportsHintPopover,
  installSafariHintGuard,
  installAnchoredContainerQueries,
  wirePopoverAria,
  positionAnchoredFallback,
  attachFallbackTooltip,
} from '../src/ui/popoverHelpers.js';

function createEventTargetMock(extra = {}) {
  const listeners = new Map();
  const target = {
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      if (!listeners.has(type)) listeners.set(type, new Set());
      const entry = { fn, capture };
      listeners.get(type).add(entry);
      if (typeof opts === 'object' && opts?.signal) {
        opts.signal.addEventListener('abort', () => listeners.get(type)?.delete(entry));
      }
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const set = listeners.get(type);
      if (!set) return;
      for (const entry of set) {
        if (entry.fn === fn && entry.capture === capture) {
          set.delete(entry);
        }
      }
    },
    dispatchEvent(ev) {
      const set = listeners.get(ev.type);
      if (!set) return true;
      for (const entry of [...set]) {
        entry.fn(ev);
      }
      return true;
    },
  };
  return Object.defineProperties(target, Object.getOwnPropertyDescriptors(extra));
}

function createDomElementMock(
  tagName = 'div',
  { id = '', rect = { left: 100, top: 100, right: 160, bottom: 140, width: 60, height: 40 } } = {}
) {
  const attrs = new Map();
  const classes = new Set();
  const styleMap = new Map();
  const base = createEventTargetMock();
  let text = '';

  const el = {
    ...base,
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    dataset: {},
    offsetWidth: rect.width,
    offsetHeight: rect.height,
    getBoundingClientRect() {
      return { ...rect };
    },
    classList: {
      add(...names) {
        for (const n of names) classes.add(n);
      },
      remove(...names) {
        for (const n of names) classes.delete(n);
      },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return Boolean(force);
      },
      contains(name) {
        return classes.has(name);
      },
    },
    style: {
      left: '',
      top: '',
      setProperty(k, v) {
        styleMap.set(k, v);
      },
      removeProperty(k) {
        styleMap.delete(k);
      },
      getPropertyValue(k) {
        return styleMap.get(k) || '';
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    matches() {
      return false;
    },
    get textContent() {
      return text;
    },
    set textContent(v) {
      text = String(v ?? '');
    },
  };
  return el;
}

// ============================================================================
// #5 WebMcpBridge
// ============================================================================
test('WebMcpBridge registers 16 tools with AbortController teardown, consequentialHint, FoW filtering, camera/pause/surrender, capture/salvage, guest/replay guards, and Permissions-Policy', async () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 101 });
  // Graceful no-op when document.modelContext is unavailable
  const noopBridge = new WebMcpBridge({ getSim: () => sim });
  assert.equal(noopBridge.isSupported(), false);
  assert.equal(noopBridge.registerAll(), false);
  assert.equal(noopBridge.syncMatchState({ inMatch: true, modalOpen: false }), false);
  noopBridge.unregisterAll();
  noopBridge.destroy();

  // Mock document.modelContext with AbortController signal tracking
  const registered = new Map();
  const abortedSignals = [];
  const mockModelContext = {
    registerTool(tool, { signal }) {
      registered.set(tool.name, { tool, signal });
      signal.addEventListener('abort', () => {
        abortedSignals.push(tool.name);
        registered.delete(tool.name);
      });
    },
  };

  const dispatched = [];
  const cameraMoves = [];
  let pausedState = false;
  let onlineState = false;
  let replayState = false;
  let dispatchReturnValue = true;

  const bridge = new WebMcpBridge({
    modelContext: mockModelContext,
    getSim: () => sim,
    getLocalTeam: () => 0,
    setCameraFocus: (x, z, opts) => {
      cameraMoves.push({ x, z, opts });
      return true;
    },
    setPaused: (p) => {
      pausedState = Boolean(p);
      return true;
    },
    isPaused: () => pausedState,
    isOnline: () => onlineState,
    isReplay: () => replayState,
    dispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload });
      return dispatchReturnValue;
    },
  });

  assert.equal(bridge.isSupported(), true);
  assert.equal(bridge.syncMatchState({ inMatch: true, modalOpen: false }), true);
  assert.equal(bridge.isRegistered(), true);
  assert.equal(registered.size, WEBMCP_TOOL_NAMES.length);
  assert.deepEqual(bridge.getRegisteredToolNames(), [...WEBMCP_TOOL_NAMES]);

  // Verify readOnlyHint tools + 1 dev readOnlyHint tool and action tools with consequentialHint on sell_building, trigger_superweapon, surrender
  for (const name of [...WEBMCP_READONLY_TOOL_NAMES, ...WEBMCP_DEV_TOOL_NAMES]) {
    assert.equal(registered.get(name).tool.annotations?.readOnlyHint, true, `${name} must have readOnlyHint: true`);
  }
  assert.equal(WEBMCP_READONLY_TOOL_NAMES.length, 16);
  assert.equal(WEBMCP_DEV_TOOL_NAMES.length, 1);
  assert.equal(WEBMCP_ACTION_TOOL_NAMES.length, 18);

  const firstVig = sim.map.vignettes?.[0];
  if (firstVig) {
    const vtx = Math.floor((firstVig.cx ?? 0) / TILE_SIZE);
    const vtz = Math.floor((firstVig.cz ?? 0) / TILE_SIZE);
    sim.fog.revealCircle(vtx, vtz, 2);
  }
  const geoRes = JSON.parse(await registered.get('get_sector_geography').tool.execute({}));
  assert.equal(geoRes.ok, true);
  assert.ok(Array.isArray(geoRes.urbanDistricts) && geoRes.urbanDistricts.length > 0 && Array.isArray(geoRes.bridges));
  assert.ok(geoRes.urbanDistricts[0].x > 0 && geoRes.urbanDistricts[0].z > 0 && geoRes.urbanDistricts[0].radius > 0);
  assert.ok(Array.isArray(geoRes.tunnels) && Array.isArray(geoRes.edgePortals));
  assert.ok(Array.isArray(geoRes.places) && geoRes.places.length > 0 && Array.isArray(geoRes.links));
  assert.ok(Array.isArray(geoRes.crossings) && Array.isArray(geoRes.sceneSites));
  assert.ok(Array.isArray(geoRes.vignettes) && geoRes.vignettes.length > 0 && geoRes.hazards);
  assert.ok(geoRes.vignettes[0].x > 0 && geoRes.vignettes[0].z > 0);
  assert.equal(registered.get('sell_building').tool.annotations?.consequentialHint, true);
  assert.equal(registered.get('trigger_superweapon').tool.annotations?.consequentialHint, true);
  assert.equal(registered.get('surrender').tool.annotations?.consequentialHint, true);

  // Strict sim.fog zero-cheat filtering: hidden & cloaked enemies stay invisible
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(enemyYard);
  const fogHiddenTank = sim.spawnUnit(1, 'tank', enemyYard.x, enemyYard.z);
  const cloakedUnit = sim.spawnUnit(1, 'scout', 20 * TILE_SIZE, 20 * TILE_SIZE);
  cloakedUnit.cloaked = true;

  // Ensure enemyYard & fogHiddenTank are strictly in fog
  sim.fog.grid.fill(FOG_UNEXPLORED);
  const ownYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const ownTx = Math.floor(ownYard.x / TILE_SIZE);
  const ownTz = Math.floor(ownYard.z / TILE_SIZE);
  sim.fog.grid[ownTz * sim.fog.size + ownTx] = FOG_VISIBLE;

  const snapFogged = buildVisibleSnapshot(sim, 0);
  assert.equal(
    snapFogged.visibleEnemies.units.some((u) => u.id === fogHiddenTank.id),
    false
  );
  assert.equal(
    snapFogged.visibleEnemies.buildings.some((b) => b.id === enemyYard.id),
    false
  );

  const visibleEnemiesRes = JSON.parse(await registered.get('get_visible_enemies').tool.execute({}));
  assert.equal(visibleEnemiesRes.ok, true);
  assert.equal(visibleEnemiesRes.unitCount, 0);
  assert.equal(visibleEnemiesRes.buildingCount, 0);

  // Attack order & set_camera_focus against fogged enemy must be rejected
  const ownUnit = sim.units.find((u) => u.team === 0);
  const fogOrderRes = JSON.parse(
    await registered.get('issue_unit_order').tool.execute({
      unitIds: [ownUnit.id],
      order: 'attackTarget',
      targetId: fogHiddenTank.id,
    })
  );
  assert.equal(fogOrderRes.ok, false);
  assert.match(fogOrderRes.error, /Fog of War/i);

  const fogCamRes = JSON.parse(await registered.get('set_camera_focus').tool.execute({ entityId: fogHiddenTank.id }));
  assert.equal(fogCamRes.ok, false);
  assert.match(fogCamRes.error, /Fog of War/i);

  // Reveal all fog: uncloaked enemy appears, cloaked enemy remains hidden
  sim.fog.grid.fill(FOG_VISIBLE);
  const snapRevealed = buildVisibleSnapshot(sim, 0);
  assert.equal(
    snapRevealed.visibleEnemies.units.some((u) => u.id === fogHiddenTank.id),
    true
  );
  assert.equal(
    snapRevealed.visibleEnemies.units.some((u) => u.id === cloakedUnit.id),
    false
  );
  assert.equal(
    snapRevealed.visibleEnemies.buildings.some((b) => b.id === enemyYard.id),
    true
  );

  // set_camera_focus, toggle_pause, and surrender tools
  const camRes = JSON.parse(await registered.get('set_camera_focus').tool.execute({ x: 84, z: 96 }));
  assert.equal(camRes.ok, true);
  assert.equal(cameraMoves[0].x, 84);
  assert.equal(cameraMoves[0].z, 96);

  const pauseRes = JSON.parse(await registered.get('toggle_pause').tool.execute({ paused: true }));
  assert.equal(pauseRes.ok, true);
  assert.equal(pauseRes.paused, true);
  assert.equal(pausedState, true);

  onlineState = true;
  const onlinePauseRes = JSON.parse(await registered.get('toggle_pause').tool.execute({ paused: false }));
  assert.equal(onlinePauseRes.ok, false);
  onlineState = false;
  pausedState = false;

  // 'capture' order validation (requires engineer + visible techLandmark) & 'salvage' validation
  const nonEngCapture = JSON.parse(
    await registered.get('issue_unit_order').tool.execute({
      unitIds: [ownUnit.id],
      order: 'capture',
      landmarkId: 999,
    })
  );
  assert.equal(nonEngCapture.ok, false);
  assert.match(nonEngCapture.error, /engineer/i);

  const eng = sim.spawnUnit(0, 'engineer', ownYard.x + 4, ownYard.z);
  sim.worldMechanics = sim.worldMechanics || {};
  sim.worldMechanics.techLandmarks = [{ id: 707, type: 'relay', x: ownYard.x + 12, z: ownYard.z, owner: -1 }];
  const capRes = JSON.parse(
    await registered.get('issue_unit_order').tool.execute({
      unitIds: [eng.id],
      order: 'capture',
      landmarkId: 707,
    })
  );
  assert.equal(capRes.ok, true);
  assert.equal(dispatched[dispatched.length - 1].cmd, 'captureLandmark');
  assert.equal(dispatched[dispatched.length - 1].payload.landmarkId, 707);

  const badSalvage = JSON.parse(
    await registered.get('issue_unit_order').tool.execute({
      unitIds: [ownUnit.id],
      order: 'salvage',
    })
  );
  assert.equal(badSalvage.ok, false);
  sim.scrapFields = [{ id: 808, x: ownYard.x + 8, z: ownYard.z + 4, amount: 400 }];
  const salvageRes = JSON.parse(
    await registered.get('issue_unit_order').tool.execute({
      unitIds: [ownUnit.id],
      order: 'salvage',
      scrapFieldId: 808,
    })
  );
  assert.equal(salvageRes.ok, true);
  assert.equal(dispatched[dispatched.length - 1].cmd, 'salvage');
  assert.equal(dispatched[dispatched.length - 1].payload.scrapFieldId, 808);

  // Action tools route through dispatchCommand
  const prevLen = dispatched.length;
  const sellRes = JSON.parse(await registered.get('sell_building').tool.execute({ buildingId: ownYard.id }));
  assert.equal(sellRes.ok, true);
  assert.equal(dispatched[prevLen].cmd, 'sellBuilding');

  const swRes = JSON.parse(
    await registered.get('trigger_superweapon').tool.execute({ powerId: 'catalyst_strike', x: 100, z: 120 })
  );
  assert.equal(swRes.ok, true);
  assert.equal(dispatched[prevLen + 1].cmd, 'usePower');

  const surrRes = JSON.parse(await registered.get('surrender').tool.execute({}));
  assert.equal(surrRes.ok, true);
  assert.equal(dispatched[prevLen + 2].cmd, 'surrender');

  // Dropped guest (sim.isNetClient && dispatchCommand returns false) & replay mode return { ok: false }
  sim.isNetClient = true;
  dispatchReturnValue = false;
  const droppedGuestRes = JSON.parse(await registered.get('surrender').tool.execute({}));
  assert.equal(droppedGuestRes.ok, false);
  assert.equal(droppedGuestRes.remote, true);
  sim.isNetClient = false;
  dispatchReturnValue = true;

  replayState = true;
  const replayActionRes = JSON.parse(await registered.get('surrender').tool.execute({}));
  assert.equal(replayActionRes.ok, false);
  assert.match(replayActionRes.error, /replay/i);
  replayState = false;

  // Verify vercel.json defines Permissions-Policy: tools=(self)
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const rootHeaders = (vercelCfg.headers || []).find((h) => h.source === '/(.*)')?.headers || [];
  assert.ok(
    rootHeaders.some((h) => h.key === 'Permissions-Policy' && h.value.includes('tools=(self)')),
    'vercel.json must expose Permissions-Policy: tools=(self)'
  );

  // AbortController teardown on modal open / disable / match teardown
  bridge.syncMatchState({ inMatch: true, modalOpen: true });
  assert.equal(bridge.isRegistered(), false);
  assert.equal(registered.size, 0);
  assert.equal(abortedSignals.length, WEBMCP_TOOL_NAMES.length);

  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  assert.equal(registered.size, WEBMCP_TOOL_NAMES.length);
  bridge.setEnabled(false);
  assert.equal(registered.size, 0);
  bridge.destroy();
});

// ============================================================================
// #6 LocalAiManager
// ============================================================================
test('LocalAiManager checks availability without auto-download, supports explicit download, banter cooldowns, debrief & translate fallbacks, and destroy()', async () => {
  assert.equal(sanitizePlainText('<script>alert(1)</script><b>Hold the line!</b>'), 'alert(1) Hold the line!');

  let createCalls = 0;
  let promptSessionDestroyed = 0;
  let detectorDestroyed = 0;
  let translatorDestroyed = 0;
  let clockMs = 100_000;

  const mockLanguageModel = {
    async availability() {
      return createCalls > 0 ? 'available' : 'downloadable';
    },
    async create(opts) {
      createCalls++;
      const listeners = new Map();
      const monitor = {
        addEventListener(type, fn) {
          listeners.set(type, fn);
        },
      };
      opts?.monitor?.(monitor);
      listeners.get('downloadprogress')?.({ loaded: 0.5, total: 1 });
      listeners.get('downloadprogress')?.({ loaded: 1, total: 1 });
      return {
        async clone() {
          return {
            async prompt(_p, pOpts) {
              if (pOpts?.responseConstraint?.properties?.text) {
                return JSON.stringify({ text: '<img src=x onerror=alert(1)>Hold the ridge!' });
              }
              if (pOpts?.responseConstraint?.properties?.tacticalGrade) {
                return JSON.stringify({
                  headline: '<b>Ironbloom Prevails</b>',
                  tacticalGrade: 'A',
                  turningPoint: 'Captured <i>central</i> relay.',
                  strengths: ['Fast economy'],
                  improvements: ['Scout earlier'],
                  commanderSignoff: 'Steel holds.',
                });
              }
              return '<img src=x onerror=alert(1)>Hold the ridge!';
            },
            destroy() {
              promptSessionDestroyed++;
            },
          };
        },
        destroy() {
          promptSessionDestroyed++;
        },
      };
    },
  };

  // 1. Offline / fallback checks without triggering model download
  const offlineAi = new LocalAiManager({
    LanguageModel: mockLanguageModel,
    now: () => clockMs,
    banterCooldownMs: 30_000,
  });

  const avail = await offlineAi.checkAvailability();
  assert.equal(avail, 'downloadable');
  assert.equal(createCalls, 0, 'checkAvailability must never auto-download model');

  // Banter across all 5 factions falls back cleanly without calling create()
  for (const faction of SUPPORTED_AI_FACTIONS) {
    const res = await offlineAi.generateFactionBanter({ faction, event: 'match_start' });
    assert.equal(res.source, 'fallback');
    assert.equal(res.suppressed, false);
    assert.ok(res.text && res.text.length > 5);
    assert.equal(/[<>]/.test(res.text), false);
  }
  assert.equal(createCalls, 0, 'Banter must never auto-download when status is downloadable');

  // Per-(faction, event) cooldown enforcement & bypass
  const throttled = await offlineAi.generateFactionBanter({ faction: 'ironbloom', event: 'match_start' });
  assert.equal(throttled.source, 'cooldown');
  assert.equal(throttled.suppressed, true);
  assert.equal(throttled.text, null);

  const bypassed = await offlineAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
    bypassCooldown: true,
  });
  assert.equal(bypassed.source, 'fallback');
  assert.ok(bypassed.text);

  clockMs += 31_000;
  const afterCooldown = await offlineAi.generateFactionBanter({ faction: 'ironbloom', event: 'match_start' });
  assert.equal(afterCooldown.source, 'fallback');

  // Offline Orbital Debrief fallback schema & translate fallback
  const fallbackDebrief = await offlineAi.generateOrbitalDebrief({
    victory: true,
    faction: 'aurelia',
    duration: 360,
    creditsHarvested: 9500,
    enemiesDestroyed: 14,
    unitsLost: 4,
    buildingsBuilt: 8,
  });
  assert.equal(fallbackDebrief.source, 'fallback');
  assert.ok(['S', 'A', 'B', 'C', 'D'].includes(fallbackDebrief.tacticalGrade));
  assert.ok(fallbackDebrief.strengths.length >= 1 && fallbackDebrief.improvements.length >= 2);
  assert.deepEqual(buildDeterministicOrbitalDebrief({ victory: false, faction: 'rustborn' }).source, 'fallback');

  const fallbackTr = await offlineAi.detectAndTranslate('<b>Hola</b> comandante', 'en');
  assert.deepEqual(fallbackTr, { translated: null, sourceLang: null, original: 'Hola comandante' });
  offlineAi.destroy();

  // 2. Explicit user-gesture download + AI debrief + translation + destroy()
  const mockDetector = {
    async availability() {
      return 'available';
    },
    async create() {
      return {
        async detect() {
          return [{ detectedLanguage: 'es', confidence: 0.96 }];
        },
        destroy() {
          detectorDestroyed++;
        },
      };
    },
  };
  const mockTranslator = {
    async availability() {
      return 'available';
    },
    async create() {
      return {
        async translate() {
          return '<script>bad</script>Hello commander';
        },
        destroy() {
          translatorDestroyed++;
        },
      };
    },
  };

  const ai = new LocalAiManager({
    LanguageModel: mockLanguageModel,
    LanguageDetector: mockDetector,
    Translator: mockTranslator,
    now: () => clockMs,
  });

  const progressUpdates = [];
  const dl = await ai.downloadModel({ onProgress: (p) => progressUpdates.push(p) });
  assert.equal(dl.ok, true);
  assert.equal(dl.availability, 'available');
  assert.equal(progressUpdates[progressUpdates.length - 1], 1);

  const aiBanter = await ai.generateFactionBanter({ faction: 'glassbone', event: 'superweapon' });
  assert.equal(aiBanter.source, 'ai');
  assert.equal(aiBanter.text.includes('<'), false);

  const aiDebrief = await ai.generateOrbitalDebrief({ victory: true, faction: 'ironbloom' });
  assert.equal(aiDebrief.source, 'ai');
  assert.equal(aiDebrief.headline, 'Ironbloom Prevails');
  assert.equal(aiDebrief.turningPoint, 'Captured central relay.');

  const tr = await ai.detectAndTranslate('Hola comandante', 'en-US');
  assert.equal(tr.translated, 'bad Hello commander');
  assert.equal(tr.sourceLang, 'es');
  assert.equal(tr.targetLang, 'en-US');

  // Default >= 35s per-speaker cooldown blocks different events from the same speaker
  const speakerAi = new LocalAiManager({
    LanguageModel: mockLanguageModel,
    LanguageDetector: mockDetector,
    Translator: mockTranslator,
    now: () => clockMs,
  });
  const firstSpeak = await speakerAi.generateFactionBanter({ faction: 'ironbloom', event: 'match_start' });
  assert.equal(firstSpeak.source, 'ai');
  const crossEventThrottled = await speakerAi.generateFactionBanter({
    faction: 'ironbloom',
    event: 'superweapon',
  });
  assert.equal(crossEventThrottled.source, 'cooldown');
  assert.equal(crossEventThrottled.suppressed, true);
  // Different speaker is unaffected
  const otherSpeaker = await speakerAi.generateFactionBanter({ faction: 'rustborn', event: 'superweapon' });
  assert.equal(otherSpeaker.source, 'ai');
  clockMs += 34_999;
  assert.equal((await speakerAi.generateFactionBanter({ faction: 'ironbloom', event: 'disaster' })).source, 'cooldown');
  clockMs += 2;
  assert.equal((await speakerAi.generateFactionBanter({ faction: 'ironbloom', event: 'disaster' })).source, 'ai');

  // durationSec debrief accuracy (both deterministic fallback & AI prompt telemetry)
  const shortDebrief = buildDeterministicOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    durationSec: 180,
    victoryReason: 'Elimination',
    teams: [
      { id: 0, faction: 'ironbloom', allianceTeam: 0, isHuman: true },
      { id: 1, faction: 'chitin', allianceTeam: 1, defeated: true, kills: 3 },
    ],
    creditsHarvested: 6000,
    enemiesDestroyed: 10,
    unitsLost: 2,
    buildingsBuilt: 6,
  });
  assert.ok(shortDebrief.turningPoint.includes('3 min'));
  assert.ok(shortDebrief.turningPoint.includes('Chitin'));

  // releaseSessions() destroys cached sessions while keeping LocalAiManager reusable
  const destroyedBeforeRelease = promptSessionDestroyed;
  await speakerAi.detectAndTranslate('Hola', 'en');
  speakerAi.releaseSessions();
  assert.ok(promptSessionDestroyed > destroyedBeforeRelease, 'releaseSessions must destroy cached base session');
  clockMs += 36_000;
  const reusedAfterRelease = await speakerAi.generateFactionBanter({ faction: 'ironbloom', event: 'match_start' });
  assert.equal(reusedAfterRelease.source, 'ai', 'LocalAiManager must remain reusable after releaseSessions()');
  speakerAi.destroy();

  ai.destroy();
  assert.ok(promptSessionDestroyed >= 1);
  assert.equal(detectorDestroyed, 2);
  assert.equal(translatorDestroyed, 2);
});

// ============================================================================
// #7 WebRTC SNAP & Vercel 301 Redirect
// ============================================================================
test('WebRTC SNAP SDP attributes survive token encode/decode, handle mixed handshakes, expose NetSession telemetry, and vercel.json defines 301 redirect', async () => {
  const snapSdp = [
    'v=0',
    'o=- 123456 2 IN IP4 127.0.0.1',
    's=-',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=sctp-init:AAAAAQIDBAUGBwgJCgsMDQ4PEA==',
    'a=sctp-port:5000',
  ].join('\r\n');
  const legacySdp = [
    'v=0',
    'o=- 987654 2 IN IP4 127.0.0.1',
    's=-',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'a=sctp-port:5000',
  ].join('\r\n');

  assert.equal(hasSnapSdpAttribute(snapSdp), true);
  assert.equal(hasSnapSdpAttribute(legacySdp), false);

  assert.deepEqual(inspectSnapNegotiation(snapSdp, snapSdp), {
    localSnap: true,
    remoteSnap: true,
    snapNegotiated: true,
  });
  assert.deepEqual(inspectSnapNegotiation(snapSdp, legacySdp), {
    localSnap: true,
    remoteSnap: false,
    snapNegotiated: false,
  });

  const offerToken = encodeManualToken('MF-OFFER-', {
    id: 'tok1',
    peerId: '-MF0100-HOST12345678',
    roomCode: 'MALF-7K4Q',
    callsign: 'Host',
    sdp: snapSdp,
  });
  const decodedOffer = decodeManualToken(offerToken, 'MF-OFFER-');
  assert.equal(decodedOffer.sdp, snapSdp);
  assert.equal(hasSnapSdpAttribute(decodedOffer.sdp), true);

  const session = new NetSession();
  const baseStatus = session.getStatus();
  assert.equal(baseStatus.snapNegotiated, false);
  assert.equal(baseStatus.dataChannelOpenMs, null);
  assert.equal(typeof baseStatus.connectionPhase, 'string');

  // Verify NetSession.getStatus aggregates room peer SNAP telemetry
  session.room = {
    getStatus: () => ({
      role: 'host',
      roomCode: 'MALF-7K4Q',
      peerId: '-MF0100-HOST12345678',
      snapNegotiated: true,
      dataChannelOpenMs: 18,
      connectionPhase: 'connected',
    }),
    getPeers: () => [{ peerId: '-MF0100-PEER1', snapNegotiated: true, dataChannelOpenMs: 18 }],
  };
  const liveStatus = session.getStatus();
  assert.equal(liveStatus.snapNegotiated, true);
  assert.equal(liveStatus.dataChannelOpenMs, 18);
  assert.equal(liveStatus.connectionPhase, 'connected');

  // Verify vercel.json 301 redirect from malfuture.cheney.dev -> https://malfuture.com/:path*
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const redirects = vercelCfg.redirects || [];
  const legacyRedirect = redirects.find(
    (r) =>
      r.destination === 'https://malfuture.com/:path*' &&
      r.statusCode === 301 &&
      Array.isArray(r.has) &&
      r.has.some((h) => h.type === 'host' && h.value === 'malfuture.cheney.dev')
  );
  assert.ok(
    legacyRedirect,
    'vercel.json must define statusCode: 301 redirect from malfuture.cheney.dev -> https://malfuture.com/:path*'
  );

  // Verify P2PRoom handshakeStartedAt timing & onReconnectFailed on transient guest drop
  const reconnectEvents = [];
  const prevBc = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class MockBC {
    constructor() {
      this.onmessage = null;
    }
    postMessage() {}
    close() {}
  };
  try {
    const room = new P2PRoom({
      reconnectTimeoutMs: 50,
      enableTrackers: false,
      createBroadcastChannel: () => new globalThis.BroadcastChannel('test'),
      onReconnectFailed: (info) => reconnectEvents.push(info),
    });
    room.role = 'guest';
    room.roomCode = 'MALF-9999';

    // 1. handshakeStartedAt measures actual handshake instead of stale idle offerCreatedAt
    const now = Date.now();
    const peer = room._registerPeer('-MF0100-HOST99999999', {
      pc: { localDescription: { sdp: snapSdp }, remoteDescription: { sdp: snapSdp }, close() {} },
      dc: null,
      role: 'host',
      callsign: 'Host',
      transport: 'webrtc',
      offerCreatedAt: now - 30_000,
      handshakeStartedAt: now - 25,
    });
    const fakeDc = {
      readyState: 'open',
      send() {},
      close() {},
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
    };
    room._attachDataChannel(peer, fakeDc);
    fakeDc.onopen();
    assert.ok(
      typeof peer.dataChannelOpenMs === 'number' && peer.dataChannelOpenMs < 2000,
      `dataChannelOpenMs must track handshakeStartedAt (~25ms), got ${peer.dataChannelOpenMs}`
    );

    // 2. Transient in-lobby guest drop triggers reconnect attempt, then onReconnectFailed
    room.hostPeerId = peer.peerId;
    peer.joinedEmitted = true;
    room.setInMatch(false);
    room._removePeer(peer.peerId, 'dc_closed');
    assert.equal(room._reconnecting, true);

    await new Promise((r) => setTimeout(r, 90));
    assert.equal(reconnectEvents.length, 1);
    assert.equal(reconnectEvents[0].roomCode, 'MALF-9999');
    assert.equal(reconnectEvents[0].reason, 'dc_closed');
    assert.equal(room.state, 'closed');
    room.close();
  } finally {
    if (prevBc === undefined) delete globalThis.BroadcastChannel;
    else globalThis.BroadcastChannel = prevBc;
  }
});

// ============================================================================
// #8, #9, #15 Engine/Gfx (HtmlSignageAtlas, HDR/P3, ShaderRegistry + Async)
// ============================================================================
test('HtmlSignageAtlas falls back to Canvas2D, extracts disaster/prop-HP state; HDR/P3 & composite.frag; ShaderRegistry + compileProgramsAsync', async () => {
  // 1. HtmlSignageAtlas Canvas2D fallback + state extraction + prop HP glitch
  const uploadedTextures = [];
  const mockCanvas2dCtx = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
          return () => ({ addColorStop() {} });
        }
        if (prop === 'measureText') {
          return (s) => ({ width: String(s || '').length * 8 });
        }
        return () => {};
      },
      set() {
        return true;
      },
    }
  );
  const prevOffscreen = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = class MockOffscreenCanvas {
    constructor(w, h) {
      this.width = w;
      this.height = h;
    }
    getContext() {
      return mockCanvas2dCtx;
    }
  };

  let createdPrograms = 0;
  let deletedPrograms = 0;
  let linkReady = false;
  const mockGl = {
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    RGBA8: 0x8058,
    RGBA16F: 0x881a,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ACTIVE_UNIFORMS: 0x8b86,
    drawingBufferWidth: 1280,
    drawingBufferHeight: 720,
    drawingBufferColorSpace: 'srgb',
    _caps: { colorBufferFloat: true, parallelShaderCompile: true },
    _parallelShaderExt: { COMPLETION_STATUS_KHR: 0x91b1 },
    drawingBufferStorage(fmt) {
      this._storageFmt = fmt;
    },
    createTexture: () => ({ id: 'tex' }),
    bindTexture() {},
    texParameteri() {},
    texImage2D() {},
    texSubImage2D(...args) {
      uploadedTextures.push(args);
    },
    createShader: (type) => ({ type }),
    shaderSource() {},
    compileShader() {},
    deleteShader() {},
    createProgram: () => ({ id: ++createdPrograms }),
    attachShader() {},
    linkProgram() {},
    deleteProgram() {
      deletedPrograms++;
    },
    getShaderParameter: () => true,
    getProgramParameter(_p, pname) {
      if (pname === 0x91b1) return linkReady;
      if (pname === 0x8b82) return true;
      if (pname === 0x8b86) return 0;
      return true;
    },
    getExtension(name) {
      return name === 'KHR_parallel_shader_compile' ? this._parallelShaderExt : null;
    },
  };

  try {
    const atlas = new HtmlSignageAtlas(mockGl, null);
    assert.equal(atlas.useHtmlInCanvas, false);
    assert.equal(atlas.width, SIGNAGE_ATLAS_WIDTH);
    assert.equal(atlas.height, SIGNAGE_ATLAS_HEIGHT);

    const uv = getAtlasSlotUv(0);
    assert.equal(uv.length, 4);
    assert.ok(uv[0] >= 0 && uv[2] <= 1 && uv[0] < uv[2]);

    const simState = extractSignageStateFromSim(
      {
        disasters: { reentryActive: true, reentryIntensity: 1.1 },
        tradeMarket: { vitrixToAlloyRate: 1.35, trend: 0.4 },
        bounties: [{ targetFaction: 'chitin', reward: 450, active: true }],
        teams: [{ faction: 'aurelia' }],
        localTeam: 0,
      },
      { ionStorm: 0.7 },
      10
    );
    assert.equal(simState.disasterReentry, 1.1);
    assert.equal(simState.ionStorm, 0.7);
    assert.equal(simState.marketRate, 1.35);
    assert.equal(simState.bounty?.reward, 450);
    assert.equal(simState.dominantFaction, 'aurelia');

    // Real simulation shapes: sim.tradeMarket as a method, sim.strategy.marketPrice / bounties Record, and maglev.train
    const realShapeState = extractSignageStateFromSim(
      {
        tradeMarket() {
          throw new Error('Method must not be read as market object');
        },
        strategy: {
          marketPrice: 142,
          marketDemand: 0.65,
          bounties: {
            1: { total: 650, contributors: [0] },
          },
        },
        worldMechanics: {
          maglev: {
            train: { state: 'boarding', waitTimer: 3 },
          },
        },
        teams: [{ faction: 'ironbloom' }, { faction: 'rustborn' }],
        localTeam: 0,
      },
      null,
      12
    );
    assert.equal(realShapeState.marketRate, 1.42);
    assert.equal(realShapeState.marketTrend, 0.65);
    assert.equal(realShapeState.bounty?.reward, 650);
    assert.equal(realShapeState.bounty?.targetFaction, 'rustborn');
    assert.equal(realShapeState.trainStatus, 'BOARDING');
    assert.equal(realShapeState.trainEtaSec, 3);

    atlas.update(
      { disasters: { reentryActive: true, reentryIntensity: 1.0 }, teams: [{ faction: 'ironbloom' }] },
      null,
      2,
      100
    );
    assert.equal(uploadedTextures.length, 1, 'Canvas2D fallback must upload atlas via gl.texSubImage2D');
    // Throttled within 80ms interval
    atlas.update(null, null, 2.02, 120);
    assert.equal(uploadedTextures.length, 1);

    const quads = collectVisibleSignageQuads({
      staticProps: [
        { type: 'holoBillboard', x: 10, z: 10, hp: 20, maxHp: 100 },
        { type: 'holoBillboard', x: 12, z: 10, hp: 90, maxHp: 100 },
      ],
      waystations: [{ x: 14, z: 10, yaw: 0 }],
      camTargetX: 10,
      camTargetZ: 10,
      ignoreFog: true,
      sampleTerrainHeight: () => 3.5,
    });
    assert.equal(quads.length, 3);
    assert.ok(quads[0].glitchAmt > 0.5, 'Damaged prop (<60% HP) must set glitchAmt > 0');
    assert.equal(quads[1].glitchAmt, 0, 'Healthy prop (>=60% HP) must have glitchAmt === 0');
    assert.ok(quads[2].cy > 3.5, 'Waystation signage quad must elevate by sampleTerrainHeight fallback');

    // 2. HDR + Display-P3 caps & composite.frag uniforms
    const capsHeadless = detectDisplayColorCaps();
    assert.deepEqual(capsHeadless, { hdrDisplay: false, p3Gamut: false });

    const hdrRes = configureHdrDrawingBuffer(mockGl, 1280, 720, {
      hdrEnabled: true,
      caps: { hdrDisplay: true, p3Gamut: true },
    });
    assert.deepEqual(hdrRes, { hdrActive: true, colorSpace: 'display-p3-linear', storageFormat: 'RGBA16F' });

    const sdrRes = configureHdrDrawingBuffer(mockGl, 1280, 720, {
      hdrEnabled: false,
      caps: { hdrDisplay: true, p3Gamut: true },
    });
    assert.deepEqual(sdrRes, { hdrActive: false, colorSpace: 'srgb', storageFormat: 'RGBA8' });

    assert.match(COMPOSITE_FS, /layout\s*\(\s*std140\s*\)\s*uniform\s+CommonLighting/);
    assert.match(COMPOSITE_FS, /#define\s+uHdrEnabled\b/);
    assert.match(COMPOSITE_FS, /uniform\s+float\s+uHdrPeak/);
    assert.match(COMPOSITE_FS, /#define\s+uHdrP3\b/);

    // 3. ShaderRegistry deduplication + compileProgramsAsync (KHR_parallel_shader_compile + fallback)
    const reg = new ShaderRegistry(mockGl);
    const pA = reg.acquire('vs1', 'fs1');
    const pB = reg.acquire('vs1', 'fs1');
    assert.equal(pA, pB);
    assert.equal(reg.size, 1);
    assert.equal(reg.release(pA), false, 'First release decrements refCount without deleting');
    assert.equal(reg.release(pB), true, 'Final release deletes program');
    assert.equal(deletedPrograms, 1);

    // Parallel shader compile path
    linkReady = false;
    setTimeout(() => {
      linkReady = true;
    }, 5);
    const progressKhr = [];
    const compiledKhr = await compileProgramsAsync(
      mockGl,
      {
        a: { vs: 'vsA', fs: 'fsA' },
        b: { vs: 'vsA', fs: 'fsA' }, // duplicate pair -> deduplicated
        c: { vs: 'vsC', fs: 'fsC' },
      },
      { registry: reg, onProgress: (info) => progressKhr.push(info) }
    );
    assert.equal(compiledKhr.a, compiledKhr.b);
    assert.notEqual(compiledKhr.a, compiledKhr.c);
    assert.equal(progressKhr[progressKhr.length - 1].ratio, 1);

    // Frame-yield fallback path (no KHR_parallel_shader_compile)
    const mockGlNoExt = {
      ...mockGl,
      _caps: { colorBufferFloat: false, parallelShaderCompile: false },
      _parallelShaderExt: null,
      getExtension: () => null,
    };
    const progressFallback = [];
    const compiledFallback = await compileProgramsAsync(
      mockGlNoExt,
      {
        x: { vs: 'vsX', fs: 'fsX' },
        y: { vs: 'vsY', fs: 'fsY' },
        z: { vs: 'vsZ', fs: 'fsZ' },
      },
      { fallbackBatchSize: 2, onProgress: (info) => progressFallback.push(info) }
    );
    assert.equal(Object.keys(compiledFallback).length, 3);
    assert.equal(progressFallback[progressFallback.length - 1].completed, 3);
    assert.equal(progressFallback[progressFallback.length - 1].ratio, 1);
  } finally {
    globalThis.OffscreenCanvas = prevOffscreen;
  }
});

// ============================================================================
// #10 Native RTS Controls
// ============================================================================
test('InputController supports 1..9 control groups, F1..F4 bookmarks, ./, idle cycling, Shift-queued orders, and fullscreen/pointer lock guards', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const mockWindow = createEventTargetMock();
  const mockDocEl = createEventTargetMock();
  let fullscreenEl = null;
  let pointerLockEl = null;
  let docHidden = false;

  const mockDocument = createEventTargetMock({
    documentElement: mockDocEl,
    get fullscreenElement() {
      return fullscreenEl;
    },
    get pointerLockElement() {
      return pointerLockEl;
    },
    get hidden() {
      return docHidden;
    },
    exitPointerLock() {
      pointerLockEl = null;
    },
  });

  const kbLockCalls = [];
  let kbUnlockCalls = 0;
  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      keyboard: {
        async lock(keys) {
          kbLockCalls.push(keys);
        },
        unlock() {
          kbUnlockCalls++;
        },
      },
      permissions: {
        async query() {
          return { state: 'granted' };
        },
      },
    },
  });

  let pointerLockOptions = [];
  const canvas = createEventTargetMock({
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    requestPointerLock(opts) {
      pointerLockOptions.push(opts || null);
      pointerLockEl = canvas;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
      return Promise.resolve();
    },
  });

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 505 });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  const tank1 = sim.spawnUnit(0, 'tank', yard.x + 6, yard.z);
  const tank2 = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z);

  const camState = { targetX: 50, targetZ: 50, goalTargetX: 50, goalTargetZ: 50, yaw: 0.78, height: 32, jumps: [] };
  const camera = {
    get targetX() {
      return camState.targetX;
    },
    get targetZ() {
      return camState.targetZ;
    },
    get goalTargetX() {
      return camState.goalTargetX;
    },
    get goalTargetZ() {
      return camState.goalTargetZ;
    },
    get yaw() {
      return camState.yaw;
    },
    get height() {
      return camState.height;
    },
    jumpTo(x, z) {
      camState.targetX = x;
      camState.targetZ = z;
      camState.goalTargetX = x;
      camState.goalTargetZ = z;
      camState.jumps.push([x, z]);
    },
  };

  const uiState = {
    selectedIds: [],
    selectedMapObject: null,
    mode: 'normal',
    placement: { active: false, type: null },
    marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
    orderMarkers: [],
  };
  let modalOpen = false;
  let helpOpened = 0;
  let selectAllCalled = 0;
  const dispatched = [];

  const controller = new InputController(canvas, {
    camera,
    getSim: () => sim,
    uiState,
    isModalOpen: () => modalOpen,
    onOpenHelp: () => helpOpened++,
    onSelectAllArmy: () => selectAllCalled++,
    dispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload });
      return true;
    },
    nativeRtsControls: true,
  });

  try {
    // 1..9 Control Groups: Ctrl assign, Shift add, Alt steal, bare recall + double-tap center
    uiState.selectedIds = [tank1.id];
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit1', ctrlKey: true, preventDefault() {} });
    assert.deepEqual([...controller.groups.get(1)], [tank1.id]);

    uiState.selectedIds = [tank2.id];
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit1', shiftKey: true, preventDefault() {} });
    assert.deepEqual([...controller.groups.get(1)].sort(), [tank1.id, tank2.id].sort());

    uiState.selectedIds = [tank2.id];
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit2', altKey: true, preventDefault() {} });
    assert.deepEqual([...controller.groups.get(1)], [tank1.id]);
    assert.deepEqual([...controller.groups.get(2)], [tank2.id]);

    uiState.selectedIds = [];
    const jumpCountBefore = camState.jumps.length;
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit2', preventDefault() {} });
    assert.deepEqual(uiState.selectedIds, [tank2.id]);
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Digit2', preventDefault() {} });
    assert.equal(camState.jumps.length, jumpCountBefore + 1, 'Double-tap Digit2 must center camera');

    // F1..F4 bookmarks & unset F1/F2 fallbacks
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F1', preventDefault() {} });
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F2', preventDefault() {} });
    assert.equal(helpOpened, 1);
    assert.equal(selectAllCalled, 1);

    camera.jumpTo(120, 140);
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F3', ctrlKey: true, preventDefault() {} });
    assert.equal(controller.getCameraBookmarks()[3].x, 120);
    camera.jumpTo(10, 10);
    mockWindow.dispatchEvent({ type: 'keydown', code: 'F3', preventDefault() {} });
    assert.equal(camState.targetX, 120);
    assert.equal(camState.targetZ, 140);

    // ./, idle worker & combat cycling
    harv.state = 'IDLE';
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Period', preventDefault() {} });
    assert.deepEqual(uiState.selectedIds, [harv.id]);

    tank1.state = 'IDLE';
    tank2.state = 'IDLE';
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Comma', preventDefault() {} });
    const firstIdle = uiState.selectedIds[0];
    mockWindow.dispatchEvent({ type: 'keydown', code: 'Comma', preventDefault() {} });
    const secondIdle = uiState.selectedIds[0];
    assert.notEqual(firstIdle, secondIdle, 'Repeated Comma must cycle across idle combat units');

    // Shift-queued orders: Simulation waypoint/patrol queueing & InputController Shift+orders
    assert.ok(NATIVE_RTS_LOCK_KEYS.includes('KeyT'), 'NATIVE_RTS_LOCK_KEYS must include KeyT');
    assert.ok(NATIVE_RTS_LOCK_KEYS.includes('KeyN'), 'NATIVE_RTS_LOCK_KEYS must include KeyN');

    uiState.selectedIds = [tank1.id];
    sim.issueMove([tank1.id], tank1.x + 4, tank1.z);
    sim.issueMove([tank1.id], tank1.x + 8, tank1.z, { queue: true });
    assert.equal(tank1.waypoints.length, 1, 'Shift/queued move must append waypoint');

    // issueAttack({ queue: true }) queues attack waypoint when unit is busy
    const enemyTarget = sim.spawnUnit(1, 'scout', tank1.x + 14, tank1.z);
    sim.issueAttack([tank1.id], enemyTarget.id, { queue: true });
    assert.equal(tank1.waypoints.length, 2, 'Queued attack must append attack waypoint');
    assert.equal(tank1.waypoints[1].kind, 'attack');
    assert.equal(tank1.waypoints[1].targetId, enemyTarget.id);

    // serializeState / restoreState and packNetSnapshot / applyNetSnapshot round-trip waypoints
    const savedState = sim.serializeState();
    const simRestored = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 505 });
    simRestored.restoreState(savedState);
    const restoredTank1 = simRestored.units.find((u) => u.id === tank1.id);
    assert.equal(restoredTank1.waypoints.length, 2, 'serializeState/restoreState must round-trip unit waypoints');
    assert.equal(restoredTank1.waypoints[1].kind, 'attack');

    const netSnap = sim.packNetSnapshot(0);
    const simSnapTarget = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 505 });
    simSnapTarget.applyNetSnapshot(netSnap);
    const snappedTank1 = simSnapTarget.units.find((u) => u.id === tank1.id);
    assert.equal(snappedTank1.waypoints.length, 2, 'packNetSnapshot/applyNetSnapshot must round-trip unit waypoints');
    assert.equal(snappedTank1.waypoints[1].targetId, enemyTarget.id);

    // combat.ts drains queued waypoints after killing an immediate attack target
    const weakEnemy = sim.spawnUnit(1, 'droid', tank2.x + 3, tank2.z);
    weakEnemy.hp = 1;
    sim.issueAttack([tank2.id], weakEnemy.id);
    sim.issueMove([tank2.id], tank2.x + 12, tank2.z + 4, { queue: true });
    assert.equal(tank2.waypoints.length, 1);
    for (let s = 0; s < 40 && weakEnemy.hp > 0; s++) sim.step(0.05);
    assert.ok(weakEnemy.hp <= 0, 'Weak enemy must be killed');
    for (let s = 0; s < 10 && tank2.waypoints.length > 0; s++) sim.step(0.05);
    assert.equal(tank2.waypoints.length, 0, 'combat.ts must drain queued waypoint after kill');
    assert.equal(tank2.state, 'MOVING', 'Tank must transition to queued move waypoint after kill');

    sim.issuePatrol([tank1.id], tank1.x + 8, tank1.z + 4, undefined, undefined, { queue: true });
    assert.ok(
      Array.isArray(tank1.patrolPoints) && tank1.patrolPoints.length >= 2,
      'Queued patrol must set patrolPoints'
    );

    // 'harvest' cursor mode when hovering scrap field or crystal with worker selected
    sim.scrapFields = [{ id: 901, x: harv.x + 6, z: harv.z + 6, amount: 500, radius: 3 }];
    const salvager = sim.spawnUnit(0, 'salvager', harv.x + 2, harv.z);
    uiState.selectedIds = [salvager.id];
    uiState.mode = 'normal';
    controller.screenToWorld = () => ({ wx: harv.x + 6, wz: harv.z + 6 });
    assert.equal(
      controller._getCursorMode(),
      'harvest',
      'Hovering scrap field with salvager must yield harvest cursor'
    );

    uiState.selectedIds = [tank1.id];
    controller.screenToWorld = () => ({ wx: tank1.x + 12, wz: tank1.z + 6 });
    dispatched.length = 0;
    controller._issueAttackMoveAtPointer({ shiftKey: true });
    assert.equal(dispatched[0].cmd, 'move');
    assert.equal(dispatched[0].payload.attackMove, true);
    assert.equal(dispatched[0].payload.queue, true);
    controller._issuePatrolAtPointer({ shiftKey: true });
    assert.equal(dispatched[1].cmd, 'move');
    assert.equal(dispatched[1].payload.patrol, true);
    assert.equal(dispatched[1].payload.queue, true);

    // Default edgeScrollEnabled must be true so RTS edge panning works out-of-the-box
    assert.equal(controller.edgeScrollEnabled, true);
    mockWindow.dispatchEvent({ type: 'pointermove', clientX: 2, clientY: 360 });
    assert.equal(controller.pointerInside, true, 'window pointermove over HUD must keep pointerInside active');

    // Fullscreen Keyboard Lock & Confined Pointer Lock + release on blur/modal
    fullscreenEl = canvas;
    controller.edgeScrollEnabled = true;
    const kbOk = await controller.acquireKeyboardLock();
    assert.equal(kbOk, true);
    assert.deepEqual(kbLockCalls[0], [...NATIVE_RTS_LOCK_KEYS]);
    assert.equal(controller.isKeyboardLocked(), true);

    const ptrOk = await controller.requestConfinedPointer();
    assert.equal(ptrOk, true);
    assert.notEqual(
      pointerLockOptions[0]?.unadjustedMovement,
      true,
      'Fullscreen RTS pointer lock should keep OS-adjusted tracking speed'
    );
    assert.equal(controller.isPointerLocked(), true);
    assert.equal(controller.getVirtualCursor().active, true);

    // Pointer-locked pointermove updates virtual cursor coordinates immediately & tracks HUD check cleanly
    const prevVcX = controller.pointerClientX;
    canvas.dispatchEvent({ type: 'pointermove', clientX: 0, clientY: 0, movementX: 18, movementY: -12 });
    assert.equal(controller.pointerClientX, prevVcX + 18);
    assert.equal(controller.isPointerOverHud(), false);

    // Blur releases all locks immediately
    mockWindow.dispatchEvent({ type: 'blur' });
    assert.equal(controller.isKeyboardLocked(), false);
    assert.equal(controller.isPointerLocked(), false);
    assert.ok(kbUnlockCalls >= 1);

    // Modal open also releases locks in update()
    await controller.acquireKeyboardLock();
    assert.equal(controller.isKeyboardLocked(), true);
    modalOpen = true;
    controller.update(0.016);
    assert.equal(controller.isKeyboardLocked(), false);

    controller.destroy();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete globalThis.navigator;
  }
});

// ============================================================================
// #11 PerfGovernor & #18 WakeLockManager
// ============================================================================
test('PerfGovernor escalates/steps down with hysteresis across PressureObserver and frame-time fallback without mutating settings', () => {
  let nowMs = 0;
  let observerCallback = null;
  let disconnected = false;
  class MockPressureObserver {
    constructor(cb) {
      observerCallback = cb;
    }
    observe() {
      return Promise.resolve();
    }
    disconnect() {
      disconnected = true;
    }
  }

  const userSettings = { dprCap: 2.0, rtGi: true };
  const transitions = [];
  const gov = new PerfGovernor({
    now: () => nowMs,
    PressureObserverCtor: MockPressureObserver,
    PerformanceObserverCtor: null,
    seriousEscalateMs: 4000,
    criticalEscalateMs: 3000,
    cooldownMs: 9000,
  });
  gov.onChange((st) => transitions.push(st.level));

  // Verify dprCap & maxParticles across L0, L1, L2
  assert.equal(PERF_RELIEF_LEVELS[0].dprCap, null);
  assert.equal(PERF_RELIEF_LEVELS[0].maxParticles, 900);
  assert.equal(PERF_RELIEF_LEVELS[1].dprCap, 1.25);
  assert.equal(PERF_RELIEF_LEVELS[1].maxParticles, 500);
  assert.equal(PERF_RELIEF_LEVELS[2].dprCap, 1.0);
  assert.equal(PERF_RELIEF_LEVELS[2].maxParticles, 250);

  // Sustained serious -> L1 after 4s
  observerCallback([{ state: 'serious' }]);
  assert.equal(gov.getReliefState().level, 0);
  nowMs = 4000;
  observerCallback([{ state: 'serious' }]);
  assert.equal(gov.getReliefState().level, 1);
  assert.equal(gov.getReliefState().label, PERF_RELIEF_LEVELS[1].label);
  assert.equal(gov.getReliefState().dprCap, 1.25);
  assert.equal(gov.getReliefState().maxParticles, 500);

  // Sustained critical -> L2 after 3s
  nowMs = 4500;
  observerCallback([{ state: 'critical' }]);
  assert.equal(gov.getReliefState().level, 1);
  nowMs = 7500;
  observerCallback([{ state: 'critical' }]);
  assert.equal(gov.getReliefState().level, 2);
  assert.equal(gov.getReliefState().maxPointLights, 12);
  assert.equal(gov.getReliefState().dprCap, 1.0);
  assert.equal(gov.getReliefState().maxParticles, 250);
  assert.equal(gov.getReliefState().allowRtGi, false);

  // User settings remain untouched
  assert.deepEqual(userSettings, { dprCap: 2.0, rtGi: true });

  // Step-down one level at a time after 9s calm
  nowMs = 8000;
  observerCallback([{ state: 'nominal' }]);
  nowMs = 17000;
  observerCallback([{ state: 'nominal' }]);
  assert.equal(gov.getReliefState().level, 1);
  nowMs = 26000;
  observerCallback([{ state: 'nominal' }]);
  assert.equal(gov.getReliefState().level, 0);

  // L2 -> L1 step-down when frame pacing recovers into L1 band (25ms) without hitting calmFrameMs (20ms)
  const govBand = new PerfGovernor({
    now: () => nowMs,
    PressureObserverCtor: null,
    PerformanceObserverCtor: null,
    criticalEscalateMs: 1000,
    cooldownMs: 2000,
    emaAlpha: 1.0,
  });
  nowMs += 100;
  govBand.recordFrameMs(40, nowMs);
  nowMs += 1100;
  govBand.recordFrameMs(40, nowMs);
  assert.equal(govBand.getReliefState().level, 2);
  // Drop into L1 band (between l1FrameMs 23.8 and l2FrameMs 35.7)
  nowMs += 100;
  govBand.recordFrameMs(25, nowMs);
  nowMs += 2100;
  govBand.recordFrameMs(25, nowMs);
  assert.equal(govBand.getReliefState().level, 1, 'L2 must step down to L1 when frame pacing enters L1 band');
  govBand.destroy();

  // Frame-time EMA fallback when PressureObserver is unavailable
  const govFallback = new PerfGovernor({
    now: () => nowMs,
    PressureObserverCtor: null,
    PerformanceObserverCtor: null,
    seriousEscalateMs: 1000,
    cooldownMs: 2000,
  });
  for (let i = 0; i < 20; i++) {
    nowMs += 100;
    govFallback.recordFrameMs(30, nowMs);
  }
  assert.equal(govFallback.getReliefState().level, 1);
  govFallback.setEnabled(false);
  assert.equal(govFallback.getReliefState().level, 0);

  // ComicRenderer.setCursorLightEnabled() / getEffectiveDprCap() & rtGi.frag cursor occlusion uniforms
  const fakeRenderer = Object.create(ComicRenderer.prototype);
  fakeRenderer.graphics = { cursorLight: true };
  fakeRenderer.cursorLightEnabled = true;
  fakeRenderer._cursorLight = {
    active: false,
    intensity: 0,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
  };
  fakeRenderer.sampleTerrainHeight = () => 2.5;
  fakeRenderer.perfRelief = { dprCap: 1.25 };
  assert.equal(fakeRenderer.getEffectiveDprCap(2.0), 1.25);
  fakeRenderer._updateCursorLight({ hoverWorld: { wx: 20, wz: 30, active: true }, modalOpen: false }, 0.016);
  assert.equal(fakeRenderer._cursorLight.active, true);
  assert.ok(fakeRenderer._cursorLight.intensity > 0);
  assert.equal(fakeRenderer._cursorLight.worldX, 20);
  assert.equal(fakeRenderer._cursorLight.worldZ, 30);
  // Moving active cursor must snap world position immediately (zero exponential lag)
  fakeRenderer._updateCursorLight({ hoverWorld: { wx: 44, wz: 62, active: true }, modalOpen: false }, 0.016);
  assert.equal(fakeRenderer._cursorLight.worldX, 44, 'Flashlight worldX must snap with zero smoothing lag');
  assert.equal(fakeRenderer._cursorLight.worldZ, 62, 'Flashlight worldZ must snap with zero smoothing lag');
  fakeRenderer._updateCursorLight({ hoverWorld: { wx: 20, wz: 30, active: true }, modalOpen: true }, 0.016);
  assert.equal(fakeRenderer._cursorLight.active, false, 'modalOpen must suppress cursor flashlight');
  fakeRenderer.setCursorLightEnabled(false);
  assert.equal(fakeRenderer.getCursorLightEnabled(), false);
  assert.equal(fakeRenderer.graphics.cursorLight, false);

  assert.match(RT_GI_FS, /uniform\s+vec4\s+uCursorLightScreen/);
  assert.match(RT_GI_FS, /uniform\s+vec3\s+uCursorLightColor/);
  assert.match(RT_GI_FS, /#define\s+uHdrEnabled\b/);
  assert.match(RT_GI_FS, /uNormalDepthIdTex/);

  gov.destroy();
  govFallback.destroy();
  assert.equal(disconnected, true);
  assert.ok(transitions.includes(1) && transitions.includes(2));
});

test('WakeLockManager handles acquire, sentinel release, visibilitychange re-acquire, and NotAllowedError silently', async () => {
  const doc = createEventTargetMock({ visibilityState: 'visible' });
  let releaseCalls = 0;
  let shouldReject = false;
  const sentinels = [];

  const mockNav = {
    wakeLock: {
      async request(type) {
        assert.equal(type, 'screen');
        if (shouldReject) {
          const err = new Error('Battery saver active');
          err.name = 'NotAllowedError';
          throw err;
        }
        const sentinel = createEventTargetMock({
          released: false,
          async release() {
            this.released = true;
            releaseCalls++;
            this.dispatchEvent({ type: 'release' });
          },
        });
        sentinels.push(sentinel);
        return sentinel;
      },
    },
  };

  const wlm = new WakeLockManager({ navigator: mockNav, document: doc, enabled: true });
  assert.equal(wlm.isSupported(), true);

  assert.equal(await wlm.setWanted(true, 'match'), true);
  assert.equal(wlm.getState().active, true);
  assert.equal(sentinels.length, 1);

  // Document hidden -> releases; visible -> re-acquires automatically
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await Promise.resolve();
  assert.equal(wlm.getState().active, false);
  assert.equal(releaseCalls, 1);

  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(wlm.getState().active, true);
  assert.equal(sentinels.length, 2);

  // NotAllowedError swallowed silently without throwing
  await wlm.setWanted(false);
  shouldReject = true;
  assert.equal(await wlm.setWanted(true, 'retry'), false);
  assert.equal(wlm.getState().active, false);

  await wlm.destroy();
});

// ============================================================================
// #17 Popover Helpers & Safari Hint Guard
// ============================================================================
test('popoverHelpers coerces popover="hint" in Safari guard, wires WCAG ARIA, clamps fallback placement, and performs instant hover sweep', () => {
  // Mock doc where popover="hint" is NOT supported (simulating Safari coercing to manual)
  const docListeners = createEventTargetMock();
  const mockDoc = {
    ...docListeners,
    createElement() {
      return {
        _popover: '',
        set popover(val) {
          this._popover = val === 'hint' ? 'manual' : val;
        },
        get popover() {
          return this._popover;
        },
      };
    },
    getElementById: () => null,
  };
  assert.equal(supportsHintPopover(mockDoc), false);

  const cleanupGuard = installSafariHintGuard(mockDoc);
  const hintTarget = createDomElementMock('div', { id: 'tip-1' });
  hintTarget.setAttribute('popover', 'hint');
  mockDoc.dispatchEvent({ type: 'beforetoggle', newState: 'open', target: hintTarget });
  assert.equal(hintTarget.getAttribute('popover'), 'auto');
  assert.equal(hintTarget.dataset.popoverOrig, 'hint');
  assert.equal(hintTarget.dataset.safariHintCoerced, '1');
  cleanupGuard();

  // wirePopoverAria for tooltip & dialog kinds
  const triggerBtn = createDomElementMock('button');
  const tooltipPop = createDomElementMock('div', { id: 'hud-tip' });
  const unbindTip = wirePopoverAria(triggerBtn, tooltipPop, { kind: 'tooltip' });
  assert.equal(tooltipPop.getAttribute('role'), 'tooltip');
  assert.equal(triggerBtn.getAttribute('aria-describedby'), 'hud-tip');
  assert.equal(tooltipPop.getAttribute('aria-hidden'), 'true');
  tooltipPop.dispatchEvent({ type: 'toggle', newState: 'open' });
  assert.equal(tooltipPop.getAttribute('aria-hidden'), 'false');
  unbindTip();

  const dlgBtn = createDomElementMock('button');
  const dlgPop = createDomElementMock('div', { id: 'vault-dlg' });
  const unbindDlg = wirePopoverAria(dlgBtn, dlgPop, { kind: 'dialog' });
  assert.equal(dlgPop.getAttribute('role'), 'dialog');
  assert.equal(dlgBtn.getAttribute('aria-controls'), 'vault-dlg');
  assert.equal(dlgBtn.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(dlgBtn.getAttribute('aria-expanded'), 'false');
  dlgPop.dispatchEvent({ type: 'toggle', newState: 'open' });
  assert.equal(dlgBtn.getAttribute('aria-expanded'), 'true');
  unbindDlg();

  // Viewport-clamped fallback positioning
  const edgeTrigger = createDomElementMock('button', {
    rect: { left: 10, top: 8, right: 90, bottom: 38, width: 80, height: 30 },
  });
  const sharedPop = createDomElementMock('div', {
    id: 'build-info-card',
    rect: { left: 0, top: 0, right: 260, bottom: 120, width: 260, height: 120 },
  });
  const pos = positionAnchoredFallback(edgeTrigger, sharedPop, { placement: 'left', gap: 8, margin: 12 });
  assert.ok(pos && pos.left >= 12 && pos.top >= 12, 'Fallback position must clamp inside viewport margin');
  assert.equal(sharedPop.dataset.fallbackPositioned, '1');

  // Instant hover sweep between sibling triggers sharing a popover
  const tA = createDomElementMock('button', {
    rect: { left: 200, top: 200, right: 260, bottom: 240, width: 60, height: 40 },
  });
  const tB = createDomElementMock('button', {
    rect: { left: 280, top: 200, right: 340, bottom: 240, width: 60, height: 40 },
  });
  const updated = [];
  const offA = attachFallbackTooltip(tA, sharedPop, (tr) => updated.push(tr === tA ? 'A' : 'B'), {
    startDelayMs: 0,
    endDelayMs: 500,
    sweepWindowMs: 300,
  });
  const offB = attachFallbackTooltip(tB, sharedPop, (tr) => updated.push(tr === tA ? 'A' : 'B'), {
    startDelayMs: 180,
    endDelayMs: 500,
    sweepWindowMs: 300,
  });

  tA.dispatchEvent({ type: 'pointerenter' });
  assert.equal(tA.classList.contains('interest-source'), true);
  assert.equal(sharedPop.classList.contains('is-open'), true);

  // Sweeping to tB while open must switch immediately (0ms) even though tB has startDelayMs: 180
  tA.dispatchEvent({ type: 'pointerleave' });
  tB.dispatchEvent({ type: 'pointerenter' });
  assert.equal(tA.classList.contains('interest-source'), false);
  assert.equal(tB.classList.contains('interest-source'), true);
  assert.deepEqual(updated, ['A', 'B']);

  offA();
  offB();

  // Compound corner fallbacks in ANCHORED_CONTAINER_CSS via installAnchoredContainerQueries
  const prevCss = globalThis.CSS;
  globalThis.CSS = { supports: (prop, val) => prop === 'container-type' && val === 'anchored' };
  try {
    const headChildren = [];
    const anchorDoc = {
      head: { appendChild: (node) => headChildren.push(node) },
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
    };
    const styleEl = installAnchoredContainerQueries(anchorDoc);
    assert.ok(styleEl, 'installAnchoredContainerQueries must inject style element');
    assert.ok(styleEl.textContent.includes('@container anchored(fallback: flip-inline flip-block)'));
    assert.ok(styleEl.textContent.includes('@container anchored(fallback: flip-block flip-inline)'));
  } finally {
    if (prevCss === undefined) delete globalThis.CSS;
    else globalThis.CSS = prevCss;
  }

  // Native interestfor: 'interest' / 'loseinterest' toggle .interest-source without leaking on pointerenter,
  // while non-button triggers without 'interestForElement' still receive JS pointerenter fallback.
  const prevHtmlBtn = globalThis.HTMLButtonElement;
  globalThis.HTMLButtonElement = class MockHTMLButtonElement {};
  globalThis.HTMLButtonElement.prototype.interestForElement = null;
  try {
    const nativePop = createDomElementMock('div', { id: 'native-tip' });
    const nativeBtn = createDomElementMock('button');
    nativeBtn.interestForElement = nativePop; // 'interestForElement' in nativeBtn === true

    const nonBtnDiv = createDomElementMock('div'); // 'interestForElement' in nonBtnDiv === false

    const nativeUpdated = [];
    const offNativeBtn = attachFallbackTooltip(nativeBtn, nativePop, () => nativeUpdated.push('btn'));
    const offNonBtn = attachFallbackTooltip(nonBtnDiv, nativePop, () => nativeUpdated.push('div'), {
      startDelayMs: 0,
    });

    // pointerenter on native button must NOT add .interest-source or trigger JS fallback
    nativeBtn.dispatchEvent({ type: 'pointerenter' });
    assert.equal(nativeBtn.classList.contains('interest-source'), false);
    assert.deepEqual(nativeUpdated, []);

    // Native interest / loseinterest on popover toggles .interest-source cleanly
    nativePop.dispatchEvent({ type: 'interest', source: nativeBtn });
    assert.equal(nativeBtn.classList.contains('interest-source'), true);
    assert.deepEqual(nativeUpdated, ['btn']);
    nativePop.dispatchEvent({ type: 'loseinterest' });
    assert.equal(nativeBtn.classList.contains('interest-source'), false);

    // Non-button element lacks interestForElement -> still gets JS pointerenter fallback
    nonBtnDiv.dispatchEvent({ type: 'pointerenter' });
    assert.equal(nonBtnDiv.classList.contains('interest-source'), true);
    assert.deepEqual(nativeUpdated, ['btn', 'div']);

    offNativeBtn();
    offNonBtn();
  } finally {
    if (prevHtmlBtn === undefined) delete globalThis.HTMLButtonElement;
    else globalThis.HTMLButtonElement = prevHtmlBtn;
  }
});

// ============================================================================
// #19 Fullscreen RTS Persistent Pointer Lock over HUD & Cinematic Input Lock
// ============================================================================
test('Fullscreen RTS mode keeps pointer lock across HUD hover/clicks, routes Shift+Click & hover, and honors isInputLocked()', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevMouseEvent = globalThis.MouseEvent;
  const prevPointerEvent = globalThis.PointerEvent;

  class MockMouseEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
  }
  class MockPointerEvent extends MockMouseEvent {}
  globalThis.MouseEvent = MockMouseEvent;
  globalThis.PointerEvent = MockPointerEvent;

  const mockWindow = createEventTargetMock();
  const mockDocEl = createEventTargetMock();
  let fullscreenEl = mockDocEl;
  let pointerLockEl = null;
  let hoverTarget = null;

  const hudBtn = createDomElementMock('button', { id: 'hud-test-build-btn' });
  hudBtn.parentElement = null;
  hudBtn.closest = (sel) => (sel.includes('button') || sel.includes('.build-card') ? hudBtn : null);
  const hudEvents = [];
  for (const evt of ['pointerenter', 'pointerleave', 'click']) {
    hudBtn.addEventListener(evt, (ev) => hudEvents.push({ type: evt, shiftKey: Boolean(ev.shiftKey) }));
  }

  const mockDocument = createEventTargetMock({
    documentElement: mockDocEl,
    body: { tagName: 'BODY' },
    get fullscreenElement() {
      return fullscreenEl;
    },
    get pointerLockElement() {
      return pointerLockEl;
    },
    hidden: false,
    elementFromPoint() {
      return hoverTarget;
    },
    exitPointerLock() {
      pointerLockEl = null;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
    },
  });

  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      keyboard: {
        async lock() {},
        unlock() {},
      },
      permissions: {
        async query() {
          return { state: 'granted' };
        },
      },
    },
  });

  const canvas = createEventTargetMock({
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    requestPointerLock() {
      pointerLockEl = canvas;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
      return Promise.resolve();
    },
  });
  hoverTarget = canvas;

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 818 });
  const camera = { targetX: 50, targetZ: 50, goalTargetX: 50, goalTargetZ: 50, yaw: 0.78, height: 32 };
  const uiState = {
    selectedIds: [],
    selectedMapObject: null,
    mode: 'normal',
    placement: { active: false, type: null },
    marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
    orderMarkers: [],
  };
  let inputLocked = false;

  const controller = new InputController(canvas, {
    camera,
    getSim: () => sim,
    uiState,
    nativeRtsControls: true,
    edgeScrollEnabled: true,
    isModalOpen: () => false,
    isInputLocked: () => inputLocked,
  });

  try {
    // Even in fullscreen before pointer lock engages, RTS virtual cursor remains active
    mockWindow.dispatchEvent({ type: 'pointermove', clientX: 600, clientY: 360 });
    assert.equal(
      controller.getVirtualCursor().active,
      true,
      'Fullscreen RTS must keep virtual cursor active even pre-lock'
    );

    await controller.acquireKeyboardLock();
    await controller.requestConfinedPointer();
    assert.equal(controller.isPointerLocked(), true);

    // Moving onto a HUD button must NOT drop pointer lock and must emit synthetic hover & Shift+Click
    hoverTarget = hudBtn;
    canvas.dispatchEvent({ type: 'pointermove', movementX: 40, movementY: 20, clientX: 0, clientY: 0 });
    assert.equal(controller.isPointerLocked(), true, 'Hovering HUD in fullscreen RTS must NEVER drop pointer lock');
    assert.equal(controller.isPointerOverHud(), true);
    assert.equal(hudBtn.classList.contains('rts-virtual-hover'), true);
    assert.ok(hudEvents.some((e) => e.type === 'pointerenter'));

    canvas.dispatchEvent({
      type: 'pointerdown',
      button: 0,
      shiftKey: true,
      clientX: 0,
      clientY: 0,
      preventDefault() {},
    });
    assert.equal(controller.isPointerLocked(), true, 'Clicking HUD in fullscreen RTS must keep pointer lock active');
    assert.ok(
      hudEvents.some((e) => e.type === 'click' && e.shiftKey === true),
      'Locked HUD click must preserve shiftKey'
    );

    // Moving back onto map clears HUD hover state without dropping lock
    hoverTarget = canvas;
    canvas.dispatchEvent({ type: 'pointermove', movementX: -40, movementY: -20, clientX: 0, clientY: 0 });
    assert.equal(controller.isPointerLocked(), true);
    assert.equal(controller.isPointerOverHud(), false);
    assert.equal(hudBtn.classList.contains('rts-virtual-hover'), false);
    assert.ok(hudEvents.some((e) => e.type === 'pointerleave'));

    // Cinematic lock via isInputLocked() releases locks cleanly in update()
    inputLocked = true;
    controller.update(0.016);
    assert.equal(controller.isKeyboardLocked(), false);
    assert.equal(controller.isPointerLocked(), false);

    controller.destroy();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    if (prevMouseEvent === undefined) delete globalThis.MouseEvent;
    else globalThis.MouseEvent = prevMouseEvent;
    if (prevPointerEvent === undefined) delete globalThis.PointerEvent;
    else globalThis.PointerEvent = prevPointerEvent;
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete globalThis.navigator;
  }
});

test('Fullscreen RTS mode locks the pointer only after a pre-lock HUD click lands, and forwards locked slider clicks', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevEvent = globalThis.Event;
  const prevMouseEvent = globalThis.MouseEvent;
  const prevPointerEvent = globalThis.PointerEvent;

  class MockEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
  }
  globalThis.Event = MockEvent;
  globalThis.MouseEvent = MockEvent;
  globalThis.PointerEvent = MockEvent;

  const mockWindow = createEventTargetMock();
  const mockDocEl = createEventTargetMock();
  let pointerLockEl = null;
  let hoverTarget = null;
  const mockDocument = createEventTargetMock({
    documentElement: mockDocEl,
    body: { tagName: 'BODY' },
    get fullscreenElement() {
      return mockDocEl;
    },
    get pointerLockElement() {
      return pointerLockEl;
    },
    hidden: false,
    elementFromPoint() {
      return hoverTarget;
    },
    exitPointerLock() {
      pointerLockEl = null;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
    },
  });
  globalThis.window = mockWindow;
  globalThis.document = mockDocument;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      keyboard: { async lock() {}, unlock() {} },
      permissions: {
        async query() {
          return { state: 'granted' };
        },
      },
    },
  });

  let lockRequests = 0;
  const canvas = createEventTargetMock({
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    requestPointerLock() {
      lockRequests++;
      pointerLockEl = canvas;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
      return Promise.resolve();
    },
  });
  hoverTarget = canvas;

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 818 });
  const controller = new InputController(canvas, {
    camera: { targetX: 50, targetZ: 50, goalTargetX: 50, goalTargetZ: 50, yaw: 0.78, height: 32 },
    getSim: () => sim,
    uiState: {
      selectedIds: [],
      selectedMapObject: null,
      mode: 'normal',
      placement: { active: false, type: null },
      marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
      orderMarkers: [],
    },
    nativeRtsControls: true,
    edgeScrollEnabled: true,
    isModalOpen: () => false,
    isInputLocked: () => false,
  });
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

  try {
    mockWindow.dispatchEvent({ type: 'pointermove', clientX: 600, clientY: 360 });
    assert.equal(controller.isPointerLocked(), false);

    // A press on a HUD tab before the lock: locking at pointerdown would move the pointerup to the
    // canvas and the browser would drop the tab's click.
    const tab = createDomElementMock('button', { id: 'obs-tab' });
    mockWindow.dispatchEvent({ type: 'pointerdown', button: 0, target: tab });
    await nextTask();
    assert.equal(lockRequests, 0, 'no pointer lock while the HUD press is still down');
    mockWindow.dispatchEvent({ type: 'pointerdown', button: 0, target: tab });
    mockWindow.dispatchEvent({ type: 'pointerup', button: 0, target: tab });
    assert.equal(lockRequests, 0, 'the lock waits until the click has been dispatched');
    await nextTask();
    assert.equal(lockRequests, 1, 'the lock is requested once, after the click');
    assert.equal(controller.isPointerLocked(), true);

    // A press on the canvas itself still locks straight away.
    controller.releasePointerLock();
    mockWindow.dispatchEvent({ type: 'pointerdown', button: 0, target: canvas });
    await nextTask();
    assert.equal(lockRequests, 2);

    // Locked click on the replay range slider moves it to the virtual cursor and fires input/change.
    const slider = createDomElementMock('input', {
      id: 'obs-slider',
      rect: { left: 0, top: 600, right: 1280, bottom: 620, width: 1280, height: 20 },
    });
    slider.type = 'range';
    slider.min = '0';
    slider.max = '1000';
    slider.step = '';
    slider.value = '0';
    slider.closest = (sel) => (sel.includes('input') ? slider : null);
    const sliderEvents = [];
    for (const type of ['input', 'change', 'click']) slider.addEventListener(type, () => sliderEvents.push(type));
    hoverTarget = slider;
    controller.pointerClientX = 960;
    controller.pointerClientY = 610;
    canvas.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 0, clientY: 0, preventDefault() {} });
    assert.equal(slider.value, '750');
    assert.deepEqual(sliderEvents, ['input', 'change']);
    assert.equal(controller.isPointerLocked(), true, 'scrubbing keeps the pointer lock');

    controller.destroy();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    for (const [key, prev] of [
      ['Event', prevEvent],
      ['MouseEvent', prevMouseEvent],
      ['PointerEvent', prevPointerEvent],
    ]) {
      if (prev === undefined) delete globalThis[key];
      else globalThis[key] = prev;
    }
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    else delete globalThis.navigator;
  }
});

test('InputController normalizes HiDPI locked movementX/Y via self-calibration and clamps OS lock spikes', async () => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const makeTarget = (extra = {}) => {
    const map = new Map();
    return {
      ...extra,
      addEventListener(t, fn) {
        if (!map.has(t)) map.set(t, []);
        map.get(t).push(fn);
      },
      removeEventListener(t, fn) {
        const list = map.get(t);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(evt) {
        for (const fn of map.get(evt.type) || []) fn(evt);
      },
    };
  };

  let pointerLockEl = null;
  let canvas = null;
  const mockWindow = makeTarget({ innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2 });
  const mockDocument = {
    ...makeTarget(),
    hidden: false,
    get fullscreenElement() {
      return canvas;
    },
    get pointerLockElement() {
      return pointerLockEl;
    },
    exitPointerLock() {
      pointerLockEl = null;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
    },
  };
  canvas = makeTarget({
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    requestPointerLock() {
      pointerLockEl = canvas;
      mockDocument.dispatchEvent({ type: 'pointerlockchange' });
      return Promise.resolve();
    },
  });
  globalThis.window = mockWindow;
  globalThis.document = mockDocument;

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 901 });
  const camera = { targetX: 50, targetZ: 50, goalTargetX: 50, goalTargetZ: 50, yaw: 0.78, height: 32 };
  const makeUiState = () => ({
    selectedIds: [],
    selectedMapObject: null,
    mode: 'normal',
    placement: { active: false, type: null },
    marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
    orderMarkers: [],
  });

  try {
    // 1. Physical-pixel movementX (ratio ~ 2.0 on DPR=2) -> scale 0.5
    const ctrlPhys = new InputController(canvas, {
      camera,
      getSim: () => sim,
      uiState: makeUiState(),
      nativeRtsControls: true,
      edgeScrollEnabled: true,
    });
    mockWindow.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 100,
      clientY: 100,
      movementX: 0,
      movementY: 0,
    });
    mockWindow.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 120,
      clientY: 110,
      movementX: 40,
      movementY: 20,
    });
    await ctrlPhys.requestConfinedPointer();
    const x0 = ctrlPhys.pointerClientX;
    const y0 = ctrlPhys.pointerClientY;
    canvas.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 0,
      clientY: 0,
      movementX: 40,
      movementY: -20,
    });
    assert.equal(ctrlPhys.pointerClientX, x0 + 20, 'Physical-pixel movementX must scale by 1/DPR (0.5)');
    assert.equal(ctrlPhys.pointerClientY, y0 - 10, 'Physical-pixel movementY must scale by 1/DPR (0.5)');
    // Glitch spike > maxJump must be ignored cleanly
    canvas.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 0,
      clientY: 0,
      movementX: 5000,
      movementY: 0,
    });
    assert.equal(ctrlPhys.pointerClientX, x0 + 20, 'Extreme OS pointer-lock delta spikes must be ignored');
    ctrlPhys.destroy();

    // 2. CSS-pixel movementX (ratio ~ 1.0 on DPR=2) -> scale 1.0
    const ctrlCss = new InputController(canvas, {
      camera,
      getSim: () => sim,
      uiState: makeUiState(),
      nativeRtsControls: true,
      edgeScrollEnabled: true,
    });
    mockWindow.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 100,
      clientY: 100,
      movementX: 0,
      movementY: 0,
    });
    mockWindow.dispatchEvent({
      type: 'pointermove',
      isTrusted: true,
      clientX: 120,
      clientY: 110,
      movementX: 20,
      movementY: 10,
    });
    await ctrlCss.requestConfinedPointer();
    const cx0 = ctrlCss.pointerClientX;
    canvas.dispatchEvent({ type: 'pointermove', isTrusted: true, clientX: 0, clientY: 0, movementX: 40, movementY: 0 });
    assert.equal(ctrlCss.pointerClientX, cx0 + 40, 'CSS-pixel movementX must preserve 1.0x speed');
    ctrlCss.destroy();
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }
});

test('attachFallbackTooltip handles synthetic virtual-cursor hovers even when native interestfor is present', async () => {
  const { attachFallbackTooltip } = await import('../src/ui/popoverHelpers.js');
  const prevHtmlButton = globalThis.HTMLButtonElement;
  function MockHtmlButtonElement() {}
  MockHtmlButtonElement.prototype = { interestForElement: null };
  globalThis.HTMLButtonElement = MockHtmlButtonElement;

  const makeEl = (id) => {
    const listeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    return Object.assign(Object.create(MockHtmlButtonElement.prototype), {
      id,
      dataset: {},
      style: {
        setProperty() {},
        removeProperty() {},
      },
      offsetWidth: 280,
      offsetHeight: 120,
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        contains: (c) => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      hasAttribute: (k) => attrs.has(k),
      removeAttribute: (k) => attrs.delete(k),
      getBoundingClientRect: () => ({ left: 900, top: 200, right: 980, bottom: 260, width: 80, height: 60 }),
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(evt) {
        for (const fn of listeners.get(evt.type) || []) fn(evt);
      },
    });
  };

  try {
    const trigger = makeEl('prod-droid-btn');
    const popover = makeEl('build-info-card');
    let updates = 0;
    const cleanup = attachFallbackTooltip(
      trigger,
      popover,
      () => {
        updates++;
      },
      { startDelayMs: 0, endDelayMs: 5 }
    );

    // Real trusted OS pointerenter is deferred to Chrome's native interestfor
    trigger.dispatchEvent({ type: 'pointerenter', isTrusted: true });
    assert.equal(updates, 0, 'Trusted pointerenter defers to native interestfor');
    assert.equal(popover.classList.contains('is-open'), false);

    // Synthetic Fullscreen RTS virtual-cursor pointerenter opens the info card
    trigger.dispatchEvent({ type: 'pointerenter', isTrusted: false });
    assert.equal(updates, 1, 'Synthetic virtual-cursor hover must render HUD info card');
    assert.equal(trigger.classList.contains('interest-source'), true);
    assert.equal(popover.classList.contains('is-open'), true);

    trigger.dispatchEvent({ type: 'pointerleave', isTrusted: false });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(popover.classList.contains('is-open'), false, 'Synthetic pointerleave closes HUD info card');
    cleanup();
  } finally {
    if (prevHtmlButton === undefined) delete globalThis.HTMLButtonElement;
    else globalThis.HTMLButtonElement = prevHtmlButton;
  }
});

// The jukebox button carries `anchor-name: --anchor-music-picker` and a ribbon tooltip. When the tooltip claimed the
// button it wrote an inline `anchor-name: --hud-active-anchor` over that name, so the open jukebox lost its anchor and
// fell to the top-left corner of the viewport.
test('ribbon tooltip keeps a trigger’s own anchor-name so its popover stays anchored', async () => {
  const { attachFallbackTooltip } = await import('../src/ui/popoverHelpers.js');
  const prevCss = globalThis.CSS;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  const prevHtmlButton = globalThis.HTMLButtonElement;
  const sheetAnchor = new Map();
  // Interest invokers exist, but the mock triggers lack `interestForElement`, so pointer and focus fallbacks still run.
  globalThis.HTMLButtonElement = class MockHTMLButtonElement {};
  globalThis.HTMLButtonElement.prototype.interestForElement = null;
  globalThis.CSS = {
    supports: (prop) => prop === 'position-area' || prop === 'anchor-name',
  };
  // Inline style wins over the stylesheet, as in the browser cascade.
  globalThis.getComputedStyle = (el) => ({
    getPropertyValue: (prop) =>
      prop === 'anchor-name' ? el.style.getPropertyValue('anchor-name') || sheetAnchor.get(el) || 'none' : '',
  });
  try {
    const tooltip = createDomElementMock('div', { id: 'hud-tooltip-popover' });
    const musicBtn = createDomElementMock('button', { id: 'btn-music-picker' });
    const speedBtn = createDomElementMock('button', { id: 'btn-speed' });
    sheetAnchor.set(musicBtn, '--anchor-music-picker');
    const opts = { placement: 'bottom', startDelayMs: 0, endDelayMs: 0, sweepWindowMs: 300 };
    const offMusic = attachFallbackTooltip(musicBtn, tooltip, null, opts);
    const offSpeed = attachFallbackTooltip(speedBtn, tooltip, null, opts);
    const anchorNames = (el) =>
      getComputedStyle(el)
        .getPropertyValue('anchor-name')
        .split(',')
        .map((n) => n.trim());

    musicBtn.dispatchEvent({ type: 'pointerenter' });
    assert.equal(tooltip.classList.contains('is-open'), true);
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker', '--hud-active-anchor']);

    // Showing the same trigger again does not repeat the shared name.
    musicBtn.dispatchEvent({ type: 'focusin' });
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker', '--hud-active-anchor']);

    // Sweeping to a trigger with no anchor of its own hands it the bare name and gives the jukebox button its own back.
    speedBtn.dispatchEvent({ type: 'pointerenter' });
    assert.deepEqual(anchorNames(speedBtn), ['--hud-active-anchor']);
    assert.equal(musicBtn.style.getPropertyValue('anchor-name'), '');
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker']);

    // The native `interest` path writes the same merged name.
    tooltip.dispatchEvent({ type: 'interest', source: musicBtn });
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker', '--hud-active-anchor']);
    tooltip.dispatchEvent({ type: 'toggle', newState: 'closed' });
    assert.equal(musicBtn.style.getPropertyValue('anchor-name'), '');
    assert.deepEqual(anchorNames(musicBtn), ['--anchor-music-picker']);

    offMusic();
    offSpeed();
  } finally {
    if (prevCss === undefined) delete globalThis.CSS;
    else globalThis.CSS = prevCss;
    if (prevGetComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevGetComputedStyle;
    if (prevHtmlButton === undefined) delete globalThis.HTMLButtonElement;
    else globalThis.HTMLButtonElement = prevHtmlButton;
  }
});

// ============================================================================
// #101 WebMCP WorldGraph routes, place descriptions, FoW-clean geography & dev-only audit_map
// ============================================================================
test('WebMcpBridge exposes FoW-clean worldGraph geography, find_route, describe_place, rule objectives, and dev-only audit_map (#101)', async () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 202 });
  const registered = new Map();
  const mockModelContext = {
    registerTool(tool, { signal }) {
      registered.set(tool.name, { tool, signal });
      signal.addEventListener('abort', () => registered.delete(tool.name));
    },
  };
  const bridge = new WebMcpBridge({
    modelContext: mockModelContext,
    getSim: () => sim,
    getLocalTeam: () => 0,
  });
  assert.equal(bridge.syncMatchState({ inMatch: true, modalOpen: false }), true);

  // Prepare deterministic FoW state: keep only ownYard radius explored, fog everything else
  sim.fog.grid.fill(FOG_UNEXPLORED);
  const ownYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(ownYard);
  const ownTx = Math.floor(ownYard.x / TILE_SIZE);
  const ownTz = Math.floor(ownYard.z / TILE_SIZE);
  const revealDisk = (cx, cz, r = 6) => {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (tx >= 0 && tz >= 0 && tx < sim.fog.size && tz < sim.fog.size) {
          sim.fog.grid[tz * sim.fog.size + tx] = FOG_VISIBLE;
        }
      }
    }
  };
  revealDisk(ownTx, ownTz, 7);

  // Find a scene site & a hazard on the far side of the map and ensure they are fogged
  const farTx = sim.fog.size - 12;
  const farTz = sim.fog.size - 12;
  sim.map.vignettes = sim.map.vignettes || [];
  sim.map.vignettes.push({
    id: 'secret_fog_vignette',
    name: 'Shadowed Vault Vignette',
    kind: 'ruin',
    tx: farTx,
    tz: farTz,
    x: (farTx + 0.5) * TILE_SIZE,
    z: (farTz + 0.5) * TILE_SIZE,
  });
  sim.map.sceneSites = sim.map.sceneSites || [];
  sim.map.sceneSites.push({
    id: 'secret_fog_site',
    kitId: 'cooling_tower_ruin',
    name: 'Hidden Reactor Ruin',
    zone: 'industrial_fringe',
    state: 'ruined',
    tier: 'major',
    blocking: 'offLane',
    access: 'none',
    tx: farTx,
    tz: farTz,
    x: (farTx + 0.5) * TILE_SIZE,
    z: (farTz + 0.5) * TILE_SIZE,
    yaw: 0,
    footprint: [4, 4],
    placeId: null,
    spurLinkId: null,
    utilityLinkIds: [],
    propIds: [],
  });
  sim.hazards = sim.hazards || {};
  sim.hazards.cryoLeaks = [
    ...(sim.hazards.cryoLeaks || []),
    { id: 'fogged_cryo_hazard', tx: farTx, tz: farTz, x: (farTx + 0.5) * TILE_SIZE, z: (farTz + 0.5) * TILE_SIZE },
  ];
  // Add an explored hazard near ownYard to verify explored hazards ARE present
  sim.hazards.stealthParks = [
    ...(sim.hazards.stealthParks || []),
    {
      id: 'explored_stealth_park',
      tx: ownTx + 2,
      tz: ownTz + 2,
      x: (ownTx + 2.5) * TILE_SIZE,
      z: (ownTz + 2.5) * TILE_SIZE,
    },
  ];

  // Unexplored scene place in worldGraph must also be omitted from geography & routing
  const hiddenScenePlaceId = sim.map.worldGraph.places.length;
  sim.map.worldGraph.places.push({
    id: hiddenScenePlaceId,
    kind: 'scene',
    tx: farTx,
    tz: farTz,
    name: 'Hidden Reactor Ruin',
  });

  // Rule site: hidden in fog -> omitted from get_map_objectives; revealed -> included
  sim.map.sceneSites.push({
    id: 'rule_fog_site',
    kitId: 'relay_mast',
    name: 'North Relay Mast',
    zone: 'energy_belt',
    state: 'intact',
    tier: 'major',
    blocking: 'offLane',
    access: 'none',
    tx: farTx - 2,
    tz: farTz - 2,
    x: (farTx - 1.5) * TILE_SIZE,
    z: (farTz - 1.5) * TILE_SIZE,
    yaw: 0,
    footprint: [3, 3],
    placeId: null,
    spurLinkId: null,
    utilityLinkIds: [],
    propIds: [],
    rule: { host: 'relay' },
  });

  const geoFogged = JSON.parse(await registered.get('get_sector_geography').tool.execute({}));
  assert.equal(geoFogged.ok, true);
  assert.equal(
    geoFogged.vignettes.some((v) => v.id === 'secret_fog_vignette'),
    false,
    'Unexplored vignettes must be omitted completely'
  );
  assert.equal(
    geoFogged.sceneSites.some((s) => s.id === 'secret_fog_site'),
    false,
    'Unexplored sceneSites must be omitted completely'
  );
  assert.equal(
    geoFogged.places.some((p) => p.name === 'Hidden Reactor Ruin'),
    false,
    'Unexplored scene places must be omitted from worldGraph places'
  );
  assert.equal(
    geoFogged.hazards.cryoLeaks.some((h) => h.id === 'fogged_cryo_hazard'),
    false,
    'Unexplored hazards must be omitted completely'
  );
  assert.equal(
    geoFogged.hazards.stealthParks.some((h) => h.id === 'explored_stealth_park'),
    true,
    'Explored hazards must appear'
  );
  // Only explored places are listed, so every listed place, link end and crossing is on explored ground.
  const exploredAt = (tx, tz) => sim.fog.grid[Math.floor(tz) * sim.fog.size + Math.floor(tx)] !== FOG_UNEXPLORED;
  assert.ok(geoFogged.places.every((p) => exploredAt(p.tx, p.tz)));
  const listedNames = new Set(geoFogged.places.map((p) => p.name));
  assert.ok(geoFogged.links.every((l) => listedNames.has(l.fromName) && listedNames.has(l.toName)));
  assert.ok(geoFogged.crossings.every((c) => exploredAt(c.tx, c.tz)));

  const objFogged = JSON.parse(await registered.get('get_map_objectives').tool.execute({}));
  assert.equal(
    objFogged.ruleSites.some((r) => r.id === 'rule_fog_site'),
    false,
    'Fogged rule kits must be omitted from get_map_objectives'
  );

  // Reveal the rule site and verify it appears in get_map_objectives
  revealDisk(farTx - 2, farTz - 2, 2);
  const objRevealed = JSON.parse(await registered.get('get_map_objectives').tool.execute({}));
  assert.equal(
    objRevealed.ruleSites.some((r) => r.id === 'rule_fog_site'),
    true,
    'Visible rule kits must appear in get_map_objectives'
  );

  // find_route: rejects numeric IDs & unexplored scene names; routes between two canonical base/district names
  const idRouteRes = JSON.parse(await registered.get('find_route').tool.execute({ from: '0', to: '1' }));
  assert.equal(idRouteRes.ok, false);
  assert.match(idRouteRes.error, /canonical place name/i);

  // Give the hidden place a road, so only the fog gate can refuse the route. The rule-site reveal above
  // also uncovered its corner, so fog it again first.
  for (let tz = farTz - 4; tz < sim.fog.size; tz++) {
    for (let tx = farTx - 4; tx < sim.fog.size; tx++) sim.fog.grid[tz * sim.fog.size + tx] = FOG_UNEXPLORED;
  }
  const linkFrom = sim.map.worldGraph.places[0];
  sim.map.worldGraph.links.push({
    id: sim.map.worldGraph.links.length,
    from: linkFrom.id,
    to: hiddenScenePlaceId,
    cls: 'arterial',
    state: 'intact',
    path: [
      [linkFrom.tx, linkFrom.tz],
      [farTx, farTz],
    ],
    crossings: [],
  });
  const fogRouteRes = JSON.parse(
    await registered.get('find_route').tool.execute({
      from: linkFrom.name,
      to: 'Hidden Reactor Ruin',
    })
  );
  assert.equal(fogRouteRes.ok, false);
  assert.match(fogRouteRes.error, /Unknown or unexplored place "Hidden Reactor Ruin"/);

  const basePlaces = sim.map.worldGraph.places.filter((p) => p.kind === 'base');
  assert.ok(basePlaces.length >= 2);
  // Unexplored places follow the minimap rule: a route to a fogged base fails like an unknown name.
  const fogBaseRes = JSON.parse(
    await registered.get('find_route').tool.execute({ from: basePlaces[0].name, to: basePlaces[1].name })
  );
  const unknownRes = JSON.parse(
    await registered.get('find_route').tool.execute({ from: basePlaces[0].name, to: 'No Such Place' })
  );
  assert.equal(fogBaseRes.ok, false);
  assert.equal(fogBaseRes.error.replace(basePlaces[1].name, 'X'), unknownRes.error.replace('No Such Place', 'X'));
  // Once every graph place has been explored, the base-to-base route resolves.
  for (const p of sim.map.worldGraph.places) revealDisk(p.tx, p.tz, 0);
  const routeRes = JSON.parse(
    await registered.get('find_route').tool.execute({
      from: basePlaces[0].name,
      to: basePlaces[1].name,
    })
  );
  assert.equal(routeRes.ok, true);
  assert.ok(Array.isArray(routeRes.linkChain) && routeRes.linkChain.length > 0);
  assert.ok(Array.isArray(routeRes.crossings));
  assert.ok(routeRes.totalPathLengthTiles > 0 && routeRes.totalPathLengthWorld > 0);

  // describe_place: returns zone, lore, nearby resources, and omits unexplored secrets
  const nearbyPlace =
    sim.map.worldGraph.places.find((p) => p.kind === 'base' && Math.hypot(p.tx - ownTx, p.tz - ownTz) < 12) ||
    basePlaces[0];
  revealDisk(nearbyPlace.tx, nearbyPlace.tz, 6);
  sim.caches = sim.caches || { caches: [], vaults: [] };
  sim.caches.caches = [
    ...(sim.caches.caches || []),
    {
      id: 'visible_cache_near',
      kind: 'credits',
      x: (nearbyPlace.tx + 1.5) * TILE_SIZE,
      z: (nearbyPlace.tz + 1.5) * TILE_SIZE,
      collected: false,
    },
    {
      id: 'fogged_cache_near',
      kind: 'credits',
      x: (nearbyPlace.tx + 10.5) * TILE_SIZE,
      z: (nearbyPlace.tz + 10.5) * TILE_SIZE,
      collected: false,
    },
  ];
  const descRes = JSON.parse(await registered.get('describe_place').tool.execute({ name: nearbyPlace.name }));
  assert.equal(descRes.ok, true);
  assert.ok(typeof descRes.zone === 'string' && descRes.zone.length > 0);
  assert.ok(typeof descRes.lore === 'string' && descRes.lore.length > 0);
  assert.equal(
    descRes.nearbySecrets.caches.some((c) => c.id === 'visible_cache_near'),
    true
  );
  assert.equal(
    descRes.nearbySecrets.caches.some((c) => c.id === 'fogged_cache_near'),
    false,
    'Unexplored secrets near a place must be omitted when fogged'
  );

  // audit_map dev-only check
  assert.equal(registered.get('audit_map')?.tool.annotations?.readOnlyHint, true);
  const auditRes = JSON.parse(await registered.get('audit_map').tool.execute({}));
  assert.equal(auditRes.ok, true);
  assert.ok(auditRes.signTruth && typeof auditRes.signTruth.passed === 'boolean');

  // When allowDevTools is false (simulating prod guard), audit_map is absent
  const prodRegistered = new Map();
  const prodBridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        prodRegistered.set(tool.name, tool);
      },
    },
    getSim: () => sim,
    allowDevTools: false,
  });
  prodBridge.syncMatchState({ inMatch: true, modalOpen: false });
  assert.equal(prodRegistered.has('audit_map'), false, 'audit_map must be absent when dev tools are disabled');

  // The shipped gate: a production build (import.meta.env.DEV false) registers no audit_map, even with
  // the runtime option left at its default.
  const { vi } = await import('vitest');
  vi.stubEnv('DEV', false);
  const shippedRegistered = new Map();
  const shippedBridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        shippedRegistered.set(tool.name, tool);
      },
    },
    getSim: () => sim,
  });
  try {
    shippedBridge.syncMatchState({ inMatch: true, modalOpen: false });
    assert.equal(shippedRegistered.has('find_route'), true);
    assert.equal(shippedRegistered.has('audit_map'), false, 'audit_map must be absent from a production build');
  } finally {
    shippedBridge.destroy();
    vi.unstubAllEnvs();
  }

  prodBridge.destroy();
  bridge.destroy();
});

// ============================================================================
// #102 Prompt API copy grounded in canonical map place names & authored fallbacks
// ============================================================================
test('LocalAiManager grounds signage batch, ticker, banter & debrief in canonical place names with strict schemas, samplingMode, and zero src/game leaks (#102)', async () => {
  // 1. Offline fallbacks across all 6 SignTone themes weave canonical place names and obey max slot lengths
  const sampleInput = {
    mapId: 'rustbasin',
    mapName: 'Rustbasin Fringe',
    faction: 'ironbloom',
    districtNames: ['Slag Quarter', 'Cinder Market'],
    landmarkNames: ['Cooling Tower Nine', 'Vesper Viaduct'],
    sites: [
      {
        id: 'site_tower',
        name: 'Cooling Tower Nine',
        kitId: 'cooling_tower_ruin',
        zone: 'industrial_fringe',
        authoredLore: 'Collapsed hyperbolic condenser venting bitter coolant mist.',
      },
      {
        id: 'site_viaduct',
        name: 'Vesper Viaduct',
        kitId: 'ruined_overpass',
        zone: 'border',
        authoredLore: 'Sheared highway deck overlooking the basin approach.',
      },
    ],
  };

  for (const tone of ['corporate', 'industrial', 'frontier', 'bio', 'military', 'blackout']) {
    const res = buildDeterministicMatchSignageCopy({ ...sampleInput, signTone: tone });
    assert.equal(res.source, 'fallback');
    assert.equal(res.themeTone, tone);
    assert.ok(res.tickerLines.length >= 2 && res.adSlogans.length >= 2 && res.shopNames.length >= 2);
    for (const line of res.tickerLines) {
      assert.ok(line.length <= AI_COPY_SLOT_LIMITS.tickerHeadline, `${tone} ticker exceeds max length`);
    }
    for (const ad of res.adSlogans) {
      assert.ok(ad.length <= AI_COPY_SLOT_LIMITS.adSlogan, `${tone} ad exceeds max length`);
    }
    for (const shop of res.shopNames) {
      assert.ok(shop.length <= AI_COPY_SLOT_LIMITS.shopName, `${tone} shop exceeds max length`);
    }
    assert.ok(res.siteLore['Cooling Tower Nine'] && res.siteLore['site_tower']);
    assert.ok(res.siteLore['Cooling Tower Nine'].length <= AI_COPY_SLOT_LIMITS.siteLore);
    const combinedPlaces = [...res.tickerLines, ...res.adSlogans].join(' ');
    assert.ok(
      combinedPlaces.includes('SLAG QUARTER') || combinedPlaces.includes('COOLING TOWER NINE'),
      `${tone} fallback must ground copy in canonical place names`
    );
  }

  // Deterministic sector ticker weaves landmarkNames + respects 76-char limit
  const tickerOffline = buildDeterministicSectorHeadline({
    mapName: 'Rustbasin Fringe',
    districtNames: ['Slag Quarter'],
    landmarkNames: ['Cooling Tower Nine'],
    activeDisaster: 'ion_storm',
    matchTimeSec: 36,
  });
  assert.equal(tickerOffline.source, 'fallback');
  assert.ok(tickerOffline.headline.includes('COOLING TOWER NINE'));
  assert.ok(tickerOffline.headline.length <= AI_COPY_SLOT_LIMITS.tickerHeadline);

  // Deterministic debrief weaves placeKillCounts hotspots
  const debriefOffline = buildDeterministicOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    mapName: 'Rustbasin Fringe',
    placeNames: ['Slag Quarter', 'Cooling Tower Nine'],
    placeKillCounts: [
      { placeName: 'Vesper Viaduct', kills: 11, losses: 2 },
      { placeName: 'Slag Quarter', kills: 4, losses: 1 },
    ],
    durationSec: 300,
    creditsHarvested: 8000,
    enemiesDestroyed: 15,
    unitsLost: 3,
    buildingsBuilt: 7,
  });
  assert.equal(debriefOffline.source, 'fallback');
  assert.ok(debriefOffline.turningPoint.includes('Vesper Viaduct') && debriefOffline.turningPoint.includes('11'));
  assert.ok(debriefOffline.strengths.some((s) => s.includes('Vesper Viaduct')));

  // 2. Online mock LanguageModel: every prompt carries responseConstraint; samplingMode is a create() option
  // (one session per mode), never a prompt() one, and raw temperature/topK are never passed.
  const recordedCalls = [];
  const mockLanguageModel = {
    async availability() {
      return 'available';
    },
    async create(createOpts) {
      assert.equal('temperature' in (createOpts || {}), false, 'create() must not pass raw temperature');
      assert.equal('topK' in (createOpts || {}), false, 'create() must not pass raw topK');
      const mode = createOpts?.samplingMode ?? null;
      return {
        async clone() {
          return {
            async prompt(promptText, opts) {
              recordedCalls.push({ promptText, opts, mode });
              assert.ok(opts?.responseConstraint, 'Every prompt call must pass responseConstraint');
              assert.equal('samplingMode' in (opts || {}), false, 'samplingMode belongs to create()');
              assert.equal('temperature' in (opts || {}), false, 'prompt() must not pass raw temperature');
              assert.equal('topK' in (opts || {}), false, 'prompt() must not pass raw topK');

              if (opts.responseConstraint === SIGNAGE_BATCH_JSON_SCHEMA) {
                return JSON.stringify({
                  tickerLines: [
                    'AURELIA WIRE // CONVOY SURGE REPORTED ACROSS VESPER VIADUCT & SLAG QUARTER',
                    'NEON EXCHANGE // COOLING TOWER NINE SUBSTATION ROUTING +22% SURPLUS',
                  ],
                  adSlogans: ['CHROME OPTICS // SEE PAST VESPER VIADUCT', 'SLAG-CAST STEEL IN SLAG QUARTER'],
                  shopNames: ['VESPER RAMEN SYNTH', 'SLAG ARC WELDING'],
                  siteLore: [
                    {
                      siteName: 'Cooling Tower Nine',
                      lore: 'Twin floodlights pierce coolant steam rising beside Slag Quarter.',
                    },
                  ],
                });
              }
              if (opts.responseConstraint === TICKER_JSON_SCHEMA) {
                return JSON.stringify({
                  headline: 'ORBITAL ALERT // HEAVY ARMOR SPOTTED AT COOLING TOWER NINE APPROACH',
                });
              }
              if (opts.responseConstraint === BANTER_JSON_SCHEMA) {
                return JSON.stringify({
                  text: 'Union armor rolling past Slag Quarter — keep harvesters covered!',
                });
              }
              if (opts.responseConstraint === DEBRIEF_JSON_SCHEMA) {
                return JSON.stringify({
                  headline: 'Vesper Viaduct Secured',
                  tacticalGrade: 'S',
                  turningPoint: 'Decisive armor ambush at Vesper Viaduct broke the enemy flank.',
                  strengths: ['Controlled Vesper Viaduct with 11 kills'],
                  improvements: ['Expand earlier to Slag Quarter'],
                  commanderSignoff: 'Steel holds.',
                });
              }
              throw new Error('Unexpected schema');
            },
            destroy() {},
          };
        },
        destroy() {},
      };
    },
  };

  const ai = new LocalAiManager({ LanguageModel: mockLanguageModel });
  const batch = await ai.generateMatchSignageCopyBatch({ ...sampleInput, signTone: 'corporate' });
  assert.equal(batch.source, 'ai');
  assert.equal(recordedCalls.length, 1, 'Signage batch must execute in ONE prompt call');
  assert.equal(recordedCalls[0].mode, 'creative', 'ads and shop names use the creative session');
  assert.ok(batch.tickerLines[0].includes('VESPER VIADUCT'));
  assert.ok(batch.siteLore['site_tower'].includes('Slag Quarter'));
  // The place names reach the model: they are in the prompt text, not only in the mock's reply.
  assert.ok(recordedCalls[0].promptText.includes('Cooling Tower Nine'));
  assert.ok(recordedCalls[0].promptText.includes('Slag Quarter'));

  const tickerAi = await ai.generateSectorTickerHeadline({
    mapName: 'Rustbasin Fringe',
    districtNames: ['Slag Quarter'],
    landmarkNames: ['Cooling Tower Nine'],
  });
  assert.equal(tickerAi.source, 'ai');
  assert.equal(recordedCalls[1].mode, 'creative');
  assert.ok(recordedCalls[1].promptText.includes('Cooling Tower Nine'));

  const banterAi = await ai.generateFactionBanter({
    faction: 'ironbloom',
    event: 'match_start',
    context: { placeNames: ['Slag Quarter'] },
  });
  assert.equal(banterAi.source, 'ai');
  assert.equal(recordedCalls[2].mode, 'creative');
  assert.ok(recordedCalls[2].promptText.includes('Slag Quarter'), 'banter context reaches the prompt');

  const debriefAi = await ai.generateOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    placeNames: ['Vesper Viaduct', 'Slag Quarter'],
    placeKillCounts: [{ placeName: 'Vesper Viaduct', kills: 11, losses: 2 }],
  });
  assert.equal(debriefAi.source, 'ai');
  assert.equal(recordedCalls[3].mode, 'predictable');
  assert.ok(recordedCalls[3].promptText.includes('Vesper Viaduct: 11 enemy losses seen'));
  assert.ok(debriefAi.turningPoint.includes('Vesper Viaduct'));

  // 3. Zero src/ai/ imports inside src/game/
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const gameDir = path.join(rootDir, 'src/game');
  const walkTs = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTs(full));
      else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
    }
    return out;
  };
  const srcAiDir = path.join(rootDir, 'src/ai') + path.sep;
  for (const file of walkTs(gameDir)) {
    const src = fs.readFileSync(file, 'utf8');
    const importMatches = src.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g);
    for (const match of importMatches) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      assert.equal(
        resolved.startsWith(srcAiDir) || resolved === path.join(rootDir, 'src/ai/localAi.js'),
        false,
        `${path.relative(rootDir, file)} must NOT import from src/ai/ (found ${spec})`
      );
    }
  }

  ai.destroy();
});

test('Observer gate: replay viewers and spectating hosts cannot surrender (#123)', async () => {
  const { ObserverGate } = await import('../src/game/observerGate.js');
  const state = { playbackActive: false, spectatorHost: false, localTeam: 0 };
  const gate = new ObserverGate(() => state);
  assert.equal(gate.canSurrender(false), true, 'a player with a team can surrender a running match');
  assert.equal(gate.canSurrender(true), false, 'nothing to surrender once the match is over');
  state.playbackActive = true;
  assert.equal(gate.canSurrender(false), false, 'a replay viewer cannot surrender');
  state.playbackActive = false;
  state.spectatorHost = true;
  assert.equal(gate.canSurrender(false), false, 'a spectating host cannot surrender');
  state.spectatorHost = false;
  state.localTeam = -1;
  assert.equal(gate.canSurrender(false), false, 'a client with no team cannot surrender');

  // The surrender handler asks the gate before it surrenders, toasts or sends the chat line.
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  const body = mainSrc.slice(mainSrc.indexOf('const handleSurrender = () => {'));
  const guard = body.indexOf('observerGate.canSurrender(');
  assert.ok(guard > 0 && guard < body.indexOf('surrenderTeam'), 'the gate is asked first');
  // The command menu's two-step surrender is offered only when the gate allows it.
  assert.match(
    mainSrc,
    /canSurrender: !replayManager\.playback && observerGate\.canSurrender\(Boolean\(sim\?\.gameOver\)\)/
  );
});

test('Observer gate: replay playback and spectator hosts refuse every local command path, with or without a fog POV (#123)', async () => {
  const { ObserverGate, createPovSimView, PovViewCache, isVoiceActionAllowedWhileObserving } =
    await import('../src/game/observerGate.js');
  const { computeSimCheckpointHash } = await import('../src/game/replayManager.js');

  // 1. One flag: playback (playing, paused, seeking or ended), spectator host, or no local team.
  const state = { playbackActive: false, spectatorHost: false, localTeam: 0 };
  const gate = new ObserverGate(() => state);
  assert.equal(gate.isObserving(), false, 'a player with a team commands normally');
  state.playbackActive = true;
  assert.equal(gate.isObserving(), true, 'replay playback observes whether it is playing or paused');
  state.playbackActive = false;
  state.spectatorHost = true;
  assert.equal(gate.isObserving(), true, 'a spectator host observes');
  state.spectatorHost = false;
  state.localTeam = -1;
  assert.equal(gate.isObserving(), true, 'no local team observes');

  // 2. The POV is a render view: the sim's localTeam, playerTeam and fog never change.
  const sim = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 505,
    localTeam: -1,
    slots: [
      { faction: 'ironbloom', isHuman: true },
      { faction: 'glassbone', isHuman: true },
    ],
  });
  const simFog = sim.fog;
  const pov = createPovSimView(sim, 1);
  assert.equal(pov.view.localTeam, 1);
  assert.equal(pov.view.playerTeam, 1);
  assert.notEqual(pov.view.fog, simFog);
  assert.deepEqual(Array.from(pov.view.fog.grid), Array.from(sim.teamFogs[1].grid));
  pov.view.localTeam = 0;
  pov.view.propsDirty = true;
  assert.equal(sim.localTeam, -1, 'POV never writes sim.localTeam');
  assert.equal(sim.playerTeam ?? -1, -1);
  assert.equal(sim.fog, simFog, 'POV never swaps sim.fog');
  assert.equal(sim.propsDirty, true, 'render-side dirty flags still reach the sim');
  const cache = new PovViewCache();
  assert.equal(cache.get(sim, 1), cache.get(sim, 1), 'one view per sim and team');

  // 3. Every input path is refused while read-only, with units of a POV team selected.
  const calls = [];
  for (const key of Object.getOwnPropertyNames(Object.getPrototypeOf(sim))) {
    if (!/^(issue|queue|place|sell|repair|toggle|execute|cancel|upgrade|setRally|launch|deploy|pack)/.test(key))
      continue;
    if (typeof sim[key] !== 'function') continue;
    const orig = sim[key].bind(sim);
    sim[key] = (...args) => {
      calls.push(key);
      return orig(...args);
    };
  }
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const mockWindow = createEventTargetMock();
  globalThis.window = mockWindow;
  globalThis.document = createEventTargetMock({ documentElement: createEventTargetMock() });
  const canvas = createEventTargetMock({
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  });
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  const tank = sim.spawnUnit(1, 'tank', yard.x + 6, yard.z);
  const enemy = sim.spawnUnit(0, 'tank', yard.x + 12, yard.z);
  const uiState = {
    selectedIds: [tank.id, yard.id],
    selectedMapObject: null,
    mode: 'normal',
    placement: { active: true, type: 'power', tx: yard.tx + 8, tz: yard.tz, valid: true },
    marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
    orderMarkers: [],
  };
  const dispatched = [];
  const controller = new InputController(canvas, {
    camera: { targetX: 50, targetZ: 50, goalTargetX: 50, goalTargetZ: 50, yaw: 0.78, height: 32, jumpTo() {} },
    getSim: () => pov.view,
    uiState,
    dispatchCommand: (cmd, payload) => {
      dispatched.push({ cmd, payload });
      return false;
    },
  });
  try {
    controller.setReadOnly(true);
    const hashBefore = computeSimCheckpointHash(sim);
    controller.screenToWorld = () => ({ wx: enemy.x, wz: enemy.z });
    for (const code of ['KeyZ', 'KeyS', 'KeyA', 'KeyP', 'KeyX', 'KeyH', 'Delete']) {
      mockWindow.dispatchEvent({ type: 'keydown', code, preventDefault() {} });
      mockWindow.dispatchEvent({ type: 'keyup', code, preventDefault() {} });
    }
    controller._handleRightClick({ shiftKey: false });
    controller._issueAttackMoveAtPointer({ shiftKey: false });
    controller._issuePatrolAtPointer({ shiftKey: false });
    controller._confirmPlacement();
    controller._castPowerAtPointer('catalyst_strike');
    controller._castCalldownAtPointer('reconSweep');
    controller._issueRallyAtPointer();
    controller._repairAtPointer();
    controller._sellAtPointer();
    controller._setRally(sim, [yard.id], enemy.x, enemy.z);
    assert.equal(controller._getLocalTeam(pov.view), -1, 'read-only input owns no team');
    assert.deepEqual(dispatched, [], 'no command leaves read-only input');
    assert.deepEqual(calls, [], 'no sim mutation runs from read-only input');
    assert.equal(yard.rallyPoint ?? null, null);
    for (let i = 0; i < 20; i++) sim.step(1 / 20);
    const ref = new Simulation({
      mapId: 'rustbasin',
      enableAI: false,
      seed: 505,
      localTeam: -1,
      slots: [
        { faction: 'ironbloom', isHuman: true },
        { faction: 'glassbone', isHuman: true },
      ],
    });
    ref.spawnUnit(1, 'tank', yard.x + 6, yard.z);
    ref.spawnUnit(0, 'tank', yard.x + 12, yard.z);
    assert.equal(computeSimCheckpointHash(ref), hashBefore);
    for (let i = 0; i < 20; i++) ref.step(1 / 20);
    assert.equal(computeSimCheckpointHash(sim), computeSimCheckpointHash(ref), 'observer input left the sim as it was');
  } finally {
    controller.destroy?.();
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
  }

  // 4. WebMCP refuses while observing, paused or not.
  const registered = new Map();
  const mcpDispatched = [];
  let paused = false;
  const bridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        registered.set(tool.name, tool);
      },
    },
    getSim: () => sim,
    getLocalTeam: () => 1,
    isPaused: () => paused,
    isObserving: () => true,
    dispatchCommand: (cmd, payload) => {
      mcpDispatched.push({ cmd, payload });
      return true;
    },
  });
  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  for (const p of [false, true]) {
    paused = p;
    const res = JSON.parse(await registered.get('surrender').execute({}));
    assert.equal(res.ok, false);
    assert.match(res.error, /observer|replay|paused/i);
  }
  assert.deepEqual(mcpDispatched, []);
  bridge.destroy();

  // 5. Voice: only camera, selection, pause and audio actions are allowed while observing.
  for (const a of [
    'train',
    'build',
    'stop',
    'retreat',
    'attackMove',
    'power',
    'upgradeYard',
    'cancelBuild',
    'packOrDeploy',
  ]) {
    assert.equal(isVoiceActionAllowedWhileObserving(a), false, `voice "${a}" is an order`);
  }
  for (const a of ['selectAllArmy', 'cameraHome', 'pause', 'toggleMute']) {
    assert.equal(isVoiceActionAllowedWhileObserving(a), true);
  }

  // 6. main.ts: every local command entry point asks the gate first.
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  const entry = (re) => {
    const m = mainSrc.match(re);
    assert.ok(m, `entry point ${re} exists`);
    return mainSrc.slice(m.index, m.index + 400);
  };
  assert.match(entry(/const dispatchCommand = \(/), /isObserving\(\)/);
  assert.match(entry(/const triggerProductionClick = \(/), /isObserving\(\)/);
  assert.match(entry(/const activatePower = \(/), /isObserving\(\)/);
  assert.match(entry(/const runPlayerCommand = \(/), /isObserving\(\)/);
  assert.match(entry(/const handleVoiceCommand = \(/), /isObserving\(\)/);
  assert.match(entry(/onIssueMove: \(/), /isObserving\(\)/);
  assert.match(entry(/webMcp = new WebMcpBridge\(/), /isObserving\(\)/);
  assert.doesNotMatch(mainSrc, /sim\.localTeam = idx|sim\.playerTeam = idx|sim\.fog = targetFog/);
});

test('Issue #123: the mobile spectate bypass covers spectating only; every way into the full game restores the gate', async () => {
  const { SpectatorBypass, spectatorBypassEnds } = await import('../src/game/observerGate.js');
  const playing = { playbackActive: true, playbackEnded: false };
  const cases = [
    // [path, event, ends the bypass]
    ['pause menu (MENU) over a replay still playing', { kind: 'lobby-open', isPauseMenu: true, ...playing }, false],
    [
      'MENU once the replay has ended',
      { kind: 'lobby-open', isPauseMenu: true, playbackActive: true, playbackEnded: true },
      true,
    ],
    [
      'lobby opened with no replay playing (Exit, briefing lobby, load error)',
      { kind: 'lobby-open', isPauseMenu: false, playbackActive: false, playbackEnded: false },
      true,
    ],
    [
      'MENU with no replay playing',
      { kind: 'lobby-open', isPauseMenu: true, playbackActive: false, playbackEnded: false },
      true,
    ],
    [
      'endgame CHANGE SETUP after a replay',
      { kind: 'lobby-open', isPauseMenu: false, playbackActive: true, playbackEnded: true },
      true,
    ],
    ['setup lobby over a live replay', { kind: 'lobby-open', isPauseMenu: false, ...playing }, true],
    ['Resume Autosave or Load Slot (restoreSavedPayload)', { kind: 'restore-save' }, true],
    ['a skirmish or online match', { kind: 'start-match', isReplay: false }, true],
    ['the replay itself starting', { kind: 'start-match', isReplay: true }, false],
  ];
  for (const [label, event, ends] of cases) {
    assert.equal(spectatorBypassEnds(event), ends, label);
    const bypass = new SpectatorBypass();
    const seen = [];
    bypass.onChange = (b) => seen.push(b.active);
    bypass.start();
    assert.equal(bypass.handle(event), ends, label);
    assert.equal(bypass.active, !ends, label);
    assert.deepEqual(seen, ends ? [true, false] : [true], `${label}: the gate is redrawn when the bypass ends`);
  }

  // A share link that fails to load ends the bypass with its reason, and a later end keeps it.
  const failed = new SpectatorBypass();
  failed.start();
  assert.equal(failed.end('Replay could not load: Replay not found or expired.'), true);
  assert.equal(failed.notice, 'Replay could not load: Replay not found or expired.');
  assert.equal(failed.handle({ kind: 'start-match', isReplay: false }), false, 'already ended');
  assert.equal(failed.notice, 'Replay could not load: Replay not found or expired.', 'the reason stays on the gate');
  failed.start();
  assert.equal(failed.notice, '', 'a new bypass clears the old reason');

  // Every lobby open, from any button, reports itself before the dialog shows.
  const { DialogsController } = await import('../src/ui/dialogs.js');
  const opened = [];
  const fakeDialogs = {
    skirmishDialog: { open: false, showModal() {} },
    btnResumeSkirmish: null,
    hasActiveMatch: true,
    onLobbyOpen: (info) => opened.push(info.isPauseMenu),
    applySettingsToUI() {},
    _renderLobbyAll() {},
    onPauseChange() {},
    _syncOpenLobbiesPolling() {},
  };
  DialogsController.prototype.openSkirmish.call(fakeDialogs, { isPauseMenu: true });
  DialogsController.prototype.openSkirmish.call(fakeDialogs, { isPauseMenu: false });
  assert.deepEqual(opened, [true, false]);

  // main.ts routes the lobby, restores and match starts through the helper, and the gate shows the notice.
  const mainSrc = fs.readFileSync(path.resolve('src/main.ts'), 'utf8');
  assert.match(mainSrc, /onLobbyOpen: \(\{ isPauseMenu \}\) => \{\s*spectatorBypass\.handle\(\{\s*kind: 'lobby-open'/);
  assert.match(mainSrc, /spectatorBypass\.handle\(\{ kind: 'restore-save' \}\)/);
  assert.match(mainSrc, /spectatorBypass\.handle\(\{ kind: 'start-match', isReplay: Boolean\(opts\.isReplay\) \}\)/);
  assert.match(mainSrc, /spectatorBypass\.end\(`Replay could not load: \$\{reason\}`\)/);
  assert.match(mainSrc, /mobileGateNotice\.textContent = bypass\.notice/);
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.match(html, /id="mobile-gate-notice"[^>]*hidden/);
});

test('og:video tags point at a small silent mp4 share clip', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const meta = (prop) => {
    const m = html.match(new RegExp(`<meta property="${prop.replace(/[:.]/g, '\\$&')}" content="([^"]*)">`));
    return m ? m[1] : null;
  };
  const videoUrl = 'https://malfuture.com/assets/og-video.mp4';
  assert.equal(meta('og:type'), 'video.other');
  assert.equal(meta('og:video'), videoUrl);
  assert.equal(meta('og:video:secure_url'), videoUrl);
  assert.equal(meta('og:video:type'), 'video/mp4');
  assert.equal(meta('og:video:width'), '1280');
  assert.equal(meta('og:video:height'), '720');
  // The preview frame and X's large image card stay.
  assert.equal(meta('og:image'), 'https://malfuture.com/assets/og-image.png');
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);

  const file = path.resolve('assets/og-video.mp4');
  assert.ok(fs.existsSync(file), 'assets/og-video.mp4 is missing');
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(4, 8).toString('latin1'), 'ftyp');
  assert.ok(bytes.length < 5 * 1024 * 1024, `og-video.mp4 is ${bytes.length} bytes, over 5 MB`);
});

test('Issue #223: LocalAiManager prevents VRAM/session/translator leaks and serializes clone-less prompts', async () => {
  // 1. Late-resolving downloadModel session after stall timeout is destroyed instead of leaking
  let leakedResolvedDestroyed = 0;
  let resolveLate = null;
  const stalledLm = {
    async availability() {
      return 'downloadable';
    },
    create() {
      return new Promise((resolve) => {
        resolveLate = resolve;
      });
    },
  };
  const stallAi = new LocalAiManager({ LanguageModel: stalledLm });
  const dlRes = await stallAi.downloadModel({ stallTimeoutMs: 15 });
  assert.equal(dlRes.ok, false);
  assert.equal(dlRes.stalled, true);
  resolveLate({
    destroy() {
      leakedResolvedDestroyed++;
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(leakedResolvedDestroyed, 1, 'late-resolving downloadModel session must be destroyed');
  stallAi.destroy();

  // 2. _ensureModeSession does not allocate idle _baseSession when samplingMode create succeeds,
  //    and clone-less sessions serialize concurrent prompts instead of overlapping.
  let createCalls = 0;
  let activePrompts = 0;
  let maxConcurrentPrompts = 0;
  const modeLm = {
    async availability() {
      return 'available';
    },
    async create(opts) {
      createCalls++;
      assert.ok(opts.samplingMode, 'samplingMode session created directly without idle base session');
      return {
        async prompt() {
          activePrompts++;
          maxConcurrentPrompts = Math.max(maxConcurrentPrompts, activePrompts);
          await new Promise((r) => setTimeout(r, 12));
          activePrompts--;
          return JSON.stringify({ headline: 'SECTOR 07 GRID SURGE ACROSS SLAG QUARTER' });
        },
        destroy() {},
      };
    },
  };
  const modeAi = new LocalAiManager({ LanguageModel: modeLm });
  const [t1, t2] = await Promise.all([
    modeAi.generateSectorTickerHeadline({ mapName: 'Rustbasin', districtNames: ['Slag Quarter'] }),
    modeAi.generateSectorTickerHeadline({ mapName: 'Rustbasin', districtNames: ['Slag Quarter'] }),
  ]);
  assert.equal(createCalls, 1, 'only one creative session created (no idle base session)');
  assert.equal(maxConcurrentPrompts, 1, 'clone-less session prompts serialize without overlap');
  assert.equal(t1.source, 'ai');
  assert.equal(t2.source, 'ai');
  modeAi.destroy();

  // 3. Concurrent detectAndTranslate calls deduplicate LanguageDetector.create & Translator.create
  let detCreateCalls = 0;
  let trCreateCalls = 0;
  const dedupeAi = new LocalAiManager({
    LanguageDetector: {
      async availability() {
        return 'available';
      },
      async create() {
        detCreateCalls++;
        await new Promise((r) => setTimeout(r, 10));
        return {
          async detect() {
            return [{ detectedLanguage: 'es', confidence: 0.99 }];
          },
          destroy() {},
        };
      },
    },
    Translator: {
      async availability() {
        return 'available';
      },
      async create() {
        trCreateCalls++;
        await new Promise((r) => setTimeout(r, 10));
        return {
          async translate(s) {
            return `EN:${s}`;
          },
          destroy() {},
        };
      },
    },
  });
  const [tr1, tr2] = await Promise.all([
    dedupeAi.detectAndTranslate('Hola', 'en'),
    dedupeAi.detectAndTranslate('Adios', 'en'),
  ]);
  assert.equal(detCreateCalls, 1, 'LanguageDetector.create deduplicated');
  assert.equal(trCreateCalls, 1, 'Translator.create deduplicated');
  assert.equal(tr1.translated, 'EN:Hola');
  assert.equal(tr2.translated, 'EN:Adios');
  dedupeAi.destroy();
});

test('Issue #223: vercel.json scopes immutable caching to Vite hashed files and sets baseline security headers', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));
  const rootHeaders = (vercelCfg.headers || []).find((h) => h.source === '/(.*)')?.headers || [];
  for (const [key, expected] of [
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['X-Frame-Options', 'SAMEORIGIN'],
  ]) {
    assert.ok(
      rootHeaders.some((h) => h.key === key && h.value === expected),
      `vercel.json missing ${key}: ${expected}`
    );
  }
  const immutableEntry = (vercelCfg.headers || []).find((h) =>
    (h.headers || []).some((hdr) => hdr.key === 'Cache-Control' && hdr.value.includes('immutable'))
  );
  assert.ok(immutableEntry, 'vercel.json defines immutable cache rule');
  assert.notEqual(immutableEntry.source, '/assets/(.*)', 'must not mark unhashed /assets/* immutable');
  const re = new RegExp(`^${immutableEntry.source}$`);
  assert.equal(re.test('/assets/index-AbCd1234.js'), true);
  assert.equal(re.test('/assets/hud-Xy90Zw12.css'), true);
  assert.equal(re.test('/assets/chakra-petch-500-De56Fg78.woff2'), true);
  assert.equal(re.test('/assets/lobby-bg-1600-DFIgrEGd.webp'), true);
  assert.equal(re.test('/assets/apple-touch-icon.png'), false);
  assert.equal(re.test('/assets/lobby-bg/lobby-bg-1600.webp'), false);
  assert.equal(re.test('/assets/music/ironbloom.mp3'), false);
  assert.equal(re.test('/assets/og-image.png'), false);
});
