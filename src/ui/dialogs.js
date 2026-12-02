/**
 * Native <dialog> controller for Skirmish Setup, Field Manual, Tech Tree, and Endgame Debrief.
 * Follows modern-web-guidance <dialog> accessibility & scroll containment practices.
 */
import {
  BUILDINGS,
  BUILDING_ORDER,
  UNITS,
  UNIT_ORDER,
  RESEARCH,
  RESEARCH_ORDER,
  POWERS,
} from '../game/config.js';
import { EMBLEM_SVGS } from './hud.js';

export class DialogsController {
  constructor({
    onDeploy,
    onPauseChange,
    onReplay,
    onUiClick,
    onFactionPreview,
    onSettingsChange,
    onTestSfx,
    onNextTrack,
    onCycleSpeed,
    onResetSettings,
    onTechAction,
  } = {}) {
    this.onDeploy = onDeploy || (() => {});
    this.onPauseChange = onPauseChange || (() => {});
    this.onReplay = onReplay || (() => {});
    this.onUiClick = onUiClick || (() => {});
    this.onFactionPreview = onFactionPreview || (() => {});
    this.onSettingsChange = onSettingsChange || (() => {});
    this.onTestSfx = onTestSfx || (() => {});
    this.onNextTrack = onNextTrack || (() => {});
    this.onCycleSpeed = onCycleSpeed || (() => {});
    this.onResetSettings = onResetSettings || (() => {});
    this.onTechAction = onTechAction || (() => {});

    this.skirmishDialog = document.getElementById('skirmish-dialog');
    this.skirmishForm = document.getElementById('skirmish-form');
    this.btnResumeSkirmish = document.getElementById('btn-resume-skirmish');

    this.helpDialog = document.getElementById('help-dialog');
    this.techDialog = document.getElementById('tech-dialog');
    this.techTreeViewport = document.getElementById('tech-tree-viewport');
    this.techTreeContainer = document.getElementById('tech-tree-container');
    this.techInspector = document.getElementById('tech-inspector');
    this.techFilterBar = document.getElementById('tech-filter-bar');
    this._techFilter = 'all';
    this._techSelectedId = 'yard';
    this.settingsDialog = document.getElementById('settings-dialog');

    this.setMasterVol = document.getElementById('set-master-vol');
    this.valMasterVol = document.getElementById('val-master-vol');
    this.setSfxVol = document.getElementById('set-sfx-vol');
    this.valSfxVol = document.getElementById('val-sfx-vol');
    this.setMusicVol = document.getElementById('set-music-vol');
    this.valMusicVol = document.getElementById('val-music-vol');
    this.setPanSpeed = document.getElementById('set-pan-speed');
    this.valPanSpeed = document.getElementById('val-pan-speed');
    this.setSfxMute = document.getElementById('set-sfx-mute');
    this.setMusicMute = document.getElementById('set-music-mute');
    this.setEdgeScroll = document.getElementById('set-edge-scroll');
    this.setShowDebug = document.getElementById('set-show-debug');
    this.setSimSpeed = document.getElementById('set-sim-speed');
    this.setQualityGroup = document.getElementById('set-quality');
    this.setOutlines = document.getElementById('set-outlines');
    this.setShadows = document.getElementById('set-shadows');
    this.setBloom = document.getElementById('set-bloom');
    this.setDevMode = document.getElementById('set-dev-mode');

    // Mirrored Menu Screen Settings controls
    this.menuMasterVol = document.getElementById('menu-master-vol');
    this.menuValMasterVol = document.getElementById('menu-val-master-vol');
    this.menuSfxVol = document.getElementById('menu-sfx-vol');
    this.menuValSfxVol = document.getElementById('menu-val-sfx-vol');
    this.menuMusicVol = document.getElementById('menu-music-vol');
    this.menuValMusicVol = document.getElementById('menu-val-music-vol');
    this.menuQualityGroup = document.getElementById('menu-quality');
    this.menuOutlines = document.getElementById('menu-outlines');
    this.menuShadows = document.getElementById('menu-shadows');
    this.menuBloom = document.getElementById('menu-bloom');
    this.menuDevMode = document.getElementById('menu-dev-mode');

    this.btnTestSfx = document.getElementById('btn-test-sfx');
    this.btnSettingsNextTrack = document.getElementById('btn-settings-next-track');
    this.btnSettingsReset = document.getElementById('btn-settings-reset');

    this.endgameDialog = document.getElementById('endgame-dialog');
    this.endgameKicker = document.getElementById('endgame-kicker');
    this.endgameTitle = document.getElementById('endgame-title');
    this.endgameSubtitle = document.getElementById('endgame-subtitle');
    this.endgameStats = document.getElementById('endgame-stats');

    this.hasActiveMatch = false;
    this._wasPausedBeforeModal = false;

    this._installSwitchFallback();
    this._bindEvents();
    this._bindTechGraphControls();
    this._installClosedByFallback();
  }

  _bindEvents() {
    if (this.skirmishDialog) {
      this.skirmishDialog.addEventListener('close', () => {
        const rv = this.skirmishDialog.returnValue;
        this.skirmishDialog.returnValue = '';
        if (rv === 'deploy') {
          this.hasActiveMatch = true;
          this.onUiClick();
          this.onDeploy(this.getSkirmishOptions());
        } else {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.skirmishForm) {
      this.skirmishForm.addEventListener('change', (e) => {
        if (e.target && e.target.name === 'faction') {
          this.onFactionPreview(e.target.value);
        }
      });
    }

    if (this.helpDialog) {
      this.helpDialog.addEventListener('close', () => {
        const _rv = this.helpDialog.returnValue;
        this.helpDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.techDialog) {
      this.techDialog.addEventListener('close', () => {
        const _rv = this.techDialog.returnValue;
        this.techDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    if (this.settingsDialog) {
      this.settingsDialog.addEventListener('close', () => {
        this.settingsDialog.returnValue = '';
        this.onUiClick();
        if (!this.isAnyModalOpen()) {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
      });
    }

    const bindSlider = (el, outEl, key) => {
      if (!el) return;
      this._syncSlider(el, outEl);
      el.addEventListener('input', () => {
        this._syncSlider(el, outEl);
        this.onSettingsChange({ [key]: Number(el.value) / 100 });
      });
    };
    bindSlider(this.setMasterVol, this.valMasterVol, 'masterVol');
    bindSlider(this.setSfxVol, this.valSfxVol, 'sfxVol');
    bindSlider(this.setMusicVol, this.valMusicVol, 'musicVol');
    bindSlider(this.setPanSpeed, this.valPanSpeed, 'panSpeed');
    bindSlider(this.menuMasterVol, this.menuValMasterVol, 'masterVol');
    bindSlider(this.menuSfxVol, this.menuValSfxVol, 'sfxVol');
    bindSlider(this.menuMusicVol, this.menuValMusicVol, 'musicVol');

    const bindSwitch = (el, key) => {
      if (!el) return;
      el.addEventListener('change', () => {
        if (el.getAttribute('role') === 'switch') {
          el.setAttribute('aria-checked', String(Boolean(el.checked)));
        }
        this.onSettingsChange({ [key]: Boolean(el.checked) });
      });
    };
    bindSwitch(this.setSfxMute, 'sfxMuted');
    bindSwitch(this.setMusicMute, 'musicMuted');
    bindSwitch(this.setEdgeScroll, 'edgeScroll');
    bindSwitch(this.setShowDebug, 'showDebug');
    bindSwitch(this.setOutlines, 'outlines');
    bindSwitch(this.setShadows, 'shadows');
    bindSwitch(this.setBloom, 'bloom');
    bindSwitch(this.setDevMode, 'devMode');
    bindSwitch(this.menuOutlines, 'outlines');
    bindSwitch(this.menuShadows, 'shadows');
    bindSwitch(this.menuBloom, 'bloom');
    bindSwitch(this.menuDevMode, 'devMode');

    const bindQualityGroup = (group) => {
      if (!group) return;
      for (const btn of group.querySelectorAll('.quality-btn')) {
        btn.addEventListener('click', () => {
          const q = btn.dataset.quality;
          if (!q) return;
          this.onUiClick();
          this.onSettingsChange({ quality: q });
        });
      }
    };
    bindQualityGroup(this.setQualityGroup);
    bindQualityGroup(this.menuQualityGroup);

    this.setSimSpeed?.addEventListener('click', () => {
      this.onCycleSpeed();
    });
    this.btnTestSfx?.addEventListener('click', () => {
      this.onTestSfx();
    });
    this.btnSettingsNextTrack?.addEventListener('click', () => {
      this.onNextTrack();
    });
    this.btnSettingsReset?.addEventListener('click', () => {
      this.onUiClick();
      this.onResetSettings();
    });

    if (this.endgameDialog) {
      this.endgameDialog.addEventListener('close', () => {
        const rv = this.endgameDialog.returnValue;
        this.endgameDialog.returnValue = '';
        this.onUiClick();
        if (rv === 'replay') {
          this.onReplay(this.getSkirmishOptions());
        } else if (rv === 'setup') {
          this.openSkirmish({ isPauseMenu: false });
        }
      });
    }
  }

  _syncSlider(el, outEl, suffix = '%') {
    if (!el) return;
    el.style.setProperty('--attr-min', el.min || '0');
    el.style.setProperty('--attr-max', el.max || '100');
    el.style.setProperty('--control-value', el.value);
    if (outEl) outEl.textContent = `${Math.round(Number(el.value))}${suffix}`;
  }

  _installSwitchFallback() {
    if ('switch' in HTMLInputElement.prototype) return;
    for (const el of document.querySelectorAll('.pf-switch')) {
      el.classList.add('pf-switch-fallback');
      el.setAttribute('role', 'switch');
      el.setAttribute('aria-checked', String(Boolean(el.checked)));
    }
  }

  applySettingsToUI(settings = {}) {
    const syncRange = (el, outEl, ratio) => {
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

    const syncChk = (el, val) => {
      if (!el || val == null) return;
      el.checked = Boolean(val);
      if (el.getAttribute('role') === 'switch') {
        el.setAttribute('aria-checked', String(Boolean(val)));
      }
    };
    syncChk(this.setSfxMute, settings.sfxMuted);
    syncChk(this.setMusicMute, settings.musicMuted);
    syncChk(this.setEdgeScroll, settings.edgeScroll);
    syncChk(this.setShowDebug, settings.showDebug);
    syncChk(this.setOutlines, settings.outlines);
    syncChk(this.setShadows, settings.shadows);
    syncChk(this.setBloom, settings.bloom);
    syncChk(this.setDevMode, settings.devMode);
    syncChk(this.menuOutlines, settings.outlines);
    syncChk(this.menuShadows, settings.shadows);
    syncChk(this.menuBloom, settings.bloom);
    syncChk(this.menuDevMode, settings.devMode);

    if (settings.quality) {
      for (const group of [this.setQualityGroup, this.menuQualityGroup]) {
        if (!group) continue;
        for (const btn of group.querySelectorAll('.quality-btn')) {
          const active = btn.dataset.quality === settings.quality;
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', String(active));
        }
      }
    }

    if (this.setSimSpeed && settings.simSpeed != null) {
      this.setSimSpeed.textContent = `${settings.simSpeed}×`;
    }
  }

  openSettings(settings = {}, { currentlyPaused = false } = {}) {
    if (!this.settingsDialog || this.settingsDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this.applySettingsToUI(settings);
    this.onPauseChange(true);
    this.settingsDialog.showModal();
  }

  _installClosedByFallback() {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) {
          dialog.close('');
        }
      });
    }
  }

  isAnyModalOpen() {
    return Boolean(
      (this.skirmishDialog && this.skirmishDialog.open) ||
      (this.helpDialog && this.helpDialog.open) ||
      (this.techDialog && this.techDialog.open) ||
      (this.settingsDialog && this.settingsDialog.open) ||
      (this.endgameDialog && this.endgameDialog.open)
    );
  }

  getSkirmishOptions() {
    const form = this.skirmishForm;
    if (!form) {
      return { faction: 'ironbloom', map: 'rustbasin', difficulty: 'normal' };
    }
    const data = new FormData(form);
    return {
      faction: String(data.get('faction') || 'ironbloom'),
      map: String(data.get('map') || 'rustbasin'),
      difficulty: String(data.get('difficulty') || 'normal'),
    };
  }

  setSkirmishOptions({ faction, map, difficulty } = {}) {
    if (!this.skirmishForm) return;
    if (faction) {
      const el = this.skirmishForm.querySelector(`input[name="faction"][value="${faction}"]`);
      if (el) el.checked = true;
    }
    if (map) {
      const el = this.skirmishForm.querySelector(`input[name="map"][value="${map}"]`);
      if (el) el.checked = true;
    }
    if (difficulty) {
      const el = this.skirmishForm.querySelector(`input[name="difficulty"][value="${difficulty}"]`);
      if (el) el.checked = true;
    }
  }

  openSkirmish({ isPauseMenu = false, currentlyPaused = false, settings = null } = {}) {
    if (!this.skirmishDialog || this.skirmishDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    if (settings) this.applySettingsToUI(settings);
    if (this.btnResumeSkirmish) {
      this.btnResumeSkirmish.hidden = !(isPauseMenu && this.hasActiveMatch);
    }
    this.onPauseChange(true);
    this.skirmishDialog.showModal();
  }

  openHelp({ currentlyPaused = false } = {}) {
    if (!this.helpDialog || this.helpDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this.onPauseChange(true);
    this.helpDialog.showModal();
  }

  _bindTechGraphControls() {
    if (this.techFilterBar) {
      this.techFilterBar.addEventListener('click', (e) => {
        const btn = e.target.closest('.tech-filter-btn');
        if (!btn) return;
        this._techFilter = btn.dataset.filter || 'all';
        for (const b of this.techFilterBar.querySelectorAll('.tech-filter-btn')) {
          const active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        this._applyTechFilter();
        this.onUiClick();
      });
    }

    if (this.techTreeViewport) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let scrollL = 0;
      let scrollT = 0;
      this.techTreeViewport.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target.closest('.tech-graph-node')) return;
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        scrollL = this.techTreeViewport.scrollLeft;
        scrollT = this.techTreeViewport.scrollTop;
        this.techTreeViewport.classList.add('is-panning');
        this.techTreeViewport.setPointerCapture?.(e.pointerId);
      });
      this.techTreeViewport.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        this.techTreeViewport.scrollLeft = scrollL - (e.clientX - startX);
        this.techTreeViewport.scrollTop = scrollT - (e.clientY - startY);
      });
      const stopPan = () => {
        dragging = false;
        this.techTreeViewport.classList.remove('is-panning');
      };
      this.techTreeViewport.addEventListener('pointerup', stopPan);
      this.techTreeViewport.addEventListener('pointercancel', stopPan);
    }
  }

  _applyTechFilter() {
    if (!this.techTreeContainer) return;
    const f = this._techFilter || 'all';
    for (const node of this.techTreeContainer.querySelectorAll('.tech-graph-node')) {
      const match = f === 'all' || node.dataset.kind === f;
      node.classList.toggle('is-filtered-out', !match);
    }
  }

  openTechTree(sim, { currentlyPaused = false } = {}) {
    if (!this.techDialog || this.techDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this._renderTechTree(sim);
    this.onPauseChange(true);
    this.techDialog.showModal();
    if (this.techTreeViewport) {
      this.techTreeViewport.scrollLeft = 0;
      this.techTreeViewport.scrollTop = 0;
    }
  }

  _renderTechTree(sim) {
    if (!this.techTreeContainer) return;
    this.techTreeContainer.replaceChildren();

    const playerTeam = sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || sim?.players?.[playerTeam] || {};
    const freeBuild = Boolean(sim?.devMode && playerTeam === 0);
    const ownedBuildings = new Set();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedBuildings.add(b.type);
      }
    }

    const queuedBuildings = new Set((team.queues?.building || []).map((q) => q.type));
    if (team.readyBuilding) queuedBuildings.add(team.readyBuilding);
    const queuedResearch = new Set((team.queues?.research || []).map((q) => q.id || q.type));

    const isResearchDone = (id) => {
      if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
      const r = team.research || team.upgrades || team.completedResearch;
      if (!r) return false;
      if (r instanceof Set) return r.has(id);
      if (Array.isArray(r)) return r.includes(id);
      return Boolean(r[id]);
    };

    const eras = [
      { col: 0, title: '01 // ORBITAL DROP', sub: 'Base Core' },
      { col: 1, title: '02 // CORE GRID', sub: 'Power & Refining' },
      { col: 2, title: '03 // SECTOR ASSEMBLY', sub: 'Production & Alloy' },
      { col: 3, title: '04 // TACTICAL UPLINKS', sub: 'Defense & Sat-Link' },
      { col: 4, title: '05 // SWARM & RESONANCE', sub: 'EMP, Pods & Lab' },
      { col: 5, title: '06 // APEX SYSTEMS', sub: 'Tier-3 Mastery' },
      { col: 6, title: '07 // ORBITAL STRIKE', sub: 'Superweapon' },
    ];

    const layoutRows = [
      { id: 'yard', col: 0, row: 3.6, kind: 'building' },

      { id: 'power', col: 1, row: 1.4, kind: 'building' },
      { id: 'refinery', col: 1, row: 5.2, kind: 'building' },

      { id: 'droidbay', col: 2, row: 1.4, kind: 'building', unlocks: ['ENFORCER', 'ROCKET'] },
      { id: 'silo', col: 2, row: 3.4, kind: 'building' },
      { id: 'extractor', col: 2, row: 4.8, kind: 'building' },
      { id: 'factory', col: 2, row: 6.4, kind: 'building', unlocks: ['HARV', 'BUGGY', 'THERMITE', 'TANK'] },

      { id: 'turret', col: 3, row: 0.4, kind: 'building' },
      { id: 'upg_rad_shield', col: 3, row: 1.5, kind: 'research' },
      { id: 'radar', col: 3, row: 2.7, kind: 'building', unlocks: ['SAPPER', '+SWARMER', '+DISRUPTOR'] },
      { id: 'repairbay', col: 3, row: 6.4, kind: 'building' },

      { id: 'emptower', col: 4, row: 0.0, kind: 'building' },
      { id: 'upg_sensors', col: 4, row: 1.0, kind: 'research' },
      { id: 'upg_sat_optics', col: 4, row: 2.0, kind: 'research' },
      { id: 'recon_sweep', col: 4, row: 3.0, kind: 'power' },
      { id: 'sam', col: 4, row: 4.0, kind: 'building' },
      { id: 'upg_harv_boost', col: 4, row: 5.0, kind: 'research' },
      { id: 'hive', col: 4, row: 6.0, kind: 'building' },
      { id: 'upg_armor_hp', col: 4, row: 7.0, kind: 'research' },
      { id: 'tech', col: 4, row: 8.0, kind: 'building', unlocks: ['+PURGE', '+STRIDER', '+RAIL-TANK'] },

      { id: 'emp_shockwave', col: 5, row: 0.0, kind: 'power' },
      { id: 'upg_ai_telemetry', col: 5, row: 1.5, kind: 'research' },
      { id: 'helipad', col: 5, row: 2.7, kind: 'building', unlocks: ['GUNSHIP'] },
      { id: 'obelisk', col: 5, row: 3.8, kind: 'building' },
      { id: 'upg_voltaic_ammo', col: 5, row: 4.9, kind: 'research' },
      { id: 'upg_swarm_ai', col: 5, row: 6.0, kind: 'research' },
      { id: 'upg_power_grid', col: 5, row: 7.1, kind: 'research' },
      { id: 'superweapon', col: 5, row: 8.2, kind: 'building' },

      { id: 'catalyst_strike', col: 6, row: 8.2, kind: 'power' },
    ];

    const colW = 204;
    const colGap = 44;
    const nodeW = 204;
    const nodeH = 74;
    const rowStep = 84;
    const padX = 18;
    const headerH = 44;
    const maxRow = 8.2;

    const totalW = padX * 2 + eras.length * colW + (eras.length - 1) * colGap;
    const totalH = headerH + (maxRow + 1) * rowStep + 22;

    this.techTreeContainer.style.width = `${totalW}px`;
    this.techTreeContainer.style.height = `${totalH}px`;

    // Era column headers + vertical lane bands
    for (const era of eras) {
      const x = padX + era.col * (colW + colGap);
      const lane = document.createElement('div');
      lane.className = 'tech-era-lane';
      lane.style.left = `${x - 6}px`;
      lane.style.width = `${colW + 12}px`;
      lane.style.height = `${totalH - 12}px`;

      const head = document.createElement('div');
      head.className = 'tech-era-header';
      const titleEl = document.createElement('span');
      titleEl.className = 'tech-era-title';
      titleEl.textContent = era.title;
      const subEl = document.createElement('span');
      subEl.className = 'tech-era-sub';
      subEl.textContent = era.sub;
      head.append(titleEl, subEl);
      lane.appendChild(head);
      this.techTreeContainer.appendChild(lane);
    }

    // Build lookup for nodes & SVG edges
    const nodeMap = new Map();
    const childrenMap = new Map();
    const getDef = (kind, id) => (kind === 'building' ? BUILDINGS[id] : kind === 'research' ? RESEARCH[id] : POWERS[id]);

    for (const spec of layoutRows) {
      const def = getDef(spec.kind, spec.id);
      if (!def) continue;
      const x = padX + spec.col * (colW + colGap);
      const y = headerH + spec.row * rowStep;
      const prereq = def.prereq || [];
      const prereqsMet = prereq.every((p) => ownedBuildings.has(p));

      let status = 'locked';
      let statusLabel = 'LOCKED';
      if (spec.kind === 'building') {
        if (ownedBuildings.has(spec.id)) {
          status = 'owned';
          statusLabel = 'ONLINE';
        } else if (queuedBuildings.has(spec.id)) {
          status = 'active-q';
          statusLabel = team.readyBuilding === spec.id ? 'READY' : 'BUILDING';
        } else if (prereqsMet) {
          status = 'available';
          statusLabel = 'BUILD';
        }
      } else if (spec.kind === 'research') {
        if (isResearchDone(spec.id)) {
          status = 'owned';
          statusLabel = 'DONE ✓';
        } else if (queuedResearch.has(spec.id)) {
          status = 'active-q';
          statusLabel = 'RESEARCHING';
        } else if (prereqsMet) {
          status = 'available';
          statusLabel = 'RESEARCH';
        }
      } else {
        if (prereqsMet) {
          status = 'owned';
          statusLabel = 'READY';
        }
      }

      const info = {
        ...spec,
        def,
        x,
        y,
        prereq,
        prereqsMet,
        status,
        statusLabel,
      };
      nodeMap.set(spec.id, info);
      for (const p of prereq) {
        if (!childrenMap.has(p)) childrenMap.set(p, []);
        childrenMap.get(p).push(spec.id);
      }
    }

    // Ancestor & descendant BFS for dependency chain highlight
    const collectRelatives = (startId, adjGetter) => {
      const res = new Set();
      const stack = [startId];
      while (stack.length > 0) {
        const cur = stack.pop();
        for (const next of adjGetter(cur)) {
          if (!res.has(next)) {
            res.add(next);
            stack.push(next);
          }
        }
      }
      return res;
    };

    // SVG Bezier circuit connectors
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'tech-edges-svg');
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    svg.setAttribute('width', String(totalW));
    svg.setAttribute('height', String(totalH));

    const edgeEls = [];
    for (const node of nodeMap.values()) {
      for (const parentId of node.prereq) {
        const parent = nodeMap.get(parentId);
        if (!parent) continue;
        const x0 = parent.x + nodeW;
        const y0 = parent.y + nodeH * 0.5;
        const x1 = node.x;
        const y1 = node.y + nodeH * 0.5;
        const dx = Math.max(24, (x1 - x0) * 0.55);

        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', `M ${x0} ${y0} C ${x0 + dx} ${y0}, ${x1 - dx} ${y1}, ${x1} ${y1}`);
        const parentDone = parent.status === 'owned';
        const childDone = node.status === 'owned';
        const cls = childDone && parentDone
          ? 'edge-owned'
          : (parentDone && (node.status === 'available' || node.status === 'active-q'))
            ? 'edge-available'
            : 'edge-locked';
        path.setAttribute('class', `tech-edge ${cls}`);
        path.dataset.from = parentId;
        path.dataset.to = node.id;

        const port0 = document.createElementNS(SVG_NS, 'circle');
        port0.setAttribute('cx', String(x0));
        port0.setAttribute('cy', String(y0));
        port0.setAttribute('r', '3');
        port0.setAttribute('class', `tech-port ${cls}`);

        const port1 = document.createElementNS(SVG_NS, 'circle');
        port1.setAttribute('cx', String(x1));
        port1.setAttribute('cy', String(y1));
        port1.setAttribute('r', '3');
        port1.setAttribute('class', `tech-port ${cls}`);

        svg.append(path, port0, port1);
        edgeEls.push({ from: parentId, to: node.id, path, port0, port1 });
      }
    }
    this.techTreeContainer.appendChild(svg);

    const nodeEls = new Map();
    const renderInspector = (id) => {
      if (!this.techInspector) return;
      const n = nodeMap.get(id) || nodeMap.get('yard');
      if (!n) return;
      const { def, kind, status, statusLabel, prereq, unlocks } = n;
      const costText = kind === 'power'
        ? 'NO COST'
        : freeBuild
          ? 'FREE ($0 · INSTANT)'
          : `$${def.cost} VTX${def.alloyCost ? ` · ${def.alloyCost} ALLOY` : ''}`;
      const pwrText = kind === 'building' && def.power
        ? ` · ${def.power >= 0 ? `+${def.power}` : def.power}⚡`
        : '';
      const timeText = kind !== 'power' && def.buildTime
        ? (freeBuild ? ' · INSTANT' : ` · ${def.buildTime}s`)
        : '';
      const prereqBadges = prereq.length
        ? prereq.map((p) => {
          const met = ownedBuildings.has(p);
          const lbl = BUILDINGS[p]?.short || p.toUpperCase();
          return `<span class="tech-insp-req ${met ? 'met' : 'miss'}">${met ? '✓' : '✕'} ${lbl}</span>`;
        }).join('')
        : '<span class="tech-insp-req met">✓ ORBITAL DROP</span>';
      const unitBadges = (unlocks && unlocks.length)
        ? `<div class="tech-insp-unlocks">UNLOCKS: ${unlocks.map((u) => `<span>${u}</span>`).join('')}</div>`
        : '';

      const canAct = Boolean(sim) && (
        (kind === 'building' && def.buildable && typeof sim.canQueueProduction === 'function' && (sim.canQueueProduction(playerTeam, 'building', n.id) || team.readyBuilding === n.id))
        || (kind === 'research' && typeof sim.canQueueResearch === 'function' && sim.canQueueResearch(playerTeam, n.id))
        || (kind === 'power' && n.prereqsMet)
      );
      const actLabel = kind === 'building'
        ? (team.readyBuilding === n.id ? 'PLACE STRUCTURE' : `BUILD ${def.short || def.name}`)
        : kind === 'research'
          ? `RESEARCH ${def.short || def.name}`
          : `ARM ${def.short || def.name}`;

      this.techInspector.innerHTML = `
        <div class="tech-insp-left">
          <div class="tech-insp-head">
            <span class="tech-insp-title">${def.name}</span>
            <span class="tech-node-badge ${status}">${statusLabel}</span>
            <span class="tech-insp-cost">${costText}${pwrText}${timeText}</span>
          </div>
          <p class="tech-insp-desc">${def.desc || ''}</p>
          ${unitBadges}
        </div>
        <div class="tech-insp-right">
          <div class="tech-insp-reqs">${prereqBadges}</div>
          ${canAct ? `<button type="button" id="btn-tech-act" class="comic-btn dialog-btn primary tech-act-btn">${actLabel}</button>` : ''}
        </div>
      `;
      const actBtn = document.getElementById('btn-tech-act');
      if (actBtn) {
        actBtn.addEventListener('click', () => this.onTechAction(kind, n.id));
      }
    };

    const setFocusNode = (focusId) => {
      if (!focusId) {
        this.techTreeContainer.classList.remove('has-focus');
        for (const el of nodeEls.values()) {
          el.classList.remove('is-focused', 'is-ancestor', 'is-descendant');
        }
        for (const e of edgeEls) {
          e.path.classList.remove('is-edge-upstream', 'is-edge-downstream');
          e.port0.classList.remove('is-edge-upstream', 'is-edge-downstream');
          e.port1.classList.remove('is-edge-upstream', 'is-edge-downstream');
        }
        return;
      }

      const ancestors = collectRelatives(focusId, (id) => nodeMap.get(id)?.prereq || []);
      const descendants = collectRelatives(focusId, (id) => childrenMap.get(id) || []);
      this.techTreeContainer.classList.add('has-focus');

      for (const [id, el] of nodeEls.entries()) {
        el.classList.toggle('is-focused', id === focusId);
        el.classList.toggle('is-ancestor', ancestors.has(id));
        el.classList.toggle('is-descendant', descendants.has(id));
      }

      const upNodes = new Set([focusId, ...ancestors]);
      const downNodes = new Set([focusId, ...descendants]);
      for (const e of edgeEls) {
        const isUp = upNodes.has(e.from) && upNodes.has(e.to);
        const isDown = downNodes.has(e.from) && downNodes.has(e.to);
        e.path.classList.toggle('is-edge-upstream', isUp);
        e.path.classList.toggle('is-edge-downstream', !isUp && isDown);
        e.port0.classList.toggle('is-edge-upstream', isUp);
        e.port0.classList.toggle('is-edge-downstream', !isUp && isDown);
        e.port1.classList.toggle('is-edge-upstream', isUp);
        e.port1.classList.toggle('is-edge-downstream', !isUp && isDown);
      }
      renderInspector(focusId);
    };

    for (const n of nodeMap.values()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tech-graph-node ${n.status}`;
      btn.dataset.nodeId = n.id;
      btn.dataset.kind = n.kind;
      btn.style.left = `${n.x}px`;
      btn.style.top = `${n.y}px`;
      btn.style.width = `${nodeW}px`;
      btn.style.height = `${nodeH}px`;

      const icon = document.createElement('div');
      icon.className = 'tech-node-icon';
      icon.innerHTML = EMBLEM_SVGS[n.id] || '';

      const info = document.createElement('div');
      info.className = 'tech-node-info';

      const top = document.createElement('div');
      top.className = 'tech-node-top';
      const nameEl = document.createElement('span');
      nameEl.className = 'tech-node-name';
      nameEl.textContent = n.def.short || n.def.name;
      const badgeEl = document.createElement('span');
      badgeEl.className = `tech-node-badge ${n.status}`;
      badgeEl.textContent = n.statusLabel;
      top.append(nameEl, badgeEl);

      const subRow = document.createElement('div');
      subRow.className = 'tech-node-subrow';
      const kindEl = document.createElement('span');
      kindEl.className = 'tech-node-kind';
      kindEl.textContent = n.kind === 'building' ? 'BLDG' : n.kind === 'research' ? 'TECH' : 'PWR';
      const costEl = document.createElement('span');
      costEl.className = 'tech-node-cost';
      costEl.textContent = n.kind === 'power'
        ? 'ABILITY'
        : freeBuild
          ? 'FREE'
          : `$${n.def.cost}${n.def.alloyCost ? ` · ${n.def.alloyCost}A` : ''}`;
      subRow.append(kindEl, costEl);

      info.append(top, subRow);

      if (n.unlocks && n.unlocks.length > 0) {
        const unlockRow = document.createElement('div');
        unlockRow.className = 'tech-node-unlocks';
        for (const uTag of n.unlocks.slice(0, 3)) {
          const chip = document.createElement('span');
          chip.className = 'tech-unlock-chip';
          chip.textContent = uTag;
          unlockRow.appendChild(chip);
        }
        info.appendChild(unlockRow);
      } else {
        const descEl = document.createElement('div');
        descEl.className = 'tech-node-subdesc';
        descEl.textContent = n.def.name;
        info.appendChild(descEl);
      }

      btn.append(icon, info);

      btn.addEventListener('mouseenter', () => setFocusNode(n.id));
      btn.addEventListener('focus', () => setFocusNode(n.id));
      btn.addEventListener('mouseleave', () => {
        if (this._techSelectedId) setFocusNode(this._techSelectedId);
        else setFocusNode(null);
      });
      btn.addEventListener('click', () => {
        this._techSelectedId = n.id;
        setFocusNode(n.id);
        this.onUiClick();
      });

      this.techTreeContainer.appendChild(btn);
      nodeEls.set(n.id, btn);
    }

    this._applyTechFilter();
    const initialFocus = nodeMap.has(this._techSelectedId) ? this._techSelectedId : 'yard';
    this._techSelectedId = initialFocus;
    setFocusNode(initialFocus);
  }

  openEndgame({ victory, reason, stats = {} }) {
    if (!this.endgameDialog || this.endgameDialog.open) return;
    this.onPauseChange(true);

    if (this.endgameKicker) {
      this.endgameKicker.textContent = victory ? 'SECTOR SECURED' : 'COMMAND LOST';
    }
    if (this.endgameTitle) {
      this.endgameTitle.textContent = victory ? 'VICTORY' : 'DEFEAT';
      this.endgameTitle.style.color = victory ? '#a8ff4a' : '#ff463d';
    }
    if (this.endgameSubtitle) {
      this.endgameSubtitle.textContent = reason || (
        victory
          ? 'HOSTILE FORCES & STRUCTURES NEUTRALIZED'
          : 'ALL FRIENDLY STRUCTURES DESTROYED'
      );
    }

    if (this.endgameStats) {
      this.endgameStats.replaceChildren();
      const entries = [
        ['DURATION', formatClock(stats.duration || 0)],
        ['CREDITS HARVESTED', `$${Math.round(stats.creditsHarvested || 0).toLocaleString()}`],
        ['UNITS TRAINED', String(stats.unitsTrained || 0)],
        ['ENEMIES DESTROYED', String(stats.enemiesDestroyed || 0)],
        ['STRUCTURES BUILT', String(stats.buildingsBuilt || 0)],
        ['LOSSES SUSTAINED', String(stats.unitsLost || 0)],
      ];
      for (const [label, value] of entries) {
        const tile = document.createElement('div');
        tile.className = 'stat-tile';
        const lEl = document.createElement('span');
        lEl.className = 'stat-label';
        lEl.textContent = label;
        const vEl = document.createElement('span');
        vEl.className = 'stat-value';
        vEl.textContent = value;
        tile.append(lEl, vEl);
        this.endgameStats.appendChild(tile);
      }
    }

    this.endgameDialog.showModal();
  }

  closeAll() {
    for (const d of [this.skirmishDialog, this.helpDialog, this.techDialog, this.settingsDialog, this.endgameDialog]) {
      if (d && d.open) d.close('');
    }
  }
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
