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
import { SIM_DT, UNITS, POWERS } from './game/config.js';
import { TILE_SIZE, WORLD_SIZE, clamp } from './engine/math.js';
import { Simulation } from './game/simulation.js';
import { AICommander } from './game/ai.js';
import { InputController } from './game/input.js';
import { HUDController } from './ui/hud.js';
import { MinimapController } from './ui/minimap.js';
import { DialogsController } from './ui/dialogs.js';

function main() {
  const gameCanvas = document.getElementById('game-canvas');
  const overlayCanvas = document.getElementById('ui-overlay');
  const minimapCanvas = document.getElementById('minimap-canvas');

  // Ensure gameCanvas has valid DPR dimensions before renderer allocates FBOs
  const initDpr = Math.min(window.devicePixelRatio || 1, 2);
  gameCanvas.width = Math.max(1, Math.round((gameCanvas.clientWidth || window.innerWidth) * initDpr));
  gameCanvas.height = Math.max(1, Math.round((gameCanvas.clientHeight || window.innerHeight) * initDpr));

  const gl = createGL(gameCanvas);
  const models = createModelLibrary(gl, uploadMesh);
  const renderer = new ComicRenderer(gameCanvas, models);
  const audio = new AudioEngine();
  const music = new MusicEngine();
  const unlockAudio = () => {
    audio.unlock();
    music.unlock();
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
    unitToGroup: new Map(),
    orderMarkers: [],
    paused: true,
    simSpeed: 1,
    muted: false,
    musicMuted: false,
    showDebug: false,
  };

  let sim = null;
  let ai = null;
  let currentMatchOpts = { faction: 'ironbloom', map: 'rustbasin', difficulty: 'normal' };
  let endgameShown = false;
  let accumulator = 0;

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

  const setPaused = (paused) => {
    uiState.paused = Boolean(paused);
    if (sim) sim.paused = uiState.paused;
  };

  const togglePause = () => {
    setPaused(!uiState.paused);
    audio.playClick();
  };

  const toggleMute = () => {
    unlockAudio();
    uiState.muted = !uiState.muted;
    audio.setMuted(uiState.muted);
    if (!uiState.muted) audio.playClick();
  };

  const toggleMusicMute = () => {
    unlockAudio();
    uiState.musicMuted = !uiState.musicMuted;
    music.setMuted(uiState.musicMuted);
    audio.playClick();
  };

  const nextMusicTrack = () => {
    unlockAudio();
    music.nextTrack();
    audio.playClick();
  };

  const jumpToAlert = () => {
    if (!sim || !sim.alerts || sim.alerts.length === 0) return;
    const latest = sim.alerts[sim.alerts.length - 1];
    if (latest) {
      camera.jumpTo(latest.x ?? WORLD_SIZE * 0.5, latest.z ?? WORLD_SIZE * 0.5);
      audio.playClick();
    }
  };

  const jumpToHarvester = () => {
    if (!sim) return;
    const harvs = sim.units.filter((u) => u && !u.dead && u.hp > 0 && u.team === 0 && u.type === 'harvester');
    if (harvs.length === 0) return;
    const harv = harvs[harvCycleIdx % harvs.length];
    harvCycleIdx = (harvCycleIdx + 1) % harvs.length;
    uiState.selectedIds = [harv.id];
    camera.jumpTo(harv.x ?? harv.wx ?? WORLD_SIZE * 0.5, harv.z ?? harv.wz ?? WORLD_SIZE * 0.5);
    audio.playClick();
  };

  const selectAllArmy = () => {
    if (!sim) return;
    const ids = sim.units
      .filter((u) => u && !u.dead && u.hp > 0 && u.team === 0 && Boolean(UNITS[u.type]?.weapon))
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
    const def = POWERS[powerId];
    if (!def) return;
    const team = sim.teams?.[0];
    if (!team) return;

    const ownedActive = new Set();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === 0 && !b.poweredOff) ownedActive.add(b.type);
    }
    const unlocked = (def.prereq || []).every((p) => ownedActive.has(p));
    const powerBlocked = powerId === 'catalyst_strike' && Boolean(team.lowPower);
    const cd = typeof sim.getPowerCooldown === 'function'
      ? sim.getPowerCooldown(0, powerId)
      : team.powerCooldowns?.[powerId] ?? team.powers?.[powerId]?.cooldown ?? 0;

    if (!unlocked || powerBlocked || cd > 0.05) return;
    const modeKey = powerId === 'catalyst_strike' ? 'catalyst' : 'recon';
    uiState.placement.active = false;
    uiState.mode = uiState.mode === modeKey ? 'normal' : modeKey;
    audio.playClick();
  };

  const startSkirmish = (opts = {}) => {
    const faction = opts.faction || currentMatchOpts.faction || 'ironbloom';
    const mapId = opts.map || opts.mapId || currentMatchOpts.map || 'rustbasin';
    const difficulty = opts.difficulty || currentMatchOpts.difficulty || 'normal';
    const aiFaction = faction === 'ironbloom' ? 'glassbone' : 'ironbloom';

    currentMatchOpts = { faction, map: mapId, difficulty };
    dialogs.setSkirmishOptions(currentMatchOpts);

    sim = new Simulation({
      mapId,
      playerFaction: faction,
      aiFaction,
      difficulty,
      seed: opts.seed ?? 1337,
      enableAI: false,
    });
    ai = new AICommander(sim, 1, difficulty);
    sim.ai = ai;

    renderer.initMap(sim.map);
    minimap.invalidateTerrain();
    hud.setFactionTheme(faction);

    // Reset UI state
    uiState.selectedIds = [];
    uiState.mode = 'normal';
    uiState.placement = { active: false, type: null, tx: 0, tz: 0, valid: false };
    uiState.marquee.active = false;
    uiState.unitToGroup.clear();
    uiState.orderMarkers.length = 0;
    input.groups.clear();

    endgameShown = false;
    accumulator = 0;
    lastAudioSeq = 0;
    lastAlertTime = -1;
    lastReadyBuilding = null;
    harvCycleIdx = 0;

    // Center camera on player Construction Yard
    const spawn = sim.map?.spawns?.[0];
    const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
    const startX = yard ? yard.x : spawn ? (spawn.tx + 0.5) * TILE_SIZE : WORLD_SIZE * 0.2;
    const startZ = yard ? yard.z : spawn ? (spawn.tz + 0.5) * TILE_SIZE : WORLD_SIZE * 0.8;
    camera.resetYaw(true);
    camera.jumpTo(startX, startZ, true);

    setPaused(Boolean(opts.startPaused));
    music.setContext({
      mode: opts.startPaused ? 'menu' : 'ambient',
      mapId,
      factionId: faction,
      immediate: Boolean(opts.immediateAudio),
    });
  };

  const dialogs = new DialogsController({
    onDeploy: (opts) => {
      unlockAudio();
      startSkirmish({ ...opts, startPaused: false });
    },
    onReplay: (opts) => {
      unlockAudio();
      startSkirmish({ ...opts, startPaused: false });
    },
    onFactionPreview: (faction) => {
      unlockAudio();
      music.previewFaction(faction);
    },
    onPauseChange: (paused) => setPaused(paused),
    onUiClick: () => audio.playClick(),
  });

  const minimap = new MinimapController(minimapCanvas, {
    onPanCamera: (wx, wz) => camera.jumpTo(wx, wz),
    onIssueMove: (wx, wz, queue = false) => {
      if (!sim) return;
      const selectedUnits = sim.units.filter(
        (u) => u && u.hp > 0 && u.team === 0 && uiState.selectedIds.includes(u.id)
      );
      if (selectedUnits.length > 0) {
        sim.issueMove(selectedUnits.map((u) => u.id), wx, wz, { attackMove: false, queue });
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

  const hud = new HUDController(overlayCanvas, {
    onUiClick: () => audio.playClick(),
    onJumpToAlert: jumpToAlert,
    onJumpToHarvester: jumpToHarvester,
    onSelectAllArmy: selectAllArmy,
    onOpenTechTree: openTechTree,
    onActivatePower: activatePower,
    onCycleSpeed: () => {
      uiState.simSpeed = uiState.simSpeed === 1 ? 2 : 1;
      audio.playClick();
    },
    onTogglePause: togglePause,
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onNextTrack: nextMusicTrack,
    onOpenHelp: () => dialogs.openHelp({ currentlyPaused: uiState.paused }),
    onOpenMenu: () => dialogs.openSkirmish({ isPauseMenu: true, currentlyPaused: uiState.paused }),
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
      if (uiState.placement.active) {
        uiState.placement.active = false;
        uiState.placement.type = null;
        sim.cancelProduction(0, 'building', 0);
        audio.playClick();
        return;
      }
      if (hud.activeTab === 'research') {
        if (typeof sim.cancelResearch === 'function') {
          if (sim.cancelResearch(0, 0)) audio.playClick();
        } else if (sim.cancelProduction(0, 'research', 0)) {
          audio.playClick();
        }
        return;
      }
      const cat = hud.activeTab === 'structures' ? 'building' : hud.activeTab === 'droids' ? 'droid' : 'vehicle';
      if (sim.cancelProduction(0, cat, 0)) {
        audio.playClick();
      }
    },
    onProductionClick: (kind, type, event) => {
      if (!sim) return;
      unlockAudio();
      const team = sim.teams[0];
      if (!team) return;

      if (kind === 'building') {
        if (team.readyBuilding === type) {
          uiState.mode = 'normal';
          uiState.placement = {
            active: true,
            type,
            tx: Math.floor(camera.targetX / TILE_SIZE),
            tz: Math.floor(camera.targetZ / TILE_SIZE),
            valid: false,
          };
          input.refreshPlacement?.();
          audio.playClick();
          return;
        }
        if (sim.canQueueProduction(0, 'building', type)) {
          sim.queueProduction(0, 'building', type);
          audio.playBuildStart();
        }
      } else if (kind === 'research') {
        if (typeof sim.queueResearch === 'function') {
          const can = typeof sim.canQueueResearch === 'function' ? sim.canQueueResearch(0, type) : true;
          if (can && sim.queueResearch(0, type) !== false) {
            audio.playBuildStart();
          }
        } else if (sim.canQueueProduction(0, 'research', type)) {
          sim.queueProduction(0, 'research', type);
          audio.playBuildStart();
        }
      } else {
        const def = UNITS[type];
        const cat = def?.category || 'droid';
        const batch = event?.shiftKey ? 5 : 1;
        let queued = 0;
        for (let i = 0; i < batch; i++) {
          if (sim.canQueueProduction(0, cat, type)) {
            if (sim.queueProduction(0, cat, type) !== false) queued++;
          } else {
            break;
          }
        }
        if (queued > 0) {
          audio.playBuildStart();
        }
      }
    },
    onProductionRightClick: (kind, type) => {
      if (!sim) return;
      const team = sim.teams[0];
      if (!team) return;
      if (kind === 'research') {
        const rq = team.queues?.research || team.researchQueue || [];
        for (let i = rq.length - 1; i >= 0; i--) {
          if ((rq[i].type || rq[i].id || rq[i]) === type) {
            if (typeof sim.cancelResearch === 'function') sim.cancelResearch(0, i);
            else sim.cancelProduction(0, 'research', i);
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
        sim.cancelProduction(0, 'building', 0);
        audio.playClick();
        return;
      }
      const q = team.queues[cat] || [];
      for (let i = q.length - 1; i >= 0; i--) {
        if (q[i].type === type) {
          sim.cancelProduction(0, cat, i);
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
      const ids = sim.units
        .filter((u) => u && u.hp > 0 && u.team === 0 && uiState.selectedIds.includes(u.id))
        .map((u) => u.id);
      if (ids.length > 0) {
        sim.issueStop(ids);
        audio.playClick();
      }
    },
    onCommandStance: (stance) => {
      if (!sim) return;
      const units = sim.units.filter(
        (u) => u && u.hp > 0 && u.team === 0 && Boolean(UNITS[u.type]?.weapon) && uiState.selectedIds.includes(u.id)
      );
      if (units.length === 0) return;
      const ids = units.map((u) => u.id);
      if (typeof sim.setUnitStance === 'function') {
        sim.setUnitStance(ids, stance);
      } else if (typeof sim.setStance === 'function') {
        sim.setStance(ids, stance);
      } else {
        for (const u of units) u.stance = stance;
      }
      audio.playClick();
    },
    onCommandReturnCargo: () => {
      if (!sim) return;
      const harvIds = sim.units
        .filter((u) => u && u.hp > 0 && u.team === 0 && u.type === 'harvester' && uiState.selectedIds.includes(u.id))
        .map((u) => u.id);
      if (harvIds.length > 0) {
        sim.issueReturnCargo(harvIds);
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
      const bIds = sim.buildings
        .filter((b) => b && b.hp > 0 && b.team === 0 && uiState.selectedIds.includes(b.id))
        .map((b) => b.id);
      if (bIds.length === 0) return;
      for (const bId of bIds) {
        if (typeof sim.toggleBuildingPower === 'function') {
          sim.toggleBuildingPower(0, bId);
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
  });

  const input = new InputController(gameCanvas, {
    camera,
    getSim: () => sim,
    uiState,
    audio,
    isModalOpen: () => dialogs.isAnyModalOpen(),
    onTogglePause: togglePause,
    onToggleMute: toggleMute,
    onToggleMusic: toggleMusicMute,
    onNextTrack: nextMusicTrack,
    onOpenHelp: () => dialogs.openHelp({ currentlyPaused: uiState.paused }),
    onOpenTechTree: openTechTree,
    onJumpToAlert: jumpToAlert,
    onJumpToHarvester: jumpToHarvester,
    onSelectAllArmy: selectAllArmy,
    onActivatePower: activatePower,
    onModeChange: () => {},
  });

  // Resize WebGL canvas cleanly to device pixel ratio
  const syncCanvasSize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, gameCanvas.clientWidth);
    const h = Math.max(1, gameCanvas.clientHeight);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (gameCanvas.width !== pw || gameCanvas.height !== ph) {
      gameCanvas.width = pw;
      gameCanvas.height = ph;
      renderer.resize(pw, ph);
    }
    camera.setAspect(w, h);
  };
  window.addEventListener('resize', syncCanvasSize);

  // Initialize background match and open Skirmish Setup modal
  startSkirmish({ ...currentMatchOpts, startPaused: true });
  syncCanvasSize();
  dialogs.openSkirmish({ isPauseMenu: false, currentlyPaused: true });

  // Audio cue observer per frame
  const dispatchAudioCues = () => {
    if (!sim) return;
    let handledBuildComplete = false;
    let handledAlert = false;

    if (Array.isArray(sim.audioEvents)) {
      for (let i = 0; i < sim.audioEvents.length; i++) {
        const ev = sim.audioEvents[i];
        if (!ev) continue;
        const seq = ev.seq ?? (i + 1);
        if (seq <= lastAudioSeq) continue;
        lastAudioSeq = seq;

        switch (ev.type) {
          case 'explosion': {
            const big = Boolean(ev.big || (ev.radius || 0) >= 2.5);
            audio.playExplosion(big);
            music.notifyCombat(big ? 3.2 : 1.4, big);
            break;
          }
          case 'voltaic':
          case 'voltaic_burst':
          case 'crystalDetonate':
          case 'catalyst':
          case 'catalyst_strike':
            audio.playCrystalDetonate();
            music.notifyCombat(4.5, true);
            break;
          case 'shot':
          case 'muzzle':
            audio.playShot(ev.projectile || ev.kind || 'tracer');
            music.notifyCombat(0.45, false);
            break;
          case 'prism':
          case 'beam':
            audio.playShot('prism');
            music.notifyCombat(0.45, false);
            break;
          case 'harvest':
          case 'harvest_spark':
            if (ev.team == null || ev.team === 0) audio.playHarvestCrunch();
            break;
          case 'unload':
            if (ev.team == null || ev.team === 0) audio.playUnload();
            break;
          case 'build_complete':
          case 'buildComplete':
          case 'research_complete':
          case 'capture':
          case 'promote':
            if (ev.team == null || ev.team === 0) {
              audio.playBuildComplete();
              handledBuildComplete = true;
            }
            break;
          case 'recon':
          case 'recon_sweep':
            if (ev.team == null || ev.team === 0) audio.playBuildStart();
            break;
          case 'buildStart':
            if (ev.team == null || ev.team === 0) audio.playBuildStart();
            break;
          case 'attack_alert':
          case 'alert':
            if (ev.team == null || ev.team === 0) {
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

    const team = sim.teams[0];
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
      const t0 = sim.teams[0];
      const t1 = sim.teams[1];
      return {
        tick: sim.tick,
        time: sim.time,
        paused: uiState.paused,
        map: sim.map?.id,
        gameOver: sim.gameOver,
        winner: sim.winner,
        player: {
          faction: t0.faction,
          credits: Math.floor(t0.credits),
          storageCap: t0.storageCap,
          powerProduced: t0.powerProduced,
          powerConsumed: t0.powerConsumed,
          lowPower: t0.lowPower,
          readyBuilding: t0.readyBuilding,
          buildings: sim.buildings.filter((b) => b.team === 0 && b.hp > 0).length,
          units: sim.units.filter((u) => u.team === 0 && u.hp > 0).length,
        },
        ai: {
          faction: t1.faction,
          credits: Math.floor(t1.credits),
          buildings: sim.buildings.filter((b) => b.team === 1 && b.hp > 0).length,
          units: sim.units.filter((u) => u.team === 1 && u.hp > 0).length,
        },
        selectedIds: [...uiState.selectedIds],
      };
    },
    jumpCamera: (wx, wz) => camera.jumpTo(wx, wz, true),
    startSkirmish: (opts = {}) => {
      dialogs.closeAll();
      dialogs.hasActiveMatch = true;
      startSkirmish({ ...opts, startPaused: false });
    },
  };

  // Main Animation & Fixed-Timestep Loop
  let prevTime = performance.now();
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
    music.update(rawDt);

    metrics.camX = camera.targetX;
    metrics.camZ = camera.targetZ;
    metrics.camH = camera.height;

    const simT0 = performance.now();
    if (sim && !uiState.paused && !sim.gameOver) {
      accumulator += rawDt * (uiState.simSpeed || 1);
      while (accumulator >= SIM_DT) {
        sim.step(SIM_DT);
        accumulator -= SIM_DT;
      }
      dispatchAudioCues();
    }
    metrics.simMs = performance.now() - simT0;

    if (sim && sim.gameOver && !endgameShown) {
      endgameShown = true;
      music.setContext({ mode: 'ambient' });
      const st = sim.stats?.[0] || {};
      dialogs.openEndgame({
        victory: sim.winner === 0,
        stats: {
          duration: sim.time,
          creditsHarvested: st.earned || st.harvested || 0,
          unitsTrained: st.unitsBuilt || 0,
          enemiesDestroyed: st.kills || 0,
          buildingsBuilt: st.buildingsBuilt || 0,
          unitsLost: st.unitsLost || 0,
        },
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

  requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main, { once: true });
} else {
  main();
}
