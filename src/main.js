/**
 * POSTFLESH Application Entry Point.
 * Bootstraps WebGL2, ComicRenderer, procedural 3D models, AudioEngine, Camera,
 * 20 Hz Simulation + AI, InputController, HUD, Minimap, and native <dialog> modals.
 */
import { createGL, uploadMesh } from './engine/gl.js';
import { ComicRenderer } from './engine/renderer.js';
import { AudioEngine } from './engine/audio.js';
import { MusicEngine } from './engine/music.js';
import { Camera } from './engine/camera.js';
import { createModelLibrary } from './assets/models.js';
import { SIM_DT, FACTIONS, MAPS, BUILDINGS, UNITS, RESEARCH, POWERS, getDefName } from './game/config.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from './engine/math.js';
import { generateMap } from './game/mapGen.js';
import { Simulation } from './game/simulation.js';
import { InputController } from './game/input.js';
import { HUDController } from './ui/hud.js';
import { MinimapController } from './ui/minimap.js';
import { DialogsController } from './ui/dialogs.js';
import { BootSplashController } from './ui/bootSplash.js';
import { NetSession } from './net/netSync.js';
import { MatchmakerClient, STALE_JOIN_TIMEOUT_MS } from './net/matchmaker.js';

const nextFrame = () =>
  new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    requestAnimationFrame(done);
    setTimeout(done, 48);
  });

async function main() {
  const gameCanvas = document.getElementById('game-canvas');
  const overlayCanvas = document.getElementById('ui-overlay');
  const minimapCanvas = document.getElementById('minimap-canvas');

  // Ensure gameCanvas has valid DPR dimensions before renderer allocates FBOs
  const initDpr = Math.min(window.devicePixelRatio || 1, 2);
  gameCanvas.width = Math.max(1, Math.round((gameCanvas.clientWidth || window.innerWidth) * initDpr));
  gameCanvas.height = Math.max(1, Math.round((gameCanvas.clientHeight || window.innerHeight) * initDpr));

  const uploadMeshWithBounds = (glCtx, cpuMesh) => {
    const uploaded = uploadMesh(glCtx, cpuMesh);
    const verts = cpuMesh?.vertices;
    if (verts && verts.length >= 14) {
      let minX = Infinity,
        minY = Infinity,
        minZ = Infinity;
      let maxX = -Infinity,
        maxY = -Infinity,
        maxZ = -Infinity;
      for (let i = 0; i < verts.length; i += 14) {
        const x = verts[i],
          y = verts[i + 1],
          z = verts[i + 2];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      if (Number.isFinite(minX)) {
        uploaded.bounds = { minX, minY, minZ, maxX, maxY, maxZ };
      }
    }
    return uploaded;
  };

  const audio = new AudioEngine();
  const music = new MusicEngine();
  // Start on a shuffled beatless/calm chill track during boot
  const chillTracks = music.getCatalog().filter((t) => t.beatless);
  const bootMusicPool = chillTracks.length > 0 ? chillTracks : music.getCatalog();
  if (bootMusicPool.length > 0) {
    const bootTrack = bootMusicPool[Math.floor(Math.random() * bootMusicPool.length)];
    music.playTrack(bootTrack.id, { manual: false, immediate: true });
  }

  let bootSplashRef = null;
  const unlockAudio = () => {
    audio.unlock();
    music.unlock();
    bootSplashRef?.syncAudio?.(music.getState());
  };
  const onFirstGesture = () => unlockAudio();
  window.addEventListener('pointerdown', onFirstGesture, { once: true, capture: true });
  window.addEventListener('keydown', onFirstGesture, { once: true, capture: true });

  const camera = new Camera({
    aspect: (gameCanvas.clientWidth || window.innerWidth) / Math.max(1, gameCanvas.clientHeight || window.innerHeight),
  });

  // Shared UI & Interaction state
  const uiState = {
    selectedIds: [],
    mode: 'normal', // 'normal' | 'attackMove' | 'rally' | 'repair' | 'sell'
    placement: {
      active: false,
      type: null,
      tx: 0,
      tz: 0,
      valid: false,
    },
    marquee: {
      active: false,
      x0: 0,
      y0: 0,
      x1: 0,
      y1: 0,
    },
    selectedMapObject: null,
    hoveredMapObject: null,
    unitToGroup: new Map(),
    orderMarkers: [],
    paused: true,
    simSpeed: 1,
    muted: false,
    musicMuted: false,
    showDebug: false,
  };

  const netSession = new NetSession();
  const matchmaker = new MatchmakerClient();
  let staleJoinTimer = null;
  let sim = null;
  let hudRef = null;
  let mpStatusAccum = 0;
  let lastCataclysmMusic = false;
  const getLocalTeam = () => sim?.localTeam ?? sim?.playerTeam ?? 0;

  /**
   * Unified P2P command router:
   * - When P2P Guest: sends command over WebRTC to Host and returns `true` (caller skips local sim mutation).
   * - When Offline or Host: returns `false` so local execution runs authoritatively without duplication.
   */
  const dispatchCommand = (cmd, payload = {}) => {
    if (netSession.isGuest()) {
      netSession.sendCommand(cmd, payload);
      return true;
    }
    return false;
  };

  const buildUiNetState = (lobbyOverride = null) => {
    const status = netSession.getStatus();
    const peers = netSession.getPeers();
    const mmState = matchmaker.getState();
    return {
      ...status,
      status: status.status || (netSession.isOnline() ? 'connected' : 'offline'),
      peerCount: Number.isFinite(status.peerCount) ? status.peerCount : peers.length,
      online: netSession.isOnline(),
      isHost: netSession.isHost(),
      isGuest: netSession.isGuest(),
      publicMode: mmState.isPublicMode,
      publicListed: mmState.isListed,
      lobbyState: lobbyOverride || netSession.getLobbyState(),
      peers,
      rttMs: netSession.getRttMs(),
    };
  };

  const clearStaleJoinTimer = () => {
    if (staleJoinTimer) {
      clearTimeout(staleJoinTimer);
      staleJoinTimer = null;
    }
  };

  const computeMatchmakerLobbyMeta = (lobbyState) => {
    const slots = Array.isArray(lobbyState?.slots) ? lobbyState.slots : [];
    const humanCount = slots.filter((s) => s && s.type === 'human').length || 1;
    const openCount = slots.filter((s) => s && s.type === 'open').length;
    const maxHumanSlots = Math.max(humanCount, Math.min(6, humanCount + openCount));
    const mapId = lobbyState?.mapId || 'rustbasin';
    const mapName = mapId === 'procedural' ? 'Procedural' : MAPS[mapId]?.name || mapId;
    const hostName = slots[0]?.name || netSession.callsign || 'Commander';
    return {
      hostName,
      players: humanCount,
      maxPlayers: maxHumanSlots,
      mapId,
      mapName,
    };
  };

  const updateHudNetStatus = () => {
    if (!hudRef) return;
    if (!netSession.isOnline()) {
      hudRef.setMultiplayerStatus({ online: false });
      return;
    }
    const lobby = netSession.getLobbyState();
    const activeSlots = (lobby?.slots || []).filter((s) => s && s.type !== 'closed').length || sim?.teams?.length || 2;
    hudRef.setMultiplayerStatus({
      online: true,
      role: netSession.role,
      roomCode: netSession.roomCode,
      rttMs: netSession.getRttMs(),
      peerCount: netSession.getPeers().length,
      maxSlots: activeSlots,
    });
  };
  let currentMatchOpts = {
    mapId: 'rustbasin',
    map: 'rustbasin',
    playerFaction: 'ironbloom',
    faction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'normal',
    startingCredits: 1500,
    procedural: {
      enabled: false,
      players: 2,
      theme: 'megacity',
      resources: 'standard',
      urbanDensity: 'standard',
      waterLevel: 'rivers',
      seed: 1337,
    },
  };
  let endgameShown = false;
  let accumulator = 0;
  let autosaveAccum = 0;
  let historyGuardPushed = false;

  const SETTINGS_KEY = 'postflesh.settings.v1';
  const AUTOSAVE_KEY = 'malfuture_autosave_v1';
  const DEFAULT_SETTINGS = {
    masterVol: 0.85,
    sfxVol: 0.8,
    musicVol: 0.5,
    sfxMuted: false,
    musicMuted: false,
    panSpeed: 1.0,
    edgeScroll: false,
    simSpeed: 1,
    showDebug: false,
    quality: 'high',
    outlines: true,
    shadows: true,
    bloom: true,
    rayTracing: true,
    dayNightEnabled: true,
    weatherEnabled: true,
  };

  const loadSettings = () => {
    try {
      const raw = window.localStorage?.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      return {
        masterVol: clamp(Number(parsed.masterVol ?? DEFAULT_SETTINGS.masterVol), 0, 1),
        sfxVol: clamp(Number(parsed.sfxVol ?? DEFAULT_SETTINGS.sfxVol), 0, 1),
        musicVol: clamp(Number(parsed.musicVol ?? DEFAULT_SETTINGS.musicVol), 0, 1),
        sfxMuted: Boolean(parsed.sfxMuted),
        musicMuted: Boolean(parsed.musicMuted),
        panSpeed: clamp(Number(parsed.panSpeed ?? DEFAULT_SETTINGS.panSpeed), 0.5, 2.0),
        edgeScroll: Boolean(parsed.edgeScroll),
        simSpeed: parsed.simSpeed === 2 ? 2 : 1,
        showDebug: Boolean(parsed.showDebug),
        quality: ['low', 'medium', 'high'].includes(parsed.quality) ? parsed.quality : 'high',
        outlines: parsed.outlines !== undefined ? Boolean(parsed.outlines) : true,
        shadows: parsed.shadows !== undefined ? Boolean(parsed.shadows) : true,
        bloom: parsed.bloom !== undefined ? Boolean(parsed.bloom) : true,
        rayTracing: parsed.rayTracing !== undefined ? Boolean(parsed.rayTracing) : true,
        dayNightEnabled: parsed.dayNightEnabled !== undefined ? Boolean(parsed.dayNightEnabled) : true,
        weatherEnabled: parsed.weatherEnabled !== undefined ? Boolean(parsed.weatherEnabled) : true,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  };

  let settings = loadSettings();
  const saveSettings = () => {
    try {
      window.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota / private mode failures
    }
  };

  // Performance metrics
  const metrics = {
    fps: 60,
    simMs: 0,
    renderMs: 0,
    camX: camera.targetX,
    camZ: camera.targetZ,
    camH: camera.height,
  };

  // Track audio triggers across sim ticks
  let lastAudioSeq = 0;
  let lastAlertTime = -1;
  let lastReadyBuilding = null;
  let harvCycleIdx = 0;
  let dialogsRef = null;
  let inputRef = null;
  let renderer = null;

  const applySettings = (patch = {}) => {
    settings = {
      ...settings,
      ...patch,
      masterVol: clamp(Number(patch.masterVol ?? settings.masterVol), 0, 1),
      sfxVol: clamp(Number(patch.sfxVol ?? settings.sfxVol), 0, 1),
      musicVol: clamp(Number(patch.musicVol ?? settings.musicVol), 0, 1),
      panSpeed: clamp(Number(patch.panSpeed ?? settings.panSpeed), 0.5, 2.0),
      simSpeed: (patch.simSpeed ?? settings.simSpeed) === 2 ? 2 : 1,
      quality: ['low', 'medium', 'high'].includes(patch.quality) ? patch.quality : settings.quality,
      outlines: patch.outlines !== undefined ? Boolean(patch.outlines) : Boolean(settings.outlines),
      shadows: patch.shadows !== undefined ? Boolean(patch.shadows) : Boolean(settings.shadows),
      bloom: patch.bloom !== undefined ? Boolean(patch.bloom) : Boolean(settings.bloom),
      rayTracing: patch.rayTracing !== undefined ? Boolean(patch.rayTracing) : Boolean(settings.rayTracing),
      dayNightEnabled:
        patch.dayNightEnabled !== undefined ? Boolean(patch.dayNightEnabled) : Boolean(settings.dayNightEnabled),
      weatherEnabled:
        patch.weatherEnabled !== undefined ? Boolean(patch.weatherEnabled) : Boolean(settings.weatherEnabled),
    };
    uiState.muted = Boolean(settings.sfxMuted);
    uiState.musicMuted = Boolean(settings.musicMuted);
    uiState.simSpeed = settings.simSpeed;
    uiState.showDebug = Boolean(settings.showDebug);
    audio.setMasterVolume(settings.masterVol);
    audio.setVolume(settings.sfxVol);
    audio.setMuted(uiState.muted);
    music.setMasterVolume(settings.masterVol);
    music.setVolume(settings.musicVol);
    music.setMuted(uiState.musicMuted);
    renderer?.setGraphicsOptions({
      quality: settings.quality,
      outlines: settings.outlines,
      shadows: settings.shadows,
      bloom: settings.bloom,
      rayTracing: settings.rayTracing,
    });
    if (inputRef) {
      inputRef.panSpeedMult = settings.panSpeed;
      inputRef.edgeScrollEnabled = Boolean(settings.edgeScroll);
    }
    if (sim) {
      sim.speed = uiState.simSpeed;
      sim.setDayNightEnabled?.(settings.dayNightEnabled);
      sim.setWeatherEnabled?.(settings.weatherEnabled);
    }
    dialogsRef?.applySettingsToUI(settings);
    bootSplashRef?.syncAudio?.(music.getState());
    saveSettings();
  };

  const setPaused = (paused) => {
    uiState.paused = Boolean(paused);
    if (sim) sim.paused = uiState.paused;
    music.setPauseMuted(uiState.paused);
  };

  const togglePause = () => {
    setPaused(!uiState.paused);
    audio.playClick();
  };

  const toggleMute = () => {
    unlockAudio();
    applySettings({ sfxMuted: !uiState.muted });
    if (!uiState.muted) audio.playClick();
  };

  const toggleMusicMute = () => {
    unlockAudio();
    applySettings({ musicMuted: !uiState.musicMuted });
    audio.playClick();
  };

  applySettings();

  let joinParam = '';
  try {
    joinParam = (new URLSearchParams(window.location.search).get('join') || '').trim();
  } catch {
    // Ignore malformed query strings
  }

  const bootSplash = new BootSplashController({
    music,
    onUnlockAudio: unlockAudio,
    onToggleMute: toggleMusicMute,
  });
  bootSplashRef = bootSplash;

  bootSplash.setStage(18, 'INITIALIZING WEBGL2 PIPELINE');
  await nextFrame();
  const gl = createGL(gameCanvas);

  bootSplash.setStage(42, 'FORGING PROCEDURAL 3D ARSENAL');
  await nextFrame();
  const models = createModelLibrary(gl, uploadMeshWithBounds);

  bootSplash.setStage(64, 'COMPILING CEL-SHADED & GI SHADERS');
  await nextFrame();
  renderer = new ComicRenderer(gameCanvas, models);
  applySettings();

  let dialogs = null;
  let minimap = null;
  let hud = null;
  let input = null;
  let pushMatchHistoryGuard = null;
  let ensureFrameLoop = null;

  const cycleSpeed = () => {
    applySettings({ simSpeed: uiState.simSpeed === 1 ? 2 : 1 });
    audio.playClick();
  };

  const nextMusicTrack = () => {
    unlockAudio();
    music.nextTrack();
    audio.playClick();
  };

  const jumpToHomeYard = () => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const yard = sim.buildings.find((b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard');
    const spawn = sim.map?.spawns?.[localTeam] || sim.map?.spawns?.[0];
    const x = yard ? yard.x : spawn ? (spawn.tx + 0.5) * TILE_SIZE : WORLD_SIZE * 0.2;
    const z = yard ? yard.z : spawn ? (spawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE * 0.8;
    if (yard) uiState.selectedIds = [yard.id];
    camera.jumpTo(x, z);
    audio.playClick();
  };

  const openSettingsModal = () => {
    dialogsRef?.openSettings(settings, { currentlyPaused: uiState.paused });
    audio.playClick();
  };

  const jumpToAlert = () => {
    if (!sim) return;
    const ping = typeof sim.getLatestAlertPing === 'function' ? sim.getLatestAlertPing() : null;
    if (ping && Number.isFinite(ping.x) && Number.isFinite(ping.z)) {
      camera.jumpTo(ping.x, ping.z);
      if (typeof audio.playRadarPing === 'function') {
        audio.playRadarPing('lock', sim.teams?.[getLocalTeam()]?.faction);
      } else {
        audio.playClick();
      }
      return;
    }
    if (sim.alerts && sim.alerts.length > 0) {
      const latest = sim.alerts[sim.alerts.length - 1];
      if (latest) {
        camera.jumpTo(latest.x ?? WORLD_SIZE * 0.5, latest.z ?? WORLD_SIZE * 0.5);
        if (typeof audio.playRadarPing === 'function') {
          audio.playRadarPing('lock', sim.teams?.[getLocalTeam()]?.faction);
        } else {
          audio.playClick();
        }
        return;
      }
    }
    jumpToHomeYard();
  };

  const jumpToHarvester = () => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const harvs = sim.units.filter((u) => u && !u.dead && u.hp > 0 && u.team === localTeam && u.type === 'harvester');
    if (harvs.length === 0) return;
    const harv = harvs[harvCycleIdx % harvs.length];
    harvCycleIdx = (harvCycleIdx + 1) % harvs.length;
    uiState.selectedIds = [harv.id];
    camera.jumpTo(harv.x ?? harv.wx ?? WORLD_SIZE * 0.5, harv.z ?? harv.wz ?? WORLD_SIZE * 0.5);
    audio.playClick();
  };

  const selectAllArmy = () => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const ids = sim.units
      .filter((u) => u && !u.dead && u.hp > 0 && u.team === localTeam && Boolean(UNITS[u.type]?.weapon))
      .map((u) => u.id);
    if (ids.length > 0) {
      uiState.selectedIds = ids;
      audio.playClick();
    }
  };

  const openTechTree = () => {
    dialogs.openTechTree(sim, { currentlyPaused: uiState.paused });
    audio.playClick();
  };

  const activatePower = (powerId) => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const def = POWERS[powerId];
    if (!def) return;
    const team = sim.teams?.[localTeam];
    if (!team) return;

    const ownedActive = new Set();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === localTeam && !b.poweredOff) ownedActive.add(b.type);
    }
    const unlocked = (def.prereq || []).every((p) => ownedActive.has(p));
    const powerBlocked = powerId === 'catalyst_strike' && Boolean(team.lowPower);
    const cd =
      typeof sim.getPowerCooldown === 'function'
        ? sim.getPowerCooldown(localTeam, powerId)
        : (team.powerCooldowns?.[powerId] ?? team.powers?.[powerId]?.cooldown ?? 0);

    if (!unlocked || powerBlocked || cd > 0.05) return;
    const modeKey =
      powerId === 'catalyst_strike' ? 'catalyst' : powerId === 'emp_shockwave' ? 'emp_shockwave' : 'recon';
    uiState.placement.active = false;
    uiState.mode = uiState.mode === modeKey ? 'normal' : modeKey;
    audio.playClick();
  };

  const startSkirmish = (opts = {}) => {
    const mapId = opts.mapId || opts.map || currentMatchOpts.mapId || currentMatchOpts.map || 'rustbasin';
    const localTeam = Number.isInteger(opts.localTeam) ? opts.localTeam : 0;
    const isNetClient = Boolean(opts.isNetClient);
    const rawPlayerFaction =
      opts.slots?.[localTeam]?.faction ||
      opts.playerFaction ||
      opts.faction ||
      currentMatchOpts.playerFaction ||
      currentMatchOpts.faction ||
      'ironbloom';
    const playerFaction = rawPlayerFaction === 'random' ? 'ironbloom' : rawPlayerFaction;
    const defaultAiFaction = playerFaction === 'ironbloom' ? 'glassbone' : 'ironbloom';
    const aiFaction = opts.aiFaction || opts.slots?.[1]?.faction || defaultAiFaction;
    const difficulty = opts.difficulty || opts.slots?.[1]?.difficulty || currentMatchOpts.difficulty || 'normal';
    const procedural = opts.procedural
      ? { ...opts.procedural }
      : mapId === 'procedural'
        ? { ...(currentMatchOpts.procedural || {}), enabled: true }
        : null;
    const mapSeed = opts.procedural?.seed ?? opts.seed ?? (mapId === 'procedural' ? (procedural?.seed ?? 1337) : 1337);
    const startingCredits = opts.startingCredits ?? currentMatchOpts.startingCredits;
    const mutators = opts.mutators ?? currentMatchOpts.mutators ?? null;
    const slots = Array.isArray(opts.slots) && opts.slots.length >= 2 ? opts.slots.map((s) => ({ ...s })) : null;

    const matchConfig = {
      mapId,
      map: mapId,
      procedural,
      playerFaction,
      faction: playerFaction,
      aiFaction,
      difficulty,
      startingCredits,
      mutators,
      slots,
      seed: mapSeed,
      localTeam,
      isNetClient,
    };

    currentMatchOpts = { ...matchConfig };
    if (!opts.isMultiplayer) {
      dialogs.setSkirmishOptions(currentMatchOpts);
    }

    const map = generateMap(mapId, mapSeed, procedural || undefined);
    sim = new Simulation(map, {
      ...matchConfig,
      dayNightEnabled: settings.dayNightEnabled,
      weatherEnabled: settings.weatherEnabled,
      enableAI: !isNetClient,
      localTeam,
      isNetClient,
    });

    const resolvedLocalTeam = sim.localTeam ?? sim.playerTeam ?? localTeam;
    const resolvedPlayerFaction = sim.teams?.[resolvedLocalTeam]?.faction || playerFaction;
    renderer.initMap(sim.map);
    minimap.invalidateTerrain();
    hud.setFactionTheme(resolvedPlayerFaction);
    audio.setLocalFaction?.(resolvedPlayerFaction);
    try {
      const bakedIcons = renderer.bakeFactionIcons?.(resolvedPlayerFaction);
      if (bakedIcons) {
        hud.setFactionIcons?.(bakedIcons);
        dialogs.setFactionIcons?.(bakedIcons);
      }
    } catch (err) {
      console.warn('Icon bake failed:', err);
    }
    updateHudNetStatus();

    // Reset UI state
    uiState.selectedIds = [];
    uiState.mode = 'normal';
    uiState.placement = { active: false, type: null, tx: 0, tz: 0, valid: false };
    uiState.marquee.active = false;
    uiState.unitToGroup.clear();
    uiState.orderMarkers.length = 0;
    input.groups.clear();
    input.resetInputState?.();

    endgameShown = false;
    accumulator = 0;
    lastAudioSeq = 0;
    lastAlertTime = -1;
    lastReadyBuilding = null;
    harvCycleIdx = 0;

    // Center camera on local player's Construction Yard
    const spawn = sim.map?.spawns?.[resolvedLocalTeam] || sim.map?.spawns?.[0];
    const yard = sim.buildings.find((b) => b.team === resolvedLocalTeam && b.type === 'yard');
    const startX = yard ? yard.x : spawn ? (spawn.tx + 0.5) * TILE_SIZE : WORLD_SIZE * 0.2;
    const startZ = yard ? yard.z : spawn ? (spawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE * 0.8;
    camera.resetYaw(true);
    camera.jumpTo(startX, startZ, true);

    setPaused(Boolean(opts.startPaused));
    autosaveAccum = 0;
    lastCataclysmMusic = false;
    uiState.selectedMapObject = null;
    uiState.hoveredMapObject = null;
    if (!opts.startPaused) {
      pushMatchHistoryGuard();
    }
    music.setContext({
      mode: opts.startPaused ? 'menu' : 'ambient',
      mapId,
      factionId: resolvedPlayerFaction,
      mapSeed: map?.seed ?? mapSeed,
      immediate: Boolean(opts.immediateAudio),
    });
  };

  pushMatchHistoryGuard = () => {
    try {
      window.history?.pushState?.({ malfutureMatch: true }, '');
      historyGuardPushed = true;
    } catch {
      // Ignore restricted history APIs (e.g. file://)
    }
  };

  const loadAutosavePayload = () => {
    try {
      const raw = window.localStorage?.getItem(AUTOSAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== 1 || !parsed.sim || !parsed.matchConfig || !parsed.summary) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  const getAutosaveSummary = () => {
    const saved = loadAutosavePayload();
    return saved ? { ...saved.summary, savedAt: saved.savedAt } : null;
  };

  const clearAutosave = () => {
    try {
      window.localStorage?.removeItem(AUTOSAVE_KEY);
    } catch {
      // Ignore storage failures
    }
    dialogsRef?.setAutosaveInfo?.(null);
  };

  const saveAutosave = () => {
    if (netSession.isOnline()) return false;
    if (!sim || sim.gameOver || sim.winner != null) return false;
    if (typeof sim.serializeState !== 'function') return false;
    try {
      const mapId = currentMatchOpts.mapId || currentMatchOpts.map || sim.map?.id || 'rustbasin';
      const mapName = MAPS[mapId]?.name || (mapId === 'procedural' ? 'Procedural Sector' : sim.map?.name || mapId);
      const factionId = sim.teams?.[0]?.faction || currentMatchOpts.playerFaction || 'ironbloom';
      const factionName = FACTIONS[factionId]?.name || factionId;
      let p0Bldgs = 0;
      let p0Units = 0;
      for (const b of sim.buildings || []) {
        if (b && !b.dead && b.hp > 0 && b.team === 0) p0Bldgs++;
      }
      for (const u of sim.units || []) {
        if (u && !u.dead && u.hp > 0 && u.team === 0) p0Units++;
      }
      const summary = {
        mapName,
        factionName,
        elapsedSec: Math.round(sim.time || 0),
        buildings: p0Bldgs,
        units: p0Units,
      };
      const payload = {
        v: 1,
        savedAt: Date.now(),
        matchConfig: { ...currentMatchOpts },
        camera: {
          x: camera.targetX,
          z: camera.targetZ,
          yaw: camera.yaw,
          pitch: camera.pitch,
          height: camera.height,
          zoom: camera.height,
        },
        sim: sim.serializeState(),
        summary,
      };
      window.localStorage?.setItem(AUTOSAVE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  };

  const resumeAutosave = () => {
    const saved = loadAutosavePayload();
    if (!saved) {
      clearAutosave();
      return false;
    }
    try {
      const cfg = saved.matchConfig || {};
      const mapId = cfg.mapId || cfg.map || 'rustbasin';
      const procedural = cfg.procedural ? { ...cfg.procedural } : null;
      const mapSeed = cfg.procedural?.seed ?? cfg.seed ?? 1337;
      const map = generateMap(mapId, mapSeed, procedural || undefined);

      sim = new Simulation(map, {
        ...cfg,
        mapId,
        procedural,
        seed: mapSeed,
        enableAI: true,
      });

      if (typeof sim.restoreState === 'function') {
        sim.restoreState(saved.sim);
      }

      currentMatchOpts = { ...cfg, mapId, map: mapId, procedural, seed: mapSeed };
      dialogs.setSkirmishOptions(currentMatchOpts);

      const resolvedPlayerFaction = sim.teams?.[0]?.faction || cfg.playerFaction || 'ironbloom';
      renderer.initMap(sim.map);
      minimap.invalidateTerrain();
      hud.setFactionTheme(resolvedPlayerFaction);
      audio.setLocalFaction?.(resolvedPlayerFaction);
      try {
        const bakedIcons = renderer.bakeFactionIcons?.(resolvedPlayerFaction);
        if (bakedIcons) {
          hud.setFactionIcons?.(bakedIcons);
          dialogs.setFactionIcons?.(bakedIcons);
        }
      } catch (err) {
        console.warn('Icon bake failed:', err);
      }

      uiState.selectedIds = [];
      uiState.mode = 'normal';
      uiState.placement = { active: false, type: null, tx: 0, tz: 0, valid: false };
      uiState.marquee.active = false;
      uiState.unitToGroup.clear();
      uiState.orderMarkers.length = 0;
      input.groups.clear();

      endgameShown = Boolean(sim.gameOver);
      accumulator = 0;
      autosaveAccum = 0;
      lastAudioSeq = sim.audioEvents?.length || 0;
      lastAlertTime = sim.time || -1;
      lastReadyBuilding = sim.teams?.[0]?.readyBuilding || null;
      harvCycleIdx = 0;

      if (saved.camera) {
        const cx = Number.isFinite(saved.camera.x) ? saved.camera.x : camera.targetX;
        const cz = Number.isFinite(saved.camera.z) ? saved.camera.z : camera.targetZ;
        const cyaw = Number.isFinite(saved.camera.yaw) ? saved.camera.yaw : camera.defaultYaw;
        const ch = Number.isFinite(saved.camera.height ?? saved.camera.zoom)
          ? (saved.camera.height ?? saved.camera.zoom)
          : camera.height;
        camera.targetX = cx;
        camera.goalTargetX = cx;
        camera.targetZ = cz;
        camera.goalTargetZ = cz;
        camera.yaw = cyaw;
        camera.goalYaw = cyaw;
        camera.height = clamp(ch, camera.minHeight, camera.maxHeight);
        camera.goalHeight = camera.height;
        camera.updateMatrices();
      }

      dialogs._wasPausedBeforeModal = false;
      dialogs.closeAll();
      dialogs.hasActiveMatch = true;
      document.body?.classList?.remove('in-lobby');
      dialogs.setAutosaveInfo?.(null);
      setPaused(false);
      pushMatchHistoryGuard();
      lastCataclysmMusic = false;
      music.setContext({
        mode: 'ambient',
        mapId,
        factionId: resolvedPlayerFaction,
        mapSeed: map?.seed ?? mapSeed,
      });
      return true;
    } catch (err) {
      console.error('Failed to resume autosave:', err);
      clearAutosave();
      return false;
    }
  };

  const triggerProductionClick = (kind, type, event = null) => {
    if (!sim) return;
    unlockAudio();
    const localTeam = getLocalTeam();
    const team = sim.teams[localTeam];
    if (!team) return;

    if (kind === 'power') {
      activatePower(type);
      return;
    }

    if (kind === 'building') {
      const bDef = BUILDINGS[type];
      if (!bDef) return;
      if (uiState.placement.active && uiState.placement.type === type) {
        uiState.placement.active = false;
        uiState.placement.type = null;
        audio.playClick();
        return;
      }
      if (!sim.hasPrereqs(localTeam, bDef.prereq)) {
        const reqList = (bDef.prereq || [])
          .map((p) => getDefName(BUILDINGS[p] || RESEARCH[p], team.faction) || p)
          .join(', ');
        hud.showToast?.(`Requires ${reqList}`, 2200);
        return;
      }
      const effCost =
        typeof sim.getEffectiveCost === 'function' ? sim.getEffectiveCost(localTeam, bDef.cost) : bDef.cost;
      const affordable =
        team.readyBuilding === type ||
        (typeof sim.canAffordBuilding === 'function'
          ? sim.canAffordBuilding(localTeam, type)
          : team.credits >= effCost && (team.alloy ?? 0) >= (bDef.alloyCost || 0));

      if (!affordable) {
        hud.showToast?.(`Insufficient funds ($${effCost}) for ${getDefName(bDef, team.faction)}`, 2200);
        audio.playAnnouncement?.('insufficient_funds', team.faction);
        return;
      }

      // Place-Foundation-First: immediately enter ground placement mode
      uiState.mode = 'normal';
      uiState.placement = {
        active: true,
        type,
        tx: Math.floor(camera.targetX / TILE_SIZE),
        tz: Math.floor(camera.targetZ / TILE_SIZE),
        valid: false,
      };
      inputRef?.refreshPlacement?.();
      audio.playClick();
    } else if (kind === 'research') {
      if (dispatchCommand('research', { type })) {
        audio.playBuildStart();
        return;
      }
      if (typeof sim.queueResearch === 'function') {
        const can = typeof sim.canQueueResearch === 'function' ? sim.canQueueResearch(localTeam, type) : true;
        if (can && sim.queueResearch(localTeam, type) !== false) {
          audio.playBuildStart();
        }
      } else if (sim.canQueueProduction(localTeam, 'research', type)) {
        sim.queueProduction(localTeam, 'research', type);
        audio.playBuildStart();
      }
    } else {
      const def = UNITS[type];
      const cat = def?.category || 'droid';
      const batch = event?.shiftKey ? 5 : 1;
      if (netSession.isGuest()) {
        for (let i = 0; i < batch; i++) {
          netSession.sendCommand('trainUnit', { type, category: cat });
        }
        audio.playBuildStart();
        return;
      }
      let queued = 0;
      for (let i = 0; i < batch; i++) {
        if (sim.canQueueProduction(localTeam, cat, type)) {
          if (sim.queueProduction(localTeam, cat, type) !== false) queued++;
        } else {
          break;
        }
      }
      if (queued > 0) {
        audio.playBuildStart();
      }
    }
  };

  const handleDeployMatch = (opts = {}) => {
    unlockAudio();
    bootSplash?.skipImmediate();
    document.body?.classList?.remove('in-lobby');
    clearStaleJoinTimer();
    matchmaker.closeRoom();
    if (netSession.isOnline()) {
      netSession.leave();
      updateHudNetStatus();
    }
    clearAutosave();
    startSkirmish({ ...opts, startPaused: false });
  };

  const consumeSelectionSwaps = () => {
    if (!sim || !Array.isArray(sim._selectionSwaps) || sim._selectionSwaps.length === 0) return;
    const localTeam = getLocalTeam();
    while (sim._selectionSwaps.length > 0) {
      const sw = sim._selectionSwaps.shift();
      if (!sw || sw.team !== localTeam) continue;
      if (Array.isArray(uiState.selectedIds)) {
        uiState.selectedIds = uiState.selectedIds.map((id) => (id === sw.oldId ? sw.newId : id));
      }
      if (uiState.controlGroups) {
        for (const k of Object.keys(uiState.controlGroups)) {
          const arr = uiState.controlGroups[k];
          if (Array.isArray(arr)) {
            uiState.controlGroups[k] = arr.map((id) => (id === sw.oldId ? sw.newId : id));
          }
        }
      }
    }
  };

  const handlePackYard = () => {
    if (!sim) return false;
    const localTeam = getLocalTeam();
    const idSet = new Set(uiState.selectedIds || []);
    const yard = (sim.buildings || []).find(
      (b) =>
        b &&
        !b.dead &&
        b.hp > 0 &&
        b.team === localTeam &&
        b.type === 'yard' &&
        (b.buildProgress ?? 1) >= 1 &&
        idSet.has(b.id)
    );
    if (!yard) return false;
    if (!dispatchCommand('packYard', { buildingId: yard.id })) {
      sim.startPackYard?.(localTeam, yard.id);
    }
    audio.playClick();
    return true;
  };

  const handleDeployMcv = () => {
    if (!sim) return false;
    const localTeam = getLocalTeam();
    const idSet = new Set(uiState.selectedIds || []);
    const mcvs = (sim.units || []).filter(
      (u) =>
        u &&
        !u.dead &&
        u.hp > 0 &&
        u.team === localTeam &&
        (u.type === 'mcv' || UNITS[u.type]?.isMcv) &&
        idSet.has(u.id)
    );
    if (mcvs.length === 0) return false;
    const unitIds = mcvs.map((u) => u.id);
    if (!dispatchCommand('deployMcv', { unitIds })) {
      for (const id of unitIds) sim.deployMcv?.(localTeam, id);
      consumeSelectionSwaps();
    }
    audio.playClick();
    return true;
  };

  const handlePackOrDeploy = () => {
    if (!handlePackYard()) handleDeployMcv();
  };

  const handleSurrender = () => {
    if (!sim || sim.gameOver) return;
    const localTeam = getLocalTeam();
    if (!dispatchCommand('surrender', {})) {
      sim.surrenderTeam?.(localTeam);
    }
    if (netSession.isOnline()) {
      netSession.sendChat?.('I surrender!', 'all');
    }
    hudRef?.showToast?.('You surrendered the match.', 2800);
    audio.playClick();
  };

  const refreshOpenLobbies = async () => {
    const res = await matchmaker.listRooms();
    dialogsRef?.renderOpenLobbies?.(res.rooms, {
      unavailable: res.unavailable,
      error: res.error,
    });
  };

  const runQuickMatch = async (callsign, desiredPlayers = 0, initialLobby = {}, exclude = [], retryCount = 0) => {
    clearStaleJoinTimer();
    const mapId = initialLobby?.mapId || 'rustbasin';
    const mapName = mapId === 'procedural' ? 'Procedural' : MAPS[mapId]?.name || mapId;
    const defaultPlayers = Number(initialLobby?.playerCount) || 2;

    try {
      const res = await matchmaker.quickMatch({
        callsign: callsign || 'Commander',
        desiredPlayers: Number(desiredPlayers) || 0,
        defaultPlayers,
        mapId,
        mapName,
        exclude,
      });

      if (res.mode === 'join' && res.roomCode) {
        const joinedCode = res.roomCode;
        await netSession.join(joinedCode, callsign || 'Commander');
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();

        staleJoinTimer = setTimeout(() => {
          staleJoinTimer = null;
          if (netSession.isGuest() && netSession.roomCode === joinedCode && netSession.getStatus().peerCount === 0) {
            if (retryCount < 2) {
              hudRef?.showToast?.('Lobby timed out — finding another match…', 3000);
              runQuickMatch(callsign, desiredPlayers, initialLobby, [...exclude, joinedCode], retryCount + 1);
            } else {
              hudRef?.showToast?.('Could not reach open lobby — hosting a new one', 3500);
              netSession.leave();
              matchmaker.closeRoom().then(async () => {
                const hostInfo = await netSession.host(callsign || 'Commander', initialLobby);
                const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
                await matchmaker.publishRoom({ roomCode: hostInfo.roomCode, ...meta }).catch(() => {});
                dialogsRef?.syncMultiplayerState?.(buildUiNetState());
                updateHudNetStatus();
              });
            }
          }
        }, STALE_JOIN_TIMEOUT_MS);
        return;
      }

      if (res.mode === 'host' && res.roomCode) {
        await netSession.host(callsign || 'Commander', initialLobby, { roomCode: res.roomCode });
        const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
        matchmaker.syncRoom(meta);
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        hudRef?.showToast?.(`Hosting public lobby ${res.roomCode} — waiting for players`, 3500);
      }
    } catch (err) {
      if (retryCount === 0) {
        hudRef?.showToast?.(err?.message || 'Matchmaker unavailable — hosting private room', 4000);
      }
      try {
        await netSession.host(callsign || 'Commander', initialLobby);
      } catch {}
      dialogsRef?.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
    }
  };

  dialogs = new DialogsController({
    onDeploy: handleDeployMatch,
    onStartSkirmish: handleDeployMatch,
    onSurrender: handleSurrender,
    onResumeAutosave: () => {
      unlockAudio();
      resumeAutosave();
    },
    onDiscardAutosave: () => {
      clearAutosave();
      audio.playClick();
    },
    onReplay: (opts) => {
      unlockAudio();
      clearStaleJoinTimer();
      matchmaker.closeRoom();
      if (netSession.isOnline()) {
        netSession.leave();
        updateHudNetStatus();
      }
      clearAutosave();
      startSkirmish({ ...currentMatchOpts, ...(opts || {}), startPaused: false });
    },
    onQuickMatch: async (callsign, desiredPlayers, initialLobby) => {
      unlockAudio();
      await runQuickMatch(callsign, desiredPlayers, initialLobby);
    },
    onRefreshOpenLobbies: () => {
      refreshOpenLobbies();
    },
    onTogglePublicLobby: async () => {
      if (!netSession.isHost()) return;
      const mmState = matchmaker.getState();
      if (mmState.isPublicMode) {
        await matchmaker.closeRoom();
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        hudRef?.showToast?.('Room set to Private (unlisted)', 2500);
        return;
      }
      const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
      if (meta.players >= meta.maxPlayers) {
        hudRef?.showToast?.('Open at least one slot before listing publicly', 3200);
        return;
      }
      try {
        await matchmaker.publishRoom({
          roomCode: netSession.roomCode,
          ...meta,
        });
        dialogsRef?.syncMultiplayerState?.(buildUiNetState());
        hudRef?.showToast?.(`Room ${netSession.roomCode} listed in Open Lobbies`, 2800);
      } catch (err) {
        hudRef?.showToast?.(err?.message || 'Failed to publish room', 3500);
      }
    },
    onHostMultiplayer: async (callsign, initialLobby) => {
      unlockAudio();
      clearStaleJoinTimer();
      await matchmaker.closeRoom();
      try {
        await netSession.host(callsign || 'Commander', initialLobby);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        hudRef?.showToast?.(err?.message || 'Failed to host P2P room', 4000);
        dialogs.syncMultiplayerState?.(buildUiNetState());
      }
    },
    onJoinMultiplayer: async (roomCode, callsign) => {
      unlockAudio();
      clearStaleJoinTimer();
      await matchmaker.closeRoom();
      try {
        await netSession.join(roomCode, callsign || 'Commander');
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        hudRef?.showToast?.(err?.message || 'Failed to join P2P room', 4000);
        dialogs.syncMultiplayerState?.(buildUiNetState());
      }
    },
    onLeaveMultiplayer: () => {
      clearStaleJoinTimer();
      matchmaker.closeRoom();
      netSession.leave();
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
    },
    onMultiplayerLobbyConfigChange: (patch) => {
      netSession.updateLobbyConfig(patch);
    },
    onMultiplayerHostSlotChange: (slotIndex, patch) => {
      netSession.updateHostSlot(slotIndex, patch);
    },
    onMultiplayerMySlotChange: (patch) => {
      netSession.updateMySlot(patch);
    },
    onMultiplayerChat: (text, scope = 'all') => {
      netSession.sendChat(text, scope);
    },
    onMultiplayerLaunch: (matchConfig) => {
      unlockAudio();
      clearStaleJoinTimer();
      matchmaker.closeRoom();
      netSession.launchMatch(matchConfig);
    },
    onManualCreateOffer: async (callsign) => {
      unlockAudio();
      try {
        const tok = await netSession.createManualInviteToken({ callsign: callsign || 'Commander' });
        dialogs.setManualOfferToken?.(tok);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return tok;
      } catch (err) {
        hudRef?.showToast?.(err?.message || 'Failed to create manual invite', 4000);
        return '';
      }
    },
    onManualAcceptOffer: async (offerTok, callsign) => {
      unlockAudio();
      try {
        const ans = await netSession.acceptManualOfferToken(offerTok, callsign || 'Commander');
        dialogs.setManualAnswerToken?.(ans);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
        return ans;
      } catch (err) {
        hudRef?.showToast?.(err?.message || 'Invalid manual invite token', 4000);
        return '';
      }
    },
    onManualCompleteAnswer: async (answerTok) => {
      try {
        await netSession.completeManualAnswerToken(answerTok);
        dialogs.syncMultiplayerState?.(buildUiNetState());
        updateHudNetStatus();
      } catch (err) {
        hudRef?.showToast?.(err?.message || 'Failed to apply answer token', 4000);
      }
    },
    onFactionPreview: (faction) => {
      unlockAudio();
      music.previewFaction(faction);
    },
    onPauseChange: (paused) => {
      if (netSession.isOnline()) return;
      setPaused(paused);
    },
    onUiClick: () => audio.playClick(),
    onSettingsChange: (patch) => applySettings(patch),
    onTestSfx: () => {
      unlockAudio();
      audio.playTestPing();
    },
    onNextTrack: nextMusicTrack,
    onCycleSpeed: cycleSpeed,
    onResetSettings: () => applySettings({ ...DEFAULT_SETTINGS }),
    onTechAction: (kind, id) => {
      if (dialogsRef) dialogsRef._wasPausedBeforeModal = false;
      dialogsRef?.closeAll();
      setPaused(false);
      triggerProductionClick(kind, id);
    },
  });
  dialogsRef = dialogs;

  // Wire NetSession lifecycle & sync events
  matchmaker.onStateChange = () => {
    dialogs.syncMultiplayerState?.(buildUiNetState());
  };
  netSession.onLobbyState = (lobbyState) => {
    if (netSession.isGuest()) {
      clearStaleJoinTimer();
    } else if (netSession.isHost() && matchmaker.getState().isPublicMode) {
      matchmaker.syncRoom(computeMatchmakerLobbyMeta(lobbyState));
    }
    dialogs.syncMultiplayerState?.(buildUiNetState(lobbyState));
    updateHudNetStatus();
  };
  netSession.onStatusChange = () => {
    dialogs.syncMultiplayerState?.(buildUiNetState());
    updateHudNetStatus();
  };
  netSession.onChat = (msg) => {
    dialogs.appendMultiplayerChat?.(msg);
    hudRef?.appendChatMessage?.(msg);
  };
  netSession.onCommand = (teamIndex, cmd, payload) => {
    if (sim && netSession.isHost()) {
      sim.executeNetCommand?.(teamIndex, cmd, payload);
    }
  };
  netSession.onSnapshot = (snap) => {
    if (sim && netSession.isGuest()) {
      sim.applyNetSnapshot?.(snap);
      consumeSelectionSwaps();
    }
  };
  netSession.onPeerDisconnectedInGame = (slotIdx, peerName) => {
    if (sim && netSession.isHost()) {
      sim.enableAIForTeam?.(slotIdx, 'normal');
    }
    hudRef?.showToast?.(`${peerName || `Player ${slotIdx + 1}`} disconnected — AI took command`, 4500);
    updateHudNetStatus();
  };
  netSession.onHostDisconnected = (reason) => {
    hudRef?.showToast?.(`Host disconnected${reason ? ` (${reason})` : ''}`, 5000);
    updateHudNetStatus();
  };
  netSession.onError = (err) => {
    hudRef?.showToast?.(err?.message || String(err || 'P2P transport error'), 4000);
  };
  netSession.onMatchStart = ({ matchConfig, mapSeed, localTeam, role }) => {
    unlockAudio();
    bootSplash?.skipImmediate();
    dialogs._wasPausedBeforeModal = false;
    dialogs.closeAll();
    dialogs.hasActiveMatch = true;
    document.body?.classList?.remove('in-lobby');
    startSkirmish({
      ...(matchConfig || {}),
      seed: mapSeed ?? matchConfig?.procedural?.seed ?? matchConfig?.seed ?? 1337,
      localTeam: Number.isInteger(localTeam) ? localTeam : netSession.getLocalTeam(),
      isNetClient: role === 'guest',
      isMultiplayer: true,
      startPaused: false,
    });
    setPaused(false);
    updateHudNetStatus();
  };

  minimap = new MinimapController(minimapCanvas, {
    onPanCamera: (wx, wz) => camera.jumpTo(wx, wz),
    onIssueMove: (wx, wz, queue = false) => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const selectedUnits = sim.units.filter(
        (u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id)
      );
      if (selectedUnits.length > 0) {
        const unitIds = selectedUnits.map((u) => u.id);
        if (!dispatchCommand('move', { unitIds, x: wx, z: wz, attackMove: false, queue })) {
          sim.issueMove(unitIds, wx, wz, { attackMove: false, queue });
        }
        uiState.orderMarkers.push({
          wx,
          wy: sim.map?.getHeightAtWorld?.(wx, wz) ?? 0.2,
          wz,
          kind: queue ? 'patrol' : 'move',
          bornAt: performance.now() * 0.001,
        });
        audio.playClick();
      }
    },
  });

  hud = new HUDController(overlayCanvas, {
    onUiClick: () => audio.playClick(),
    onSendChat: (text, scope) => {
      if (netSession.isOnline()) {
        netSession.sendChat(text, scope);
      } else {
        hud.appendChatMessage({
          senderName: 'Commander',
          senderTeam: getLocalTeam(),
          text,
          scope,
          time: Date.now(),
        });
      }
    },
    onJumpHome: jumpToHomeYard,
    onJumpToAlert: jumpToAlert,
    onJumpToHarvester: jumpToHarvester,
    onSelectAllArmy: selectAllArmy,
    onOpenTechTree: openTechTree,
    onOpenSettings: openSettingsModal,
    onActivatePower: activatePower,
    onCallDropBunker: () => {
      if (!sim) return;
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'dropBunker' ? 'normal' : 'dropBunker';
      audio.playClick();
    },
    onCallSkyDrop: () => {
      if (!sim) return;
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'skyDrop' ? 'normal' : 'skyDrop';
      audio.playClick();
    },
    onDropCore: (unitIds) => {
      if (!sim) return;
      dispatchCommand('dropRelic', { unitIds });
      audio.playClick();
    },
    onEjectGarrison: (strongpointId) => {
      if (!sim) return;
      dispatchCommand('ungarrison', { strongpointId });
      audio.playClick();
    },
    onHackBridge: (sapperId, bridgeId) => {
      if (!sim || !sapperId) return;
      dispatchCommand('hackBridge', { unitIds: [sapperId], bridgeId });
      audio.playClick();
    },
    onInfiltrateLab: (sapperId, buildingId) => {
      if (!sim || !sapperId || !buildingId) return;
      dispatchCommand('attackTarget', { unitIds: [sapperId], targetId: buildingId });
      audio.playClick();
    },
    onJumpToTarget: (pos) => {
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
      camera.jumpTo?.(pos.x, pos.z);
    },
    onCycleSpeed: cycleSpeed,
    onTogglePause: () => {
      if (netSession.isOnline()) {
        hud.showToast('Pause disabled during live P2P match', 2200);
        return;
      }
      togglePause();
    },
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onNextTrack: nextMusicTrack,
    musicCatalog: music.getCatalog(),
    onSelectTrack: (trackId) => {
      unlockAudio();
      music.playTrack(trackId, { manual: true });
      audio.playClick();
    },
    onSetMusicManualMode: (manual) => {
      unlockAudio();
      music.setManualMode(manual);
      audio.playClick();
    },
    onOpenHelp: () => dialogs.openHelp({ currentlyPaused: uiState.paused }),
    onOpenMenu: () => dialogs.openSkirmish({ isPauseMenu: true, currentlyPaused: uiState.paused, settings }),
    onToggleRepairMode: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'repair' ? 'normal' : 'repair';
      audio.playClick();
    },
    onToggleSellMode: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'sell' ? 'normal' : 'sell';
      audio.playClick();
    },
    onCancelActiveQueue: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      if (uiState.placement.active) {
        const placingType = uiState.placement.type;
        uiState.placement.active = false;
        uiState.placement.type = null;
        if (sim.teams?.[localTeam]?.readyBuilding === placingType) {
          if (!dispatchCommand('cancelBuild', { index: 0 })) {
            sim.cancelProduction(localTeam, 'building', 0);
          }
        }
        audio.playClick();
        return;
      }
      if (hud.activeTab === 'research') {
        if (!dispatchCommand('research', { cancel: true, index: 0 })) {
          if (typeof sim.cancelResearch === 'function') {
            if (sim.cancelResearch(localTeam, 0)) audio.playClick();
          } else if (sim.cancelProduction(localTeam, 'research', 0)) {
            audio.playClick();
          }
        } else {
          audio.playClick();
        }
        return;
      }
      const cat = hud.activeTab === 'structures' ? 'building' : hud.activeTab === 'droids' ? 'droid' : 'vehicle';
      if (cat === 'building') {
        const unfinished = (sim.buildings || []).filter(
          (b) =>
            b &&
            !b.dead &&
            b.hp > 0 &&
            b.team === localTeam &&
            b.buildProgress !== undefined &&
            b.buildProgress < 1.0 &&
            uiState.selectedIds.includes(b.id)
        );
        if (unfinished.length > 0) {
          for (const b of unfinished) {
            if (!dispatchCommand('sellBuilding', { buildingId: b.id })) {
              sim.cancelConstruction?.(localTeam, b.id);
            }
          }
          const cancelled = new Set(unfinished.map((b) => b.id));
          uiState.selectedIds = uiState.selectedIds.filter((id) => !cancelled.has(id));
          audio.playClick();
          return;
        }
        if (dispatchCommand('cancelBuild', { index: 0 }) || sim.cancelProduction(localTeam, 'building', 0)) {
          audio.playClick();
        }
      } else if (
        dispatchCommand('cancelTrain', { category: cat, index: 0 }) ||
        sim.cancelProduction(localTeam, cat, 0)
      ) {
        audio.playClick();
      }
    },
    onCancelConstruction: (buildingIds = []) => {
      if (!sim || !Array.isArray(buildingIds) || buildingIds.length === 0) return;
      const localTeam = getLocalTeam();
      let any = false;
      const cancelled = new Set();
      for (const buildingId of buildingIds) {
        const b = (sim.buildings || []).find(
          (item) =>
            item &&
            !item.dead &&
            item.hp > 0 &&
            item.id === buildingId &&
            item.team === localTeam &&
            item.buildProgress !== undefined &&
            item.buildProgress < 1.0
        );
        if (!b) continue;
        if (!dispatchCommand('sellBuilding', { buildingId })) {
          sim.cancelConstruction?.(localTeam, buildingId);
        }
        cancelled.add(buildingId);
        any = true;
      }
      if (any) {
        uiState.selectedIds = uiState.selectedIds.filter((id) => !cancelled.has(id));
        audio.playClick();
      }
    },
    onProductionClick: (kind, type, event) => triggerProductionClick(kind, type, event),
    onProductionRightClick: (kind, type) => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const team = sim.teams[localTeam];
      if (!team) return;
      if (kind === 'research') {
        const rq = team.queues?.research || team.researchQueue || [];
        for (let i = rq.length - 1; i >= 0; i--) {
          if ((rq[i].type || rq[i].id || rq[i]) === type) {
            if (!dispatchCommand('research', { cancel: true, index: i })) {
              if (typeof sim.cancelResearch === 'function') sim.cancelResearch(localTeam, i);
              else sim.cancelProduction(localTeam, 'research', i);
            }
            audio.playClick();
            break;
          }
        }
        return;
      }
      const cat = kind === 'building' ? 'building' : UNITS[type]?.category || 'droid';
      if (cat === 'building' && team.readyBuilding === type) {
        uiState.placement.active = false;
        uiState.placement.type = null;
        if (!dispatchCommand('cancelBuild', { index: 0 })) {
          sim.cancelProduction(localTeam, 'building', 0);
        }
        audio.playClick();
        return;
      }
      const q = team.queues[cat] || [];
      for (let i = q.length - 1; i >= 0; i--) {
        if (q[i].type === type) {
          if (cat === 'building') {
            if (!dispatchCommand('cancelBuild', { index: i })) sim.cancelProduction(localTeam, 'building', i);
          } else if (!dispatchCommand('cancelTrain', { category: cat, index: i })) {
            sim.cancelProduction(localTeam, cat, i);
          }
          audio.playClick();
          break;
        }
      }
    },
    onCommandAttackMove: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'attackMove' ? 'normal' : 'attackMove';
      audio.playClick();
    },
    onCommandPatrol: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'patrol' ? 'normal' : 'patrol';
      audio.playClick();
    },
    onCommandStop: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const ids = sim.units
        .filter((u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id))
        .map((u) => u.id);
      if (ids.length > 0) {
        if (!dispatchCommand('stop', { unitIds: ids })) {
          sim.issueStop(ids);
        }
        audio.playClick();
      }
    },
    onCommandStance: (stance) => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const units = sim.units.filter(
        (u) =>
          u && u.hp > 0 && u.team === localTeam && Boolean(UNITS[u.type]?.weapon) && uiState.selectedIds.includes(u.id)
      );
      if (units.length === 0) return;
      const ids = units.map((u) => u.id);
      if (!dispatchCommand('setStance', { unitIds: ids, stance })) {
        if (typeof sim.setUnitStance === 'function') {
          sim.setUnitStance(ids, stance);
        } else if (typeof sim.setStance === 'function') {
          sim.setStance(ids, stance);
        } else {
          for (const u of units) u.stance = stance;
        }
      }
      audio.playClick();
    },
    onCommandReturnCargo: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const harvIds = sim.units
        .filter(
          (u) => u && u.hp > 0 && u.team === localTeam && u.type === 'harvester' && uiState.selectedIds.includes(u.id)
        )
        .map((u) => u.id);
      if (harvIds.length > 0) {
        if (!dispatchCommand('harvest', { unitIds: harvIds, returnCargo: true })) {
          sim.issueReturnCargo(harvIds);
        }
        audio.playClick();
      }
    },
    onCommandRallyMode: () => {
      uiState.placement.active = false;
      uiState.mode = uiState.mode === 'rally' ? 'normal' : 'rally';
      audio.playClick();
    },
    onCommandPowerToggle: () => {
      if (!sim) return;
      const localTeam = getLocalTeam();
      const bIds = sim.buildings
        .filter((b) => b && b.hp > 0 && b.team === localTeam && uiState.selectedIds.includes(b.id))
        .map((b) => b.id);
      if (bIds.length === 0) return;
      for (const bId of bIds) {
        if (typeof sim.toggleBuildingPower === 'function') {
          sim.toggleBuildingPower(localTeam, bId);
        } else {
          const b = sim.buildings.find((item) => item.id === bId);
          if (b) b.powerDisabled = !b.powerDisabled;
        }
      }
      if (typeof sim.toggleBuildingPower !== 'function') {
        sim.recalculateEconomy?.();
      }
      audio.playClick();
    },
    onPackYard: handlePackYard,
    onDeployMcv: handleDeployMcv,
    onSurrender: handleSurrender,
    onLensChange: (lens) => minimap?.setLens?.(lens),
    onTradeMarket: (action, amount) => {
      if (!sim) return;
      if (dispatchCommand('tradeMarket', { action, amount })) {
        audio.playExpansionSfx?.('market_trade', { faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onActivateDirective: (edictId) => {
      if (!sim) return;
      if (dispatchCommand('setDirective', { edictId })) {
        audio.playExpansionSfx?.('edict_activate', { faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onChooseDoctrine: (doctrineId) => {
      if (!sim) return;
      if (dispatchCommand('chooseDoctrine', { doctrineId })) {
        audio.playExpansionSfx?.('edict_activate', { faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onSelectGroup: (num) => {
      if (!sim) return;
      inputRef?._recallGroup?.(sim, num);
    },
    onSetDiplomacy: (targetTeam, stance) => {
      if (!sim) return;
      dispatchCommand('setDiplomacy', { targetTeam, stance });
    },
    onPostBounty: (targetTeam, amount) => {
      if (!sim) return;
      dispatchCommand('postBounty', { targetTeam, amount });
    },
    onSpringSleeper: (ids) => {
      if (!sim) return;
      const list = Array.isArray(ids) ? ids : [ids];
      for (const buildingId of list) {
        if (dispatchCommand('springSleeper', { buildingId })) {
          const b = sim.buildings.find((item) => item && item.id === buildingId);
          audio.playExpansionSfx?.('sleeper_spring', {
            wx: b?.x,
            wz: b?.z,
            faction: sim.teams?.[getLocalTeam()]?.faction,
          });
        }
      }
    },
    onTriggerLockdown: (buildingId) => {
      if (!sim) return;
      if (dispatchCommand('triggerLockdown', { buildingId })) {
        const b = sim.buildings.find((item) => item && item.id === buildingId);
        audio.playExpansionSfx?.('aegis_shield', { wx: b?.x, wz: b?.z, faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onAdvanceWonder: (buildingId) => {
      if (!sim) return;
      if (dispatchCommand('advanceWonder', { buildingId })) {
        const b = sim.buildings.find((item) => item && item.id === buildingId);
        audio.playExpansionSfx?.('wonder_stage', { wx: b?.x, wz: b?.z, faction: sim.teams?.[getLocalTeam()]?.faction });
      }
    },
    onSabotageFactory: (sapperId, buildingId) => {
      if (!sim || !sapperId || !buildingId) return;
      dispatchCommand('sabotageFactory', { unitIds: [sapperId], buildingId });
    },
    onUpgradeYard: (buildingId) => {
      if (!sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('upgradeYard', { buildingId })) {
        audio.playClick();
        return true;
      }
      const ok = sim.upgradeYard?.(localTeam, buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
    onCancelYardUpgrade: (buildingId) => {
      if (!sim || buildingId == null) return false;
      const localTeam = getLocalTeam();
      if (dispatchCommand('cancelYardUpgrade', { buildingId })) {
        audio.playClick();
        return true;
      }
      const ok = sim.cancelYardUpgrade?.(localTeam, buildingId);
      if (ok !== false) audio.playClick();
      return ok;
    },
  });
  hudRef = hud;

  const dispatchInputCommand = (cmd, payload = {}) => {
    if (cmd === 'move' && !payload.attackMove && !payload.queue && sim) {
      const unitIds = Array.isArray(payload.unitIds) ? payload.unitIds : [];
      const wx = payload.wx ?? payload.x;
      const wz = payload.wz ?? payload.z;
      if (unitIds.length > 0 && Number.isFinite(wx) && Number.isFinite(wz)) {
        const localTeam = getLocalTeam();
        const salvagerIds = [];
        const otherIds = [];
        for (const id of unitIds) {
          const u = sim.units?.find((item) => item && !item.dead && item.hp > 0 && item.id === id);
          if (u && (u.type === 'salvager' || UNITS[u.type]?.isSalvager)) {
            salvagerIds.push(id);
          } else {
            otherIds.push(id);
          }
        }
        if (salvagerIds.length > 0) {
          const scrapField = (sim.scrapFields || []).find(
            (sf) => sf && (sf.amount ?? 0) > 0 && Math.hypot(sf.x - wx, sf.z - wz) <= (sf.radius || 2.8) + 1.5
          );
          if (scrapField) {
            const salvagePayload = {
              unitIds: salvagerIds,
              scrapFieldId: scrapField.id,
              x: scrapField.x,
              z: scrapField.z,
            };
            if (!dispatchCommand('salvage', salvagePayload)) {
              if (typeof sim.executeNetCommand === 'function') {
                sim.executeNetCommand(localTeam, 'salvage', salvagePayload);
              } else {
                sim.issueSalvage?.(salvagerIds, salvagePayload);
              }
            }
            if (otherIds.length > 0 && !dispatchCommand('move', { ...payload, unitIds: otherIds })) {
              sim.issueMove?.(otherIds, wx, wz, { attackMove: false, queue: false });
            }
            return true;
          }

          const dropBuilding = (sim.buildings || []).find(
            (b) =>
              b &&
              !b.dead &&
              b.hp > 0 &&
              b.team === localTeam &&
              (b.type === 'smelter' || b.type === 'yard') &&
              Math.hypot(b.x - wx, b.z - wz) <= Math.max(b.w || 3, b.h || 3) * TILE_SIZE * 0.65
          );
          if (dropBuilding) {
            const dropPayload = { unitIds: salvagerIds, returnCargo: true, buildingId: dropBuilding.id };
            if (!dispatchCommand('salvage', dropPayload)) {
              if (typeof sim.executeNetCommand === 'function') {
                sim.executeNetCommand(localTeam, 'salvage', dropPayload);
              } else {
                sim.issueSalvage?.(salvagerIds, dropPayload);
              }
            }
            if (otherIds.length > 0 && !dispatchCommand('move', { ...payload, unitIds: otherIds })) {
              sim.issueMove?.(otherIds, wx, wz, { attackMove: false, queue: false });
            }
            return true;
          }
        }
      }
    }
    return dispatchCommand(cmd, payload);
  };

  input = new InputController(gameCanvas, {
    camera,
    getSim: () => sim,
    uiState,
    audio,
    dispatchCommand: dispatchInputCommand,
    onPackOrDeploy: handlePackOrDeploy,
    onUiNotify: (msg) => hud.showToast?.(msg, 2600),
    isModalOpen: () => dialogs.isAnyModalOpen(),
    onToggleChat: () => {
      if (netSession.isOnline()) hud.toggleChatInput();
    },
    onTogglePause: () => {
      if (!netSession.isOnline()) togglePause();
    },
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onNextTrack: nextMusicTrack,
    musicCatalog: music.getCatalog(),
    onSelectTrack: (trackId) => {
      unlockAudio();
      music.playTrack(trackId, { manual: true });
      audio.playClick();
    },
    onSetMusicManualMode: (manual) => {
      unlockAudio();
      music.setManualMode(manual);
      audio.playClick();
    },
    onOpenHelp: () => dialogs.openHelp({ currentlyPaused: uiState.paused }),
    onOpenTechTree: openTechTree,
    onOpenSettings: openSettingsModal,
    onJumpToAlert: jumpToAlert,
    onJumpToHarvester: jumpToHarvester,
    onSelectAllArmy: selectAllArmy,
    onActivatePower: activatePower,
    onModeChange: () => {},
  });
  inputRef = input;
  applySettings();

  // Resize WebGL canvas cleanly based on Graphics Quality DPR
  const syncCanvasSize = () => {
    if (gameCanvas.clientWidth < 2 || gameCanvas.clientHeight < 2) return;
    const baseDpr = window.devicePixelRatio || 1;
    const dpr =
      settings.quality === 'low'
        ? 0.75
        : settings.quality === 'medium'
          ? Math.min(baseDpr, 1.0)
          : Math.min(baseDpr, 2.0);
    const w = Math.max(1, gameCanvas.clientWidth);
    const h = Math.max(1, gameCanvas.clientHeight);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (gameCanvas.width !== pw || gameCanvas.height !== ph) {
      gameCanvas.width = pw;
      gameCanvas.height = ph;
      renderer.resize(pw, ph);
    }
    camera.setAspect(w, h);
  };
  window.addEventListener('resize', syncCanvasSize);

  const syncLobbyChrome = () => {
    const inLobby = Boolean(dialogs.skirmishDialog?.open || !dialogs.hasActiveMatch);
    document.body?.classList?.toggle('in-lobby', inLobby);
  };
  if (dialogs.skirmishDialog && typeof MutationObserver !== 'undefined') {
    new MutationObserver(syncLobbyChrome).observe(dialogs.skirmishDialog, {
      attributes: true,
      attributeFilter: ['open'],
    });
  }

  let externalMatchStarted = false;
  let loopStarted = false;

  // Browser navigation guard & lifecycle auto-save hooks
  window.addEventListener('beforeunload', (e) => {
    const matchRunning = Boolean(sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch);
    if (!matchRunning) return;
    saveAutosave();
    if (!dialogs.isOpen?.()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.addEventListener('pagehide', () => {
    if (sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch) {
      saveAutosave();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch) {
      saveAutosave();
    }
  });
  window.addEventListener('popstate', () => {
    const matchActive = Boolean(
      sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch && !dialogs.isOpen?.()
    );
    if (matchActive || historyGuardPushed) {
      if (sim && !sim.gameOver && sim.winner == null && dialogs.hasActiveMatch) {
        saveAutosave();
        pushMatchHistoryGuard();
        hud.showToast('Navigation blocked during match — press ESC to open Menu', 3600);
      }
    }
  });

  // Audio cue observer per frame
  const ANNOUNCE_TOASTS = {
    enemy_detected: '⚠ ENEMY DETECTED — [B] JUMP',
    under_attack: '⚠ BASE UNDER ATTACK — [B] JUMP',
    unit_under_attack: '⚠ UNIT UNDER ATTACK — [B] JUMP',
    low_power: '⚡ LOW POWER',
    silos_full: '◈ SILOS NEEDED',
    construction_complete: '✓ CONSTRUCTION COMPLETE',
    unit_ready: '✓ UNIT READY',
    research_complete: '✦ RESEARCH COMPLETE',
    superweapon_ready: '✦ SUPERWEAPON READY — [B] JUMP',
    insufficient_funds: '$ INSUFFICIENT FUNDS',
    relic_detected: '◆ SINGULARITY CORE DETECTED',
    relic_picked_up: '◆ SINGULARITY CORE RECOVERED',
    relic_dropped: '◆ SINGULARITY CORE DROPPED',
    relic_secured: '◆ SINGULARITY CORE SOCKETED',
    enemy_relic: '⚠ ENEMY SEIZED SINGULARITY CORE',
    enemy_relic_socketed: '⚠ ENEMY SOCKETED SINGULARITY CORE',
    relic_stolen: '◆ SINGULARITY CORE STOLEN',
    relay_captured: '✦ SALVAGE RELAY CAPTURED',
    harvester_under_attack: '⚠ HARVESTER UNDER ATTACK — [B] JUMP',
    cache_recovered: '◈ SUPPLY CACHE RECOVERED',
    tech_captured: '⚡ NEUTRAL TECH LANDMARK ONLINE',
    orbital_warning: '☄ ORBITAL DERELICT RE-ENTRY WARNING',
    ion_storm: '⚡ VITRIX ION STORM INBOUND',
    bridge_destroyed: '✕ TRANSIT BRIDGE COLLAPSED',
    path_blocked: '⚠ HARVESTER / SALVAGER PATH BLOCKED — CLEAR OBSTRUCTION OR BUILD A GATE — [B] JUMP',
  };

  const dispatchAudioCues = () => {
    if (!sim) return;
    const localTeam = getLocalTeam();
    const localFaction = sim.teams?.[localTeam]?.faction || 'ironbloom';
    let handledBuildComplete = false;
    let handledAlert = false;

    // 1. Drain structured faction-tagged audio & announcer event bus (sim.drainAudioEvents)
    const drained = typeof sim.drainAudioEvents === 'function' ? sim.drainAudioEvents() : null;
    if (Array.isArray(drained) && drained.length > 0) {
      for (let i = 0; i < drained.length; i++) {
        const ev = drained[i];
        if (!ev) continue;
        const fac = ev.faction || localFaction;
        const wx = ev.wx ?? ev.x;
        const wz = ev.wz ?? ev.z;
        switch (ev.kind) {
          case 'announce': {
            if (ev.cue === 'path_blocked') {
              audio.playAlert?.(fac);
            } else if (ev.cue) {
              audio.playAnnouncement?.(ev.cue, fac);
            }
            if (ev.pingKind) {
              audio.playRadarPing?.(ev.pingKind, fac);
              handledAlert = true;
            }
            const toastMsg = ANNOUNCE_TOASTS[ev.cue] || ev.label || null;
            if (toastMsg) {
              hud.showToast?.(toastMsg, ev.pingKind ? 4200 : 2800);
            }
            if (ev.cue === 'under_attack' || ev.cue === 'unit_under_attack') {
              music.notifyCombat(3.5, true);
              handledAlert = true;
            } else if (ev.cue === 'construction_complete') {
              handledBuildComplete = true;
            }
            break;
          }
          case 'weapon':
            audio.playWeapon?.(ev.weaponType || ev.projectile || 'tracer', wx, wz, fac);
            music.notifyCombat(ev.weaponType === 'rail' ? 1.2 : 0.45, false);
            break;
          case 'explosion': {
            const big = Boolean(
              ev.big ||
              ev.size === 'large' ||
              ev.size === 'massive' ||
              ev.blastKind === 'heavy_armor' ||
              ev.blastKind === 'fuel_thermobaric'
            );
            audio.playExplosion?.(ev.blastKind || ev.size || big, wx, wz, fac);
            music.notifyCombat(big ? 3.2 : 1.4, big);
            break;
          }
          case 'build_start':
            audio.playBuildStart?.(fac, wx, wz);
            break;
          case 'build_complete':
            audio.playBuildComplete?.(fac, wx, wz);
            handledBuildComplete = true;
            break;
          case 'unit_ready':
            audio.playUnitReady?.(fac, wx, wz);
            break;
          case 'research_complete':
            audio.playResearchComplete?.(fac);
            break;
          case 'drone_launch':
            audio.playDroneLaunch?.(fac, wx, wz);
            music.notifyCombat(0.7, false);
            break;
          case 'drone_return':
            audio.playDroneReturn?.(fac, wx, wz);
            break;
          case 'building_collapse':
            audio.playBuildingCollapse?.(wx, wz, fac);
            music.notifyCombat(3.6, true);
            break;
          case 'crater_impact':
            audio.playCraterImpact?.(wx, wz, ev.size ?? 1.0, fac);
            music.notifyCombat(2.4, true);
            break;
          case 'power':
            audio.playPower?.(ev.cue || ev.powerId, wx, wz, fac);
            music.notifyCombat(3.5, true);
            break;
          case 'radar_ping':
            audio.playRadarPing?.(ev.pingKind || 'enemy', fac);
            handledAlert = true;
            break;
          case 'orbital_reentry':
          case 'orbital_impact':
          case 'wreckage_fire':
          case 'relic_pickup':
          case 'relic_alert':
          case 'relic_dropped':
          case 'relic_stolen':
          case 'sacred_pulse':
          case 'wall_upgrade':
          case 'repair_weld':
          case 'shield_break':
          case 'relay_capture':
          case 'cache_pickup':
          case 'crate_alarm':
          case 'ion_thunder':
          case 'maglev_horn':
          case 'bridge_collapse':
          case 'bridge_holo':
            audio.playExpansionSfx?.(ev.kind, { wx, wz, faction: fac });
            if (ev.kind === 'orbital_impact' || ev.kind === 'ion_thunder' || ev.kind === 'relic_alert') {
              music.notifyCombat(3.5, true);
            }
            break;
          case 'sleeper_spring':
          case 'aegis_shield':
          case 'geotap_vent':
          case 'cryo_hiss':
          case 'market_trade':
          case 'edict_activate':
          case 'wonder_stage':
          case 'tow_hook':
            audio.playExpansionSfx?.(ev.kind, { wx, wz, faction: fac });
            break;
          case 'geovent_eruption':
            audio.playExpansionSfx?.('geotap_vent', { wx, wz, faction: fac });
            music.notifyCombat(1.5);
            break;
          case 'cryo_boil':
            audio.playExpansionSfx?.('cryo_hiss', { wx, wz, faction: fac });
            break;
          case 'directive_activated':
          case 'doctrine_chosen':
            audio.playExpansionSfx?.('edict_activate', { wx, wz, faction: fac });
            break;
          case 'building_lockdown':
            audio.playExpansionSfx?.('aegis_shield', { wx, wz, faction: fac });
            break;
          case 'transformer_emp':
            audio.playEmpShockwave?.(true, wx, wz, fac);
            music.notifyCombat(2.2, true);
            break;
          case 'factory_sabotaged':
          case 'diplomacy_changed':
          case 'bounty_posted':
          case 'bounty_claimed':
            audio.playAlert?.(fac);
            break;
          default:
            break;
        }
      }
    }

    // 2. Legacy sim.audioEvents stream (skipped for weapon/explosion/build if already drained above)
    const hasEventBus = typeof sim.drainAudioEvents === 'function';
    if (Array.isArray(sim.audioEvents)) {
      for (let i = 0; i < sim.audioEvents.length; i++) {
        const ev = sim.audioEvents[i];
        if (!ev) continue;
        const seq = ev.seq ?? i + 1;
        if (seq <= lastAudioSeq) continue;
        lastAudioSeq = seq;
        if (
          hasEventBus &&
          (ev.type === 'explosion' ||
            ev.type === 'shot' ||
            ev.type === 'muzzle' ||
            ev.type === 'build_complete' ||
            ev.type === 'buildComplete' ||
            ev.type === 'buildStart' ||
            ev.type === 'research_complete')
        ) {
          continue;
        }

        switch (ev.type) {
          case 'explosion': {
            const big = Boolean(ev.big || (ev.radius || 0) >= 2.5);
            audio.playExplosion(big, ev.x, ev.z, ev.faction || localFaction);
            music.notifyCombat(big ? 3.2 : 1.4, big);
            break;
          }
          case 'voltaic':
          case 'voltaic_burst':
          case 'crystalDetonate':
          case 'catalyst':
          case 'catalyst_strike':
            audio.playCrystalDetonate(ev.x, ev.z);
            music.notifyCombat(4.5, true);
            break;
          case 'shot':
          case 'muzzle':
            audio.playShot(ev.projectile || ev.kind || 'tracer', ev.x, ev.z);
            music.notifyCombat(0.45, false);
            break;
          case 'prism':
          case 'beam':
            audio.playShot('prism', ev.x, ev.z);
            music.notifyCombat(0.45, false);
            break;
          case 'rail':
            audio.playShot('rail', ev.x, ev.z);
            music.notifyCombat(1.2, false);
            break;
          case 'swarm':
            audio.playShot('swarm', ev.x, ev.z);
            music.notifyCombat(0.7, false);
            break;
          case 'emp_shockwave':
          case 'emp_pulse':
            audio.playEmpShockwave(Boolean(ev.big), ev.x, ev.z);
            music.notifyCombat(ev.big ? 3.5 : 1.5, Boolean(ev.big));
            break;
          case 'harvest':
          case 'harvest_spark':
            if (ev.team == null || ev.team === localTeam) audio.playHarvestCrunch(ev.x, ev.z);
            break;
          case 'unload':
            if (ev.team == null || ev.team === localTeam) audio.playUnload(ev.x, ev.z);
            break;
          case 'build_complete':
          case 'buildComplete':
            if (ev.team == null || ev.team === localTeam) {
              audio.playBuildComplete(localFaction);
              handledBuildComplete = true;
            }
            break;
          case 'research_complete':
            if (ev.team == null || ev.team === localTeam) {
              audio.playResearchComplete(localFaction);
            }
            break;
          case 'capture':
          case 'promote':
            if (ev.team == null || ev.team === localTeam) {
              audio.playPromote();
            }
            break;
          case 'recon':
          case 'recon_sweep':
            if (ev.team == null || ev.team === localTeam) audio.playReconSweep();
            break;
          case 'buildStart':
            if (ev.team == null || ev.team === localTeam) audio.playBuildStart(localFaction);
            break;
          case 'attack_alert':
          case 'alert':
            if (ev.team == null || ev.team === localTeam) {
              audio.playAlert();
              music.notifyCombat(3.5, true);
              handledAlert = true;
            }
            break;
          case 'click':
            audio.playClick();
            break;
          default:
            break;
        }
      }
    }

    const team = sim.teams[localTeam];
    if (!handledBuildComplete && team && team.readyBuilding && team.readyBuilding !== lastReadyBuilding) {
      audio.playBuildComplete();
    }
    lastReadyBuilding = team ? team.readyBuilding : null;

    if (!handledAlert && sim.alerts && sim.alerts.length > 0) {
      const latest = sim.alerts[sim.alerts.length - 1];
      if (latest.time > lastAlertTime) {
        lastAlertTime = latest.time;
        audio.playAlert();
        if (latest.type === 'attack' || latest.kind === 'attack') {
          music.notifyCombat(3.5, true);
        }
      }
    }

    if ((sim.projectiles?.length || 0) >= 4) {
      music.notifyCombat(0.35, false);
    }
  };

  // Expose QA & Inspection API on window.__POSTFLESH__
  window.__POSTFLESH__ = {
    getMetrics: () => ({
      ...metrics,
      ...(typeof renderer.getStats === 'function' ? renderer.getStats() : {}),
    }),
    getMusicState: () => music.getState(),
    triggerBattleMusic: () => {
      unlockAudio();
      music.notifyCombat(8, true);
    },
    nextMusicTrack: () => {
      unlockAudio();
      music.nextTrack();
    },
    getStateSummary: () => {
      if (!sim) return null;
      const localTeam = getLocalTeam();
      const t0 = sim.teams[localTeam] || sim.teams[0];
      const t1 = sim.teams[localTeam === 0 ? 1 : 0] || t0;
      return {
        tick: sim.tick,
        time: sim.time,
        paused: uiState.paused,
        localTeam,
        isNetClient: Boolean(sim.isNetClient),
        map: sim.map?.id,
        mapSeed: sim.map?.seed,
        gameOver: sim.gameOver,
        winner: sim.winner,
        player: {
          team: localTeam,
          faction: t0.faction,
          allianceTeam: t0.allianceTeam,
          colorIndex: t0.colorIndex,
          credits: Math.floor(t0.credits),
          alloy: Math.floor(t0.alloy ?? 0),
          alloyIncome: Number((t0.alloyIncome ?? 0).toFixed(2)),
          storageCap: t0.storageCap,
          powerProduced: t0.powerProduced,
          powerConsumed: t0.powerConsumed,
          lowPower: t0.lowPower,
          readyBuilding: t0.readyBuilding,
          buildings: sim.buildings.filter((b) => b.team === localTeam && b.hp > 0).length,
          units: sim.units.filter((u) => u.team === localTeam && u.hp > 0).length,
        },
        ai: {
          faction: t1.faction,
          allianceTeam: t1.allianceTeam,
          colorIndex: t1.colorIndex,
          credits: Math.floor(t1.credits),
          alloy: Math.floor(t1.alloy ?? 0),
          buildings: sim.buildings.filter((b) => b.team === t1.id && b.hp > 0).length,
          units: sim.units.filter((u) => u.team === t1.id && u.hp > 0).length,
        },
        teams: (sim.teams || []).map((t) => ({
          id: t.id,
          faction: t.faction,
          allianceTeam: t.allianceTeam,
          colorIndex: t.colorIndex,
          difficulty: t.difficulty,
          isHuman: Boolean(t.isHuman),
          defeated: Boolean(t.defeated),
          credits: Math.floor(t.credits ?? 0),
          alloy: Math.floor(t.alloy ?? 0),
          buildings: sim.buildings.filter((b) => b.team === t.id && b.hp > 0).length,
          units: sim.units.filter((u) => u.team === t.id && u.hp > 0).length,
        })),
        orbitalSat: sim.orbitalSat ? { ...sim.orbitalSat } : null,
        selectedIds: [...uiState.selectedIds],
      };
    },
    getSim: () => sim,
    getSettings: () => ({ ...settings }),
    applySettings,
    setWeather: (type, opts = {}) => sim?.setWeather?.(type, opts) ?? false,
    setTimeOfDay: (t) => sim?.setTimeOfDay?.(t) ?? false,
    setDayNightEnabled: (v) => {
      applySettings({ dayNightEnabled: Boolean(v) });
      return Boolean(v);
    },
    setWeatherEnabled: (v) => {
      applySettings({ weatherEnabled: Boolean(v) });
      return Boolean(v);
    },
    openSettings: openSettingsModal,
    jumpCamera: (wx, wz) => camera.jumpTo(wx, wz, true),
    pauseForViewport: () => {
      if (sim && !uiState.paused) setPaused(true);
    },
    saveAutosave,
    getAutosaveSummary,
    resumeAutosave,
    clearAutosave,
    netSession,
    getNetStatus: () => buildUiNetState(),
    hostP2P: async (name = 'Commander', lobbyOpts = {}) => {
      const code = await netSession.host(name, lobbyOpts);
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      return code;
    },
    joinP2P: async (code, name = 'Commander') => {
      const res = await netSession.join(code, name);
      dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      return res;
    },
    launchP2P: (matchConfig) => netSession.launchMatch(matchConfig),
    sendP2PChat: (text, scope = 'all') => netSession.sendChat(text, scope),
    selectBuilding: (buildingId) => {
      if (!sim || buildingId == null) return false;
      const b = (sim.buildings || []).find((item) => item && !item.dead && item.hp > 0 && item.id === buildingId);
      if (!b) return false;
      uiState.selectedMapObject = null;
      uiState.selectedIds = [b.id];
      return true;
    },
    startSkirmish: (opts = {}) => {
      externalMatchStarted = true;
      bootSplash?.skipImmediate();
      dialogs._wasPausedBeforeModal = false;
      dialogs.closeAll();
      dialogs.hasActiveMatch = true;
      document.body?.classList?.remove('in-lobby');
      startSkirmish({ ...opts, startPaused: false });
      setPaused(false);
      syncCanvasSize();
      ensureFrameLoop();
    },
  };

  // Main Animation & Fixed-Timestep Loop
  let prevTime = performance.now();
  ensureFrameLoop = () => {
    if (loopStarted) return;
    loopStarted = true;
    prevTime = performance.now();
    requestAnimationFrame(frame);
  };
  function frame(now) {
    requestAnimationFrame(frame);

    const rawDt = Math.min((now - prevTime) * 0.001, 0.25);
    prevTime = now;

    if (rawDt > 0.0001) {
      const instFps = 1 / rawDt;
      metrics.fps = metrics.fps * 0.9 + instFps * 0.1;
    }

    syncCanvasSize();
    input.update(rawDt);
    camera.update(rawDt);
    audio.setListener(camera.targetX, camera.targetZ, camera.height, camera.yaw);
    music.update(rawDt);

    metrics.camX = camera.targetX;
    metrics.camZ = camera.targetZ;
    metrics.camH = camera.height;

    const simT0 = performance.now();
    if (sim && !uiState.paused && !sim.gameOver) {
      if (netSession.isGuest()) {
        sim.stepNetClient?.(rawDt);
        dispatchAudioCues();
      } else {
        accumulator += rawDt * (netSession.isOnline() ? 1 : uiState.simSpeed || 1);
        while (accumulator >= SIM_DT) {
          sim.step(SIM_DT);
          accumulator -= SIM_DT;
        }
        consumeSelectionSwaps();
        if (netSession.isHost()) {
          netSession.broadcastSnapshot(sim);
        }
        dispatchAudioCues();
        const catActive = Boolean(
          sim.disasters?.activeDisaster ||
          sim.relics?.relics?.some((r) => r && r.carrierId != null) ||
          sim.relics?.ascendance?.active ||
          sim.worldMechanics?.sacredVictory?.active
        );
        if (!music.manualMode && catActive !== lastCataclysmMusic && !uiState.paused && !dialogs.isOpen?.()) {
          lastCataclysmMusic = catActive;
          music.setContext({ mode: catActive ? 'cataclysm' : 'ambient' });
        }
        if (dialogs.hasActiveMatch && !netSession.isOnline()) {
          autosaveAccum += rawDt;
          if (autosaveAccum >= 10.0) {
            autosaveAccum = 0;
            saveAutosave();
          }
        }
      }
    }
    if (netSession.isOnline()) {
      mpStatusAccum += rawDt;
      if (mpStatusAccum >= 0.5) {
        mpStatusAccum = 0;
        updateHudNetStatus();
      }
    }
    metrics.simMs = performance.now() - simT0;

    if (sim && sim.gameOver && !endgameShown) {
      endgameShown = true;
      if (!netSession.isOnline()) clearAutosave();
      lastCataclysmMusic = false;
      music.setContext({ mode: 'ambient' });
      const localTeam = getLocalTeam();
      const st = sim.stats?.[localTeam] || sim.stats?.[0] || {};
      const playerTeamObj = sim.teams?.[localTeam];
      const isVictory =
        sim.winner === localTeam ||
        Boolean(sim.isAllyTeam?.(localTeam, sim.winner)) ||
        Boolean(playerTeamObj && !playerTeamObj.defeated && sim.winner === playerTeamObj.allianceTeam);
      const victoryReasonMap = {
        sacred_resonator: 'ALL 3 SACRED RESONATORS HELD TO ASCENDANCE',
        relic_ascendance: 'SINGULARITY CORE VAULT ASCENDANCE COMPLETE',
        wonder_ascendance: 'STAGE 3 WONDER ASCENDANCE COMPLETE',
      };
      dialogs.openEndgame({
        victory: isVictory,
        reason: victoryReasonMap[sim.victoryReason] || undefined,
        stats: {
          duration: sim.time,
          creditsHarvested: st.earned || st.harvested || 0,
          unitsTrained: st.unitsBuilt || 0,
          enemiesDestroyed: st.kills || 0,
          buildingsBuilt: st.buildingsBuilt || 0,
          unitsLost: st.unitsLost || 0,
        },
        teams: (sim.teams || []).map((t) => ({
          id: t.id,
          faction: t.faction,
          allianceTeam: t.allianceTeam,
          colorIndex: t.colorIndex,
          isHuman: Boolean(t.isHuman),
          defeated: Boolean(t.defeated),
          kills: sim.stats?.[t.id]?.kills || 0,
          unitsBuilt: sim.stats?.[t.id]?.unitsBuilt || 0,
        })),
      });
    }

    const renderT0 = performance.now();
    if (sim) {
      const timeSec = now * 0.001;
      // Sync render-friendly selection/radiation/rally aliases without mutating sim logic
      for (let i = 0; i < sim.units.length; i++) {
        const u = sim.units[i];
        u.irradiated = Boolean(u.takingRad);
      }
      for (let i = 0; i < sim.buildings.length; i++) {
        const b = sim.buildings[i];
        if (b.rallyPoint) {
          b.rallyX = b.rallyPoint.x;
          b.rallyZ = b.rallyPoint.z;
        }
      }

      const renderUiState = {
        ...uiState,
        selectedIds: new Set(uiState.selectedIds),
        placement: uiState.placement.active ? { ...uiState.placement } : null,
      };
      const alpha = uiState.paused ? 1 : clamp(accumulator / SIM_DT, 0, 1);

      renderer.render(sim, camera, renderUiState, timeSec, alpha);
      minimap.render(sim, camera, sim.time ?? timeSec);
      hud.update(sim, uiState, metrics, music.getState());
      hud.renderOverlay(sim, camera, uiState, timeSec);
    }
    metrics.renderMs = performance.now() - renderT0;
  }

  // Stage 4: Initialize background match & city glow map
  bootSplash.setStage(84, 'GENERATING SECTOR TERRAIN & CITY GLOW');
  await nextFrame();
  if (!externalMatchStarted) {
    startSkirmish({ ...currentMatchOpts, startPaused: true });
    syncCanvasSize();
    bootSplash.syncAudio(music.getState());
  }

  // Stage 5: Calibrate audio, autosave banner, start render loop & open Skirmish Lobby after boot crossfade
  bootSplash.setStage(96, 'CALIBRATING AUDIO & COMMAND LOBBY');
  const bootAutosave = getAutosaveSummary();
  dialogs.setAutosaveInfo?.(bootAutosave);
  ensureFrameLoop();
  await nextFrame();

  if (!externalMatchStarted) {
    document.body?.classList?.add('in-lobby');
  }
  await bootSplash.complete({ instant: Boolean(joinParam) || externalMatchStarted });
  if (!externalMatchStarted) {
    syncLobbyChrome();
    dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true, settings });
    if (joinParam) {
      dialogs.openMultiplayerJoin?.(joinParam);
    }
  }
}

const MOBILE_GATE_QUERY = '(max-width: 960px), (pointer: coarse) and (max-height: 540px)';

function initApp() {
  const mobileGate = document.getElementById('mobile-gate');
  const urlEl = document.getElementById('mobile-url-text');
  const copyBtn = document.getElementById('mobile-copy-btn');

  if (urlEl) {
    const path = window.location.pathname !== '/' ? window.location.pathname : '';
    const displayUrl = `${window.location.host}${path}${window.location.search || ''}`;
    urlEl.textContent = displayUrl || 'malfuture.cheney.dev';
  }

  let copyResetTimer = null;
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const targetUrl = window.location.href;
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(targetUrl);
          copied = true;
        }
      } catch {
        // Fallback below handles insecure contexts or restricted clipboard permissions
      }
      if (!copied) {
        try {
          const ta = document.createElement('textarea');
          ta.value = targetUrl;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch {
          copied = false;
        }
      }
      copyBtn.textContent = copied ? 'COPIED — OPEN ON DESKTOP' : 'COPY FROM URL BAR ABOVE';
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        copyBtn.textContent = 'COPY DESKTOP LINK';
      }, 2500);
    });
  }

  const mq = window.matchMedia(MOBILE_GATE_QUERY);
  let gameBooted = false;

  const syncGateState = (matches) => {
    if (mobileGate) {
      mobileGate.setAttribute('aria-hidden', matches ? 'false' : 'true');
    }
    if (!matches && !gameBooted) {
      gameBooted = true;
      main().catch((err) => {
        console.error('MALFUTURE boot error:', err);
        document.body?.classList?.remove('is-booting');
        const splash = document.getElementById('boot-splash');
        if (splash) splash.hidden = true;
      });
    } else if (matches && gameBooted) {
      window.__POSTFLESH__?.pauseForViewport?.();
    }
  };

  syncGateState(mq.matches);
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', (e) => syncGateState(e.matches));
  } else if (typeof mq.addListener === 'function') {
    mq.addListener((e) => syncGateState(e.matches));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}
