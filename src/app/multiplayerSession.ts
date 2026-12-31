import { MAPS } from '../game/config.js';
import { resolveMapSeed } from '../game/mapGen.js';
import { handBackSlotToHuman, handOffSlotToAi } from '../game/replaySession.js';
import type { MultiplayerChatEntry } from '../ui/dialogs.js';
import { getContentLocale, t } from '../i18n/format.js';
import { getLocalizedMapName } from '../i18n/catalogFormat.js';
import { formatNetKickReason, formatNetSystemChat } from '../i18n/simFormat.js';
import type { NetKickCode, NetSystemChatEvent } from '../game/simTextKeys.js';
import type {
  LobbyInitInput,
  LobbyState,
  NetIntroStartPayload,
  NetMatchStartPayload,
  NetSnapshot,
} from '../net/netSync.js';
import { STALE_JOIN_TIMEOUT_MS } from '../net/matchmaker.js';
import { shouldEnterDefeatedObserver } from '../game/observerGate.js';
import type { SimulationLike } from '../game/types.js';
import { type GameBindings, type MatchOpts, getErrMsg } from './mount.js';

export async function runQuickMatch(
  bindings: GameBindings,
  callsign: string,
  desiredPlayers = 0,
  rawInitialLobby: unknown = {},
  exclude: string[] = [],
  retryCount = 0
): Promise<void> {
  const {
    buildUiNetState,
    clearStaleJoinTimer,
    computeMatchmakerLobbyMeta,
    live,
    matchmaker,
    netSession,
    updateHudNetStatus,
  } = bindings;

  clearStaleJoinTimer();
  const initialLobby = (
    rawInitialLobby && typeof rawInitialLobby === 'object' ? rawInitialLobby : {}
  ) as LobbyInitInput & { mapId?: string; playerCount?: number; gameMode?: string };
  const mapId = initialLobby?.mapId || 'rustbasin';
  const mapName =
    mapId === 'procedural'
      ? t('uiFront.maps.procedural', undefined, 'Procedural')
      : getLocalizedMapName(mapId, MAPS[mapId]?.name || mapId);
  const gameMode = initialLobby?.gameMode || 'skirmish';
  const defaultPlayers = Number(initialLobby?.playerCount) || 2;

  try {
    const res = await matchmaker.quickMatch({
      callsign: callsign || 'Commander',
      desiredPlayers: Number(desiredPlayers) || 0,
      defaultPlayers,
      mapId,
      mapName,
      gameMode,
      exclude,
    });

    if (res.mode === 'join' && res.roomCode) {
      const joinedCode = res.roomCode;
      await netSession.join(joinedCode, callsign || 'Commander');
      live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();

      live.staleJoinTimer = setTimeout(() => {
        live.staleJoinTimer = null;
        if (netSession.isGuest() && netSession.roomCode === joinedCode && netSession.getStatus().peerCount === 0) {
          if (retryCount < 2) {
            live.hudRef?.showToast?.(
              t('uiFront.main.lobbyTimedOut', undefined, 'The lobby timed out. Looking for another match…'),
              3000
            );
            void runQuickMatch(
              bindings,
              callsign,
              desiredPlayers,
              initialLobby,
              [...exclude, joinedCode],
              retryCount + 1
            );
          } else {
            live.hudRef?.showToast?.(
              t('uiFront.main.couldNotReachLobby', undefined, 'Couldn’t reach the open lobby. Hosting a new one…'),
              3500
            );
            netSession.leave();
            void matchmaker.closeRoom().then(async () => {
              const hostInfo = await netSession.host(callsign || 'Commander', initialLobby);
              const meta = computeMatchmakerLobbyMeta(netSession.getLobbyState());
              await matchmaker.publishRoom({ roomCode: hostInfo.roomCode, ...meta }).catch(() => {});
              live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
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
      live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      live.hudRef?.showToast?.(
        t(
          'uiFront.main.hostingPublicLobby',
          { code: res.roomCode },
          `Public lobby ${res.roomCode} is open and waiting for players`
        ),
        3500
      );
    }
  } catch (err) {
    if (retryCount === 0) {
      live.hudRef?.showToast?.(
        getErrMsg(err) ||
          t('uiFront.main.matchmakerUnavailable', undefined, 'Matchmaking is offline. Hosting a private room…'),
        4000
      );
    }
    try {
      await netSession.host(callsign || 'Commander', initialLobby);
    } catch {}
    live.dialogsRef?.syncMultiplayerState?.(buildUiNetState());
    updateHudNetStatus();
  }
}
export function bindMultiplayer(bindings: GameBindings) {
  const {
    applyIntroTargetPose,
    bootSplash,
    buildUiNetState,
    clearStaleJoinTimer,
    computeMatchmakerLobbyMeta,
    finishMatchIntro,
    introSession,
    live,
    localAi,
    matchmaker,
    netSession,
    readyLobbyIcons,
    replayManager,
    setPaused,
    startSkirmish,
    syncDefeatedObserverMode,
    syncWakeLockWanted,
    syncWebMcp,
    unlockAudio,
    updateHudNetStatus,
  } = bindings;
  matchmaker.onStateChange = () => {
    live.dialogs.syncMultiplayerState?.(buildUiNetState());
  };
  netSession.onLobbyState = (lobbyState: LobbyState | null) => {
    if (netSession.isGuest()) {
      clearStaleJoinTimer();
    } else if (netSession.isHost() && matchmaker.getState().isPublicMode) {
      matchmaker.syncRoom(computeMatchmakerLobbyMeta(lobbyState));
    }
    live.dialogs.syncMultiplayerState?.(buildUiNetState(lobbyState));
    if (live.dialogs.skirmishDialog?.open) readyLobbyIcons();
    updateHudNetStatus();
    syncWebMcp();
  };
  netSession.onStatusChange = () => {
    live.dialogs.syncMultiplayerState?.(buildUiNetState());
    updateHudNetStatus();
    syncWakeLockWanted();
    syncWebMcp();
  };
  netSession.onChat = (msg) => {
    live.webMcp?.noteChat(msg);
    if (live.sim && replayManager.isRecording() && msg?.text && msg.scope !== 'system') {
      replayManager.recordChat(live.sim.tick, msg.senderTeam ?? -1, msg.senderName || 'Commander', msg.text);
    }
    const displayText =
      msg?.scope === 'system'
        ? formatNetSystemChat({
            text: msg.text || '',
            systemEvent: (msg as { systemEvent?: NetSystemChatEvent }).systemEvent,
          })
        : msg.text;
    const displayMsg = displayText !== msg.text ? { ...msg, text: displayText } : msg;
    const lineEl = live.dialogs.appendMultiplayerChat?.({ ...displayMsg } as MultiplayerChatEntry);
    const hudMsgId = live.hudRef?.appendChatMessage?.(displayMsg) ?? null;
    const targetLang = getContentLocale();
    if (
      live.settings.localAiEnabled &&
      msg &&
      msg.scope !== 'system' &&
      msg.text &&
      msg.senderPeerId !== netSession.localPeerId
    ) {
      void localAi.detectAndTranslate(msg.text, targetLang).then((res) => {
        if (res?.translated && res.translated !== msg.text) {
          if (lineEl) {
            live.dialogs.updateMultiplayerChatTranslation?.(lineEl, {
              translated: res.translated,
              sourceLang: res.sourceLang ?? undefined,
            });
          }
          const targetKey = hudMsgId ?? (msg as { id?: string | number }).id;
          if (targetKey != null) {
            live.hudRef?.updateMpChatTranslation?.(targetKey, {
              translated: res.translated,
              sourceLang: res.sourceLang ?? undefined,
              targetLang,
              original: msg.text,
            });
          }
        }
      });
    }
  };
  const netRoom = netSession.room as { onReconnectFailed?: (info: { reason: string; roomCode?: string }) => void };
  if (netRoom) {
    const prevReconnectFailed = netRoom.onReconnectFailed;
    netRoom.onReconnectFailed = (info) => {
      prevReconnectFailed?.(info);
      live.dialogs.openSdpFallbackDrawer?.(info?.reason);
      live.dialogs.syncMultiplayerState?.(buildUiNetState());
      updateHudNetStatus();
      // info.reason is an internal transport code; the player only needs the way forward.
      live.hudRef?.showToast?.(
        t('uiFront.main.reconnectFailed', undefined, 'Couldn’t reconnect. You can use a manual invite instead.'),
        4500
      );
    };
  }
  netSession.onCommand = (teamIndex: number, cmd: string, payload: Record<string, unknown>) => {
    if (live.sim && netSession.isHost()) {
      if (replayManager.isRecording()) {
        replayManager.recordCommand(live.sim.tick, teamIndex, cmd, payload);
      }
      // The result answers guests that asked for an acknowledgement (#167); the reason is a read of
      // the sender's own team only.
      if (live.sim.executeNetCommand?.(teamIndex, cmd, payload)) return true;
      return { ok: false, reason: live.sim.getNetCommandFailureReason?.(teamIndex, cmd, payload) ?? null };
    }
    return undefined;
  };
  netSession.onSnapshot = (snap: NetSnapshot) => {
    if (live.sim && netSession.isGuest()) {
      // The wall clock only times out this guest's pending queue entries; the sim never reads it.
      live.sim.applyNetSnapshot?.(snap, Date.now());
      live.consumeSelectionSwaps();
      syncDefeatedObserverMode();
    }
  };
  netSession.onMatchEnd = ({ winner, winningTeam, winningAlliance, victoryReason }) => {
    // Fallback only: the final snapshot (sent first, on the same ordered channel) normally ends it.
    if (live.sim && netSession.isGuest() && !live.sim.gameOver) {
      live.sim.gameOver = true;
      live.sim.winner = winner;
      if (typeof winningTeam === 'number') live.sim.winningTeam = winningTeam;
      if (typeof winningAlliance === 'number') live.sim.winningAlliance = winningAlliance;
      if (victoryReason) live.sim.victoryReason = victoryReason;
    }
  };
  netSession.onPeerDisconnectedInGame = (slotIdx: number, peerName: string) => {
    if (live.sim && netSession.isHost()) {
      // Recorded as a command so playback hands the same team to the AI on the same tick.
      handOffSlotToAi(live.sim as unknown as Parameters<typeof handOffSlotToAi>[0], replayManager, slotIdx);
    }
    const name = peerName || t('uiFront.main.playerFallback', { n: slotIdx + 1 }, `Player ${slotIdx + 1}`);
    live.hudRef?.showToast?.(
      t('uiFront.main.peerDisconnectedAi', { name }, `${name} disconnected — AI took command`),
      4500
    );
    updateHudNetStatus();
  };
  netSession.onPeerReconnectedInGame = (slotIdx: number, peerName: string) => {
    if (live.sim && netSession.isHost()) {
      // Recorded as a command so playback restores human control on the same tick.
      handBackSlotToHuman(live.sim as unknown as Parameters<typeof handBackSlotToHuman>[0], replayManager, slotIdx);
      netSession.broadcastSnapshot(live.sim as unknown as SimulationLike, { force: true });
    }
    const name = peerName || t('uiFront.main.playerFallback', { n: slotIdx + 1 }, `Player ${slotIdx + 1}`);
    live.hudRef?.showToast?.(
      t('uiFront.main.peerReconnected', { name }, `${name} reconnected — back in command`),
      4000
    );
    updateHudNetStatus();
  };
  netSession.onPeerResumedInGame = () => {
    if (live.sim) netSession.broadcastSnapshot(live.sim as unknown as SimulationLike, { force: true });
  };
  netSession.onHostDisconnected = (reason?: string, code?: NetKickCode) => {
    const locReason = code ? formatNetKickReason(code, reason) : reason || '';
    live.hudRef?.showToast?.(
      locReason
        ? t(
            'uiFront.main.hostDisconnectedReason',
            { reason: locReason },
            `The host disconnected (${locReason}). Select Reconnect to rejoin.`
          )
        : t('uiFront.main.hostDisconnected', undefined, 'The host disconnected. Select Reconnect to rejoin.'),
      5500
    );
    updateHudNetStatus();
  };
  netSession.onError = (err: Error | string) => {
    live.hudRef?.showToast?.(getErrMsg(err) || t('uiFront.main.connectionError', undefined, 'Connection error'), 4000);
  };
  netSession.onMatchStart = ({
    matchConfig,
    mapSeed,
    localTeam,
    isSpectatorHost,
    isReconnect,
    role,
  }: NetMatchStartPayload) => {
    // A room can launch while the loading screen is fading. Don't let boot reopen the
    // lobby, pause the new match and mute the intro after the connection is ready.
    live.externalMatchStarted = true;
    unlockAudio();
    bootSplash?.skipImmediate();
    clearStaleJoinTimer();
    live.dialogs._wasPausedBeforeModal = false;
    live.dialogs.closeAll();
    live.dialogs.hasActiveMatch = true;
    document.body?.classList?.remove('in-lobby');
    const cfg = (matchConfig || {}) as unknown as MatchOpts;
    const cfgMapId = cfg.mapId || cfg.map || 'rustbasin';
    const resolvedSeed = resolveMapSeed(cfgMapId, mapSeed ?? cfg?.seed, mapSeed ?? cfg?.procedural?.seed ?? cfg?.seed);
    const resolvedNetTeam =
      role === 'host' && (isSpectatorHost || netSession.isSpectatorHost)
        ? -1
        : Number.isInteger(localTeam)
          ? localTeam
          : netSession.getLocalTeam();

    // Seamless in-place resume when reconnecting to the exact same running match: skip rebuilding
    // the map/WebGL scene and let the incoming host keyframe snap the simulation to live state.
    if (
      isReconnect &&
      role === 'guest' &&
      live.sim &&
      !live.sim.gameOver &&
      live.sim.map?.mapId === cfgMapId &&
      live.sim.map?.seed === resolvedSeed
    ) {
      live.sim.localTeam = resolvedNetTeam;
      live.sim.playerTeam = resolvedNetTeam;
      const isLiveObserver =
        resolvedNetTeam < 0 || live.defeatedObserverActive || shouldEnterDefeatedObserver(live.sim);
      live.hud?.setReadOnly?.(isLiveObserver);
      live.input?.setReadOnly?.(isLiveObserver);
      syncDefeatedObserverMode();
      setPaused(false);
      live.hudRef?.showToast?.(t('uiFront.main.reconnectedToMatch', undefined, 'Reconnected to match'), 3200);
      updateHudNetStatus();
      syncWebMcp();
      live.syncHostBackgroundTicker();
      return;
    }

    startSkirmish({
      ...cfg,
      seed: resolvedSeed,
      localTeam: resolvedNetTeam,
      isNetClient: role === 'guest',
      isMultiplayer: true,
      isReconnect: Boolean(isReconnect),
      startPaused: false,
    });
    setPaused(false);
    updateHudNetStatus();
    live.syncHostBackgroundTicker();
    if (!introSession.introPlaying && netSession.isOnline()) {
      netSession.notifyIntroReady({ startTick: live.sim?.tick ?? 0 });
    }
  };
  netSession.onIntroStart = ({ startTick }: NetIntroStartPayload) => {
    // Every peer's clock is held at the same tick, so the start needs no clock write from the wire
    live.accumulator = 0;
    const wasPlaying = introSession.introPlaying || Boolean(live.activeIntro);
    introSession.applyNetIntroStart(startTick);
    if (wasPlaying) {
      if (live.activeIntro) {
        finishMatchIntro(false);
      } else {
        live.cameraGlide = null;
        document.body?.classList?.remove('intro-active');
        document.body?.classList?.remove('is-match-intro');
        if (live.introTargetPose) {
          applyIntroTargetPose(live.introTargetPose);
        }
        (window as unknown as { __MALFUTURE_INTRO__?: { finish?: () => void } }).__MALFUTURE_INTRO__?.finish?.();
      }
    }
  };
}
