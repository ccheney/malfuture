import { uiById, uiQueryAll, mountView } from '../deferredDom.js';
import { listenerOptions } from '../lifetime.js';
import { t } from '../../i18n/format.js';
import { normalizeColorblindMode } from '../../assets/palette.js';
import { isTauriRuntime } from '../../net/tauriRuntime.js';
import { DEFAULT_KEYBINDS, resolveKeybindCollision } from '../../game/input.js';
import { graphicsChipLabel } from '../graphicsChipLabel.js';
import { normalizeMatchIntroMode } from '../introSettings.js';
import { reserveButtonLabels, setToggleLabel } from '../domUtils.js';
import { type HdrStatus } from '../../engine/renderer.js';
import { normalizeReducedMotionMode, type DialogsSettingsState, getNativeRtsStatusText } from './viewModels.js';
import type { DialogsController } from './controller.js';

export function bindPreferences(this: DialogsController): void {
  const bindSlider = (el: HTMLInputElement | null, outEl: HTMLElement | null, key: string): void => {
    if (!el) return;
    this._syncSlider(el, outEl);
    el.addEventListener(
      'input',
      () => {
        this._syncSlider(el, outEl);
        this.onSettingsChange({ [key]: Number(el.value) / 100 });
      },
      listenerOptions(this)
    );
  };
  bindSlider(this.setMasterVol, this.valMasterVol, 'masterVol');
  bindSlider(this.setSfxVol, this.valSfxVol, 'sfxVol');
  bindSlider(this.setMusicVol, this.valMusicVol, 'musicVol');
  bindSlider(this.setPanSpeed, this.valPanSpeed, 'panSpeed');
  bindSlider(this.menuMasterVol, this.menuValMasterVol, 'masterVol');
  bindSlider(this.menuSfxVol, this.menuValSfxVol, 'sfxVol');
  bindSlider(this.menuMusicVol, this.menuValMusicVol, 'musicVol');

  const bindSwitch = (el: HTMLInputElement | null, key: string): void => {
    if (!el) return;
    el.addEventListener(
      'change',
      () => {
        if (el.getAttribute('role') === 'switch') {
          el.setAttribute('aria-checked', String(Boolean(el.checked)));
        }
        this.onSettingsChange({ [key]: Boolean(el.checked) });
      },
      listenerOptions(this)
    );
  };
  bindSwitch(this.setSfxMute, 'sfxMuted');
  bindSwitch(this.setMusicMute, 'musicMuted');
  bindSwitch(this.setVoicesDisabled, 'voicesDisabled');
  bindSwitch(this.setEdgeScroll, 'edgeScroll');
  bindSwitch(this.setShowDebug, 'showDebug');
  bindSwitch(this.setOutlines, 'outlines');
  bindSwitch(this.setShadows, 'shadows');
  bindSwitch(this.setBloom, 'bloom');
  bindSwitch(this.setRayTracing, 'rayTracing');
  bindSwitch(this.setCursorLight, 'cursorLight');
  bindSwitch(this.setHdr, 'hdrEnabled');
  bindSwitch(this.setLiveSignage, 'liveSignageEnabled');
  bindSwitch(this.setPerfGovernor, 'perfGovernorEnabled');
  bindSwitch(this.setWakeLock, 'wakeLockEnabled');
  bindSwitch(this.setNativeRts, 'nativeRtsControls');
  bindSwitch(this.setVoiceCmd, 'voiceCmdEnabled');
  bindSwitch(this.setWebmcp, 'webmcpEnabled');
  bindSwitch(this.setLocalAi, 'localAiEnabled');
  bindSwitch(this.setDayNight, 'dayNightEnabled');
  bindSwitch(this.setWeather, 'weatherEnabled');
  if (this.setMatchIntro) {
    this.setMatchIntro.addEventListener(
      'change',
      () => {
        this.onSettingsChange({ matchIntroMode: normalizeMatchIntroMode(this.setMatchIntro?.value) });
      },
      listenerOptions(this)
    );
  }
  bindSwitch(this.setResetCamera, 'resetCameraAtStart');
  if (this.setColorblindMode) {
    this.setColorblindMode.addEventListener(
      'change',
      () => {
        this.onUiClick();
        this.onSettingsChange({ colorblindMode: normalizeColorblindMode(this.setColorblindMode?.value) });
      },
      listenerOptions(this)
    );
  }
  bindSwitch(this.setCaptions, 'captionsEnabled');
  bindSwitch(this.setSoundCaptions, 'soundCaptionsEnabled');
  if (this.setReducedMotion) {
    this.setReducedMotion.addEventListener(
      'change',
      () => {
        this.onUiClick();
        this.onSettingsChange({ reducedMotionMode: normalizeReducedMotionMode(this.setReducedMotion?.value) });
      },
      listenerOptions(this)
    );
  }
  bindSlider(this.setHudScale, this.valHudScale, 'hudScale');
  uiById('btn-classic-keybinds')?.addEventListener(
    'click',
    () => {
      this._cancelKeybindCapture();
      this.onUiClick();
      const { map } = resolveKeybindCollision({ ...DEFAULT_KEYBINDS }, 'attackMove', 'KeyA');
      this.setKeybinds(map);
      if (this.settingsKeybindStatus)
        this.settingsKeybindStatus.textContent = t('uiHud.keybind.classic', undefined, 'RTS CLASSIC');
      this.onSettingsChange({ keybinds: map });
    },
    listenerOptions(this)
  );
  this.btnResetKeybinds?.addEventListener(
    'click',
    () => {
      this._cancelKeybindCapture();
      this.onUiClick();
      const reset = { ...DEFAULT_KEYBINDS };
      this.setKeybinds(reset);
      if (this.settingsKeybindStatus) {
        this.settingsKeybindStatus.textContent = t(
          'uiFront.settings.keybindsRestored',
          undefined,
          'Default keybinds restored.'
        );
      }
      this.onSettingsChange({ keybinds: reset });
    },
    listenerOptions(this)
  );
  this._renderKeybindRows();
  bindSwitch(this.menuOutlines, 'outlines');
  bindSwitch(this.menuShadows, 'shadows');
  bindSwitch(this.menuBloom, 'bloom');

  const bindQualityGroup = (group: HTMLElement | null): void => {
    if (!group) return;
    for (const btn of group.querySelectorAll<HTMLElement>('.quality-btn')) {
      btn.addEventListener(
        'click',
        () => {
          const q = btn.dataset.quality;
          if (!q) return;
          this.onUiClick();
          this.onSettingsChange({ quality: q });
        },
        listenerOptions(this)
      );
    }
  };
  bindQualityGroup(this.setQualityGroup);
  bindQualityGroup(this.menuQualityGroup);

  const simSpeedGroup = typeof document !== 'undefined' ? uiById('set-sim-speed-group') : null;
  if (simSpeedGroup) {
    for (const btn of simSpeedGroup.querySelectorAll<HTMLButtonElement>('.seg-speed-btn')) {
      btn.addEventListener(
        'click',
        () => {
          const targetSpd = Number(btn.dataset.simSpeed || 1);
          this.onUiClick();
          if (typeof this.onSettingsChange === 'function') {
            this.onSettingsChange({ simSpeed: targetSpd });
          }
        },
        listenerOptions(this)
      );
    }
  }
  this.setSimSpeed?.addEventListener(
    'click',
    () => {
      this.onCycleSpeed();
    },
    listenerOptions(this)
  );
  this.btnGuidedSkirmish?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.skirmishDialog?.close('guided');
    },
    listenerOptions(this)
  );
  this.btnReplayCoach?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.onReplayCoach();
      this.syncFtueUi();
    },
    listenerOptions(this)
  );
  this.btnTestSfx?.addEventListener(
    'click',
    () => {
      this.onTestSfx();
    },
    listenerOptions(this)
  );
  this.btnSettingsNextTrack?.addEventListener(
    'click',
    () => {
      this.onNextTrack();
    },
    listenerOptions(this)
  );
  this.btnSettingsReset?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.onResetSettings();
    },
    listenerOptions(this)
  );
}

export function syncSlider(
  this: DialogsController,
  el: HTMLInputElement | null,
  outEl: HTMLElement | null,
  suffix = '%'
): void {
  if (!el) return;
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const val = Number(el.value);
  const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
  el.style.setProperty('--attr-min', String(min));
  el.style.setProperty('--attr-max', String(max));
  el.style.setProperty('--control-value', String(val));
  el.style.setProperty('--v', `${pct.toFixed(1)}%`);
  if (outEl) outEl.textContent = `${Math.round(val)}${suffix}`;
}

export function installSwitchFallback(this: DialogsController): void {
  if ('switch' in HTMLInputElement.prototype) return;
  for (const el of uiQueryAll<HTMLInputElement>('.pf-switch')) {
    el.classList.add('pf-switch-fallback');
    el.setAttribute('role', 'switch');
    el.setAttribute('aria-checked', String(Boolean(el.checked)));
  }
}

export function applySettingsToUI(this: DialogsController, settings: DialogsSettingsState = {}): void {
  this._lastSettings = { ...this._lastSettings, ...settings };
  const syncRange = (el: HTMLInputElement | null, outEl: HTMLElement | null, ratio: number | undefined): void => {
    if (!el || ratio == null) return;
    el.value = String(Math.round(ratio * 100));
    this._syncSlider(el, outEl);
  };
  syncRange(this.setMasterVol, this.valMasterVol, settings.masterVol);
  syncRange(this.setSfxVol, this.valSfxVol, settings.sfxVol);
  syncRange(this.setMusicVol, this.valMusicVol, settings.musicVol);
  syncRange(this.setPanSpeed, this.valPanSpeed, settings.panSpeed);
  syncRange(this.menuMasterVol, this.menuValMasterVol, settings.masterVol);
  syncRange(this.menuSfxVol, this.menuValSfxVol, settings.sfxVol);
  syncRange(this.menuMusicVol, this.menuValMusicVol, settings.musicVol);

  const syncChk = (el: HTMLInputElement | null, val: unknown): void => {
    if (!el || val == null) return;
    el.checked = Boolean(val);
    if (el.getAttribute('role') === 'switch') {
      el.setAttribute('aria-checked', String(Boolean(val)));
    }
  };
  syncChk(this.setSfxMute, settings.sfxMuted);
  syncChk(this.setMusicMute, settings.musicMuted);
  syncChk(this.setVoicesDisabled, settings.voicesDisabled);
  syncChk(this.setEdgeScroll, settings.edgeScroll);
  syncChk(this.setShowDebug, settings.showDebug);
  syncChk(this.setOutlines, settings.outlines);
  syncChk(this.setShadows, settings.shadows);
  syncChk(this.setBloom, settings.bloom);
  syncChk(this.setRayTracing, settings.rayTracing);
  syncChk(this.setCursorLight, settings.cursorLight);
  syncChk(this.setHdr, settings.hdrEnabled);
  if (this.setLiveSignage) {
    const lowQ = settings.quality === 'low';
    this.setLiveSignage.disabled = lowQ;
    this.setLiveSignage.title = lowQ ? 'Disabled automatically on Low graphics quality' : '';
    syncChk(this.setLiveSignage, lowQ ? false : settings.liveSignageEnabled);
  }
  syncChk(this.setPerfGovernor, settings.perfGovernorEnabled);
  if (this.setWakeLock) {
    syncChk(this.setWakeLock, this.setWakeLock.disabled ? false : settings.wakeLockEnabled);
  }
  syncChk(this.setNativeRts, settings.nativeRtsControls);
  syncChk(this.setVoiceCmd, settings.voiceCmdEnabled);
  syncChk(this.setWebmcp, settings.webmcpEnabled);
  syncChk(this.setLocalAi, settings.localAiEnabled);
  syncChk(this.setDayNight, settings.dayNightEnabled);
  syncChk(this.setWeather, settings.weatherEnabled);
  if (this.setMatchIntro && settings.matchIntroMode != null) {
    this.setMatchIntro.value = normalizeMatchIntroMode(settings.matchIntroMode);
  }
  syncChk(this.setResetCamera, settings.resetCameraAtStart);
  if (this.setColorblindMode && settings.colorblindMode != null) {
    this.setColorblindMode.value = normalizeColorblindMode(settings.colorblindMode);
  }
  syncChk(this.setCaptions, settings.captionsEnabled);
  syncChk(this.setSoundCaptions, settings.soundCaptionsEnabled);
  if (this.setReducedMotion && settings.reducedMotionMode != null) {
    this.setReducedMotion.value = normalizeReducedMotionMode(settings.reducedMotionMode);
  }
  syncRange(this.setHudScale, this.valHudScale, settings.hudScale);
  if (settings.keybinds) {
    this.setKeybinds(settings.keybinds);
  }
  syncChk(this.menuOutlines, settings.outlines);
  syncChk(this.menuShadows, settings.shadows);
  syncChk(this.menuBloom, settings.bloom);

  if (settings.quality) {
    for (const group of [this.setQualityGroup, this.menuQualityGroup]) {
      if (!group) continue;
      for (const btn of group.querySelectorAll<HTMLElement>('.quality-btn')) {
        const active = btn.dataset.quality === settings.quality;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }
  }

  if (this.setSimSpeed && settings.simSpeed != null) {
    this.setSimSpeed.textContent = `${settings.simSpeed}×`;
  }
  if (typeof document !== 'undefined' && settings.simSpeed != null) {
    const simSpeedGroup = uiById('set-sim-speed-group');
    if (simSpeedGroup) {
      for (const btn of simSpeedGroup.querySelectorAll<HTMLButtonElement>('.seg-speed-btn')) {
        const active = Number(btn.dataset.simSpeed || 1) === Number(settings.simSpeed);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }
  }
}

export function openSettings(
  this: DialogsController,
  settings: DialogsSettingsState = {},
  { currentlyPaused = false } = {}
): void {
  mountView('settings');
  if (!this.settingsDialog || this.settingsDialog.open) return;
  if (!this.skirmishDialog?.open) {
    this._wasPausedBeforeModal = currentlyPaused;
  }
  this.applySettingsToUI(settings);
  this.syncFtueUi();
  this._syncGraphicsChip();
  this._markDialogOpened?.(this.settingsDialog);
  this.settingsDialog.showModal();
  this.onPauseChange(true);
}

export function syncGraphicsChip(this: DialogsController): void {
  const text = graphicsChipLabel(this.rendererName?.() ?? '');
  const row = uiById('set-graphics-chip-row');
  const value = uiById('set-graphics-chip');
  if (value) value.textContent = text;
  if (row) row.hidden = !text;
}

export function setHdrStatus(this: DialogsController, hdrStatus?: HdrStatus | null): void {
  if (!this.setHdrStatusEl) return;
  if (!hdrStatus) {
    this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.sdr', undefined, 'SDR Display');
    return;
  }
  if (hdrStatus.fullRange && (hdrStatus.colorSpace === 'display-p3-linear' || hdrStatus.displayColorCaps?.p3Gamut)) {
    this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.hdrP3', undefined, 'HDR P3 Active');
  } else if (hdrStatus.fullRange) {
    this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.hdrActive', undefined, 'HDR Active');
  } else if (hdrStatus.displayColorCaps?.p3Gamut) {
    this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.wideP3', undefined, 'Wide-Gamut P3');
  } else {
    this.setHdrStatusEl.textContent = t('uiFront.settings.hdr.sdr', undefined, 'SDR Display');
  }
}

export function setWakeLockSupported(this: DialogsController, supported: boolean): void {
  const ok = Boolean(supported);
  if (this.setWakeLock) {
    this.setWakeLock.disabled = !ok;
    if (!ok) {
      this.setWakeLock.checked = false;
      if (this.setWakeLock.getAttribute('role') === 'switch') {
        this.setWakeLock.setAttribute('aria-checked', 'false');
      }
    }
  }
  if (this.setWakeLockNote) {
    this.setWakeLockNote.hidden = ok;
  }
}

export function setVoiceStatus(
  this: DialogsController,
  {
    status = 'unavailable',
    supported = false,
    localAvailable = false,
    downloading = false,
    error = null,
  }: {
    status?: string;
    supported?: boolean;
    localAvailable?: boolean;
    downloading?: boolean;
    error?: string | null;
  } = {}
): void {
  if (this.voicePackStatus) {
    if (downloading || status === 'downloading') {
      this.voicePackStatus.textContent = t('uiFront.settings.voice.installing', undefined, 'INSTALLING PACK…');
    } else if (localAvailable || status === 'available') {
      this.voicePackStatus.textContent = t('uiFront.settings.voice.ready', undefined, 'ON-DEVICE READY');
    } else if (status === 'downloadable') {
      this.voicePackStatus.textContent = t('uiFront.settings.voice.downloadable', undefined, 'PACK DOWNLOADABLE');
    } else if (status === 'legacy' && supported) {
      this.voicePackStatus.textContent = t('uiFront.settings.voice.browserSpeech', undefined, 'BROWSER SPEECH');
    } else if (error) {
      this.voicePackStatus.textContent = t('uiFront.settings.voice.unavailable', undefined, 'UNAVAILABLE');
    } else {
      this.voicePackStatus.textContent = supported
        ? String(status).toUpperCase()
        : t('uiFront.settings.voice.unsupported', undefined, 'UNSUPPORTED');
    }
  }
  if (this.btnInstallVoicePack) {
    const canInstall = Boolean(supported && status === 'downloadable' && !downloading);
    this.btnInstallVoicePack.disabled = !canInstall;
    const labels = {
      installing: t('uiFront.settings.voice.btnInstalling', undefined, 'Installing…'),
      ready: t('uiFront.settings.voice.btnReady', undefined, 'Voice Pack Ready'),
      browser: t('uiFront.settings.voice.btnBrowserSpeech', undefined, 'Browser Speech Active'),
      install: t('uiFront.settings.voice.btnInstall', undefined, 'INSTALL VOICE PACK'),
    };
    reserveButtonLabels(this.btnInstallVoicePack, ...Object.values(labels));
    this.btnInstallVoicePack.textContent =
      downloading || status === 'downloading'
        ? labels.installing
        : localAvailable || status === 'available'
          ? labels.ready
          : status === 'legacy' && supported
            ? labels.browser
            : labels.install;
  }
}

export function setLocalAiStatus(
  this: DialogsController,
  {
    statusLabel,
    downloading = false,
    availability = 'unavailable',
    supported = false,
    stalled = false,
  }: {
    statusLabel?: string;
    downloading?: boolean;
    availability?: string;
    supported?: boolean;
    stalled?: boolean;
  } = {}
): void {
  if (this.localAiStatus && statusLabel) {
    this.localAiStatus.textContent = statusLabel;
  }
  if (this.btnDownloadLocalAi) {
    const canDownload = supported && (availability === 'downloadable' || availability === 'available' || stalled);
    this.btnDownloadLocalAi.disabled = (downloading && !stalled) || !canDownload;
    const labels = {
      downloading: t('uiFront.settings.localAi.btnDownloading', undefined, 'Downloading AI…'),
      retry: t('uiFront.settings.localAi.btnRetry', undefined, 'Retry Download'),
      ready: t('uiFront.settings.localAi.btnReady', undefined, 'On-Device AI Ready'),
      download: t('uiFront.settings.localAi.btnDownload', undefined, 'Download On-Device AI'),
    };
    reserveButtonLabels(this.btnDownloadLocalAi, ...Object.values(labels));
    this.btnDownloadLocalAi.textContent =
      downloading && !stalled
        ? labels.downloading
        : stalled
          ? labels.retry
          : availability === 'available'
            ? labels.ready
            : labels.download;
  }
}

export function setNativeRtsStatus(
  this: DialogsController,
  {
    enabled = true,
    fullscreen = false,
    keyboardLocked = false,
    pointerLocked = false,
  }: {
    enabled?: boolean;
    fullscreen?: boolean;
    keyboardLocked?: boolean;
    pointerLocked?: boolean;
  } = {}
): void {
  if (this.btnFullscreenRts) {
    if (isTauriRuntime()) {
      this.btnFullscreenRts.hidden = true;
    } else {
      this.btnFullscreenRts.hidden = false;
      setToggleLabel(
        this.btnFullscreenRts,
        fullscreen,
        t('uiFront.settings.fullscreen.exit', undefined, 'EXIT FULLSCREEN'),
        t('uiFront.settings.fullscreen.enter', undefined, 'FULLSCREEN RTS MODE')
      );
    }
  }
  if (!this.nativeRtsStatus) return;
  this.nativeRtsStatus.textContent = getNativeRtsStatusText({ enabled, fullscreen, keyboardLocked, pointerLocked });
}
