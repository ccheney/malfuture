/**
 * Live Browser & Desktop Audio Playback Bridge for MALFUTURE: The Last District.
 *
 * Plays packaged local campaign MP3s (`assets/music/campaign/`, `assets/sfx/campaign/`,
 * `assets/sfx/voices/en/campaign/`, plus audited `assets/music/` and `assets/sfx/` tracks)
 * through `resolveAssetUrl` with zero remote URLs and graceful silent degradation when
 * audio is muted, unavailable, or pruned in slim non-English desktop builds.
 */

import { resolveAssetUrl } from '../assetUrl.js';
import type { CampaignCommandId } from './audioTypes.js';
import {
  CAMPAIGN_SCORE_TRACKS,
  COMMAND_SCORE_MIX_PROFILES,
  resolveCampaignScoreTrack,
  type CampaignScoreMixRole,
} from './scoreCatalog.js';
import { CAMPAIGN_SFX_CATALOG_MAP, resolveCampaignSfxUrl } from './sfxCatalog.js';
import { VOICE_LINE_BY_ID, listCampaignVoicesByCommission, resolveCampaignVoiceUrl } from './voiceCatalog.js';

export interface CampaignAudioVolumes {
  readonly master?: number;
  readonly music?: number;
  readonly sfx?: number;
  readonly voice?: number;
}

export interface CampaignBroadcastBeatAudioInput {
  readonly id: string;
  readonly audioCueIds: readonly string[];
}

export interface CampaignLiveAudioPlayer {
  setMuted(muted: boolean): void;
  setPaused(paused: boolean): void;
  setVolumes(volumes: CampaignAudioVolumes): void;
  playBroadcastBeat(beat: CampaignBroadcastBeatAudioInput): void;
  playMissionScore(commandId: CampaignCommandId, role?: CampaignScoreMixRole): void;
  playCue(cueId: string): void;
  stopBroadcast(): void;
  stopAll(): void;
}

const SCORE_BY_CUE_ID: ReadonlyMap<string, string> = new Map(
  CAMPAIGN_SCORE_TRACKS.map((track) => [track.cueId, track.assetPath])
);

const BROADCAST_BEAT_VOICE_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  'of-04-anyone-for-the-baths': 'voice:nine-driver:opening-baths',
  'b1-02-first-resonator': 'voice:salvager:b1-listen-for-bell',
  'b2-01-closed-section': 'voice:sweeper:b2-night-service',
  'b2-05-june-stop-number': 'voice:june:b2-stop-number',
  'b3-01-opening-exchange': 'voice:orris:b3-hearing-clear',
  'b3-02-aurelia-signal-break': 'voice:orris:b3-hearing-spire-breakup',
});

function safeClamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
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

function safePlay(el: HTMLAudioElement): void {
  try {
    const res = el.play();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {
        // Ignore autoplay policy or pruned-asset rejections gracefully; captions stay active.
      });
    }
  } catch {
    // Graceful silent fallback.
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

  const directScore = SCORE_BY_CUE_ID.get(cueId);
  if (directScore) {
    return { kind: 'score', url: resolveAssetUrl(directScore) };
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

  const sfxEntry = CAMPAIGN_SFX_CATALOG_MAP.get(cueId);
  if (sfxEntry) {
    return {
      kind: sfxEntry.category === 'ambience' ? 'ambience' : 'sfx',
      url: resolveCampaignSfxUrl(sfxEntry),
    };
  }

  if (cueId.startsWith('sfx:')) {
    const stem = cueId.slice('sfx:'.length);
    return { kind: 'sfx', url: resolveAssetUrl(`./assets/sfx/${stem}.mp3`) };
  }

  return null;
}

export function createCampaignLiveAudioPlayer(initialVolumes: CampaignAudioVolumes = {}): CampaignLiveAudioPlayer {
  let muted = false;
  let paused = false;
  let masterVol = safeClamp(initialVolumes.master ?? 0.85, 0, 1);
  let musicVol = safeClamp(initialVolumes.music ?? 0.42, 0, 1);
  let sfxVol = safeClamp(initialVolumes.sfx ?? 0.72, 0, 1);
  let voiceVol = safeClamp(initialVolumes.voice ?? 0.92, 0, 1);
  let voiceSpeaking = false;

  let scoreEl: HTMLAudioElement | null = null;
  let scoreUrl: string | null = null;
  let ambEl: HTMLAudioElement | null = null;
  let ambUrl: string | null = null;
  let voiceEl: HTMLAudioElement | null = null;
  const activeSfx = new Set<HTMLAudioElement>();
  let lastBeatId: string | null = null;

  const applyVolumes = (): void => {
    const duck = voiceSpeaking ? 0.55 : 1.0;
    const mEff = muted ? 0 : masterVol;
    if (scoreEl) scoreEl.volume = safeClamp(mEff * musicVol * duck, 0, 1);
    if (ambEl) ambEl.volume = safeClamp(mEff * sfxVol * 0.36 * duck, 0, 1);
    if (voiceEl) voiceEl.volume = safeClamp(mEff * voiceVol, 0, 1);
    for (const sfx of activeSfx) {
      sfx.volume = safeClamp(mEff * sfxVol * 0.78, 0, 1);
    }
  };

  const playScoreUrl = (url: string): void => {
    if (scoreUrl === url && scoreEl) {
      applyVolumes();
      if (!paused && scoreEl.paused) safePlay(scoreEl);
      return;
    }
    stopAudioElement(scoreEl);
    scoreEl = createAudioElement(url);
    scoreUrl = url;
    if (!scoreEl) return;
    scoreEl.loop = true;
    applyVolumes();
    if (!paused) safePlay(scoreEl);
  };

  const playAmbienceUrl = (url: string): void => {
    if (ambUrl === url && ambEl) {
      applyVolumes();
      if (!paused && ambEl.paused) safePlay(ambEl);
      return;
    }
    stopAudioElement(ambEl);
    ambEl = createAudioElement(url);
    ambUrl = url;
    if (!ambEl) return;
    ambEl.loop = true;
    applyVolumes();
    if (!paused) safePlay(ambEl);
  };

  const playVoiceUrl = (url: string): void => {
    stopAudioElement(voiceEl);
    voiceSpeaking = false;
    voiceEl = createAudioElement(url);
    if (!voiceEl) {
      applyVolumes();
      return;
    }
    voiceSpeaking = true;
    applyVolumes();
    const onDone = () => {
      voiceSpeaking = false;
      applyVolumes();
    };
    voiceEl.addEventListener('ended', onDone, { once: true });
    voiceEl.addEventListener('error', onDone, { once: true });
    if (!paused) safePlay(voiceEl);
  };

  const playSfxUrl = (url: string): void => {
    const el = createAudioElement(url);
    if (!el) return;
    activeSfx.add(el);
    applyVolumes();
    const cleanup = () => {
      activeSfx.delete(el);
    };
    el.addEventListener('ended', cleanup, { once: true });
    el.addEventListener('error', cleanup, { once: true });
    if (!paused) safePlay(el);
  };

  const playCue = (cueId: string, beatId?: string): void => {
    const media = resolveCampaignCueMediaUrl(cueId, beatId);
    if (!media) return;
    if (media.kind === 'score') {
      playScoreUrl(media.url);
    } else if (media.kind === 'ambience') {
      playAmbienceUrl(media.url);
    } else if (media.kind === 'voice') {
      playVoiceUrl(media.url);
    } else {
      playSfxUrl(media.url);
    }
  };

  const playBroadcastBeat = (beat: CampaignBroadcastBeatAudioInput): void => {
    if (beat.id === lastBeatId) return;
    lastBeatId = beat.id;
    let voiceFired = false;
    for (const cueId of beat.audioCueIds) {
      const media = resolveCampaignCueMediaUrl(cueId, beat.id);
      if (!media) continue;
      if (media.kind === 'voice') {
        if (voiceFired) continue;
        // Only trigger voice on beats that explicitly have a mapped line or direct voice cue.
        if (cueId.startsWith('comm:voice:') && !BROADCAST_BEAT_VOICE_OVERRIDES[beat.id]) {
          continue;
        }
        voiceFired = true;
        playVoiceUrl(media.url);
      } else if (media.kind === 'score') {
        playScoreUrl(media.url);
      } else if (media.kind === 'ambience') {
        playAmbienceUrl(media.url);
      } else {
        playSfxUrl(media.url);
      }
    }
  };

  const playMissionScore = (commandId: CampaignCommandId, role: CampaignScoreMixRole = 'quiet'): void => {
    const profile = COMMAND_SCORE_MIX_PROFILES[commandId];
    const slot = profile[role] ?? profile.briefing ?? profile.quiet;
    const resolved = resolveCampaignScoreTrack(slot.primaryTrackId);
    if (resolved) {
      playScoreUrl(resolved.url);
    }
  };

  const stopBroadcast = (): void => {
    lastBeatId = null;
    stopAudioElement(voiceEl);
    voiceEl = null;
    voiceSpeaking = false;
    stopAudioElement(ambEl);
    ambEl = null;
    ambUrl = null;
    for (const sfx of activeSfx) stopAudioElement(sfx);
    activeSfx.clear();
    applyVolumes();
  };

  const stopAll = (): void => {
    stopBroadcast();
    stopAudioElement(scoreEl);
    scoreEl = null;
    scoreUrl = null;
  };

  const setPaused = (nextPaused: boolean): void => {
    paused = Boolean(nextPaused);
    const channels = [scoreEl, ambEl, voiceEl, ...activeSfx];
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
    setPaused,
    setVolumes: (volumes: CampaignAudioVolumes) => {
      if (volumes.master !== undefined) masterVol = safeClamp(volumes.master, 0, 1);
      if (volumes.music !== undefined) musicVol = safeClamp(volumes.music, 0, 1);
      if (volumes.sfx !== undefined) sfxVol = safeClamp(volumes.sfx, 0, 1);
      if (volumes.voice !== undefined) voiceVol = safeClamp(volumes.voice, 0, 1);
      applyVolumes();
    },
    playBroadcastBeat,
    playMissionScore,
    playCue: (cueId: string) => playCue(cueId),
    stopBroadcast,
    stopAll,
  };
}
