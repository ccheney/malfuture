// Phase 6 review fixes (#103 to #111): skip guard, HUD inert and live title, intro decision order, multiplayer
// hold and command queue, stinger hand-over, continuous glide and frame footprint, wave and day-start grade.
// Everything here runs on small hand-made inputs; per-preset measurements are taken elsewhere.
import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { Camera, CAMERA_DEFAULTS } from '../src/engine/camera.js';
import {
  OPENING_GLIDE_DURATION_SEC,
  canCancelCameraGlide,
  createCameraGlide,
  isCameraGlideLocked,
  resolveOpeningGlideStart,
  stepCameraGlide,
} from '../src/engine/cameraGlide.js';
import {
  INTRO_GLIDE_END_SEC,
  INTRO_GLIDE_START_SEC,
  buildMatchIntroPath,
  computeFrameFootprint,
  frameExcludesPoints,
  sampleCameraPath,
} from '../src/engine/cameraPath.js';
import {
  INTRO_GRADE_HOLD_END_SEC,
  INTRO_GRADE_RELEASE_END_SEC,
  INTRO_TITLE_HOLD_MS,
  INTRO_TITLE_START_SEC,
  INTRO_WAVE_END_SEC,
  INTRO_WAVE_START_SEC,
  MATCH_INTRO_DURATION_SEC,
  gradeIntroNight,
  introDayGradeAt,
  introWaveAt,
  introWaveRoadDistance,
  packIntroWavePath,
} from '../src/engine/introTimeline.js';
import {
  MATCH_INTRO_HANDOVER_CLASS,
  MATCH_INTRO_HUD_IDS,
  createMatchIntroOverlay,
  installMatchIntroInputGuard,
  installMatchIntroSkipGuard,
  isIntroSkipKey,
  setMatchIntroHudInert,
} from '../src/ui/matchIntro.js';
import {
  MatchIntroSession,
  advanceHeldSimulation,
  isSimClockHeld,
  nextTrackedZoomHeight,
  resolveMatchCameraPose,
  shouldPlayMatchIntro,
  shouldPlayOpeningGlide,
} from '../src/ui/introSettings.js';
import {
  INTRO_GUEST_RELEASE_GRACE_MS,
  INTRO_SYNC_TIMEOUT_MS,
  type NetIntroStartPayload,
  type NetSession,
} from '../src/net/netSync.js';
import { MAP_INTRO_STINGERS, MusicEngine, SOUNDTRACK_CATALOG, TRACK_MAP } from '../src/engine/music.js';
import { TOUR_MAP_MAX_PLACES } from '../src/net/webmcp.js';
import { createIntroMultiplayerMesh } from './mapRenderBatchHelpers.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// ---------------------------------------------------------------------------
// Small DOM stand-ins (Node has EventTarget and Event, not a document)
// ---------------------------------------------------------------------------

interface FakeEventProps {
  key?: string;
  code?: string;
  repeat?: boolean;
  deltaY?: number;
}

type FakeDomEvent = Event & FakeEventProps;

function makeEvent(type: string, props: FakeEventProps = {}): FakeDomEvent {
  const e = new Event(type, { cancelable: true, bubbles: true });
  for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v });
  return e as FakeDomEvent;
}

interface FakeClassList {
  add: (...n: string[]) => void;
  remove: (...n: string[]) => void;
  contains: (n: string) => boolean;
  toggle: (n: string, force?: boolean) => boolean;
}

function makeClassList(): FakeClassList {
  const set = new Set<string>();
  return {
    add: (...n) => n.forEach((x) => set.add(x)),
    remove: (...n) => n.forEach((x) => set.delete(x)),
    contains: (n) => set.has(n),
    toggle: (n, force) => {
      const on = force === undefined ? !set.has(n) : Boolean(force);
      if (on) set.add(n);
      else set.delete(n);
      return on;
    },
  };
}

interface FakeElement {
  tagName: string;
  id: string;
  className: string;
  hidden: boolean;
  textContent: string;
  inert: boolean;
  offsetWidth: number;
  children: FakeElement[];
  parentNode: FakeElement | null;
  ownerDocument?: FakeDocument;
  style: {
    opacity: string;
    backgroundColor: string;
    setProperty: (k: string, v: string) => void;
    removeProperty: (k: string) => void;
  };
  classList: FakeClassList;
  attributes: Record<string, string>;
  setAttribute: (k: string, v: unknown) => void;
  removeAttribute: (k: string) => void;
  getAttribute: (k: string) => string | null;
  appendChild: (child: FakeElement) => FakeElement;
  removeChild: (child: FakeElement) => FakeElement;
}

interface FakeDocument {
  body: FakeElement;
  createElement: (t: string) => FakeElement;
  getElementById: (id: string) => FakeElement | null;
}

function makeEl(tag = 'div'): FakeElement {
  const attrs: Record<string, string> = {};
  const el: FakeElement = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    textContent: '',
    inert: false,
    offsetWidth: 0,
    children: [],
    parentNode: null,
    style: { opacity: '', backgroundColor: '', setProperty() {}, removeProperty() {} },
    classList: makeClassList(),
    attributes: attrs,
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    removeAttribute: (k) => {
      delete attrs[k];
    },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      el.children = el.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    },
  };
  return el;
}

function makeDoc() {
  const body = makeEl('body');
  const app = makeEl('div');
  app.id = 'app';
  const hud = new Map<string, FakeElement>(MATCH_INTRO_HUD_IDS.map((id) => [id, Object.assign(makeEl('div'), { id })]));
  const doc: FakeDocument = {
    body,
    createElement: (t) => makeEl(t),
    getElementById: (id) => (id === 'app' ? app : hud.get(id) || null),
  };
  app.ownerDocument = doc;
  return { doc, app, body, hud };
}

const GUARD_EVENT_TYPES = [
  'keydown',
  'keyup',
  'pointerdown',
  'mousedown',
  'pointerup',
  'mouseup',
  'click',
  'wheel',
] as const;

function recordGuardEvents(win: EventTarget): string[] {
  const reached: string[] = [];
  for (const type of GUARD_EVENT_TYPES) {
    win.addEventListener(type, (e) => reached.push(`${type}:${(e as FakeDomEvent).code ?? ''}`));
  }
  return reached;
}

function createSkipGuardHarness(now: () => number) {
  const win = new EventTarget();
  let locked = true;
  let skips = 0;
  installMatchIntroSkipGuard(win as unknown as Parameters<typeof installMatchIntroSkipGuard>[0], {
    isSwallowing: () => locked,
    canSkip: () => true,
    onSkip: () => {
      skips++;
      locked = false; // the intro hands over synchronously
    },
    now,
  });
  return {
    win,
    getSkips: () => skips,
    setLocked: (v: boolean) => {
      locked = v;
    },
  };
}

// ---------------------------------------------------------------------------
// #107 / review item 2: the input that skips the intro does nothing else
// ---------------------------------------------------------------------------

test('Skip guard: Space, a click and the wheel each end the intro and reach nothing behind it (#107)', () => {
  let clock = 0;
  const { win, getSkips, setLocked } = createSkipGuardHarness(() => clock);
  // The game's own listeners: bubble phase on window, registered after the guard (as in main.ts)
  const reached = recordGuardEvents(win);
  // An earlier-registered capture listener on window still runs (unlockAudio in main.ts); it is harmless
  const space = makeEvent('keydown', { key: ' ', code: 'Space' });
  win.dispatchEvent(space);
  assert.equal(getSkips(), 1, 'Space skips');
  assert.equal(space.defaultPrevented, true);
  win.dispatchEvent(makeEvent('keydown', { key: ' ', code: 'Space', repeat: true }));
  win.dispatchEvent(makeEvent('keyup', { key: ' ', code: 'Space' }));
  assert.deepEqual(reached, [], 'neither the Space press, its repeat nor its release reaches the game (no pause)');

  // Next key after the gesture passes through normally
  win.dispatchEvent(makeEvent('keydown', { key: 'a', code: 'KeyA' }));
  assert.deepEqual(reached, ['keydown:KeyA']);
  reached.length = 0;

  // Click on a hidden HUD button: the whole pointer gesture is swallowed
  setLocked(true);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    clock += 20;
    win.dispatchEvent(makeEvent(type));
  }
  assert.equal(getSkips(), 2, 'a click skips once');
  assert.deepEqual(reached, [], 'no part of the skipping click reaches the HUD');
  clock += 50;
  win.dispatchEvent(makeEvent('click'));
  assert.deepEqual(reached, ['click:'], 'a later click is a normal click');
  reached.length = 0;

  // Wheel: the first tick skips, the trailing ticks of the same scroll are swallowed (no zoom)
  setLocked(true);
  for (let i = 0; i < 6; i++) {
    clock += 30;
    win.dispatchEvent(makeEvent('wheel', { deltaY: 100 }));
  }
  assert.equal(getSkips(), 3);
  assert.deepEqual(reached, [], 'no wheel tick of the skipping scroll zooms the camera');
  clock += 1000;
  win.dispatchEvent(makeEvent('wheel', { deltaY: 100 }));
  assert.deepEqual(reached, ['wheel:'], 'a wheel tick after the scroll has settled zooms normally');
});

test('Skip guard: bare modifiers and key repeat never skip; nothing is swallowed once input unlocks (#107)', () => {
  const { win, getSkips, setLocked } = createSkipGuardHarness(() => 0);
  const reached: string[] = [];
  win.addEventListener('keydown', (e) => reached.push((e as FakeDomEvent).key ?? ''));
  for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) {
    win.dispatchEvent(makeEvent('keydown', { key, code: key }));
  }
  win.dispatchEvent(makeEvent('keydown', { key: 'x', code: 'KeyX', repeat: true }));
  assert.equal(getSkips(), 0);
  assert.deepEqual(reached, [], 'held while the HUD is hidden, but not a skip');
  assert.equal(isIntroSkipKey({ key: 'Shift' }), false);
  assert.equal(isIntroSkipKey({ key: 'Escape' }), true);

  setLocked(false);
  win.dispatchEvent(makeEvent('keydown', { key: 'Shift', code: 'ShiftLeft' }));
  assert.deepEqual(reached, ['Shift'], 'after hand-over the guard passes everything through');
});

// ---------------------------------------------------------------------------
// #152: no input ends the opening; the intro plays to the base
// ---------------------------------------------------------------------------

test('Intro input guard: keys, clicks, the wheel and Escape are held while the intro owns input, and none ends it (#152)', () => {
  const win = new EventTarget();
  let clock = 0;
  let locked = true;
  installMatchIntroInputGuard(win as unknown as Parameters<typeof installMatchIntroInputGuard>[0], {
    isSwallowing: () => locked,
    now: () => clock,
  });
  const reached = recordGuardEvents(win);
  const presses = [
    makeEvent('keydown', { key: ' ', code: 'Space' }),
    makeEvent('keyup', { key: ' ', code: 'Space' }),
    makeEvent('keydown', { key: 'Escape', code: 'Escape' }),
    makeEvent('keydown', { key: 'h', code: 'KeyH' }),
    makeEvent('keydown', { key: 'w', code: 'KeyW' }),
    makeEvent('pointerdown'),
    makeEvent('mousedown'),
    makeEvent('pointerup'),
    makeEvent('mouseup'),
    makeEvent('click'),
    makeEvent('wheel', { deltaY: 100 }),
  ];
  for (const e of presses) {
    clock += 40;
    win.dispatchEvent(e);
    assert.equal(e.defaultPrevented, true, `${e.type} is held while the intro owns input`);
  }
  assert.deepEqual(reached, [], 'nothing reaches the game or the HUD during the intro');
  assert.equal(locked, true, 'the intro is still playing: no input ended it');

  // Hand-over at the intro's own end: the next input is a normal one
  locked = false;
  clock += 2000;
  win.dispatchEvent(makeEvent('keydown', { key: 'h', code: 'KeyH' }));
  win.dispatchEvent(makeEvent('click'));
  assert.deepEqual(reached, ['keydown:KeyH', 'click:']);
});

test('main.ts: no input path ends the intro or moves the camera during the opening (#152)', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(mainSrc.includes('installMatchIntroInputGuard(window'), 'the input-only guard is installed');
  assert.ok(!mainSrc.includes('installMatchIntroSkipGuard('), 'the skipping guard is not installed');

  // skipMatchIntro is called from the forced cancel (a loaded save) and the test hook only
  const calls = mainSrc.match(/skipMatchIntro\(\)/g) || [];
  assert.equal(calls.length, 2, 'two callers of skipMatchIntro');
  assert.ok(mainSrc.includes('if (force) skipMatchIntro();'), 'cancelCameraGlide ends the intro only when forced');
  assert.ok(mainSrc.includes('skipIntro: () => skipMatchIntro()'), 'the test hook still ends it');

  // The pointer, wheel and key listener leaves the intro running
  const start = mainSrc.indexOf('const interruptGlideOnUserInput =');
  const body = mainSrc.slice(start, mainSrc.indexOf('};', start));
  assert.ok(start > 0 && body.includes('if (activeIntro || introSession.introPlaying) return;'));
  assert.ok(!body.includes('skipMatchIntro'), 'input never calls skipMatchIntro');

  // Jumps, the minimap, observer and tool camera moves all wait for the opening move
  assert.ok(
    /const isOpeningCameraHeld = \(\): boolean =>\s*Boolean\(activeIntro\) \|\| introSession\.introPlaying \|\| isCameraGlideLocked\(cameraGlide\);/.test(
      mainSrc
    )
  );
  const held = mainSrc.match(/isOpeningCameraHeld\(\)\) return/g) || [];
  assert.ok(held.length >= 6, `six camera entry points wait for the opening move (found ${held.length})`);
  assert.ok(!/isCameraGlideLocked\(cameraGlide\)\) return/.test(mainSrc), 'no entry point checks the glide alone');
  const resolveHelperAt = mainSrc.indexOf('const resolveLocalYardAndCancelGlide');
  const resolveHelperGuards =
    resolveHelperAt > 0 && mainSrc.slice(resolveHelperAt, resolveHelperAt + 200).includes('isOpeningCameraHeld()');
  for (const name of [
    'const jumpToHomeYard',
    'const jumpToAlert',
    'const jumpToHarvester',
    'const setObserverCameraTarget',
  ]) {
    const at = mainSrc.indexOf(name);
    assert.ok(at > 0, name);
    const snippet = mainSrc.slice(at, at + 200);
    assert.ok(
      snippet.includes('isOpeningCameraHeld()') ||
        (resolveHelperGuards && snippet.includes('resolveLocalYardAndCancelGlide()')),
      `${name} waits for the opening move`
    );
  }
  for (const name of ['onPanCamera:', 'setCameraFocus:', 'playCameraPath:']) {
    const at = mainSrc.indexOf(name);
    assert.ok(at > 0, name);
    assert.ok(mainSrc.slice(at, at + 260).includes('isOpeningCameraHeld()'), `${name} waits for the opening move`);
  }
});

test('Saved zoom: the frame the intro ends in, and scripted moves, are never recorded as a player zoom (#103)', () => {
  // Baseline is null right after the intro (or a tour) ends: that frame only re-baselines
  assert.equal(nextTrackedZoomHeight(null, 48), null);
  assert.equal(nextTrackedZoomHeight(48, 48.1), null, 'jitter under the threshold is ignored');
  assert.equal(nextTrackedZoomHeight(48, 33.6), 33.6, 'a real player zoom is tracked');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(mainSrc.includes('nextTrackedZoomHeight(zoomTrackerBaseline'), 'main.ts uses the tracked-zoom step');
  assert.ok(/zoomTrackerIdle =[\s\S]{0,200}cameraTourPath/.test(mainSrc), 'a tour is excluded from the zoom tracker');
});

// ---------------------------------------------------------------------------
// Review items 13 and 17: HUD inert while hidden, hand-over-only transition, live title
// ---------------------------------------------------------------------------

test('Overlay: HUD is inert while the intro hides it; only a natural hand-over carries the fade class (#105)', () => {
  const { doc, app, body, hud } = makeDoc();
  const overlay = createMatchIntroOverlay(app as unknown as HTMLElement);

  overlay.showLetterbox();
  for (const el of hud.values()) assert.equal(el.inert, true, `${el.id} is inert during the intro`);

  overlay.skipImmediate();
  for (const el of hud.values()) assert.equal(el.inert, false, `${el.id} is live again after a skip`);
  assert.equal(body.classList.contains(MATCH_INTRO_HANDOVER_CLASS), false, 'a skip shows the HUD with no fade');

  overlay.showLetterbox();
  overlay.retractLetterboxAndShowHud();
  for (const el of hud.values()) assert.equal(el.inert, false);
  assert.equal(body.classList.contains(MATCH_INTRO_HANDOVER_CLASS), true, 'natural hand-over fades the HUD in');
  overlay.reset();
  assert.equal(body.classList.contains(MATCH_INTRO_HANDOVER_CLASS), false);
  assert.equal(setMatchIntroHudInert(doc as unknown as Document, false), MATCH_INTRO_HUD_IDS.length);
  overlay.dispose();

  const css = fs.readFileSync(path.join(ROOT, 'styles/hud/matchIntro.css'), 'utf8');
  const unscoped = /(^|\n)#top-left-hud,[\s\S]*?\{\s*transition/.test(css);
  assert.equal(unscoped, false, 'no HUD transition outside the hand-over class');
  assert.match(css, /body\.is-intro-handover #holo-comms-panel/);
});

test('Overlay: the title is announced through a polite live region and the root is not aria-hidden (#105)', () => {
  const { app } = makeDoc();
  const overlay = createMatchIntroOverlay(app as unknown as HTMLElement);
  assert.equal(overlay.root.getAttribute('aria-hidden'), null);
  assert.equal(overlay.liveRegion.getAttribute('aria-live'), 'polite');
  assert.equal(overlay.liveRegion.getAttribute('role'), 'status');
  assert.ok(
    app.children.includes(overlay.liveRegion as unknown as FakeElement),
    'the live region sits outside the hidden root'
  );
  overlay.showTitleCard({
    mapName: 'Rustbasin Gulch',
    themeLine: 'Dust over the gantries.',
    accentColor: '#f5b841',
  });
  assert.equal(overlay.liveRegion.textContent, 'Rustbasin Gulch. Dust over the gantries.');
  overlay.dispose();
});

test('the story stays readable until the last second of letterbox, including reduced motion and late handoff', () => {
  const { app } = makeDoc();
  const overlay = createMatchIntroOverlay(app as unknown as HTMLElement);
  const title = { mapName: 'Twin Seep Caldera', themeLine: 'Both vents erupted.', accentColor: '#2cf6ff' };
  vi.useFakeTimers();
  try {
    assert.ok(INTRO_TITLE_HOLD_MS - 760 >= 6000, 'at least six seconds after caption fade-in');
    assert.equal(INTRO_TITLE_START_SEC + INTRO_TITLE_HOLD_MS / 1000 + 1, 9, 'fade ends as the HUD returns');
    for (const reduced of [false, true]) {
      if (reduced) overlay.showReducedMotionTitle(title);
      else {
        overlay.showLetterbox();
        overlay.showTitleCard(title);
        overlay.retractLetterboxAndShowHud();
      }
      vi.advanceTimersByTime(INTRO_TITLE_HOLD_MS - 1);
      assert.equal(overlay.root.hidden, false);
      assert.equal(overlay.titleCard.classList.contains('is-visible'), true);
      vi.advanceTimersByTime(1);
      assert.equal(overlay.titleCard.classList.contains('is-fading-out'), true);
      vi.advanceTimersByTime(1050);
      assert.equal(overlay.root.hidden, true);
      assert.equal(overlay.root.classList.contains('is-retracting'), false);
    }
  } finally {
    overlay.dispose();
    vi.useRealTimers();
  }
});

// ---------------------------------------------------------------------------
// Review item 12: the mode decides first; reduced motion only changes how a due intro is shown
// ---------------------------------------------------------------------------

test('Intro decision: "never" and an already visited map win over reduced motion (#107)', () => {
  const visited = { matchIntroMode: 'first_visit' as const, visitedMapIds: ['rustbasin'] };
  assert.deepEqual(shouldPlayMatchIntro({ mapId: 'rustbasin', settings: visited, reducedMotion: true }), {
    play: false,
    reason: 'already_visited',
  });
  assert.deepEqual(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: { matchIntroMode: 'never' as const, visitedMapIds: [] },
      reducedMotion: true,
    }),
    { play: false, reason: 'setting_never' }
  );
  assert.equal(
    shouldPlayMatchIntro({ mapId: 'caldera', settings: visited, reducedMotion: true }).reason,
    'reduced_motion',
    'a due intro under reduced motion becomes the cut-and-fade title'
  );
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(mainSrc.includes("const isReducedMotionIntro = introDecision.reason === 'reduced_motion';"));
});

// ---------------------------------------------------------------------------
// #108: the hold that ships, the multiplayer command queue and the guest release
// ---------------------------------------------------------------------------

test('Hold: the frame loop and the step helper share one predicate (#108)', () => {
  const session = new MatchIntroSession();
  session.start({ playIntro: true, isMultiplayer: false, nowMs: 0 });
  assert.equal(isSimClockHeld(session), true);
  let steps = 0;
  const sim = { step: () => steps++ };
  assert.deepEqual(advanceHeldSimulation(session, sim, 0.2, 0.5, 0.05), {
    steppedTicks: 0,
    accumulator: 0,
  });
  session.skip(1);
  assert.equal(isSimClockHeld(session), false);
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(
    /\} else if \(isSimClockHeld\(introSession\)\) \{\s*accumulator = 0;\s*\} else if \(netSession\.isGuest\(\)\)/.test(
      mainSrc
    ),
    'the production branch holds host, guest and offline on the same predicate'
  );
  assert.equal(steps, 0);
});

function createMesh({ introTimeoutMs = 5000 } = {}) {
  return createIntroMultiplayerMesh({ introTimeoutMs, roomCode: 'MALF-HOLD', playerCount: 2, rttMs: 10 });
}

test('Multiplayer hold: a guest who skips and orders, and the host, change nothing until the start (#108)', () => {
  const { hostNet, addGuest } = createMesh();
  const guest = addGuest('guest-2');
  const applied: Array<{ team: number; cmd: string; payload: unknown }> = [];
  hostNet.onCommand = (team, cmd, payload) => {
    applied.push({ team, cmd, payload });
  };
  const starts: Array<[string, string | undefined]> = [];
  hostNet.onIntroStart = (p) => starts.push(['host', p.reason]);
  guest.onIntroStart = (p) => starts.push(['guest', p.reason]);

  hostNet.launchMatch();
  assert.equal(hostNet.isIntroStarted(), false);
  assert.equal(hostNet.isIntroHoldActive(), true);

  // Guest skips: ready message, then orders during the hold
  assert.equal(guest.notifyIntroReady(), true);
  assert.equal(guest.sendCommand('move', { unitIds: [1], x: 10, z: 12 }), true);
  // Host's own command path through the session is held too
  assert.equal(hostNet.sendCommand('move', { unitIds: [2], x: 4, z: 4 }), true);
  assert.deepEqual([...applied], [], 'nothing reaches the simulation during the hold');
  assert.equal(starts.length, 0);

  // Host finishes: start announced, held orders applied on the agreed start, in arrival order
  assert.equal(hostNet.notifyIntroReady({ startTick: 0 }), true);
  assert.deepEqual(starts, [
    ['guest', 'all_ready'],
    ['host', 'all_ready'],
  ]);
  assert.deepEqual(
    applied.map((c) => [c.team, c.cmd]),
    [
      [1, 'move'],
      [0, 'move'],
    ]
  );
  // After the start, commands go straight through
  assert.equal(hostNet.isIntroHoldActive(), false);
  assert.equal(guest.sendCommand('stop', { unitIds: [1] }), true);
  assert.equal(applied.length, 3);

  // HUD orders the host gives itself go through the session while it holds, so they wait too
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const dispatch = mainSrc.slice(mainSrc.indexOf('const dispatchCommand = '), mainSrc.indexOf('const buildUiNetState'));
  assert.match(
    dispatch,
    /if \(netSession\.isHost\(\) && netSession\.isIntroHoldActive\(\)\) \{[\s\S]*?netSession\.sendCommand\(cmd, payload\);\s*return true;/
  );
  hostNet.leave();
  guest.leave();
});

function dropIntroStart(hostNet: NetSession) {
  const room = hostNet.room as { broadcast: (msg: Record<string, unknown>) => number };
  const broadcast = room.broadcast.bind(room);
  room.broadcast = (msg) => (msg && msg.t === 'intro_start' ? 0 : broadcast(msg));
}

test('Multiplayer hold: the guest leaves the hold on a timer, or on the first host snapshot (#108)', async () => {
  assert.equal(INTRO_SYNC_TIMEOUT_MS, MATCH_INTRO_DURATION_SEC * 1000, 'the intro length is the timeout');

  // Timer: the host never announces (its message is lost)
  const a = createMesh({ introTimeoutMs: 20 });
  const lonely = a.addGuest('guest-lost');
  dropIntroStart(a.hostNet); // the announcement is lost on the wire
  const released: NetIntroStartPayload[] = [];
  lonely.onIntroStart = (p) => released.push(p);
  a.hostNet.launchMatch();
  await new Promise((r) => setTimeout(r, 20 + INTRO_GUEST_RELEASE_GRACE_MS + 120));
  assert.equal(released.length, 1);
  assert.equal(released[0].reason, 'guest_timeout');
  assert.equal(released[0].timedOut, true);
  assert.equal(lonely.isIntroStarted(), true);
  a.hostNet.leave();
  lonely.leave();

  // Snapshot: the host only broadcasts snapshots once its simulation runs
  const b = createMesh({ introTimeoutMs: 60_000 });
  const g = b.addGuest('guest-snap');
  dropIntroStart(b.hostNet);
  const viaSnap: Array<NetIntroStartPayload | string> = [];
  g.onIntroStart = (p) => viaSnap.push(p);
  g.onSnapshot = () => viaSnap.push('snapshot');
  b.hostNet.launchMatch();
  (g.room as { onMessage: (from: string, msg: Record<string, unknown>) => void }).onMessage('host-1', {
    t: 'snap',
    snap: { mapgenVersion: g.mapgenVersion, netSeq: 1, tick: 0 },
  });
  assert.equal(viaSnap.length, 2);
  assert.equal((viaSnap[0] as NetIntroStartPayload).reason, 'host_snapshot', 'released before the snapshot is applied');
  assert.equal(viaSnap[1], 'snapshot');
  b.hostNet.leave();
  g.leave();
});

test('Multiplayer hold: a guest is marked ready only when its ready message was sent (#108)', () => {
  const { hostNet, addGuest, setFailGuestSends } = createMesh();
  const guest = addGuest('guest-flaky');
  hostNet.launchMatch();
  setFailGuestSends(true);
  assert.equal(guest.notifyIntroReady(), false);
  assert.equal(guest._introLocalReady, false, 'a failed send can be retried');
  setFailGuestSends(false);
  assert.equal(guest.notifyIntroReady(), true);
  assert.equal(guest._introLocalReady, true);
  assert.ok(hostNet._introReadyPeers.has('guest-flaky'));
  hostNet.leave();
  guest.leave();
});

test('Multiplayer start writes no simulation clock from the wire (#108)', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const handler = mainSrc.slice(mainSrc.indexOf('netSession.onIntroStart ='), mainSrc.indexOf('minimap = new'));
  assert.equal(/sim\.tick\s*=/.test(handler), false);
  assert.equal(/sim\.time\s*=/.test(handler), false);
});

// ---------------------------------------------------------------------------
// #106: the stinger meets the track the music opens into; pad, preload, skip fade
// ---------------------------------------------------------------------------

interface MockAudioInstance {
  volume: number;
  currentTime: number;
  paused: boolean;
  readyState: number;
  src: string;
  preload: string;
  loads: number;
  addEventListener: () => void;
  removeEventListener: () => void;
  load: () => void;
  pause: () => void;
  play: () => Promise<void>;
}

function withMockAudio<T>(fn: (created: MockAudioInstance[]) => T, { failPlay = false } = {}): T {
  const g = globalThis as { Audio?: typeof Audio };
  const prevAudio = g.Audio;
  const created: MockAudioInstance[] = [];
  class MockAudio implements MockAudioInstance {
    volume = 1;
    currentTime = 0;
    paused = true;
    readyState = 4;
    src = '';
    preload = '';
    loads = 0;
    constructor() {
      created.push(this);
    }
    addEventListener() {}
    removeEventListener() {}
    load() {
      this.loads++;
    }
    pause() {
      this.paused = true;
    }
    play() {
      if (failPlay) return Promise.reject(new Error('blocked'));
      this.paused = false;
      return Promise.resolve();
    }
  }
  g.Audio = MockAudio as unknown as typeof Audio;
  const restore = () => {
    if (prevAudio === undefined) delete g.Audio;
    else g.Audio = prevAudio;
  };
  let result: T;
  try {
    result = fn(created);
  } catch (err) {
    restore();
    throw err;
  }
  if (result && typeof (result as unknown as PromiseLike<unknown>).then === 'function') {
    return (result as unknown as Promise<unknown>).finally(restore) as T;
  }
  restore();
  return result;
}

test('Stingers: every map opens at hand-over into the track its stinger was made for, at the same tempo (#106)', () => {
  withMockAudio(() => {
    const music = new MusicEngine();
    music.unlock();
    const ids = Object.keys(MAP_INTRO_STINGERS);
    assert.equal(ids.length, 27);
    let matched = 0;
    for (const mapId of ids) {
      const spec = MAP_INTRO_STINGERS[mapId];
      const handOver = music.resolveIntroHandOverTrack(mapId);
      assert.equal(handOver, spec.ambientTrack, `${mapId} hands over to its stinger's track`);
      assert.ok(handOver);
      assert.equal(TRACK_MAP[handOver].bpm, spec.bpm, `${mapId} stinger tempo equals the hand-over track tempo`);

      // The engine really opens that track, even with a theme pack set (which used to win the pool)
      music.startIntroPad({ mapId, themeMusic: 'frontier_rust', factionId: 'ironbloom' });
      const pad = music.getState().trackId;
      assert.equal(pad, SOUNDTRACK_CATALOG.maps[mapId]?.beatless, `${mapId} pad is the map's beatless slot`);
      assert.ok(pad);
      assert.equal(TRACK_MAP[pad].beatless, true);
      assert.equal(music.getState().mode, 'ambient', 'the pad is not a menu track');
      music.openIntroAmbient({ mapId, themeMusic: 'frontier_rust', factionId: 'ironbloom' });
      if (music.getState().trackId === spec.ambientTrack) matched++;
    }
    assert.equal(matched, 27, '27 of 27 maps reach their own stinger track at hand-over');
  });
});

test('Stingers: each measured key is one its track reads in (#106)', () => {
  // Tonics measured from the first 20 s of each ambient track (Phase 6 stinger provenance).
  // slag-rain has no single tonic: Eb major, C minor and G minor read about equally, so any of the three counts.
  const TRACK_TONICS: Record<string, string[]> = {
    'neon-underpass': ['C'],
    'sublevel-haze': ['C'],
    'vitrix-nocturne': ['C'],
    'dust-orbit': ['C'],
    'ghost-frequency': ['C'],
    'rustbasin-drift': ['F'],
    'voltaic-bloom': ['F'],
    'amber-relay': ['D'],
    'chrome-horizon': ['Eb'],
    'slag-rain': ['Eb', 'C', 'G'],
    'solarpunk-canopy-morning': ['D'],
  };
  const offTonic: string[] = [];
  for (const spec of Object.values(MAP_INTRO_STINGERS)) {
    assert.match(spec.key, /^[A-G](#|b)?m?$/, `${spec.mapId} key label`);
    const tonics = TRACK_TONICS[spec.ambientTrack];
    assert.ok(tonics, `${spec.ambientTrack} has a measured tonic`);
    if (!tonics.includes(spec.key.replace(/m$/, ''))) offTonic.push(`${spec.mapId}:${spec.key}`);
  }
  // fourway_overpass, grand_causeway, slag_delta and sunken_harbor get there with a take shifted up a semitone.
  assert.deepEqual(offTonic, []);
});

test('Stingers: preloaded once, a failed play releases the duck, a skip fades, a natural end rings out (#106)', async () => {
  await withMockAudio(async (created) => {
    const music = new MusicEngine();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    assert.equal(music.preloadIntroStinger('rustbasin'), true);
    const stingerEl = created[created.length - 1];
    assert.match(stingerEl.src, /intro-rustbasin\.mp3$/);
    assert.equal(stingerEl.loads, 1);
    assert.equal(stingerEl.preload, 'auto');
    assert.equal(music.playIntroStinger('rustbasin'), true);
    assert.equal(stingerEl.loads, 1, 'playing does not fetch the preloaded file again');
    assert.equal(stingerEl.paused, false);

    music.stopIntroStinger({ fadeSec: 0.1 });
    assert.equal(stingerEl.paused, false, 'a skip fades rather than cuts');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(stingerEl.paused, true);
    assert.ok(stingerEl.volume < 0.05);
  });

  await withMockAudio(
    async () => {
      const music = new MusicEngine();
      music.unlock();
      music.setContext({ mode: 'ambient', mapId: 'caldera', factionId: 'ironbloom' });
      music.playIntroStinger('caldera');
      assert.equal(music.getState().voiceDucking, true);
      await new Promise((r) => setTimeout(r, 0));
      assert.equal(music.getState().voiceDucking, false, 'a blocked play does not leave the music ducked');
    },
    { failPlay: true }
  );

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const finish = mainSrc.slice(
    mainSrc.indexOf('const finishMatchIntro ='),
    mainSrc.indexOf('const completeMatchIntro =')
  );
  assert.ok(/if \(skipped\) \{\s*\/\/[^\n]*\n\s*music\.stopIntroStinger\(\{ fadeSec/.test(finish));
  assert.ok(mainSrc.includes('music.preloadIntroStinger(mapId);'));
});

// ---------------------------------------------------------------------------
// #104 / review items 8 and 9: one continuous glide, and other starts kept out of the frame
// ---------------------------------------------------------------------------

function handMadeTwoSpawnMap() {
  // Player base south-west, enemy base north-east, a highway into the player's base through a district
  const places = [
    { id: 1, kind: 'base', tx: 30, tz: 160, name: 'Home Yard' },
    { id: 2, kind: 'base', tx: 160, tz: 30, name: 'Enemy Yard' },
    { id: 3, kind: 'district', tx: 62, tz: 128, name: 'Gantry Row' },
    { id: 4, kind: 'junction', tx: 92, tz: 100, name: 'Four Ways' },
  ];
  const links = [
    {
      id: 1,
      cls: 'highway',
      from: 4,
      to: 1,
      path: [
        [92, 100],
        [80, 112],
        [62, 128],
        [46, 144],
        [30, 160],
      ],
      crossings: [],
      state: 'intact',
    },
    {
      id: 2,
      cls: 'highway',
      from: 4,
      to: 2,
      path: [
        [92, 100],
        [126, 64],
        [160, 30],
      ],
      crossings: [],
      state: 'intact',
    },
  ];
  const spawn = { x: 30.5 * TILE_SIZE, z: 160.5 * TILE_SIZE };
  const enemy = { x: 160.5 * TILE_SIZE, z: 30.5 * TILE_SIZE };
  return { worldGraph: { places, links }, spawn, enemy };
}

const DEFAULT_POSE = (spawn: { x: number; z: number }) => ({
  x: spawn.x,
  z: spawn.z,
  height: CAMERA_DEFAULTS.defaultHeight,
  pitchDeg: 48,
});

type IntroGraphArg = Parameters<typeof buildMatchIntroPath>[0];

test('Glide: one continuous move that only closes on the base, eased at the two ends, landmark first (#104)', () => {
  const { worldGraph, spawn, enemy } = handMadeTwoSpawnMap();
  const landmark = { x: 54 * TILE_SIZE, z: 150 * TILE_SIZE };
  const path = buildMatchIntroPath(worldGraph as unknown as IntroGraphArg, spawn, DEFAULT_POSE(spawn), {
    landmark,
    enemySpawns: [enemy],
    aspect: 16 / 9,
  });
  const dt = 1 / 60;
  let prevDist = Infinity;
  let prevPose = sampleCameraPath(path, INTRO_GLIDE_START_SEC);
  let minSpeed = Infinity;
  let closestLandmarkT = 0;
  let closestLandmarkD = Infinity;
  for (let t = INTRO_GLIDE_START_SEC; t <= INTRO_GLIDE_END_SEC + 1e-9; t += dt) {
    const p = sampleCameraPath(path, t);
    const d = Math.hypot(p.x - spawn.x, p.z - spawn.z);
    assert.ok(d <= prevDist + 0.5, `t=${t.toFixed(2)}: the camera never moves away from the base (${d} > ${prevDist})`);
    prevDist = Math.min(prevDist, d);
    const lmD = Math.hypot(p.x - landmark.x, p.z - landmark.z);
    if (lmD < closestLandmarkD) {
      closestLandmarkD = lmD;
      closestLandmarkT = t;
    }
    if (t > INTRO_GLIDE_START_SEC + 0.5 && t < INTRO_GLIDE_END_SEC - 0.5) {
      minSpeed = Math.min(minSpeed, Math.hypot(p.x - prevPose.x, p.z - prevPose.z, p.height - prevPose.height) / dt);
    }
    prevPose = p;
  }
  assert.ok(minSpeed > 0.5, `no rest stop in the middle of the glide (min speed ${minSpeed.toFixed(2)} u/s)`);
  const startSpeed =
    Math.hypot(
      sampleCameraPath(path, INTRO_GLIDE_START_SEC + dt).x - sampleCameraPath(path, INTRO_GLIDE_START_SEC).x,
      sampleCameraPath(path, INTRO_GLIDE_START_SEC + dt).z - sampleCameraPath(path, INTRO_GLIDE_START_SEC).z
    ) / dt;
  assert.ok(startSpeed < minSpeed, 'eased in at the start');
  assert.ok(closestLandmarkT < INTRO_GLIDE_END_SEC - 1, 'the landmark is passed before the final approach');
  const end = sampleCameraPath(path, MATCH_INTRO_DURATION_SEC);
  assert.equal(end.x, spawn.x);
  assert.equal(end.z, spawn.z);
  assert.equal(end.height, CAMERA_DEFAULTS.defaultHeight);
});

test('Framing: the ground footprint of the frame never holds another start, at 16:9 and 21:9 (#27)', () => {
  const { worldGraph, spawn, enemy } = handMadeTwoSpawnMap();
  // Footprint sanity: the look-at point is inside the frame, and a wider screen sees more ground
  const narrow = computeFrameFootprint(spawn.x, spawn.z, 102, { aspect: 16 / 9 });
  const wide = computeFrameFootprint(spawn.x, spawn.z, 102, { aspect: 21 / 9 });
  const width = (poly: ReadonlyArray<readonly [number, number]>) =>
    Math.hypot(poly[2][0] - poly[3][0], poly[2][1] - poly[3][1]);
  assert.ok(width(wide) > width(narrow));
  assert.equal(frameExcludesPoints(spawn.x, spawn.z, 102, [{ x: spawn.x, z: spawn.z }]), false);

  // A closer rival start (78 tiles away) that the unfitted hold at maximum height would frame
  const near = { x: 90.5 * TILE_SIZE, z: 110.5 * TILE_SIZE };
  const nearGraph = {
    places: [
      { id: 1, kind: 'base', tx: 30, tz: 160, name: 'Home Yard' },
      { id: 2, kind: 'base', tx: 90, tz: 110, name: 'Rival Yard' },
    ],
    links: [],
  };
  for (const [graph, rival] of [
    [worldGraph, enemy],
    [nearGraph, near],
  ] as const) {
    for (const aspect of [16 / 9, 21 / 9]) {
      const path = buildMatchIntroPath(graph as unknown as IntroGraphArg, spawn, DEFAULT_POSE(spawn), {
        enemySpawns: [rival],
        aspect,
      });
      for (let t = 0; t <= MATCH_INTRO_DURATION_SEC + 1e-9; t += 1 / 30) {
        const p = sampleCameraPath(path, t);
        assert.ok(
          frameExcludesPoints(p.x, p.z, p.height, [rival], { aspect }),
          `aspect ${aspect.toFixed(2)} t=${t.toFixed(2)}: the other start is outside the frame`
        );
      }
    }
  }
  const nearPath = buildMatchIntroPath(nearGraph as unknown as IntroGraphArg, spawn, DEFAULT_POSE(spawn), {
    enemySpawns: [near],
  });
  const hold = nearPath.keyframes[0];
  assert.equal(
    frameExcludesPoints(hold.x, hold.z, CAMERA_DEFAULTS.maxHeight, [near], {
      margin: 4 * TILE_SIZE,
    }),
    false,
    'without the footprint fit the hold would frame the rival start'
  );
  assert.ok(hold.height < CAMERA_DEFAULTS.maxHeight, 'the hold is lowered just enough to keep it out');
});

// ---------------------------------------------------------------------------
// #104 / review item 10 and the owner's day-start decision: wave timing and shape, day-start grade
// ---------------------------------------------------------------------------

test('Wave: dark before 1 s, travels far to near along the road from 1 to 4 s, then settles (#104)', () => {
  const road: Array<[number, number]> = [
    [100, 100],
    [100, 200],
    [200, 200],
  ];
  const packed = packIntroWavePath(road);
  assert.equal(packed.length, 200);
  assert.ok(packed.count >= 2 && packed.count <= 8);
  // Road distance follows the road, not a radius from its first point
  assert.ok(Math.abs(introWaveRoadDistance(packed, 100, 150) - 50) < 1e-6);
  assert.ok(Math.abs(introWaveRoadDistance(packed, 150, 205) - 150) < 1e-6);
  const radial = Math.hypot(150 - 100, 205 - 100);
  assert.ok(Math.abs(radial - 150) > 30, 'the road distance differs from the straight-line radius');

  assert.ok(introWaveAt(0.5, 200).front < 0, 'nothing lit before the wave starts');
  assert.equal(introWaveAt(INTRO_WAVE_START_SEC, 200).weight, 1);
  const mid = introWaveAt(2.5, 200).front;
  assert.ok(mid > 0 && mid < 200);
  assert.ok(introWaveAt(INTRO_WAVE_END_SEC, 200).front >= 200, 'the front reaches the base by 4 s');
  let prev = -Infinity;
  for (let t = INTRO_WAVE_START_SEC; t <= INTRO_WAVE_END_SEC; t += 0.05) {
    const f = introWaveAt(t, 200).front;
    assert.ok(f >= prev);
    prev = f;
  }
  assert.equal(introWaveAt(INTRO_WAVE_END_SEC + 1.01, 200).weight, 0);
});

test('Day-start grade: dark from the first frame, holds through the wave, releases with no step (#104)', () => {
  assert.equal(introDayGradeAt(0, true), 1);
  assert.equal(introDayGradeAt(INTRO_GRADE_HOLD_END_SEC, true), 1, 'held while the wave runs');
  assert.ok(INTRO_GRADE_HOLD_END_SEC >= INTRO_WAVE_END_SEC);
  assert.equal(introDayGradeAt(INTRO_GRADE_RELEASE_END_SEC, true), 0);
  assert.ok(INTRO_GRADE_RELEASE_END_SEC <= MATCH_INTRO_DURATION_SEC, 'back to the map time of day by the end');
  let prev = 1;
  let maxStep = 0;
  for (let t = 0; t <= MATCH_INTRO_DURATION_SEC; t += 1 / 60) {
    const g = introDayGradeAt(t, true);
    assert.ok(g <= prev + 1e-12, 'never darkens again once released');
    maxStep = Math.max(maxStep, prev - g);
    prev = g;
  }
  assert.ok(maxStep < 0.01, `no visible step between frames (largest ${maxStep.toFixed(4)})`);

  // Skip, intro off, reconnect, loaded save, reduced motion: no grade
  assert.equal(introDayGradeAt(2, false), 0);
  // Night starts are unchanged; a released grade is exactly the normal look
  assert.equal(gradeIntroNight(1, 0.3), 1);
  assert.equal(gradeIntroNight(0.2, 0), 0.2);
  assert.equal(gradeIntroNight(0, 1), 1);

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const finish = mainSrc.slice(
    mainSrc.indexOf('const finishMatchIntro ='),
    mainSrc.indexOf('const completeMatchIntro =')
  );
  assert.ok(finish.includes('renderer?.setIntroDayGrade?.(0);'), 'skip restores the look on the same frame');
  const reset = mainSrc.slice(
    mainSrc.indexOf('const resetMatchIntro ='),
    mainSrc.indexOf('const resetMatchIntro =') + 600
  );
  assert.ok(reset.includes('renderer?.setIntroDayGrade?.(0);'), 'a new match or a loaded save clears the grade');
  const restore = mainSrc.slice(mainSrc.indexOf('const restoreSavedPayload ='));
  assert.ok(restore.slice(0, 3000).includes('resetMatchIntro();'), 'loading a save drops any intro state');
  // Render only: the grade feeds the renderer's night blend and never the simulation
  const lighting = fs.readFileSync(path.join(ROOT, 'src/engine/render/lighting.ts'), 'utf8');
  assert.ok(lighting.includes('gradeIntroNight(night * night * (3 - 2 * night), this._introDayGrade)'));
  assert.equal(/dayNight\.timeOfDay\s*=/.test(finish + reset), false);
});

// ---------------------------------------------------------------------------
// #110: tour_map is capped
// ---------------------------------------------------------------------------

test('tour_map: at most six places per call, and the description says the path plays after the result (#110)', () => {
  assert.equal(TOUR_MAP_MAX_PLACES, 6);
  const src = fs.readFileSync(path.join(ROOT, 'src/net/webmcp.ts'), 'utf8');
  assert.ok(src.includes('input.places.length > TOUR_MAP_MAX_PLACES'));
  assert.ok(src.includes('Returns at once; the path then plays for the returned durationSec'));
});

// ---------------------------------------------------------------------------
// After the master merge: observers, the redesigned HUD, and the discovery cues
// ---------------------------------------------------------------------------

test('Intro decision: a viewer with no team (spectating host, replay) never gets the player intro (#123)', () => {
  const always = { matchIntroMode: 'always' as const, visitedMapIds: [] as string[] };
  assert.deepEqual(
    shouldPlayMatchIntro({
      mapId: 'rustbasin',
      settings: always,
      isObserver: true,
      reducedMotion: false,
    }),
    {
      play: false,
      reason: 'observer',
    }
  );
  assert.equal(shouldPlayMatchIntro({ mapId: 'rustbasin', settings: always, isReplay: true }).reason, 'replay');
  assert.equal(shouldPlayMatchIntro({ mapId: 'rustbasin', settings: always, reducedMotion: false }).play, true);
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(mainSrc.includes('isObserver: !(resolvedLocalTeam >= 0),'), 'startSkirmish passes the local team');
});

test('Overlay: every top-level HUD container of the redesigned HUD is hidden and inert during the intro (#105)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'styles/hud/matchIntro.css'), 'utf8');
  const hudV2Src = fs.readFileSync(path.join(ROOT, 'src/ui/hudV2.ts'), 'utf8');
  const hudIds: readonly string[] = MATCH_INTRO_HUD_IDS;
  for (const id of hudIds) {
    assert.ok(
      html.includes(`id="${id}"`) || hudV2Src.includes(`.id = '${id}'`),
      `#${id} exists in index.html or is built by the HUD`
    );
    assert.ok(css.includes(`body.is-match-intro #${id}`), `#${id} is hidden by matchIntro.css`);
    assert.ok(css.includes(`body.is-intro-handover #${id}`), `#${id} fades in at hand-over`);
  }
  // The player HUD parts that stand on their own in #app (the ribbon, the status chips, the intel column)
  // and the diplomacy drawer the HUD adds on maps with three or more players
  for (const id of [
    'tactical-strip',
    'hud-status-chips',
    'hud-intel-column',
    'bottom-left-stack',
    'command-sidebar',
    'hudv2-diplomacy-drawer',
  ]) {
    assert.ok(hudIds.includes(id), `#${id} is covered by the intro`);
  }
});

test('Discovery cues wait while the intro stinger still rings (#92, #106)', () => {
  withMockAudio(() => {
    const music = new MusicEngine();
    music.unlock();
    music.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
    const explored = new Set<string>();
    const sim = {
      tick: 10,
      map: { size: 64, sceneSites: [{ id: 's1', kitId: 'convoy_wreckage', tx: 20, tz: 20 }] },
      fog: { isExplored: (tx: number, tz: number) => explored.has(`${tx},${tz}`) },
    } as unknown as Parameters<MusicEngine['checkLandmarkDiscovery']>[0];
    assert.equal(music.checkLandmarkDiscovery(sim), null, 'the first check only records what is explored');
    assert.equal(music.playIntroStinger('rustbasin'), true);
    assert.equal(music.isIntroStingerAudible(), true);
    explored.add('20,20');
    assert.equal(music.checkLandmarkDiscovery(sim), null, 'no cue over the stinger');
    music.stopIntroStinger({ fadeSec: 0 });
    assert.equal(music.isIntroStingerAudible(), false);
    assert.equal(music.checkLandmarkDiscovery(sim), 'orbital-wreck', 'the cue plays once the stinger is done');
  });
});

test('A lobby deploy shows the loading screen and holds the intro until it fades (#109)', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const deploy = mainSrc.slice(
    mainSrc.indexOf('const handleDeployMatch ='),
    mainSrc.indexOf('consumeSelectionSwaps =')
  );
  assert.ok(deploy.length > 0, 'handleDeployMatch is found');
  const showAt = deploy.indexOf('bootSplash.showForMatch(');
  const startAt = deploy.indexOf('startSkirmish({ ...opts, startPaused: false });', showAt);
  assert.ok(showAt > 0, 'the deploy puts the loading screen up');
  assert.ok(startAt > showAt, 'the screen goes up before the match is generated');
  assert.ok(deploy.indexOf('loadingScreenHoldsIntro = true') < showAt, 'the intro is held before the screen shows');
  assert.ok(
    /requestAnimationFrame\(\(\) =>\s*requestAnimationFrame\(/.test(deploy),
    'generation waits for the screen to paint'
  );
  assert.ok(deploy.includes('revealDeployedMapOnLoadingScreen()'), 'the generated roads are drawn on the screen');

  const reveal = mainSrc.slice(
    mainSrc.indexOf('const revealDeployedMapOnLoadingScreen ='),
    mainSrc.indexOf('const handleDeployMatch =')
  );
  assert.ok(reveal.includes('worldGraph: mapData.worldGraph') && reveal.includes('revealedLinks: 0'));
  assert.ok(reveal.includes('setRoadProgress(1)'), 'the network is drawn link by link to the end');
  const releaseAt = reveal.indexOf('loadingScreenHoldsIntro = false');
  assert.ok(releaseAt > reveal.indexOf('setTimeout('), 'the hold is released after the reveal');
  assert.ok(reveal.indexOf('bootSplash.complete({ waitForStart: false })') > releaseAt);

  // While the screen is up the intro clock does not run; no input ends the intro at any point (#152)
  assert.ok(mainSrc.includes('} else if (activeIntro && !loadingScreenHoldsIntro && !uiState.paused'));
  assert.ok(mainSrc.includes('installMatchIntroInputGuard(window'));
});

// ---------------------------------------------------------------------------
// Locked opening glide when no intro plays
// ---------------------------------------------------------------------------

/** The `} else if (playOpeningGlide) {` branch of the match start in main.ts. */
function openingGlideBranch(mainSrc: string) {
  const start = mainSrc.indexOf('} else if (playOpeningGlide) {');
  assert.ok(start > 0, 'main.ts has a match-start branch for the opening glide');
  const end = mainSrc.indexOf('} else {', start);
  assert.ok(end > start);
  return mainSrc.slice(start, end);
}

test('a match start with no intro glides onto the base instead of placing the camera there', () => {
  const visited = { matchIntroMode: 'first_visit' as const, visitedMapIds: ['rustbasin'] };
  const decide = (opts: Omit<Parameters<typeof shouldPlayMatchIntro>[0], 'mapId'>) =>
    shouldPlayMatchIntro({ mapId: 'rustbasin', reducedMotion: false, ...opts });
  const glides = (
    opts: Omit<Parameters<typeof shouldPlayMatchIntro>[0], 'mapId'>,
    extra: Parameters<typeof shouldPlayOpeningGlide>[1] = {}
  ) => shouldPlayOpeningGlide(decide(opts), { reducedMotion: false, ...extra });

  // The two ways the mode skips the intro both glide.
  assert.equal(
    glides({ settings: { matchIntroMode: 'never' as const, visitedMapIds: [] } }),
    true,
    'mode never glides'
  );
  assert.equal(glides({ settings: visited }), true, 'first_visit on a seen map glides');
  // An intro that plays owns the camera itself; the glide does not also run.
  assert.equal(glides({ settings: { matchIntroMode: 'always' as const, visitedMapIds: [] } }), false);
  // No move at all: reduced motion, a loaded save, a rejoin, a replay, a paused start.
  assert.equal(glides({ settings: visited }, { reducedMotion: true }), false, 'reduced motion places the camera');
  assert.equal(
    glides(
      { settings: { matchIntroMode: 'always' as const, visitedMapIds: [] }, reducedMotion: true },
      { reducedMotion: true }
    ),
    false
  );
  assert.equal(glides({ settings: visited, isLoadedSave: true }), false, 'a loaded save keeps its saved camera');
  assert.equal(glides({ settings: visited, isReconnect: true }), false, 'a rejoin is not a match start');
  assert.equal(glides({ settings: visited, isReplay: true }), false);
  assert.equal(glides({ settings: visited, startPaused: true }, { startPaused: true }), false);

  // The start point: 72% of the way from the map centre to the first district, 16 above the default height.
  const map = { urbanDistricts: [{ x: 300, z: 120 }] };
  const from = resolveOpeningGlideStart(map, WORLD_SIZE, TILE_SIZE, CAMERA_DEFAULTS.defaultHeight, 999);
  assert.ok(Math.abs(from.x - (300 * 0.72 + WORLD_SIZE * 0.5 * 0.28)) < 1e-9);
  assert.ok(Math.abs(from.z - (120 * 0.72 + WORLD_SIZE * 0.5 * 0.28)) < 1e-9);
  assert.equal(from.height, CAMERA_DEFAULTS.defaultHeight + 16);
  assert.equal(resolveOpeningGlideStart(map, WORLD_SIZE, TILE_SIZE, 40, 50).height, 50, 'capped at the highest');
  const centre = resolveOpeningGlideStart({}, WORLD_SIZE, TILE_SIZE, 40, 999);
  assert.equal(centre.x, WORLD_SIZE * 0.5, 'no district or bridge: the glide starts over the centre');

  // main.ts: that branch starts the camera at the glide's start and hands it a locked opening glide that
  // ends on the pose resolveMatchCameraPose picked, so it cannot fall back to placing the camera on the base.
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(mainSrc.includes('const playOpeningGlide = shouldPlayOpeningGlide(introDecision'));
  const branch = openingGlideBranch(mainSrc);
  assert.ok(branch.includes('resolveOpeningGlideStart('), 'the camera starts at the glide start');
  assert.ok(branch.includes('camera.jumpTo(glideFrom.x, glideFrom.z, true)'));
  assert.ok(
    /cameraGlide = createCameraGlide\(\s*glideFrom,\s*\{ x: targetPose\.x, z: targetPose\.z, height: targetPose\.height \},\s*OPENING_GLIDE_DURATION_SEC,\s*true\s*\)/.test(
      branch
    ),
    'a locked glide of the opening length onto the resolved base pose'
  );
  assert.ok(!branch.includes('applyIntroTargetPose('), 'the glide branch never places the camera on the base');
  assert.ok(!branch.includes('applyCameraPathPose('), 'the glide branch never places the camera on the base');

  // The glide lands on the resolved pose, "Reset camera at match start" off with a saved zoom included.
  const target = resolveMatchCameraPose({ x: 60, z: 330, height: CAMERA_DEFAULTS.defaultHeight, yaw: 0 }, 70, false);
  const camera = new Camera();
  camera.jumpTo(from.x, from.z, true);
  camera.height = from.height;
  camera.goalHeight = from.height;
  assert.ok(Math.hypot(camera.targetX - target.x, camera.targetZ - target.z) > 40, 'the camera starts off the base');
  const glide = createCameraGlide(
    from,
    { x: target.x, z: target.z, height: target.height },
    OPENING_GLIDE_DURATION_SEC,
    true
  );
  let done = false;
  for (let i = 0; i < 400 && !done; i++) done = stepCameraGlide(glide, camera, 1 / 60);
  assert.ok(done);
  assert.ok(Math.abs(camera.targetX - target.x) < 1e-9 && Math.abs(camera.targetZ - target.z) < 1e-9);
  assert.equal(camera.height, 70, 'it lands at the saved zoom');
});

test('clicks, drags, the wheel and keys do not end the no-intro opening glide early', () => {
  const from = resolveOpeningGlideStart({ urbanDistricts: [{ x: 280, z: 200 }] }, WORLD_SIZE, TILE_SIZE, 60, 102);
  const to = { x: 70, z: 320, height: CAMERA_DEFAULTS.defaultHeight };
  const camera = new Camera();
  camera.jumpTo(from.x, from.z, true);
  camera.height = from.height;
  camera.goalHeight = from.height;
  const glide = createCameraGlide(from, to, OPENING_GLIDE_DURATION_SEC, true);
  assert.equal(isCameraGlideLocked(glide), true);

  let frames = 0;
  let done = false;
  while (!done && frames < 1000) {
    // Every frame the player pans, zooms, turns and clicks; none of it may cancel or move the glide.
    assert.equal(canCancelCameraGlide(glide), false, 'player input cannot cancel the locked glide');
    camera.goalTargetX += 25;
    camera.goalTargetZ -= 25;
    camera.goalHeight -= 8;
    camera.goalYaw += 0.3;
    done = stepCameraGlide(glide, camera, 1 / 60);
    camera.update(1 / 60);
    frames++;
  }
  assert.ok(done, 'the glide finishes');
  assert.ok(Math.abs(frames / 60 - OPENING_GLIDE_DURATION_SEC) < 0.05, `it runs its full length (${frames} frames)`);
  assert.ok(
    Math.abs(camera.goalTargetX - to.x) < 1e-9 && Math.abs(camera.goalTargetZ - to.z) < 1e-9,
    'lands on the base'
  );
  assert.equal(camera.goalHeight, to.height);
  assert.equal(camera.goalYaw, camera.defaultYaw);

  // main.ts: the input handler and the jump keys go through the unforced cancel, which a locked glide
  // refuses; only a loaded save forces it.
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  assert.ok(
    /const cancelCameraGlide = \(force = false\) => \{[\s\S]{0,700}canCancelCameraGlide\(cameraGlide, force\)/.test(
      mainSrc
    )
  );
  assert.equal(mainSrc.split('cancelCameraGlide(true)').length - 1, 1, 'only the save restore forces the cancel');
  assert.ok(/const interruptGlideOnUserInput = [\s\S]{0,600}cancelCameraGlide\(\);/.test(mainSrc));
  // A WebMCP tour or camera focus waits for it too.
  assert.ok(/setCameraFocus: \(x, z\) => \{\s*if \([^\n]*isOpeningCameraHeld\(\)\) return;/.test(mainSrc));
  assert.ok(/playCameraPath: \(path\) => \{[\s\S]{0,200}isOpeningCameraHeld\(\)\) return false;/.test(mainSrc));
  const resolveHelperGuards =
    /const resolveLocalYardAndCancelGlide = \(\) => \{\s*if \([^\n]*isOpeningCameraHeld\(\)/.test(mainSrc);
  for (const fn of ['jumpToHomeYard', 'jumpToAlert', 'jumpToHarvester']) {
    const directGuard = new RegExp(`const ${fn} = \\(\\) => \\{\\s*if \\([^\\n]*isOpeningCameraHeld\\(\\)`).test(
      mainSrc
    );
    const helperGuard =
      resolveHelperGuards &&
      new RegExp(`const ${fn} = \\(\\) => \\{\\s*const resolved = resolveLocalYardAndCancelGlide\\(\\)`).test(mainSrc);
    assert.ok(directGuard || helperGuard, `${fn} waits for the locked glide`);
  }
});
