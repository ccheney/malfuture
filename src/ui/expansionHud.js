/**
 * Expansion HUD & Lobby Mutators Controller.
 * Manages:
 *  - Lobby Mutators toggle grid (.mutator-panel)
 *  - Core Vault 5-slot strip & Tier/Calldown pills (#relic-vault-strip)
 *  - Cataclysm alert & countdown banner (#cataclysm-banner)
 *  - Relic Ascendance & Sacred Resonator hold timers (#ascendance-banner)
 *  - Contextual Inspector extras (DROP CORE, EJECT GARRISON, HACK BRIDGE, INFILTRATE LAB)
 */
import { clamp } from '../engine/math.js';
import { BUILDINGS, getDefName } from '../game/config.js';
import {
  closePopover,
  installSafariHintGuard,
  isPopoverOpen,
  openPopover,
  positionAnchoredFallback,
  supportsAnchorPositioning,
  supportsNativePopover,
  togglePopover,
  wirePopoverAria,
} from './popoverHelpers.js';

export const EXPANSION_MUTATOR_DEFAULTS = Object.freeze({
  relics: true,
  relicVictory: true,
  caches: 'standard',
  disasters: 'standard',
  bridges: true,
  sacredVictory: true,
});

const CACHE_MODES = [
  { value: 'off', label: 'OFF' },
  { value: 'standard', label: 'STD' },
  { value: 'chaos', label: 'CHAOS' },
];

const DISASTER_MODES = [
  { value: 'off', label: 'OFF' },
  { value: 'rare', label: 'RARE' },
  { value: 'standard', label: 'STD' },
  { value: 'chaos', label: 'CHAOS' },
];

function normalizeMutators(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const caches = ['off', 'standard', 'chaos'].includes(src.caches) ? src.caches : EXPANSION_MUTATOR_DEFAULTS.caches;
  const disasters = ['off', 'rare', 'standard', 'chaos'].includes(src.disasters)
    ? src.disasters
    : EXPANSION_MUTATOR_DEFAULTS.disasters;
  return {
    relics: src.relics !== undefined ? Boolean(src.relics) : EXPANSION_MUTATOR_DEFAULTS.relics,
    relicVictory: src.relicVictory !== undefined ? Boolean(src.relicVictory) : EXPANSION_MUTATOR_DEFAULTS.relicVictory,
    caches,
    disasters,
    bridges: src.bridges !== undefined ? Boolean(src.bridges) : EXPANSION_MUTATOR_DEFAULTS.bridges,
    sacredVictory:
      src.sacredVictory !== undefined ? Boolean(src.sacredVictory) : EXPANSION_MUTATOR_DEFAULTS.sacredVictory,
  };
}

function formatTimerClock(seconds) {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function isFriendlyTeam(sim, playerTeam, teamId) {
  if (teamId === playerTeam) return true;
  if (teamId == null || teamId < 0) return false;
  if (typeof sim?.isEnemyTeam === 'function') return !sim.isEnemyTeam(playerTeam, teamId);
  const pAll = sim?.teams?.[playerTeam]?.allianceTeam;
  const oAll = sim?.teams?.[teamId]?.allianceTeam;
  if (pAll !== undefined && oAll !== undefined) return pAll === oAll;
  return false;
}

function formatHolderLabel(sim, playerTeam, teamId, allianceTeam = null) {
  if (teamId != null && teamId >= 0 && sim?.teams?.[teamId]) {
    const t = sim.teams[teamId];
    const faction = String(t.faction || 'COMMAND').toUpperCase();
    const rel = isFriendlyTeam(sim, playerTeam, teamId) ? 'ALLY' : 'HOSTILE';
    return `P${teamId + 1} ${faction} · ${rel}`;
  }
  if (allianceTeam != null) {
    const pAll = sim?.teams?.[playerTeam]?.allianceTeam;
    const rel = pAll != null && pAll === allianceTeam ? 'ALLY' : 'HOSTILE';
    return `TEAM ${allianceTeam} · ${rel}`;
  }
  return 'CONTESTED';
}

export class ExpansionHud {
  constructor({ root = null, callbacks = {} } = {}) {
    this.root = root || (typeof document !== 'undefined' ? document.getElementById('app') : null);
    this.cb = callbacks || {};

    this.dockEl = null;
    this.vaultEl = null;
    this.vaultToggleBtn = null;
    this.vaultCountEl = null;
    this.vaultSlots = [];
    this.tierBadges = [];
    this.vaultActiveSummaryEl = null;
    this.vaultPopoverEl = null;
    this._vaultPopoverOpen = false;
    this._lastVaultPopoverData = null;
    this.calldownsEl = null;
    this.btnDropBunker = null;
    this.bunkerTimerEl = null;
    this.btnSkyDrop = null;
    this.skyDropTimerEl = null;

    this.cataclysmEl = null;
    this.cataclysmTitleEl = null;
    this.cataclysmSubEl = null;
    this.cataclysmTimerEl = null;
    this.cataclysmJumpBtn = null;
    this.cataclysmBarFill = null;

    this.ascendanceEl = null;
    this.relicAscRow = null;
    this.relicAscHolder = null;
    this.relicAscClock = null;
    this.relicAscFill = null;
    this.sacredAscRow = null;
    this.sacredAscHolder = null;
    this.sacredAscClock = null;
    this.sacredAscFill = null;

    this._lastCataclysmTarget = null;
    this._domCache = Object.create(null);
    this._boundMutatorHandlers = new WeakMap();
  }

  _setText(key, el, val) {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.textContent = val;
  }

  _setHidden(key, el, val) {
    const b = Boolean(val);
    if (!el || this._domCache[key] === b) return;
    this._domCache[key] = b;
    el.hidden = b;
  }

  _setClass(key, el, val) {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.className = val;
  }

  _setWidth(key, el, val) {
    if (!el || this._domCache[key] === val) return;
    this._domCache[key] = val;
    el.style.width = val;
  }

  /**
   * Mounts Core Vault strip, Cataclysm banner, and Ascendance timers into HUD containers.
   * Accepts `{ topHud, app, vaultContainer, cataclysmContainer, ascendanceContainer, mutatorsContainer, mutators, onMutatorChange }`
   * or a single HTMLElement.
   */
  mount(containers = {}) {
    if (typeof document === 'undefined') return this;
    const opts = containers instanceof HTMLElement ? { topHud: containers } : containers || {};

    const hudHost =
      opts.topHud ||
      opts.hudContainer ||
      document.getElementById('top-left-hud') ||
      opts.app ||
      this.root ||
      document.getElementById('app') ||
      document.body;

    if (!this.dockEl) {
      this.dockEl = document.getElementById('expansion-hud-dock') || document.createElement('div');
      this.dockEl.id = 'expansion-hud-dock';
      this.dockEl.className = 'expansion-hud-dock';
    }
    if (
      hudHost &&
      this.dockEl.parentElement !== hudHost &&
      !opts.vaultContainer &&
      !opts.cataclysmContainer &&
      !opts.ascendanceContainer
    ) {
      hudHost.appendChild(this.dockEl);
    }

    this._ensureVaultStrip(opts.vaultContainer || this.dockEl);
    this._ensureCataclysmBanner(opts.cataclysmContainer || this.dockEl);
    this._ensureAscendanceBanner(opts.ascendanceContainer || this.dockEl);

    if (opts.mutatorsContainer) {
      opts.mutatorsContainer.innerHTML = this.buildMutatorsMarkup(opts.mutators);
      if (opts.onMutatorChange || this.cb.onMutatorChange) {
        this.bindMutators(opts.mutatorsContainer, opts.onMutatorChange || this.cb.onMutatorChange);
      }
    }

    return this;
  }

  _ensureVaultStrip(host) {
    if (!this.vaultEl) {
      const existing = document.getElementById('relic-vault-strip');
      if (existing) {
        this.vaultEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'relic-vault-strip';
        el.setAttribute('aria-label', 'Singularity Core Vault');
        el.hidden = true;
        el.innerHTML = `
          <button type="button" id="relic-vault-toggle-btn" class="relic-vault-head relic-vault-head-btn" popovertarget="relic-vault-popover" aria-label="Toggle Core Vault Bonus Breakdown">
            <span class="relic-vault-label">CORE VAULT</span>
            <span id="relic-vault-count" class="relic-vault-count">0/5</span>
          </button>
          <div class="relic-slots" role="group" aria-label="Singularity Core Slots">
            <span class="relic-slot" data-slot="0" title="Empty Core Slot"></span>
            <span class="relic-slot" data-slot="1" title="Empty Core Slot"></span>
            <span class="relic-slot" data-slot="2" title="Empty Core Slot"></span>
            <span class="relic-slot" data-slot="3" title="Empty Core Slot"></span>
            <span class="relic-slot" data-slot="4" title="Empty Core Slot"></span>
          </div>
          <div class="relic-divider" aria-hidden="true"></div>
          <div class="relic-tier-badges">
            <span class="relic-tier-badge tier-1" data-tier="1" title="Core 1 — Industrial Overdrive: +20% VTX & Alloy yield, +15% unit build speed">OVERDRIVE</span>
            <span class="relic-tier-badge tier-2" data-tier="2" title="Core 2 — Apex Protocol: Faction Combat Doctrine & Calldown">APEX</span>
            <span class="relic-tier-badge tier-3" data-tier="3" title="Core 3+ — Singularity Supercharge: -40% Catalyst CD, +25% Defense Power">SUPERCHARGE</span>
          </div>
          <div id="expansion-calldowns" class="calldown-pills" hidden>
            <button type="button" id="btn-calldown-bunker" class="comic-btn calldown-pill bunker" hidden title="Ironbloom Apex Protocol — Call Orbital Drop-Bunker">
              <span>DROP-BUNKER</span>
              <span id="calldown-bunker-timer" class="calldown-timer">READY</span>
            </button>
            <button type="button" id="btn-calldown-skydrop" class="comic-btn calldown-pill skydrop" hidden title="Sky-Drop Pad — Deploy Free Drop-Pod Squad">
              <span>SKY-DROP</span>
              <span id="calldown-skydrop-timer" class="calldown-timer">READY</span>
            </button>
          </div>
          <div id="relic-vault-active-summary" class="relic-vault-active-summary" hidden></div>
        `;
        this.vaultEl = el;
      }

      this.vaultToggleBtn = this.vaultEl.querySelector('#relic-vault-toggle-btn');
      this.vaultCountEl = this.vaultEl.querySelector('#relic-vault-count');
      this.vaultSlots = Array.from(this.vaultEl.querySelectorAll('.relic-slot'));
      this.tierBadges = Array.from(this.vaultEl.querySelectorAll('.relic-tier-badge'));
      this.vaultActiveSummaryEl = this.vaultEl.querySelector('#relic-vault-active-summary');
      this.calldownsEl = this.vaultEl.querySelector('#expansion-calldowns');
      this.btnDropBunker = this.vaultEl.querySelector('#btn-calldown-bunker');
      this.bunkerTimerEl = this.vaultEl.querySelector('#calldown-bunker-timer');
      this.btnSkyDrop = this.vaultEl.querySelector('#btn-calldown-skydrop');
      this.skyDropTimerEl = this.vaultEl.querySelector('#calldown-skydrop-timer');

      if (this.vaultToggleBtn && !this.vaultToggleBtn.hasAttribute('popovertarget')) {
        this.vaultToggleBtn.setAttribute('popovertarget', 'relic-vault-popover');
      }

      if (!this.vaultEl.dataset.popoverBound) {
        this.vaultEl.dataset.popoverBound = '1';
        this.vaultEl.addEventListener('click', (e) => {
          if (e.target?.closest?.('#expansion-calldowns')) return;
          const hitNativeBtn =
            e.target?.closest?.('#relic-vault-toggle-btn') &&
            this.vaultToggleBtn?.hasAttribute('popovertarget') &&
            supportsNativePopover(this.vaultPopoverEl);
          this.cb.onUiClick?.();
          if (hitNativeBtn) return;
          e.stopPropagation();
          this._toggleVaultPopover();
        });
      }

      if (this.btnDropBunker && !this.btnDropBunker.dataset.bound) {
        this.btnDropBunker.dataset.bound = '1';
        this.btnDropBunker.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this.cb.onCallDropBunker?.();
        });
      }
      if (this.btnSkyDrop && !this.btnSkyDrop.dataset.bound) {
        this.btnSkyDrop.dataset.bound = '1';
        this.btnSkyDrop.addEventListener('click', () => {
          this.cb.onUiClick?.();
          this.cb.onCallSkyDrop?.();
        });
      }
    }

    if (host && this.vaultEl.parentElement !== host) {
      host.appendChild(this.vaultEl);
    }

    if (!this.vaultPopoverEl) {
      const existingPop = document.getElementById('relic-vault-popover');
      if (existingPop) {
        this.vaultPopoverEl = existingPop;
      } else {
        const pop = document.createElement('aside');
        pop.id = 'relic-vault-popover';
        pop.className = 'comic-panel relic-vault-popover';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-label', 'Core Vault Bonus Breakdown');
        this.vaultPopoverEl = pop;
      }

      this.vaultPopoverEl.setAttribute('popover', 'auto');
      this.vaultPopoverEl.removeAttribute('hidden');
      installSafariHintGuard(document);

      if (!this.vaultPopoverEl.dataset.bound) {
        this.vaultPopoverEl.dataset.bound = '1';
        wirePopoverAria(this.vaultToggleBtn || this.vaultEl, this.vaultPopoverEl, { kind: 'dialog' });

        this.vaultPopoverEl.addEventListener(
          'beforetoggle',
          (e) => {
            const toggleEvt = /** @type {ToggleEvent} */ (e);
            if (toggleEvt.newState === 'open' && this._lastVaultPopoverData) {
              this._renderVaultPopover(this._lastVaultPopoverData);
            }
          },
          { capture: true }
        );

        this.vaultPopoverEl.addEventListener(
          'toggle',
          (e) => {
            const toggleEvt = /** @type {ToggleEvent} */ (e);
            const open = toggleEvt.newState ? toggleEvt.newState === 'open' : isPopoverOpen(this.vaultPopoverEl);
            this._vaultPopoverOpen = open;
            this.vaultEl?.setAttribute('aria-expanded', String(open));
            if (open) {
              if (this._lastVaultPopoverData) {
                this._renderVaultPopover(this._lastVaultPopoverData);
              }
              if (!supportsAnchorPositioning() && this.vaultEl) {
                positionAnchoredFallback(this.vaultEl, this.vaultPopoverEl, { placement: 'bottom-start', gap: 6 });
              }
            }
          },
          { capture: true }
        );

        if (!supportsNativePopover(this.vaultPopoverEl)) {
          document.addEventListener('click', (e) => {
            if (!this._vaultPopoverOpen) return;
            if (this.vaultEl?.contains(e.target) || this.vaultPopoverEl?.contains(e.target)) return;
            this._setVaultPopoverOpen(false);
          });
          document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this._vaultPopoverOpen) {
              this._setVaultPopoverOpen(false);
            }
          });
        }
      }
    }

    if (host && this.vaultPopoverEl.parentElement !== host) {
      host.appendChild(this.vaultPopoverEl);
    }
  }

  _setVaultPopoverOpen(open) {
    if (!this.vaultPopoverEl || !this.vaultEl) return;
    const shouldShow = Boolean(open) && !this.vaultEl.hidden;
    this._vaultPopoverOpen = shouldShow;
    if (shouldShow) {
      if (this._lastVaultPopoverData) {
        this._renderVaultPopover(this._lastVaultPopoverData);
      }
      openPopover(this.vaultPopoverEl, this.vaultEl);
      if (!supportsAnchorPositioning()) {
        positionAnchoredFallback(this.vaultEl, this.vaultPopoverEl, { placement: 'bottom-start', gap: 6 });
      }
    } else {
      closePopover(this.vaultPopoverEl);
    }
    this.vaultEl.setAttribute('aria-expanded', String(shouldShow));
    this.vaultToggleBtn?.setAttribute('aria-expanded', String(shouldShow));
  }

  _toggleVaultPopover() {
    if (!this.vaultPopoverEl || !this.vaultEl) return;
    if (this.vaultEl.hidden) {
      closePopover(this.vaultPopoverEl);
      return;
    }
    if (supportsNativePopover(this.vaultPopoverEl)) {
      const nextOpen = togglePopover(this.vaultPopoverEl, this.vaultEl);
      this._vaultPopoverOpen = nextOpen;
      if (nextOpen) {
        if (this._lastVaultPopoverData) {
          this._renderVaultPopover(this._lastVaultPopoverData);
        }
        if (!supportsAnchorPositioning()) {
          positionAnchoredFallback(this.vaultEl, this.vaultPopoverEl, { placement: 'bottom-start', gap: 6 });
        }
      }
    } else {
      this._setVaultPopoverOpen(!isPopoverOpen(this.vaultPopoverEl));
    }
  }

  _resolveVaultTierSpecs(bonuses, localFaction, effectiveOwned) {
    if (Array.isArray(bonuses?.tiers) && bonuses.tiers.length > 0) {
      return bonuses.tiers;
    }
    const apexSummary =
      localFaction === 'glassbone'
        ? 'Prism & Rail beams chain to a 2nd target'
        : localFaction === 'chitin'
          ? '2× Vitrix regen & spawn sporelings on death'
          : localFaction === 'aurelia'
            ? '+15% Armor & +1 beam chain target'
            : localFaction === 'rustborn'
              ? '+30% Salvage yield & +1.2 Siege splash'
              : '+20% Armor, +1.5 Siege splash & Orbital Drop-Bunker';
    return [
      {
        tier: 1,
        name: 'Industrial Overdrive',
        active: effectiveOwned >= 1,
        summary: '+20% VTX & Alloy yield, +15% unit build speed',
      },
      {
        tier: 2,
        name: 'Apex Protocol',
        active: effectiveOwned >= 2,
        summary: apexSummary,
      },
      {
        tier: 3,
        name: 'Singularity Supercharge',
        active: effectiveOwned >= 3,
        summary: '+25% Defense damage & fire rate, -40% Catalyst CD',
      },
    ];
  }

  _resolveVaultActiveEffects(bonuses, localFaction, effectiveOwned) {
    if (Array.isArray(bonuses?.activeEffects) && bonuses.activeEffects.length > 0) {
      return bonuses.activeEffects;
    }
    const out = [];
    if (effectiveOwned >= 1 || bonuses?.industrialOverdrive) {
      out.push('+20% VTX/ALY · +15% BUILD');
    }
    if (effectiveOwned >= 2 || bonuses?.apexProtocol) {
      if (localFaction === 'glassbone') out.push('APEX: +1 BEAM CHAIN');
      else if (localFaction === 'chitin') out.push('APEX: 2× REGEN · SPORELINGS');
      else if (localFaction === 'aurelia') out.push('APEX: +15% ARMOR · +1 CHAIN');
      else if (localFaction === 'rustborn') out.push('APEX: +30% SALVAGE · +1.2 SPLASH');
      else out.push('APEX: +20% ARMOR · DROP-BUNKER');
    }
    if (effectiveOwned >= 3 || bonuses?.singularitySupercharge) {
      out.push('+25% DEF · -40% CATALYST');
    }
    return out;
  }

  _renderVaultPopover(data) {
    if (!this.vaultPopoverEl || !data) return;
    const socketLines =
      data.socketedEntries.length > 0 ? data.socketedEntries.map((s) => `${s.name}:${s.count}`).join(',') : 'none';
    const key = [
      data.effectiveOwned,
      data.totalCores,
      data.localFaction,
      data.tiers.map((t) => `${t.tier}:${t.active ? 1 : 0}:${t.summary}`).join('|'),
      socketLines,
      data.ascLine,
    ].join('#');
    if (this._domCache.vaultPopoverKey === key) return;
    this._domCache.vaultPopoverKey = key;

    this.vaultPopoverEl.replaceChildren();

    const head = document.createElement('div');
    head.className = 'rv-pop-head';
    const title = document.createElement('span');
    title.className = 'rv-pop-title';
    title.textContent = 'SINGULARITY CORE VAULT';
    const count = document.createElement('span');
    count.className = 'rv-pop-count';
    count.textContent = `${data.effectiveOwned}/${Math.max(data.totalCores, 0)} SOCKETED`;
    head.append(title, count);

    const tiersWrap = document.createElement('div');
    tiersWrap.className = 'rv-pop-tiers';
    for (const t of data.tiers) {
      const row = document.createElement('div');
      row.className = `rv-pop-tier-row tier-${t.tier}${t.active ? ' is-active' : ' is-locked'}`;
      const top = document.createElement('div');
      top.className = 'rv-pop-tier-top';
      const name = document.createElement('span');
      name.className = 'rv-pop-tier-name';
      name.textContent = `T${t.tier} · ${t.name} (${t.tier}${t.tier >= 3 ? '+' : ''} Core${t.tier > 1 ? 's' : ''})`;
      const badge = document.createElement('span');
      badge.className = `rv-pop-state ${t.active ? 'is-active' : 'is-locked'}`;
      badge.textContent = t.active ? 'ACTIVE' : 'LOCKED';
      top.append(name, badge);

      const desc = document.createElement('div');
      desc.className = 'rv-pop-tier-desc';
      desc.textContent = t.summary;
      row.append(top, desc);
      tiersWrap.appendChild(row);
    }

    const socketsWrap = document.createElement('div');
    socketsWrap.className = 'rv-pop-section';
    const socketsHdr = document.createElement('div');
    socketsHdr.className = 'rv-pop-sec-label';
    socketsHdr.textContent = 'SOCKETED STRUCTURES';
    socketsWrap.appendChild(socketsHdr);
    if (data.socketedEntries.length > 0) {
      for (const entry of data.socketedEntries) {
        const item = document.createElement('div');
        item.className = 'rv-pop-socket-item';
        item.textContent = `◆ ${entry.name} · ${entry.count} Core${entry.count > 1 ? 's' : ''}`;
        socketsWrap.appendChild(item);
      }
    } else {
      const empty = document.createElement('div');
      empty.className = 'rv-pop-socket-empty';
      empty.textContent = 'Deliver Singularity Cores to Yard or Resonance Lab';
      socketsWrap.appendChild(empty);
    }

    const ascWrap = document.createElement('div');
    ascWrap.className = 'rv-pop-asc';
    ascWrap.textContent = data.ascLine;

    this.vaultPopoverEl.append(head, tiersWrap, socketsWrap, ascWrap);
  }

  _ensureCataclysmBanner(host) {
    if (!this.cataclysmEl) {
      const existing = document.getElementById('cataclysm-banner');
      if (existing) {
        this.cataclysmEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'cataclysm-banner';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.hidden = true;
        el.innerHTML = `
          <div class="cataclysm-row">
            <div class="cataclysm-left">
              <span class="cataclysm-dot" aria-hidden="true"></span>
              <div>
                <div id="cataclysm-title" class="cataclysm-title">ORBITAL RE-ENTRY</div>
                <div id="cataclysm-sub" class="cataclysm-sub">TRAJECTORY LOCKED</div>
              </div>
            </div>
            <div class="cataclysm-right">
              <span id="cataclysm-timer" class="cataclysm-timer">T-12.0s</span>
              <button type="button" id="cataclysm-jump-btn" class="comic-btn cataclysm-jump-btn" hidden>LOCATE</button>
            </div>
          </div>
          <div class="cataclysm-bar-track">
            <div id="cataclysm-bar-fill" class="cataclysm-bar-fill"></div>
          </div>
        `;
        this.cataclysmEl = el;
      }

      this.cataclysmTitleEl = this.cataclysmEl.querySelector('#cataclysm-title');
      this.cataclysmSubEl = this.cataclysmEl.querySelector('#cataclysm-sub');
      this.cataclysmTimerEl = this.cataclysmEl.querySelector('#cataclysm-timer');
      this.cataclysmJumpBtn = this.cataclysmEl.querySelector('#cataclysm-jump-btn');
      this.cataclysmBarFill = this.cataclysmEl.querySelector('#cataclysm-bar-fill');

      if (this.cataclysmJumpBtn && !this.cataclysmJumpBtn.dataset.bound) {
        this.cataclysmJumpBtn.dataset.bound = '1';
        this.cataclysmJumpBtn.addEventListener('click', () => {
          this.cb.onUiClick?.();
          if (this._lastCataclysmTarget) {
            this.cb.onJumpToTarget?.(this._lastCataclysmTarget);
          }
        });
      }
    }

    if (host && this.cataclysmEl.parentElement !== host) {
      host.appendChild(this.cataclysmEl);
    }
  }

  _ensureAscendanceBanner(host) {
    if (!this.ascendanceEl) {
      const existing = document.getElementById('ascendance-banner');
      if (existing) {
        this.ascendanceEl = existing;
      } else {
        const el = document.createElement('section');
        el.id = 'ascendance-banner';
        el.setAttribute('aria-label', 'Strategic Victory Countdowns');
        el.hidden = true;
        el.innerHTML = `
          <div id="ascendance-relic-row" class="ascendance-row kind-relic" hidden>
            <div class="ascendance-head">
              <span class="ascendance-title">◆ RELIC ASCENDANCE</span>
              <span id="ascendance-relic-holder" class="ascendance-holder">P1 · ALLY</span>
              <span id="ascendance-relic-clock" class="ascendance-clock">05:00</span>
            </div>
            <div class="ascendance-track">
              <div id="ascendance-relic-fill" class="ascendance-fill"></div>
            </div>
          </div>
          <div id="ascendance-sacred-row" class="ascendance-row kind-sacred" hidden>
            <div class="ascendance-head">
              <span class="ascendance-title">◈ SACRED RESONATORS</span>
              <span id="ascendance-sacred-holder" class="ascendance-holder">3/3 · ALLY</span>
              <span id="ascendance-sacred-clock" class="ascendance-clock">06:00</span>
            </div>
            <div class="ascendance-track">
              <div id="ascendance-sacred-fill" class="ascendance-fill"></div>
            </div>
          </div>
        `;
        this.ascendanceEl = el;
      }

      this.relicAscRow = this.ascendanceEl.querySelector('#ascendance-relic-row');
      this.relicAscHolder = this.ascendanceEl.querySelector('#ascendance-relic-holder');
      this.relicAscClock = this.ascendanceEl.querySelector('#ascendance-relic-clock');
      this.relicAscFill = this.ascendanceEl.querySelector('#ascendance-relic-fill');

      this.sacredAscRow = this.ascendanceEl.querySelector('#ascendance-sacred-row');
      this.sacredAscHolder = this.ascendanceEl.querySelector('#ascendance-sacred-holder');
      this.sacredAscClock = this.ascendanceEl.querySelector('#ascendance-sacred-clock');
      this.sacredAscFill = this.ascendanceEl.querySelector('#ascendance-sacred-fill');
    }

    if (host && this.ascendanceEl.parentElement !== host) {
      host.appendChild(this.ascendanceEl);
    }
  }

  /**
   * Generates compact HTML markup for the lobby mutator toggle grid.
   */
  buildMutatorsMarkup(mutators = EXPANSION_MUTATOR_DEFAULTS) {
    const m = normalizeMutators(mutators);

    const renderSeg = (key, options, current) =>
      options
        .map((opt) => {
          const active = opt.value === current;
          return `<button type="button" class="mutator-seg-btn${active ? ' active' : ''}" data-mutator="${key}" data-value="${opt.value}" aria-pressed="${active}">${opt.label}</button>`;
        })
        .join('');

    return `
      <div class="mutator-panel" data-mutator-panel>
        <div class="mutator-head">
          <span class="mutator-title">Tactical Mutators</span>
          <div class="mutator-head-right">
            <span class="mutator-meta">Match Rules</span>
            <button type="button" class="comic-btn mutator-reset-btn" data-mutator-reset title="Reset mutators to standard defaults">Reset Defaults</button>
          </div>
        </div>
        <div class="mutator-grid">
          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-relics">Singularity Relics</label>
                <span class="mutator-sub">Ancient orbital cores &amp; vault tiers</span>
              </div>
              <input type="checkbox" id="mut-relics" class="mutator-switch" data-mutator="relics"${m.relics ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item${m.relics ? '' : ' is-disabled'}" data-mutator-item="relicVictory">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-relic-victory">Relic Victory</label>
                <span class="mutator-sub">300s ascendance countdown win condition</span>
              </div>
              <input type="checkbox" id="mut-relic-victory" class="mutator-switch" data-mutator="relicVictory"${m.relicVictory ? ' checked' : ''}${m.relics ? '' : ' disabled'}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-bridges">Destructible Bridges</label>
                <span class="mutator-sub">Bridge collapse &amp; Sapper holo-repairs</span>
              </div>
              <input type="checkbox" id="mut-bridges" class="mutator-switch" data-mutator="bridges"${m.bridges ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-toggle-row">
              <div class="mutator-label-wrap">
                <label class="mutator-label" for="mut-sacred">Sacred Resonators</label>
                <span class="mutator-sub">3-spire King-of-the-Hill control victory</span>
              </div>
              <input type="checkbox" id="mut-sacred" class="mutator-switch" data-mutator="sacredVictory"${m.sacredVictory ? ' checked' : ''}>
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-label-wrap">
              <span class="mutator-label">Supply Caches</span>
              <span class="mutator-sub">Salvage drop frequency across sectors</span>
            </div>
            <div class="mutator-seg-group" role="group" aria-label="Supply Caches">
              ${renderSeg('caches', CACHE_MODES, m.caches)}
            </div>
          </div>

          <div class="mutator-item">
            <div class="mutator-label-wrap">
              <span class="mutator-label">Cataclysm Disasters</span>
              <span class="mutator-sub">Orbital crashes &amp; seismic events</span>
            </div>
            <div class="mutator-seg-group" role="group" aria-label="Cataclysm Disasters">
              ${renderSeg('disasters', DISASTER_MODES, m.disasters)}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Reads the current mutators object from a rendered mutator container.
   */
  readMutators(container) {
    if (!container) return { ...EXPANSION_MUTATOR_DEFAULTS };
    const out = { ...EXPANSION_MUTATOR_DEFAULTS };
    for (const chk of container.querySelectorAll('.mutator-switch[data-mutator]')) {
      out[chk.dataset.mutator] = Boolean(chk.checked);
    }
    for (const btn of container.querySelectorAll('.mutator-seg-btn.active[data-mutator]')) {
      out[btn.dataset.mutator] = btn.dataset.value;
    }
    return normalizeMutators(out);
  }

  /**
   * Synchronizes a rendered mutator container's controls to match `mutators`.
   */
  syncMutators(container, mutators = EXPANSION_MUTATOR_DEFAULTS) {
    if (!container) return;
    const m = normalizeMutators(mutators);
    for (const chk of container.querySelectorAll('.mutator-switch[data-mutator]')) {
      const key = chk.dataset.mutator;
      if (key in m) {
        chk.checked = Boolean(m[key]);
      }
      if (key === 'relicVictory') {
        chk.disabled = !m.relics;
        const item = chk.closest('[data-mutator-item="relicVictory"]');
        item?.classList.toggle('is-disabled', !m.relics);
      }
    }
    for (const btn of container.querySelectorAll('.mutator-seg-btn[data-mutator]')) {
      const key = btn.dataset.mutator;
      const active = btn.dataset.value === m[key];
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  }

  /**
   * Binds interactive listeners on a mutator panel container and fires `onChange(nextMutators, key, value)`.
   */
  bindMutators(container, onChange) {
    if (!container) return;
    const prev = this._boundMutatorHandlers.get(container);
    if (prev) {
      container.removeEventListener('change', prev.onChangeEvt);
      container.removeEventListener('click', prev.onClickEvt);
    }

    const emit = (key, value) => {
      const next = this.readMutators(container);
      this.syncMutators(container, next);
      onChange?.(next, key, value);
    };

    const onChangeEvt = (e) => {
      const chk = e.target.closest?.('.mutator-switch[data-mutator]');
      if (!chk) return;
      this.cb.onUiClick?.();
      emit(chk.dataset.mutator, Boolean(chk.checked));
    };

    const onClickEvt = (e) => {
      const segBtn = e.target.closest?.('.mutator-seg-btn[data-mutator]');
      if (segBtn) {
        const key = segBtn.dataset.mutator;
        const val = segBtn.dataset.value;
        for (const peer of container.querySelectorAll(`.mutator-seg-btn[data-mutator="${key}"]`)) {
          const active = peer === segBtn;
          peer.classList.toggle('active', active);
          peer.setAttribute('aria-pressed', String(active));
        }
        this.cb.onUiClick?.();
        emit(key, val);
        return;
      }

      const resetBtn = e.target.closest?.('[data-mutator-reset]');
      if (resetBtn) {
        this.cb.onUiClick?.();
        this.syncMutators(container, EXPANSION_MUTATOR_DEFAULTS);
        onChange?.({ ...EXPANSION_MUTATOR_DEFAULTS }, 'reset', true);
      }
    };

    container.addEventListener('change', onChangeEvt);
    container.addEventListener('click', onClickEvt);
    this._boundMutatorHandlers.set(container, { onChangeEvt, onClickEvt });
  }

  /**
   * Updates all floating expansion HUD panels from simulation & UI state at 60 FPS with minimal DOM churn.
   */
  update(sim, uiState = {}) {
    if (!sim) return;
    if (!this.vaultEl && typeof document !== 'undefined') {
      this.mount();
    }

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};

    this._updateVaultStrip(sim, playerTeam, team, uiState);
    this._updateCataclysmBanner(sim);
    this._updateAscendanceBanner(sim, playerTeam);
  }

  _updateVaultStrip(sim, playerTeam, team, uiState) {
    if (!this.vaultEl) return;

    const relicSys = sim.relics || sim.relicSystem || null;
    const worldSys = sim.world || sim.worldMechanics || null;
    const summary = typeof relicSys?.getHudSummary === 'function' ? relicSys.getHudSummary(playerTeam) : null;
    const relicsList = relicSys?.relics || relicSys?.cores || summary?.relics || [];

    const bonuses =
      typeof relicSys?.getTeamBonuses === 'function' ? relicSys.getTeamBonuses(playerTeam) : summary?.bonuses || null;

    let friendlySocketed = 0;
    let friendlyCarried = 0;
    const slotClasses = ['is-inactive', 'is-inactive', 'is-inactive', 'is-inactive', 'is-inactive'];
    const slotTitles = ['Inactive Slot', 'Inactive Slot', 'Inactive Slot', 'Inactive Slot', 'Inactive Slot'];

    if (Array.isArray(relicsList) && relicsList.length > 0) {
      const count = Math.min(5, relicsList.length);
      for (let i = 0; i < count; i++) {
        const r = relicsList[i];
        if (!r) continue;
        if (r.socketTeam != null && r.socketTeam >= 0) {
          if (isFriendlyTeam(sim, playerTeam, r.socketTeam)) {
            friendlySocketed++;
            slotClasses[i] = 'is-friendly-socket';
            slotTitles[i] = `Core #${i + 1}: Socketed in Friendly Vault`;
          } else {
            slotClasses[i] = 'is-enemy';
            slotTitles[i] = `Core #${i + 1}: Socketed by Hostile Force`;
          }
        } else if (r.carrierTeam != null && r.carrierTeam >= 0) {
          if (isFriendlyTeam(sim, playerTeam, r.carrierTeam)) {
            friendlyCarried++;
            slotClasses[i] = 'is-friendly-carrier';
            slotTitles[i] = `Core #${i + 1}: Carried by Friendly Unit`;
          } else {
            slotClasses[i] = 'is-enemy';
            slotTitles[i] = `Core #${i + 1}: Carried by Hostile Unit`;
          }
        } else {
          slotClasses[i] = 'is-ground';
          slotTitles[i] = r.exposed
            ? `Core #${i + 1}: Unclaimed (Beacon Exposed)`
            : `Core #${i + 1}: Unclaimed in Sector`;
        }
      }
    } else if (summary) {
      const total = clamp(Number(summary.totalCores ?? summary.total ?? 0), 0, 5);
      friendlySocketed = clamp(Number(summary.socketed ?? summary.teamSocketed ?? 0), 0, 5);
      friendlyCarried = clamp(Number(summary.carried ?? summary.teamCarried ?? 0), 0, 5 - friendlySocketed);
      for (let i = 0; i < total; i++) {
        if (i < friendlySocketed) {
          slotClasses[i] = 'is-friendly-socket';
          slotTitles[i] = 'Socketed Core';
        } else if (i < friendlySocketed + friendlyCarried) {
          slotClasses[i] = 'is-friendly-carrier';
          slotTitles[i] = 'Carried Core';
        } else {
          slotClasses[i] = 'is-ground';
          slotTitles[i] = 'Unclaimed / Enemy Core';
        }
      }
    }

    const totalCores = Math.min(5, relicsList.length || summary?.totalCores || 0);
    const effectiveOwned = summary?.teamSocketed ?? friendlySocketed;

    // Faction Calldowns: Ironbloom Core-2 Drop-Bunker & Neutral Tech Sky-Drop Pad
    const localFaction = team.faction || team.factionId || 'ironbloom';
    const bunkerUnlocked = Boolean(
      localFaction === 'ironbloom' &&
      (bonuses?.dropBunkerUnlocked || bonuses?.apex || effectiveOwned >= 2 || relicSys?.canUseDropBunker?.(playerTeam))
    );
    const bunkerCd = Math.max(
      0,
      Number(
        bonuses?.dropBunkerCooldown ?? relicSys?.getDropBunkerCooldown?.(playerTeam) ?? team.dropBunkerCooldown ?? 0
      )
    );

    const skyDropLandmark = (worldSys?.techLandmarks || []).find(
      (l) => l && (l.type === 'skydrop_pad' || l.kind === 'skydrop_pad') && l.owner === playerTeam
    );
    const skyDropUnlocked = Boolean(
      skyDropLandmark || worldSys?.hasTechLandmark?.(playerTeam, 'skydrop_pad') || team.hasSkyDropPad
    );
    const skyDropCd = Math.max(
      0,
      Number(
        worldSys?.getSkyDropCooldown?.(playerTeam) ??
          worldSys?.skyDropCooldowns?.[playerTeam] ??
          team.skyDropCooldown ??
          0
      )
    );

    const relicsDisabled = sim.mutators?.relics === false && totalCores === 0;
    const hideVault = relicsDisabled && !bunkerUnlocked && !skyDropUnlocked;
    this._setHidden('vaultHidden', this.vaultEl, hideVault);
    if (hideVault) {
      if (this.vaultPopoverEl) closePopover(this.vaultPopoverEl);
      return;
    }

    this._setText('vaultCount', this.vaultCountEl, `${effectiveOwned}/${Math.max(totalCores, 0)}`);

    for (let i = 0; i < this.vaultSlots.length; i++) {
      const slotEl = this.vaultSlots[i];
      this._setClass(`vSlotCls_${i}`, slotEl, `relic-slot ${slotClasses[i]}`);
      if (this._domCache[`vSlotTip_${i}`] !== slotTitles[i]) {
        this._domCache[`vSlotTip_${i}`] = slotTitles[i];
        slotEl.title = slotTitles[i];
      }
    }

    const tierSpecs = this._resolveVaultTierSpecs(bonuses, localFaction, effectiveOwned);
    const tier2Spec = tierSpecs.find((t) => t.tier === 2);
    const apexTooltip = tier2Spec?.summary
      ? `Core 2 — Apex Protocol: ${tier2Spec.summary}`
      : localFaction === 'glassbone'
        ? 'Core 2 — Apex Protocol: Prism & Rail beams chain to 2nd enemy'
        : localFaction === 'chitin'
          ? 'Core 2 — Apex Protocol: 2× Vitrix regen & death sporelings'
          : localFaction === 'aurelia'
            ? 'Core 2 — Apex Protocol: +15% Armor & +1 beam chain'
            : localFaction === 'rustborn'
              ? 'Core 2 — Apex Protocol: +30% Salvage & +1.2 Siege splash'
              : 'Core 2 — Apex Protocol: +20% Armor, Siege Splash & Drop-Bunker';

    for (const badge of this.tierBadges) {
      const tier = Number(badge.dataset.tier || 1);
      const spec = tierSpecs.find((t) => t.tier === tier);
      const active = spec ? Boolean(spec.active) : effectiveOwned >= tier;
      this._setClass(`tierCls_${tier}`, badge, `relic-tier-badge tier-${tier}${active ? ' is-active' : ''}`);
      if (tier === 2 && this._domCache.apexTip !== apexTooltip) {
        this._domCache.apexTip = apexTooltip;
        badge.title = apexTooltip;
      } else if (spec?.summary && this._domCache[`tierTip_${tier}`] !== spec.summary) {
        this._domCache[`tierTip_${tier}`] = spec.summary;
        badge.title = `Core ${tier} — ${spec.name}: ${spec.summary}`;
      }
    }

    // Live active bonus chips line inside #relic-vault-strip when coreCount >= 1
    const activeEffects = this._resolveVaultActiveEffects(bonuses, localFaction, effectiveOwned);
    if (this.vaultActiveSummaryEl) {
      const showSummary = effectiveOwned >= 1 && activeEffects.length > 0;
      this._setHidden('vaultSummaryHidden', this.vaultActiveSummaryEl, !showSummary);
      if (showSummary) {
        const effKey = activeEffects.join('|');
        if (this._domCache.vaultSummaryKey !== effKey) {
          this._domCache.vaultSummaryKey = effKey;
          this.vaultActiveSummaryEl.replaceChildren();
          for (let i = 0; i < activeEffects.length; i++) {
            const chip = document.createElement('span');
            chip.className = 'relic-active-chip';
            chip.textContent = activeEffects[i];
            this.vaultActiveSummaryEl.appendChild(chip);
          }
        }
      }
    }

    // Prepare Core Vault Breakdown Popover data
    const bldgCounts = new Map();
    const bldgById = new Map();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0) bldgById.set(b.id, b);
    }
    for (let i = 0; i < relicsList.length; i++) {
      const r = relicsList[i];
      if (!r || r.socketBuildingId == null) continue;
      if (r.socketTeam != null && r.socketTeam >= 0 && !isFriendlyTeam(sim, playerTeam, r.socketTeam)) continue;
      const b = bldgById.get(r.socketBuildingId);
      const bName = b ? getDefName(BUILDINGS[b.type], localFaction) || b.type : 'Core Vault Structure';
      const entry = bldgCounts.get(r.socketBuildingId) || { name: bName, count: 0 };
      entry.count += 1;
      bldgCounts.set(r.socketBuildingId, entry);
    }
    const socketedEntries = Array.from(bldgCounts.values());
    const asc = summary?.ascendance || relicSys?.ascendance || null;
    const ascLine =
      asc?.active && (asc.timeLeft ?? 0) > 0
        ? `ASCENDANCE: ${formatHolderLabel(sim, playerTeam, asc.team ?? -1, asc.allianceTeam ?? asc.alliance ?? null)} · ${formatTimerClock(asc.timeLeft)}`
        : `ASCENDANCE VICTORY: Hold all ${Math.max(totalCores, 1)} cores for 5:00`;

    this._lastVaultPopoverData = {
      effectiveOwned,
      totalCores,
      localFaction,
      tiers: tierSpecs,
      socketedEntries,
      ascLine,
    };
    if (this.vaultPopoverEl && isPopoverOpen(this.vaultPopoverEl)) {
      this._renderVaultPopover(this._lastVaultPopoverData);
    }

    const showCalldowns = bunkerUnlocked || skyDropUnlocked;
    this._setHidden('calldownsHidden', this.calldownsEl, !showCalldowns);

    if (this.btnDropBunker) {
      this._setHidden('bunkerHidden', this.btnDropBunker, !bunkerUnlocked);
      if (bunkerUnlocked) {
        const isTargetMode = uiState.mode === 'drop_bunker' || uiState.mode === 'dropBunker';
        const isReady = bunkerCd <= 0.05;
        this.btnDropBunker.disabled = !isReady;
        this._setClass(
          'bunkerCls',
          this.btnDropBunker,
          `comic-btn calldown-pill bunker ${isTargetMode ? 'active' : isReady ? 'ready' : 'cooldown'}`
        );
        this._setText(
          'bunkerTimer',
          this.bunkerTimerEl,
          isTargetMode ? 'TARGET' : isReady ? 'READY' : `${Math.ceil(bunkerCd)}s`
        );
      }
    }

    if (this.btnSkyDrop) {
      this._setHidden('skyDropHidden', this.btnSkyDrop, !skyDropUnlocked);
      if (skyDropUnlocked) {
        const isTargetMode = uiState.mode === 'sky_drop' || uiState.mode === 'skyDrop' || uiState.mode === 'skydrop';
        const isReady = skyDropCd <= 0.05;
        this.btnSkyDrop.disabled = !isReady;
        this._setClass(
          'skyDropCls',
          this.btnSkyDrop,
          `comic-btn calldown-pill skydrop ${isTargetMode ? 'active' : isReady ? 'ready' : 'cooldown'}`
        );
        this._setText(
          'skyDropTimer',
          this.skyDropTimerEl,
          isTargetMode ? 'TARGET' : isReady ? 'READY' : `${Math.ceil(skyDropCd)}s`
        );
      }
    }
  }

  _updateCataclysmBanner(sim) {
    if (!this.cataclysmEl) return;
    const disasters = sim.disasters || sim.disasterSystem || null;
    if (!disasters) {
      this._setHidden('catHidden', this.cataclysmEl, true);
      return;
    }

    const hud = typeof disasters.getHudState === 'function' ? disasters.getHudState() : disasters;
    const phase = hud.phase || disasters.phase || 'idle';
    const type = hud.activeType || hud.type || hud.kind || disasters.activeType || '';
    const ionActive = Boolean(hud.ionStormActive ?? disasters.ionStormActive);
    const acidActive = Boolean(hud.acidSurgeActive ?? disasters.acidSurgeActive);

    let mode = null;
    let title = '';
    let sub = '';
    let timerText = '';
    let pct = 100;
    let target = hud.impactTarget || disasters.impactTarget || null;

    if (phase === 'warning' || (type === 'orbital' && phase === 'impact') || hud.reentryWarning) {
      mode = 'kind-reentry';
      const rem = Math.max(0, Number(hud.timeLeft ?? hud.warningTimer ?? disasters.warningTimer ?? 0));
      const total = Math.max(1, Number(hud.duration ?? hud.warningDuration ?? 12));
      title = phase === 'impact' ? 'ORBITAL DREADNOUGHT IMPACT' : 'ORBITAL RE-ENTRY WARNING';
      sub = phase === 'impact' ? 'SEISMIC SHOCKWAVE & STARFIRE BREACH' : 'EVACUATE IMPACT CORRIDOR';
      timerText = phase === 'impact' ? 'IMPACT!' : `T-${rem.toFixed(1)}s`;
      pct = clamp((rem / total) * 100, 0, 100);
      if (!target && hud.wx != null && hud.wz != null) {
        target = { x: hud.wx, z: hud.wz };
      }
    } else if (ionActive || type === 'ion_storm' || type === 'ion') {
      mode = 'kind-ion';
      const rem = Math.max(0, Number(hud.ionStormTimer ?? hud.timeLeft ?? disasters.ionStormTimer ?? 0));
      const total = Math.max(1, Number(hud.duration ?? 45));
      title = 'VITRIX ION STORM';
      sub = 'GUNSHIPS -45% · DRONE RANGE -35% · VOLTAIC 2×';
      timerText = `${Math.ceil(rem)}s`;
      pct = clamp((rem / total) * 100, 0, 100);
      target = null;
    } else if (acidActive || type === 'acid_surge' || type === 'acid') {
      mode = 'kind-acid';
      const rem = Math.max(0, Number(hud.acidSurgeTimer ?? hud.timeLeft ?? disasters.acidSurgeTimer ?? 0));
      const total = Math.max(1, Number(hud.duration ?? 60));
      title = 'ACID SEEP SURGE';
      sub = 'LOW GROUND CORROSION · CRYSTAL BLOOM 2×';
      timerText = `${Math.ceil(rem)}s`;
      pct = clamp((rem / total) * 100, 0, 100);
      target = null;
    }

    if (!mode) {
      this._setHidden('catHidden', this.cataclysmEl, true);
      this._lastCataclysmTarget = null;
      return;
    }

    this._lastCataclysmTarget =
      target && (target.wx != null || target.x != null) ? { x: target.wx ?? target.x, z: target.wz ?? target.z } : null;

    this._setHidden('catHidden', this.cataclysmEl, false);
    this._setClass('catCls', this.cataclysmEl, mode);
    this._setText('catTitle', this.cataclysmTitleEl, title);
    this._setText('catSub', this.cataclysmSubEl, sub);
    this._setText('catTimer', this.cataclysmTimerEl, timerText);
    this._setHidden('catJumpHidden', this.cataclysmJumpBtn, !this._lastCataclysmTarget);
    this._setWidth('catBarW', this.cataclysmBarFill, `${pct.toFixed(1)}%`);
  }

  _updateAscendanceBanner(sim, playerTeam) {
    if (!this.ascendanceEl) return;

    const relicSys = sim.relics || sim.relicSystem || null;
    const worldSys = sim.world || sim.worldMechanics || null;

    // 1. Relic Ascendance Countdown (300s)
    const relicSummary = typeof relicSys?.getHudSummary === 'function' ? relicSys.getHudSummary(playerTeam) : null;
    const relicAsc = relicSummary?.ascendance || relicSys?.ascendance || null;
    const relicTimeLeft = relicAsc?.active
      ? Math.max(0, Number(relicAsc.timeLeft ?? 0))
      : Number(relicSys?.ascendanceTimer ?? 0) > 0 && relicSys?.ascendanceActive
        ? Number(relicSys.ascendanceTimer)
        : 0;
    const showRelicAsc = Boolean((relicAsc?.active || relicSys?.ascendanceActive) && relicTimeLeft > 0);

    // 2. Sacred Resonator Hold Countdown (360s)
    const sacredHud =
      typeof worldSys?.getSacredHudState === 'function' ? worldSys.getSacredHudState() : worldSys?.sacred || null;
    const sacredTimeLeft = sacredHud?.active
      ? Math.max(0, Number(sacredHud.timeLeft ?? 0))
      : Number(worldSys?.sacredVictoryTimer ?? 0) > 0 && worldSys?.sacredVictoryActive
        ? Number(worldSys.sacredVictoryTimer)
        : 0;
    const showSacredAsc = Boolean((sacredHud?.active || worldSys?.sacredVictoryActive) && sacredTimeLeft > 0);

    const anyAsc = showRelicAsc || showSacredAsc;
    this._setHidden('ascHidden', this.ascendanceEl, !anyAsc);
    if (!anyAsc) return;

    this._setHidden('ascRelicHidden', this.relicAscRow, !showRelicAsc);
    if (showRelicAsc) {
      const holderTeam = relicAsc?.team ?? relicSys?.ascendanceTeam ?? -1;
      const holderAll = relicAsc?.allianceTeam ?? relicSys?.ascendanceAlliance ?? null;
      const friendly =
        holderTeam >= 0
          ? isFriendlyTeam(sim, playerTeam, holderTeam)
          : holderAll != null && sim.teams?.[playerTeam]?.allianceTeam === holderAll;
      const duration = Math.max(1, Number(relicAsc?.duration ?? 300));
      const pct = clamp(((duration - relicTimeLeft) / duration) * 100, 0, 100);
      this._setClass(
        'ascRelicCls',
        this.relicAscRow,
        `ascendance-row kind-relic ${friendly ? 'is-friendly' : 'is-enemy'}`
      );
      this._setText('ascRelicHolder', this.relicAscHolder, formatHolderLabel(sim, playerTeam, holderTeam, holderAll));
      this._setText('ascRelicClock', this.relicAscClock, formatTimerClock(relicTimeLeft));
      this._setWidth('ascRelicFill', this.relicAscFill, `${pct.toFixed(1)}%`);
    }

    this._setHidden('ascSacredHidden', this.sacredAscRow, !showSacredAsc);
    if (showSacredAsc) {
      const holderTeam = sacredHud?.team ?? worldSys?.sacredControlTeam ?? -1;
      const holderAll = sacredHud?.allianceTeam ?? worldSys?.sacredControlAlliance ?? null;
      const friendly =
        holderTeam >= 0
          ? isFriendlyTeam(sim, playerTeam, holderTeam)
          : holderAll != null && sim.teams?.[playerTeam]?.allianceTeam === holderAll;
      const duration = Math.max(1, Number(sacredHud?.duration ?? 360));
      const held = sacredHud?.heldCount ?? 3;
      const total = sacredHud?.totalSites ?? 3;
      const pct = clamp(((duration - sacredTimeLeft) / duration) * 100, 0, 100);
      this._setClass(
        'ascSacredCls',
        this.sacredAscRow,
        `ascendance-row kind-sacred ${friendly ? 'is-friendly' : 'is-enemy'}`
      );
      this._setText(
        'ascSacredHolder',
        this.sacredAscHolder,
        `${held}/${total} · ${formatHolderLabel(sim, playerTeam, holderTeam, holderAll)}`
      );
      this._setText('ascSacredClock', this.sacredAscClock, formatTimerClock(sacredTimeLeft));
      this._setWidth('ascSacredFill', this.sacredAscFill, `${pct.toFixed(1)}%`);
    }
  }

  /**
   * Computes contextual expansion status badges and action buttons for the selected entities
   * so `hud.js` can display them inside `.inspector-card` without tight coupling.
   */
  getInspectorExtras(sim, uiState = {}) {
    const badges = [];
    const actions = [];
    let hint = null;

    if (!sim) return { badges, actions, hint };

    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    const ids = Array.isArray(uiState.selectedIds) ? uiState.selectedIds : [];
    const idSet = new Set(ids);

    const selectedUnits = [];
    const selectedBuildings = [];
    for (const u of sim.units || []) {
      if (u && !u.dead && u.hp > 0 && idSet.has(u.id)) selectedUnits.push(u);
    }
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && idSet.has(b.id)) selectedBuildings.push(b);
    }

    const relicSys = sim.relics || sim.relicSystem || null;
    const worldSys = sim.world || sim.worldMechanics || null;

    // 1. Relic Carrier badge + DROP CORE button
    const carriers = selectedUnits.filter((u) => {
      if (u.hasRelicId != null && u.hasRelicId !== false) return true;
      return Boolean(relicSys?.getUnitRelic?.(u.id));
    });
    if (carriers.length > 0) {
      badges.push({
        id: 'relic-carrier',
        label: carriers.length > 1 ? `◆ ${carriers.length}× RELIC CARRIER` : '◆ SINGULARITY CORE',
        className: 'badge badge-relic',
        tone: 'amber',
        title: 'Carrying Singularity Core (-35% speed, globally exposed; return to Yard or Resonance Lab)',
      });
      const ownCarriers = carriers.filter((u) => u.team === playerTeam);
      if (ownCarriers.length > 0) {
        const carrierIds = ownCarriers.map((u) => u.id);
        actions.push({
          id: 'drop-core',
          label: 'DROP CORE',
          keyHint: null,
          className: 'comic-btn cmd-btn exp-action exp-drop-core',
          tone: 'amber',
          title: 'Drop Singularity Core onto ground with defensive shockwave pulse',
          disabled: false,
          payload: { unitIds: carrierIds },
          onClick: () => this.cb.onDropCore?.(carrierIds),
        });
        hint = 'RELIC CARRIER: RETURN CORE TO YARD OR RESONANCE LAB TO SOCKET';
      }
    }

    // 2. High-Ground tactical elevation badge
    const onHighGround = selectedUnits.some((u) => {
      if (u.highGround || u.hasHighGround) return true;
      if (typeof worldSys?.isHighGroundUnit === 'function') return Boolean(worldSys.isHighGroundUnit(u));
      return false;
    });
    if (onHighGround) {
      badges.push({
        id: 'high-ground',
        label: '▲ HIGH GROUND',
        className: 'badge badge-highground',
        tone: 'viridian',
        title: 'Elevated terrain advantage (+15% range, +12% damage, +3 sight)',
      });
    }

    // 3. Garrison Strongpoint badge + EJECT GARRISON button
    const garrisons = worldSys?.garrisons || [];
    const selectedGarrison =
      garrisons.find((g) => g && (g.id === uiState.selectedGarrisonId || idSet.has(g.id))) ||
      selectedBuildings.find((b) => Array.isArray(b.garrison) || Array.isArray(b.occupants) || b.isGarrison) ||
      null;

    if (selectedGarrison) {
      const occ = selectedGarrison.occupants || selectedGarrison.garrison || [];
      const cap = selectedGarrison.capacity || selectedGarrison.maxOccupants || 4;
      const occTeam = selectedGarrison.team ?? selectedGarrison.owner ?? -1;
      badges.push({
        id: 'garrison-status',
        label: `GARRISON ${occ.length}/${cap}`,
        className: 'badge badge-garrison',
        tone: 'cyan',
        title: 'Urban Strongpoint Garrison capacity',
      });
      if (occ.length > 0 && (occTeam === playerTeam || occTeam < 0)) {
        const gId = selectedGarrison.id;
        actions.push({
          id: 'eject-garrison',
          label: 'EJECT GARRISON',
          keyHint: null,
          className: 'comic-btn cmd-btn exp-action exp-eject',
          tone: 'cyan',
          title: 'Eject all garrisoned droids from this strongpoint',
          disabled: false,
          payload: { garrisonId: gId },
          onClick: () => this.cb.onEjectGarrison?.(gId),
        });
      }
    } else if (selectedUnits.length > 0 && selectedUnits.every((u) => u.team === playerTeam)) {
      // Also offer EJECT GARRISON if any owned strongpoint near selected units or explicitly tracked is occupied
      const nearOwnGarrison = garrisons.find((g) => {
        if (!g || (g.team ?? g.owner) !== playerTeam) return false;
        const occ = g.occupants || g.garrison || [];
        if (occ.length === 0) return false;
        const gx = g.wx ?? g.x ?? 0;
        const gz = g.wz ?? g.z ?? 0;
        return selectedUnits.some((u) => Math.hypot((u.wx ?? u.x ?? 0) - gx, (u.wz ?? u.z ?? 0) - gz) <= 10);
      });
      if (nearOwnGarrison) {
        const occ = nearOwnGarrison.occupants || nearOwnGarrison.garrison || [];
        actions.push({
          id: 'eject-garrison',
          label: `EJECT GARRISON (${occ.length})`,
          keyHint: null,
          className: 'comic-btn cmd-btn exp-action exp-eject',
          tone: 'cyan',
          title: 'Eject garrisoned droids from nearby occupied strongpoint',
          disabled: false,
          payload: { garrisonId: nearOwnGarrison.id },
          onClick: () => this.cb.onEjectGarrison?.(nearOwnGarrison.id),
        });
      }
    }

    // 4. Sapper Contextual Actions: HACK BRIDGE & INFILTRATE LAB
    const ownSapper = selectedUnits.find((u) => u.team === playerTeam && (u.type === 'engineer' || u.isEngineer));
    if (ownSapper) {
      const sx = ownSapper.wx ?? ownSapper.x ?? 0;
      const sz = ownSapper.wz ?? ownSapper.z ?? 0;

      // Nearest destroyed bridge kiosk within range (or selectedBridgeId)
      const bridges = worldSys?.bridges || [];
      let targetBridge =
        bridges.find((br) => br && br.id === uiState.selectedBridgeId && br.state === 'destroyed') || null;
      if (!targetBridge && bridges.length > 0) {
        let bestD = 16;
        for (const br of bridges) {
          if (!br || br.state !== 'destroyed') continue;
          const kx = br.kioskWx ?? (br.kioskTx != null ? (br.kioskTx + 0.5) * 2 : (br.wx ?? 0));
          const kz = br.kioskWz ?? (br.kioskTz != null ? (br.kioskTz + 0.5) * 2 : (br.wz ?? 0));
          const d = Math.hypot(kx - sx, kz - sz);
          if (d <= bestD) {
            bestD = d;
            targetBridge = br;
          }
        }
      }
      if (targetBridge) {
        const sapperId = ownSapper.id;
        const bridgeId = targetBridge.id;
        actions.push({
          id: 'hack-bridge',
          label: 'HACK BRIDGE',
          keyHint: null,
          className: 'comic-btn cmd-btn exp-action exp-hack-bridge',
          tone: 'cyan',
          title: 'Deploy hard-light holo bridge span via control kiosk',
          disabled: false,
          payload: { sapperId, bridgeId },
          onClick: () => this.cb.onHackBridge?.(sapperId, bridgeId),
        });
      }

      // Nearest enemy socketed Resonance Lab / Yard within infiltration range
      let targetLab = null;
      const allRelics = relicSys?.relics || relicSys?.cores || [];
      const socketedBldgIds = new Set(
        allRelics
          .filter(
            (r) =>
              r &&
              r.socketBuildingId != null &&
              r.socketTeam !== playerTeam &&
              !isFriendlyTeam(sim, playerTeam, r.socketTeam)
          )
          .map((r) => r.socketBuildingId)
      );

      let bestLabD = 18;
      for (const b of sim.buildings || []) {
        if (!b || b.dead || b.hp <= 0) continue;
        if (isFriendlyTeam(sim, playerTeam, b.team)) continue;
        if (b.type !== 'tech' && b.type !== 'yard') continue;
        const hasSocket = socketedBldgIds.has(b.id) || b.socketedCores > 0 || b.relicCount > 0;
        if (!hasSocket) continue;
        const bx = b.wx ?? b.x ?? 0;
        const bz = b.wz ?? b.z ?? 0;
        const d = Math.hypot(bx - sx, bz - sz);
        if (d <= bestLabD) {
          bestLabD = d;
          targetLab = b;
        }
      }

      if (targetLab) {
        const sapperId = ownSapper.id;
        const buildingId = targetLab.id;
        actions.push({
          id: 'infiltrate-lab',
          label: 'INFILTRATE LAB',
          keyHint: null,
          className: 'comic-btn cmd-btn exp-action exp-infiltrate',
          tone: 'orchid',
          title: 'Infiltrate enemy Core Vault structure to steal/eject socketed Singularity Cores',
          disabled: false,
          payload: { sapperId, buildingId },
          onClick: () => this.cb.onInfiltrateLab?.(sapperId, buildingId),
        });
      }
    }

    // 5. Socketed Core Badge on selected Yard / Resonance Lab
    if (selectedBuildings.length === 1) {
      const b = selectedBuildings[0];
      const allRelics = relicSys?.relics || relicSys?.cores || [];
      const socketedCount = allRelics.filter((r) => r && r.socketBuildingId === b.id).length || b.socketedCores || 0;
      if (socketedCount > 0) {
        badges.push({
          id: 'socketed-cores',
          label: `◆ ${socketedCount} CORE${socketedCount > 1 ? 'S' : ''}`,
          className: 'badge badge-relic',
          tone: 'amber',
          title: 'Socketed Singularity Cores inside this structure',
        });
      }
    }

    return { badges, actions, hint };
  }
}
