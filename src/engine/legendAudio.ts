import { LEGENDS } from '../game/legendRoster.js';
import type { Legend } from '../game/sim/legends.js';
import type { FactionId } from '../game/types.js';
import { resolveAssetUrl } from './assetUrl.js';
import type { AudioEngine } from './audio.js';

type Mixer = Pick<
  AudioEngine,
  | 'ctx'
  | 'voiceGain'
  | 'sfxGain'
  | 'announcing'
  | 'muted'
  | 'legendVoiceEnabled'
  | 'setVoiceDucking'
  | 'factionVoiceOutput'
>;
type Cue = 'select' | 'alternate' | 'awaken' | 'signature';
type Pending = { cue: Cue; until: number };
type Playing = { source: AudioBufferSourceNode; gain: GainNode };
type Bus = 'voice' | 'effect';
const selectionCues = ['select', 'alternate'] as const;
const cues = [...selectionCues, 'awaken', 'signature', 'fx'] as const;

function voiceKey(faction: FactionId, cue: Cue, awakened: boolean) {
  const chorus = faction === 'chitin' && awakened && (cue === 'select' || cue === 'alternate');
  return faction + (chorus ? '-awakened-' : '-') + cue;
}

function fadeOut(track: Playing | undefined) {
  if (!track) return;
  const now = track.source.context.currentTime;
  track.gain.gain.cancelScheduledValues(now);
  track.gain.gain.setTargetAtTime(0, now, 0.008);
  track.source.stop(now + 0.05);
}

// The masters contain the character performances, including both versions
// of Tik. In a mission the radio applies the same faction chain as field calls.
export class LegendAudio {
  private readonly mixer: Mixer;
  private readonly clips = new Map<string, Promise<AudioBuffer | null>>();
  private readonly playing: Partial<Record<Bus, Playing>> = {};
  private faction?: FactionId;
  private context?: AudioContext;
  private id = 0;
  private core = 0;
  private ready: number[] = [];
  private selected = false;
  private alternate = false;
  private lastSelection = -Infinity;
  private pending?: Pending;
  private soundToken = 0;
  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  private stop(bus: Bus) {
    if (!this.playing[bus]) return;
    fadeOut(this.playing[bus]);
    if (bus === 'voice' && !this.mixer.announcing) this.mixer.setVoiceDucking(false);
    delete this.playing[bus];
  }
  private silence() {
    this.pending = undefined;
    this.soundToken++;
    this.stop('voice');
    this.stop('effect');
  }
  reset() {
    this.silence();
    this.id = this.core = 0;
    this.selected = this.alternate = false;
    this.lastSelection = -Infinity;
    this.faction = undefined;
    this.ready = [];
  }
  private clip(key: string, ctx: AudioContext) {
    const cached = this.clips.get(key);
    if (cached) return cached;
    const result = fetch(resolveAssetUrl('./assets/sfx/legends/' + key + '.mp3'))
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((bytes) => (bytes ? ctx.decodeAudioData(bytes) : null))
      .catch(() => null);
    void result.then((buffer) => {
      if (!buffer && this.clips.get(key) === result) this.clips.delete(key);
    });
    this.clips.set(key, result);
    return result;
  }
  private prepare(faction: FactionId, ctx: AudioContext) {
    if (this.context !== ctx) {
      this.clips.clear();
      this.context = ctx;
      this.faction = undefined;
    }
    if (this.faction === faction) return;
    this.faction = faction;
    const keys = [...cues.map((c) => faction + '-' + c), 'core-fx'];
    if (faction === 'chitin') keys.push(...selectionCues.map((cue) => voiceKey(faction, cue, true)));
    for (const key of keys) void this.clip(key, ctx);
  }
  private play(key: string, bus: Bus, volume: number, delay = 0, transmitter?: FactionId, selectionAt?: number) {
    const ctx = this.mixer.ctx;
    if (!ctx) return;
    const token = this.soundToken;
    const requested = ctx.currentTime;
    void this.clip(key, ctx).then((buffer) => {
      const out = bus === 'voice' ? this.mixer.voiceGain : this.mixer.sfxGain;
      if (
        !buffer ||
        !out ||
        token !== this.soundToken ||
        ctx !== this.mixer.ctx ||
        ctx.state !== 'running' ||
        ctx.currentTime - requested > 0.85 ||
        this.mixer.muted
      )
        return;
      if (bus === 'voice' && (!this.mixer.legendVoiceEnabled || this.mixer.announcing)) return;
      if ((key.endsWith('-select') || key.endsWith('-alternate')) && !this.selected) return;
      let route;
      if (transmitter) {
        try {
          route = this.mixer.factionVoiceOutput(transmitter);
        } catch {
          return;
        }
        if (!route || route.context !== ctx) return;
      }
      this.stop(bus);
      const source = ctx.createBufferSource(),
        gain = ctx.createGain();
      source.buffer = buffer;
      if (route) source.playbackRate.value = route.playbackRate;
      gain.gain.value = volume;
      source.connect(gain);
      gain.connect(route?.bus ?? out);
      this.playing[bus] = { source, gain };
      if (bus === 'voice') this.mixer.setVoiceDucking(true, { sfxFactor: 0.8, musicFactor: 0.72 });
      source.onended = () => {
        if (this.playing[bus]?.source === source) {
          delete this.playing[bus];
          if (bus === 'voice' && !this.mixer.announcing) this.mixer.setVoiceDucking(false);
        }
        source.disconnect();
        gain.disconnect();
      };
      source.start(ctx.currentTime + delay);
      if (selectionAt !== undefined) {
        this.alternate = !this.alternate;
        this.lastSelection = selectionAt;
      }
    });
  }
  // Compare scalar copies of the last authoritative state. A guest gets a new
  // object on each snapshot. A refused order, pause or restored save is silent.
  sync(l: Legend | undefined, selected: boolean, enabled: boolean, now: number, inMission = false) {
    if (!l) {
      if (this.id || this.faction) this.reset();
      return;
    }
    const continuing = !!l.id && l.id === this.id;
    const woke = continuing && !!l.core && !this.core;
    const last = LEGENDS[l.faction].actions.length - 1;
    let action = -1;
    for (let i = 0; i <= last; i++) {
      if (continuing && l.ready[i] > this.ready[i] && l.ready[i] > now) action = i;
      this.ready[i] = l.ready[i];
    }
    const picked = selected && !this.selected;
    this.selected = selected;
    this.id = l.id;
    this.core = l.core;
    const { ctx, muted, announcing, legendVoiceEnabled } = this.mixer;
    if (!ctx || !enabled || muted || ctx.state !== 'running' || !l.id) {
      this.silence();
      return;
    }
    this.prepare(l.faction, ctx);
    if (announcing || !legendVoiceEnabled) this.stop('voice');
    if (woke || action >= 0) {
      this.soundToken++;
      const special = woke || action === last;
      this.play(woke ? 'core-fx' : l.faction + '-fx', 'effect', special ? 0.66 : 0.88);
      if (special) this.pending = { cue: woke ? 'awaken' : 'signature', until: now + 2.4 };
    } else if (picked && !this.pending && !this.playing.voice && now - this.lastSelection >= 18) {
      this.pending = { cue: this.alternate ? 'alternate' : 'select', until: now + 1.6 };
    }
    if (!this.pending) return;
    const cue = this.pending.cue;
    const selection = cue === 'select' || cue === 'alternate';
    if (!legendVoiceEnabled || this.pending.until < now || (selection && !selected)) {
      this.pending = undefined;
      return;
    }
    if (announcing) return;
    this.pending = undefined;
    this.play(
      voiceKey(l.faction, cue, !!l.core),
      'voice',
      0.87,
      selection ? 0 : 0.11,
      inMission ? l.faction : undefined,
      selection ? now : undefined
    );
  }
}
