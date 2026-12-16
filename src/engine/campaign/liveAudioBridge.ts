/**
 * Live Browser & Desktop Audio Playback Bridge for MALFUTURE: The Last District.
 *
 * Plays packaged local campaign MP3s (`assets/music/campaign/`, `assets/sfx/campaign/`,
 * `assets/sfx/voices/en/campaign/`, plus audited `assets/music/` and `assets/sfx/` tracks)
 * through `resolveAssetUrl` with zero remote URLs, dual-deck score crossfades (~900ms),
 * separate music vs master mute, character voices and scene recordings with automatic `0.48x` score and
 * ambience ducking, faction-tuned district ambience beds, 2-note command departure chimes,
 * and strict `day12:fracture:stage5`-gated 3-note Fracture chime playback.
 */

import { resolveAssetUrl } from '../assetUrl.js';
import { CAMPAIGN_COMMANDS, SHARED_ENDING_SCENE_ID, type CampaignCommandId } from './audioTypes.js';
import {
  CAMPAIGN_SCORE_TRACKS,
  COMMAND_SCORE_MIX_PROFILES,
  NAMED_LIBRARY_SCORE_AUDIT,
  dbToLinearGain,
  resolveCampaignScoreTrack,
  resolveScoreTrackForRole,
  resolveScoreTrackForScene,
  type CampaignScoreMixRole,
  type ResolvedScoreTrack,
} from './scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP, resolveCampaignSfxUrl } from './sfxCatalog.js';
import {
  CAMPAIGN_VOICE_LINES,
  VOICE_LINE_BY_ID,
  listCampaignVoicesByCommission,
  listCampaignVoicesByLineId,
  resolveCampaignVoiceUrl,
} from './voiceCatalog.js';
import { FRACTURE_STAGE5_CHIME_PROOF_ID, HARBOR_LIFTOFF, storyBellGain } from './storyBells.js';

export { FRACTURE_STAGE5_CHIME_PROOF_ID };
export const VOICE_SPEAKING_DUCK_FACTOR = 0.48 as const;
export const DISTRICT_AMBIENCE_BASE_GAIN = 0.26 as const;
export const DEFAULT_SCORE_CROSSFADE_MS = 900 as const;

export type CampaignDistrictAmbienceKind = 'street' | 'home' | 'foundry' | 'joint_yard';
export type CampaignLiveScoreRole = CampaignScoreMixRole | 'pressure';

export interface CampaignAudioVolumes {
  readonly master?: number;
  readonly music?: number;
  readonly sfx?: number;
  readonly voice?: number;
  readonly muted?: boolean;
  readonly musicMuted?: boolean;
}

export interface CampaignBroadcastBeatAudioInput {
  readonly startMs?: number;
  readonly speechPath?: string;
  readonly id: string;
  readonly audioCueIds: readonly string[];
  readonly chimeNoteCount?: 0 | 2;
  readonly commandId?: CampaignCommandId;
  readonly aureliaVisit2LimoDriven?: boolean;
}

export interface CampaignLiveAudioPlayerOptions {
  readonly crossfadeMs?: number;
}

/** Returns a stop handle scoped to this particular replay, or null when muted/unavailable. */
export type PlayCampaignRecording = (url: string, onFinish: () => void) => (() => void) | null;

export interface CampaignLiveAudioPlayer {
  playRecording: PlayCampaignRecording;
  setMuted(muted: boolean): void;
  setMusicMuted(musicMuted: boolean): void;
  setPaused(paused: boolean): void;
  setVolumes(volumes: CampaignAudioVolumes): void;
  getActiveTrackTitle(): string | null;
  playBroadcastBeat(beat: CampaignBroadcastBeatAudioInput): void;
  getBroadcastTimeMs?(): number | null;
  hasFieldSpeech?(): boolean;
  playMissionScore(commandId: CampaignCommandId, role?: CampaignLiveScoreRole): void;
  playSceneScore(sceneId: string, commandId: CampaignCommandId, role?: CampaignLiveScoreRole): void;
  playCommandChime(commandId: CampaignCommandId): void;
  playFractureThreeNoteChime(proofStageId: string): boolean;
  playDistrictAmbience(commandId: CampaignCommandId, kind?: CampaignDistrictAmbienceKind): void;
  playVoiceLine(voiceIdOrCueId: string, options?: { readonly interrupt?: boolean }): boolean;
  prepareStorySound?(cueId: string): void;
  playCue(cueId: string): void;
  stopAmbience(): void;
  stopBroadcast(): void;
  stopAll(): void;
}

interface ScoreTrackMeta {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly trimGain: number;
  readonly fractureOnly: boolean;
}

const SCORE_BY_CUE_ID: ReadonlyMap<string, ScoreTrackMeta> = new Map(
  CAMPAIGN_SCORE_TRACKS.map((track) => [
    track.cueId,
    {
      id: track.id,
      title: track.title,
      url: resolveAssetUrl(track.assetPath),
      trimGain: 1,
      fractureOnly: track.unlockGate === 'fracture_only' || track.containsCompleteThreeNoteChime,
    },
  ])
);

const SCORE_META_BY_URL: ReadonlyMap<string, ScoreTrackMeta> = (() => {
  const map = new Map<string, ScoreTrackMeta>();
  for (const track of CAMPAIGN_SCORE_TRACKS) {
    const url = resolveAssetUrl(track.assetPath);
    map.set(url, {
      id: track.id,
      title: track.title,
      url,
      trimGain: 1,
      fractureOnly: track.unlockGate === 'fracture_only' || track.containsCompleteThreeNoteChime,
    });
  }
  for (const lib of NAMED_LIBRARY_SCORE_AUDIT) {
    const url = resolveAssetUrl(lib.assetPath);
    map.set(url, {
      id: lib.id,
      title: lib.title,
      url,
      trimGain: dbToLinearGain(lib.playbackGainTrimDb),
      fractureOnly: false,
    });
  }
  return map;
})();

const VOICE_BY_STEM: ReadonlyMap<string, string> = new Map(
  CAMPAIGN_VOICE_LINES.map((entry) => [entry.stem, entry.packagedPath])
);

const VALID_COMMAND_SET: ReadonlySet<string> = new Set<string>(CAMPAIGN_COMMANDS);

const HOME_AMBIENCE_PATH_BY_COMMAND: Readonly<Record<CampaignCommandId, string>> = Object.freeze({
  ironbloom: './assets/sfx/campaign/ironbloom_home_kettle_cards.mp3',
  glassbone: './assets/sfx/campaign/glassbone_hot_press_dry.mp3',
  chitin: './assets/sfx/campaign/chitin_filter_pipes_feet.mp3',
  aurelia: './assets/sfx/campaign/aurelia_home_draining_piano.mp3',
  rustborn: './assets/sfx/campaign/rustborn_gearbox_belt_sign.mp3',
});

const BROADCAST_BEAT_VOICE_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  'of-04-anyone-for-the-baths': 'voice:nine-driver:opening-baths',
  'b1-02-first-resonator': 'voice:salvager:b1-listen-for-bell',
  'b2-01-closed-section': 'voice:sweeper:b2-night-service',
  'b2-05-june-stop-number': 'voice:june:b2-stop-number',
  'b3-01-opening-exchange': 'voice:orris:b3-hearing-clear',
  'b3-02-aurelia-signal-break': 'voice:orris:b3-hearing-spire-breakup',
  'b3-04-porcelain-switch': 'voice:sunday:b3-ticket-601',
  'b3-06-very-big-car': 'voice:sweeper:b3-missed-visit',
});

function safeClamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function normalizeScoreRole(role: CampaignLiveScoreRole): CampaignScoreMixRole {
  return role === 'pressure' ? 'handoff' : role;
}

function humanizeTrackStem(stem: string): string {
  return stem
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .trim();
}

function createAudioElement(url: string): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  try {
    const el = new Audio(url);
    el.preload = 'auto';
    return el;
  } catch {
    return null;
  }
}

function safePlay(el: HTMLAudioElement, onReject?: () => void): void {
  try {
    const res = el.play();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {
        // Ignore autoplay policy or pruned-asset rejections gracefully; captions stay active.
        onReject?.();
      });
    }
  } catch {
    // Graceful silent fallback.
    onReject?.();
  }
}

function stopAudioElement(el: HTMLAudioElement | null): void {
  if (!el) return;
  try {
    el.pause();
    el.currentTime = 0;
  } catch {
    // Ignore media element cleanup errors.
  }
}

export function resolveDistrictAmbienceAssetPath(
  commandId: CampaignCommandId,
  kind: CampaignDistrictAmbienceKind = 'street'
): string {
  if (kind === 'joint_yard') {
    return './assets/sfx/campaign/core_socket_hum.mp3';
  }
  if (kind === 'foundry') {
    return './assets/sfx/campaign/cooling_steel_ticks.mp3';
  }
  if (kind === 'home') {
    return HOME_AMBIENCE_PATH_BY_COMMAND[commandId] ?? './assets/sfx/campaign/vesper_busy_street_bed.mp3';
  }
  return './assets/sfx/campaign/vesper_busy_street_bed.mp3';
}

export function resolveDistrictAmbienceUrl(
  commandId: CampaignCommandId,
  kind: CampaignDistrictAmbienceKind = 'street'
): string {
  return resolveAssetUrl(resolveDistrictAmbienceAssetPath(commandId, kind));
}

export function resolveCampaignVoiceLineUrl(voiceIdOrCueId: string): string | null {
  if (!voiceIdOrCueId) return null;

  const direct = VOICE_LINE_BY_ID.get(voiceIdOrCueId);
  if (direct) {
    return resolveCampaignVoiceUrl(direct.packagedPath);
  }

  if (voiceIdOrCueId.startsWith('comm:voice:')) {
    const byCommission = listCampaignVoicesByCommission(voiceIdOrCueId);
    if (byCommission.length > 0) {
      return resolveCampaignVoiceUrl(byCommission[0].packagedPath);
    }
    return null;
  }

  const byLineId = listCampaignVoicesByLineId(voiceIdOrCueId);
  if (byLineId.length > 0) {
    return resolveCampaignVoiceUrl(byLineId[0].packagedPath);
  }

  const byRegisterId = CAMPAIGN_VOICE_LINES.find((entry) => entry.narrativeRegisterId === voiceIdOrCueId);
  if (byRegisterId) {
    return resolveCampaignVoiceUrl(byRegisterId.packagedPath);
  }

  const normalized = voiceIdOrCueId.replace(/^\.\//, '');
  if (normalized.startsWith('assets/sfx/voices/') && normalized.endsWith('.mp3')) {
    return resolveCampaignVoiceUrl(normalized);
  }

  const cleanStem = normalized.endsWith('.mp3') ? normalized.slice(0, -4) : normalized;
  const stemPath = VOICE_BY_STEM.get(cleanStem);
  if (stemPath) {
    return resolveCampaignVoiceUrl(stemPath);
  }

  return null;
}

export function resolveCampaignCueMediaUrl(
  cueId: string,
  beatId?: string
): { readonly kind: 'score' | 'ambience' | 'sfx' | 'voice'; readonly url: string } | null {
  if (beatId && BROADCAST_BEAT_VOICE_OVERRIDES[beatId] && cueId.startsWith('comm:voice:')) {
    const line = VOICE_LINE_BY_ID.get(BROADCAST_BEAT_VOICE_OVERRIDES[beatId]);
    if (line) {
      return { kind: 'voice', url: resolveCampaignVoiceUrl(line.packagedPath) };
    }
  }

  const directVoice = VOICE_LINE_BY_ID.get(cueId);
  if (directVoice) {
    return { kind: 'voice', url: resolveCampaignVoiceUrl(directVoice.packagedPath) };
  }

  if (cueId.startsWith('comm:voice:')) {
    const lines = listCampaignVoicesByCommission(cueId);
    if (lines.length > 0) {
      return { kind: 'voice', url: resolveCampaignVoiceUrl(lines[0].packagedPath) };
    }
    return null;
  }

  if (cueId.startsWith('chime:2note:')) {
    const commandId = cueId.slice('chime:2note:'.length);
    if (VALID_COMMAND_SET.has(commandId)) {
      return {
        kind: 'sfx',
        url: resolveAssetUrl(`./assets/sfx/campaign/chime_2note_${commandId}.mp3`),
      };
    }
    return null;
  }

  if (cueId === 'chime:3note:fracture') {
    return {
      kind: 'sfx',
      url: resolveAssetUrl('./assets/sfx/campaign/chime_3note_fracture.mp3'),
    };
  }

  if (storyBellGain(cueId) !== undefined) {
    return { kind: 'sfx', url: resolveAssetUrl('./assets/sfx/campaign/bells/' + cueId.slice(5) + '.mp3') };
  }

  const directScore = SCORE_BY_CUE_ID.get(cueId);
  if (directScore) {
    return { kind: 'score', url: directScore.url };
  }

  if (cueId === 'audition:vesper-street-score') {
    return { kind: 'score', url: resolveAssetUrl('./assets/music/campaign/vesper-opening-nine.mp3') };
  }

  if (cueId.startsWith('music:')) {
    const trackId = cueId.slice('music:'.length);
    const resolved = resolveCampaignScoreTrack(trackId);
    if (resolved) {
      return { kind: 'score', url: resolved.url };
    }
    return { kind: 'score', url: resolveAssetUrl(`./assets/music/${trackId}.mp3`) };
  }

  if (cueId.startsWith('stinger:')) {
    const stingerId = cueId.slice('stinger:'.length);
    return { kind: 'sfx', url: resolveAssetUrl(`./assets/music/stingers/${stingerId}.mp3`) };
  }

  const sfxEntry = CAMPAIGN_SFX_CATALOG_MAP.get(cueId);
  if (sfxEntry) {
    return {
      kind: sfxEntry.category === 'ambience' ? 'ambience' : 'sfx',
      url: resolveCampaignSfxUrl(sfxEntry),
    };
  }

  if (cueId === 'sfx:amb_rain_metal')
    return { kind: 'ambience', url: resolveAssetUrl('./assets/sfx/amb_rain_metal.mp3') };

  if (cueId.startsWith('sfx:')) {
    const stem = cueId.slice('sfx:'.length);
    if (stem.startsWith('campaign/bells/') || stem === 'campaign/chime_3note_fracture') return null;
    return { kind: 'sfx', url: resolveAssetUrl(`./assets/sfx/${stem}.mp3`) };
  }

  return null;
}

interface ScoreDeckSlot {
  el: HTMLAudioElement | null;
  url: string | null;
  fadeGain: number;
  trimGain: number;
}

export function createCampaignLiveAudioPlayer(
  initialVolumes: CampaignAudioVolumes = {},
  options: CampaignLiveAudioPlayerOptions = {}
): CampaignLiveAudioPlayer {
  let muted = Boolean(initialVolumes.muted);
  let musicMuted = Boolean(initialVolumes.musicMuted);
  let paused = false;
  let masterVol = safeClamp(initialVolumes.master ?? 0.85, 0, 1);
  let musicVol = safeClamp(initialVolumes.music ?? 0.42, 0, 1);
  let sfxVol = safeClamp(initialVolumes.sfx ?? 0.72, 0, 1);
  let voiceVol = safeClamp(initialVolumes.voice ?? 0.92, 0, 1);
  let voiceSpeaking = false;
  let voiceSeq = 0;
  let fractureUnlocked = false;

  const crossfadeDurationMs = Math.max(0, Math.round(options.crossfadeMs ?? DEFAULT_SCORE_CROSSFADE_MS));
  const crossfadeStepMs = 50;

  const deckA: ScoreDeckSlot = { el: null, url: null, fadeGain: 0, trimGain: 1 };
  const deckB: ScoreDeckSlot = { el: null, url: null, fadeGain: 0, trimGain: 1 };
  let activeDeckKey: 'A' | 'B' = 'A';
  let activeTrackTitle: string | null = null;
  let crossfadeTimer: ReturnType<typeof setInterval> | null = null;

  let ambEl: HTMLAudioElement | null = null;
  let ambUrl: string | null = null;
  let voiceEl: HTMLAudioElement | null = null;
  let voiceUrl: string | null = null;
  const voiceQueue: string[] = [];
  let finishReplay: (() => void) | undefined;
  const releaseReplay = () => {
    const done = finishReplay;
    finishReplay = undefined;
    done?.();
  };
  let chimeEl: HTMLAudioElement | null = null;
  let chimeUrl: string | null = null;
  let chimeStartedAtBeat: string | null = null;
  const activeSfx = new Map<HTMLAudioElement, number | undefined>();
  const prepared = new Map<string, HTMLAudioElement>();
  const prepareStorySound = (cueId: string) => {
    const media = resolveCampaignCueMediaUrl(cueId);
    if (media?.kind !== 'sfx' || prepared.has(media.url)) return;
    const el = createAudioElement(media.url);
    if (el) prepared.set(media.url, el);
  };
  const takeSound = (url: string) => {
    const el = prepared.get(url) ?? createAudioElement(url);
    prepared.delete(url);
    return el;
  };
  let lastBeatId: string | null = null;
  let ambienceFade: ReturnType<typeof globalThis.setInterval> | null = null;
  let ambienceLevel = 1;
  let ambienceGain = DISTRICT_AMBIENCE_BASE_GAIN as number;
  const clearAmbienceFade = () => {
    if (ambienceFade !== null) globalThis.clearInterval(ambienceFade);
    ambienceFade = null;
  };

  const clearCrossfadeTimer = (): void => {
    if (crossfadeTimer !== null) {
      globalThis.clearInterval(crossfadeTimer);
      crossfadeTimer = null;
    }
  };

  const getActiveSlot = (): ScoreDeckSlot => (activeDeckKey === 'A' ? deckA : deckB);
  const getInactiveSlot = (): ScoreDeckSlot => (activeDeckKey === 'A' ? deckB : deckA);

  const silenceDeckSlot = (slot: ScoreDeckSlot): void => {
    stopAudioElement(slot.el);
    slot.el = null;
    slot.url = null;
    slot.fadeGain = 0;
    slot.trimGain = 1;
  };

  const applyVolumes = (): void => {
    // Keep the bed steady through breaths and between consecutive shots.
    // The rain measures -14 LUFS and the street -23.6. Their gains put both
    // about 16 dB below the -17.5 LUFS dialogue with equal slider settings.
    const cinematic = lastBeatId !== null;
    const duck = cinematic ? 0.37 : voiceSpeaking ? VOICE_SPEAKING_DUCK_FACTOR : 1.0;
    const masterEff = muted ? 0 : masterVol;
    const scoreEff = muted || musicMuted ? 0 : masterVol;

    for (const slot of [deckA, deckB]) {
      if (slot.el) {
        slot.el.volume = safeClamp(scoreEff * musicVol * slot.trimGain * slot.fadeGain * duck, 0, 1);
      }
    }
    if (ambEl) {
      ambEl.volume = safeClamp(
        masterEff * sfxVol * ambienceLevel * (cinematic ? ambienceGain : DISTRICT_AMBIENCE_BASE_GAIN * duck),
        0,
        1
      );
    }
    if (voiceEl) {
      voiceEl.volume = safeClamp(masterEff * voiceVol, 0, 1);
    }
    if (chimeEl) {
      const speechGain = chimeStartedAtBeat === FRACTURE_STAGE5_CHIME_PROOF_ID ? 0.61 : 0.39;
      chimeEl.volume = safeClamp(masterEff * sfxVol * (cinematic ? speechGain : 0.84), 0, 1);
    }
    for (const [sfx, gain] of activeSfx) {
      sfx.volume = safeClamp(masterEff * sfxVol * (gain ?? (cinematic ? 0.22 : voiceSpeaking ? 0.38 : 0.78)), 0, 1);
    }
  };

  const inferScoreMetaForUrl = (url: string, explicitTitle?: string, explicitTrimGain?: number): ScoreTrackMeta => {
    const known = SCORE_META_BY_URL.get(url);
    if (known) {
      return {
        ...known,
        title: explicitTitle ?? known.title,
        trimGain: explicitTrimGain ?? known.trimGain,
      };
    }
    const match = /\/([^/?#]+)\.mp3(?:[?#]|$)/i.exec(url);
    const fallbackTitle = explicitTitle ?? (match ? humanizeTrackStem(match[1]) : 'Campaign Score');
    return {
      id: match?.[1] ?? url,
      title: fallbackTitle,
      url,
      trimGain: explicitTrimGain ?? 1,
      fractureOnly: false,
    };
  };

  const playScoreUrl = (url: string, explicitTitle?: string, explicitTrimGain?: number): void => {
    const meta = inferScoreMetaForUrl(url, explicitTitle, explicitTrimGain);
    const currentSlot = getActiveSlot();

    if (currentSlot.url === url) {
      activeTrackTitle = meta.title;
      currentSlot.trimGain = meta.trimGain;
      if (crossfadeTimer === null) {
        currentSlot.fadeGain = 1;
      }
      applyVolumes();
      if (!paused && currentSlot.el && currentSlot.el.paused) {
        safePlay(currentSlot.el);
      }
      return;
    }

    // First score load when both decks are idle: load directly onto deckA with zero delay.
    if (currentSlot.url === null && getInactiveSlot().url === null) {
      activeDeckKey = 'A';
      activeTrackTitle = meta.title;
      deckA.url = url;
      deckA.trimGain = meta.trimGain;
      deckA.fadeGain = 1;
      deckA.el = createAudioElement(url);
      if (deckA.el) {
        deckA.el.loop = true;
        applyVolumes();
        if (!paused) safePlay(deckA.el);
      }
      return;
    }

    // Dual-deck transition: cancel any prior ramp and silence the older inactive deck so at most 2 decks overlap.
    clearCrossfadeTimer();
    const outgoingSlot = getActiveSlot();
    const incomingSlot = getInactiveSlot();
    silenceDeckSlot(incomingSlot);

    activeDeckKey = activeDeckKey === 'A' ? 'B' : 'A';
    activeTrackTitle = meta.title;

    incomingSlot.url = url;
    incomingSlot.trimGain = meta.trimGain;
    incomingSlot.el = createAudioElement(url);
    if (incomingSlot.el) {
      incomingSlot.el.loop = true;
    }

    const canCrossfade = Boolean(
      outgoingSlot.el &&
      incomingSlot.el &&
      !paused &&
      !outgoingSlot.el.paused &&
      outgoingSlot.fadeGain > 0.01 &&
      crossfadeDurationMs > 0
    );

    if (!canCrossfade) {
      silenceDeckSlot(outgoingSlot);
      incomingSlot.fadeGain = 1;
      applyVolumes();
      if (!paused && incomingSlot.el) {
        safePlay(incomingSlot.el);
      }
      return;
    }

    const startOutgoingFade = outgoingSlot.fadeGain;
    incomingSlot.fadeGain = 0;
    applyVolumes();
    if (incomingSlot.el) {
      safePlay(incomingSlot.el);
    }

    const totalSteps = Math.max(1, Math.round(crossfadeDurationMs / crossfadeStepMs));
    let step = 0;
    crossfadeTimer = globalThis.setInterval(() => {
      if (paused) return;
      step += 1;
      if (step >= totalSteps) {
        clearCrossfadeTimer();
        silenceDeckSlot(outgoingSlot);
        incomingSlot.fadeGain = 1;
        applyVolumes();
        return;
      }
      const progress = step / totalSteps;
      outgoingSlot.fadeGain = startOutgoingFade * Math.cos(progress * Math.PI * 0.5);
      incomingSlot.fadeGain = Math.sin(progress * Math.PI * 0.5);
      applyVolumes();
    }, crossfadeStepMs);
    (crossfadeTimer as unknown as { unref?: () => void })?.unref?.();
  };

  const playResolvedScoreTrack = (track: ResolvedScoreTrack): void => {
    playScoreUrl(track.url, track.title, dbToLinearGain(track.playbackGainTrimDb));
  };

  const playAmbienceUrl = (url: string): void => {
    if (ambUrl === url && ambEl) {
      applyVolumes();
      if (!paused && ambEl.paused) safePlay(ambEl);
      return;
    }
    clearAmbienceFade();
    stopAudioElement(ambEl);
    ambEl = createAudioElement(url);
    ambUrl = url;
    if (!ambEl) return;
    ambEl.loop = true;
    ambienceGain = url.endsWith('/amb_rain_metal.mp3') ? 0.098 : 0.29;
    ambienceLevel = lastBeatId ? 0 : 1;
    if (ambienceLevel === 0) {
      let step = 0;
      ambienceFade = globalThis.setInterval(() => {
        if (paused) return;
        step++;
        ambienceLevel = (1 - Math.cos((Math.PI * step) / 20)) / 2;
        if (step >= 20) clearAmbienceFade();
        applyVolumes();
      }, 40);
    }
    applyVolumes();
    if (!paused) safePlay(ambEl);
  };

  const startVoiceUrlImmediate = (url: string, onFinish?: () => void, startMs = 0): boolean => {
    releaseReplay();
    const seq = ++voiceSeq;
    stopAudioElement(voiceEl);
    voiceEl = createAudioElement(url);
    voiceUrl = voiceEl ? url : null;
    if (!voiceEl) {
      voiceQueue.length = 0;
      voiceSpeaking = false;
      applyVolumes();
      return false;
    }
    // HTMLMediaElement remembers a seek made before metadata is ready.
    if (startMs > 0) voiceEl.currentTime = startMs / 1000;
    voiceSpeaking = true;
    finishReplay = onFinish;
    applyVolumes();
    const onDone = () => {
      if (seq !== voiceSeq) return;
      releaseReplay();
      voiceEl = null;
      voiceUrl = null;
      const nextQueued = voiceQueue.shift();
      if (nextQueued) {
        startVoiceUrlImmediate(nextQueued);
        return;
      }
      voiceSpeaking = false;
      applyVolumes();
    };
    voiceEl.addEventListener?.('ended', onDone, { once: true });
    voiceEl.addEventListener?.('error', onDone, { once: true });
    if (!paused || onFinish) {
      safePlay(voiceEl, onDone);
    }
    return true;
  };

  const playVoiceUrl = (url: string, interrupt = false, startMs = 0): boolean => {
    if (interrupt || finishReplay) {
      voiceQueue.length = 0;
      return startVoiceUrlImmediate(url, undefined, startMs);
    }
    if (voiceSpeaking && voiceEl) {
      const tailUrl = voiceQueue.length > 0 ? voiceQueue[voiceQueue.length - 1] : voiceUrl;
      if (tailUrl !== url && voiceQueue.length < 4) {
        voiceQueue.push(url);
      }
      return true;
    }
    return startVoiceUrlImmediate(url);
  };

  const playChimeUrl = (url: string, beatContextId?: string): void => {
    // Prevent duplicate stacking when both a beat cue list and an explicit chime call fire on the same beat.
    if (
      chimeUrl === url &&
      chimeEl &&
      !chimeEl.paused &&
      !chimeEl.ended &&
      ((beatContextId && chimeStartedAtBeat === beatContextId) || (chimeEl.currentTime ?? 0) < 0.25)
    ) {
      return;
    }
    stopAudioElement(chimeEl);
    chimeUrl = url;
    chimeStartedAtBeat = beatContextId ?? lastBeatId;
    chimeEl = takeSound(url);
    if (!chimeEl) return;
    const current = chimeEl;
    applyVolumes();
    const cleanup = () => {
      if (chimeEl === current) {
        chimeEl = null;
        chimeUrl = null;
        chimeStartedAtBeat = null;
      }
    };
    current.addEventListener?.('ended', cleanup, { once: true });
    current.addEventListener?.('error', cleanup, { once: true });
    if (!paused) {
      safePlay(current, cleanup);
    }
  };

  const playSfxUrl = (url: string, gain?: number): void => {
    const el = takeSound(url);
    if (!el) return;
    activeSfx.set(el, gain);
    applyVolumes();
    const cleanup = () => {
      activeSfx.delete(el);
    };
    el.addEventListener?.('ended', cleanup, { once: true });
    el.addEventListener?.('error', cleanup, { once: true });
    if (!paused) {
      safePlay(el, cleanup);
    }
  };

  const isChimeCueId = (cueId: string): boolean => cueId.startsWith('chime:2note:') || cueId === 'chime:3note:fracture';

  const playCue = (cueId: string, beatId?: string): void => {
    // Strictly honor #328 / #402: never allow the 3-note chime or Fracture coda before Stage 5 unlock.
    if (cueId === 'bell:third' && (!fractureUnlocked || lastBeatId !== 'yard-5')) return;
    if (cueId === 'chime:3note:fracture' && !fractureUnlocked) {
      return;
    }
    if (cueId === 'comm:score:fracture-containment-coda' && !fractureUnlocked) {
      return;
    }
    const media = resolveCampaignCueMediaUrl(cueId, beatId);
    if (!media) return;
    if (media.kind === 'score') {
      playScoreUrl(media.url);
    } else if (media.kind === 'ambience') {
      playAmbienceUrl(media.url);
    } else if (media.kind === 'voice') {
      playVoiceUrl(media.url);
    } else if (isChimeCueId(cueId)) {
      playChimeUrl(media.url, beatId);
    } else {
      playSfxUrl(media.url, cueId === HARBOR_LIFTOFF ? 0.31 : storyBellGain(cueId));
    }
  };

  const playBroadcastBeat = (beat: CampaignBroadcastBeatAudioInput): void => {
    if (beat.id === lastBeatId) return;
    lastBeatId = beat.id;
    // Each scene master contains both the narrator and its cast in dialogue order.
    // Earlier standalone readings must not interrupt it.
    if (beat.speechPath) playVoiceUrl(resolveAssetUrl(beat.speechPath), true, beat.startMs);
    let voiceFired = Boolean(beat.speechPath);
    let bed: string | null = null;
    for (const cueId of beat.audioCueIds) {
      if (cueId === 'chime:3note:fracture' || cueId.startsWith('bell:')) continue;
      let resolvedBeatVoiceCueId = cueId;
      if (beat.id === 'b3-06-very-big-car' && cueId.startsWith('comm:voice:') && beat.aureliaVisit2LimoDriven) {
        resolvedBeatVoiceCueId = 'voice:sweeper:b3-visited-by-june';
      }
      const media = resolveCampaignCueMediaUrl(resolvedBeatVoiceCueId, beat.id);
      if (!media) continue;
      if (media.kind === 'voice') {
        if (voiceFired) continue;
        // Only trigger voice on beats that explicitly have a mapped line or direct voice cue.
        if (resolvedBeatVoiceCueId.startsWith('comm:voice:') && !BROADCAST_BEAT_VOICE_OVERRIDES[beat.id]) {
          continue;
        }
        voiceFired = true;
        playVoiceUrl(media.url, true);
      } else if (media.kind === 'score') {
        playScoreUrl(media.url);
      } else if (media.kind === 'ambience') {
        bed = media.url;
      } else if (isChimeCueId(cueId)) {
        playChimeUrl(media.url, beat.id);
      } else {
        playSfxUrl(media.url);
      }
    }
    if (bed) playAmbienceUrl(bed);
  };

  const playMissionScore = (commandId: CampaignCommandId, role: CampaignLiveScoreRole = 'quiet'): void => {
    const normRole = normalizeScoreRole(role);
    const profile = COMMAND_SCORE_MIX_PROFILES[commandId];
    const slot = profile[normRole] ?? profile.briefing ?? profile.quiet;
    const resolved = resolveCampaignScoreTrack(slot.primaryTrackId);
    if (resolved) {
      playResolvedScoreTrack(resolved);
    }
  };

  const playSceneScore = (sceneId: string, commandId: CampaignCommandId, role?: CampaignLiveScoreRole): void => {
    const normRole = role !== undefined ? normalizeScoreRole(role) : undefined;
    const allowFractureCoda = fractureUnlocked || (sceneId === SHARED_ENDING_SCENE_ID && normRole === 'fracture');

    if (normRole === undefined) {
      if (sceneId === SHARED_ENDING_SCENE_ID && !allowFractureCoda) {
        const relay = resolveScoreTrackForRole(commandId, 'handoff', { sceneId });
        if (relay.ok) {
          playResolvedScoreTrack(relay.track);
          return;
        }
      }
      const sceneRes = resolveScoreTrackForScene(sceneId, commandId, {
        fractureUnlocked: allowFractureCoda,
      });
      if (sceneRes.ok) {
        playResolvedScoreTrack(sceneRes.track);
        return;
      }
      playMissionScore(commandId, 'quiet');
      return;
    }

    // Check if the scene has an explicit spotted track matching the requested mix role.
    const sceneRes = resolveScoreTrackForScene(sceneId, commandId, {
      fractureUnlocked: allowFractureCoda,
    });
    if (sceneRes.ok && (sceneRes.role === normRole || sceneRes.track.mixRole === normRole)) {
      if (!sceneRes.track.containsCompleteThreeNoteChime || allowFractureCoda) {
        playResolvedScoreTrack(sceneRes.track);
        return;
      }
    }

    const spottedLibrary = NAMED_LIBRARY_SCORE_AUDIT.find(
      (entry) => entry.defaultMixRole === normRole && entry.scenes.includes(sceneId)
    );
    if (spottedLibrary) {
      const resolvedLib = resolveCampaignScoreTrack(spottedLibrary.id);
      if (resolvedLib) {
        playResolvedScoreTrack(resolvedLib);
        return;
      }
    }

    const roleRes = resolveScoreTrackForRole(commandId, normRole, {
      sceneId,
      fractureUnlocked: allowFractureCoda,
    });
    if (roleRes.ok) {
      playResolvedScoreTrack(roleRes.track);
      return;
    }

    // Safe pre-Fracture fallback if 'fracture' role was requested before Stage 5 unlock.
    if (normRole === 'fracture') {
      const safeAlt = resolveCampaignScoreTrack('tectonic-fracture');
      if (safeAlt) {
        playResolvedScoreTrack(safeAlt);
        return;
      }
    }

    playMissionScore(commandId, normRole);
  };

  const playCommandChime = (commandId: CampaignCommandId): void => {
    if (!VALID_COMMAND_SET.has(commandId)) return;
    const url = resolveAssetUrl(`./assets/sfx/campaign/chime_2note_${commandId}.mp3`);
    playChimeUrl(url, lastBeatId ?? undefined);
  };

  const playFractureThreeNoteChime = (proofStageId: string): boolean => {
    if (proofStageId !== FRACTURE_STAGE5_CHIME_PROOF_ID) {
      return false;
    }
    fractureUnlocked = true;
    const url = resolveAssetUrl('./assets/sfx/campaign/chime_3note_fracture.mp3');
    playChimeUrl(url, FRACTURE_STAGE5_CHIME_PROOF_ID);
    return true;
  };

  const playDistrictAmbience = (commandId: CampaignCommandId, kind: CampaignDistrictAmbienceKind = 'street'): void => {
    const url = resolveDistrictAmbienceUrl(commandId, kind);
    playAmbienceUrl(url);
  };

  const playVoiceLine = (voiceIdOrCueId: string, voiceOpts?: { readonly interrupt?: boolean }): boolean => {
    const url = resolveCampaignVoiceLineUrl(voiceIdOrCueId);
    if (!url) return false;
    return playVoiceUrl(url, Boolean(voiceOpts?.interrupt));
  };

  const stopAmbience = (): void => {
    clearAmbienceFade();
    stopAudioElement(ambEl);
    ambEl = null;
    ambUrl = null;
  };

  const stopSpeech = (): void => {
    voiceSeq += 1;
    voiceQueue.length = 0;
    stopAudioElement(voiceEl);
    voiceEl = null;
    voiceUrl = null;
    voiceSpeaking = false;
    releaseReplay();
  };

  const playRecording: PlayCampaignRecording = (url, onFinish) => {
    if (muted || !masterVol || !voiceVol) return null;
    voiceQueue.length = 0;
    if (!startVoiceUrlImmediate(url, onFinish) || !finishReplay) return null;
    const seq = voiceSeq;
    return () => {
      if (voiceSeq !== seq || !finishReplay) return;
      stopSpeech();
      applyVolumes();
    };
  };

  const stopBroadcast = (): void => {
    lastBeatId = null;
    stopSpeech();
    stopAmbience();
    stopAudioElement(chimeEl);
    chimeEl = null;
    chimeUrl = null;
    chimeStartedAtBeat = null;
    for (const sfx of activeSfx.keys()) stopAudioElement(sfx);
    activeSfx.clear();
    applyVolumes();
  };

  const stopAll = (): void => {
    stopBroadcast();
    prepared.clear();
    clearCrossfadeTimer();
    silenceDeckSlot(deckA);
    silenceDeckSlot(deckB);
    activeDeckKey = 'A';
    activeTrackTitle = null;
  };

  const setPaused = (nextPaused: boolean): void => {
    if (paused === Boolean(nextPaused)) return;
    paused = Boolean(nextPaused);
    const channels = [deckA.el, deckB.el, ambEl, voiceEl, chimeEl, ...activeSfx.keys()];
    for (const ch of channels) {
      if (!ch) continue;
      try {
        if (paused) ch.pause();
        else if (!ch.ended) safePlay(ch);
      } catch {
        // Ignore media state errors.
      }
    }
  };

  return {
    setMuted: (nextMuted: boolean) => {
      muted = Boolean(nextMuted);
      applyVolumes();
    },
    setMusicMuted: (nextMusicMuted: boolean) => {
      musicMuted = Boolean(nextMusicMuted);
      applyVolumes();
    },
    setPaused,
    setVolumes: (volumes: CampaignAudioVolumes) => {
      if (volumes.master !== undefined) masterVol = safeClamp(volumes.master, 0, 1);
      if (volumes.music !== undefined) musicVol = safeClamp(volumes.music, 0, 1);
      if (volumes.sfx !== undefined) sfxVol = safeClamp(volumes.sfx, 0, 1);
      if (volumes.voice !== undefined) voiceVol = safeClamp(volumes.voice, 0, 1);
      if (volumes.muted !== undefined) muted = Boolean(volumes.muted);
      if (volumes.musicMuted !== undefined) musicMuted = Boolean(volumes.musicMuted);
      applyVolumes();
    },
    getActiveTrackTitle: () => activeTrackTitle,
    playBroadcastBeat,
    hasFieldSpeech: () =>
      !muted && masterVol * voiceVol > 0 && !paused && !finishReplay && lastBeatId === null && voiceSpeaking,
    getBroadcastTimeMs: () =>
      lastBeatId && voiceEl && !voiceEl.ended && !voiceEl.error ? Math.floor(voiceEl.currentTime * 1000) : null,
    playRecording,
    playMissionScore,
    playSceneScore,
    playCommandChime,
    playFractureThreeNoteChime,
    playDistrictAmbience,
    playVoiceLine,
    prepareStorySound,
    playCue: (cueId: string) => playCue(cueId),
    stopAmbience,
    stopBroadcast,
    stopAll,
  };
}
