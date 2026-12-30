import type { RenderCameraLike } from '../engine/renderer.js';
import type { RenderSimulationLike, RenderUiStateLike } from '../engine/render/programsAndBuffers.js';
import { openPentad } from '../ui/pentadOpening.js';
import { PENTAD_SKIRMISH_MAP_ID } from '../game/campaign/finale/pentadSkirmish.js';
import { orbitalFrontFor } from '../game/campaign/finale/orbitalFront.js';
import { CAMERA_DEFAULTS } from '../engine/camera.js';
import {
  applyCameraPathPose,
  buildMatchIntroPath,
  findNearestDecorationLandmark,
  sampleCameraPath,
  type CameraPose,
  type IntroMapLike,
} from '../engine/cameraPath.js';
import {
  INTRO_WAVE_PRE_FRONT,
  MATCH_INTRO_DURATION_SEC,
  introDayGradeAt,
  packIntroWavePath,
} from '../engine/introTimeline.js';
import {
  OPENING_GLIDE_DURATION_SEC,
  createCameraGlide,
  resolveOpeningGlideStart,
  type OpeningGlideMapLike,
} from '../engine/cameraGlide.js';
import {
  FACTIONS,
  MAPS,
  SURVIVAL_MAP_BY_ID,
  NOMAD_MAP_BY_ID,
  SIEGE_MAP_BY_ID,
  GAUNTLET_MAP_BY_ID,
  normalizeSiegeConfig,
  normalizeMonolithSiegeConfig,
  normalizeSuperweaponRaceConfig,
  normalizeNomadicConfig,
  normalizeGauntletConfig,
  getSelectableMapPlayerCounts,
} from '../game/config.js';
import { isGauntletCombatOrSpecialistUnit } from '../game/tacticalGauntletSystem.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from '../engine/math.js';
import { MAPGEN_VERSION, resolveMapSeed } from '../game/mapGen.js';
import { matchMap } from '../game/matchMap.js';
import { resolveSkirmishSeed } from '../game/map/constants.js';
import { Simulation, validateSavedMatchPayload } from '../game/simulation.js';
import { homeView } from '../game/campaign/runtime/homeView.js';
import { REPLAY_SIM_VERSION, computeSimCheckpointHash, type ReplaySimLike } from '../game/replayManager.js';
import type { HudSimLike } from '../ui/hud.js';
import { t } from '../i18n/format.js';
import {
  getLocalizedFactionName,
  getLocalizedMapIntro,
  getLocalizedMapName,
  getLocalizedThemeName,
} from '../i18n/catalogFormat.js';
import type { FtueSimLike } from '../ui/ftueCoach.js';
import { deriveMonolithSiegeSplit } from '../net/netSync.js';
import type { SiegeRole } from '../game/types.js';
import {
  loadIntroSettings,
  matchStingerTiming,
  markMapVisited,
  resolveMatchCameraPose,
  shouldPlayMatchIntro,
  shouldPlayOpeningGlide,
  type IntroCameraPose,
} from '../ui/introSettings.js';
import {
  type GameBindings,
  type ProceduralOpts,
  type MatchIntroSnapshot,
  type MatchOpts,
  type SavedMatchPayload,
  spectatorBypass,
} from './mount.js';

export function startSkirmish(bindings: GameBindings, opts: MatchOpts = {}): void {
  const {
    applyIntroTargetPose,
    camera,
    campaignVolumeSettings,
    collectMapPlaceContext,
    finishMatchIntro,
    ftueCoach,
    getMatchIntroSnapshot,
    initMatchMapPresentation,
    introOverlay,
    introSession,
    live,
    localAi,
    music,
    netSession,
    povViews,
    renderUiStateObj,
    replayEvents,
    replayManager,
    resetMatchIntro,
    resetPerMatchRuntimeState,
    resolveEffectiveReducedMotion,
    resolvePlayerCallsigns,
    resolveThemeAccentColor,
    setPaused,
    soloDefeat,
    stopReplayPlayback,
    storage,
    syncWakeLockWanted,
    syncWebMcp,
    triggerAiBanter,
    triggerMatchStartSignageBatch,
    updateHudNetStatus,
  } = bindings;

  if (!opts.campaignScenario) {
    live.campaignSession?.teardown();
  }
  localAi.releaseSessions?.();
  spectatorBypass.handle({ kind: 'start-match', isReplay: Boolean(opts.isReplay) });
  if (!opts.isReplay) {
    stopReplayPlayback();
    live.lastFinalizedReplay = null;
    live.lastFinalizedReplayBytes = null;
  }
  if (live.renderer) live.renderer.ignoreFog = false;
  const mapId = opts.mapId || opts.map || live.currentMatchOpts.mapId || live.currentMatchOpts.map || 'rustbasin';
  const localTeam = typeof opts.localTeam === 'number' && Number.isInteger(opts.localTeam) ? opts.localTeam : 0;
  const isNetClient = Boolean(opts.isNetClient);
  const rawPlayerFaction =
    opts.slots?.[localTeam]?.faction ||
    opts.playerFaction ||
    opts.faction ||
    live.currentMatchOpts.playerFaction ||
    live.currentMatchOpts.faction ||
    'ironbloom';
  const playerFaction = rawPlayerFaction === 'random' ? 'ironbloom' : rawPlayerFaction;
  const defaultAiFaction = playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom';
  const aiFaction = opts.aiFaction || opts.slots?.[1]?.faction || defaultAiFaction;
  const difficulty = opts.difficulty || opts.slots?.[1]?.difficulty || live.currentMatchOpts.difficulty || 'normal';
  const procedural: ProceduralOpts | null = opts.procedural
    ? { ...opts.procedural }
    : mapId === 'procedural'
      ? {
          enabled: true,
          players: live.currentMatchOpts.procedural?.players ?? 2,
          theme: live.currentMatchOpts.procedural?.theme ?? 'megacity',
          resources: live.currentMatchOpts.procedural?.resources ?? 'standard',
          urbanDensity: live.currentMatchOpts.procedural?.urbanDensity ?? 'standard',
          waterLevel: live.currentMatchOpts.procedural?.waterLevel ?? 'rivers',
          seed: resolveMapSeed('procedural', live.currentMatchOpts.procedural?.seed),
          ...(live.currentMatchOpts.procedural || {}),
        }
      : null;
  // A preset only honours an explicit top-level seed; procedural.seed is read for procedural maps only.
  const mapSeed = resolveSkirmishSeed(mapId, opts, procedural);
  const startingCredits = opts.campaignScenario ? 0 : (opts.startingCredits ?? live.currentMatchOpts.startingCredits);
  const mutators = opts.campaignScenario
    ? { diplomacy: false }
    : (opts.mutators ?? live.currentMatchOpts.mutators ?? null);
  const soloCallsignRaw = (live.dialogsRef?.mpCallsignInput?.value || live.cachedLocalStorageCallsign || 'Commander')
    .trim()
    .slice(0, 28);
  const soloCallsign = soloCallsignRaw || 'Commander';
  const slotsWithNames =
    Array.isArray(opts.slots) && opts.slots.length >= 1
      ? opts.slots.map((s, idx) => ({
          ...s,
          name:
            (s.name && String(s.name).trim().slice(0, 28)) ||
            (s.isWaveDirector
              ? 'Wave Director'
              : s.type === 'human' || s.isHuman
                ? idx === 0
                  ? soloCallsign
                  : `Commander ${idx + 1}`
                : `AI Commander ${idx + 1}`),
        }))
      : null;
  const rawSlots = slotsWithNames;
  const siegeFallbackMode = opts.siegeConfig ? 'siege_protocol' : undefined;
  const monolithFallbackMode = opts.monolithSiegeConfig ? 'monolith_siege' : undefined;
  const superweaponFallbackMode = opts.superweaponConfig ? 'superweapon_race' : undefined;
  const nomadicFallbackMode = opts.nomadicConfig ? 'nomadic_mcv' : undefined;
  const gauntletFallbackMode = opts.gauntletConfig || GAUNTLET_MAP_BY_ID[mapId] ? 'tactical_gauntlet' : undefined;
  const gameMode =
    opts.gameMode ||
    siegeFallbackMode ||
    monolithFallbackMode ||
    superweaponFallbackMode ||
    nomadicFallbackMode ||
    gauntletFallbackMode;
  const siegeConfig =
    gameMode === 'siege_protocol'
      ? normalizeSiegeConfig(opts.siegeConfig || live.currentMatchOpts.siegeConfig)
      : undefined;
  const monolithSiegeConfig =
    gameMode === 'monolith_siege'
      ? normalizeMonolithSiegeConfig(opts.monolithSiegeConfig || live.currentMatchOpts.monolithSiegeConfig)
      : undefined;
  const superweaponConfig =
    gameMode === 'superweapon_race'
      ? normalizeSuperweaponRaceConfig(opts.superweaponConfig || live.currentMatchOpts.superweaponConfig)
      : undefined;
  const nomadicConfig =
    gameMode === 'nomadic_mcv'
      ? normalizeNomadicConfig(opts.nomadicConfig || live.currentMatchOpts.nomadicConfig)
      : undefined;
  const gauntletConfig =
    gameMode === 'tactical_gauntlet'
      ? normalizeGauntletConfig({
          ...(live.currentMatchOpts.gauntletConfig || {}),
          ...(opts.gauntletConfig || {}),
          ...(GAUNTLET_MAP_BY_ID[mapId] ? { operationId: mapId } : {}),
        })
      : undefined;
  const siegeDefenderCount =
    gameMode === 'siege_protocol'
      ? Math.max(
          1,
          Math.min(
            4,
            rawSlots
              ? rawSlots.filter((s) => !s.isWaveDirector).length || 1
              : Number(opts.siegePlayers) || Number(procedural?.players) || 1
          )
        )
      : undefined;
  const gauntletPlayerCount =
    gameMode === 'tactical_gauntlet'
      ? Math.max(
          1,
          Math.min(
            2,
            rawSlots
              ? rawSlots.filter((s) => s && s.isHuman !== false && s.allianceTeam !== 2).length || 1
              : Number(opts.gauntletPlayers) || 1
          )
        )
      : undefined;
  const nomadicPlayerCount = NOMAD_MAP_BY_ID[mapId] && rawSlots && rawSlots.length > 0 ? rawSlots.length : undefined;
  const monolithPlayerCount =
    gameMode === 'monolith_siege' && SIEGE_MAP_BY_ID[mapId] && rawSlots && rawSlots.length >= 2
      ? Math.max(2, Math.min(4, rawSlots.length))
      : undefined;
  const monolithSplit =
    gameMode === 'monolith_siege' && SIEGE_MAP_BY_ID[mapId] && rawSlots && monolithPlayerCount
      ? deriveMonolithSiegeSplit(rawSlots, monolithPlayerCount)
      : undefined;

  const legendSeats =
    opts.isReplay || opts.isMultiplayer || isNetClient || netSession.isOnline()
      ? opts.legendSeats
      : !opts.campaignScenario && Object.keys(storage.legends).length
        ? { [localTeam]: storage.legends }
        : undefined;
  const orbitalFront = netSession.isOnline() ? undefined : orbitalFrontFor(opts);
  const matchConfig: MatchOpts = {
    ...(orbitalFront ? { orbitalFront } : {}),
    ...(legendSeats && (!gameMode || gameMode === 'skirmish') ? { legendSeats } : {}),
    mapId,
    map: mapId,
    procedural,
    playerFaction,
    faction: playerFaction,
    aiFaction,
    difficulty,
    startingCredits,
    mutators,
    ...(gameMode ? { gameMode } : {}),
    ...(siegeConfig ? { siegeConfig } : {}),
    ...(monolithSiegeConfig ? { monolithSiegeConfig } : {}),
    ...(superweaponConfig ? { superweaponConfig } : {}),
    ...(nomadicConfig ? { nomadicConfig } : {}),
    ...(gauntletConfig ? { gauntletConfig } : {}),
    ...(gauntletPlayerCount ? { gauntletPlayers: gauntletPlayerCount } : {}),
    slots: rawSlots,
    seed: mapSeed,
    localTeam,
    isNetClient,
  };

  live.currentMatchOpts = { ...matchConfig };
  live.currentMatchWasMultiplayer = Boolean(opts.isMultiplayer || isNetClient || netSession.isOnline());
  if (!opts.isMultiplayer && !opts.isReplay && !orbitalFront && !opts.campaignScenario) {
    live.dialogs.setSkirmishOptions(live.currentMatchOpts);
  }

  const simDayNightEnabled =
    opts.isReplay && opts.dayNightEnabled !== undefined ? Boolean(opts.dayNightEnabled) : live.settings.dayNightEnabled;
  const simWeatherEnabled =
    opts.isReplay && opts.weatherEnabled !== undefined ? Boolean(opts.weatherEnabled) : live.settings.weatherEnabled;
  const simTimeOfDay = opts.isReplay && typeof opts.timeOfDay === 'number' ? opts.timeOfDay : undefined;

  const mapGenOpts =
    procedural ||
    (SURVIVAL_MAP_BY_ID[mapId] && siegeDefenderCount
      ? { players: siegeDefenderCount }
      : NOMAD_MAP_BY_ID[mapId] && nomadicPlayerCount
        ? { players: nomadicPlayerCount }
        : SIEGE_MAP_BY_ID[mapId] && monolithPlayerCount
          ? { players: monolithPlayerCount, ...(monolithSplit ? { siegeSplit: monolithSplit } : {}) }
          : GAUNTLET_MAP_BY_ID[mapId] && gauntletPlayerCount
            ? { players: gauntletPlayerCount }
            : getSelectableMapPlayerCounts(mapId) && rawSlots && rawSlots.length >= 2
              ? { players: rawSlots.length }
              : undefined);
  const map = opts.campaignMap ?? opts.readyMap ?? matchMap(mapId, mapSeed, mapGenOpts);
  const {
    map: _ignoredMapName,
    campaignMap: _ignoredCampaignMap,
    campaignScenario,
    ...simMatchOpts
  } = matchConfig as MatchOpts;
  const activeCampaignScenario = opts.campaignScenario ?? campaignScenario ?? null;
  soloDefeat.dispose();
  live.sim = new Simulation(map as unknown as Simulation['map'], {
    ...simMatchOpts,
    dayNightEnabled: simDayNightEnabled,
    weatherEnabled: simWeatherEnabled,
    ...(simTimeOfDay !== undefined ? { timeOfDay: simTimeOfDay } : {}),
    ...(activeCampaignScenario ? { campaignScenario: activeCampaignScenario } : {}),
    enableAI: opts.enableAI !== undefined ? Boolean(opts.enableAI) && !isNetClient : !isNetClient,
    localTeam,
    isNetClient,
  });
  if (!slotsWithNames && live.sim.teams?.[0] && live.sim.teams[0].isHuman) {
    live.sim.teams[0].name = soloCallsign;
  }

  const resolvedLocalTeam = live.sim.localTeam ?? live.sim.playerTeam ?? localTeam;
  const resolvedPlayerFaction = live.sim.teams?.[resolvedLocalTeam]?.faction || playerFaction;
  initMatchMapPresentation(resolvedPlayerFaction, opts.behindLobby);
  updateHudNetStatus();

  resetPerMatchRuntimeState();

  live.endgameShown = false;
  live.matchHistoryRecorded = false;
  live.endScreenDismissed = false;
  live.defeatSequencePending = false;
  live.defeatedObserverActive = false;
  live.lastAudioSeq = 0;
  live.lastAlertTime = -1;
  live.lastReadyBuilding = null;

  if (!opts.isReplay) {
    replayEvents.reset();
    live.lastRecordedCheckpointTick = -1;
    const isLiveObserver = resolvedLocalTeam < 0;
    live.hud?.setReadOnly?.(isLiveObserver);
    live.input?.setReadOnly?.(isLiveObserver);
    live.povTeam = -1;
    povViews.clear();
    if (isLiveObserver) {
      live.replayPovMode = 'observer';
      if (live.renderer) live.renderer.ignoreFog = true;
      live.observerHud?.enter('live', 'observer');
    } else {
      live.observerHud?.exit();
    }
    if (!isNetClient) {
      replayManager.startRecording({
        simVersion: REPLAY_SIM_VERSION,
        mapId,
        seed: map?.seed ?? mapSeed,
        mapgenVersion: map?.mapgenVersion ?? MAPGEN_VERSION,
        dayNightEnabled: Boolean(live.sim.dayNight?.enabled),
        weatherEnabled: Boolean(live.sim.weather?.enabled),
        timeOfDay: live.sim.dayNight?.timeOfDay,
        procedural,
        matchConfig,
        teams: (live.sim.teams || []).map((t) => ({
          id: t.id,
          name: t.name,
          faction: t.faction,
          allianceTeam: t.allianceTeam,
          ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
          ...(t.isWaveDirector ? { isWaveDirector: true } : {}),
          ...(t.isHostileTeam ? { isHostileTeam: true } : {}),
          colorIndex: t.colorIndex,
          isHuman: Boolean(t.isHuman),
          difficulty: t.difficulty,
        })),
        localTeam: resolvedLocalTeam,
        mutators,
        startingCredits,
        ...(gauntletConfig ? { gauntletConfig } : {}),
      });
      replayManager.recordCheckpoint(0, computeSimCheckpointHash(live.sim as unknown as ReplaySimLike));
      live.lastRecordedCheckpointTick = 0;
    } else if (replayManager.isRecording() || replayManager.getCommandCount() > 0) {
      replayManager.startRecording({});
      replayManager.stopRecording(0);
    }
  }

  // Center camera on local player's Construction Yard (or Strike Squad in Tactical Gauntlet)
  const spawn =
    live.sim.gameMode === 'tactical_gauntlet'
      ? live.sim.map?.spawns?.[0]
      : live.sim.map?.spawns?.[resolvedLocalTeam] || live.sim.map?.spawns?.[0];
  const yard = live.sim.buildings.find((b) => b.team === resolvedLocalTeam && b.type === 'yard');
  const gauntletLead =
    !yard && live.sim.gameMode === 'tactical_gauntlet'
      ? live.sim.units.find(
          (u) => u && !u.dead && u.hp > 0 && u.team === resolvedLocalTeam && isGauntletCombatOrSpecialistUnit(u)
        )
      : !yard
        ? live.sim.units.find((u) => u && !u.dead && u.hp > 0 && u.team === resolvedLocalTeam)
        : null;
  const startX = yard
    ? yard.x
    : gauntletLead
      ? gauntletLead.x
      : spawn
        ? (spawn.tx + 0.5) * TILE_SIZE
        : WORLD_SIZE * 0.2;
  const startZ = yard
    ? yard.z
    : gauntletLead
      ? gauntletLead.z
      : spawn
        ? (spawn.tz + 0.5) * TILE_SIZE
        : WORLD_SIZE * 0.8;
  camera.resetYaw(true);

  const mapGeo = (live.sim.map || {}) as unknown as IntroMapLike &
    OpeningGlideMapLike & {
      name?: string;
      mapTheme?: { id?: string; signTone?: string; sky?: { haze?: string }; music?: string };
      tunnels?: Array<unknown>;
      edgePortals?: Array<unknown>;
      stealthParks?: Array<unknown>;
      cryoLeaks?: Array<unknown>;
      streetTransformers?: Array<unknown>;
      collapsibleChokes?: Array<unknown>;
    };

  const rawResetCamera =
    opts.resetCameraAtStart !== undefined
      ? Boolean(opts.resetCameraAtStart)
      : Boolean(live.settings.resetCameraAtStart);
  const effectiveSavedHeight =
    typeof opts.savedZoom === 'number' && Number.isFinite(opts.savedZoom)
      ? clamp(opts.savedZoom, camera.minHeight, camera.maxHeight)
      : live.savedCameraHeight;
  const homeArrival = homeView(opts.campaignMap);
  camera.maxHeight = homeArrival ? 185 : CAMERA_DEFAULTS.maxHeight;
  const baseDefaultPose: IntroCameraPose = homeArrival ?? {
    x: startX,
    z: startZ,
    height: CAMERA_DEFAULTS.defaultHeight,
    yaw: camera.defaultYaw,
  };
  const targetPose = resolveMatchCameraPose(
    baseDefaultPose,
    effectiveSavedHeight,
    rawResetCamera,
    camera.minHeight,
    camera.maxHeight
  );
  live.introTargetPose = targetPose;
  const defaultPose: CameraPose = {
    x: targetPose.x,
    z: targetPose.z,
    height: targetPose.height,
    pitchDeg: CAMERA_DEFAULTS.pitchDeg,
  };

  resetMatchIntro();

  const introSettingsState = loadIntroSettings();
  const activeIntroMode = opts.isMultiplayer
    ? live.settings.matchIntroMode
    : (opts.matchIntroMode ?? live.settings.matchIntroMode);
  const effectiveRm = resolveEffectiveReducedMotion(live.settings.reducedMotionMode);
  const introDecision = shouldPlayMatchIntro({
    mapId,
    settings: {
      matchIntroMode: activeIntroMode,
      visitedMapIds: introSettingsState.visitedMapIds,
    },
    isReplay: Boolean(opts.isReplay),
    isReconnect: Boolean(opts.isReconnect),
    // A spectating host or teamless viewer has no base: the player intro would fly to someone else's (#123)
    isObserver: !(resolvedLocalTeam >= 0),
    startPaused: Boolean(opts.startPaused),
    reducedMotion: effectiveRm,
  });
  // Loaded saves go through restoreSavedPayload (no intro); a P2P transport reconnect never restarts the match.
  const stingerTiming = matchStingerTiming(introDecision);
  const shouldPlayIntro = introDecision.play;
  const isReducedMotionIntro = introDecision.reason === 'reduced_motion';
  // No intro: the locked opening glide still carries the camera from the map onto the base.
  const playOpeningGlide = shouldPlayOpeningGlide(introDecision, {
    reducedMotion: effectiveRm,
    startPaused: Boolean(opts.startPaused),
  });

  const introTheme = mapGeo.mapTheme?.id ?? procedural?.theme ?? 'wasteland';
  const mapDisplayName =
    mapId === 'procedural'
      ? mapGeo.name || getLocalizedThemeName(introTheme)
      : getLocalizedMapName(mapId, mapGeo.name || MAPS[mapId]?.name || mapId);
  const themeLine = getLocalizedMapIntro(mapId, introTheme);
  const accentColor = resolveThemeAccentColor(mapGeo.mapTheme);

  if (live.renderer && orbitalFront && opts.showPentadOpening && mapId === PENTAD_SKIRMISH_MAP_ID) {
    introSession.start({ playIntro: true, isMultiplayer: false, isReplay: false });
    document.body.classList.add('is-match-intro', 'intro-active');
    live.pentad = openPentad({
      renderer: live.renderer,
      camera,
      home: targetPose,
      map: (live.sim as unknown as RenderSimulationLike).map!,
      reducedMotion: effectiveRm,
      volumes: campaignVolumeSettings(),
      complete: finishMatchIntro,
    });
  } else if (shouldPlayIntro) {
    markMapVisited(mapId);
    introSession.start({
      playIntro: true,
      isMultiplayer: Boolean(opts.isMultiplayer),
      isReplay: Boolean(opts.isReplay),
    });
    const enemySpawns: Array<{ x: number; z: number }> = [];
    const allSpawns = Array.isArray(mapGeo.spawns) ? mapGeo.spawns : [];
    for (let i = 0; i < allSpawns.length; i++) {
      if (i === resolvedLocalTeam) continue;
      const sp = allSpawns[i];
      if (!sp) continue;
      enemySpawns.push({ x: (sp.tx + 0.5) * TILE_SIZE, z: (sp.tz + 0.5) * TILE_SIZE });
    }
    const localFog = live.sim.fog;
    const landmark = findNearestDecorationLandmark(mapGeo, startX, startZ, enemySpawns, (x, z) =>
      localFog.isWorldExplored(x, z)
    );
    const introPath = buildMatchIntroPath(mapGeo.worldGraph, { x: startX, z: startZ }, defaultPose, {
      landmark,
      enemySpawns,
      durationSec: MATCH_INTRO_DURATION_SEC,
      aspect: camera.aspect,
      yawRad: camera.yaw,
    });

    const startPose = sampleCameraPath(introPath, 0);
    const waveOrigin = introPath.waypoints[0] || [startPose.x, startPose.z];
    const packedWavePath = packIntroWavePath(introPath.wavePath);
    live.renderer?.setIntroWavePath?.(packedWavePath.data);
    // A day start is graded dark from the first frame (render only; the sim's time of day is untouched)
    live.renderer?.setIntroDayGrade?.(introDayGradeAt(0, true));
    applyCameraPathPose(camera, startPose);
    introOverlay.setCurtainOpacity(1.0);
    introOverlay.showLetterbox();
    document.body?.classList?.add('is-match-intro');
    document.body?.classList?.add('intro-active');
    live.renderer?.setIntroPowerWave?.(waveOrigin[0], waveOrigin[1], INTRO_WAVE_PRE_FRONT, 1.0);
    live.renderer?.warmUpMatch?.(
      live.sim as unknown as RenderSimulationLike,
      camera as unknown as RenderCameraLike,
      renderUiStateObj as unknown as RenderUiStateLike
    );

    live.activeIntro = {
      elapsed: 0,
      duration: introPath.durationSec,
      path: introPath,
      defaultPose,
      mapId,
      mapName: mapDisplayName,
      themeLine,
      accentColor,
      factionId: resolvedPlayerFaction,
      mapSeed: map?.seed ?? mapSeed,
      themeMusic: map?.mapTheme?.music,
      waveOriginX: waveOrigin[0],
      waveOriginZ: waveOrigin[1],
      wavePathLength:
        packedWavePath.count > 0
          ? packedWavePath.length
          : Math.max(96, Math.hypot(defaultPose.x - waveOrigin[0], defaultPose.z - waveOrigin[1]) + 72),
      titleTriggered: false,
      ambientOpened: false,
      letterboxRetracted: false,
      reducedMotion: false,
      onStart: opts.onIntroStart,
      onTitleHit: opts.onIntroTitleHit,
      onComplete: opts.onIntroComplete,
      onSkip: opts.onIntroSkip,
    };
    const startSnap = getMatchIntroSnapshot();
    opts.onIntroStart?.(startSnap);
    live.externalIntroHooks?.onStart?.(startSnap);
  } else if (isReducedMotionIntro) {
    markMapVisited(mapId);
    introSession.start({
      playIntro: false,
      isMultiplayer: Boolean(opts.isMultiplayer),
      isReplay: Boolean(opts.isReplay),
    });
    applyIntroTargetPose(targetPose);
    applyCameraPathPose(camera, defaultPose);
    live.renderer?.clearIntroPowerWave?.();
    live.renderer?.warmUpMatch?.(
      live.sim as unknown as RenderSimulationLike,
      camera as unknown as RenderCameraLike,
      renderUiStateObj as unknown as RenderUiStateLike
    );
  } else if (playOpeningGlide) {
    introSession.start({
      playIntro: false,
      isMultiplayer: Boolean(opts.isMultiplayer),
      isReplay: Boolean(opts.isReplay),
    });
    const glideFrom = resolveOpeningGlideStart(
      mapGeo,
      WORLD_SIZE,
      TILE_SIZE,
      CAMERA_DEFAULTS.defaultHeight,
      camera.maxHeight
    );
    camera.jumpTo(glideFrom.x, glideFrom.z, true);
    camera.height = glideFrom.height;
    camera.goalHeight = glideFrom.height;
    camera.updateMatrices();
    // Locked: the player's input waits until the camera reaches the base. "Reset camera at match
    // start" still decides the height it lands at.
    live.cameraGlide = createCameraGlide(
      glideFrom,
      { x: targetPose.x, z: targetPose.z, height: targetPose.height },
      OPENING_GLIDE_DURATION_SEC,
      true
    );
  } else {
    introSession.start({
      playIntro: false,
      isMultiplayer: Boolean(opts.isMultiplayer),
      isReplay: Boolean(opts.isReplay),
      isReconnect: Boolean(opts.isReconnect),
    });
    applyIntroTargetPose(targetPose);
    applyCameraPathPose(camera, defaultPose);
  }

  setPaused(Boolean(opts.startPaused));
  if (!opts.startPaused) {
    live.pushMatchHistoryGuard();
    if (!opts.isReplay) {
      const startPlaceCtx = collectMapPlaceContext(live.sim);
      triggerAiBanter(resolvedPlayerFaction, 'match_start', {
        mapId,
        mapName: startPlaceCtx.mapName,
        placeNames: startPlaceCtx.districtNames,
        landmarkNames: startPlaceCtx.landmarkNames,
      });
      triggerMatchStartSignageBatch(live.sim, resolvedPlayerFaction);
      const districtCount = Array.isArray(mapGeo.urbanDistricts) ? mapGeo.urbanDistricts.length : 0;
      const bridgeCount = live.sim.worldMechanics?.bridges?.length || mapGeo.bridges?.length || 0;
      const tunnelCount = Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels.length : 0;
      const edgePortalCount = Array.isArray(mapGeo.edgePortals) ? mapGeo.edgePortals.length : 0;
      const hazardTags: string[] = [];
      if ((mapGeo.stealthParks?.length ?? 0) > 0) {
        hazardTags.push(t('uiHud.sectorIntro.hazard.stealthParks', undefined, 'STEALTH PARKS'));
      }
      if ((mapGeo.cryoLeaks?.length ?? 0) > 0) {
        hazardTags.push(t('uiHud.sectorIntro.hazard.cryoLeaks', undefined, 'CRYO LEAKS'));
      }
      if ((mapGeo.streetTransformers?.length ?? 0) > 0) {
        hazardTags.push(t('uiHud.sectorIntro.hazard.voltaicXformers', undefined, 'VOLTAIC XFORMERS'));
      }
      if ((mapGeo.collapsibleChokes?.length ?? 0) > 0) {
        hazardTags.push(t('uiHud.sectorIntro.hazard.collapsibleChokes', undefined, 'COLLAPSIBLE CHOKES'));
      }
      const callsigns = resolvePlayerCallsigns();
      const rawCallsign = callsigns[resolvedLocalTeam] || null;
      const localizedCallsign =
        rawCallsign && rawCallsign.toLowerCase() === 'commander'
          ? t('uiFront.common.commander', undefined, 'Commander')
          : rawCallsign;
      const sectorToastInfo = {
        sectorName: getLocalizedMapName(mapId, mapGeo.name || MAPS[mapId]?.name || mapId),
        districtCount,
        bridgeCount,
        tunnelCount,
        edgePortalCount,
        hazardSummary:
          hazardTags.length > 0
            ? hazardTags.join(' · ')
            : t('uiHud.sectorIntro.nominalGrid', undefined, 'NOMINAL GRID'),
        callsign: localizedCallsign,
      };
      const showSectorToast = () =>
        orbitalFront
          ? live.hudRef?.hudV2?.pushToast?.(
              getLocalizedFactionName(orbitalFront.command, FACTIONS[orbitalFront.command].name) +
                ' · Five-way Skirmish',
              'Build up your Yard and scout the district. Outlast the other four commands or keep all four Cores socketed for five minutes.',
              'info',
              9000
            )
          : live.hudRef?.hudV2?.showSectorIntroToast?.(sectorToastInfo);
      // Held until hand-over while the intro owns the screen (the toast stack is not under the letterbox)
      if (live.activeIntro || live.pentad) live.deferredIntroToast = showSectorToast;
      else showSectorToast();
      live.lastTickerRefreshSec = 0;
    }
  }
  syncWebMcp();
  syncWakeLockWanted();
  const introPadsMusic = Boolean(live.activeIntro && !live.activeIntro.ambientOpened);
  const matchMusicContext = {
    mapId,
    factionId: resolvedPlayerFaction,
    mapSeed: map?.seed ?? mapSeed,
    themeMusic: map?.mapTheme?.music ?? '',
    immediate: Boolean(opts.immediateAudio),
  };
  if (live.pentad) {
    music.setSuppressed(true);
    music.setContext({ ...matchMusicContext, mode: 'ambient' });
  } else if (introPadsMusic) {
    // Stripped-back pad from the map's own beatless slot until the music opens at 7.5 s
    music.startIntroPad(matchMusicContext);
    music.preloadIntroStinger(mapId);
  } else if (stingerTiming === 'start') {
    // A short opening still gets the same cue and its paired ambient track. Start the
    // cue on reveal so none of it plays behind the solo deployment screen.
    music.openIntroAmbient(matchMusicContext);
    music.preloadIntroStinger(mapId);
    const reveal = () => {
      music.playIntroStinger(mapId, matchMusicContext.themeMusic);
      if (!isReducedMotionIntro) return;
      introOverlay.showReducedMotionTitle({ mapName: mapDisplayName, themeLine, accentColor });
      const reducedSnap: MatchIntroSnapshot = {
        active: false,
        elapsed: 0,
        duration: 0,
        stage: 'reduced',
        mapId,
        mapName: mapDisplayName,
        reducedMotion: true,
      };
      opts.onIntroStart?.(reducedSnap);
      live.externalIntroHooks?.onStart?.(reducedSnap);
      opts.onIntroTitleHit?.(reducedSnap);
      live.externalIntroHooks?.onTitleHit?.(reducedSnap);
      opts.onIntroComplete?.(reducedSnap);
      live.externalIntroHooks?.onComplete?.(reducedSnap);
    };
    if (live.loadingScreenHoldsIntro) live.onIntroReveal = reveal;
    else reveal();
  } else {
    music.setContext({ ...matchMusicContext, mode: opts.startPaused ? 'menu' : 'ambient' });
  }
  if (!live.sim.campaignRuntime && !orbitalFront) {
    ftueCoach.startMatch(live.sim as unknown as FtueSimLike, {
      force: Boolean(opts.forceFtue),
      gameMode: live.sim.gameMode,
      isObserver: !(resolvedLocalTeam >= 0),
      isReplay: Boolean(opts.isReplay),
      isMultiplayer: Boolean(opts.isMultiplayer || isNetClient || netSession.isOnline()),
      isLoadedSave: false,
      startPaused: Boolean(opts.startPaused),
      awaitHandover: Boolean(live.activeIntro || playOpeningGlide || live.loadingScreenHoldsIntro),
      localTeam: resolvedLocalTeam,
      factionId: resolvedPlayerFaction,
    });
  }
  live.dialogs.frontMenu.recordMatchStart({
    startPaused: opts.startPaused,
    isReplay: opts.isReplay,
    localTeam: resolvedLocalTeam,
  });
}
export function restoreSavedPayload(bindings: GameBindings, rawSaved: unknown): boolean {
  const {
    camera,
    cancelCameraGlide,
    doomsdayCueTracker,
    ftueCoach,
    initMatchMapPresentation,
    introSession,
    leaveActiveMultiplayerForSolo,
    live,
    localAi,
    music,
    resetMatchIntro,
    resetPerMatchRuntimeState,
    setPaused,
    siegeCueTracker,
    soloDefeat,
    stopReplayPlayback,
    syncWebMcp,
  } = bindings;

  const saved = rawSaved as Partial<SavedMatchPayload> | null | undefined;
  if (!saved || saved.v !== 1 || !saved.sim || !saved.matchConfig) {
    return false;
  }
  // Validate the outer stamp, the inner snapshot and their agreement before anything in the
  // running match is replaced. Throws a plain message; restoreState re-checks as a backstop.
  validateSavedMatchPayload(saved, MAPGEN_VERSION);
  spectatorBypass.handle({ kind: 'restore-save' });
  localAi.releaseSessions?.();
  leaveActiveMultiplayerForSolo();
  if (live.renderer) live.renderer.ignoreFog = false;
  stopReplayPlayback();
  resetMatchIntro();
  introSession.reset();
  live.introTargetPose = null;
  const cfg = saved.matchConfig || {};
  const mapId = cfg.mapId || cfg.map || 'rustbasin';
  const procedural = cfg.procedural ? { ...cfg.procedural } : null;
  const mapSeed = resolveMapSeed(mapId, cfg.seed, cfg.procedural?.seed ?? cfg.seed);
  const savedTeams = Array.isArray((saved.sim as { teams?: unknown[] })?.teams)
    ? ((
        saved.sim as {
          teams?: Array<{
            siegeRole?: SiegeRole;
            isHuman?: boolean;
            isHostileTeam?: boolean;
            isWaveDirector?: boolean;
          }>;
        }
      ).teams ?? [])
    : [];
  const savedTeamCount = savedTeams.length;
  const savedSiegeDefenders =
    SURVIVAL_MAP_BY_ID[mapId] && savedTeamCount > 0
      ? Math.max(1, Math.min(4, savedTeams.filter((t) => t && !t.isWaveDirector).length || 1))
      : undefined;
  const savedGauntletPlayers =
    GAUNTLET_MAP_BY_ID[mapId] && savedTeamCount > 0
      ? Math.max(1, Math.min(2, savedTeams.filter((t) => t && t.isHuman !== false && !t.isHostileTeam).length || 1))
      : undefined;
  const savedMonolithSplit =
    SIEGE_MAP_BY_ID[mapId] && savedTeamCount >= 2 ? deriveMonolithSiegeSplit(savedTeams, savedTeamCount) : undefined;
  const restoreMapOpts =
    procedural ||
    (SURVIVAL_MAP_BY_ID[mapId] && savedSiegeDefenders
      ? { players: savedSiegeDefenders }
      : NOMAD_MAP_BY_ID[mapId] && savedTeamCount > 0
        ? { players: savedTeamCount }
        : SIEGE_MAP_BY_ID[mapId] && savedTeamCount >= 2
          ? { players: savedTeamCount, ...(savedMonolithSplit ? { siegeSplit: savedMonolithSplit } : {}) }
          : GAUNTLET_MAP_BY_ID[mapId] && savedGauntletPlayers
            ? { players: savedGauntletPlayers }
            : getSelectableMapPlayerCounts(mapId) && savedTeamCount >= 2
              ? { players: savedTeamCount }
              : undefined);
  const map = matchMap(mapId, mapSeed, restoreMapOpts);

  const { map: _ignoredCfgMap, ...simCfg } = cfg;
  soloDefeat.dispose();
  live.sim = new Simulation(map, {
    ...simCfg,
    mapId,
    procedural,
    seed: mapSeed,
    enableAI: true,
  });

  if (typeof live.sim.restoreState === 'function') {
    live.sim.restoreState(saved.sim);
  }

  live.currentMatchOpts = { ...cfg, mapId, map: mapId, procedural, seed: mapSeed };
  live.currentMatchWasMultiplayer = false;
  if (!orbitalFrontFor(live.currentMatchOpts)) live.dialogs.setSkirmishOptions(live.currentMatchOpts);

  const resolvedPlayerFaction = live.sim.teams?.[0]?.faction || cfg.playerFaction || 'ironbloom';
  initMatchMapPresentation(resolvedPlayerFaction);

  resetPerMatchRuntimeState();
  live.hud?.setReadOnly?.(false);
  live.input?.setReadOnly?.(false);

  live.endgameShown = Boolean(live.sim.gameOver);
  live.matchHistoryRecorded = Boolean(live.sim.gameOver);
  live.endScreenDismissed = false;
  live.defeatSequencePending = false;
  live.defeatedObserverActive = false;
  ftueCoach.resetMatch();
  live.lastAudioSeq = live.sim.audioEvents?.length || 0;
  live.lastAlertTime = live.sim.time || -1;
  live.lastReadyBuilding = live.sim.teams?.[0]?.readyBuilding || null;
  siegeCueTracker.seedFromSim(live.sim as unknown as HudSimLike);
  doomsdayCueTracker.seedFromSim(live.sim as unknown as HudSimLike);

  if (saved.camera) {
    const cx = Number.isFinite(saved.camera.x) ? saved.camera.x : camera.targetX;
    const cz = Number.isFinite(saved.camera.z) ? saved.camera.z : camera.targetZ;
    const cyaw = Number.isFinite(saved.camera.yaw) ? saved.camera.yaw : camera.defaultYaw;
    const rawCh = saved.camera.height ?? saved.camera.zoom;
    const ch = Number.isFinite(rawCh) ? rawCh : camera.height;
    cancelCameraGlide(true);
    camera.targetX = cx;
    camera.goalTargetX = cx;
    camera.targetZ = cz;
    camera.goalTargetZ = cz;
    camera.yaw = cyaw;
    camera.goalYaw = cyaw;
    camera.height = clamp(ch, camera.minHeight, camera.maxHeight);
    camera.goalHeight = camera.height;
    camera.updateMatrices();
  } else {
    cancelCameraGlide();
  }

  live.dialogs._wasPausedBeforeModal = false;
  live.dialogs.closeAll();
  live.dialogs.hasActiveMatch = true;
  document.body?.classList?.remove('in-lobby');
  live.dialogs.setAutosaveInfo?.(null);
  setPaused(false);
  live.pushMatchHistoryGuard();
  syncWebMcp();
  live.lastCataclysmMusic = false;
  music.setContext({
    mode: 'ambient',
    mapId,
    factionId: resolvedPlayerFaction,
    mapSeed: map?.seed ?? mapSeed,
    themeMusic: map?.mapTheme?.music,
  });
  if (!live.sim.gameOver) live.dialogs.frontMenu.recordMatchStart({ localTeam: live.sim.localTeam ?? 0 });
  return true;
}
