import { listenerOptions, ownCleanup } from '../lifetime.js';
import {
  MAPS,
  SURVIVAL_MAP_BY_ID,
  GAUNTLET_MAP_BY_ID,
  SIEGE_PROTOCOL_CONFIG,
  MONOLITH_SIEGE_CONFIG,
  SUPERWEAPON_RACE_CONFIG,
  NOMADIC_PROTOCOL_CONFIG,
  TACTICAL_GAUNTLET_CONFIG,
  normalizeSiegeConfig,
  normalizeMonolithSiegeConfig,
  normalizeSuperweaponRaceConfig,
  normalizeNomadicConfig,
  normalizeGauntletConfig,
} from '../../game/config.js';
import { handleRovingTabKeydown } from '../domUtils.js';
import { normalizeMonolithSlotRoles, setMonolithSlotRole, swapMonolithSlotRoles } from '../../net/netSync.js';
import { endLobbyEntrance } from '../lobbyStage.js';
import { bindRovingGroup } from '../frontKeyboard.js';
import { parseSeedValue } from '../skirmishSetupStore.js';
import { readModeSettingButton, type ModeSettingField } from '../lobbyModeBriefs.js';
import {
  type CitadelTier,
  type GauntletConfig,
  type GauntletLoadoutId,
  type MonolithSiegeConfig,
  type MonolithSiegeDurationSec,
  type NomadicConfig,
  type NomadicDepletionRate,
  type SiegeConfig,
  type SiegeDefeatRule,
  type SiegeDifficulty,
  type SiegeRole,
  type SiegeVariant,
  type SuperweaponCatalystCap,
  type SuperweaponEconomyPace,
  type SuperweaponRaceConfig,
} from '../../game/types.js';
import { type GauntletDifficulty, type GauntletOperationId, withFirstMatchCoach } from './viewModels.js';
import type { DialogsController } from './controller.js';

export function bindLobbyDialog(this: DialogsController): void {
  const skirmishDialog = this.skirmishDialog;
  if (skirmishDialog) {
    const handleFrontViewEscape = (e: Event): boolean => {
      if (
        this.helpDialog?.open ||
        this.techDialog?.open ||
        this.settingsDialog?.open ||
        this.savesDialog?.open ||
        this.endgameDialog?.open ||
        this.commandMenuDialog?.open
      ) {
        return false;
      }
      const view = this.frontViewHost?.currentView;
      if (
        this.mpSdpDrawer &&
        !this.mpSdpDrawer.hidden &&
        ((view === 'setup' &&
          (this._lobbyMode === 'multiplayer' || this._isSdpEscapeTarget(e.target as HTMLElement | null))) ||
          (view === 'multiplayer' && this._isSdpEscapeTarget(e.target as HTMLElement | null)))
      ) {
        e.preventDefault();
        this.onUiClick();
        this._closeSdpDrawer();
        if (view === 'multiplayer') {
          this.frontMultiplayer?.btnSdpToggle?.focus?.();
        } else {
          this.frontRoom?.btnMpSdpToggleLive?.focus?.();
        }
        return true;
      }
      // Clicking the tactical map can put focus on the parent dialog.
      // Back still belongs to the current campaign screen.
      if (this.frontMenu?.campaignDesk?.isOpen) {
        e.preventDefault();
        this.frontMenu.campaignDesk.handleBackAction();
        return true;
      }
      if (view === 'menu' && this.frontMenu?.backFromModes()) {
        e.preventDefault();
        return true;
      }
      if (view === 'maps') {
        e.preventDefault();
        this.onUiClick();
        this.frontMapBrowser?.cancel();
        return true;
      }
      e.preventDefault();
      this.onUiClick();
      this.openCommandMenu({ menuOnly: true });
      return true;
    };
    // Native Escape can dismiss every modal opened during one activation.
    // Consume it once, at the top of our stack, even if focus is on body.
    document.addEventListener(
      'keydown',
      (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented || this._capturingKeybindAction) return;
        const panels = [
          this.commandMenuDialog,
          this.settingsDialog,
          this.savesDialog,
          this.helpDialog,
          this.techDialog,
        ];
        let top: HTMLDialogElement | null = null;
        for (const panel of panels) {
          if (panel?.open && (!top || (this._dialogOpenSeq.get(panel) ?? 0) > (this._dialogOpenSeq.get(top) ?? 0)))
            top = panel;
        }
        if (top) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) top.close(top === this.commandMenuDialog ? 'resume' : '');
        } else if (skirmishDialog.open && !skirmishDialog.contains?.(event.target as Node)) {
          if (event.repeat) event.preventDefault();
          else if (handleFrontViewEscape(event)) event.stopPropagation();
        }
      },
      listenerOptions(this, true)
    );
    skirmishDialog.addEventListener(
      'cancel',
      (e: Event) => {
        handleFrontViewEscape(e);
      },
      listenerOptions(this)
    );
    skirmishDialog.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !skirmishDialog.open) return;
        if (e.repeat) {
          e.preventDefault();
          return;
        }
        if (
          this.helpDialog?.open ||
          this.techDialog?.open ||
          this.settingsDialog?.open ||
          this.savesDialog?.open ||
          this.endgameDialog?.open ||
          this.commandMenuDialog?.open
        ) {
          return;
        }
        if (handleFrontViewEscape(e)) {
          e.stopPropagation();
        }
      },
      listenerOptions(this)
    );
    document.addEventListener('visibilitychange', () => this._syncOpenLobbiesPolling(), listenerOptions(this));
    skirmishDialog.addEventListener(
      'close',
      () => {
        if (this._shouldIgnoreSuppressedClose(skirmishDialog)) return;
        this._stopOpenLobbiesPolling();
        this._isPauseMenu = false;
        // The close event is a queued task: a path that reopened the lobby since keeps its stage and entrance.
        if (!skirmishDialog.open) {
          endLobbyEntrance(skirmishDialog);
          this.lobbyStage.lower();
        }
        const rv = skirmishDialog.returnValue;
        skirmishDialog.returnValue = '';
        if (rv === 'deploy') {
          this.hasActiveMatch = true;
          this.onUiClick();
          const cfg = this.getSkirmishOptions();
          this.onDeploy(cfg);
        } else if (rv === 'guided') {
          this.hasActiveMatch = true;
          this.onUiClick();
          // Same options object the deploy branch sends; the lobby keeps the player's setup.
          const cfg = withFirstMatchCoach(this.getSkirmishOptions());
          this.onGuidedSkirmish(cfg);
        } else {
          this.onPauseChange(this._wasPausedBeforeModal);
        }
        if (!this.isAnyModalOpen()) {
          this.onModalClose();
        }
      },
      listenerOptions(this)
    );
  }
}

export function bindLobbyEvents(this: DialogsController): void {
  // Mode rule lines: pointing at or focusing an option previews what it does.
  const setModeSettingPreview = (next: { field: ModeSettingField; value: string } | null): void => {
    const cur = this._modeSettingPreview;
    if (cur?.field === next?.field && cur?.value === next?.value) return;
    this._modeSettingPreview = next;
    this._renderModeSettingDescs(this._getLobbyGameMode());
  };
  const optionUnder = (e: Event): { field: ModeSettingField; value: string } | null =>
    readModeSettingButton((e.target as HTMLElement | null)?.closest?.<HTMLElement>('.lobby-seg-btn'));
  for (const panel of [
    this.lobbySiegePanel,
    this.lobbyMonolithPanel,
    this.lobbyGauntletPanel,
    this.lobbyDoomsdayPanel,
    this.lobbyNomadicPanel,
  ]) {
    if (!panel || typeof panel.addEventListener !== 'function') continue;
    panel.addEventListener('pointerover', (e: Event) => setModeSettingPreview(optionUnder(e)), listenerOptions(this));
    panel.addEventListener('pointerleave', () => setModeSettingPreview(null), listenerOptions(this));
    panel.addEventListener('focusin', (e: Event) => setModeSettingPreview(optionUnder(e)), listenerOptions(this));
    panel.addEventListener('focusout', () => setModeSettingPreview(null), listenerOptions(this));
  }

  // Left column tabs: Commanders & Rules vs Tactical Mutators
  const lobbyLeftTabs = this.lobbyLeftTabs;
  if (lobbyLeftTabs) {
    const getLeftTabs = (): HTMLElement[] => [...lobbyLeftTabs.querySelectorAll<HTMLElement>('[role="tab"]')];
    lobbyLeftTabs.addEventListener(
      'click',
      (e: MouseEvent) => {
        const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
        if (!tab) return;
        this._selectLeftTab(tab.dataset.leftTab || 'setup');
        this.onUiClick();
      },
      listenerOptions(this)
    );
    lobbyLeftTabs.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        handleRovingTabKeydown(e, getLeftTabs(), (tab) => {
          this._selectLeftTab(tab.dataset.leftTab || 'setup');
          this.onUiClick();
        });
      },
      listenerOptions(this)
    );
  }
  const { handleGauntletPlayersBtn } = bindMapOptions.call(this);
  const { updateGauntletCfg } = bindGameModes.call(this);
  this.gauntletOperationGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-operation]');
      if (!btn?.dataset.gauntletOperation) return;
      updateGauntletCfg({ operationId: btn.dataset.gauntletOperation as GauntletOperationId }, true);
    },
    listenerOptions(this)
  );
  this.gauntletLoadoutGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-loadout]');
      if (!btn?.dataset.gauntletLoadout) return;
      updateGauntletCfg({ loadout: btn.dataset.gauntletLoadout as GauntletLoadoutId }, false);
    },
    listenerOptions(this)
  );
  this.gauntletDifficultyGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-difficulty]');
      if (!btn?.dataset.gauntletDifficulty) return;
      updateGauntletCfg({ difficulty: btn.dataset.gauntletDifficulty as GauntletDifficulty }, false);
    },
    listenerOptions(this)
  );
  this.gauntletCoopGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-players]');
      if (!btn?.dataset.gauntletPlayers) return;
      handleGauntletPlayersBtn(btn);
    },
    listenerOptions(this)
  );

  // Siege Protocol Settings Panel (Variant, Difficulty, Defeat Rule)
  const updateSiegeCfg = (patch: Partial<SiegeConfig>, refreshCards = false): void => {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
    this.lobbyState.siegeConfig = normalizeSiegeConfig({
      ...(this.lobbyState.siegeConfig || SIEGE_PROTOCOL_CONFIG.defaults),
      ...patch,
    });
    this._renderSiegePanel();
    this._syncMutatorVisibility();
    if (refreshCards) this._renderMapCards();
    this._renderSummaryPill();
    this._notifyMpHostConfig();
    this.onUiClick();
  };
  this.siegeVariantGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-variant]');
      if (!btn?.dataset.siegeVariant) return;
      updateSiegeCfg({ variant: btn.dataset.siegeVariant as SiegeVariant }, true);
    },
    listenerOptions(this)
  );
  this.siegeDifficultyGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-difficulty]');
      if (!btn?.dataset.siegeDifficulty) return;
      updateSiegeCfg({ difficulty: btn.dataset.siegeDifficulty as SiegeDifficulty }, true);
    },
    listenerOptions(this)
  );
  this.siegeDefeatGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-defeat]');
      if (!btn?.dataset.siegeDefeat) return;
      updateSiegeCfg({ defeatRule: btn.dataset.siegeDefeat as SiegeDefeatRule }, false);
    },
    listenerOptions(this)
  );

  // Siege Protocol "Include Skirmish Maps" toggle
  this.lobbySiegeIncludeSkirmish?.addEventListener(
    'change',
    () => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      this._setIncludeSkirmishMaps(Boolean(this.lobbySiegeIncludeSkirmish?.checked));
      this.onUiClick();
    },
    listenerOptions(this)
  );

  // Roving tabindex + ArrowLeft/ArrowRight/Home/End across all Match Setup & Map Browser segmented groups
  for (const group of [
    this.procPlayersGroup,
    this.lobbyCreditsGroup,
    this.lobbyTeamPresets,
    this.monolithRoleGroup,
    this.monolithDurationGroup,
    this.monolithTierGroup,
    this.nomadicDepletionGroup,
    this.nomadicSuddenDeathGroup,
    this.nomadicCapGroup,
    this.doomsdayCapGroup,
    this.doomsdayPaceGroup,
    this.doomsdayWonderGroup,
    this.gauntletOperationGroup,
    this.gauntletLoadoutGroup,
    this.gauntletDifficultyGroup,
    this.gauntletCoopGroup,
    this.siegeVariantGroup,
    this.siegeDifficultyGroup,
    this.siegeDefeatGroup,
  ]) {
    bindRovingGroup(group, { itemSelector: 'button' }, listenerOptions(this));
  }
  bindMultiplayerControls.call(this);
}

function bindMapOptions(this: DialogsController) {
  // Category tablist (click + arrow-key roving focus per WAI-ARIA / modern-web-guidance tabs)
  const lobbyMapTabs = this.lobbyMapTabs;
  if (lobbyMapTabs) {
    const getTabs = (): HTMLElement[] => [...lobbyMapTabs.querySelectorAll<HTMLElement>('[role="tab"]')];
    lobbyMapTabs.addEventListener(
      'click',
      (e: MouseEvent) => {
        const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]');
        if (!tab) return;
        this._selectMapCategory(tab.dataset.category || '2');
        this.onUiClick();
      },
      listenerOptions(this)
    );
    lobbyMapTabs.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        handleRovingTabKeydown(e, getTabs(), (tab) => {
          this._selectMapCategory(tab.dataset.category || '2');
          this.onUiClick();
        });
      },
      listenerOptions(this)
    );
  }

  const commitProceduralChange = ({
    syncBrowser = true,
    playClick = true,
    afterSync,
  }: { syncBrowser?: boolean; playClick?: boolean; afterSync?: () => void } = {}): void => {
    if (syncBrowser) this.frontMapBrowser?.syncProceduralControls(this.lobbyState.procedural);
    afterSync?.();
    this._renderSummaryPill();
    if (this.lobbyState.procedural.enabled || this.lobbyState.mapId === 'procedural') {
      this._schedulePreviewRender(40);
    }
    this._notifyMpHostConfig();
    if (playClick) this.onUiClick();
  };

  // Procedural player count segmented buttons (debounced preview redraw)
  if (this.procPlayersGroup) {
    this.procPlayersGroup.addEventListener(
      'click',
      (e: MouseEvent) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-players]');
        if (!btn) return;
        const rawP = Number(btn.dataset.players);
        if (![2, 3, 4, 5, 6].includes(rawP)) return;
        const p = this._isSiegeMode() ? Math.min(4, rawP) : rawP;
        this.lobbyState.procedural.players = p;
        if (this._isSiegeMode()) {
          const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
          this.lobbyState.siegePlayers = Math.max(minP, Math.min(4, p));
        }
        this._resetTeamsToFFA(p);
        commitProceduralChange({
          syncBrowser: false,
          afterSync: () => {
            this._renderProceduralControls();
            this._renderRoster();
          },
        });
      },
      listenerOptions(this)
    );
  }

  // Procedural selects & seed input (40ms debounce for buttery 60 FPS scrubbing)
  const onProcSelect = (
    el: HTMLSelectElement | null,
    key: 'theme' | 'resources' | 'urbanDensity' | 'waterLevel'
  ): void => {
    if (!el) return;
    el.addEventListener(
      'change',
      () => {
        this.lobbyState.procedural[key] = el.value;
        commitProceduralChange();
      },
      listenerOptions(this)
    );
  };
  onProcSelect(this.procTheme, 'theme');
  onProcSelect(this.procResources, 'resources');
  onProcSelect(this.procUrban, 'urbanDensity');
  onProcSelect(this.procWater, 'waterLevel');

  const procSeed = this.procSeed;
  if (procSeed) {
    procSeed.addEventListener(
      'input',
      () => {
        this.lobbyState.procedural.seedText = procSeed.value;
        this.lobbyState.procedural.seed = parseSeedValue(procSeed.value);
        commitProceduralChange({ playClick: false });
      },
      listenerOptions(this)
    );
  }

  if (this.btnProcRandomize) {
    this.btnProcRandomize.addEventListener(
      'click',
      () => {
        const nextSeed = 10000 + Math.floor(Math.random() * 899999);
        this.lobbyState.procedural.seed = nextSeed;
        this.lobbyState.procedural.seedText = String(nextSeed);
        if (this.procSeed) this.procSeed.value = String(nextSeed);
        commitProceduralChange();
      },
      listenerOptions(this)
    );
  }

  // Starting credits segmented buttons
  if (this.lobbyCreditsGroup) {
    this.lobbyCreditsGroup.addEventListener(
      'click',
      (e: MouseEvent) => {
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-credits]');
        if (!btn) return;
        const credits = Number(btn.dataset.credits);
        if (!Number.isFinite(credits) || credits <= 0) return;
        this.lobbyState.startingCredits = credits;
        this._renderCreditsGroup();
        this._renderSummaryPill();
        this._notifyMpHostConfig();
        this.onUiClick();
      },
      listenerOptions(this)
    );
  }

  const handleGauntletPlayersBtn = (btn: HTMLElement): void => {
    if ((btn as HTMLButtonElement).disabled) return;
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
    const nextCount = this._lobbyMode === 'multiplayer' ? 2 : 1;
    this._setGauntletPlayerCount(nextCount);
    this.onUiClick();
  };

  // Team quick presets & Siege defender / Gauntlet commander count selector
  if (this.lobbyTeamPresets) {
    this.lobbyTeamPresets.addEventListener(
      'click',
      (e: MouseEvent) => {
        const gauntletBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-gauntlet-players]');
        if (gauntletBtn) {
          handleGauntletPlayersBtn(gauntletBtn);
          return;
        }
        const siegeBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-siege-players]');
        if (siegeBtn) {
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
          const minP = this._lobbyMode === 'multiplayer' ? 2 : 1;
          const mapMax =
            !this.lobbyState.procedural.enabled &&
            this.lobbyState.mapId !== 'procedural' &&
            !SURVIVAL_MAP_BY_ID[this.lobbyState.mapId]
              ? MAPS[this.lobbyState.mapId]?.players || 4
              : 4;
          const nextCount = Math.max(minP, Math.min(4, mapMax, Number(siegeBtn.dataset.siegePlayers) || minP));
          this._setSiegeDefenderCount(nextCount);
          this.onUiClick();
          return;
        }
        const monolithPresetBtn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-monolith-preset]');
        if (monolithPresetBtn) {
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
          const count = this._getActivePlayerCount();
          const preset = monolithPresetBtn.dataset.monolithPreset || '';
          if (preset === 'swap') {
            swapMonolithSlotRoles(this.lobbyState.slots, count);
          } else if (preset === '2v2' && count >= 4) {
            for (let i = 0; i < count; i++) {
              this.lobbyState.slots[i].siegeRole = i < 2 ? 'defender' : 'attacker';
            }
            normalizeMonolithSlotRoles(this.lobbyState.slots, count);
          } else if (preset === '1v3' || preset === '1v2' || preset === '1v1') {
            for (let i = 0; i < count; i++) {
              this.lobbyState.slots[i].siegeRole = i === 0 ? 'defender' : 'attacker';
            }
            normalizeMonolithSlotRoles(this.lobbyState.slots, count);
          } else if (preset === '2v1' && count >= 3) {
            for (let i = 0; i < count; i++) {
              this.lobbyState.slots[i].siegeRole = i < 2 ? 'defender' : 'attacker';
            }
            normalizeMonolithSlotRoles(this.lobbyState.slots, count);
          }
          if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
            if (preset === 'swap') {
              this.onMultiplayerLobbyConfigChange({ swapMonolithSides: true });
            } else {
              this.onMultiplayerLobbyConfigChange({
                monolithSlotRoles: this.lobbyState.slots
                  .slice(0, count)
                  .map((s) => (s.siegeRole === 'defender' ? 'defender' : 'attacker')),
              });
            }
          }
          this._renderMonolithPanel();
          this._renderRoster();
          this._renderMapPreview();
          this._renderSummaryPill();
          this.onUiClick();
          return;
        }
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-preset]');
        if (!btn) return;
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        const preset = btn.dataset.preset;
        const count = this._getActivePlayerCount();
        this._applyTeamPreset(preset, count);
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
          for (let i = 0; i < count; i++) {
            this.onMultiplayerHostSlotChange(i, { allianceTeam: this.lobbyState.slots[i].allianceTeam });
          }
        }
        this._renderRoster();
        this._renderMapPreview();
        this._renderSummaryPill();
        this.onUiClick();
      },
      listenerOptions(this)
    );
  }
  return { handleGauntletPlayersBtn };
}

function bindGameModes(this: DialogsController) {
  // Top-level Game Mode selector (Skirmish | Siege Protocol | Monolith Siege | Doomsday Protocol | Nomadic Protocol | Tactical Gauntlet)
  if (this.lobbyGamemodeToggle) {
    this.lobbyGamemodeToggle.addEventListener(
      'click',
      (e: MouseEvent) => {
        if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-game-mode]');
        if (!btn) return;
        const rawMode = btn.dataset.gameMode;
        const nextMode =
          rawMode === 'siege_protocol'
            ? 'siege_protocol'
            : rawMode === 'monolith_siege'
              ? 'monolith_siege'
              : rawMode === 'superweapon_race'
                ? 'superweapon_race'
                : rawMode === 'nomadic_mcv'
                  ? 'nomadic_mcv'
                  : rawMode === 'tactical_gauntlet'
                    ? 'tactical_gauntlet'
                    : 'skirmish';
        this._selectGameMode(nextMode);
        this.onUiClick();
      },
      listenerOptions(this)
    );
  }

  // Monolith Siege Settings Panel (Role Assignment + Swap Sides, Siege Duration, Citadel Tier)
  const updateMonolithCfg = (patch: Partial<MonolithSiegeConfig>): void => {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
    this.lobbyState.monolithSiegeConfig = normalizeMonolithSiegeConfig({
      ...(this.lobbyState.monolithSiegeConfig || MONOLITH_SIEGE_CONFIG.defaults),
      ...patch,
    });
    this._renderMonolithPanel();
    this._renderSummaryPill();
    this._notifyMpHostConfig();
    this.onUiClick();
  };
  this.btnMonolithSwapSides?.addEventListener(
    'click',
    () => {
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
      const count = this._getActivePlayerCount();
      swapMonolithSlotRoles(this.lobbyState.slots, count);
      if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'host') {
        this.onMultiplayerLobbyConfigChange({ swapMonolithSides: true });
      }
      this._renderMonolithPanel();
      this._renderRoster();
      this._renderMapPreview();
      this._renderSummaryPill();
      this.onUiClick();
    },
    listenerOptions(this)
  );
  this.monolithRoleGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const count = this._getActivePlayerCount();
      const roleBtn = target?.closest<HTMLElement>('[data-monolith-role]');
      if (!roleBtn?.dataset.monolithRole) return;
      const wantRole: SiegeRole = roleBtn.dataset.monolithRole === 'attacker' ? 'attacker' : 'defender';
      const isMp = this._lobbyMode === 'multiplayer' && (this.mpState.role === 'host' || this.mpState.role === 'guest');
      const localIdx = isMp && this.mpState.localTeam >= 0 ? this.mpState.localTeam : 0;
      if (isMp && this.mpState.role === 'guest') {
        this.onMultiplayerMySlotChange({ siegeRole: wantRole });
        this.onUiClick();
        return;
      }
      setMonolithSlotRole(this.lobbyState.slots, localIdx, wantRole, count);
      if (isMp && this.mpState.role === 'host') {
        this.onMultiplayerHostSlotChange(localIdx, { siegeRole: wantRole });
      }
      this._renderMonolithPanel();
      this._renderRoster();
      this._renderMapPreview();
      this._renderSummaryPill();
      this.onUiClick();
    },
    listenerOptions(this)
  );
  this.monolithDurationGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-monolith-duration]');
      if (!btn?.dataset.monolithDuration) return;
      const siegeDurationSec = Number(btn.dataset.monolithDuration) as MonolithSiegeDurationSec;
      if (![900, 1200, 1500].includes(siegeDurationSec)) return;
      updateMonolithCfg({ siegeDurationSec });
    },
    listenerOptions(this)
  );
  this.monolithTierGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-monolith-tier]');
      if (!btn?.dataset.monolithTier) return;
      const citadelTier: CitadelTier = btn.dataset.monolithTier === 'fortified' ? 'fortified' : 'standard';
      updateMonolithCfg({ citadelTier });
    },
    listenerOptions(this)
  );

  // Nomadic Protocol Settings Panel (Depletion Rate, Sudden Death MCV, Footprint Cap)
  const updateNomadicCfg = (patch: Partial<NomadicConfig>): void => {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
    this.lobbyState.nomadicConfig = normalizeNomadicConfig({
      ...(this.lobbyState.nomadicConfig || NOMADIC_PROTOCOL_CONFIG.defaults),
      ...patch,
    });
    this._renderNomadicPanel();
    this._renderSummaryPill();
    this._notifyMpHostConfig();
    this.onUiClick();
  };
  this.nomadicDepletionGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-nomadic-depletion]');
      if (!btn?.dataset.nomadicDepletion) return;
      const depletionRate: NomadicDepletionRate = btn.dataset.nomadicDepletion === 'extreme' ? 'extreme' : 'fast';
      updateNomadicCfg({ depletionRate });
    },
    listenerOptions(this)
  );
  this.nomadicSuddenDeathGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-nomadic-sudden-death]');
      if (!btn?.dataset.nomadicSuddenDeath) return;
      const suddenDeathMcv = btn.dataset.nomadicSuddenDeath !== 'off';
      updateNomadicCfg({ suddenDeathMcv });
    },
    listenerOptions(this)
  );
  this.nomadicCapGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-nomadic-cap]');
      if (!btn?.dataset.nomadicCap) return;
      const buildingCap = Number(btn.dataset.nomadicCap);
      if (!Number.isFinite(buildingCap)) return;
      updateNomadicCfg({ buildingCap });
    },
    listenerOptions(this)
  );

  // Doomsday Protocol Settings Panel (Catalyst Cap, Economy Pace, Wonder Countdown)
  const updateDoomsdayCfg = (patch: Partial<SuperweaponRaceConfig>): void => {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
    this.lobbyState.superweaponConfig = normalizeSuperweaponRaceConfig({
      ...(this.lobbyState.superweaponConfig || SUPERWEAPON_RACE_CONFIG.defaults),
      ...patch,
    });
    this._renderDoomsdayPanel();
    this._renderSummaryPill();
    this._notifyMpHostConfig();
    this.onUiClick();
  };
  this.doomsdayCapGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-doomsday-cap]');
      if (!btn?.dataset.doomsdayCap) return;
      const rawCap = btn.dataset.doomsdayCap;
      const catalystCap: SuperweaponCatalystCap = rawCap === 'unlimited' ? 'unlimited' : rawCap === '1' ? 1 : 2;
      updateDoomsdayCfg({ catalystCap });
    },
    listenerOptions(this)
  );
  this.doomsdayPaceGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-doomsday-pace]');
      if (!btn?.dataset.doomsdayPace) return;
      const economyPace: SuperweaponEconomyPace = btn.dataset.doomsdayPace === 'overdrive' ? 'overdrive' : 'fast';
      updateDoomsdayCfg({ economyPace });
    },
    listenerOptions(this)
  );
  this.doomsdayWonderGroup?.addEventListener(
    'click',
    (e: MouseEvent) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-doomsday-wonder]');
      if (!btn?.dataset.doomsdayWonder) return;
      const wonderCountdownSec = Number(btn.dataset.doomsdayWonder);
      if (!Number.isFinite(wonderCountdownSec)) return;
      updateDoomsdayCfg({ wonderCountdownSec });
    },
    listenerOptions(this)
  );

  // Tactical Gauntlet Settings Panel (Operation, Strike Loadout, Difficulty, 1P/2P Co-op)
  const updateGauntletCfg = (patch: Partial<GauntletConfig>, refreshCards = false): void => {
    if (this._lobbyMode === 'multiplayer' && this.mpState.role === 'guest') return;
    const nextCfg = normalizeGauntletConfig({
      ...(this.lobbyState.gauntletConfig || TACTICAL_GAUNTLET_CONFIG.defaults),
      ...patch,
    });
    this.lobbyState.gauntletConfig = nextCfg;
    if (patch.operationId && GAUNTLET_MAP_BY_ID[nextCfg.operationId]) {
      this.lobbyState.mapId = nextCfg.operationId;
      this.lobbyState.procedural.enabled = false;
    }
    this._renderGauntletPanel();
    if (refreshCards) {
      this._renderMapCards();
      this._renderMapPreview();
    }
    this._renderSummaryPill();
    this._notifyMpHostConfig();
    this.onUiClick();
  };
  return { updateGauntletCfg };
}

function bindMultiplayerControls(this: DialogsController): void {
  // Lobby Settings, Saves & Field Manual buttons (stacked native <dialog> modals)
  this.btnLobbySettings?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.openCommandMenu({ menuOnly: true });
    },
    listenerOptions(this)
  );

  this.btnLobbySaves?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.onOpenSaves();
    },
    listenerOptions(this)
  );

  this.btnLobbyHelp?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.openHelp({ currentlyPaused: true });
    },
    listenerOptions(this)
  );

  this.btnResumeAutosave?.addEventListener(
    'click',
    () => {
      if (this._isPauseMenu && this.hasActiveMatch) {
        this.onUiClick();
        this.skirmishDialog?.close('cancel');
        return;
      }
      this.hasActiveMatch = true;
      this.onUiClick();
      this.onResumeAutosave();
    },
    listenerOptions(this)
  );

  this.btnDiscardAutosave?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.setAutosaveInfo(null);
      this.onDiscardAutosave();
    },
    listenerOptions(this)
  );

  this.btnSetupBack?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      if (this.mpState.role === 'offline') this.setLobbyMode('solo');
      this.setFrontView('menu');
    },
    listenerOptions(this)
  );

  this.btnMapsBack?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      if (this.frontMapBrowser) {
        this.frontMapBrowser.cancel();
      } else {
        this.setFrontView('setup');
      }
    },
    listenerOptions(this)
  );

  // Multiplayer Host / Join / Leave / Copy / SDP / Chat / Launch / Ready / Live Callsign
  const saveCallsign = (name: string): void => {
    try {
      localStorage.setItem('malfuture_callsign', name);
    } catch {
      // Ignore storage failures
    }
  };
  try {
    const savedName = (localStorage.getItem('malfuture_callsign') || '').trim();
    if (savedName) {
      if (this.mpCallsignInput) this.mpCallsignInput.value = savedName.slice(0, 18);
      if (this.mpCallsignLiveInput) this.mpCallsignLiveInput.value = savedName.slice(0, 18);
    }
  } catch {
    // Ignore storage failures
  }

  const getCallsign = (): string =>
    (this.mpCallsignInput?.value || this.mpCallsignLiveInput?.value || 'Commander').trim() || 'Commander';
  let liveCallsignTimer: ReturnType<typeof setTimeout> | null = null;
  ownCleanup(this, () => {
    if (liveCallsignTimer) clearTimeout(liveCallsignTimer);
  });
  const commitCallsign = (
    raw: string,
    { normalizeInput = false, sendLive = false }: { normalizeInput?: boolean; sendLive?: boolean } = {}
  ): string => {
    const clean = (raw || '').trim().slice(0, 18) || 'Commander';
    saveCallsign(clean);
    if (this.mpCallsignInput && this.mpCallsignInput !== document.activeElement) {
      this.mpCallsignInput.value = clean;
    }
    if (this.mpCallsignLiveInput && (normalizeInput || this.mpCallsignLiveInput !== document.activeElement)) {
      this.mpCallsignLiveInput.value = clean;
    }
    if (sendLive && (this.mpState.role === 'host' || this.mpState.role === 'guest')) {
      const mySlot = this.mpState.localTeam >= 0 ? this.mpState.slots[this.mpState.localTeam] : null;
      const currentName = mySlot ? mySlot.name : this.mpState.hostName || '';
      if (!mySlot && this.mpState.role === 'host' && this.mpState.isSpectatorHost) {
        if (currentName !== clean) this.onMultiplayerMySlotChange({ name: clean });
      } else if (!mySlot || mySlot.name !== clean) {
        this.onMultiplayerMySlotChange({ name: clean });
      }
    }
    return clean;
  };

  const mpCallsignInput = this.mpCallsignInput;
  mpCallsignInput?.addEventListener(
    'input',
    () => {
      const val = mpCallsignInput.value;
      const trimmed = val.trim().slice(0, 18);
      if (this.mpCallsignLiveInput && this.mpCallsignLiveInput !== document.activeElement) {
        this.mpCallsignLiveInput.value = val;
      }
      if (trimmed) saveCallsign(trimmed);
    },
    listenerOptions(this)
  );
  mpCallsignInput?.addEventListener(
    'change',
    () => {
      const clean = commitCallsign(mpCallsignInput.value, { normalizeInput: true });
      mpCallsignInput.value = clean;
    },
    listenerOptions(this)
  );
  mpCallsignInput?.addEventListener(
    'blur',
    () => {
      const clean = commitCallsign(mpCallsignInput.value, { normalizeInput: true });
      mpCallsignInput.value = clean;
    },
    listenerOptions(this)
  );

  const mpCallsignLiveInput = this.mpCallsignLiveInput;
  mpCallsignLiveInput?.addEventListener(
    'input',
    () => {
      const val = mpCallsignLiveInput.value;
      const trimmed = val.trim().slice(0, 18);
      if (trimmed) {
        saveCallsign(trimmed);
        if (this.mpCallsignInput && this.mpCallsignInput !== document.activeElement) {
          this.mpCallsignInput.value = trimmed;
        }
      }
      if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
      liveCallsignTimer = setTimeout(() => {
        if (val.trim()) commitCallsign(val, { normalizeInput: false, sendLive: true });
      }, 220);
    },
    listenerOptions(this)
  );
  mpCallsignLiveInput?.addEventListener(
    'change',
    () => {
      if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
      commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
    },
    listenerOptions(this)
  );
  mpCallsignLiveInput?.addEventListener(
    'blur',
    () => {
      if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
      commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
    },
    listenerOptions(this)
  );
  mpCallsignLiveInput?.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (liveCallsignTimer !== null) clearTimeout(liveCallsignTimer);
        commitCallsign(mpCallsignLiveInput.value, { normalizeInput: true, sendLive: true });
        mpCallsignLiveInput.blur();
      }
    },
    listenerOptions(this)
  );
  this.btnMpManualOffer?.addEventListener(
    'click',
    () => {
      this.onUiClick();
      this.onManualCreateOffer(getCallsign());
    },
    listenerOptions(this)
  );
  this.btnMpManualAccept?.addEventListener(
    'click',
    () => {
      const tok = (this.mpManualOfferIn?.value || '').trim();
      if (!tok) return;
      this.onUiClick();
      this.onManualAcceptOffer(tok, getCallsign());
    },
    listenerOptions(this)
  );
  this.btnMpManualComplete?.addEventListener(
    'click',
    () => {
      const tok = (this.mpManualAnswerIn?.value || '').trim();
      if (!tok) return;
      this.onUiClick();
      this.onManualCompleteAnswer(tok);
    },
    listenerOptions(this)
  );
}
