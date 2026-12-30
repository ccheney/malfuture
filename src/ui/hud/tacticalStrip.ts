import { uiQueryAll } from '../deferredDom.js';
import {
  BUILDINGS,
  POWERS,
  BASE_ALLOY_STORAGE,
  MAX_TOTAL_POP_CAP,
  YARD_TIERS,
  LAUNCHPAD_CONFIG,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_RAW_SCRAP_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_RELAY_RAW_VTX_RATE,
  getDefName,
  getDefShort,
} from '../../game/config.js';
import { isArmyUnit, isHarvesterDockUnit, isSalvagerDockUnit } from '../../game/tacticalGauntletSystem.js';
import { clamp } from '../../engine/math.js';
import {
  getCampaignChapterRosterForTeam,
  getCampaignHudRosterView,
  type CampaignPowerId,
  type CampaignRosterSimLike,
} from '../../game/campaign/chapterRoster.js';
import { isCampaignDetachmentSelectionMode } from '../../game/campaign/runtime/fieldView.js';
import { isCampaignConvoyUnit } from '../../game/campaign/deadWeight/convoy.js';
import { UPKEEP_GRACE_SEC, upkeepFactor } from '../../game/sim/upkeep.js';
import { STARSHIP_PHASE_LABELS } from '../../game/entityStats.js';
import { getLocalizedTrackMood, getLocalizedTrackTag, getLocalizedTrackTitle } from '../../i18n/catalogFormat.js';
import { formatInteger, formatNumber, t } from '../../i18n/format.js';
import { formatRatePerMin } from '../hudV2.js';
import { isAlertForViewer } from '../../game/visibilityHelpers.js';
import { shouldShowAlertTicker } from '../alertStack.js';
import { refreshActiveTooltip } from '../popoverHelpers.js';
import { type PowerDef } from '../../game/types.js';
import { type HudMusicPlaybackState, type HudSimLike, getAlertButtonState, getPowerButtonState } from './viewModels.js';
import type { HUDController } from './controller.js';

export function updateTacticalStrip(
  this: HUDController,
  sim: HudSimLike,
  uiState: Record<string, any>,
  musicState: HudMusicPlaybackState | null = null
): void {
  const elapsedSec = Math.max(0, Math.floor(sim.time || 0));
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  this._setText('clock', this.clockEl, `${mm}:${ss}`);

  const sat = sim.orbitalSat;
  if (this.orbitalPillEl && this.orbitalTextEl && sat) {
    const hasRockets = (sat.launchingRockets?.length || 0) > 0;
    const hasBurnup = (sat.burnupSats?.length || 0) > 0;
    const passesLeft = sat.passesRemaining || 0;
    const maxPasses = sat.maxPasses || LAUNCHPAD_CONFIG.maxPasses;
    const satAct = Boolean(sat.active || hasRockets);
    if (this._domCache.satActive !== satAct) {
      this._domCache.satActive = satAct;
      this.orbitalPillEl.classList.toggle('active', satAct);
    }
    let satTxt = t('uiHud.orbital.noSat', undefined, 'NO SAT · LAUNCHPAD');
    if (hasRockets && !sat.active) {
      const activeRocket = sat.launchingRockets?.[0];
      const phaseKey = String(activeRocket?.phase || 'liftoff');
      const phaseTxt = STARSHIP_PHASE_LABELS[phaseKey] || STARSHIP_PHASE_LABELS.liftoff;
      satTxt = t('uiHud.orbital.starshipPhase', { phase: phaseTxt }, `STARSHIP · ${phaseTxt}`);
    } else if (sat.active) {
      const curPass = Math.max(1, maxPasses - passesLeft + 1);
      const passDenom = passesLeft <= 1 ? LAUNCHPAD_CONFIG.finalPassBurnupProgress : 1.0;
      const pct = Math.min(100, Math.round(((sat.progress || 0) / Math.max(0.05, passDenom)) * 100));
      satTxt = t(
        'uiHud.orbital.starshieldPass',
        { pass: curPass, max: maxPasses, pct },
        `STARSHIELD ${curPass}/${maxPasses} · ${pct}%`
      );
    } else if (hasBurnup) {
      satTxt = t('uiHud.orbital.deorbiting', undefined, 'SAT DEORBITING');
    } else if (passesLeft > 0) {
      satTxt = t(
        'uiHud.orbital.orbitGap',
        { sec: Math.max(1, Math.ceil(sat.gapTimer || 0)) },
        `SAT ORBIT ${Math.max(1, Math.ceil(sat.gapTimer || 0))}s`
      );
    }
    this._setText('satText', this.orbitalTextEl, satTxt);
  }
  if (this.envPillEl && this.envTextEl) {
    const dn = sim.dayNight;
    const w = sim.weather;
    const todVal = dn && dn.enabled !== false ? (dn.timeOfDay ?? 0.28) : 0.28;
    const elev = Math.cos((todVal - 0.35) * Math.PI * 2);
    const todKey =
      dn && dn.enabled === false
        ? 'dayLock'
        : elev < -0.18
          ? 'night'
          : elev < 0.25
            ? todVal < 0.35
              ? 'dawn'
              : 'dusk'
            : 'day';
    const todFallback: Record<string, string> = {
      dayLock: 'DAY(LOCK)',
      night: 'NIGHT',
      dawn: 'DAWN',
      dusk: 'DUSK',
      day: 'DAY',
    };
    const todLabel = t(`uiHud.env.tod.${todKey}`, undefined, todFallback[todKey]);
    const rawWeather = w && w.enabled === false ? 'off' : String(w?.type || 'clear').toLowerCase();
    const wType = rawWeather.toUpperCase();
    const weatherLabel = t(`uiHud.env.weather.${rawWeather}`, undefined, wType);
    const icon =
      wType === 'SNOW' || wType === 'BLIZZARD'
        ? '❄'
        : wType === 'RAIN' || wType === 'DOWNPOUR'
          ? '⛈'
          : wType === 'WINDSTORM'
            ? '〰'
            : todKey === 'night'
              ? '☾'
              : '☀';
    this._setText('envIcon', this.envIconEl, icon);
    this._setText('envText', this.envTextEl, `${todLabel} · ${weatherLabel}`);
    const isNight = todKey === 'night';
    const isSnow = wType === 'SNOW' || wType === 'BLIZZARD';
    const isStorm = wType === 'RAIN' || wType === 'DOWNPOUR' || wType === 'WINDSTORM';
    if (this._domCache.envCls !== `${isNight}|${isSnow}|${isStorm}`) {
      this._domCache.envCls = `${isNight}|${isSnow}|${isStorm}`;
      this.envPillEl.classList.toggle('is-night', isNight);
      this.envPillEl.classList.toggle('is-snow', isSnow);
      this.envPillEl.classList.toggle('is-storm', isStorm);
    }
  }

  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  let harvCount = 0;
  let salvCount = 0;
  let armyCount = 0;
  const gameMode = (sim as { gameMode?: string }).gameMode;
  const isCampaignActive = Boolean(
    (sim as { campaignRuntime?: unknown }).campaignRuntime &&
    (sim.map as { isCampaignMap?: boolean } | null)?.isCampaignMap
  );
  const isCampaignDetachment = isCampaignDetachmentSelectionMode(sim);
  const chapterRoster = isCampaignActive
    ? getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, playerTeam)
    : null;
  const campaignNoSat = isCampaignActive && (!chapterRoster || !chapterRoster.allowedBuildings.has('launchpad'));
  const appEl = typeof document !== 'undefined' ? document.getElementById('app') : null;
  if (appEl) {
    if (isCampaignActive) {
      if (appEl.dataset.campaignActive !== 'true') appEl.dataset.campaignActive = 'true';
    } else if (appEl.dataset.campaignActive) {
      delete appEl.dataset.campaignActive;
    }
    if (isCampaignDetachment) {
      if (appEl.dataset.campaignDetachment !== 'true') appEl.dataset.campaignDetachment = 'true';
    } else if (appEl.dataset.campaignDetachment) {
      delete appEl.dataset.campaignDetachment;
    }
    if (campaignNoSat) {
      if (appEl.dataset.campaignNoSat !== 'true') appEl.dataset.campaignNoSat = 'true';
    } else if (appEl.dataset.campaignNoSat) {
      delete appEl.dataset.campaignNoSat;
    }
  }
  for (const u of sim.units || []) {
    if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam) continue;
    if (isCampaignConvoyUnit(sim, u.id)) continue;
    if (isCampaignDetachment) {
      armyCount++;
    } else if (isHarvesterDockUnit(u)) harvCount++;
    else if (isSalvagerDockUnit(u)) salvCount++;
    // Same rule as the F2 select: salvage crawlers, tow rigs, engineers and MCVs are not army.
    else if (isArmyUnit(u, gameMode)) armyCount++;
  }
  this._setText('harvCount', this.harvCountEl, String(harvCount));
  this._setText('salvCount', this.salvCountEl, String(salvCount));
  this._setText('armyCount', this.armyCountEl, String(armyCount));

  const alerts = sim.alerts || [];
  const newestLegacy = alerts.length > 0 ? alerts[alerts.length - 1] : null;
  // The ticker shows this viewer's own alerts: another team's relic pickup or capture never reaches it.
  const alertView = {
    localTeam: playerTeam,
    // Same fog-off flag the minimap and the alert jump read.
    ignoreFog: Boolean(uiState.ignoreFog || playerTeam < 0),
    isAllyTeam: (a: number, b: number) =>
      Boolean((sim as { isAllyTeam?: (x: number, y: number) => boolean }).isAllyTeam?.(a, b)),
  };
  let latestLegacy: (typeof alerts)[number] | null = null;
  for (let i = alerts.length - 1; i >= 0; i--) {
    if (isAlertForViewer(alerts[i], alertView)) {
      latestLegacy = alerts[i];
      break;
    }
  }
  const activePings = sim.alertPings || [];
  const latestPing = activePings.length > 0 ? activePings[activePings.length - 1] : null;
  const isFreshLegacy = latestLegacy && (sim.time ?? 0) - (latestLegacy.time ?? 0) < 10.0;
  // A fight that goes on after its ping keeps its chip: each new hit alert refreshes the chip there.
  const simNow = sim.time ?? 0;
  if (simNow < this._lastAlertTouchTime) this._lastAlertTouchTime = -1;
  for (let i = alerts.length - 1; i >= 0; i--) {
    const a = alerts[i];
    if (!a || (a.time ?? 0) <= this._lastAlertTouchTime) break;
    if (!isAlertForViewer(a, alertView)) continue;
    if (a.type === 'attack' && Number.isFinite(a.x) && Number.isFinite(a.z)) {
      this.hudV2?.touchAlert?.('combat', a.x, a.z);
    }
  }
  if (newestLegacy) this._lastAlertTouchTime = Math.max(this._lastAlertTouchTime, newestLegacy.time ?? 0);
  if (this.alertTextEl && this.alertBtn) {
    const { hasAlert, urgent, text: alertTxt } = getAlertButtonState(latestPing, isFreshLegacy ? latestLegacy : null);
    const activity = this.hudV2?.getAlertStackActivity?.() ?? { live: 0, msSinceLastNotice: Infinity };
    const showTicker = shouldShowAlertTicker({ hasAlert, urgent }, activity.live, activity.msSinceLastNotice);
    this._setHidden('alertTicker', this.alertBtn, !showTicker);
    if (hasAlert) {
      this._setText('alertText', this.alertTextEl, alertTxt);
    }
    if (this.alertJumpEl) this.alertJumpEl.hidden = !urgent && !latestPing;
    if (this.alertKeyEl) this.alertKeyEl.hidden = !urgent && !latestPing;
    if (this._domCache.alertUrgent !== urgent) {
      this._domCache.alertUrgent = urgent;
      this.alertBtn.classList.toggle('urgent', urgent);
    }
  }
  updatePlaybackControls.call(this, uiState, sim, musicState);
  this._updateWaveTracker(sim, uiState);
  this._updateDoomsdayStack(sim, uiState);
  this._updateNomadicCaravanHud(sim, uiState);
  this._updateMonolithSiegeHud(sim, uiState);
  this._updateGauntletHud(sim, uiState);
}

function updatePlaybackControls(
  this: HUDController,
  uiState: Record<string, any>,
  sim: HudSimLike,
  musicState: HudMusicPlaybackState | null
): void {
  if (this.btnSpeed) {
    const spd = uiState.simSpeed || sim.speed || 1;
    if (this._domCache.simSpd !== spd) {
      this._domCache.simSpd = spd;
      this.btnSpeed.textContent = `${spd}×`;
      this.btnSpeed.classList.toggle('active', spd > 1);
      this.btnSpeed.setAttribute('aria-pressed', String(spd > 1));
    }
  }
  if (this.btnPause) {
    const paused = Boolean(uiState.paused || sim.paused);
    if (this._domCache.pausedBtn !== paused) {
      this._domCache.pausedBtn = paused;
      this.btnPause.classList.toggle('is-paused', paused);
      this.btnPause.setAttribute('aria-pressed', String(paused));
      this.btnPause.setAttribute(
        'aria-label',
        paused
          ? t('uiHud.strip.resumeSimAria', undefined, 'Resume Simulation')
          : t('uiHud.strip.pauseSimAria', undefined, 'Pause Simulation')
      );
    }
  }
  if (this.pauseBanner) {
    const paused = Boolean(uiState.paused || sim.paused);
    let modalOpen = Boolean(uiState.modalOpen);
    if (!modalOpen && typeof document !== 'undefined') {
      if (!this._cachedDialogs || this._cachedDialogs.length === 0) {
        this._cachedDialogs = uiQueryAll<HTMLDialogElement>('dialog');
      }
      for (let i = 0; i < this._cachedDialogs.length; i++) {
        if (this._cachedDialogs[i].open) {
          modalOpen = true;
          break;
        }
      }
    }
    this._setHidden('pauseBanner', this.pauseBanner, !paused || modalOpen);
  }
  if (this.btnMute) {
    const muted = Boolean(uiState.muted);
    if (this._domCache.sfxMuted !== muted) {
      this._domCache.sfxMuted = muted;
      this.btnMute.classList.toggle('is-muted', muted);
      this.btnMute.setAttribute('aria-pressed', String(muted));
      this.btnMute.setAttribute(
        'aria-label',
        muted
          ? t('uiHud.strip.unmuteSfxAria', undefined, 'Unmute SFX Audio')
          : t('uiHud.strip.muteSfxAria', undefined, 'Mute SFX Audio')
      );
    }
  }
  if (this.btnMusic) {
    const musicMuted = Boolean(uiState.musicMuted ?? musicState?.muted);
    if (this._domCache.musicMuted !== musicMuted) {
      this._domCache.musicMuted = musicMuted;
      this.btnMusic.classList.toggle('is-muted', musicMuted);
      this.btnMusic.setAttribute('aria-pressed', String(musicMuted));
      this.btnMusic.setAttribute(
        'aria-label',
        musicMuted
          ? t('uiHud.strip.unmuteMusicAria', undefined, 'Unmute Soundtrack Music')
          : t('uiHud.strip.muteMusicAria', undefined, 'Mute Soundtrack Music')
      );
    }
  }
  if (musicState && this.musicModeBadge && this.musicTrackTitle) {
    const userMuted = Boolean(uiState.musicMuted ?? musicState.muted);
    const pauseMuted = Boolean(musicState.pauseMuted && musicState.mode !== 'menu' && !userMuted);
    const effectivelyMuted = Boolean(userMuted || musicState.effectivelyMuted || pauseMuted);
    const manualMode = Boolean(musicState.manualMode);
    const modeLabel = userMuted
      ? t('uiHud.music.mode.muted', undefined, 'MUTED')
      : pauseMuted
        ? t('uiHud.music.mode.paused', undefined, 'PAUSED')
        : manualMode
          ? t('uiHud.music.mode.free', undefined, 'FREE')
          : musicState.mode === 'cataclysm'
            ? t('uiHud.music.mode.cataclysm', undefined, 'CATACLYSM')
            : musicState.mode === 'battle'
              ? t('uiHud.music.mode.battle', undefined, 'BATTLE')
              : musicState.mode === 'menu'
                ? t('uiHud.music.mode.menu', undefined, 'MENU')
                : t('uiHud.music.mode.calm', undefined, 'CALM');
    this._setText('musicBadgeText', this.musicModeBadge, modeLabel);
    const badgeTone = effectivelyMuted ? 'muted' : manualMode ? 'manual' : musicState.mode || 'ambient';
    this._setClass('musicBadgeCls', this.musicModeBadge, `music-mode-badge ${badgeTone}`);
    const locTitle = musicState.trackId
      ? getLocalizedTrackTitle(musicState.trackId, musicState.title || t('uiHud.power.offline', undefined, 'OFFLINE'))
      : musicState.title || t('uiHud.power.offline', undefined, 'OFFLINE');
    const locTag = musicState.trackId
      ? getLocalizedTrackTag(musicState.trackId, musicState.tag || 'Malfuture OST')
      : musicState.tag || t('uiHud.music.defaultOst', undefined, 'Malfuture OST');
    this._setText('musicTitle', this.musicTrackTitle, locTitle.toUpperCase());
    const titleTip = musicState.bpm
      ? `${locTitle} (${musicState.bpm} BPM — ${locTag})`
      : locTitle || t('uiHud.music.soundtrackFallback', undefined, 'Soundtrack');
    if (this._domCache.musicTip !== titleTip) {
      this._domCache.musicTip = titleTip;
      this.musicTrackTitle.dataset.tipDetail = titleTip;
    }

    if (this._domCache.musicManualMode !== manualMode) {
      this._domCache.musicManualMode = manualMode;
      if (this.musicJukeboxModeBtn) {
        const isAuto = !manualMode;
        this.musicJukeboxModeBtn.classList.toggle('on', isAuto);
        this.musicJukeboxModeBtn.classList.toggle('is-manual', manualMode);
        this.musicJukeboxModeBtn.setAttribute('aria-checked', String(isAuto));
        this.musicJukeboxModeBtn.setAttribute('aria-pressed', String(manualMode));
      }
    }
    this._setText('jukeboxNowTitle', this.musicJukeboxNowTitle, locTitle);
    const curTrack = this._musicCatalog.find((tr) => tr.id === musicState.trackId);
    const nowMood = curTrack?.beatless
      ? t('uiHud.music.mood.chill', undefined, 'CHILL')
      : getLocalizedTrackMood(musicState.mode || 'ambient', (musicState.mode || 'AMBIENT').toUpperCase()).toUpperCase();
    this._setText(
      'jukeboxNowTag',
      this.musicJukeboxNowTag,
      `${nowMood} · ${musicState.bpm || 0}${musicState.tag ? ` · ${locTag.toUpperCase()}` : ''}`
    );
    if (this.musicJukeboxEq) {
      this.musicJukeboxEq.classList.toggle('is-paused', effectivelyMuted);
    }
    if (this.btnJukeboxPlay && this._domCache.jukeboxPlaying !== !effectivelyMuted) {
      this._domCache.jukeboxPlaying = !effectivelyMuted;
      this.btnJukeboxPlay.classList.toggle('on', !effectivelyMuted);
      this.btnJukeboxPlay.innerHTML = effectivelyMuted
        ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.5l7 4.5-7 4.5z"/></svg>'
        : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3.5v9M10.5 3.5v9"/></svg>';
    }
    if (this.musicJukeboxVol) {
      const setVolEl = document.getElementById('set-music-vol') as HTMLInputElement | null;
      const rawVol =
        typeof (uiState as Record<string, unknown>).musicVol === 'number'
          ? Math.round(((uiState as Record<string, unknown>).musicVol as number) * 100)
          : setVolEl
            ? Math.round(Number(setVolEl.value || 50))
            : null;
      if (rawVol !== null && this._domCache.jukeboxVol !== rawVol) {
        this._domCache.jukeboxVol = rawVol;
        this.musicJukeboxVol.value = String(rawVol);
        this.musicJukeboxVol.style.setProperty('--v', `${rawVol}%`);
        if (this.musicJukeboxVolPct) {
          this.musicJukeboxVolPct.textContent = `${rawVol}%`;
        }
      }
    }
    if (musicState.trackId !== this._lastActiveTrackId) {
      this._lastActiveTrackId = musicState.trackId ?? null;
      if (this._jukeboxOpen) this._syncJukeboxActiveRow();
    }
  }
}

export function updateCommanderPowers(
  this: HUDController,
  sim: HudSimLike,
  team: Record<string, any>,
  uiState: Record<string, any>
): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const { ownedTypes, onlineTypes } = this._collectCompletedBuildingSets(sim, playerTeam);
  const factionId = team.faction || this._activeFaction || 'ironbloom';
  const rosterView = getCampaignHudRosterView(sim as unknown as CampaignRosterSimLike, playerTeam, factionId);
  if (this.powersBarEl) {
    this._setHidden(
      'powersBarRosterHide',
      this.powersBarEl,
      rosterView.restricted && rosterView.visiblePowers.length === 0
    );
  }

  const getCooldown = (powerId: string): number => {
    if (typeof sim.getPowerCooldown === 'function') return Math.max(0, sim.getPowerCooldown(playerTeam, powerId));
    if (team.powerCooldowns && team.powerCooldowns[powerId] != null) return Math.max(0, team.powerCooldowns[powerId]);
    if (team.powers && team.powers[powerId]?.cooldown != null) return Math.max(0, team.powers[powerId].cooldown);
    return 0;
  };

  const syncPowerBtn = (
    btn: HTMLButtonElement | null,
    statusEl: HTMLElement | null,
    powerId: string,
    modeKey: string,
    lockedLabel: string
  ): void => {
    if (!btn || !statusEl) return;
    const hiddenByRoster = rosterView.restricted && !rosterView.visiblePowers.includes(powerId as CampaignPowerId);
    this._setHidden(`pwrHide:${powerId}`, btn, hiddenByRoster);
    if (hiddenByRoster) {
      btn.setAttribute('aria-hidden', 'true');
      btn.tabIndex = -1;
      return;
    }
    if (btn.getAttribute('aria-hidden') === 'true') {
      btn.removeAttribute('aria-hidden');
      btn.tabIndex = 0;
    }
    const def = (POWERS as Record<string, PowerDef>)[powerId];
    const prereqs = def?.prereq || [];
    const owned = prereqs.every((p) => ownedTypes.has(p));
    const online = prereqs.every((p) => onlineTypes.has(p));
    const lowPowerBlocked = powerId === 'catalyst_strike' && Boolean(team.lowPower);
    const unlocked = owned && online && !lowPowerBlocked;
    const cd = getCooldown(powerId);
    const isActive = uiState.mode === modeKey;
    const fullCd =
      typeof sim.getPowerFullCooldown === 'function'
        ? sim.getPowerFullCooldown(playerTeam, powerId)
        : Number(def?.cooldown || 45);
    const { state, fillPct } = getPowerButtonState(unlocked, cd, fullCd, isActive);

    if (this._domCache[`pwrState:${powerId}`] !== state) {
      this._domCache[`pwrState:${powerId}`] = state;
      btn.disabled = state === 'cooldown';
      btn.setAttribute('aria-disabled', String(state === 'locked' || state === 'cooldown'));
      btn.classList.toggle('locked', state === 'locked');
      btn.classList.toggle('lk', state === 'locked');
      btn.classList.toggle('cooldown', state === 'cooldown');
      btn.classList.toggle('ready', state === 'ready');
      btn.classList.toggle('active', state === 'active');
      btn.classList.toggle('on', state === 'active');
      btn.setAttribute('aria-pressed', String(state === 'active'));
    }

    let fillEl = this._powerFillEls.get(powerId);
    if (fillEl === undefined) {
      fillEl = btn.querySelector<HTMLElement>('.power-cd-fill');
      this._powerFillEls.set(powerId, fillEl);
    }
    if (fillEl) {
      this._setStyleWidth(`pwrFill:${powerId}`, fillEl, `${fillPct.toFixed(1)}%`);
    }

    const statusText = !owned
      ? t('uiHud.power.lockedReq', { req: lockedLabel }, `LOCKED · ${lockedLabel}`)
      : lowPowerBlocked
        ? t('uiHud.power.lockedLowPwr', undefined, 'LOCKED · LOW PWR')
        : !online
          ? t('uiHud.power.lockedOffline', undefined, 'LOCKED · OFFLINE')
          : isActive
            ? t('uiHud.power.targeting', undefined, 'TARGETING')
            : cd > 0.05
              ? t('uiHud.power.cooldownSec', { sec: Math.ceil(cd) }, `COOLDOWN · ${Math.ceil(cd)}s`)
              : t('uiHud.power.ready', undefined, 'READY');
    this._setText(`pwrText:${powerId}`, statusEl, statusText);
  };

  const reqTag = (shortName: string): string => t('uiHud.power.reqShort', { name: shortName }, `${shortName} REQ`);
  syncPowerBtn(
    this.btnPowerEmp,
    this.powerEmpStatus,
    'emp_shockwave',
    'emp_shockwave',
    reqTag(getDefShort(BUILDINGS.emptower, factionId).toUpperCase())
  );
  syncPowerBtn(
    this.btnPowerRecon,
    this.powerReconStatus,
    'recon_sweep',
    'recon',
    reqTag(getDefShort(BUILDINGS.radar, factionId).toUpperCase())
  );
  syncPowerBtn(
    this.btnPowerCatalyst,
    this.powerCatalystStatus,
    'catalyst_strike',
    'catalyst',
    reqTag(getDefShort(BUILDINGS.superweapon, factionId).toUpperCase())
  );
}

export function updateEconomyAndPower(this: HUDController, sim: HudSimLike, team: Record<string, any>): void {
  const credits = Math.floor(team.credits ?? 0);
  const storage = Math.max(1, Math.floor(team.storageCap ?? team.storage ?? 1500));
  const alloy = Math.floor(team.alloy ?? 0);
  const alloyCap = Math.max(1, Math.floor(team.alloyStorageCap ?? BASE_ALLOY_STORAGE));
  const rawVtx = Number(team.rawVtx ?? 0);
  const rawVtxCap = Number(team.rawVtxCap ?? 0);
  const vtxProcessRate = Number(team.vtxProcessRate ?? 0);
  const rawScrap = Number(team.rawScrap ?? 0);
  const rawScrapCap = Number(team.rawScrapCap ?? 0);
  const scrapProcessRate = Number(team.scrapProcessRate ?? 0);
  const alloyRate = team.alloyIncome ?? 0;
  const alloyDrain = team.alloyDrain ?? 0;
  const alloyNet = alloyRate - alloyDrain;
  const isVtxFull = credits >= storage;
  const isAlloyFull = alloy >= alloyCap;
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  // HudV2 samples gross earnings after this pass. Never reuse the
  // previous viewpoint's estimate on the first frame after switching.
  const previous = this._domCache.vtxTeam;
  this._domCache.vtxTeam = playerTeam;
  const gross =
    playerTeam < 0 || (previous !== undefined && previous !== playerTeam) ? null : (this.hudV2?.lastVtxPerMin ?? 0);
  const upkeep = Number(team.upkeepPerMinute ?? 0);
  const shortfall = playerTeam < 0 ? 0 : Number(team.upkeepShortfallSec ?? 0);
  let upkeepStatus = '';
  let upkeepDetail = '';
  if (shortfall > 0) {
    const penalty = 1 - upkeepFactor(shortfall);
    if (penalty > 0) {
      const loss = formatNumber(Math.max(0.1, penalty * 100), { maximumFractionDigits: 1 });
      upkeepStatus = t('uiHud.econ.upkeepPenalty', { loss }, `MOVE / FIRE −${loss}%`);
      upkeepDetail = t(
        'uiHud.econ.upkeepPenaltyTip',
        { loss },
        `Unit speed and fire rate −${loss}%. Both recover as upkeep is paid.`
      );
    } else {
      const grace = UPKEEP_GRACE_SEC;
      const used = Math.ceil(shortfall);
      upkeepStatus = t('uiHud.econ.upkeepGrace', { used, grace }, `UPKEEP ${used}/${grace}s`);
      upkeepDetail = t(
        'uiHud.econ.upkeepGraceTip',
        { grace },
        `Unit speed and fire rate drop after ${grace}s of missed upkeep.`
      );
    }
  }

  if (this.creditsEl) {
    this._setText('credits', this.creditsEl, formatInteger(credits));
  }
  if (this.resVtxModEl) {
    this.resVtxModEl.classList.toggle('is-full', isVtxFull);
    this.resVtxModEl.classList.toggle('is-deficit', shortfall > 0);
    let vtxTip =
      rawVtxCap > 0
        ? t(
            'uiHud.econ.storageRawTip',
            { credits, storage, raw: Math.round(rawVtx), rawCap: Math.round(rawVtxCap) },
            `Storage ${credits} / ${storage} · Raw ${Math.round(rawVtx)} / ${Math.round(rawVtxCap)}`
          )
        : t('uiHud.econ.storageTip', { credits, storage }, `Storage ${credits} / ${storage}`);
    if (gross != null && team.upkeepPerMinute != null) {
      const income = formatInteger(gross);
      const cost = formatNumber(upkeep, { maximumFractionDigits: 1 });
      vtxTip +=
        ' · ' + t('uiHud.econ.upkeepTip', { income, cost }, `Income +${income} VTX/min · Upkeep −${cost} VTX/min`);
    }
    if (upkeepDetail) vtxTip += ' · ' + upkeepDetail;
    if (this._domCache.vtxTip !== vtxTip) {
      this._domCache.vtxTip = vtxTip;
      this.resVtxModEl.dataset.tipDetail = vtxTip;
      if (this.resVtxModEl.classList.contains('interest-source')) refreshActiveTooltip(this.buildInfoCard);
    }
  }
  const fullLabel = t('uiHud.econ.full', undefined, 'FULL');
  if (this.vtxRateEl) {
    this._setText(
      'ribbonVtxRate',
      this.vtxRateEl,
      isVtxFull ? fullLabel : gross == null ? '—' : formatRatePerMin(gross - upkeep)
    );
  }
  if (upkeepStatus) {
    // Keep the shortage legible even when an empty raw buffer would dim the badge.
    this._setText('vtxRaw', this.vtxRawBadgeEl, upkeepStatus);
    this._setClass('vtxRawCls', this.vtxRawBadgeEl, 'nm res-raw');
  } else {
    this._updateRawBadge(
      'vtxRaw',
      this.vtxRawBadgeEl,
      t('uiHud.econ.rawBadge', undefined, 'RAW'),
      rawVtx,
      rawVtxCap,
      vtxProcessRate,
      0
    );
  }
  if (this.alloyEl) {
    this._setText('alloy', this.alloyEl, formatInteger(alloy));
  }
  if (this.resAlloyModEl) {
    this.resAlloyModEl.classList.toggle('is-full', isAlloyFull);
  }
  if (this.alloyRateEl) {
    if (isAlloyFull) {
      this._setText('alloyRate', this.alloyRateEl, fullLabel);
    } else {
      const alloyPerMin = Math.round(alloyNet * 60);
      const sign = alloyPerMin >= 0 ? '+' : '';
      this._setText('alloyRate', this.alloyRateEl, `${sign}${alloyPerMin}/m`);
    }
    const title =
      alloyDrain > 0.05
        ? t(
            'uiHud.econ.alloyDrainTip',
            { income: alloyRate.toFixed(1), drain: alloyDrain.toFixed(1) },
            `Income +${alloyRate.toFixed(1)}/s | Repair Drain -${alloyDrain.toFixed(1)}/s`
          )
        : t(
            'uiHud.econ.alloyIncomeTip',
            {
              income: alloyRate.toFixed(1),
              relayAlloy: SALVAGE_RELAY_RATE,
              relayScrap: SALVAGE_RELAY_RAW_SCRAP_RATE,
              relayVtx: SALVAGE_RELAY_VTX_RATE,
              relayRawVtx: SALVAGE_RELAY_RAW_VTX_RATE,
            },
            `Alloy Income +${alloyRate.toFixed(1)}/s (+${SALVAGE_RELAY_RATE} Alloy/s + ${SALVAGE_RELAY_RAW_SCRAP_RATE} Scrap/s & +${SALVAGE_RELAY_VTX_RATE} VTX/s + ${SALVAGE_RELAY_RAW_VTX_RATE} Raw VTX/s per Salvage Relay)`
          );
    if (this.alloyRateEl.title !== title) this.alloyRateEl.title = title;
  }
  this._updateRawBadge(
    'alloyRaw',
    this.alloyRawBadgeEl,
    t('uiHud.econ.scrapBadge', undefined, 'SCRAP'),
    rawScrap,
    rawScrapCap,
    scrapProcessRate,
    1
  );
  if (this.storageFillEl) {
    const pct = clamp((credits / storage) * 100, 0, 100);
    this._setStyleWidth('storageW', this.storageFillEl, `${pct.toFixed(1)}%`);
    if (this._domCache.storageFull !== isVtxFull) {
      this._domCache.storageFull = isVtxFull;
      this.storageFillEl.classList.toggle('full', isVtxFull);
    }
  }
  this._setText('storageText', this.storageTextEl, `${credits}/${storage}`);
  if (this.alloyStorageFillEl) {
    const aPct = clamp((alloy / alloyCap) * 100, 0, 100);
    this._setStyleWidth('alloyStorageW', this.alloyStorageFillEl, `${aPct.toFixed(1)}%`);
    if (this._domCache.alloyStorageFull !== isAlloyFull) {
      this._domCache.alloyStorageFull = isAlloyFull;
      this.alloyStorageFillEl.classList.toggle('full', isAlloyFull);
    }
  }
  this._setText('alloyStorageText', this.alloyStorageTextEl, `${alloy}/${alloyCap}`);

  const popUsage = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(playerTeam) : null;
  if (popUsage && (this.popValEl || this.popRowEl)) {
    const used = Math.max(0, popUsage.used ?? 0);
    const queued = Math.max(0, popUsage.queued ?? 0);
    const cap = Math.max(0, popUsage.cap ?? YARD_TIERS[1].popCap);
    const maxCap = Math.max(cap, popUsage.maxCap ?? MAX_TOTAL_POP_CAP);
    // Reservations affect the available capacity, but are not deployed population yet.
    const committed = used + queued;
    const ratio = cap > 0 ? committed / cap : Number(committed > 0);
    const isFull = committed >= cap;
    const isWarn = !isFull && ratio >= 0.85;
    const deployedText = formatNumber(used);
    const queuedText = formatNumber(queued);
    this._setText('popVal', this.popValEl, `${deployedText}/${cap}`);
    this._setHidden('popQueuedHidden', this.popQueuedEl, queued === 0);
    this._setText('popQueued', this.popQueuedEl, queued > 0 ? `◷ +${queuedText}` : '');
    if (this.popStorageFillEl) {
      const popPct = clamp(ratio * 100, 0, 100);
      this._setStyleWidth('popStorageW', this.popStorageFillEl, `${popPct.toFixed(1)}%`);
    }
    const popYardName = getDefName(BUILDINGS.yard, team.faction || this._activeFaction || 'ironbloom');
    const popTip =
      queued > 0
        ? t(
            'uiHud.econ.popQueuedTip',
            { used: deployedText, cap, queued: queuedText, maxCap, yard: popYardName },
            'Population: {used}/{cap} (+{queued} queued) · Max {maxCap} via {yard} tiers'
          )
        : t(
            'uiHud.econ.popTip',
            { used: deployedText, cap, maxCap, yard: popYardName },
            'Population: {used}/{cap} · Max {maxCap} via {yard} tiers'
          );
    if (this.popRowEl) {
      if (this._domCache.popRowCls !== `${isWarn}|${isFull}`) {
        this._domCache.popRowCls = `${isWarn}|${isFull}`;
        this.popRowEl.classList.toggle('is-warn', isWarn);
        this.popRowEl.classList.toggle('is-full', isFull);
      }
      if (this._domCache.popTip !== popTip) {
        this._domCache.popTip = popTip;
        this.popRowEl.dataset.tipDetail = popTip;
        this.popRowEl.setAttribute('aria-label', popTip);
        if (this.popRowEl.classList.contains('interest-source')) refreshActiveTooltip(this.buildInfoCard);
      }
    }
  }

  const produced = Math.max(0, Math.round(team.powerProduced ?? 20));
  const consumed = Math.max(0, Math.round(team.powerConsumed ?? 0));
  const netPower = produced - consumed;
  const lowPower = produced < consumed;

  this._setHidden('lowPower', this.lowPowerBanner, !lowPower);
  if (lowPower) this.hudV2?.dismissAlertFamily?.('power');
  this._setText('powerReadout', this.powerReadoutEl, `${produced}/${consumed}`);
  if (this.powerDeltaEl) {
    this._setText('powerDelta', this.powerDeltaEl, netPower >= 0 ? `+${netPower}` : `${netPower}`);
  }
  if (this.resPowerRowEl) {
    this.resPowerRowEl.classList.toggle('is-deficit', lowPower);
    const powerTip = t('uiHud.econ.powerTip', { produced, consumed }, `Supply ${produced}, draw ${consumed}`);
    if (this._domCache.powerTip !== powerTip) {
      this._domCache.powerTip = powerTip;
      this.resPowerRowEl.dataset.tipDetail = powerTip;
    }
  }
  if (this.powerBarFillEl) {
    const barPct = lowPower ? 100 : produced <= 0 ? 0 : clamp((consumed / produced) * 100, 0, 100);
    this._setStyleWidth('powerBarW', this.powerBarFillEl, `${barPct.toFixed(1)}%`);
  }
}

export function updateRawBadge(
  this: HUDController,
  key: string,
  el: HTMLElement | null,
  label: string,
  raw: number,
  cap: number,
  rate: number,
  decimals: number
): void {
  if (!el) return;
  const roundedRaw = Math.max(0, Math.round(raw));
  const isEmpty = roundedRaw <= 0;
  const isWarn = !isEmpty && cap > 0 && raw / cap >= 0.85;
  const rateText = decimals > 0 ? rate.toFixed(decimals) : String(Math.round(rate));
  this._setText(key, el, isEmpty ? `${label} 0` : `${label} ${roundedRaw} · ${rateText}/s`);
  const clsKey = `${key}Cls`;
  const cls = `nm res-raw${isEmpty ? ' is-empty' : ''}${isWarn ? ' is-warn' : ''}`;
  if (this._domCache[clsKey] !== cls) {
    this._domCache[clsKey] = cls;
    el.className = cls;
  }
}
