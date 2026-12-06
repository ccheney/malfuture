// Siege Protocol presentation layer (#188): wave tracker HUD, minimap breach telegraphs,
// alert stack jump chips, holo-comms/stingers, endgame debrief & Continue Endless transition.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Simulation } from '../src/game/simulation.js';
import { generateMap } from '../src/game/mapGen.js';
import { setActiveColorblindMode } from '../src/assets/palette.js';
import { ALERT_STACK_CAP, AlertStackModel, alertFamilyFor, alertToastOptions } from '../src/ui/alertStack.js';
import { HudV2, formatBreachPortalTooltip, hasSiegeWaveIntel, renderMinimapLensOverlay } from '../src/ui/hudV2.js';
import { HUDController, SiegeCueTracker, getWaveTrackerViewState } from '../src/ui/hud.js';
import { MinimapController, hitTestBreachPortal } from '../src/ui/minimap.js';
import { HoloCommsController } from '../src/ui/holoComms.js';
import {
  DialogsController,
  clearSiegeBestMemoryFallback,
  computeSiegeDebriefStats,
  getDebriefTeamRows,
  getSiegeCoopBreakdownRows,
  recordSiegePersonalBest,
} from '../src/ui/dialogs.js';

const rootDir = path.resolve(import.meta.dirname, '..');
const read = (...p) => fs.readFileSync(path.join(rootDir, ...p), 'utf8');

function createMockElement(tag = 'div') {
  const classes = new Set();
  const children = [];
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    hidden: false,
    disabled: false,
    open: false,
    returnValue: '',
    value: '',
    title: '',
    textContent: '',
    dataset: {},
    style: {
      props: new Map(),
      setProperty(k, v) {
        this.props.set(k, v);
      },
      getPropertyValue(k) {
        return this.props.get(k) || '';
      },
    },
    children,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (x, force) => {
        if (force === undefined) {
          if (classes.has(x)) classes.delete(x);
          else classes.add(x);
          return classes.has(x);
        }
        if (force) classes.add(x);
        else classes.delete(x);
        return Boolean(force);
      },
      contains: (x) => classes.has(x),
    },
    set className(val) {
      classes.clear();
      for (const c of String(val || '')
        .split(/\s+/)
        .filter(Boolean)) {
        classes.add(c);
      }
    },
    get className() {
      return Array.from(classes).join(' ');
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    addEventListener() {},
    removeEventListener() {},
    appendChild(child) {
      child.parentElement = el;
      children.push(child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    },
    replaceChildren(...nodes) {
      children.length = 0;
      for (const n of nodes) this.appendChild(n);
    },
    remove() {},
    showModal() {
      el.open = true;
    },
    close(rv) {
      if (rv !== undefined) el.returnValue = rv;
      el.open = false;
    },
    querySelector(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : null;
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (cls && ch.classList?.contains(cls)) return ch;
          if (!cls && ch.tagName?.toLowerCase() === sel.toLowerCase()) return ch;
          const found = walk(ch);
          if (found) return found;
        }
        return null;
      };
      return walk(el);
    },
    querySelectorAll(sel) {
      const out = [];
      const cls = sel.startsWith('.') ? sel.slice(1) : null;
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (cls && ch.classList?.contains(cls)) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
  };
  return el;
}

function makeRecordingCtx() {
  const calls = [];
  const texts = [];
  const ctx = new Proxy(
    {},
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        if (prop === 'fillText' || prop === 'strokeText') {
          return (t, ...rest) => {
            texts.push(String(t));
            calls.push({ op: prop, args: [t, ...rest] });
          };
        }
        if (prop === 'createImageData') {
          return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        }
        if (prop === 'getImageData') {
          return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        }
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
          return () => ({ addColorStop() {} });
        }
        if (prop === 'measureText') {
          return (t) => ({ width: String(t).length * 4 });
        }
        return (...args) => {
          calls.push({ op: String(prop), args });
        };
      },
      set(target, prop, value) {
        target[prop] = value;
        return true;
      },
    }
  );
  return { ctx, calls, texts };
}

function makeSiegeSimMock(overrides = {}) {
  const portals = [
    { id: 'p0', name: 'Outer Breach NE', tx: 170, tz: 20, x: 341, z: 41, sector: 'NE' },
    { id: 'p1', name: 'Outer Breach SW', tx: 20, tz: 170, x: 41, z: 341, sector: 'SW' },
  ];
  const snap = {
    wave: 4,
    targetWaves: 15,
    phase: 'telegraph',
    phaseTimeLeft: 18,
    phaseDuration: 30,
    timeToNextWave: 18,
    remainingHostiles: 0,
    totalWaveHostiles: 14,
    threatClass: 'armor',
    waveFaction: 'ironbloom',
    isBossWave: false,
    activePortals: [portals[0]],
    compositionPreview: null,
    activeEvent: null,
    nextEventWave: 6,
    lastEvent: null,
    score: 4250,
    ledger: {
      totalScore: 4250,
      wavesCleared: 3,
      kills: 28,
      bossesDestroyed: 0,
      earlyClearBonus: 350,
      wreckageReclaimed: 190,
      survivalTimeSec: 310,
      perTeam: {
        0: { team: 0, kills: 28, bossesKilled: 0, damageDealt: 6200, wreckageReclaimed: 190, score: 2500 },
      },
    },
    ...(overrides.snap || {}),
  };
  return {
    gameMode: 'siege_protocol',
    localTeam: 0,
    time: 310,
    gameOver: false,
    teams: [
      { id: 0, faction: 'ironbloom', isHuman: true, allianceTeam: 1 },
      { id: 1, faction: 'ironbloom', isHuman: false, isWaveDirector: true, allianceTeam: 2 },
    ],
    buildings: [],
    units: [],
    orbitalSats: [],
    worldMechanics: { techLandmarks: [] },
    map: { id: 'rustbasin', seed: 1337, breachPortals: portals },
    waveSurvival: {
      portals,
      getPortals: () => portals,
      getSnapshot: () => snap,
    },
    ...overrides.sim,
  };
}

test('Topbar Wave Tracker Pill stays hidden in Skirmish and updates across all 5 Siege phases (#188)', () => {
  // Skirmish mode must completely hide the Wave Tracker Pill
  const skirmishView = getWaveTrackerViewState({ gameMode: 'skirmish', teams: [] }, 0);
  assert.equal(skirmishView.visible, false);

  const pillEl = createMockElement('section');
  const numEl = createMockElement('span');
  const phaseEl = createMockElement('span');
  const timerEl = createMockElement('span');
  const progressEl = createMockElement('div');
  const fillEl = createMockElement('i');
  const hostilesEl = createMockElement('span');
  const eventEl = createMockElement('span');
  const scoreEl = createMockElement('span');
  const bannerEl = createMockElement('div');
  const threatEl = createMockElement('span');
  const portalsEl = createMockElement('span');
  const compEl = createMockElement('div');

  const hud = Object.create(HUDController.prototype);
  hud._domCache = {};
  hud.waveTrackerPillEl = pillEl;
  hud.waveNumEl = numEl;
  hud.wavePhaseEl = phaseEl;
  hud.waveTimerEl = timerEl;
  hud.waveProgressEl = progressEl;
  hud.waveFillEl = fillEl;
  hud.waveHostilesEl = hostilesEl;
  hud.waveEventEl = eventEl;
  hud.waveScoreEl = scoreEl;
  hud.waveTelegraphBannerEl = bannerEl;
  hud.waveTelegraphThreatEl = threatEl;
  hud.waveTelegraphPortalsEl = portalsEl;
  hud.waveTelegraphCompEl = compEl;

  hud._updateWaveTracker({ gameMode: 'skirmish', teams: [] }, {});
  assert.equal(pillEl.hidden, true);

  const phases = [
    { phase: 'grace', wave: 0, targetWaves: 15, isBossWave: false, expectedChip: 'GRACE', expectedWave: 'WAVE 0 / 15' },
    { phase: 'lull', wave: 3, targetWaves: 15, isBossWave: false, expectedChip: 'LULL', expectedWave: 'WAVE 3 / 15' },
    {
      phase: 'telegraph',
      wave: 4,
      targetWaves: 15,
      isBossWave: false,
      expectedChip: 'INCOMING',
      expectedWave: 'WAVE 4 / 15',
    },
    {
      phase: 'spawning',
      wave: 4,
      targetWaves: 15,
      isBossWave: false,
      expectedChip: 'SIEGE',
      expectedWave: 'WAVE 4 / 15',
    },
    {
      phase: 'active',
      wave: 10,
      targetWaves: null,
      isBossWave: true,
      expectedChip: 'BOSS',
      expectedWave: 'WAVE 10',
    },
  ];

  try {
    setActiveColorblindMode('deuteranopia');
    for (const p of phases) {
      const sim = makeSiegeSimMock({
        snap: {
          phase: p.phase,
          wave: p.wave,
          targetWaves: p.targetWaves,
          isBossWave: p.isBossWave,
          phaseTimeLeft: 15,
          phaseDuration: 30,
          remainingHostiles: p.phase === 'active' ? 6 : 0,
          totalWaveHostiles: 14,
          activeEvent: p.phase === 'active' ? 'ion_storm' : null,
          nextEventWave: 6,
          score: 5400,
        },
      });
      hud._updateWaveTracker(sim, {});
      assert.equal(pillEl.hidden, false);
      assert.equal(numEl.textContent, p.expectedWave);
      assert.equal(phaseEl.textContent, p.expectedChip);
      assert.equal(timerEl.textContent, '00:15');
      assert.equal(fillEl.style.width, '50%');
      assert.equal(scoreEl.textContent, 'SCORE 5,400');
      assert.equal(bannerEl.hidden, p.phase !== 'telegraph');
      if (p.phase === 'active') {
        assert.equal(eventEl.hidden, false);
        assert.equal(eventEl.textContent, 'ION STORM');
        assert.equal(hostilesEl.textContent, 'HOSTILES 6/14');
      }
      // Colorblind semantic CSS vars are applied
      assert.ok(pillEl.style.getPropertyValue('--wave-danger'), 'semantic danger color applied');
    }
  } finally {
    setActiveColorblindMode('normal');
  }

  // Verify reduced-motion rules exist in topbar.css
  const topbarCss = read('styles', 'hud', 'topbar.css');
  assert.match(topbarCss, /\.wave-tracker-pill/);
  assert.match(topbarCss, /:root\[data-reduced-motion='true'\] \.wave-tracker-phase/);
  assert.match(topbarCss, /prefers-reduced-motion: reduce[\s\S]*\.wave-tracker-phase/);
});

test('Minimap renders Breach Portals, directional telegraphs, THR/TRN lenses, and enforces strict FoW/intel gating (#188)', () => {
  const simNoIntel = makeSiegeSimMock({
    snap: {
      phase: 'telegraph',
      wave: 5,
      threatClass: 'armor',
      waveFaction: 'ironbloom',
      // Even if snapshot carries compositionPreview, UI must gate it without Radar / Overwatch / Starshield
      compositionPreview: [
        { unitType: 'tank', count: 6, veterancy: 1 },
        { unitType: 'flamer', count: 4 },
      ],
    },
  });

  // Strict intel gating: false with no radar/overwatch/starshield
  assert.equal(hasSiegeWaveIntel(simNoIntel, 0, false), false);
  const lockedView = getWaveTrackerViewState(simNoIntel, 0, false);
  assert.equal(lockedView.telegraphBanner.visible, true);
  assert.equal(lockedView.telegraphBanner.intelUnlocked, false);
  assert.match(lockedView.telegraphBanner.compText, /INTEL LOCKED/);
  const lockedTip = formatBreachPortalTooltip(simNoIntel, simNoIntel.waveSurvival.portals[0], 0, false);
  assert.match(lockedTip, /INTEL LOCKED/);
  assert.doesNotMatch(lockedTip, /6×/);

  // 1) Operational Radar unlocks composition
  const simRadar = makeSiegeSimMock({
    snap: {
      phase: 'telegraph',
      wave: 5,
      threatClass: 'armor',
      waveFaction: 'ironbloom',
      compositionPreview: [{ unitType: 'tank', count: 6, veterancy: 1 }],
    },
    sim: {
      buildings: [{ id: 10, type: 'radar', team: 0, hp: 600, buildProgress: 1, poweredOff: false }],
    },
  });
  assert.equal(hasSiegeWaveIntel(simRadar, 0, false), true);
  const radarView = getWaveTrackerViewState(simRadar, 0, false);
  assert.equal(radarView.telegraphBanner.intelUnlocked, true);
  assert.match(radarView.telegraphBanner.compText, /6×/);
  const radarTip = formatBreachPortalTooltip(simRadar, simRadar.waveSurvival.portals[0], 0, false);
  assert.match(radarTip, /6×/);

  // 2) Overwatch Spire unlocks composition
  const simOverwatch = makeSiegeSimMock({
    sim: {
      worldMechanics: { techLandmarks: [{ id: 1, type: 'overwatch_spire', owner: 0, x: 100, z: 100 }] },
    },
  });
  assert.equal(hasSiegeWaveIntel(simOverwatch, 0, false), true);

  // 3) Active Starshield pass unlocks composition
  const simStarshield = makeSiegeSimMock({
    sim: {
      orbitalSats: [{ active: true }],
    },
  });
  assert.equal(hasSiegeWaveIntel(simStarshield, 0, false), true);

  // Hit-testing Breach Portals on minimap
  const hit = hitTestBreachPortal(simNoIntel, 342, 42);
  assert.equal(hit?.id, 'p0');
  assert.equal(hitTestBreachPortal(simNoIntel, 180, 180), null);

  // MinimapController._drawBreachPortals draws portal icons & ingress arrows without any text calls
  const prevDoc = globalThis.document;
  const { ctx, calls, texts } = makeRecordingCtx();
  const makeCanvas = () => ({ width: 456, height: 456, getContext: () => ctx, addEventListener() {} });
  globalThis.document = {
    createElement: () => makeCanvas(),
    getElementById: () => null,
    documentElement: { dataset: {} },
  };
  try {
    const minimap = new MinimapController(makeCanvas());
    minimap._drawBreachPortals(ctx, simNoIntel, 228, 228, 1.25);
    assert.equal(texts.length, 0, 'minimap draws no text labels');
    assert.ok(
      calls.some((c) => c.op === 'arc'),
      'draws telegraph pulsing ring'
    );
    assert.ok(
      calls.some((c) => c.op === 'lineTo'),
      'draws ingress vector arrow & diamond portal'
    );

    // THR and TRN lenses render Breach Portal overlays
    const thrCalls = makeRecordingCtx();
    renderMinimapLensOverlay(thrCalls.ctx, simNoIntel, 'threat', 228, 228, 2.0, false);
    assert.ok(
      thrCalls.calls.some((c) => c.op === 'arc'),
      'THR lens highlights Breach Portals'
    );

    const trnCalls = makeRecordingCtx();
    renderMinimapLensOverlay(trnCalls.ctx, simNoIntel, 'transit', 228, 228, 2.0, false);
    assert.ok(
      trnCalls.calls.some((c) => c.op === 'arc'),
      'TRN lens highlights Breach Portals'
    );
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Alert Stack merges wave_telegraph/wave_boss/wave_event with [B] JUMP and respects 4-chip cap & decoupled captions (#188)', () => {
  assert.equal(alertFamilyFor('wave_telegraph', null), 'wave_telegraph');
  assert.equal(alertFamilyFor('wave_boss', null), 'wave_boss');
  assert.equal(alertFamilyFor('wave_event', null), 'wave_event');

  const teleOpts = alertToastOptions('wave_telegraph', null, 341, 41);
  assert.equal(teleOpts.family, 'wave_telegraph');
  assert.equal(teleOpts.jump, true);
  assert.equal(teleOpts.x, 341);
  assert.equal(teleOpts.z, 41);

  // Multi-vector portals across opposite corners merge into 1 wave_telegraph chip without exceeding cap
  const stack = new AlertStackModel();
  const r1 = stack.push(
    {
      title: 'WAVE 7 (AURELIA) INBOUND',
      detail: 'SECTOR NE',
      tone: 'warning',
      ttlMs: 8000,
      family: 'wave_telegraph',
      x: 341,
      z: 41,
      severity: 3,
      jump: true,
    },
    1000
  );
  const r2 = stack.push(
    {
      title: 'WAVE 7 (AURELIA) INBOUND',
      detail: 'SECTOR NE/SW',
      tone: 'warning',
      ttlMs: 8000,
      family: 'wave_telegraph',
      x: 41,
      z: 341,
      severity: 3,
      jump: true,
    },
    1100
  );
  assert.equal(r1.merged, false);
  assert.equal(r2.merged, true);
  assert.equal(r2.chip.count, 2);
  assert.equal(stack.live(1200).length, 1);

  // Pushing additional chips never exceeds ALERT_STACK_CAP (4)
  stack.push({ title: 'BOSS', tone: 'alert', ttlMs: 8000, family: 'wave_boss', x: 50, z: 50, jump: true }, 1200);
  stack.push({ title: 'ION STORM', tone: 'alert', ttlMs: 8000, family: 'wave_event', x: 90, z: 90, jump: true }, 1300);
  stack.push({ title: 'COMBAT', tone: 'alert', ttlMs: 8000, family: 'combat', x: 140, z: 140, jump: true }, 1400);
  stack.push({ title: 'OTHER', tone: 'info', ttlMs: 8000 }, 1500);
  assert.equal(stack.live(1550).length, ALERT_STACK_CAP);

  // HudV2.getLatestJumpableAlert returns newest jumpable coordinates
  const hudV2 = new HudV2({ root: null, callbacks: {} });
  hudV2.pushToast('⚠ WAVE 8 (CHITIN) INBOUND — [B] JUMP', 'SECTOR NW', 'warning', 8000, {
    family: 'wave_telegraph',
    x: 42,
    z: 64,
    jump: true,
  });
  const latestJump = hudV2.getLatestJumpableAlert();
  assert.deepEqual(latestJump, { x: 42, z: 64, family: 'wave_telegraph' });

  // SiegeCueTracker triggers Holo-Comms, Alert chips & Web Audio stingers on Wave Start, Boss Spawn, Event & Wave Cleared
  const prevDoc = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  const holoRoot = createMockElement('aside');
  const titleEl = createMockElement('div');
  titleEl.className = 'holo-comms-title';
  const subtitleEl = createMockElement('div');
  subtitleEl.className = 'holo-comms-subtitle';
  const factionEl = createMockElement('span');
  factionEl.className = 'holo-comms-faction';
  const signalEl = createMockElement('span');
  signalEl.className = 'holo-comms-signal';
  const canvasEl = createMockElement('canvas');
  canvasEl.className = 'holo-comms-canvas';
  canvasEl.getContext = () => null;
  holoRoot.append(canvasEl, titleEl, subtitleEl, factionEl, signalEl);
  globalThis.document = {
    getElementById: (id) => (id === 'holo-comms-panel' ? holoRoot : null),
    addEventListener() {},
    removeEventListener() {},
    createElement: (tag) => createMockElement(tag),
  };
  try {
    const holo = new HoloCommsController({ rootEl: holoRoot, externalRenderLoop: true });
    holo.setCaptionsEnabled(false);

    const events = { toasts: [], holo: [], pings: [], alerts: [], promotes: [], sfx: [], music: [] };
    const tracker = new SiegeCueTracker();
    const hooks = {
      onToast: (...args) => events.toasts.push(args),
      onHoloComms: (opts) => {
        events.holo.push(opts);
        holo.showTransmission(opts);
      },
      onRadarPing: (...args) => events.pings.push(args),
      onAlert: (...args) => events.alerts.push(args),
      onPromote: (...args) => events.promotes.push(args),
      onExpansionSfx: (...args) => events.sfx.push(args),
      onCombatMusic: (...args) => events.music.push(args),
    };

    // Wave 1 telegraph -> wave start -> event -> cleared
    tracker.update(
      makeSiegeSimMock({ snap: { wave: 1, phase: 'telegraph', isBossWave: false, ledger: { wavesCleared: 0 } } }),
      { localFaction: 'ironbloom', captionsEnabled: false },
      hooks
    );
    tracker.update(
      makeSiegeSimMock({ snap: { wave: 1, phase: 'spawning', isBossWave: false, ledger: { wavesCleared: 0 } } }),
      { localFaction: 'ironbloom', captionsEnabled: false },
      hooks
    );
    // Decoupled captions: captionsEnabled=false still opens Holo-Comms card but leaves subtitle empty & logs nothing
    assert.equal(holo.getState().active, true);
    assert.equal(subtitleEl.textContent, '');
    assert.equal(holo.getCaptionHistory().length, 0);

    // Event trigger + Boss Wave 10 spawn + Wave Cleared
    holo.setCaptionsEnabled(true);
    tracker.update(
      makeSiegeSimMock({
        snap: {
          wave: 10,
          phase: 'spawning',
          isBossWave: true,
          lastEvent: { wave: 10, type: 'ion_storm', phase: 'spawning', x: 200, z: 200, time: 600 },
          ledger: { wavesCleared: 1 },
        },
      }),
      { localFaction: 'ironbloom', captionsEnabled: true },
      hooks
    );

    assert.ok(
      events.holo.some((c) => c.cue === 'wave_start'),
      'triggered Wave Start Holo-Comms cue'
    );
    assert.ok(
      events.holo.some((c) => c.cue === 'wave_boss'),
      'triggered Boss Spawn Holo-Comms cue'
    );
    assert.ok(
      events.holo.some((c) => c.cue === 'wave_event'),
      'triggered Event Trigger Holo-Comms cue'
    );
    assert.ok(
      events.holo.some((c) => c.cue === 'wave_cleared'),
      'triggered Wave Cleared Holo-Comms cue'
    );
    assert.ok(events.alerts.length >= 1, 'triggered wave start audio alert');
    assert.ok(
      events.sfx.some((s) => s[0] === 'ion_thunder'),
      'triggered event audio stinger'
    );
    assert.ok(
      events.sfx.some((s) => s[0] === 'relic_alert'),
      'triggered boss spawn audio stinger'
    );
    assert.ok(events.promotes.length >= 1, 'triggered wave cleared promotion stinger');
    assert.ok(events.toasts.some((t) => t[4]?.family === 'wave_telegraph' && t[4]?.jump === true));
    assert.ok(events.toasts.some((t) => t[4]?.family === 'wave_boss' && t[4]?.jump === true));
    assert.ok(events.toasts.some((t) => t[4]?.family === 'wave_event' && t[4]?.jump === true));
    holo.destroy();
  } finally {
    globalThis.document = prevDoc;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test('Siege Endgame Debrief persists NEW BEST, formats co-op breakdown, and transitions Holdout Victory into Endless (#188)', () => {
  clearSiegeBestMemoryFallback();

  // Personal best persistence & NEW BEST badge logic
  const firstRun = recordSiegePersonalBest({
    score: 12500,
    wavesCleared: 15,
    survivalTimeSec: 1120,
    variant: 'holdout_15',
    difficulty: 'standard',
  });
  assert.equal(firstRun.isNewBest, true);
  assert.equal(firstRun.bestScore, 12500);

  const worseRun = recordSiegePersonalBest({
    score: 9800,
    wavesCleared: 12,
    survivalTimeSec: 840,
    variant: 'holdout_15',
    difficulty: 'standard',
  });
  assert.equal(worseRun.isNewBest, false);
  assert.equal(worseRun.bestScore, 12500);

  const cells = computeSiegeDebriefStats(
    {
      wavesCleared: 15,
      targetWaves: 15,
      survivalTimeSec: 1120,
      score: 14200,
      bossesDestroyed: 2,
      unitsKilled: 194,
      wreckageReclaimed: 840,
      earlyClearBonus: 1200,
      peakIncomePerMin: 1650,
    },
    { isNewBest: true, previousBestScore: 12500, bestScore: 14200, bestWavesCleared: 15, bestSurvivalTimeSec: 1120 }
  );
  assert.deepEqual(
    cells.map((c) => c.label),
    ['WAVES CLEARED', 'SURVIVAL TIME', 'FINAL SCORE', 'BOSSES DESTROYED', 'UNITS KILLED', 'WRECKAGE RECLAIMED']
  );
  assert.equal(cells[0].value, '15 / 15');
  assert.equal(cells[2].value, '14,200');
  assert.equal(cells[2].badge, 'NEW BEST');
  assert.equal(cells[3].value, '2');
  assert.equal(cells[4].value, '194');
  assert.equal(cells[5].value, '840');

  // Co-op breakdown omits Wave Director and formats human & ally rows
  const teams = [
    { id: 0, faction: 'ironbloom', isHuman: true, callsign: 'Vex' },
    { id: 1, faction: 'aurelia', isHuman: true, callsign: 'Nova' },
    { id: 2, faction: 'chitin', isHuman: false, isWaveDirector: true },
  ];
  const teamChips = getDebriefTeamRows(teams, 0);
  assert.equal(teamChips[2].label, 'WAVE DIRECTOR · HOSTILE ASSAULT');

  const coopRows = getSiegeCoopBreakdownRows(
    {
      totalScore: 14200,
      wavesCleared: 15,
      kills: 194,
      bossesDestroyed: 2,
      earlyClearBonus: 1200,
      wreckageReclaimed: 840,
      survivalTimeSec: 1120,
      perTeam: {
        0: { team: 0, kills: 110, bossesKilled: 1, damageDealt: 18500, wreckageReclaimed: 520, score: 8200 },
        1: { team: 1, kills: 84, bossesKilled: 1, damageDealt: 14200, wreckageReclaimed: 320, score: 6000 },
      },
    },
    teams,
    0
  );
  assert.equal(coopRows.length, 2);
  assert.equal(coopRows[0].label, 'YOU · IRONBLOOM');
  assert.equal(coopRows[1].label, 'NOVA · AURELIA');

  // DialogsController.openEndgame renders Continue Endless button on Holdout Victory & hides on Defeat
  const prevDoc = globalThis.document;
  const prevHtmlInput = globalThis.HTMLInputElement;
  const prevHtmlDialog = globalThis.HTMLDialogElement;
  const elements = new Map();
  const reg = (id, tag = 'div') => {
    const el = createMockElement(tag);
    el.id = id;
    elements.set(id, el);
    return el;
  };
  const dlg = reg('endgame-dialog', 'dialog');
  reg('endgame-kicker');
  reg('endgame-title');
  reg('endgame-subtitle');
  reg('endgame-stats');
  reg('endgame-siege-coop');
  reg('endgame-siege-coop-rows');
  reg('endgame-debrief');
  reg('endgame-hero-teams');
  reg('endgame-grade-col');
  reg('endgame-grade-letter');
  reg('endgame-grade-scale');
  reg('btn-endgame-new-seed', 'button');
  reg('btn-endgame-continue-endless', 'button');
  reg('btn-endgame-play-again', 'button');
  globalThis.HTMLInputElement = class {};
  globalThis.HTMLDialogElement = class {};
  globalThis.document = {
    getElementById: (id) => elements.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement(tag),
  };
  let continued = 0;
  try {
    const dialogs = new DialogsController({
      onContinueEndless: () => {
        continued++;
      },
    });
    dialogs.openEndgame({
      victory: true,
      gameMode: 'siege_protocol',
      canRematch: true,
      canContinueEndless: true,
      mapName: 'Rustbasin Gulch',
      localTeam: 0,
      teams,
      siegeStats: {
        wavesCleared: 15,
        targetWaves: 15,
        survivalTimeSec: 1120,
        score: 16500,
        bossesDestroyed: 2,
        unitsKilled: 205,
        wreckageReclaimed: 900,
        variant: 'holdout_15',
        difficulty: 'standard',
      },
    });
    assert.equal(dlg.open, true);
    assert.equal(elements.get('btn-endgame-continue-endless').hidden, false);
    assert.equal(elements.get('btn-endgame-play-again').textContent, 'SAME SEED REMATCH');
    assert.equal(elements.get('endgame-siege-coop').hidden, false);
    assert.equal(elements.get('endgame-siege-coop-rows').children.length, 2);
    assert.equal(dialogs._endgameCanContinueEndless, true);
    dialogs.onContinueEndless();
    assert.equal(continued, 1);

    // Defeat must hide Continue Endless
    dlg.open = false;
    dialogs.openEndgame({
      victory: false,
      gameMode: 'siege_protocol',
      canRematch: true,
      canContinueEndless: false,
      mapName: 'Rustbasin Gulch',
      localTeam: 0,
      teams,
      siegeStats: {
        wavesCleared: 4,
        targetWaves: 15,
        survivalTimeSec: 400,
        score: 2100,
        bossesDestroyed: 0,
        unitsKilled: 30,
        wreckageReclaimed: 50,
        variant: 'holdout_15',
        difficulty: 'standard',
      },
    });
    assert.equal(elements.get('btn-endgame-continue-endless').hidden, true);
  } finally {
    globalThis.document = prevDoc;
    globalThis.HTMLInputElement = prevHtmlInput;
    globalThis.HTMLDialogElement = prevHtmlDialog;
  }

  // Live Simulation Holdout Victory -> Continue Endless transition & NetCommand parity
  const map = generateMap('rustbasin', 1337);
  const sim = new Simulation(map, {
    gameMode: 'siege_protocol',
    siegeConfig: { variant: 'holdout_15', difficulty: 'standard', graceSec: 10 },
    enableAI: false,
  });
  const ws = sim.waveSurvival;
  ws.wave = 15;
  ws.wavesCleared = 15;
  ws.wavesClearedSet = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  ws.finalWaveCleared = true;
  ws.phase = 'active';
  ws.phaseTimeLeft = 0;
  ws.waveUnits.clear();
  sim._checkVictory();
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'siege_holdout');

  const ok = sim.executeNetCommand(0, 'continueSiegeEndless', {});
  assert.equal(ok, true);
  assert.equal(sim.gameOver, false);
  assert.equal(sim.victoryReason, null);
  assert.equal(sim.siegeConfig.variant, 'endless');
  assert.equal(ws.finalWaveCleared, false);
  assert.equal(ws.phase, 'lull');

  // Stepping forward stays alive in Endless mode and advances cleanly
  for (let i = 0; i < 40; i++) {
    sim.update(1 / 20);
  }
  assert.equal(sim.gameOver, false);
  assert.equal(sim.waveSurvival.getSnapshot().targetWaves, null);
});
