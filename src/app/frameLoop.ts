import { cityFrame } from '../game/sim/cityPresentation.js';
import type { RenderCameraLike } from '../engine/renderer.js';
import type { RenderSimulationLike, RenderUiStateLike } from '../engine/render/programsAndBuffers.js';
import { extractSignageStateFromSim } from '../engine/htmlSignageAtlas.js';
import { nextOrbitalMap } from '../game/campaign/finale/pentadSkirmish.js';
import { crossingReport } from '../game/campaign/finale/orbitalFront.js';
import { applyCameraPathPose, sampleCameraPath } from '../engine/cameraPath.js';
import { INTRO_TITLE_START_SEC, introDayGradeAt, introWaveAt } from '../engine/introTimeline.js';
import {
  beginDisasterCameraPose,
  resolveDisasterCameraTakeover,
  stepDisasterCameraPose,
} from '../engine/disasterCamera.js';
import { CINEMATIC_RETURN_GLIDE_DURATION_SEC, createCameraGlide, stepCameraGlide } from '../engine/cameraGlide.js';
import { SIM_DT, MAPS, BUILDINGS, normalizeGauntletConfig } from '../game/config.js';
import { clamp } from '../engine/math.js';
import { resolveMatchWinner, type ReplaySimLike } from '../game/replayManager.js';
import { buildReplaySummary, endgameSignoffCue } from '../game/replaySession.js';
import type { HudSimLike, PerfGovernorState } from '../ui/hud.js';
import { minimapViewOptions, type MinimapCameraLike, type MinimapSimLike } from '../ui/minimap.js';
import { computeAutoDirectorTarget } from '../ui/observerHud.js';
import { canOfferSoloRematch, type EndgameDebriefData } from '../ui/dialogs.js';
import { t } from '../i18n/format.js';
import { getLocalizedMapName } from '../i18n/catalogFormat.js';
import { formatDisasterLabel, formatDisasterSubtitle } from '../i18n/simFormat.js';
import type { FtueSimLike } from '../ui/ftueCoach.js';
import { recordMatchResult } from '../ui/matchHistory.js';
import { shouldRefreshNetStatus } from '../net/webmcp/session.js';
import { buildDeterministicOrbitalDebrief } from '../ai/localAi.js';
import { REVIEW_FIXED_TIME_SEC } from '../dev/reviewPoses.js';
import type { SimulationLike } from '../game/types.js';
import { isSimClockHeld, nextTrackedZoomHeight, saveIntroSettings } from '../ui/introSettings.js';
import { type GameBindings } from './mount.js';

// Guest playback already samples between buffered snapshots every frame.
// A paused clock retains its fraction, avoiding a hop on pause and resume.
function motionFraction({ live, replayManager, introSession }: GameBindings, guest: boolean) {
  const playback = replayManager.playback;
  if (guest || live.sim?.gameOver || playback?.ended || isSimClockHeld(introSession)) return 1;
  return clamp(playback ? playback.accumulator / playback.stepDt : live.accumulator / SIM_DT, 0, 1);
}

export function frame(bindings: GameBindings, now: number): void {
  const {
    _cinOpts,
    _cinOut,
    ambience,
    audio,
    camera,
    cataclysmLabelEl,
    cataclysmOverlayEl,
    cataclysmSubtitleEl,
    clearAutosave,
    completeMatchIntro,
    currentFront,
    discardPendingSimEvents,
    dispatchAudioCues,
    doomsdayCueTracker,
    finishMatchIntro,
    flushDeferredIntroToast,
    frameHold,
    frameState,
    ftueCoach,
    gameCanvas,
    getHudMusicState,
    getLocalTeam,
    getRenderSim,
    graphicsNotice,
    hitIntroTitle,
    holoComms,
    introOverlay,
    introSession,
    isObserving,
    isOpeningCameraHeld,
    legendHud,
    live,
    localAi,
    metrics,
    music,
    netSession,
    newSeedRematch,
    perfGovernor,
    placeKillsByName,
    placeLossesByName,
    recordPlaceCombatStats,
    refreshSectorNewsTicker,
    renderHoverWorld,
    renderSelectedIds,
    renderUiStateObj,
    replayManager,
    resolvePlayerCallsigns,
    saveAutosave,
    sendFinalReplayToPeers,
    setPaused,
    showCampaignDesk,
    siegeCueTracker,
    stepHostSimTick,
    syncCanvasSize,
    syncDefeatedObserverMode,
    syncWakeLockWanted,
    syncWebMcp,
    triggerAiBanter,
    uiState,
    updateHudNetStatus,
    voiceOrNotice,
  } = bindings;

  bindings.app.frame(bindings.frame);

  const rawFrameMs = Math.max(0, now - live.prevTime);
  const rawDt = Math.min(rawFrameMs * 0.001, 0.25);
  live.prevTime = now;

  if (rawDt > 0.0001) {
    const instFps = 1 / rawDt;
    metrics.fps = metrics.fps * 0.9 + instFps * 0.1;
  }

  perfGovernor.recordFrameMs(rawFrameMs);
  const relief = perfGovernor.getReliefState();
  metrics.perfGovernor = relief as PerfGovernorState;
  let reliefChanged = false;
  if (
    relief.level !== live.lastAppliedReliefLevel ||
    relief.dprCap !== live.lastAppliedReliefDprCap ||
    relief.dprScale !== live.lastAppliedReliefDprScale ||
    relief.allowRtGi !== live.lastAppliedReliefAllowRtGi ||
    relief.shadowCadence !== live.lastAppliedReliefShadowCadence ||
    relief.maxPointLights !== live.lastAppliedReliefMaxLights ||
    relief.particleScale !== live.lastAppliedReliefParticleScale ||
    relief.allowExtraShadows !== live.lastAppliedReliefAllowExtraShadows
  ) {
    reliefChanged = true;
    live.lastAppliedReliefLevel = relief.level;
    live.lastAppliedReliefDprCap = relief.dprCap;
    live.lastAppliedReliefDprScale = relief.dprScale;
    live.lastAppliedReliefAllowRtGi = relief.allowRtGi;
    live.lastAppliedReliefShadowCadence = relief.shadowCadence;
    live.lastAppliedReliefMaxLights = relief.maxPointLights;
    live.lastAppliedReliefParticleScale = relief.particleScale;
    live.lastAppliedReliefAllowExtraShadows = relief.allowExtraShadows;
    live.renderer?.setPerfRelief({
      level: relief.level,
      dprCap: relief.dprCap,
      dprScale: relief.dprScale,
      maxParticles: relief.maxParticles,
      maxPointLights: relief.maxPointLights,
      ambientTrafficScale: relief.ambientTrafficScale,
      disableRtGi: !relief.allowRtGi,
      shadowSkip: relief.shadowCadence,
      trimAmbientFx: relief.level > 0,
      signageIntervalMs: relief.signageIntervalMs,
      maxEnvLights: relief.maxEnvLights,
      enableWetCurbSsr: relief.enableWetCurbSsr,
      particleScale: relief.particleScale,
      allowExtraShadows: relief.allowExtraShadows,
    });
  }

  if (live.canvasCssDirty || reliefChanged || (relief.dprCap !== null && relief.dprCap !== live.lastSyncDprCap)) {
    syncCanvasSize();
  }
  // About once a second while online in a match: no event fires while snapshots stop arriving,
  // so this is what shows STALLED and keeps the RTT current. The HUD writes only changed text.
  if (
    shouldRefreshNetStatus(now, live.lastNetStatusRefreshAt, {
      online: netSession.isOnline(),
      inMatch: netSession.inMatch,
    })
  ) {
    live.lastNetStatusRefreshAt = now;
    updateHudNetStatus();
  }
  // The sim's disaster cinematic, or Siege's camera-only Dreadnought Fall: either one takes the camera
  const guest = !replayManager.playback && netSession.isGuest();
  _cinOpts.gameOver = Boolean(live.sim?.gameOver);
  _cinOpts.alpha = motionFraction(bindings, guest);
  const activeCin = resolveDisasterCameraTakeover(live.sim?.disasters, _cinOpts, _cinOut);
  if (activeCin && !live.wasCinematicActive) {
    live.cinematicReturnCam = { x: camera.targetX, z: camera.targetZ, height: camera.height };
    live.disasterCameraPose = beginDisasterCameraPose(camera);
    live.cameraGlide = null;
    // A camera-only takeover leaves commands live, so the player keeps their pointer and keyboard locks
    if (activeCin.mode === 'cinematic') {
      live.input.releaseLocks?.();
      live.input.resetInputState?.();
    }
  } else if (live.wasCinematicActive && !activeCin) {
    live.disasterCameraPose = null;
    camera.focusElevation = 0;
    if (cataclysmOverlayEl) {
      cataclysmOverlayEl.classList.remove('is-active');
      cataclysmOverlayEl.hidden = true;
      cataclysmOverlayEl.setAttribute('aria-hidden', 'true');
    }
    if (live.cinematicReturnCam && live.sim && !live.sim.gameOver) {
      live.cameraGlide = createCameraGlide(
        { x: camera.targetX, z: camera.targetZ, height: camera.height },
        { x: live.cinematicReturnCam.x, z: live.cinematicReturnCam.z, height: live.cinematicReturnCam.height },
        CINEMATIC_RETURN_GLIDE_DURATION_SEC,
        false
      );
    }
    live.cinematicReturnCam = null;
  }
  if (activeCin && cataclysmOverlayEl) {
    const cinKind = activeCin.kind;
    const cinTitle =
      activeCin.mode === 'camera' && activeCin.label === 'DREADNOUGHT FALL'
        ? t('uiFront.main.cataclysm.dreadnoughtFall', undefined, 'DREADNOUGHT FALL')
        : formatDisasterLabel({ type: cinKind, label: activeCin.label });
    const cinSub =
      activeCin.mode === 'camera'
        ? t(
            'uiFront.main.cataclysm.dreadnoughtSubtitle',
            undefined,
            'ORBITAL DREADNOUGHT ENTERING ATMOSPHERE — CAMERA LOCKED'
          )
        : formatDisasterSubtitle({ type: cinKind, subtitle: activeCin.subtitle });
    if (!live.wasCinematicActive || cinKind !== live.lastCinKind) {
      cataclysmOverlayEl.hidden = false;
      cataclysmOverlayEl.setAttribute('aria-hidden', 'false');
      cataclysmOverlayEl.dataset.kind = cinKind;
      cataclysmOverlayEl.classList.add('is-active');
      live.lastCinKind = cinKind;
    }
    if (cataclysmLabelEl && cinTitle && cinTitle !== live.lastCinTitle) {
      live.lastCinTitle = cinTitle;
      cataclysmLabelEl.textContent = cinTitle;
    }
    if (cataclysmSubtitleEl && cinSub && cinSub !== live.lastCinSubtitle) {
      live.lastCinSubtitle = cinSub;
      cataclysmSubtitleEl.textContent = cinSub;
    }
  }
  live.wasCinematicActive = Boolean(activeCin);
  if (!activeCin) {
    live.lastCinKind = '';
    live.lastCinTitle = '';
    live.lastCinSubtitle = '';
  }

  const campaign =
    live.sim?.campaignRuntime && !replayManager.playback && live.campaignSession?.isActive()
      ? live.campaignSession
      : null;
  let aftermath = live.sim?.gameOver ? campaign?.aftermath : undefined;
  let arrived = false;
  live.input.update(rawDt);
  if (activeCin) {
    // Written after input every frame, paused or not: pans, zooms, turns and jumps cannot move the view
    if (!live.disasterCameraPose) live.disasterCameraPose = beginDisasterCameraPose(camera);
    const takeoverRunning = !uiState.paused && !live.dialogs.isAnyModalOpen();
    stepDisasterCameraPose(live.disasterCameraPose, activeCin, camera, rawDt, takeoverRunning);
  } else if (aftermath?.panning) {
    if (!uiState.paused && !document.hidden && !live.dialogs.isAnyModalOpen()) {
      arrived = aftermath.stepCamera(camera, rawDt);
    }
  } else if (live.activeIntro && !live.loadingScreenHoldsIntro && !uiState.paused && !live.dialogs.isAnyModalOpen()) {
    live.activeIntro.elapsed += rawDt;
    const tSec = live.activeIntro.elapsed;
    const pose = sampleCameraPath(live.activeIntro.path, tSec);
    applyCameraPathPose(camera, pose);

    // 0..1s: fade from black curtain
    const u = clamp(tSec, 0, 1);
    const curtainOpacity = 1 - u * u * (3 - 2 * u);
    introOverlay.setCurtainOpacity(curtainOpacity);

    // 1..4s: render-only power-up wave travelling far -> near along the road the camera follows
    const wave = introWaveAt(tSec, live.activeIntro.wavePathLength);
    if (wave.weight > 0) {
      live.renderer?.setIntroPowerWave?.(
        live.activeIntro.waveOriginX,
        live.activeIntro.waveOriginZ,
        wave.front,
        wave.weight
      );
    } else {
      live.renderer?.clearIntroPowerWave?.();
    }
    // Day-start grade: dark while the wave runs, released to the map's own time of day by hand-over
    live.renderer?.setIntroDayGrade?.(introDayGradeAt(tSec, true));

    // Leave the full reading window before the camera hands off to the HUD.
    if (tSec >= INTRO_TITLE_START_SEC) hitIntroTitle(live.activeIntro);

    // 7.5s: settle on default Yard pose + open ambient music
    if (tSec >= 7.5 && !live.activeIntro.ambientOpened) {
      live.activeIntro.ambientOpened = true;
      music.openIntroAmbient({
        mapId: live.activeIntro.mapId,
        factionId: live.activeIntro.factionId,
        mapSeed: live.activeIntro.mapSeed,
        themeMusic: live.activeIntro.themeMusic,
      });
    }

    // 9.0s: retract letterbox bars & fade HUD in
    if (tSec >= 9.0 && !live.activeIntro.letterboxRetracted) {
      live.activeIntro.letterboxRetracted = true;
      introOverlay.retractLetterboxAndShowHud();
      document.body?.classList?.remove('is-match-intro');
      flushDeferredIntroToast();
    }

    if (tSec >= live.activeIntro.duration) {
      finishMatchIntro(false);
    }
  } else if (live.cameraTourPath && !uiState.paused && !live.dialogs.isAnyModalOpen()) {
    live.cameraTourPath.elapsed += rawDt;
    const tourPose = sampleCameraPath(live.cameraTourPath.path, live.cameraTourPath.elapsed);
    applyCameraPathPose(camera, tourPose);
    if (tourPose.done || live.cameraTourPath.elapsed >= live.cameraTourPath.path.durationSec) {
      live.cameraTourPath = null;
    }
  } else if (
    live.observerAutoDirector &&
    live.sim &&
    !uiState.paused &&
    !live.dialogs.isAnyModalOpen() &&
    !live.cameraGlide
  ) {
    const target = computeAutoDirectorTarget(
      live.sim as unknown as Parameters<typeof computeAutoDirectorTarget>[0],
      live.observerHud.directorState,
      now * 0.001
    );
    if (target) {
      const blend = clamp(1 - Math.exp(-rawDt * 2.2), 0, 1);
      const gx = clamp(target.wx, camera.worldMin, camera.worldMax);
      const gz = clamp(target.wz, camera.worldMin, camera.worldMax);
      camera.goalTargetX = camera.goalTargetX + (gx - camera.goalTargetX) * blend;
      camera.goalTargetZ = camera.goalTargetZ + (gz - camera.goalTargetZ) * blend;
    }
  } else if (live.cameraGlide) {
    // The glide waits while paused or behind a menu. A locked glide still pins the camera then, so
    // a pan made while paused cannot move the view off the glide's path.
    const glideRunning = !uiState.paused && !live.dialogs.isAnyModalOpen();
    if (
      (glideRunning || live.cameraGlide.locked) &&
      stepCameraGlide(live.cameraGlide, camera, glideRunning ? rawDt : 0)
    ) {
      if (introSession.introPlaying) {
        completeMatchIntro(false);
      } else {
        live.cameraGlide = null;
        ftueCoach.onIntroHandover();
      }
    }
  }
  camera.update(rawDt);
  const zoomTrackerIdle =
    introSession.introPlaying ||
    Boolean(live.activeIntro) ||
    Boolean(live.cameraTourPath) ||
    Boolean(live.cameraGlide) ||
    Boolean(activeCin);
  if (zoomTrackerIdle || !live.dialogs.hasActiveMatch) {
    // Scripted camera moves (intro, tour, glide, cinematic) are never a player zoom
    live.zoomTrackerBaseline = null;
  } else if (!uiState.paused) {
    const clampedGoalH = clamp(camera.goalHeight, camera.minHeight, camera.maxHeight);
    const trackedChange = nextTrackedZoomHeight(live.zoomTrackerBaseline, clampedGoalH);
    live.zoomTrackerBaseline = clampedGoalH;
    if (trackedChange !== null) {
      live.savedCameraHeight = trackedChange;
    }
    if (Math.abs(live.savedCameraHeight - live.lastPersistedCameraHeight) > 0.25) {
      live.cameraHeightSaveAccum += rawDt;
      if (live.cameraHeightSaveAccum >= 0.4) {
        live.cameraHeightSaveAccum = 0;
        live.lastPersistedCameraHeight = live.savedCameraHeight;
        saveIntroSettings({ savedCameraHeight: live.savedCameraHeight });
      }
    } else {
      live.cameraHeightSaveAccum = 0;
    }
  }
  audio.setListener(camera.targetX, camera.targetZ, camera.height, camera.yaw);
  const activeSimForAmbience = live.dialogs.hasActiveMatch && live.sim && !live.sim.gameOver ? getRenderSim() : null;
  // Dropping the acoustic view evicts spatial voices, including shots still
  // travelling to the listener. Quiet the motors but keep that last blast.
  const settling = campaign && live.sim?.gameOver && (!aftermath || aftermath.active);
  const acousticView = settling ? getRenderSim() : activeSimForAmbience;
  audio.update(
    rawDt,
    live.activeSeekToken ? null : acousticView,
    Boolean(live.renderer?.ignoreFog),
    uiState.paused || Boolean(settling || replayManager.playback?.paused)
  );
  if (arrived) dispatchAudioCues();
  const ambienceFog = activeSimForAmbience?.fog;
  ambience.update(rawDt, {
    sim: activeSimForAmbience,
    map: activeSimForAmbience?.map ?? null,
    camera,
    isExplored:
      live.renderer?.ignoreFog || typeof ambienceFog?.isWorldExplored !== 'function'
        ? null
        : (wx: number, wz: number) => ambienceFog.isWorldExplored(wx, wz),
  });
  if (activeSimForAmbience) {
    music.checkLandmarkDiscovery(activeSimForAmbience);
  }
  music.update(rawDt);
  holoComms.renderFrame(rawDt);

  metrics.camX = camera.targetX;
  metrics.camZ = camera.targetZ;
  metrics.camH = camera.height;

  const simT0 = performance.now();
  if (live.sim && !uiState.paused && !live.sim.gameOver) {
    if (replayManager.playback) {
      const stepped = replayManager.updatePlayback(rawDt, live.sim as unknown as ReplaySimLike);
      if (live.activeSeekToken) {
        discardPendingSimEvents();
      } else if (stepped.length > 0) {
        live.consumeSelectionSwaps();
        dispatchAudioCues();
      }
      live.syncReplayBarUi();
    } else if (isSimClockHeld(introSession)) {
      live.accumulator = 0;
    } else if (netSession.isGuest()) {
      live.sim.stepNetClient?.(rawDt, netSession.getSnapshotBuffer?.());
      syncDefeatedObserverMode();
      dispatchAudioCues();
    } else {
      stepHostSimTick(rawDt);
      syncDefeatedObserverMode();
      const simWithShake = live.sim as unknown as {
        cameraShake?: number;
        cameraShakeX?: number;
        cameraShakeZ?: number;
      };
      if ((simWithShake.cameraShake ?? 0) > 0) {
        const activeDis = live.sim.disasters?.activeDisaster;
        const shockList = live.sim.disasters?.shockwaves;
        const lastShock = Array.isArray(shockList) && shockList.length > 0 ? shockList[shockList.length - 1] : null;
        const shakeX = simWithShake.cameraShakeX ?? activeDis?.wx ?? lastShock?.x;
        const shakeZ = simWithShake.cameraShakeZ ?? activeDis?.wz ?? lastShock?.z;
        camera.addShake(simWithShake.cameraShake!, shakeX, shakeZ);
        simWithShake.cameraShake = 0;
        simWithShake.cameraShakeX = undefined;
        simWithShake.cameraShakeZ = undefined;
      }
      live.consumeSelectionSwaps();
      if (!campaign || !live.sim.gameOver) dispatchAudioCues();
      const catActive = Boolean(
        live.sim.disasters?.activeDisaster ||
        live.sim.relics?.relics?.some((r) => r && r.carrierId != null) ||
        live.sim.relics?.ascendance?.active ||
        live.sim.worldMechanics?.sacredVictory?.active
      );
      if (!music.manualMode && catActive !== live.lastCataclysmMusic && !uiState.paused && !live.dialogs.isOpen?.()) {
        live.lastCataclysmMusic = catActive;
        const exitMode =
          !catActive && (music.sustainedCombatSec >= 1.6 || music.combatHeat >= 6.0) ? 'battle' : 'ambient';
        music.setContext({ mode: catActive ? 'cataclysm' : exitMode });
      }
      if (live.dialogs.hasActiveMatch && !netSession.isOnline()) {
        live.autosaveAccum += rawDt;
        if (live.autosaveAccum >= 10.0) {
          live.autosaveAccum = 0;
          saveAutosave();
        }
      }
    }

    // Track local Construction Yard damage for holo-comms glitches & voice alerts
    const localTeam = getLocalTeam();
    const localFaction = (localTeam >= 0 ? live.sim.teams?.[localTeam]?.faction : undefined) || 'ironbloom';
    const yard =
      localTeam >= 0
        ? (live.sim.buildings || []).find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard')
        : undefined;
    if (yard && !live.sim.gameOver) {
      live.hadLocalYard = true;
      const maxHp = Math.max(1, yard.maxHp || BUILDINGS.yard?.hp || 2000);
      const hpRatio = clamp(yard.hp / maxHp, 0, 1);
      if (hpRatio < live.lastYardHpRatio - 0.005) {
        holoComms.notifyYardDamage(hpRatio, { faction: localFaction, forceOpen: !live.settings.voicesDisabled });
        if (hpRatio <= 0.25 && live.lastYardHpRatio > 0.25) {
          voiceOrNotice('yard_critical', localFaction, yard);
        } else {
          voiceOrNotice('yard_under_attack', localFaction, yard);
        }
        if (hpRatio <= 0.5 && live.lastYardHpRatio > 0.5) {
          triggerAiBanter(localFaction, 'yard_breach', { hpRatio });
        }
      } else if (hpRatio >= 0.99 && live.lastYardHpRatio < 0.99) {
        holoComms.clearYardDamage();
      }
      live.lastYardHpRatio = hpRatio;
    } else if (live.hadLocalYard && localTeam >= 0 && !live.sim.gameOver && !live.defeatedObserverActive) {
      live.hadLocalYard = false;
      live.lastYardHpRatio = 0;
      holoComms.notifyYardDamage(0, { faction: localFaction, forceOpen: !live.settings.voicesDisabled });
      voiceOrNotice('yard_lost', localFaction);
    }
  }
  // Handle a completed mission before its first draw, even if the final
  // step ran between frames. Distance culling needs the destination listener.
  const finalFrame = campaign && live.sim?.gameOver && !aftermath;
  if (finalFrame && live.sim) {
    campaign.syncFrame(live.sim, rawDt);
    aftermath = campaign.aftermath;
    if (gameCanvas) aftermath?.focusImpact(live.sim, camera, gameCanvas);
    if (aftermath?.panning) live.cameraGlide = null;
    else dispatchAudioCues();
  }
  if (netSession.isOnline()) {
    live.mpStatusAccum += rawDt;
    if (live.mpStatusAccum >= 0.5) {
      live.mpStatusAccum = 0;
      updateHudNetStatus();
    }
  }
  metrics.simMs = performance.now() - simT0;

  if (live.sim && !live.sim.gameOver && live.endgameShown) {
    // Host transitioned a Holdout victory into Endless mode: resume guest cleanly.
    if (live.dialogs.endgameDialog?.open) {
      live.dialogs.closeAll();
    }
    live.endgameShown = false;
    live.defeatSequencePending = false;
    live.matchHistoryRecorded = false;
    live.lastFinalizedReplay = null;
    live.lastFinalizedReplayBytes = null;
    netSession.resetReplayDelivery();
    live.endScreenDismissed = false;
    setPaused(false);
    live.dialogs.hasActiveMatch = true;
    music.setContext({ mode: 'ambient', matchOver: false });
    const cueView = (getRenderSim() || live.sim) as unknown as HudSimLike;
    siegeCueTracker.seedFromSim(cueView);
    doomsdayCueTracker.seedFromSim(cueView);
  }

  if (live.sim && live.sim.gameOver && !live.sim.campaignRuntime && !live.endgameShown && !live.defeatSequencePending) {
    const finishedSim = live.sim;
    // Guests learn the result only from a snapshot that carries it: send it now, unthrottled (a
    // no-op when the frame that ended the match already sent it).
    if (netSession.isHost()) netSession.broadcastSnapshot(finishedSim as unknown as SimulationLike);
    if (!netSession.isOnline()) clearAutosave();
    const localTeam = getLocalTeam();
    const isObserverEndgame = localTeam < 0;
    const playerTeamObj = localTeam >= 0 ? finishedSim.teams?.[localTeam] : null;
    const localFaction = playerTeamObj?.faction || finishedSim.teams?.[0]?.faction || 'ironbloom';
    const resolvedWinner = resolveMatchWinner(finishedSim as unknown as Parameters<typeof resolveMatchWinner>[0]);
    const isVictory =
      !isObserverEndgame &&
      (resolvedWinner.winningTeams.length > 0
        ? resolvedWinner.winningTeams.includes(localTeam)
        : finishedSim.winner === localTeam ||
          Boolean(finishedSim.isAllyTeam?.(localTeam, finishedSim.winner)) ||
          Boolean(playerTeamObj && !playerTeamObj.defeated && finishedSim.winner === playerTeamObj.allianceTeam));
    if (
      !live.matchHistoryRecorded &&
      !replayManager.playback &&
      !isObserverEndgame &&
      finishedSim.gameMode !== 'tactical_gauntlet'
    ) {
      live.matchHistoryRecorded = true;
      const aiOpponent = (finishedSim.teams || []).find((t) => t && !t.isHuman && t.id !== localTeam);
      const aiDifficulty =
        aiOpponent?.difficulty || (netSession.isOnline() ? null : live.currentMatchOpts.difficulty || 'normal');
      recordMatchResult({
        victory: isVictory,
        faction: localFaction,
        difficulty: aiDifficulty,
      });
      live.dialogs.syncMatchHistoryBadge?.();
    }
    if (replayManager.isRecording()) {
      live.lastFinalizedReplay = replayManager.stopRecording(
        finishedSim.tick,
        buildReplaySummary(finishedSim as unknown as Parameters<typeof buildReplaySummary>[0])
      );
      if (netSession.isHost()) {
        // Guests ask for the replay at their own game over; answer any that asked already.
        netSession.markMatchOver();
        live.replayTooLargeWarned = false;
        void sendFinalReplayToPeers(netSession.pendingReplayRequests()).catch(() => {});
      }
    } else if (netSession.isGuest()) {
      netSession.markMatchOver();
      if (!live.lastFinalizedReplay) netSession.requestReplayFromHost();
    }
    live.lastCataclysmMusic = false;
    music.setContext({ mode: 'ambient', matchOver: true });
    const st = finishedSim.stats?.[localTeam] || finishedSim.stats?.[0] || {};
    // sim.winner can hold a team id or an alliance id; read the winning teams instead when known.
    const endgameCallsigns = resolvePlayerCallsigns();
    const victoryReasonMap: Record<string, string> = {
      sacred_resonator: t(
        'uiFront.main.victoryReason.sacred_resonator',
        undefined,
        'ALL 3 SACRED RESONATORS HELD TO ASCENDANCE'
      ),
      relic_ascendance: t(
        'uiFront.main.victoryReason.relic_ascendance',
        undefined,
        'SINGULARITY CORE VAULT ASCENDANCE COMPLETE'
      ),
      wonder_ascendance: t(
        'uiFront.main.victoryReason.wonder_ascendance',
        undefined,
        'STAGE 3 WONDER ASCENDANCE COMPLETE'
      ),
      siege_holdout: t(
        'uiFront.main.victoryReason.siege_holdout',
        undefined,
        'ALL HOLDOUT WAVES REPELLED — CITADEL SECURED'
      ),
      siege_defeat: t('uiFront.main.victoryReason.siege_defeat', undefined, 'CITADEL DEFENSES OVERRUN BY WAVE ASSAULT'),
      citadel_fallen: t(
        'uiFront.main.victoryReason.citadel_fallen',
        undefined,
        'CITADEL INNER KEEP DESTROYED — ATTACKER VICTORY'
      ),
      attackers_eliminated: t(
        'uiFront.main.victoryReason.attackers_eliminated',
        undefined,
        'ALL ATTACKING FORCES ELIMINATED — CITADEL HELD'
      ),
      orbital_relief: t(
        'uiFront.main.victoryReason.orbital_relief',
        undefined,
        'ORBITAL RELIEF ARRIVED — CITADEL SECURED'
      ),
      gauntlet_victory: t(
        'uiFront.main.victoryReason.gauntlet_victory',
        undefined,
        'PRIMARY OBJECTIVES COMPLETE — SECTOR NEUTRALIZED'
      ),
      gauntlet_defeat: t(
        'uiFront.main.victoryReason.gauntlet_defeat',
        undefined,
        'ALL STRIKE OPERATIVES LOST IN SECTOR'
      ),
    };
    const endgameMapId = finishedSim.map?.id || live.currentMatchOpts.mapId || '';
    const endgameMapName = endgameMapId
      ? getLocalizedMapName(endgameMapId, MAPS[endgameMapId]?.name || endgameMapId)
      : t('uiFront.main.sectorFallback', undefined, 'Sector');
    const isSiegeMatch = finishedSim.gameMode === 'siege_protocol';
    const isMonolithMatch = finishedSim.gameMode === 'monolith_siege';
    const isGauntletMatch = finishedSim.gameMode === 'tactical_gauntlet';
    const msState =
      isMonolithMatch && typeof finishedSim.monolithSiege?.getState === 'function'
        ? finishedSim.monolithSiege.getState()
        : null;
    const wsSnap =
      isSiegeMatch && typeof finishedSim.waveSurvival?.getSnapshot === 'function'
        ? finishedSim.waveSurvival.getSnapshot()
        : null;
    const tgState =
      isGauntletMatch && typeof finishedSim.tacticalGauntlet?.getState === 'function'
        ? finishedSim.tacticalGauntlet.getState()
        : null;
    const canContinueEndless = Boolean(
      isSiegeMatch &&
      isVictory &&
      !isObserverEndgame &&
      !replayManager.playback &&
      finishedSim.siegeConfig?.variant !== 'endless' &&
      (!netSession.isOnline() || netSession.isHost())
    );
    const front = currentFront();
    const nextDistrict = front && nextOrbitalMap(endgameMapId);
    const endgamePayload = {
      ...(front && nextDistrict
        ? {
            orbitalFront: {
              nextMapName: getLocalizedMapName(nextDistrict, MAPS[nextDistrict]?.name ?? nextDistrict),
              dispatch: crossingReport(endgameMapId, isVictory),
              onCommandDesk: () => {
                setPaused(true);
                void showCampaignDesk(front.command);
              },
            },
          }
        : {}),
      victory: isVictory,
      observerMode: isObserverEndgame,
      gameMode: finishedSim.gameMode,
      isReplayPlayback: Boolean(replayManager.playback),
      canContinueEndless,
      gauntletStats:
        isGauntletMatch && tgState
          ? (() => {
              const gCfg = normalizeGauntletConfig(tgState.config);
              const opMeta = MAPS[gCfg.operationId];
              const cpList = Array.isArray(tgState.checkpoints) ? tgState.checkpoints : [];
              return {
                operationId: gCfg.operationId,
                operationName: t(
                  `maps.${gCfg.operationId}.shortName`,
                  undefined,
                  opMeta?.shortName || getLocalizedMapName(gCfg.operationId, opMeta?.name || gCfg.operationId)
                ),
                loadout: gCfg.loadout,
                difficulty: (gCfg.difficulty === 'hard' || gCfg.difficulty === 'brutal'
                  ? gCfg.difficulty
                  : 'standard') as 'standard' | 'hard' | 'brutal',
                victory: isVictory,
                medal: isVictory ? tgState.medal || 'bronze' : null,
                medalBreakdown: tgState.medalBreakdown ?? null,
                elapsedSec: tgState.elapsedSec ?? finishedSim.time ?? 0,
                squadAlive: tgState.aliveSquadCount ?? 0,
                squadInitial: tgState.initialSquadCount ?? 1,
                preservationPct: tgState.preservationPct ?? 100,
                parGoldSec: gCfg.medalThresholds?.goldMaxTimeSec,
                primaryCompleted: tgState.primaryCompleted ?? 0,
                primaryTotal: tgState.primaryTotal ?? 0,
                secondaryCompleted: tgState.secondaryCompleted ?? 0,
                secondaryTotal: tgState.secondaryTotal ?? 0,
                checkpointsClaimed: cpList.filter((c) => Boolean(c.reached)).length,
                checkpointsTotal: cpList.length,
                score: tgState.medalBreakdown?.score ?? 0,
              };
            })()
          : null,
      monolithStats:
        isMonolithMatch && msState
          ? {
              role: isObserverEndgame
                ? ('observer' as const)
                : playerTeamObj?.siegeRole === 'attacker'
                  ? ('attacker' as const)
                  : ('defender' as const),
              victory: isVictory,
              victoryReason: finishedSim.victoryReason || null,
              elapsedSec: msState.elapsedSec,
              siegeDurationSec: msState.siegeDurationSec,
              clockRemainingSec: msState.clockRemainingSec,
              reliefArrived: msState.reliefArrived,
              citadelTier: msState.citadelTier,
              citadelHpRemaining: msState.integrity.totalHp,
              citadelMaxHp: msState.integrity.totalMaxHp,
              citadelHpPct: msState.integrity.totalPct,
              outerBaileyStanding: msState.integrity.outerBaileyStanding,
              outerBaileyTotal: msState.integrity.outerBaileyTotal,
              innerKeepStanding: msState.integrity.innerKeepStanding,
              innerKeepTotal: msState.integrity.innerKeepTotal,
              phase: msState.integrity.phase,
              firstOuterBreachAtSec: msState.firstOuterBreachAtSec,
              firstInnerBreachAtSec: msState.firstInnerBreachAtSec,
            }
          : null,
      siegeStats:
        isSiegeMatch && wsSnap
          ? {
              mapId: finishedSim.map?.id || live.currentMatchOpts.mapId || 'bastion_caldera',
              wavesCleared: wsSnap.ledger?.wavesCleared ?? 0,
              targetWaves: wsSnap.targetWaves ?? null,
              survivalTimeSec: wsSnap.ledger?.survivalTimeSec ?? finishedSim.time ?? 0,
              score: wsSnap.score ?? wsSnap.ledger?.totalScore ?? 0,
              bossesDestroyed: wsSnap.ledger?.bossesDestroyed ?? 0,
              unitsKilled: wsSnap.ledger?.kills ?? 0,
              wreckageReclaimed: wsSnap.ledger?.wreckageReclaimed ?? 0,
              earlyClearBonus: wsSnap.ledger?.earlyClearBonus ?? 0,
              peakIncomePerMin: (wsSnap.ledger as { peakIncomePerMin?: number } | undefined)?.peakIncomePerMin ?? 0,
              variant: finishedSim.siegeConfig?.variant || 'endless',
              difficulty: finishedSim.siegeConfig?.difficulty || 'standard',
              ledger: wsSnap.ledger ?? null,
            }
          : null,
      canRematch: canOfferSoloRematch({
        online: netSession.isOnline(),
        multiplayer: live.currentMatchWasMultiplayer,
        replayPlayback: Boolean(replayManager.playback),
        observer: isObserverEndgame,
      }),
      reason: finishedSim.victoryReason ? victoryReasonMap[finishedSim.victoryReason] || undefined : undefined,
      mapName: endgameMapName,
      canExportReplay: Boolean(
        netSession.isGuest()
          ? live.lastFinalizedReplay
          : (!replayManager.playback && replayManager.getCommandCount() > 0) || live.lastFinalizedReplay
      ),
      defaultReplayTitle:
        live.lastFinalizedReplay?.header?.title ||
        `${(finishedSim.teams || [])
          .map((t) => t.name)
          .slice(0, 2)
          .join(' vs ')} — ${endgameMapName}`,
      stats: {
        duration: finishedSim.time,
        creditsHarvested: st.earned || st.harvested || 0,
        unitsTrained: st.unitsBuilt || 0,
        enemiesDestroyed: st.kills || 0,
        buildingsBuilt: st.buildingsBuilt || 0,
        unitsLost: st.unitsLost || 0,
      },
      localTeam,
      teams: (finishedSim.teams || []).map((t) => ({
        id: t.id,
        faction: t.faction,
        callsign: t.isHuman ? endgameCallsigns[t.id] || null : null,
        allianceTeam: t.allianceTeam,
        ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
        ...(t.isHostileTeam ? { isHostileTeam: true } : {}),
        colorIndex: t.colorIndex,
        isHuman: Boolean(t.isHuman),
        isWaveDirector: Boolean(t.isWaveDirector),
        defeated: Boolean(t.defeated),
        kills: finishedSim.stats?.[t.id]?.kills || 0,
        unitsBuilt: finishedSim.stats?.[t.id]?.unitsBuilt || 0,
      })),
    };

    const presentEndgame = () => {
      if (live.endgameShown) return;
      live.endgameShown = true;
      live.defeatSequencePending = false;
      syncWebMcp();
      syncWakeLockWanted();
      audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.05 });
      const signoff = endgameSignoffCue({
        playback: Boolean(replayManager.playback),
        observer: isObserverEndgame,
        victory: isVictory,
      });
      if (signoff) audio.playAnnouncement?.(signoff, localFaction);
      // A menu opened while the signal was being lost would be left behind the debrief.
      if (live.dialogs.isAnyModalOpen()) live.dialogs.closeAll();
      live.dialogs.openEndgame(endgamePayload);
      if (live.dialogs.btnEndgameNewSeed?.hidden === false && !currentFront()) {
        newSeedRematch.prepare({ ...live.currentMatchOpts, ...live.dialogs.getSkirmishOptions() });
      }
      live.updateNotice?.syncVisibility();
      const allTrackedPlaces = new Set([...placeKillsByName.keys(), ...placeLossesByName.keys()]);
      const placeKillCounts = [...allTrackedPlaces]
        .map((placeName) => ({
          placeName,
          kills: placeKillsByName.get(placeName) ?? 0,
          losses: placeLossesByName.get(placeName) ?? 0,
        }))
        .sort((a, b) => b.kills * 2 + b.losses - (a.kills * 2 + a.losses))
        .slice(0, 6);
      const debriefSummary = {
        victory: isVictory,
        faction: localFaction,
        mapName: endgameMapName,
        // Only the places with counts (top six), not every place on the map.
        placeNames: placeKillCounts.map((p) => p.placeName),
        placeKillCounts,
        durationSec: finishedSim.time || 0,
        victoryReason: endgamePayload.reason || finishedSim.victoryReason || undefined,
        teams: endgamePayload.teams,
        creditsHarvested: st.earned || st.harvested || 0,
        unitsTrained: st.unitsBuilt || 0,
        enemiesDestroyed: st.kills || 0,
        buildingsBuilt: st.buildingsBuilt || 0,
        unitsLost: st.unitsLost || 0,
      };
      if (live.settings.localAiEnabled) {
        void localAi.generateOrbitalDebrief(debriefSummary).then((debrief) => {
          if (live.dialogs.endgameDialog?.open) {
            live.dialogs.setEndgameDebrief({ ...debrief } as EndgameDebriefData);
          }
        });
      } else {
        // On-device AI off: the offline debrief still fills the grade ring and the text (#142).
        live.dialogs.setEndgameDebrief({ ...buildDeterministicOrbitalDebrief(debriefSummary) } as EndgameDebriefData);
      }
    };

    if (!isVictory && !isObserverEndgame && !live.defeatedObserverActive && !replayManager.playback) {
      live.defeatSequencePending = true;
      audio.clearAnnouncements?.({ stopActive: true, fadeOutSec: 0.06 });
      holoComms.playSignalLossDefeat({
        faction: localFaction,
        durationMs: 2200,
        onComplete: presentEndgame,
      });
    } else {
      presentEndgame();
    }
  }

  const wasFrozen = frameHold.frozen;
  const wasDebriefSettled = frameHold.debriefSettled;
  // The next track starts whenever its file is ready, also in a pause.
  const musicShown = getHudMusicState();
  // Only frozen pictures need a change signature. Reuse the same
  // storage even for large selections and compare ids without hashing.
  if (uiState.paused || live.sim?.gameOver) {
    frameState[0] = live.sim;
    frameState[1] = live.sim?.tick;
    frameState[2] = uiState.paused;
    frameState[3] = uiState.mode;
    frameState[4] = uiState.placement.active;
    frameState[5] = uiState.selectedMapObject;
    frameState[6] = uiState.selectedIds.length;
    frameState[7] = live.dialogsRef?.isAnyModalOpen?.();
    frameState[8] = isObserving();
    frameState[9] = live.povTeam;
    frameState[10] = live.renderer?.ignoreFog;
    frameState[11] = live.renderer?._shadersReady;
    frameState[12] = relief.level;
    frameState[13] = musicShown?.title;
    frameState[14] = musicShown?.mode;
    frameState[15] = gameCanvas!.width;
    frameState[16] = gameCanvas!.height;
    frameState[17] = live.cachedCanvasCssW;
    frameState[18] = live.cachedCanvasCssH;
    frameState[19] = window.devicePixelRatio;
    frameState.length = 20 + uiState.selectedIds.length;
    for (let i = 0; i < uiState.selectedIds.length; i++) frameState[20 + i] = uiState.selectedIds[i];
  }
  const drawFrame = frameHold.step({
    now,
    paused: uiState.paused,
    debriefOpen: Boolean(live.sim?.gameOver && live.dialogs?.endgameDialog?.open),
    live: netSession.isOnline() || Boolean(live.activeSeekToken) || (import.meta.env.DEV && live.devReviewActive),
    animating: uiState.orderMarkers.length > 0 || uiState.marquee.active || Boolean(live.renderer?.catchingUp),
    view: camera.viewProj,
    state: frameState,
  });
  const covered = Boolean(live.dialogs?.lobbyStage?.covering);
  // The lobby is where relief recovers between matches, so it stays on the record.
  perfGovernor.setHeld(frameHold.frozen && !covered);
  if (live.sim && !covered && !frameHold.frozen && !live.activeIntro) graphicsNotice.observe(rawFrameMs, relief.level);
  if (frameHold.frozen !== wasFrozen) document.body.classList.toggle('is-picture-held', frameHold.frozen);
  if (frameHold.debriefSettled !== wasDebriefSettled) {
    document.body.classList.toggle('is-debrief-settled', frameHold.debriefSettled);
  }

  const renderT0 = performance.now();
  if (live.sim) {
    // Observers with a fog POV render through a view of the sim; everyone else renders the sim.
    const renderSim = getRenderSim() || live.sim;
    const timeSec = import.meta.env.DEV && live.devReviewActive ? REVIEW_FIXED_TIME_SEC : frameHold.timeSec(now);
    const simTick = live.sim.tick ?? -1;
    const tickChanged = simTick !== live.lastFrameSimTick;
    if (tickChanged) {
      live.lastFrameSimTick = simTick;
      recordPlaceCombatStats(live.sim, getLocalTeam());
    }

    const modalOpen = Boolean(live.dialogsRef?.isAnyModalOpen?.());
    let hoverWorld: { wx: number; wy?: number; wz: number; active: boolean } | null = null;
    if (
      !modalOpen &&
      (live.input.pointerInside || live.input.isPointerLocked()) &&
      !(live.input.isPointerOverHud?.() ?? live.input._isHudOrModalAtVirtualCursor?.())
    ) {
      const hw = live.input.screenToWorld(live.input.pointerClientX, live.input.pointerClientY);
      if (hw && Number.isFinite(hw.wx) && Number.isFinite(hw.wz)) {
        renderHoverWorld.wx = hw.wx;
        renderHoverWorld.wy = hw.wy;
        renderHoverWorld.wz = hw.wz;
        renderHoverWorld.active = true;
        hoverWorld = renderHoverWorld;
      }
    }
    renderSelectedIds.clear();
    for (let i = 0; i < uiState.selectedIds.length; i++) {
      renderSelectedIds.add(uiState.selectedIds[i]);
    }
    Object.assign(renderUiStateObj, uiState);
    if (aftermath?.panning) renderUiStateObj.paused = true;
    renderUiStateObj.selectedIds = renderSelectedIds;
    renderUiStateObj.placement = uiState.placement.active ? uiState.placement : null;
    renderUiStateObj.hoverWorld = hoverWorld;
    renderUiStateObj.modalOpen = modalOpen;
    // The canvas has no border or padding. Match clientWidth's integer
    // CSS pixels without forcing layout between the render passes.
    renderUiStateObj.canvasCssWidth = Math.round(live.cachedCanvasCssW);
    const alpha = aftermath ? 1 : motionFraction(bindings, guest);

    let hasBreakingEvent = false;
    if (tickChanged) {
      const brs = live.sim.worldMechanics?.bridges;
      let destroyedBridgesNow = 0;
      if (brs) {
        for (let i = 0; i < brs.length; i++) {
          if (brs[i]?.state === 'destroyed') destroyedBridgesNow++;
        }
      }
      const disasterNow = String(
        (live.sim.disasters as { activeDisaster?: { type?: string } | null } | undefined)?.activeDisaster?.type ?? ''
      );
      const rels = live.sim.relics?.relics;
      let relicsNow = 0;
      if (rels) {
        for (let i = 0; i < rels.length; i++) {
          const st = rels[i]?.socketTeam;
          if (st != null && Number(st) >= 0) relicsNow++;
        }
      }
      hasBreakingEvent =
        destroyedBridgesNow !== live.lastDestroyedBridgeCount ||
        disasterNow !== live.lastTickerDisaster ||
        relicsNow !== live.lastCapturedRelics;
      if (hasBreakingEvent) {
        live.lastDestroyedBridgeCount = destroyedBridgesNow;
        live.lastTickerDisaster = disasterNow;
        live.lastCapturedRelics = relicsNow;
      }
    }
    if (
      !uiState.paused &&
      ((hasBreakingEvent && timeSec - live.lastTickerRefreshSec >= 6) || timeSec - live.lastTickerRefreshSec >= 22)
    ) {
      refreshSectorNewsTicker(live.sim, timeSec);
    }
    if (
      drawFrame &&
      live.renderer &&
      (simTick !== live.lastSignageExtractTick || now * 0.001 - live.lastSignageExtractSec >= 0.1)
    ) {
      live.lastSignageExtractTick = simTick;
      live.lastSignageExtractSec = now * 0.001;
      const signageState = extractSignageStateFromSim(
        renderSim,
        live.renderer._envUniforms,
        timeSec,
        resolvePlayerCallsigns()
      );
      const activeTickerLine =
        live.sectorNewsHeadline ||
        (live.sectorNewsBatchLines.length > 0
          ? live.sectorNewsBatchLines[Math.floor(timeSec / 14) % live.sectorNewsBatchLines.length]
          : '');
      if (activeTickerLine) {
        signageState.newsHeadline = activeTickerLine;
      }
      // Ad and shop tiles of the live atlas show the batch's slogans and shop names in turn. An empty
      // string clears the last match's line, which the atlas would otherwise keep.
      signageState.adSlogan =
        live.sectorAdSlogans.length > 0
          ? live.sectorAdSlogans[Math.floor(timeSec / 20) % live.sectorAdSlogans.length]
          : '';
      signageState.shopName =
        live.sectorShopNames.length > 0
          ? live.sectorShopNames[Math.floor(timeSec / 30) % live.sectorShopNames.length]
          : '';
      live.renderer.updateSignageState?.(signageState);
    }
    // While seeking or showing the story, both the battlefield and its
    // minimap are hidden. Only the active view owns the WebGL canvas.
    // Drawn once for each new match, so the minimap is ready when the stage lifts.
    const drawMaps = drawFrame && (!covered || live.coveredSim !== live.sim);
    live.coveredSim = covered ? live.sim : null;
    let aftermathView;
    if (drawFrame && !live.activeSeekToken) {
      if (aftermath && !covered) {
        aftermathView = aftermath.frame(cityFrame(live.sim, renderSim, alpha, guest), (kind, x, z) =>
          audio.playExplosion(kind, x, z)
        );
      }
      // The opaque lobby stage hides the canvas: skip the 3D pass so the lobby entrance keeps the GPU.
      if (!live.dialogs?.lobbyStage?.covering) {
        live.renderer?.render(
          (aftermathView ?? cityFrame(live.sim, renderSim, alpha, guest)) as unknown as RenderSimulationLike,
          camera as unknown as RenderCameraLike,
          renderUiStateObj as unknown as RenderUiStateLike,
          timeSec,
          alpha
        );
      }
      if (drawMaps) {
        live.minimap.render(
          renderSim as unknown as MinimapSimLike,
          camera as unknown as MinimapCameraLike,
          live.sim.time ?? timeSec,
          minimapViewOptions(isObserving(), live.povTeam, Boolean(live.renderer?.ignoreFog))
        );
      }
    }
    uiState.observerPovTeam = isObserving() ? live.povTeam : null;
    (uiState as Record<string, unknown>).ignoreFog = Boolean(live.renderer?.ignoreFog);
    ftueCoach.update(live.sim as unknown as FtueSimLike, {
      paused: uiState.paused,
      modalOpen,
      introHeld: isOpeningCameraHeld() || live.loadingScreenHoldsIntro,
      dt: rawDt,
    });
    uiState.ftueTarget = ftueCoach.getActiveObjectiveTarget();
    (metrics as Record<string, unknown>).audioTelemetry = uiState.showDebug
      ? (audio.getAudioTelemetry?.() ?? null)
      : null;
    if (drawFrame) live.hud.update(renderSim as unknown as HudSimLike, uiState, metrics, musicShown);
    legendHud.sync(
      live.sim,
      getLocalTeam(),
      uiState.selectedIds,
      !modalOpen &&
        !isObserving() &&
        !live.sim.gameOver &&
        !uiState.paused &&
        !isOpeningCameraHeld() &&
        !live.loadingScreenHoldsIntro
    );
    if (!finalFrame) live.campaignSession?.syncFrame(live.sim, rawDt);
    if (live.observerHud?.active) {
      const pbState = replayManager.playback ? replayManager.playback.getState() : null;
      const obsSig = `${simTick}|${live.observerHud.activeTab}|${live.observerHud.povMode}|${live.observerHud.graphMetric}|${live.observerHud.casterVisible ? 1 : 0}|${pbState ? `${pbState.paused ? 1 : 0}:${pbState.seeking ? 1 : 0}:${pbState.seekTargetTick}:${pbState.speed}:${pbState.ended ? 1 : 0}:${pbState.currentTick}:${pbState.totalTicks}` : ''}|${live.sim.winner ?? ''}`;
      if (obsSig !== live.lastObserverHudSig) {
        live.lastObserverHudSig = obsSig;
        live.observerHud.update(
          live.sim as unknown as Parameters<typeof live.observerHud.update>[0],
          pbState,
          replayManager.playback?.replay?.summary?.events || []
        );
      }
    } else if (live.lastObserverHudSig) {
      live.lastObserverHudSig = '';
    }
    if (drawMaps) {
      live.hud.renderOverlay(
        (aftermathView ?? renderSim) as unknown as HudSimLike,
        camera,
        uiState,
        timeSec,
        live.cachedCanvasCssW,
        live.cachedCanvasCssH,
        now * 0.001,
        alpha
      );
    }
  }
  if (drawFrame) metrics.renderMs = performance.now() - renderT0;
}
