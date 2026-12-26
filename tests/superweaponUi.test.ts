import { uiSources } from './uiSource.js';
import { appSource } from './appSource.js';
// Doomsday Protocol presentation layer (#206): global countdown stack HUD,
// strict FoW camera-jump gating, 2.5s Catalyst Strike windup reticles on minimap & 2D overlay,
// merged alert chips (doomsday_built, doomsday_ready, doomsday_launch, wonder_stage),
// and Holo-Comms + Web Audio siren cues.
import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { setActiveColorblindMode } from '../src/assets/palette.js';
import { Camera } from '../src/engine/camera.js';
import { SIM_DT } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation, type SimBuildingState } from '../src/game/simulation.js';
import type { SuperweaponRaceConfig } from '../src/game/types.js';
import {
  ALERT_STACK_CAP,
  AlertStackModel,
  DOOMSDAY_ALERT_FAMILIES,
  alertFamilyFor,
  alertToastOptions,
} from '../src/ui/alertStack.js';
import { CUE_TRANSMISSION_META } from '../src/ui/holoComms.js';
import {
  DoomsdayCueTracker,
  HUDController,
  formatDoomsdayTimerMmSs,
  getDoomsdayStackViewState,
  getVisibleDoomsdayStrikes,
  type HudSimLike,
} from '../src/ui/hud.js';
import { MinimapController } from '../src/ui/minimap.js';
import {
  advanceWonderStrict,
  asHudSim,
  asMinimapSim,
  asSimMap,
  buildTwoTeamSuperweapons,
  createCueTrackerCollector,
  createRecordingCanvasCtx,
  installDoomsdayHudHarness,
  installHoloCommsDom,
  makeDoomsdaySim,
  placeBuildingNearTeam,
  readProjectFile,
} from './modeBatchHelpers.js';
import { installGlobalFakeDom } from './testDom.js';

const read = readProjectFile;

test('Doomsday Countdown Stack stays hidden outside superweapon_race and formats READY / MM:SS / OFFLINE / Wonder stages (#206)', () => {
  assert.equal(formatDoomsdayTimerMmSs(18), '00:18');
  assert.equal(formatDoomsdayTimerMmSs(17.1), '00:18');
  assert.equal(formatDoomsdayTimerMmSs(125), '02:05');

  // Hidden in Skirmish & Siege
  assert.equal(
    getDoomsdayStackViewState({ gameMode: 'skirmish', teams: [] } as unknown as HudSimLike, 0).visible,
    false
  );
  assert.equal(
    getDoomsdayStackViewState({ gameMode: 'siege_protocol', teams: [] } as unknown as HudSimLike, 0).visible,
    false
  );

  const mockSim = {
    gameMode: 'superweapon_race',
    localTeam: 0,
    teams: [
      { id: 0, faction: 'ironbloom', name: 'P1', allianceTeam: 1 },
      { id: 1, faction: 'glassbone', name: 'P2', allianceTeam: 2 },
    ],
    doomsday: {
      active: true,
      getState: () => ({
        active: true,
        globalTelemetry: true,
        pendingStrikes: [
          {
            id: 1,
            team: 1,
            launcherId: 9,
            delayRemaining: 2.0,
            totalDelay: 2.5,
            launchedAtSec: 10,
            revealed: true,
            x: 40,
            z: 40,
          },
        ],
        wonderVictory: {
          active: true,
          team: 1,
          alliance: 2,
          buildingId: 88,
          timeLeft: 149.4,
          duration: 150,
        },
        teams: [
          {
            team: 0,
            faction: 'ironbloom',
            name: 'P1',
            allianceTeam: 1,
            defeated: false,
            lowPower: false,
            cannons: [
              {
                buildingId: 10,
                team: 0,
                status: 'ready',
                cooldownRemaining: 0,
                fullCooldown: 45,
                chargeProgress: 1,
                constructing: false,
                buildProgress: 1,
                online: true,
                lowPower: false,
                poweredOff: false,
                empDisabled: false,
                revealed: true,
                x: 30,
                z: 32,
              },
              {
                buildingId: 11,
                team: 0,
                status: 'charging',
                cooldownRemaining: 17.4,
                fullCooldown: 45,
                chargeProgress: 0.61,
                constructing: false,
                buildProgress: 1,
                online: true,
                lowPower: false,
                poweredOff: false,
                empDisabled: false,
                revealed: true,
                x: 36,
                z: 34,
              },
            ],
            wonders: [],
            wonderStage: 0,
            wonderCountdownRemaining: null,
          },
          {
            team: 1,
            faction: 'glassbone',
            name: 'P2',
            allianceTeam: 2,
            defeated: false,
            lowPower: true,
            cannons: [
              {
                buildingId: 20,
                team: 1,
                status: 'offline',
                cooldownRemaining: 22,
                fullCooldown: 45,
                chargeProgress: 0,
                constructing: false,
                buildProgress: 1,
                online: false,
                lowPower: true,
                poweredOff: false,
                empDisabled: false,
                revealed: false,
                x: null,
                z: null,
              },
            ],
            wonders: [
              {
                buildingId: 88,
                team: 1,
                stage: 3,
                constructing: false,
                buildProgress: 1,
                ascendanceActive: true,
                countdownRemaining: 149.4,
                countdownDuration: 150,
                revealed: false,
                x: null,
                z: null,
              },
            ],
            wonderStage: 3,
            wonderCountdownRemaining: 149.4,
          },
        ],
        announcements: [],
      }),
    },
  } as unknown as HudSimLike;

  const view = getDoomsdayStackViewState(mockSim, 0, false);
  assert.equal(view.visible, true);
  assert.equal(view.pendingStrikeCount, 1);
  assert.equal(view.teams.length, 2);
  assert.equal(view.teams[0].cannons[0].timerText, 'READY');
  assert.equal(view.teams[0].cannons[1].timerText, '00:18');
  assert.equal(view.teams[1].cannons[0].timerText, 'OFFLINE');
  assert.equal(view.teams[1].wonders[0].timerText, '3/3 · 02:30');
  assert.equal(view.teams[1].canJump, false);

  // Verify DOM rendering + #227 _domCache dirty-key caching (zero DOM writes on unchanged state)
  const harness = installDoomsdayHudHarness();
  try {
    const { hud, stackEl, alertEl, rowsEl, jumped } = harness;

    // Hidden in Skirmish
    hud._updateDoomsdayStack({ gameMode: 'skirmish', teams: [] } as unknown as HudSimLike, {});
    assert.equal(stackEl.hidden, true);

    // Visible in Doomsday
    hud._updateDoomsdayStack(mockSim, {});
    assert.equal(stackEl.hidden, false);
    assert.equal(alertEl.hidden, false);
    assert.equal(alertEl.textContent, 'STRIKE INBOUND');
    assert.equal(rowsEl.children.length, 2);

    const row0 = rowsEl.children[0];
    const row1 = rowsEl.children[1];
    const row0Chips = row0.querySelectorAll('.doomsday-chip').filter((c) => !c.hidden);
    assert.equal(row0Chips[0].textContent, 'C1 READY');
    assert.equal(row0Chips[1].textContent, 'C2 00:18');
    const row1Chips = row1.querySelectorAll('.doomsday-chip').filter((c) => !c.hidden);
    assert.equal(row1Chips[0].textContent, 'OFFLINE');
    assert.equal(row1Chips[1].textContent, '3/3 · 02:30');

    // Unchanged update must produce zero DOM text writes (#227 perf guarantee)
    const writesBefore = row0Chips[1]._textWrites;
    hud._updateDoomsdayStack(mockSim, {});
    assert.equal(row0Chips[1]._textWrites, writesBefore, 'unchanged tick skips DOM writes via _domCache');

    // Clicking revealed chip jumps; clicking unrevealed enemy row/chip does NOT jump
    assert.equal(hud.handleDoomsdayTargetClick(row0Chips[0] as unknown as HTMLElement), true);
    assert.deepEqual(jumped, [{ x: 30, z: 32 }]);
    assert.equal(hud.handleDoomsdayTargetClick(row1 as unknown as HTMLElement), false);
    assert.equal(hud.handleDoomsdayTargetClick(row1Chips[0] as unknown as HTMLElement), false);
    assert.equal(jumped.length, 1);
  } finally {
    setActiveColorblindMode('normal');
    harness.restore();
  }

  // Verify HUD creates #doomsday-stack lazily on #app and topbar.css rules exist including reduced-motion
  const hudSrc = uiSources('hud');
  assert.match(hudSrc, /aside\.id = 'doomsday-stack'/);
  const topbarCss = read('styles', 'hud', 'topbar.css');
  assert.match(topbarCss, /\.doomsday-stack/);
  assert.match(topbarCss, /body\.observer-mode \.doomsday-stack/);
  assert.match(topbarCss, /:root\[data-reduced-motion='true'\] \.doomsday-stack-alert/);
  assert.match(topbarCss, /prefers-reduced-motion: reduce[\s\S]*\.doomsday-stack-alert/);
});

test('Countdown stack strictly gates enemy camera jumps under Fog of War until revealed by FoW / Starshield / Sat-Scan (#206)', () => {
  const sim = makeDoomsdaySim({ localTeam: 0, seed: 777 });
  const { sw1 } = buildTwoTeamSuperweapons(sim);
  const yard1 = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(yard1);
  let w1: SimBuildingState | null = null;
  for (const [dx, dz] of [
    [-12, -12],
    [12, 12],
    [-12, 12],
    [12, -12],
  ]) {
    w1 = sim.placeBuilding(1, 'wonder', yard1.tx + dx, yard1.tz + dz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
    });
    if (w1 && Math.hypot(w1.x - sw1.x, w1.z - sw1.z) > 12) break;
  }
  assert.ok(w1);
  sim.step(SIM_DT);

  // Team 0 has NOT scouted team 1's base: enemy coordinates must stay null and click-jump blocked
  const harness = installDoomsdayHudHarness();
  try {
    const { hud, rowsEl, jumped } = harness;
    hud._updateDoomsdayStack(asHudSim(sim), {});
    const enemyRow = rowsEl.children[1];
    assert.equal(enemyRow.dataset.revealed, 'false');
    assert.equal(enemyRow.dataset.x, undefined, 'unrevealed enemy row must omit data-x');
    assert.equal(enemyRow.dataset.z, undefined, 'unrevealed enemy row must omit data-z');
    assert.equal(hud.handleDoomsdayTargetClick(enemyRow as unknown as HTMLElement), false);
    assert.equal(jumped.length, 0);

    // Even if a faulty telemetry object leaks coordinates while revealed=false, view state must refuse them
    const badMock = {
      gameMode: 'superweapon_race',
      localTeam: 0,
      teams: sim.teams,
      doomsday: {
        active: true,
        getState: () => ({
          active: true,
          globalTelemetry: true,
          pendingStrikes: [],
          wonderVictory: {
            active: false,
            team: -1,
            alliance: -1,
            buildingId: null,
            timeLeft: 150,
            duration: 150,
          },
          teams: [
            {
              team: 1,
              faction: 'glassbone',
              name: 'Enemy',
              allianceTeam: 2,
              defeated: false,
              lowPower: false,
              cannons: [
                {
                  buildingId: 99,
                  team: 1,
                  status: 'ready',
                  cooldownRemaining: 0,
                  fullCooldown: 45,
                  chargeProgress: 1,
                  constructing: false,
                  buildProgress: 1,
                  online: true,
                  lowPower: false,
                  poweredOff: false,
                  empDisabled: false,
                  revealed: false,
                  x: 999,
                  z: 999,
                },
              ],
              wonders: [],
              wonderStage: 0,
              wonderCountdownRemaining: null,
            },
          ],
          announcements: [],
        }),
      },
    } as unknown as HudSimLike;
    const sanitized = getDoomsdayStackViewState(badMock, 0, false);
    assert.equal(sanitized.teams[0].cannons[0].revealed, false);
    assert.equal(sanitized.teams[0].cannons[0].x, null);
    assert.equal(sanitized.teams[0].canJump, false);

    // Before any reveal, both enemy cannon and wonder chips are hidden under FoW
    const enemyChipsInitial = enemyRow.querySelectorAll('.doomsday-chip').filter((c) => !c.hidden);
    const wonderChip = enemyChipsInitial.find((c) => c.dataset.kind === 'wonder');
    assert.ok(wonderChip);
    assert.equal(wonderChip.dataset.revealed, 'false');
    assert.equal(hud.handleDoomsdayTargetClick(wonderChip as unknown as HTMLElement), false);

    // Reveal team 1's superweapon via Sat-Scan / FoW -> enemy row & cannon chip unlock camera jump!
    sim.fog.revealCircle(Math.floor(sw1.x / 2), Math.floor(sw1.z / 2), 1);
    hud._updateDoomsdayStack(asHudSim(sim), {});
    assert.equal(enemyRow.tagName, 'DIV');
    const enemyTeamBtn = enemyRow.children.find((c) => c.classList.contains('doomsday-row-team'));
    assert.ok(enemyTeamBtn);
    assert.equal(enemyTeamBtn.tagName, 'BUTTON');
    assert.equal(enemyRow.dataset.revealed, 'true');
    assert.equal(Number(enemyRow.dataset.x), sw1.x);
    assert.equal(Number(enemyRow.dataset.z), sw1.z);
    assert.equal(Number(enemyTeamBtn.dataset.x), sw1.x);
    assert.equal(Number(enemyTeamBtn.dataset.z), sw1.z);
    assert.equal(hud.handleDoomsdayTargetClick(enemyRow as unknown as HTMLElement), true);
    assert.deepEqual(jumped, [{ x: sw1.x, z: sw1.z }]);
    assert.equal(wonderChip.dataset.revealed, 'false');

    // Reveal team 1's Wonder -> wonder chip unlocks camera jump to Wonder!
    sim.fog.revealCircle(w1.tx + 2, w1.tz + 2, 5);
    hud._updateDoomsdayStack(asHudSim(sim), {});
    assert.equal(wonderChip.dataset.revealed, 'true');
    assert.equal(hud.handleDoomsdayTargetClick(wonderChip as unknown as HTMLElement), true);
    assert.deepEqual(jumped[1], { x: w1.x, z: w1.z });
  } finally {
    setActiveColorblindMode('normal');
    harness.restore();
  }
});

test('Minimap and 2D HUD overlay render pulsing Catalyst Strike windup reticles with strict FoW gating (#206)', () => {
  const sim = makeDoomsdaySim({ localTeam: 0, seed: 808 });
  buildTwoTeamSuperweapons(sim);
  const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard0 && sim.doomsday);

  // Add an enemy-on-unexplored-corner strike (must stay hidden to player 0!)
  sim.doomsday.pendingStrikes.push({
    id: 501,
    team: 1,
    launcherId: 999,
    x: 340,
    z: 340,
    delayRemaining: 2.2,
    totalDelay: 2.5,
    launchedAtSec: 5,
  });
  assert.equal(getVisibleDoomsdayStrikes(asHudSim(sim), 0, false).length, 0, 'unrevealed strike must not render');

  // Now enemy fires a strike onto player 0's Construction Yard -> revealed & renders on both minimap and 2D overlay!
  assert.equal(sim.castPower(1, 'catalyst_strike', yard0.x, yard0.z), true);
  const visibleStrikes = getVisibleDoomsdayStrikes(asHudSim(sim), 0, false);
  assert.equal(visibleStrikes.length, 1);
  assert.equal(visibleStrikes[0].x, yard0.x);
  assert.equal(visibleStrikes[0].z, yard0.z);

  const dom = installGlobalFakeDom();
  const { ctx: miniCtx, calls: miniCalls, texts: miniTexts } = createRecordingCanvasCtx();
  const makeCanvas = () =>
    ({
      width: 264,
      height: 264,
      getContext: () => miniCtx,
      addEventListener() {},
    }) as unknown as HTMLCanvasElement;
  try {
    setActiveColorblindMode('deuteranopia');
    const minimap = new MinimapController(makeCanvas());
    minimap._drawDoomsdayStrikeReticles(miniCtx, asMinimapSim(sim), 0, false, 264, 264, 1.2);
    assert.equal(miniTexts.length, 0, 'minimap reticle draws zero text labels');
    assert.ok(
      miniCalls.some((c) => c.op === 'arc'),
      'minimap reticle draws blast & convergence rings'
    );
    assert.ok(
      miniCalls.some((c) => c.op === 'lineTo'),
      'minimap reticle draws crosshair ticks'
    );

    // 2D Overlay reticle on-screen at yard0
    const { ctx: ovCtx, calls: ovCalls, texts: ovTexts } = createRecordingCanvasCtx();
    const hud = Object.create(HUDController.prototype) as HUDController;
    hud._projScratch = { x: 0, y: 0, ndcZ: 0, visible: false };
    hud._projScratch2 = { x: 0, y: 0, ndcZ: 0, visible: false };

    const cam = new Camera();
    cam.jumpTo(yard0.x, yard0.z);
    cam.update(0.1);
    hud._drawDoomsdayStrikeReticles(ovCtx, asHudSim(sim), {}, cam.viewProj, 1280, 720, 1.2);
    assert.ok(
      ovCalls.some((c) => c.op === 'lineTo'),
      '2D overlay draws blast ring & crosshairs'
    );
    assert.ok(
      ovTexts.some((t) => /^STRIKE T-\d+\.\ds$/.test(t)),
      '2D overlay displays countdown timer badge'
    );

    // Off-screen camera still renders directional warning chevron
    const { ctx: offCtx, calls: offCalls } = createRecordingCanvasCtx();
    cam.jumpTo(340, 340);
    cam.update(0.1);
    hud._drawDoomsdayStrikeReticles(offCtx, asHudSim(sim), {}, cam.viewProj, 1280, 720, 1.2);
    assert.ok(
      offCalls.some((c) => c.op === 'fill'),
      '2D overlay draws off-screen directional chevron toward incoming strike'
    );
  } finally {
    setActiveColorblindMode('normal');
    dom.restore();
  }
});

test('Alert Stack merges doomsday_built/ready/launch/wonder_stage and DoomsdayCueTracker drives Holo-Comms & Web Audio sirens (#206)', () => {
  assert.equal(DOOMSDAY_ALERT_FAMILIES.size, 4);
  assert.equal(alertFamilyFor('doomsday_built', null), 'doomsday_built');
  assert.equal(alertFamilyFor('doomsday_ready', null), 'doomsday_ready');
  assert.equal(alertFamilyFor('doomsday_launch', null), 'doomsday_launch');
  assert.equal(alertFamilyFor('wonder_stage', null), 'wonder_stage');

  assert.ok(CUE_TRANSMISSION_META.doomsday_built);
  assert.ok(CUE_TRANSMISSION_META.doomsday_ready);
  assert.ok(CUE_TRANSMISSION_META.doomsday_launch);
  assert.ok(CUE_TRANSMISSION_META.wonder_stage);

  const launchOpts = alertToastOptions('doomsday_launch', 'superweapon', 80, 90);
  assert.equal(launchOpts.family, 'doomsday_launch');
  assert.equal(launchOpts.jump, true);
  assert.equal(launchOpts.x, 80);
  assert.equal(launchOpts.z, 90);

  // Merging: unrevealed + revealed chips of the same family merge cleanly into 1 chip without exceeding cap
  const stack = new AlertStackModel();
  const b1 = stack.push(
    {
      title: 'P2: SILO ONLINE',
      detail: 'FoW',
      tone: 'warning',
      ttlMs: 6500,
      family: 'doomsday_built',
      severity: 3,
      jump: false,
    },
    1000
  );
  const b2 = stack.push(
    {
      title: 'P3: SILO ONLINE',
      detail: 'Revealed',
      tone: 'warning',
      ttlMs: 6500,
      family: 'doomsday_built',
      x: 160,
      z: 160,
      severity: 3,
      jump: true,
    },
    1100
  );
  assert.equal(b1.merged, false);
  assert.equal(b2.merged, true);
  assert.equal(b2.chip.count, 2);
  assert.equal(b2.chip.x, 160);
  assert.equal(b2.chip.jump, true);

  // Saturation salvo (2 launches) merges cleanly into 1 doomsday_launch chip
  const l1 = stack.push(
    {
      title: 'LAUNCH 1',
      tone: 'alert',
      ttlMs: 7500,
      family: 'doomsday_launch',
      x: 60,
      z: 60,
      severity: 5,
      jump: true,
    },
    1200
  );
  const l2 = stack.push(
    {
      title: 'LAUNCH 2',
      tone: 'alert',
      ttlMs: 7500,
      family: 'doomsday_launch',
      x: 62,
      z: 61,
      severity: 5,
      jump: true,
    },
    1300
  );
  assert.equal(l1.merged, false);
  assert.equal(l2.merged, true);
  assert.equal(l2.chip.count, 2);

  stack.push(
    {
      title: 'READY',
      tone: 'alert',
      ttlMs: 7000,
      family: 'doomsday_ready',
      x: 30,
      z: 30,
      severity: 4,
      jump: true,
    },
    1400
  );
  stack.push(
    {
      title: 'SPIRE STAGE 3/3',
      tone: 'alert',
      ttlMs: 7000,
      family: 'wonder_stage',
      severity: 5,
      jump: false,
    },
    1500
  );
  stack.push(
    {
      title: 'COMBAT',
      tone: 'alert',
      ttlMs: 7000,
      family: 'combat',
      x: 40,
      z: 40,
      severity: 4,
      jump: true,
    },
    1600
  );
  assert.equal(stack.live(1650).length, ALERT_STACK_CAP);

  // Live DoomsdayCueTracker + HoloCommsController verification on real Simulation
  const sim = makeDoomsdaySim({ localTeam: 0, seed: 206 });
  buildTwoTeamSuperweapons(sim);
  const w1 = placeBuildingNearTeam(sim, 1, 'wonder', { free: true, instant: true });
  const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(w1 && yard0);
  sim.step(SIM_DT);

  const holoDom = installHoloCommsDom();
  try {
    const { holo, assertCaptionsMuted, events, hooks } = createCueTrackerCollector(holoDom.holoRoot);
    const tracker = new DoomsdayCueTracker();

    // Update once while the enemy silo is still under fog (before Wonder Stage-3 countdown clears fog around w1)
    tracker.update(asHudSim(sim), { localFaction: 'ironbloom', captionsEnabled: false }, hooks);

    // Enemy fires onto player 0's yard & advances wonder to stage 3 (which clears FoW around the Wonder)
    sim.teams[1].credits = 50000;
    sim.teams[1].alloy = 20000;
    assert.equal(sim.castPower(1, 'catalyst_strike', yard0.x, yard0.z), true);
    assert.equal(advanceWonderStrict(sim, 1, w1.id).ok, true);
    assert.equal(advanceWonderStrict(sim, 1, w1.id).ok, true);

    tracker.update(asHudSim(sim), { localFaction: 'ironbloom', captionsEnabled: false }, hooks);

    // Decoupled captions: card activates without populating subtitle or logging captions
    assertCaptionsMuted(holoDom.subtitleEl);

    // All 4 announcement families triggered Holo-Comms & Alert toasts
    for (const cue of ['doomsday_built', 'doomsday_ready', 'doomsday_launch', 'wonder_stage']) {
      assert.ok(
        events.holo.some((h) => h.cue === cue),
        `Holo-Comms cue fired: ${cue}`
      );
      assert.ok(
        events.toasts.some((t) => t[4]?.family === cue),
        `Toast family fired: ${cue}`
      );
    }

    // Unrevealed enemy silo built toast must NOT leak coordinates or set jump: true
    const enemyName = (sim.teams[1].name || 'TEAM 2').toUpperCase();
    const enemyBuiltToast = events.toasts.find((t) => t[4]?.family === 'doomsday_built' && t[0].includes(enemyName));
    assert.ok(enemyBuiltToast, 'captured enemy doomsday_built toast');
    assert.equal(enemyBuiltToast[4]?.jump, false);
    assert.equal(enemyBuiltToast[4]?.x, undefined);
    assert.equal(enemyBuiltToast[4]?.z, undefined);

    // Incoming launch onto player yard IS revealed -> jumpable to yard0 coordinates
    const launchToast = events.toasts.find((t) => t[4]?.family === 'doomsday_launch');
    assert.ok(launchToast);
    assert.equal(launchToast[4]?.jump, true);
    assert.equal(launchToast[4]?.x, yard0.x);
    assert.equal(launchToast[4]?.z, yard0.z);

    // Web Audio sirens & stingers wired cleanly
    assert.ok(events.announcements.some((a) => a[0] === 'superweapon_ready'));
    assert.ok(events.announcements.some((a) => a[0] === 'orbital_warning'));
    assert.ok(events.sfx.some((s) => s[0] === 'orbital_reentry'));
    assert.ok(events.sfx.some((s) => s[0] === 'wonder_stage'));
    assert.ok(events.pings.some((p) => p[0] === 'superweapon'));
    assert.ok(events.alerts.length >= 1);
    assert.ok(events.music.length >= 1);

    // seedFromSim suppresses replay of already-recorded announcements
    const seeded = new DoomsdayCueTracker();
    seeded.seedFromSim(asHudSim(sim));
    const replayEvents: unknown[][] = [];
    seeded.update(
      asHudSim(sim),
      { localFaction: 'ironbloom', captionsEnabled: true },
      { onToast: (...a: unknown[]) => replayEvents.push(a) }
    );
    assert.equal(replayEvents.length, 0);

    // Verify main.ts hooks DoomsdayCueTracker
    const mainSrc = appSource;
    assert.match(mainSrc, /new DoomsdayCueTracker\(\)/);
    assert.match(mainSrc, /doomsdayCueTracker\.update\(/);

    holo.destroy();
  } finally {
    holoDom.restore();
  }
});

test('DoomsdayCueTracker uses dynamic Lockdown keybind ([L] default, never [D]) & excess silo charge zeroes under cap', () => {
  const map = generateMap('rustbasin');
  const sim = new Simulation(asSimMap(map), {
    enableAI: false,
    seed: 20699,
    gameMode: 'superweapon_race',
    superweaponConfig: { catalystCap: 'one' as unknown as SuperweaponRaceConfig['catalystCap'] },
    slots: [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', allianceTeam: 2 },
    ],
  });
  const swPrimary = placeBuildingNearTeam(sim, 0, 'superweapon', { free: true, instant: true });
  const swCaptured = placeBuildingNearTeam(sim, 1, 'superweapon', { free: true, instant: true });
  assert.ok(swPrimary && swCaptured);
  swCaptured.team = 0;
  swCaptured.charge = 45;
  for (let i = 0; i < 6; i++) sim.step(SIM_DT);
  assert.equal(swCaptured.charge, 0, 'excess superweapon beyond catalystCap=1 keeps zero charge');

  const tracker = new DoomsdayCueTracker();
  const mockSim = {
    gameMode: 'superweapon_race',
    gameOver: false,
    localTeam: 0,
    teams: sim.teams,
    doomsday: {
      getState: () => ({
        active: true,
        strikeWindupSec: 2.5,
        teams: [],
        pendingStrikes: [
          {
            id: 77,
            team: 1,
            launcherId: 901,
            revealed: true,
            delayRemaining: 2.5,
            totalDelay: 2.5,
            x: 100,
            z: 100,
          },
        ],
        announcements: [{ seq: 1, kind: 'doomsday_launch', team: 1, faction: 'glassbone', buildingId: 901 }],
      }),
    },
  } as unknown as HudSimLike;
  const toastsDefault: Array<[string, string]> = [];
  tracker.update(
    mockSim,
    { localFaction: 'ironbloom', captionsEnabled: false, ignoreFog: true },
    { onToast: (...a: unknown[]) => toastsDefault.push(a as [string, string]) }
  );
  assert.equal(toastsDefault.length, 1);
  assert.ok(toastsDefault[0][1].includes('[L]'), `expected [L] lockdown hint, got: ${toastsDefault[0][1]}`);
  assert.equal(toastsDefault[0][1].includes('[D]'), false);

  const trackerCustom = new DoomsdayCueTracker();
  const toastsCustom: Array<[string, string]> = [];
  trackerCustom.update(
    mockSim,
    {
      localFaction: 'ironbloom',
      captionsEnabled: false,
      ignoreFog: true,
      keybinds: { compoundLockdown: 'KeyK' },
    },
    { onToast: (...a: unknown[]) => toastsCustom.push(a as [string, string]) }
  );
  assert.ok(toastsCustom[0][1].includes('[K]'), `expected custom [K] lockdown hint, got: ${toastsCustom[0][1]}`);
});
