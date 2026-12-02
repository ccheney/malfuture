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
  constructor({ onDeploy, onPauseChange, onReplay, onUiClick, onFactionPreview } = {}) {
    this.onDeploy = onDeploy || (() => {});
    this.onPauseChange = onPauseChange || (() => {});
    this.onReplay = onReplay || (() => {});
    this.onUiClick = onUiClick || (() => {});
    this.onFactionPreview = onFactionPreview || (() => {});

    this.skirmishDialog = document.getElementById('skirmish-dialog');
    this.skirmishForm = document.getElementById('skirmish-form');
    this.btnResumeSkirmish = document.getElementById('btn-resume-skirmish');

    this.helpDialog = document.getElementById('help-dialog');
    this.techDialog = document.getElementById('tech-dialog');
    this.techTreeContainer = document.getElementById('tech-tree-container');

    this.endgameDialog = document.getElementById('endgame-dialog');
    this.endgameKicker = document.getElementById('endgame-kicker');
    this.endgameTitle = document.getElementById('endgame-title');
    this.endgameSubtitle = document.getElementById('endgame-subtitle');
    this.endgameStats = document.getElementById('endgame-stats');

    this.hasActiveMatch = false;
    this._wasPausedBeforeModal = false;

    this._bindEvents();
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

  openSkirmish({ isPauseMenu = false, currentlyPaused = false } = {}) {
    if (!this.skirmishDialog || this.skirmishDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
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

  openTechTree(sim, { currentlyPaused = false } = {}) {
    if (!this.techDialog || this.techDialog.open) return;
    this._wasPausedBeforeModal = currentlyPaused;
    this._renderTechTree(sim);
    this.onPauseChange(true);
    this.techDialog.showModal();
    if (this.techTreeContainer) {
      this.techTreeContainer.scrollTop = 0;
    }
  }

  _renderTechTree(sim) {
    if (!this.techTreeContainer) return;
    this.techTreeContainer.replaceChildren();

    const playerTeam = sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || sim?.players?.[playerTeam] || {};
    const ownedBuildings = new Set();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedBuildings.add(b.type);
      }
    }

    const isResearchDone = (id) => {
      if (sim && typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
      const r = team.research || team.upgrades || team.completedResearch;
      if (!r) return false;
      if (r instanceof Set) return r.has(id);
      if (Array.isArray(r)) return r.includes(id);
      return Boolean(r[id]);
    };

    const tiers = [
      { tier: 1, title: 'TIER 1 — FOUNDATION & SKIRMISH', sub: 'Core economy, droids & perimeter defense' },
      { tier: 2, title: 'TIER 2 — ARMOR, SENSORS & SUPPORT', sub: 'Foundry vehicles, Radar uplink & SAM defense' },
      { tier: 3, title: 'TIER 3 — APEX RESONANCE & ORBITAL', sub: 'VTOL gunships, Striders, Obelisk & Catalyst Cannon' },
    ];

    const getPrereqTier = (prereq = []) => {
      let maxT = 1;
      for (const p of prereq) {
        const t = BUILDINGS[p]?.tier || 1;
        if (t > maxT) maxT = t;
      }
      return maxT;
    };

    const formatPrereqs = (prereq = []) => {
      if (!prereq.length) return 'BASE CORE';
      return prereq.map((p) => BUILDINGS[p]?.short || p.toUpperCase()).join(' + ');
    };

    const buildNode = ({ id, name, kindLabel, desc, prereq, cost, status, statusText }) => {
      const card = document.createElement('div');
      card.className = `tech-node ${status}`;

      const icon = document.createElement('div');
      icon.className = 'tech-node-icon';
      icon.innerHTML = EMBLEM_SVGS[id] || '';

      const info = document.createElement('div');
      info.className = 'tech-node-info';

      const top = document.createElement('div');
      top.className = 'tech-node-top';
      const nameEl = document.createElement('span');
      nameEl.className = 'tech-node-name';
      nameEl.textContent = name;
      const kindEl = document.createElement('span');
      kindEl.className = 'tech-node-kind';
      kindEl.textContent = cost ? `${kindLabel} · $${cost}` : kindLabel;
      top.append(nameEl, kindEl);

      const descEl = document.createElement('div');
      descEl.className = 'tech-node-desc';
      descEl.textContent = desc;

      const meta = document.createElement('div');
      meta.className = 'tech-node-meta';
      const prereqEl = document.createElement('span');
      prereqEl.className = 'tech-node-prereq';
      prereqEl.textContent = `REQ: ${formatPrereqs(prereq)}`;
      const badgeEl = document.createElement('span');
      badgeEl.className = `tech-node-badge ${status}`;
      badgeEl.textContent = statusText;
      meta.append(prereqEl, badgeEl);

      info.append(top, descEl, meta);
      card.append(icon, info);
      return card;
    };

    const allBuildings = ['yard', ...BUILDING_ORDER];

    for (const tInfo of tiers) {
      const block = document.createElement('section');
      block.className = 'tech-tier-block';

      const header = document.createElement('div');
      header.className = 'tech-tier-header';
      const titleEl = document.createElement('span');
      titleEl.className = 'tech-tier-title';
      titleEl.textContent = tInfo.title;
      const subEl = document.createElement('span');
      subEl.className = 'tech-tier-sub';
      subEl.textContent = tInfo.sub;
      header.append(titleEl, subEl);

      const grid = document.createElement('div');
      grid.className = 'tech-node-grid';

      for (const bId of allBuildings) {
        const b = BUILDINGS[bId];
        if (!b || b.tier !== tInfo.tier) continue;
        const owned = ownedBuildings.has(b.id);
        const prereqsMet = (b.prereq || []).every((p) => ownedBuildings.has(p));
        const status = owned ? 'owned' : prereqsMet ? 'available' : 'locked';
        const statusText = owned ? 'OWNED' : prereqsMet ? 'AVAILABLE' : 'LOCKED';
        grid.appendChild(buildNode({
          id: b.id,
          name: b.name,
          kindLabel: 'BLDG',
          desc: b.desc,
          prereq: b.prereq,
          cost: b.cost,
          status,
          statusText,
        }));
      }

      for (const uId of UNIT_ORDER) {
        const u = UNITS[uId];
        if (!u || u.tier !== tInfo.tier) continue;
        const prereqsMet = (u.prereq || []).every((p) => ownedBuildings.has(p));
        const status = prereqsMet ? 'available' : 'locked';
        const statusText = prereqsMet ? 'AVAILABLE' : 'LOCKED';
        grid.appendChild(buildNode({
          id: u.id,
          name: u.name,
          kindLabel: u.flying ? 'AIR' : u.category === 'droid' ? 'DROID' : 'VEH',
          desc: u.desc,
          prereq: u.prereq,
          cost: u.cost,
          status,
          statusText,
        }));
      }

      for (const rId of RESEARCH_ORDER) {
        const r = RESEARCH[rId];
        if (!r || getPrereqTier(r.prereq) !== tInfo.tier) continue;
        const done = isResearchDone(r.id);
        const prereqsMet = (r.prereq || []).every((p) => ownedBuildings.has(p));
        const status = done ? 'owned' : prereqsMet ? 'available' : 'locked';
        const statusText = done ? 'DONE ✓' : prereqsMet ? 'AVAILABLE' : 'LOCKED';
        grid.appendChild(buildNode({
          id: r.id,
          name: r.name,
          kindLabel: 'TECH',
          desc: r.desc,
          prereq: r.prereq,
          cost: r.cost,
          status,
          statusText,
        }));
      }

      for (const p of Object.values(POWERS)) {
        if (getPrereqTier(p.prereq) !== tInfo.tier) continue;
        const unlocked = (p.prereq || []).every((req) => ownedBuildings.has(req));
        const status = unlocked ? 'owned' : 'locked';
        const statusText = unlocked ? 'UNLOCKED' : 'LOCKED';
        grid.appendChild(buildNode({
          id: p.id,
          name: p.name,
          kindLabel: 'POWER',
          desc: p.desc,
          prereq: p.prereq,
          cost: 0,
          status,
          statusText,
        }));
      }

      block.append(header, grid);
      this.techTreeContainer.appendChild(block);
    }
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
    for (const d of [this.skirmishDialog, this.helpDialog, this.techDialog, this.endgameDialog]) {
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
