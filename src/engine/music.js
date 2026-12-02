/**
 * Adaptive Dual-Deck Music Engine for POSTFLESH.
 * Handles menu faction previews, ambient base-building rotation, combat escalation
 * with hysteresis, smooth dual-<audio> crossfades, and graceful missing-track fallback.
 */

export const SOUNDTRACK_CATALOG = {
  tracks: {
    'rustbasin-drift': {
      id: 'rustbasin-drift',
      title: 'Rustbasin Drift',
      url: './assets/music/rustbasin-drift.mp3',
      bpm: 96,
      mood: 'ambient',
      tag: 'Rustbasin Gulch',
      available: true,
    },
    'causeway-neon': {
      id: 'causeway-neon',
      title: 'Causeway Neon',
      url: './assets/music/causeway-neon.mp3',
      bpm: 102,
      mood: 'ambient',
      tag: 'Acid Bridgehead',
      available: true,
    },
    'voltaic-bloom': {
      id: 'voltaic-bloom',
      title: 'Voltaic Bloom',
      url: './assets/music/voltaic-bloom.mp3',
      bpm: 106,
      mood: 'ambient',
      tag: 'Twin Seep Caldera',
      available: true,
    },
    'scrapyard-siege': {
      id: 'scrapyard-siege',
      title: 'Scrapyard Siege',
      url: './assets/music/scrapyard-siege.mp3',
      bpm: 128,
      mood: 'battle',
      tag: 'Rustbasin Battle',
      available: true,
    },
    'chasm-crossfire': {
      id: 'chasm-crossfire',
      title: 'Chasm Crossfire',
      url: './assets/music/chasm-crossfire.mp3',
      bpm: 134,
      mood: 'battle',
      tag: 'Bridgehead Battle',
      available: true,
    },
    'chain-detonation': {
      id: 'chain-detonation',
      title: 'Chain Detonation',
      url: './assets/music/chain-detonation.mp3',
      bpm: 140,
      mood: 'battle',
      tag: 'Caldera Battle',
      available: true,
    },
    'ironbloom-foundry': {
      id: 'ironbloom-foundry',
      title: 'Ironbloom Foundry',
      url: './assets/music/ironbloom-foundry.mp3',
      bpm: 98,
      mood: 'ambient',
      tag: 'Ironbloom Command',
      available: true,
    },
    'blast-plate-advance': {
      id: 'blast-plate-advance',
      title: 'Blast-Plate Advance',
      url: './assets/music/blast-plate-advance.mp3',
      bpm: 130,
      mood: 'battle',
      tag: 'Ironbloom Battle',
      available: true,
    },
    'glassbone-resonance': {
      id: 'glassbone-resonance',
      title: 'Glassbone Resonance',
      url: './assets/music/glassbone-resonance.mp3',
      bpm: 112,
      mood: 'ambient',
      tag: 'Glassbone Command',
      available: true,
    },
    'prism-overdrive': {
      id: 'prism-overdrive',
      title: 'Prism Overdrive',
      url: './assets/music/prism-overdrive.mp3',
      bpm: 142,
      mood: 'battle',
      tag: 'Glassbone Battle',
      available: false,
    },
  },
  maps: {
    rustbasin: {
      ambient: 'rustbasin-drift',
      battle: 'scrapyard-siege',
    },
    bridgehead: {
      ambient: 'causeway-neon',
      battle: 'chasm-crossfire',
    },
    caldera: {
      ambient: 'voltaic-bloom',
      battle: 'chain-detonation',
    },
  },
  factions: {
    ironbloom: {
      ambient: 'ironbloom-foundry',
      battle: 'blast-plate-advance',
    },
    glassbone: {
      ambient: 'glassbone-resonance',
      battle: 'prism-overdrive',
    },
  },
};

export const TRACK_MAP = SOUNDTRACK_CATALOG.tracks;

export class MusicEngine {
  constructor({ volume = 0.50, masterVolume = 0.85, crossfadeSec = 2.0 } = {}) {
    this.volume = volume;
    this.masterVolume = masterVolume;
    this.crossfadeSec = crossfadeSec;
    this.muted = false;
    this.pauseMuted = false;
    this.unlocked = false;

    this.mode = 'menu'; // 'menu' | 'ambient' | 'battle'
    this.mapId = 'rustbasin';
    this.factionId = 'ironbloom';

    this.combatHeat = 0;
    this.sustainedCombatSec = 0;
    this.calmSec = 0;

    this._poolIndex = 0;
    this._currentTrackId = this._resolvePool()[0] || 'ironbloom-foundry';
    this._pendingStart = true;

    this._decks = [this._createDeck(0), this._createDeck(1)];
    this._activeIdx = 0;
    this._fade = {
      active: false,
      elapsed: 0,
      duration: crossfadeSec,
      fromIdx: 1,
      toIdx: 0,
    };
  }

  _createDeck(idx) {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio.crossOrigin = 'anonymous';

    audio.addEventListener('ended', () => {
      if (this._activeIdx === idx && !this._fade.active) {
        this._advanceTrack(false);
      }
    });

    audio.addEventListener('error', () => {
      const failedId = audio.dataset.trackId;
      if (failedId && TRACK_MAP[failedId]) {
        TRACK_MAP[failedId].available = false;
      }
      if (this._activeIdx === idx) {
        this._ensureValidTrack(false);
      }
    });

    return audio;
  }

  _resolvePool(mode = this.mode, mapId = this.mapId, factionId = this.factionId) {
    const mapCfg = SOUNDTRACK_CATALOG.maps[mapId] || SOUNDTRACK_CATALOG.maps.rustbasin;
    const facCfg = SOUNDTRACK_CATALOG.factions[factionId] || SOUNDTRACK_CATALOG.factions.ironbloom;

    let priority = [];
    if (mode === 'menu') {
      priority = [facCfg.ambient, mapCfg.ambient];
    } else if (mode === 'battle') {
      priority = [mapCfg.battle, facCfg.battle];
    } else {
      priority = [mapCfg.ambient, facCfg.ambient];
    }

    const available = [];
    const pushIfAvail = (id) => {
      const t = TRACK_MAP[id];
      if (t && t.available !== false && !available.includes(id)) {
        available.push(id);
      }
    };

    // 1. Active faction/map priority tracks first
    for (const id of priority) pushIfAvail(id);

    // 2. Remaining available tracks matching current mood
    const targetMood = mode === 'battle' ? 'battle' : 'ambient';
    for (const t of Object.values(TRACK_MAP)) {
      if (t.mood === targetMood) pushIfAvail(t.id);
    }

    // 3. Remaining available tracks across the rest of the soundtrack catalog
    for (const t of Object.values(TRACK_MAP)) {
      pushIfAvail(t.id);
    }

    return available;
  }

  unlock() {
    if (!this.unlocked) {
      this.unlocked = true;
    }
    if (this._pendingStart) {
      this._pendingStart = false;
      this._playTrackOnAlternateDeck(this._currentTrackId, true);
    } else {
      const deck = this._decks[this._activeIdx];
      if (deck && deck.paused && deck.src && !this.isEffectivelyMuted()) {
        this._safePlay(deck);
      }
    }
  }

  setContext({ mode, mapId, factionId, immediate = false } = {}) {
    let changed = false;
    let modeChanged = false;
    if (mode && mode !== this.mode) {
      this.mode = mode;
      changed = true;
      modeChanged = true;
    }
    if (mapId && mapId !== this.mapId) {
      this.mapId = mapId;
      changed = true;
    }
    if (factionId && factionId !== this.factionId) {
      this.factionId = factionId;
      changed = true;
    }

    if (mode === 'menu' || mode === 'ambient') {
      this.combatHeat = 0;
      this.sustainedCombatSec = 0;
      this.calmSec = 0;
    }

    if (modeChanged) {
      this._applyDeckVolumes();
    }

    if (!changed) return;

    const pool = this._resolvePool();
    this._poolIndex = 0;
    const targetId = pool[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, immediate);
    }
  }

  previewFaction(factionId) {
    if (!factionId || !SOUNDTRACK_CATALOG.factions[factionId]) return;
    this.factionId = factionId;
    if (this.mode !== 'menu') return;
    const pool = this._resolvePool('menu', this.mapId, factionId);
    this._poolIndex = 0;
    const targetId = pool[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, false);
    }
  }

  notifyCombat(weight = 1, urgent = false) {
    if (this.mode === 'menu') return;
    this.combatHeat = Math.min(12, this.combatHeat + weight);
    if (urgent) {
      this.combatHeat = Math.max(this.combatHeat, 6.0);
      this.sustainedCombatSec = Math.max(this.sustainedCombatSec, 1.8);
    }
  }

  nextTrack() {
    this._advanceTrack(false);
  }

  isEffectivelyMuted() {
    return this.muted || (this.pauseMuted && this.mode !== 'menu');
  }

  setPauseMuted(paused) {
    this.pauseMuted = Boolean(paused);
    this._applyDeckVolumes();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyDeckVolumes();
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._applyDeckVolumes();
  }

  setMasterVolume(vol) {
    this.masterVolume = Math.max(0, Math.min(1, Number(vol) || 0));
    this._applyDeckVolumes();
  }

  update(rawDt) {
    const dt = Math.min(Math.max(rawDt || 0, 0), 0.25);

    // Combat intensity hysteresis during active gameplay
    if (this.mode === 'ambient' || this.mode === 'battle') {
      this.combatHeat = Math.max(0, this.combatHeat - dt * 0.85);
      if (this.combatHeat >= 3.2) {
        this.sustainedCombatSec += dt;
        this.calmSec = 0;
      } else {
        this.calmSec += dt;
        this.sustainedCombatSec = Math.max(0, this.sustainedCombatSec - dt * 1.5);
      }

      if (this.mode === 'ambient' && (this.sustainedCombatSec >= 1.6 || this.combatHeat >= 6.0)) {
        this._transitionMode('battle');
      } else if (this.mode === 'battle' && this.calmSec >= 13.5 && this.combatHeat < 0.8) {
        this._transitionMode('ambient');
      }
    }

    // Advance crossfade envelope
    if (this._fade.active) {
      this._fade.elapsed += dt;
      if (this._fade.elapsed >= this._fade.duration) {
        this._fade.active = false;
        const oldDeck = this._decks[this._fade.fromIdx];
        if (oldDeck) {
          oldDeck.volume = 0;
          oldDeck.pause();
        }
      }
      this._applyDeckVolumes();
    }

    // Proactive seamless loop / rotation before track ends
    const activeDeck = this._decks[this._activeIdx];
    if (
      this.unlocked &&
      !this._fade.active &&
      activeDeck &&
      !activeDeck.paused &&
      Number.isFinite(activeDeck.duration) &&
      activeDeck.duration > 6 &&
      activeDeck.currentTime >= activeDeck.duration - (this.crossfadeSec + 0.6)
    ) {
      this._advanceTrack(false);
    }
  }

  _transitionMode(newMode) {
    if (newMode === this.mode) return;
    this.mode = newMode;
    const pool = this._resolvePool();
    this._poolIndex = 0;
    const targetId = pool[0];
    if (targetId && targetId !== this._currentTrackId) {
      this._switchToTrack(targetId, false);
    }
  }

  _advanceTrack(immediate = false) {
    const pool = this._resolvePool();
    if (pool.length === 0) return;

    if (pool.length === 1) {
      const targetId = pool[0];
      this._poolIndex = 0;
      this._switchToTrack(targetId, immediate, true);
      return;
    }

    const curIdx = pool.indexOf(this._currentTrackId);
    this._poolIndex = curIdx >= 0 ? (curIdx + 1) % pool.length : (this._poolIndex + 1) % pool.length;
    const targetId = pool[this._poolIndex];
    this._switchToTrack(targetId, immediate, true);
  }

  _ensureValidTrack(immediate = false) {
    const pool = this._resolvePool();
    if (pool.length === 0) return;
    this._poolIndex = 0;
    this._switchToTrack(pool[0], immediate, true);
  }

  _switchToTrack(trackId, immediate = false, forceReplay = false) {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return;
    if (!forceReplay && this._currentTrackId === trackId && !this._pendingStart) {
      const deck = this._decks[this._activeIdx];
      if (deck && !deck.paused) return;
    }

    this._currentTrackId = trackId;
    if (!this.unlocked) {
      this._pendingStart = true;
      return;
    }
    this._pendingStart = false;
    this._playTrackOnAlternateDeck(trackId, immediate);
  }

  _playTrackOnAlternateDeck(trackId, immediate = false) {
    const track = TRACK_MAP[trackId];
    if (!track || track.available === false) return;

    const fromIdx = this._activeIdx;
    const toIdx = 1 - fromIdx;
    const fromDeck = this._decks[fromIdx];
    const toDeck = this._decks[toIdx];

    toDeck.dataset.trackId = trackId;
    toDeck.src = track.url;
    toDeck.currentTime = 0;

    this._activeIdx = toIdx;

    const fromPlaying = fromDeck && !fromDeck.paused && fromDeck.src;
    if (immediate || !fromPlaying) {
      this._fade.active = false;
      if (fromDeck) {
        fromDeck.volume = 0;
        fromDeck.pause();
      }
      toDeck.volume = this.isEffectivelyMuted() ? 0 : this.volume * this.masterVolume;
    } else {
      toDeck.volume = 0;
      this._fade = {
        active: true,
        elapsed: 0,
        duration: Math.max(0.4, this.crossfadeSec),
        fromIdx,
        toIdx,
      };
    }

    this._safePlay(toDeck);
  }

  _safePlay(deck) {
    try {
      const p = deck.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          this._pendingStart = true;
        });
      }
    } catch {
      this._pendingStart = true;
    }
  }

  _applyDeckVolumes() {
    const targetVol = this.isEffectivelyMuted() ? 0 : this.volume * this.masterVolume;
    if (!this._fade.active) {
      const activeDeck = this._decks[this._activeIdx];
      const otherDeck = this._decks[1 - this._activeIdx];
      if (activeDeck) activeDeck.volume = targetVol;
      if (otherDeck) otherDeck.volume = 0;
      return;
    }

    const t = Math.max(0, Math.min(1, this._fade.elapsed / Math.max(0.01, this._fade.duration)));
    // Equal-power crossfade curve
    const fadeIn = Math.sin(t * Math.PI * 0.5);
    const fadeOut = Math.cos(t * Math.PI * 0.5);
    const fromDeck = this._decks[this._fade.fromIdx];
    const toDeck = this._decks[this._fade.toIdx];
    if (fromDeck) fromDeck.volume = targetVol * fadeOut;
    if (toDeck) toDeck.volume = targetVol * fadeIn;
  }

  getState() {
    const track = TRACK_MAP[this._currentTrackId] || null;
    const deck = this._decks[this._activeIdx];
    return {
      unlocked: this.unlocked,
      muted: this.muted,
      pauseMuted: this.pauseMuted,
      effectivelyMuted: this.isEffectivelyMuted(),
      volume: this.volume,
      masterVolume: this.masterVolume,
      mode: this.mode,
      mapId: this.mapId,
      factionId: this.factionId,
      trackId: this._currentTrackId,
      title: track ? track.title : 'OFFLINE',
      bpm: track ? track.bpm : 0,
      tag: track ? track.tag : '',
      combatHeat: Number(this.combatHeat.toFixed(2)),
      playing: Boolean(deck && !deck.paused && !this._pendingStart),
      readyState: deck ? deck.readyState : 0,
      crossfading: this._fade.active,
    };
  }
}
