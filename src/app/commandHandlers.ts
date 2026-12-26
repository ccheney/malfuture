import { BUILDINGS, UNITS, RESEARCH } from '../game/config.js';
import { TILE_SIZE, WORLD_SIZE } from '../engine/math.js';
import { commandCoreOffer, queuedPopulation } from '../game/sim/commandCore.js';
import {
  dropOptimisticQueueEntry,
  isOptimisticQueueEntry,
  OPTIMISTIC_QUEUE_TTL_MS,
  pushOptimisticQueueEntry,
} from '../game/sim/netSnapshotApply.js';
import type { InputSimLike } from '../game/input.js';
import type { VoiceCommandResult } from '../game/voiceCommander.js';
import { getEffectiveItemCost, type HudSimLike } from '../ui/hud.js';
import { t } from '../i18n/format.js';
import { formatEntityDisplayName } from '../i18n/simFormat.js';
import { isVoiceActionAllowedWhileObserving } from '../game/observerGate.js';
import type { BuildingDef, ResearchDef } from '../game/types.js';
import { type GameBindings } from './mount.js';

export function triggerProductionClick(
  bindings: GameBindings,
  kind: string,
  type: string,
  event: MouseEvent | null = null
): void {
  const {
    activatePower,
    audio,
    camera,
    dispatchCommand,
    getLocalTeam,
    isObserving,
    live,
    netSession,
    pushFundsToast,
    replayManager,
    sendGuestOptimisticCommand,
    settleGuestOptimisticAck,
    uiState,
    unlockAudio,
  } = bindings;

  if (!live.sim || isObserving()) return;
  unlockAudio();
  const localTeam = getLocalTeam();
  if (localTeam < 0) return;
  const team = live.sim.teams[localTeam];
  if (!team) return;

  if (kind === 'power') {
    activatePower(type);
    return;
  }

  if (kind === 'building') {
    const bDef = (BUILDINGS as Record<string, BuildingDef | undefined>)[type];
    if (!bDef) return;
    if (uiState.placement.active && uiState.placement.type === type) {
      uiState.placement.active = false;
      uiState.placement.type = null;
      audio.playClick();
      return;
    }
    if (type === 'superweapon') {
      const capFail = live.sim.doomsday?.getCatalystCapFailure?.(localTeam, type, { includeReadyAndQueue: true });
      if (capFail) {
        live.hud.showToast?.(
          t(
            'uiFront.main.catalystCapReached',
            { have: capFail.have ?? 0, need: capFail.need ?? 0 },
            `Catalyst cap reached (${capFail.have ?? 0}/${capFail.need ?? 0})`
          ),
          2200
        );
        return;
      }
    }
    if (!live.sim.hasPrereqs(localTeam, bDef.prereq)) {
      const reqList = (bDef.prereq || [])
        .map((p) => {
          const isBldg = Boolean((BUILDINGS as Record<string, BuildingDef | undefined>)[p]);
          const isRes = Boolean((RESEARCH as Record<string, ResearchDef | undefined>)[p]);
          if (isBldg) return formatEntityDisplayName('building', p, team.faction);
          if (isRes) return formatEntityDisplayName('research', p, team.faction);
          return p;
        })
        .join(', ');
      live.hud.showToast?.(t('uiFront.main.requiresPrereq', { reqs: reqList }, `Requires ${reqList}`), 2200);
      return;
    }
    const eff = getEffectiveItemCost(live.sim as unknown as HudSimLike, localTeam, 'building', bDef);
    const affordable =
      team.readyBuilding === type ||
      (typeof live.sim.canAffordBuilding === 'function'
        ? live.sim.canAffordBuilding(localTeam, type)
        : team.credits >= eff.vtx && (team.alloy ?? 0) >= eff.alloy);

    if (!affordable) {
      pushFundsToast('building', bDef, team.faction);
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
    live.inputRef?.refreshPlacement?.();
    audio.playClick();
  } else if (kind === 'research') {
    const activeSim = live.sim;
    const notifyResearchShortfall = () => {
      const rDef = (RESEARCH as Record<string, ResearchDef | undefined>)[type];
      if (rDef && !team.research?.has?.(type) && activeSim.hasPrereqs(localTeam, rDef.prereq)) {
        pushFundsToast('research', rDef, team.faction);
      }
    };
    if (netSession.isGuest() && !isObserving() && !live.sim.isCinematicLocked?.()) {
      const can = typeof live.sim.canQueueResearch === 'function' ? live.sim.canQueueResearch(localTeam, type) : true;
      const ackP = sendGuestOptimisticCommand('research', { type });
      const rDef = (RESEARCH as Record<string, ResearchDef | undefined>)[type];
      if (can) {
        const rq = team.queues?.research;
        if (Array.isArray(rq) && !rq.some((item) => item.id === type || item.type === type)) {
          const effRes = rDef
            ? getEffectiveItemCost(live.sim as unknown as HudSimLike, localTeam, 'research', rDef)
            : { vtx: 0, alloy: 0 };
          const pending = pushOptimisticQueueEntry(
            rq,
            { id: type, type, progress: 0, buildTime: rDef?.buildTime ?? 10 },
            { nowMs: Date.now(), cost: effRes.vtx, alloy: effRes.alloy }
          );
          void ackP?.then((ack) =>
            settleGuestOptimisticAck(ack, () => dropOptimisticQueueEntry(team.queues, pending._optId ?? 0))
          );
        }
        audio.playBuildStart();
      } else {
        notifyResearchShortfall();
      }
      return;
    }
    if (dispatchCommand('research', { type })) {
      audio.playBuildStart();
      return;
    }
    if (typeof live.sim.queueResearch === 'function') {
      const can = typeof live.sim.canQueueResearch === 'function' ? live.sim.canQueueResearch(localTeam, type) : true;
      if (can && live.sim.queueResearch(localTeam, type) !== false) {
        audio.playBuildStart();
      } else if (!can) {
        notifyResearchShortfall();
      }
    } else if (live.sim.canQueueProduction(localTeam, 'research', type)) {
      live.sim.queueProduction(localTeam, 'research', type);
      audio.playBuildStart();
    }
  } else {
    const def = UNITS[type];
    const cat = def?.category || 'droid';
    const batch = event?.shiftKey ? 5 : 1;
    const activeSim = live.sim;
    const commandOffer = type === 'leviathan' ? commandCoreOffer(live.sim, localTeam) : null;
    if (commandOffer?.coreId === null) {
      live.hud.showToast?.(t('uiHud.ascendance.needCore', undefined, 'Need 1 Core'), 2200);
      return;
    }
    const notifyUnitShortfall = () => {
      if (def && activeSim.hasPrereqs(localTeam, def.prereq)) {
        pushFundsToast('unit', def, team.faction);
      }
    };
    if (netSession.isGuest()) {
      const qKey = cat as 'droid' | 'vehicle';
      const q = team.queues?.[qKey];
      let pendingVtx = 0;
      let pendingAlloy = 0;
      // Pending entries are not population in getPopUsage (they are not the host's), so count them here.
      let pendingPop = 0;
      let pendingMcv = 0;
      const nowMs = Date.now();
      for (const qName of ['building', 'droid', 'vehicle', 'research'] as const) {
        const list = team.queues?.[qName];
        if (!Array.isArray(list)) continue;
        for (let qi = 0; qi < list.length; qi++) {
          const item = list[qi] as {
            type?: string;
            _optCreatedAt?: number;
            _optCost?: number;
            _optAlloy?: number;
          };
          if (isOptimisticQueueEntry(item) && nowMs - (item._optCreatedAt ?? 0) < OPTIMISTIC_QUEUE_TTL_MS) {
            pendingVtx += item._optCost ?? 0;
            pendingAlloy += item._optAlloy ?? 0;
            if (qName === 'droid' || qName === 'vehicle')
              pendingPop += queuedPopulation(item, UNITS[item.type || '']?.popCost ?? 1);
            if (item.type === 'mcv' || UNITS[item.type || '']?.isMcv) pendingMcv++;
          }
        }
      }
      const effCost = def
        ? getEffectiveItemCost(live.sim as unknown as HudSimLike, localTeam, 'unit', def)
        : { vtx: 0, alloy: 0 };
      let remCredits = (team.credits ?? 0) - pendingVtx;
      let remAlloy = (team.alloy ?? 0) - pendingAlloy;
      const popCost = commandOffer?.popCost ?? def?.popCost ?? 1;
      const pop = typeof live.sim.getPopUsage === 'function' ? live.sim.getPopUsage(localTeam) : null;
      let remPop = pop ? pop.cap - (pop.used + pop.queued + pendingPop) : 999;
      // Without a yard the host lets one MCV past the cap (isMcvPopCapExempt); a pending one uses it up.
      let mcvExemptLeft = pendingMcv === 0 && live.sim.isMcvPopCapExempt?.(localTeam, type) ? 1 : 0;
      const canPrereqs = def ? live.sim.hasPrereqs(localTeam, def.prereq) : false;
      let queued = 0;
      for (let i = 0; i < batch; i++) {
        const coreId = type === 'leviathan' ? commandCoreOffer(live.sim, localTeam).coreId : undefined;
        if (coreId === null) break;
        const ackP = sendGuestOptimisticCommand('trainUnit', { type, category: cat });
        if (
          !isObserving() &&
          !live.sim.isCinematicLocked?.() &&
          def &&
          canPrereqs &&
          Array.isArray(q) &&
          remCredits >= effCost.vtx &&
          remAlloy >= effCost.alloy &&
          (!popCost || remPop >= popCost || mcvExemptLeft > 0)
        ) {
          remCredits -= effCost.vtx;
          remAlloy -= effCost.alloy;
          if (!popCost || remPop >= popCost) remPop -= popCost;
          else mcvExemptLeft--;
          const pending = pushOptimisticQueueEntry(
            q,
            {
              type,
              progress: 0,
              buildTime: def.buildTime || 6,
              ...(coreId !== undefined && { commandCoreId: coreId }),
            },
            { nowMs, cost: effCost.vtx, alloy: effCost.alloy }
          );
          void ackP?.then((ack) =>
            settleGuestOptimisticAck(ack, () => dropOptimisticQueueEntry(team.queues, pending._optId ?? 0))
          );
          queued++;
        }
      }
      if (queued > 0) {
        audio.playBuildStart();
      } else if (def && canPrereqs) {
        if (popCost > 0 && pop && remPop < popCost) {
          live.hud.showToast?.(t('uiFront.main.popCapReached', undefined, 'Population cap reached'), 2200);
        } else {
          notifyUnitShortfall();
        }
      } else {
        audio.playBuildStart();
      }
      return;
    }
    let queued = 0;
    for (let i = 0; i < batch; i++) {
      if (live.sim.canQueueProduction(localTeam, cat, type)) {
        if (live.sim.queueProduction(localTeam, cat, type) !== false) {
          if (live.sim.campaignRuntime) live.campaignSession?.observeCommand('trainUnit');
          queued++;
          if (replayManager.isRecording() && !live.sim.gameOver) {
            replayManager.recordCommand(live.sim.tick, localTeam, 'trainUnit', { type, category: cat });
          }
        }
      } else {
        break;
      }
    }
    if (queued > 0) {
      audio.playBuildStart();
    } else {
      notifyUnitShortfall();
    }
  }
}
export function handleVoiceCommand(bindings: GameBindings, cmd: VoiceCommandResult | null | undefined): boolean {
  const {
    activatePower,
    audio,
    dispatchCommand,
    getLocalTeam,
    handleDeployMcv,
    handlePackYard,
    isObserving,
    jumpToAlert,
    jumpToHarvester,
    jumpToHomeYard,
    live,
    netSession,
    nextMusicTrack,
    selectAllArmy,
    setPaused,
    toggleMusicMute,
    toggleMute,
    triggerProductionClick,
    uiState,
    voiceOrNotice,
  } = bindings;

  if (!cmd) return false;
  const localTeam = getLocalTeam();
  const localFaction = live.sim?.teams?.[localTeam]?.faction || 'ironbloom';
  if (isObserving() && !isVoiceActionAllowedWhileObserving(cmd.action)) {
    voiceOrNotice('voice_cmd_denied', localFaction);
    return false;
  }
  let ok = true;
  switch (cmd.action) {
    case 'selectAllArmy':
      selectAllArmy();
      break;
    case 'findIdleHarvester':
      if (live.sim && live.inputRef?.cycleIdleWorker)
        live.inputRef.cycleIdleWorker(live.sim as unknown as InputSimLike);
      else jumpToHarvester();
      break;
    case 'findIdleCombat':
      if (live.sim && live.inputRef?.cycleIdleCombatUnit)
        live.inputRef.cycleIdleCombatUnit(live.sim as unknown as InputSimLike);
      else selectAllArmy();
      break;
    case 'selectGroup':
      if (live.sim && typeof cmd.params?.group === 'number') {
        live.inputRef?._recallGroup?.(live.sim as unknown as InputSimLike, cmd.params.group);
      } else {
        ok = false;
      }
      break;
    case 'cameraHome':
      jumpToHomeYard();
      break;
    case 'cameraAlert':
      jumpToAlert();
      break;
    case 'cameraBookmark':
      if (typeof cmd.params?.slot === 'number') live.inputRef?.jumpToCameraBookmark?.(cmd.params.slot);
      else ok = false;
      break;
    case 'attackMove':
      uiState.placement.active = false;
      uiState.mode = 'attackMove';
      break;
    case 'stop':
    case 'retreat': {
      if (!live.sim) {
        ok = false;
        break;
      }
      const ids = live.sim.units
        .filter((u) => u && u.hp > 0 && u.team === localTeam && uiState.selectedIds.includes(u.id))
        .map((u) => u.id);
      if (ids.length === 0) {
        ok = false;
        break;
      }
      if (cmd.action === 'stop') {
        if (!dispatchCommand('stop', { unitIds: ids })) live.sim.issueStop?.(ids);
      } else {
        const yard = live.sim.buildings.find(
          (b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard'
        );
        const sp = live.sim.map?.spawns?.[localTeam] || live.sim.map?.spawns?.[0];
        const rx = yard ? yard.x : sp ? (sp.tx + 0.5) * TILE_SIZE : WORLD_SIZE * 0.2;
        const rz = yard ? yard.z : sp ? (sp.tz + 0.5) * TILE_SIZE : WORLD_SIZE * 0.8;
        if (!dispatchCommand('move', { unitIds: ids, x: rx, z: rz, attackMove: false, queue: false })) {
          live.sim.issueMove?.(ids, rx, rz, { attackMove: false, queue: false });
        }
      }
      break;
    }
    case 'packOrDeploy':
      ok = Boolean(handlePackYard() || handleDeployMcv());
      break;
    case 'build': {
      const buildingType = (cmd.params?.buildingType ?? cmd.params?.type) as string | undefined;
      if (typeof buildingType === 'string' && buildingType) {
        triggerProductionClick('building', buildingType);
      } else {
        ok = false;
      }
      break;
    }
    case 'upgradeYard': {
      const yard = live.sim?.buildings?.find(
        (b) => b && !b.dead && b.hp > 0 && b.team === localTeam && b.type === 'yard'
      );
      if (yard) {
        if (!dispatchCommand('upgradeYard', { buildingId: yard.id })) {
          live.sim?.upgradeYard?.(localTeam, yard.id);
        }
      } else {
        ok = false;
      }
      break;
    }
    case 'cancelBuild':
      if (live.sim) {
        if (!dispatchCommand('cancelBuild', { index: 0 })) live.sim.cancelProduction?.(localTeam, 'building', 0);
      } else {
        ok = false;
      }
      break;
    case 'train': {
      const count = Math.max(1, Math.min(5, Number(cmd.params?.count) || 1));
      const unitType = (cmd.params?.unitType ?? cmd.params?.type) as string | undefined;
      if (typeof unitType === 'string' && unitType) {
        for (let i = 0; i < count; i++) triggerProductionClick('unit', unitType);
      } else {
        ok = false;
      }
      break;
    }
    case 'power': {
      const powerType = (cmd.params?.powerType ?? cmd.params?.powerId) as string | undefined;
      if (typeof powerType === 'string' && powerType) activatePower(powerType);
      else ok = false;
      break;
    }
    case 'pause':
      if (!netSession.isOnline()) setPaused(true);
      else ok = false;
      break;
    case 'resume':
      if (!netSession.isOnline()) setPaused(false);
      else ok = false;
      break;
    case 'toggleMute':
      toggleMute();
      break;
    case 'toggleMusic':
      toggleMusicMute();
      break;
    case 'nextTrack':
      nextMusicTrack();
      break;
    default:
      ok = false;
      break;
  }
  if (ok) {
    if (!live.sim?.gameOver) audio.playAnnouncement?.('voice_cmd_ack', localFaction);
    const label = cmd.canonicalLabel || cmd.action;
    live.hudRef?.showToast?.(t('uiFront.main.voiceAck', { label }, `VOICE: ${label}`), 1800);
  } else if (!live.sim?.gameOver) {
    voiceOrNotice('voice_cmd_denied', localFaction);
  }
  return ok;
}
