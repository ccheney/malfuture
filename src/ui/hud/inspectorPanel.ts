import { legendAura } from '../../i18n/deadWeight.js';
import { listenerOptions } from '../lifetime.js';
import { reportText } from '../../i18n/warReports.js';
import { LEGENDS } from '../../game/legendRoster.js';
import { portrait } from '../legendHud.js';
import {
  FACTIONS,
  BUILDINGS,
  UNITS,
  RESEARCH,
  YARD_TIERS,
  FACILITY_TIERS,
  SILO_TIER2_UPGRADE,
  LAUNCHPAD_CONFIG,
  getDefName,
  getDefShort,
  getYardTierName,
  getVetRankName,
  resolveUnitDef,
} from '../../game/config.js';
import { DEFAULT_KEYBINDS, formatKeyCodeLabel } from '../../game/input.js';
import { clamp } from '../../engine/math.js';
import { siteReadout } from '../siteReadout.js';
import { airliftActions, passengerManifest } from '../airliftHud.js';
import { isPatrolUgvType } from '../../game/ugvPatrolAutomation.js';
import { acceptsStance } from '../supportHud.js';
import { yardCapacity } from '../../game/sim/population.js';
import { canDecommissionLeviathan } from '../../game/sim/commandCore.js';
import {
  getCampaignChapterRosterForTeam,
  getCampaignHudRosterView,
  isChitinMorphEarned,
  type CampaignHudRosterView,
  type CampaignRosterSimLike,
  type RustbornPackableFacilityType,
} from '../../game/campaign/chapterRoster.js';
import { campaignFieldIdentity } from '../../game/campaign/runtime/fieldIdentity.js';
import { repairControl } from '../repairControl.js';
import { DROPSHIP_CAPACITY } from '../../game/sim/airliftRules.js';
import {
  getEntityBadgeIcon,
  getEntityInspectorData,
  getMultiSelectionSummary,
  sapperRepairDetails,
  STARSHIP_PHASE_LABELS,
} from '../../game/entityStats.js';
import { getLocalizedFactionShort } from '../../i18n/catalogFormat.js';
import { formatInteger, t } from '../../i18n/format.js';
import {
  isEnemySleeperHiddenToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
} from '../../game/visibilityHelpers.js';
import { buildingFootprintVisible, getRememberedEnemyBuildingById } from '../../game/fogMemory.js';
import { collectSelectedAliveEntities } from '../../net/modeTelemetry.js';
import { reserveButtonLabels, setToggleLabel } from '../domUtils.js';
import { getBonusIconSvg } from '../bonusIcons.js';
import { attachFallbackTooltip } from '../popoverHelpers.js';
import { type FactionId, type SimulationLike, type UnitState } from '../../game/types.js';
import {
  type HudSimLike,
  type HudEntityDef,
  MAP_OBJECT_EMBLEMS,
  EMBLEM_SVGS,
  getEntityIconHtml,
  formatHudCampaignDesc,
} from './viewModels.js';
import type { HUDController } from './controller.js';

export function hideOrFallbackInspector(
  this: HUDController,
  sim: HudSimLike,
  uiState: Record<string, any>,
  clearMapObjKey: boolean
): void {
  if (uiState.selectedMapObject) {
    this._renderMapObjectInspector(sim, uiState);
    return;
  }
  this._setHidden('inspCardHidden', this.inspectorCard, true);
  this._lastInspectorKey = '';
  this._lastSquadKey = '';
  this._lastStatsKey = '';
  this._lastExpKey = '';
  this._expActionHandlers.clear();
  if (clearMapObjKey) this._lastMapObjKey = '';
}

export function updateInspector(this: HUDController, sim: HudSimLike, uiState: Record<string, any>): void {
  const ids: number[] = uiState.selectedIds || [];
  if (!ids.length) {
    this._hideOrFallbackInspector(sim, uiState, true);
    return;
  }

  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const isObserver = this.readOnlyMode || playerTeam < 0;
  const ignoreFog = Boolean(uiState.ignoreFog) || isObserver;
  const fogObj = !ignoreFog && playerTeam >= 0 ? (sim.getTeamFog?.(playerTeam) ?? sim.fog) : null;

  const { selectedUnits, selectedBuildings: rawSelectedBuildings } = collectSelectedAliveEntities(
    sim,
    ids,
    this._inspectorSelectedSet
  );
  let selectedBuildings = rawSelectedBuildings;
  if (!ignoreFog && fogObj && playerTeam >= 0) {
    const visSim = sim as unknown as VisibilitySimLike;
    const filtered: Array<Record<string, any>> = [];
    const seenBldgIds = new Set<number>();
    const pushGhostById = (id: number): void => {
      const ghost = getRememberedEnemyBuildingById(sim, id, playerTeam, fogObj);
      if (!ghost) return;
      filtered.push({
        id: ghost.id,
        kind: 'building',
        team: ghost.team,
        type: ghost.type,
        faction: ghost.faction,
        tx: ghost.tx,
        tz: ghost.tz,
        w: ghost.w,
        h: ghost.h,
        x: ghost.x,
        y: ghost.y,
        z: ghost.z,
        buildProgress: ghost.buildProgress,
        yardTier: ghost.yardTier,
        wallTier: ghost.wallTier,
        wallMask: ghost.wallMask,
        gateOpen: ghost.gateOpen,
        wonderStage: ghost.wonderStage,
        _isFogGhost: true,
      });
      seenBldgIds.add(ghost.id);
    };
    for (let i = 0; i < rawSelectedBuildings.length; i++) {
      const b = rawSelectedBuildings[i];
      if (!this._isEnemyTeam(sim, playerTeam, b.team)) {
        filtered.push(b);
        seenBldgIds.add(b.id);
        continue;
      }
      const liveVis =
        !isEnemySleeperHiddenToViewer(b as unknown as VisibilityBuildingLike, visSim, playerTeam, false) &&
        buildingFootprintVisible(fogObj, b);
      if (liveVis) {
        filtered.push(b);
        seenBldgIds.add(b.id);
        continue;
      }
      pushGhostById(b.id);
    }
    if (selectedUnits.length === 0) {
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (seenBldgIds.has(id)) continue;
        pushGhostById(id);
      }
    }
    selectedBuildings = filtered;
  }

  const entities = selectedUnits.length > 0 ? selectedUnits : selectedBuildings;
  if (!entities.length) {
    this._hideOrFallbackInspector(sim, uiState, false);
    return;
  }

  if (this.inspectorCard) {
    this._setHidden('inspCardHidden', this.inspectorCard, false);
    if (this._domCache.inspMapObjCls !== false) {
      this._domCache.inspMapObjCls = false;
      this.inspectorCard.classList.remove('is-map-object');
    }
  }
  this._lastMapObjKey = '';
  this._setHidden('inspHpRowHidden', this.inspectorHpRow, false);
  this._setText('inspHpLabel', this.inspectorHpLabel, t('uiHud.info.stat.hp', undefined, 'HP'));
  if (this.inspectorEmblem && this._domCache.inspEmblemBorder !== '') {
    this._domCache.inspEmblemBorder = '';
    this.inspectorEmblem.style.borderColor = '';
    this.inspectorEmblem.style.color = '';
  }
  if (this.inspectorHint && this._domCache.inspHintBrief !== false) {
    this._domCache.inspHintBrief = false;
    this.inspectorHint.classList.remove('is-map-brief');
  }
  const primary = entities[0];
  const isBuilding = selectedUnits.length === 0;
  const def = (
    isBuilding
      ? (BUILDINGS as Record<string, HudEntityDef>)[primary.type]
      : (UNITS as Record<string, HudEntityDef>)[primary.type]
  ) as HudEntityDef | undefined;
  const multi = entities.length > 1;

  const legend = !multi && !isBuilding ? sim.legends?.owner(Number(primary.id)) : undefined;
  const actor = !multi ? campaignFieldIdentity(sim.campaignRuntime, primary) : undefined;
  const emblemKey = legend ? 'legend_' + legend.faction : multi && selectedUnits.length > 1 ? 'squad' : primary.type;
  if (this._lastInspectorKey !== emblemKey && this.inspectorEmblem) {
    this._lastInspectorKey = emblemKey;
    this.inspectorEmblem.innerHTML = legend
      ? portrait(legend.faction)
      : emblemKey === 'squad'
        ? EMBLEM_SVGS.squad || ''
        : getEntityIconHtml(emblemKey, this._factionIcons) || EMBLEM_SVGS.squad;
  }

  const isOwn = !isObserver && primary.team === playerTeam;
  const isEnemy = !isObserver && this._isEnemyTeam(sim, playerTeam, primary.team);
  const isGhostBuilding = Boolean(isBuilding && primary._isFogGhost);
  const ownerTeam = sim.teams?.[primary.team];
  const ownerCallsign = (ownerTeam?.name || `P${primary.team + 1}`).trim();
  const ownerFactionIdRaw = (ownerTeam?.faction || 'ai') as FactionId;
  const ownerFactionFallback = FACTIONS[ownerFactionIdRaw]?.shortName || (ownerTeam?.faction || 'AI').toUpperCase();
  const ownerFaction = FACTIONS[ownerFactionIdRaw]
    ? getLocalizedFactionShort(ownerFactionIdRaw, ownerFactionFallback)
    : ownerFactionFallback;
  const ownerColorHex = this._getTeamColorHex(sim, primary.team);

  const baseNonOwnSub = isEnemy
    ? t(
        'uiHud.inspector.hostileOwner',
        { player: primary.team + 1, faction: ownerFaction },
        `HOSTILE · P${primary.team + 1} ${ownerFaction}`
      )
    : t(
        'uiHud.inspector.allyOwner',
        { player: primary.team + 1, faction: ownerFaction },
        `ALLY · P${primary.team + 1} ${ownerFaction}`
      );
  const nonOwnSub = isGhostBuilding
    ? `${baseNonOwnSub} · ${t('uiHud.inspector.lastSeen', undefined, 'LAST SEEN')}`
    : baseNonOwnSub;

  if (multi) {
    const groupKind = isBuilding
      ? t('uiHud.inspector.structures', undefined, 'STRUCTURES')
      : t('uiHud.inspector.combatSquad', undefined, 'COMBAT SQUAD');
    this._setText(
      'inspName',
      this.inspectorName,
      t('uiHud.inspector.multiTitle', { count: entities.length, kind: groupKind }, `${entities.length} × ${groupKind}`)
    );
    this._setText(
      'inspSub',
      this.inspectorSub,
      isObserver
        ? `${ownerCallsign} · ${ownerFaction}`
        : isOwn
          ? t('uiHud.inspector.groupSelection', undefined, 'GROUP SELECTION')
          : nonOwnSub
    );
  } else {
    const name = legend
      ? reportText(LEGENDS[legend.faction].name)
      : actor?.name || getDefName(def, actor?.faction ?? ownerTeam?.faction) || primary.type;
    this._setText('inspName', this.inspectorName, name.toUpperCase());
    this._setText(
      'inspSub',
      this.inspectorSub,
      isObserver
        ? `${ownerCallsign} · ${this._formatEntityState(primary, isBuilding)}`
        : isOwn
          ? this._formatEntityState(primary, isBuilding)
          : nonOwnSub
    );
  }
  const { ownerFactionId, hasEngineer } = updateInspectorVitals.call(
    this,
    isObserver,
    ownerColorHex,
    isOwn,
    isEnemy,
    isGhostBuilding,
    entities,
    def,
    isBuilding,
    multi,
    primary,
    playerTeam,
    uiState,
    sim,
    ownerTeam,
    selectedUnits
  );
  const { teamFaction, finishedOwnBuildings, selectedYard, inspectorRosterView } = updateInspectorOrders.call(
    this,
    multi,
    sim,
    entities,
    isBuilding,
    primary,
    isOwn,
    playerTeam,
    ownerFactionId,
    legend,
    actor,
    hasEngineer,
    selectedUnits,
    selectedBuildings,
    uiState
  );
  updateExpansionActions.call(
    this,
    isGhostBuilding,
    sim,
    uiState,
    playerTeam,
    teamFaction,
    isOwn,
    selectedUnits,
    finishedOwnBuildings,
    multi,
    primary,
    selectedYard,
    inspectorRosterView
  );

  if (this.inspectorActionsEl) {
    if (this.readOnlyMode) {
      this.inspectorActionsEl.hidden = true;
    } else {
      const hasStaticAction = Boolean(
        (this.cmdAttackMove && !this.cmdAttackMove.hidden) ||
        (this.cmdPatrol && !this.cmdPatrol.hidden) ||
        (this.cmdStop && !this.cmdStop.hidden) ||
        (this.cmdPackYard && !this.cmdPackYard.hidden) ||
        (this.cmdDeployMcv && !this.cmdDeployMcv.hidden) ||
        (this.stanceGroup && !this.stanceGroup.hidden) ||
        (this.cmdReturn && !this.cmdReturn.hidden) ||
        (this.cmdRally && !this.cmdRally.hidden) ||
        (this.cmdPowerToggle && !this.cmdPowerToggle.hidden) ||
        (this.cmdRepair && !this.cmdRepair.hidden) ||
        (this.cmdSell && !this.cmdSell.hidden) ||
        (this.cmdCancelConstruction && !this.cmdCancelConstruction.hidden)
      );
      const hasDynamicAction = Boolean(this._expActionsEl && this._expActionsEl.childElementCount > 0);
      this.inspectorActionsEl.hidden = !(hasStaticAction || hasDynamicAction);
    }
  }
}

function renderLaunchActions(
  this: HUDController,
  activeLaunchpadCtrl: ReturnType<typeof resolveStructureActions>['launchpadCtrl'],
  formatRequiresResources: (vtx: number, alloy: number) => string,
  formatLaunchpadProgress: (ctrl: { stage: string; missionPhase: string; pct: number }) => string
): void {
  if (!this._expActionsEl) return;

  if (activeLaunchpadCtrl) {
    if (activeLaunchpadCtrl.flightCount > 0) {
      const reuseBadge = document.createElement('span');
      reuseBadge.className = 'badge yard-max-badge';
      reuseBadge.textContent = t(
        'uiHud.launchpad.flightProven',
        { count: activeLaunchpadCtrl.flightCount },
        `FLIGHT-PROVEN ×${activeLaunchpadCtrl.flightCount}`
      );
      this._expActionsEl.appendChild(reuseBadge);
    }
    if (activeLaunchpadCtrl.stage === 'empty') {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
      const titleSp = document.createElement('span');
      titleSp.className = 'yard-upg-title';
      titleSp.textContent = t(
        'uiHud.launchpad.buildStack',
        { sec: LAUNCHPAD_CONFIG.rocketTime },
        `BUILD STARSHIP STACK (${LAUNCHPAD_CONFIG.rocketTime}s)`
      );
      const costSp = document.createElement('span');
      costSp.className = 'yard-upg-cost';
      costSp.textContent = t(
        'uiHud.launchpad.buildStackCost',
        { vtx: activeLaunchpadCtrl.cost, alloy: activeLaunchpadCtrl.alloy },
        `$${activeLaunchpadCtrl.cost} · ${activeLaunchpadCtrl.alloy} ALY · REUSABLE`
      );
      bt.append(titleSp, costSp);
      bt.disabled = !activeLaunchpadCtrl.canAfford;
      bt.title = activeLaunchpadCtrl.canAfford
        ? t(
            'uiHud.launchpad.buildStackTooltip',
            undefined,
            'Build the permanent Super Heavy and Starship stack with Mechazilla recovery'
          )
        : formatRequiresResources(activeLaunchpadCtrl.cost, activeLaunchpadCtrl.alloy);
      bt.addEventListener(
        'click',
        () => this.cb.onLaunchpadAction?.(activeLaunchpadCtrl.buildingId, 'build_rocket'),
        listenerOptions(this)
      );
      this._expActionsEl.appendChild(bt);
    } else if (
      activeLaunchpadCtrl.stage === 'building_rocket' ||
      activeLaunchpadCtrl.stage === 'building_sat' ||
      activeLaunchpadCtrl.stage === 'launching'
    ) {
      const { wrap, statusBox, lbl, fill } = this._createUpgradeProgressBox(
        formatLaunchpadProgress(activeLaunchpadCtrl),
        activeLaunchpadCtrl.pct
      );
      wrap.appendChild(statusBox);
      this._expActionsEl.appendChild(wrap);
      this._launchpadProgLabelEl = lbl;
      this._launchpadProgFillEl = fill;
    } else if (activeLaunchpadCtrl.stage === 'rocket_ready') {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
      const titleSp = document.createElement('span');
      titleSp.className = 'yard-upg-title';
      titleSp.textContent = t(
        'uiHud.launchpad.buildSats',
        { count: LAUNCHPAD_CONFIG.satCount, sec: LAUNCHPAD_CONFIG.satTime },
        `BUILD ${LAUNCHPAD_CONFIG.satCount} STARSHIELD SATS (${LAUNCHPAD_CONFIG.satTime}s)`
      );
      const costSp = document.createElement('span');
      costSp.className = 'yard-upg-cost';
      costSp.textContent = t(
        'uiHud.launchpad.costVtxAlloy',
        { vtx: activeLaunchpadCtrl.cost, alloy: activeLaunchpadCtrl.alloy },
        `$${activeLaunchpadCtrl.cost} · ${activeLaunchpadCtrl.alloy} ALY`
      );
      bt.append(titleSp, costSp);
      bt.disabled = !activeLaunchpadCtrl.canAfford;
      bt.title = activeLaunchpadCtrl.canAfford
        ? t(
            'uiHud.launchpad.buildSatsTooltip',
            { count: LAUNCHPAD_CONFIG.satCount },
            `Load ${LAUNCHPAD_CONFIG.satCount} Starshield recon satellites into Starship’s payload bay`
          )
        : formatRequiresResources(activeLaunchpadCtrl.cost, activeLaunchpadCtrl.alloy);
      bt.addEventListener(
        'click',
        () => this.cb.onLaunchpadAction?.(activeLaunchpadCtrl.buildingId, 'build_sat'),
        listenerOptions(this)
      );
      this._expActionsEl.appendChild(bt);
    } else if (activeLaunchpadCtrl.stage === 'ready_to_launch') {
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'comic-btn cmd-btn yard-upgrade-btn';
      const titleSp = document.createElement('span');
      titleSp.className = 'yard-upg-title';
      titleSp.textContent = t('uiHud.launchpad.launchTitle', undefined, 'LAUNCH STARSHIP');
      const costSp = document.createElement('span');
      costSp.className = 'yard-upg-cost';
      costSp.textContent =
        activeLaunchpadCtrl.cost === 0 && activeLaunchpadCtrl.alloy === 0
          ? t(
              'uiHud.launchpad.freeLaunchPasses',
              { passes: LAUNCHPAD_CONFIG.maxPasses },
              `FREE LAUNCH · ${LAUNCHPAD_CONFIG.maxPasses} PASSES`
            )
          : t(
              'uiHud.launchpad.launchCostPasses',
              {
                vtx: activeLaunchpadCtrl.cost,
                alloy: activeLaunchpadCtrl.alloy,
                passes: LAUNCHPAD_CONFIG.maxPasses,
              },
              `$${activeLaunchpadCtrl.cost} · ${activeLaunchpadCtrl.alloy} ALY · ${LAUNCHPAD_CONFIG.maxPasses} PASSES`
            );
      bt.append(titleSp, costSp);
      bt.disabled = !activeLaunchpadCtrl.canAfford;
      bt.title = activeLaunchpadCtrl.canAfford
        ? t(
            'uiHud.launchpad.launchTooltip',
            undefined,
            'Send Starship into low orbit to deploy Starshield. Mechazilla recovers both stages.'
          )
        : formatRequiresResources(activeLaunchpadCtrl.cost, activeLaunchpadCtrl.alloy);
      bt.addEventListener(
        'click',
        () => this.cb.onLaunchpadAction?.(activeLaunchpadCtrl.buildingId, 'launch'),
        listenerOptions(this)
      );
      this._expActionsEl.appendChild(bt);
    }
  }
}

function renderSiloAndFacilityActions(
  this: HUDController,
  activeSiloCtrl: ReturnType<typeof resolveStructureActions>['siloCtrl'],
  formatRequiresResources: (vtx: number, alloy: number) => string,
  activeFacilityCtrl: ReturnType<typeof resolveStructureActions>['facilityCtrl']
): void {
  if (!this._expActionsEl) return;

  if (activeSiloCtrl) {
    const capLabel = activeSiloCtrl.isAlloy
      ? t('uiHud.upgrade.siloCapAlloy', undefined, '+10K ALY')
      : t('uiHud.upgrade.siloCapVtx', undefined, '+10K VTX');
    if (activeSiloCtrl.mode === 'idle') {
      const capDesc = activeSiloCtrl.isAlloy
        ? t('uiHud.upgrade.siloCapDescAlloy', { amount: formatInteger(10000) }, '+10,000 Alloy')
        : t('uiHud.upgrade.siloCapDescVtx', { amount: formatInteger(10000) }, '+10,000 VTX');
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'idle',
        titleText: t('uiHud.upgrade.siloTitle', undefined, 'UPGRADE: TIER 2 STORAGE'),
        costText: t(
          'uiHud.upgrade.siloCost',
          { vtx: activeSiloCtrl.effCost, alloy: activeSiloCtrl.effAlloy, cap: capLabel },
          `$${activeSiloCtrl.effCost} · ${activeSiloCtrl.effAlloy} ALY → ${capLabel}`
        ),
        disabled: !activeSiloCtrl.canAfford,
        tooltip: activeSiloCtrl.canAfford
          ? t('uiHud.upgrade.siloTooltip', { capDesc }, `Upgrade to Tier 2 (${capDesc} capacity, +30% HP)`)
          : formatRequiresResources(activeSiloCtrl.effCost, activeSiloCtrl.effAlloy),
        onClick: () => this.cb.onUpgradeSilo?.(activeSiloCtrl.buildingId),
      });
    } else if (activeSiloCtrl.mode === 'upgrading') {
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'upgrading',
        labelText: t(
          'uiHud.upgrade.upgradingTier',
          { tier: 2, pct: activeSiloCtrl.pct },
          `UPGRADING T2 · ${activeSiloCtrl.pct}%`
        ),
        pct: activeSiloCtrl.pct,
        cancelTooltip: t(
          'uiHud.upgrade.cancelSiloTooltip',
          undefined,
          'Cancel Tier 2 storage upgrade and refund resources'
        ),
        onCancel: () => this.cb.onCancelSiloUpgrade?.(activeSiloCtrl.buildingId),
      });
    } else if (activeSiloCtrl.mode === 'max') {
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'max',
        badgeText: t('uiHud.upgrade.siloMaxBadge', { cap: capLabel }, `MAX TIER · T2 (${capLabel})`),
      });
    }
  }
  if (activeFacilityCtrl) {
    if (activeFacilityCtrl.mode === 'idle') {
      const unitLbl = activeFacilityCtrl.isRefinery
        ? t('uiHud.upgrade.unitVtxPerSec', undefined, 'VTX/s')
        : t('uiHud.upgrade.unitAlyPerSec', undefined, 'ALY/s');
      const reqNames = activeFacilityCtrl.missingReqs.join(', ');
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'idle',
        titleText: t(
          'uiHud.upgrade.facilityTitle',
          { tier: activeFacilityCtrl.nextTier, name: activeFacilityCtrl.tierName.toUpperCase() },
          `UPGRADE T${activeFacilityCtrl.nextTier}: ${activeFacilityCtrl.tierName.toUpperCase()}`
        ),
        costText: activeFacilityCtrl.hasPrereq
          ? t(
              'uiHud.upgrade.facilityCost',
              {
                vtx: activeFacilityCtrl.effCost,
                alloy: activeFacilityCtrl.effAlloy,
                rate: activeFacilityCtrl.processRate,
                unit: unitLbl,
              },
              `$${activeFacilityCtrl.effCost} · ${activeFacilityCtrl.effAlloy} ALY → ${activeFacilityCtrl.processRate} ${unitLbl}`
            )
          : t('uiHud.upgrade.requiresPrereq', { reqs: reqNames.toUpperCase() }, `REQUIRES ${reqNames.toUpperCase()}`),
        disabled: !activeFacilityCtrl.canAfford,
        tooltip: !activeFacilityCtrl.hasPrereq
          ? t(
              'uiHud.upgrade.facilityPrereqTooltip',
              { reqs: reqNames, tier: activeFacilityCtrl.nextTier, name: activeFacilityCtrl.tierName },
              `Requires ${reqNames} to unlock Tier ${activeFacilityCtrl.nextTier} (${activeFacilityCtrl.tierName})`
            )
          : activeFacilityCtrl.canAfford
            ? t(
                'uiHud.upgrade.facilityTooltip',
                {
                  tier: activeFacilityCtrl.nextTier,
                  name: activeFacilityCtrl.tierName,
                  rate: activeFacilityCtrl.processRate,
                  unit: unitLbl,
                  hopper: activeFacilityCtrl.rawCap,
                  power: activeFacilityCtrl.powerDelta,
                  hpPct: Math.round(activeFacilityCtrl.hpBonus * 100),
                },
                `Upgrade to T${activeFacilityCtrl.nextTier} ${activeFacilityCtrl.tierName} (${activeFacilityCtrl.processRate} ${unitLbl}, ${activeFacilityCtrl.rawCap} hopper, ${activeFacilityCtrl.powerDelta} Power, +${Math.round(activeFacilityCtrl.hpBonus * 100)}% HP)`
              )
            : formatRequiresResources(activeFacilityCtrl.effCost, activeFacilityCtrl.effAlloy),
        onClick: () => this.cb.onUpgradeFacility?.(activeFacilityCtrl.buildingId),
      });
    } else if (activeFacilityCtrl.mode === 'upgrading') {
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'upgrading',
        labelText: t(
          'uiHud.upgrade.upgradingTier',
          { tier: activeFacilityCtrl.upgradingTier, pct: activeFacilityCtrl.pct },
          `UPGRADING T${activeFacilityCtrl.upgradingTier} · ${activeFacilityCtrl.pct}%`
        ),
        pct: activeFacilityCtrl.pct,
        cancelTooltip: t(
          'uiHud.upgrade.cancelFacilityTooltip',
          { tier: activeFacilityCtrl.upgradingTier },
          `Cancel Tier ${activeFacilityCtrl.upgradingTier} facility upgrade and refund resources`
        ),
        onCancel: () => this.cb.onCancelFacilityUpgrade?.(activeFacilityCtrl.buildingId),
      });
    } else if (activeFacilityCtrl.mode === 'max') {
      const unitLbl = activeFacilityCtrl.isRefinery
        ? t('uiHud.upgrade.unitVtxPerSec', undefined, 'VTX/s')
        : t('uiHud.upgrade.unitAlyPerSec', undefined, 'ALY/s');
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'max',
        badgeText: t(
          'uiHud.upgrade.facilityMaxBadge',
          { rate: activeFacilityCtrl.processRate, unit: unitLbl },
          `MAX TIER · T3 (${activeFacilityCtrl.processRate} ${unitLbl})`
        ),
      });
    }
  }
}

function renderYardActions(
  this: HUDController,
  activeYardCtrl: ReturnType<typeof resolveStructureActions>['yardCtrl'],
  teamFaction: any,
  formatRequiresResources: (vtx: number, alloy: number) => string,
  sim: HudSimLike,
  playerTeam: number
): void {
  if (!this._expActionsEl) return;

  if (activeYardCtrl) {
    if (activeYardCtrl.mode === 'idle') {
      const mcvName = getDefName(UNITS.mcv, teamFaction);
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'idle',
        titleText: t(
          'uiHud.upgrade.yardTitle',
          { name: activeYardCtrl.tierDef.name.toUpperCase() },
          `UPGRADE: ${activeYardCtrl.tierDef.name.toUpperCase()}`
        ),
        costText: t(
          'uiHud.upgrade.yardCost',
          { vtx: activeYardCtrl.effCost, alloy: activeYardCtrl.effAlloy, pop: activeYardCtrl.tierDef.popCap },
          `$${activeYardCtrl.effCost} · ${activeYardCtrl.effAlloy} ALY → ${activeYardCtrl.tierDef.popCap} POP`
        ),
        disabled: !activeYardCtrl.canAfford,
        tooltip: activeYardCtrl.packing
          ? t('uiHud.upgrade.yardPackingBlocked', { mcv: mcvName }, `Cannot upgrade while packing into ${mcvName}`)
          : activeYardCtrl.canAfford
            ? t(
                'uiHud.upgrade.yardTooltip',
                { name: activeYardCtrl.tierDef.name, pop: activeYardCtrl.tierDef.popCap },
                `Upgrade to ${activeYardCtrl.tierDef.name} (${activeYardCtrl.tierDef.popCap} POP Cap)`
              )
            : formatRequiresResources(activeYardCtrl.effCost, activeYardCtrl.effAlloy),
        onClick: () => this.cb.onUpgradeYard?.(activeYardCtrl.yardId),
      });
    } else if (activeYardCtrl.mode === 'upgrading') {
      const yardName = getDefName(BUILDINGS.yard, teamFaction);
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'upgrading',
        labelText: t(
          'uiHud.upgrade.upgradingTier',
          { tier: activeYardCtrl.upgradingTier, pct: activeYardCtrl.pct },
          `UPGRADING T${activeYardCtrl.upgradingTier} · ${activeYardCtrl.pct}%`
        ),
        pct: activeYardCtrl.pct,
        cancelTooltip: t(
          'uiHud.upgrade.cancelYardTooltip',
          { yard: yardName },
          `Cancel ${yardName} upgrade and refund resources`
        ),
        onCancel: () => this.cb.onCancelYardUpgrade?.(activeYardCtrl.yardId),
      });
    } else if (activeYardCtrl.mode === 'max') {
      const maxTierPop = yardCapacity(sim.buildings ?? [], playerTeam) || YARD_TIERS[4].popCap;
      const maxTierName = getYardTierName(4, teamFaction).toUpperCase();
      this._appendTierUpgradeControl(this._expActionsEl, {
        mode: 'max',
        badgeText: t(
          'uiHud.upgrade.yardMaxBadge',
          { name: maxTierName, pop: maxTierPop },
          `MAX TIER · ${maxTierName} (${maxTierPop} POP)`
        ),
      });
    }
  }
}

function resolveStructureActions(
  this: HUDController,
  selectedYard: { [x: string]: any } | null,
  inspectorRosterView: CampaignHudRosterView,
  teamFaction: any,
  sim: HudSimLike,
  playerTeam: number,
  finishedOwnBuildings: { [x: string]: any }[]
) {
  // Construction Yard Tier Upgrade Controls
  let yardCtrl:
    | { mode: 'upgrading'; yardId: number; upgradingTier: number; pct: number }
    | {
        mode: 'idle';
        yardId: number;
        nextTier: number;
        tierDef: { tier: number; name: string; popCap: number; cost: number; alloyCost: number };
        effCost: number;
        effAlloy: number;
        canAfford: boolean;
        packing: boolean;
      }
    | { mode: 'max'; yardId: number }
    | null = null;
  let yardKey = '';
  if (selectedYard) {
    const yardTier = clamp(Math.round(selectedYard.yardTier || 1), 1, 4);
    const upgradingTier = Math.round(selectedYard.upgradingTier || 0);
    const maxYardTier = inspectorRosterView.maxYardTier;
    if (upgradingTier > 0) {
      const pct = Math.round(clamp(selectedYard.upgradeProgress || 0, 0, 1) * 100);
      yardCtrl = { mode: 'upgrading', yardId: selectedYard.id, upgradingTier, pct };
      yardKey = `yard:${selectedYard.id}:${teamFaction}:upg:${upgradingTier}`;
    } else if (yardTier < maxYardTier) {
      const nextTier = yardTier + 1;
      const baseTierDef = YARD_TIERS?.[nextTier] || {
        tier: nextTier,
        name: getYardTierName(nextTier, teamFaction),
        popCap: nextTier === 2 ? 130 : nextTier === 3 ? 200 : 280,
        cost: nextTier === 2 ? 800 : nextTier === 3 ? 1800 : 3200,
        alloyCost: nextTier === 2 ? 250 : nextTier === 3 ? 650 : 1200,
      };
      const tierDef = {
        ...baseTierDef,
        popCap: yardCapacity(sim.buildings ?? [], playerTeam, selectedYard.id) || baseTierDef.popCap,
        name: getYardTierName(nextTier, teamFaction),
      };
      const teamObj = sim.teams?.[playerTeam] || {};
      const effCost = tierDef.cost || 0;
      const effAlloy = tierDef.alloyCost || 0;
      const canAfford = (teamObj.credits ?? 0) >= effCost && (teamObj.alloy ?? 0) >= effAlloy && !selectedYard.packing;
      yardCtrl = {
        mode: 'idle',
        yardId: selectedYard.id,
        nextTier,
        tierDef,
        effCost,
        effAlloy,
        canAfford,
        packing: Boolean(selectedYard.packing),
      };
      yardKey = `yard:${selectedYard.id}:${teamFaction}:idle:${yardTier}:${maxYardTier}:${tierDef.popCap}:${canAfford ? 1 : 0}:${effCost}:${effAlloy}`;
    } else if (maxYardTier >= 4) {
      yardCtrl = { mode: 'max', yardId: selectedYard.id };
      yardKey = `yard:${selectedYard.id}:${teamFaction}:max:4:${yardCapacity(sim.buildings ?? [], playerTeam)}`;
    } else {
      yardKey = `yard:${selectedYard.id}:${teamFaction}:cap:${maxYardTier}`;
    }
  }

  // Orbital Launchpad reusable Starship + Mechazilla Assembly & Launch Controls
  const selectedLaunchpad =
    finishedOwnBuildings.length === 1 && finishedOwnBuildings[0].type === 'launchpad' ? finishedOwnBuildings[0] : null;
  let launchpadCtrl: {
    buildingId: number;
    stage: string;
    missionPhase: string;
    flightCount: number;
    pct: number;
    canAfford: boolean;
    cost: number;
    alloy: number;
  } | null = null;
  let launchpadKey = '';
  if (selectedLaunchpad) {
    const stage = String(selectedLaunchpad.rocketStage || 'empty');
    const missionPhase = String(selectedLaunchpad.missionPhase || '');
    const flightCount = Number(selectedLaunchpad.flightCount || 0);
    const pct = Math.round(clamp(selectedLaunchpad.rocketProgress || 0, 0, 1) * 100);
    const teamObj = sim.teams?.[playerTeam] || {};
    const creds = teamObj.credits ?? 0;
    const aly = teamObj.alloy ?? 0;
    const cost =
      stage === 'empty'
        ? LAUNCHPAD_CONFIG.rocketCost
        : stage === 'rocket_ready'
          ? LAUNCHPAD_CONFIG.satCost
          : stage === 'ready_to_launch'
            ? LAUNCHPAD_CONFIG.launchCost
            : 0;
    const alloy =
      stage === 'empty'
        ? LAUNCHPAD_CONFIG.rocketAlloy
        : stage === 'rocket_ready'
          ? LAUNCHPAD_CONFIG.satAlloy
          : stage === 'ready_to_launch'
            ? LAUNCHPAD_CONFIG.launchAlloy
            : 0;
    const canAfford = creds >= cost && aly >= alloy;
    launchpadCtrl = {
      buildingId: selectedLaunchpad.id,
      stage,
      missionPhase,
      flightCount,
      pct,
      canAfford,
      cost,
      alloy,
    };
    launchpadKey = `lpad:${selectedLaunchpad.id}:${stage}:${missionPhase}:${flightCount}:${canAfford ? 1 : 0}`;
  }

  // Storage Silo / Ingot Bunker Tier 2 Upgrade Controls
  const selectedSilo =
    finishedOwnBuildings.length === 1 &&
    (finishedOwnBuildings[0].type === 'silo' || finishedOwnBuildings[0].type === 'alloysilo')
      ? finishedOwnBuildings[0]
      : null;
  let siloCtrl:
    | { mode: 'upgrading'; buildingId: number; pct: number; isAlloy: boolean }
    | {
        mode: 'idle';
        buildingId: number;
        isAlloy: boolean;
        cap: number;
        effCost: number;
        effAlloy: number;
        canAfford: boolean;
      }
    | { mode: 'max'; buildingId: number; isAlloy: boolean; cap: number }
    | null = null;
  let siloKey = '';
  if (selectedSilo) {
    const isAlloy = selectedSilo.type === 'alloysilo';
    const spec = isAlloy ? SILO_TIER2_UPGRADE.alloysilo : SILO_TIER2_UPGRADE.silo;
    const cap = isAlloy ? SILO_TIER2_UPGRADE.alloysilo.alloyStorage : SILO_TIER2_UPGRADE.silo.storage;
    const siloTier = clamp(Math.round(selectedSilo.yardTier || 1), 1, 2);
    const upgradingTier = Math.round(selectedSilo.upgradingTier || 0);
    const maxSiloTier = inspectorRosterView.maxSiloTier;
    if (upgradingTier > 0) {
      const pct = Math.round(clamp(selectedSilo.upgradeProgress || 0, 0, 1) * 100);
      siloCtrl = { mode: 'upgrading', buildingId: selectedSilo.id, pct, isAlloy };
      siloKey = `silo:${selectedSilo.id}:upg:2`;
    } else if (siloTier < maxSiloTier) {
      const teamObj = sim.teams?.[playerTeam] || {};
      const canAfford = (teamObj.credits ?? 0) >= spec.cost && (teamObj.alloy ?? 0) >= spec.alloyCost;
      siloCtrl = {
        mode: 'idle',
        buildingId: selectedSilo.id,
        isAlloy,
        cap,
        effCost: spec.cost,
        effAlloy: spec.alloyCost,
        canAfford,
      };
      siloKey = `silo:${selectedSilo.id}:idle:1:${canAfford ? 1 : 0}`;
    } else if (maxSiloTier >= 2) {
      siloCtrl = { mode: 'max', buildingId: selectedSilo.id, isAlloy, cap };
      siloKey = `silo:${selectedSilo.id}:max:2`;
    } else {
      siloKey = `silo:${selectedSilo.id}:cap:${maxSiloTier}`;
    }
  }

  // Refinery / Scrap Smelter Tier 2–3 Upgrade Controls
  const selectedFacility =
    finishedOwnBuildings.length === 1 &&
    (finishedOwnBuildings[0].type === 'refinery' || finishedOwnBuildings[0].type === 'extractor')
      ? finishedOwnBuildings[0]
      : null;
  let facilityCtrl:
    | { mode: 'upgrading'; buildingId: number; upgradingTier: number; pct: number }
    | {
        mode: 'idle';
        buildingId: number;
        isRefinery: boolean;
        nextTier: number;
        tierName: string;
        processRate: number;
        rawCap: number;
        powerDelta: number;
        hpBonus: number;
        effCost: number;
        effAlloy: number;
        hasPrereq: boolean;
        missingReqs: string[];
        canAfford: boolean;
      }
    | { mode: 'max'; buildingId: number; isRefinery: boolean; processRate: number }
    | null = null;
  let facilityKey = '';
  if (selectedFacility) {
    const facType = selectedFacility.type as 'refinery' | 'extractor';
    const isRefinery = facType === 'refinery';
    const tierTable = FACILITY_TIERS[facType];
    const facTier = clamp(Math.round(selectedFacility.yardTier || 1), 1, 3);
    const upgradingTier = Math.round(selectedFacility.upgradingTier || 0);
    const maxFacilityTier = inspectorRosterView.maxFacilityTier;
    if (upgradingTier > 0) {
      const pct = Math.round(clamp(selectedFacility.upgradeProgress || 0, 0, 1) * 100);
      facilityCtrl = { mode: 'upgrading', buildingId: selectedFacility.id, upgradingTier, pct };
      facilityKey = `fac:${selectedFacility.id}:upg:${upgradingTier}`;
    } else if (facTier < maxFacilityTier) {
      const nextTier = facTier + 1;
      const nextSpec = tierTable[nextTier];
      const hasPrereq =
        nextSpec.prereq.length === 0 ||
        (typeof sim.hasPrereqs === 'function' ? sim.hasPrereqs(playerTeam, nextSpec.prereq) : true);
      const missingReqs = hasPrereq
        ? []
        : nextSpec.prereq
            .filter((p) => typeof sim.hasPrereqs === 'function' && !sim.hasPrereqs(playerTeam, [p]))
            .map((p) => getDefName((BUILDINGS as Record<string, HudEntityDef>)[p] || { id: p, name: p }, teamFaction));
      const teamObj = sim.teams?.[playerTeam] || {};
      const canAfford =
        hasPrereq && (teamObj.credits ?? 0) >= nextSpec.cost && (teamObj.alloy ?? 0) >= nextSpec.alloyCost;
      facilityCtrl = {
        mode: 'idle',
        buildingId: selectedFacility.id,
        isRefinery,
        nextTier,
        tierName: t(`lore.facilityTier.${facType}.${nextTier}`, undefined, nextSpec.name),
        processRate: nextSpec.processRate,
        rawCap: nextSpec.rawCap,
        powerDelta: nextSpec.powerDelta,
        hpBonus: nextSpec.hpBonus,
        effCost: nextSpec.cost,
        effAlloy: nextSpec.alloyCost,
        hasPrereq,
        missingReqs,
        canAfford,
      };
      facilityKey = `fac:${selectedFacility.id}:idle:${facTier}:${maxFacilityTier}:${hasPrereq ? 1 : 0}:${canAfford ? 1 : 0}`;
    } else if (maxFacilityTier >= 3) {
      facilityCtrl = {
        mode: 'max',
        buildingId: selectedFacility.id,
        isRefinery,
        processRate: tierTable[3].processRate,
      };
      facilityKey = `fac:${selectedFacility.id}:max:3`;
    } else {
      facilityKey = `fac:${selectedFacility.id}:cap:${maxFacilityTier}`;
    }
  }
  return { yardCtrl, siloCtrl, facilityCtrl, launchpadCtrl, yardKey, siloKey, facilityKey, launchpadKey };
}

function updateExpansionActions(
  this: HUDController,
  isGhostBuilding: boolean,
  sim: HudSimLike,
  uiState: Record<string, any>,
  playerTeam: number,
  teamFaction: any,
  isOwn: boolean,
  selectedUnits: { [x: string]: any }[],
  finishedOwnBuildings: { [x: string]: any }[],
  multi: boolean,
  primary: { [x: string]: any },
  selectedYard: { [x: string]: any } | null,
  inspectorRosterView: CampaignHudRosterView
): void {
  if (this.expansionHud || this.hudV2) {
    const expExtras =
      !isGhostBuilding && this.expansionHud?.getInspectorExtras
        ? this.expansionHud.getInspectorExtras(sim as unknown as SimulationLike & Record<string, any>, uiState)
        : {
            badges: [],
            actions: [],
            hint: null,
          };
    const stratExtras =
      !isGhostBuilding && this.hudV2?.getStrategyInspectorExtras
        ? this.hudV2.getStrategyInspectorExtras(sim as unknown as SimulationLike & Record<string, any>, uiState)
        : {
            badges: [],
            actions: [],
            hint: null,
          };
    const factionActions = this._buildFactionInspectorActions(
      sim,
      uiState,
      playerTeam,
      teamFaction,
      isOwn ? selectedUnits : [],
      finishedOwnBuildings
    );
    const manifest =
      isOwn && !multi && primary.type === 'dropship' ? passengerManifest(primary as UnitState, teamFaction) : '';
    const extras = {
      badges: [...(expExtras.badges || []), ...(stratExtras.badges || [])],
      actions: [...(expExtras.actions || []), ...(stratExtras.actions || []), ...factionActions],
      hint: manifest || stratExtras.hint || expExtras.hint || null,
    };
    // Per-entity notes are descriptions: they extend #inspector-desc; #inspector-hint is the map brief (#134).
    if (this.inspectorDesc) {
      const descText = [this._inspectorBaseDesc, extras.hint].filter(Boolean).join(' ');
      if (this.inspectorDesc.textContent !== descText) this.inspectorDesc.textContent = descText;
      if (this.inspectorDesc.hidden !== !descText) this.inspectorDesc.hidden = !descText;
    }
    const { yardCtrl, siloCtrl, facilityCtrl, launchpadCtrl, yardKey, siloKey, facilityKey, launchpadKey } =
      resolveStructureActions.call(
        this,
        selectedYard,
        inspectorRosterView,
        teamFaction,
        sim,
        playerTeam,
        finishedOwnBuildings
      );

    const activeYardCtrl = yardCtrl;
    const activeSiloCtrl = siloCtrl;
    const activeFacilityCtrl = facilityCtrl;
    const activeLaunchpadCtrl = launchpadCtrl;
    this._expActionHandlers.clear();
    for (const a of extras.actions) {
      if (typeof a.onClick === 'function') {
        this._expActionHandlers.set(a.id, a.onClick);
      }
    }
    const key =
      extras.badges.map((b) => b.id + ':' + b.label).join('|') +
      '#' +
      extras.actions.map((a) => a.id + ':' + a.label + ':' + String(Boolean(a.disabled))).join('|') +
      (uiState.mode === 'airlift' ? '#airlift#' : '#') +
      yardKey +
      '#' +
      siloKey +
      '#' +
      facilityKey +
      '#' +
      launchpadKey;
    const formatRequiresResources = (vtx: number, alloy: number): string =>
      t('uiHud.upgrade.requiresResources', { vtx, alloy }, `Requires $${vtx} VTX and ${alloy} Alloy`);
    const formatLaunchpadProgress = (ctrl: { stage: string; missionPhase: string; pct: number }): string => {
      if (ctrl.stage === 'building_rocket') {
        return t('uiHud.launchpad.buildingStack', { pct: ctrl.pct }, `BUILDING STARSHIP STACK · ${ctrl.pct}%`);
      }
      if (ctrl.stage === 'building_sat') {
        return t(
          'uiHud.launchpad.loadingSats',
          { count: LAUNCHPAD_CONFIG.satCount, pct: ctrl.pct },
          `LOADING ${LAUNCHPAD_CONFIG.satCount} STARSHIELD SATS · ${ctrl.pct}%`
        );
      }
      const phaseLabel =
        STARSHIP_PHASE_LABELS[ctrl.missionPhase] || t('uiHud.launchpad.starshipFlight', undefined, 'STARSHIP FLIGHT');
      return `${phaseLabel} · ${ctrl.pct}%`;
    };
    if (key !== this._lastExpKey) {
      this._lastExpKey = key;
      this._yardProgFillEl = null;
      this._yardProgLabelEl = null;
      this._launchpadProgFillEl = null;
      this._launchpadProgLabelEl = null;
      if (this._expBadgesEl) {
        this._expBadgesEl.replaceChildren();
        for (const b of extras.badges) {
          const sp = document.createElement('span');
          sp.className = `ch ${b.className || 'badge'}`;
          sp.textContent = b.label;
          if (b.title) sp.title = b.title;
          this._expBadgesEl.appendChild(sp);
        }
      }
      if (this._expActionsEl) {
        this._expActionsEl.replaceChildren();
        for (const a of extras.actions) {
          const bt = document.createElement('button');
          bt.type = 'button';
          bt.className = a.className || 'comic-btn cmd-btn';
          bt.dataset.actionId = a.id;
          if (a.keyHint) {
            const keySpan = document.createElement('span');
            keySpan.className = 'k cmd-key';
            keySpan.textContent = a.keyHint;
            const lblSpan = document.createElement('span');
            lblSpan.textContent = a.label;
            bt.append(keySpan, lblSpan);
          } else {
            bt.textContent = a.label;
          }
          bt.disabled = Boolean(a.disabled);
          bt.style.borderRadius = '0';
          if ((a as { accentCyan?: boolean }).accentCyan && !bt.disabled) {
            bt.style.background = '#2be8ff';
            bt.style.color = '#06121a';
            bt.style.borderColor = '#2be8ff';
          }
          if (a.title) bt.title = a.title;
          bt.addEventListener('click', () => this._expActionHandlers.get(a.id)?.(), listenerOptions(this));
          this._expActionsEl.appendChild(bt);
        }
        renderYardActions.call(this, activeYardCtrl, teamFaction, formatRequiresResources, sim, playerTeam);
        renderSiloAndFacilityActions.call(this, activeSiloCtrl, formatRequiresResources, activeFacilityCtrl);
        renderLaunchActions.call(this, activeLaunchpadCtrl, formatRequiresResources, formatLaunchpadProgress);
      }
    } else if (activeYardCtrl?.mode === 'upgrading' && this._yardProgFillEl && this._yardProgLabelEl) {
      this._yardProgLabelEl.textContent = t(
        'uiHud.upgrade.upgradingTier',
        { tier: activeYardCtrl.upgradingTier, pct: activeYardCtrl.pct },
        `UPGRADING T${activeYardCtrl.upgradingTier} · ${activeYardCtrl.pct}%`
      );
      this._yardProgFillEl.style.width = `${activeYardCtrl.pct}%`;
    } else if (activeSiloCtrl?.mode === 'upgrading' && this._yardProgFillEl && this._yardProgLabelEl) {
      this._yardProgLabelEl.textContent = t(
        'uiHud.upgrade.upgradingTier',
        { tier: 2, pct: activeSiloCtrl.pct },
        `UPGRADING T2 · ${activeSiloCtrl.pct}%`
      );
      this._yardProgFillEl.style.width = `${activeSiloCtrl.pct}%`;
    } else if (activeFacilityCtrl?.mode === 'upgrading' && this._yardProgFillEl && this._yardProgLabelEl) {
      this._yardProgLabelEl.textContent = t(
        'uiHud.upgrade.upgradingTier',
        { tier: activeFacilityCtrl.upgradingTier, pct: activeFacilityCtrl.pct },
        `UPGRADING T${activeFacilityCtrl.upgradingTier} · ${activeFacilityCtrl.pct}%`
      );
      this._yardProgFillEl.style.width = `${activeFacilityCtrl.pct}%`;
    } else if (
      activeLaunchpadCtrl &&
      (activeLaunchpadCtrl.stage === 'building_rocket' ||
        activeLaunchpadCtrl.stage === 'building_sat' ||
        activeLaunchpadCtrl.stage === 'launching') &&
      this._launchpadProgFillEl &&
      this._launchpadProgLabelEl
    ) {
      this._launchpadProgLabelEl.textContent = formatLaunchpadProgress(activeLaunchpadCtrl);
      this._launchpadProgFillEl.style.width = `${activeLaunchpadCtrl.pct}%`;
    }
    // Titles carry live amounts (the Advance Monolith shortfall) that the rebuild key leaves out.
    this._syncExpActionTitles(extras.actions);
  }
}

function updateInspectorOrders(
  this: HUDController,
  multi: boolean,
  sim: HudSimLike,
  entities: { [x: string]: any }[],
  isBuilding: boolean,
  primary: { [x: string]: any },
  isOwn: boolean,
  playerTeam: number,
  ownerFactionId: any,
  legend: import('../../game/sim/legends.js').Legend | undefined,
  actor: ReturnType<typeof campaignFieldIdentity>,
  hasEngineer: boolean,
  selectedUnits: { [x: string]: any }[],
  selectedBuildings: { [x: string]: any }[],
  uiState: Record<string, any>
) {
  if (this.inspectorSquadStrip && this.inspectorDesc && this.inspectorStats && this.inspectorBuffs) {
    const statsData = (
      multi
        ? getMultiSelectionSummary(sim as unknown as SimulationLike, entities as any, isBuilding)
        : getEntityInspectorData(sim as unknown as SimulationLike, primary as any)
    ) as ReturnType<typeof getEntityInspectorData> & { role?: string };
    if (!multi && statsData.role && isOwn && this.inspectorSub) {
      this._setText(
        'inspSub',
        this.inspectorSub,
        `${statsData.role.toUpperCase()} · ${this._formatEntityState(primary, isBuilding, true)}`
      );
    }
    const inspRosterView = getCampaignHudRosterView(
      sim as unknown as CampaignRosterSimLike,
      playerTeam,
      ownerFactionId
    );
    const safePrimaryDesc = !multi
      ? formatHudCampaignDesc(
          sim,
          isBuilding ? 'building' : 'unit',
          primary.type,
          statsData.description || '',
          ownerFactionId
        )
      : statsData.description;
    const fullDesc = legend
      ? legendAura(legend.faction) + ' · ' + reportText(LEGENDS[legend.faction].trait)
      : (actor?.description ?? (multi && hasEngineer ? sapperRepairDetails() : safePrimaryDesc));
    const statsKey =
      `${inspRosterView.key}|${fullDesc}|` +
      statsData.stats.map((s) => `${s.id}:${s.value}:${s.delta}:${s.state}`).join(',') +
      '|' +
      statsData.buffs.map((b) => `${b.kind}:${b.tone || ''}:${b.label}`).join(',');
    if (statsKey !== this._lastStatsKey) {
      this._lastStatsKey = statsKey;
      this._inspectorBaseDesc = fullDesc || '';
      if (fullDesc) {
        this.inspectorDesc.textContent = fullDesc;
        this.inspectorDesc.hidden = false;
      } else {
        this.inspectorDesc.textContent = '';
        this.inspectorDesc.hidden = true;
      }
      if (statsData.stats.length > 0) {
        this.inspectorStats.replaceChildren();
        for (const s of statsData.stats) {
          const cell = document.createElement('div');
          cell.className = `insp-stat${s.state === 'buff' ? ' is-buff' : s.state === 'debuff' ? ' is-debuff' : ''}`;
          if (s.title) cell.title = s.title;
          const lbl = document.createElement('span');
          lbl.className = 'insp-stat-lbl';
          lbl.textContent = s.label;
          const valRow = document.createElement('div');
          valRow.className = 'insp-stat-val-row';
          const val = document.createElement('span');
          val.className = 'insp-stat-val';
          val.textContent = s.value;
          valRow.appendChild(val);
          if (s.delta) {
            const dEl = document.createElement('span');
            dEl.className = `insp-stat-delta${s.state === 'debuff' ? ' is-debuff' : ' is-buff'}`;
            dEl.textContent = s.delta;
            valRow.appendChild(dEl);
          }
          cell.append(lbl, valRow);
          this.inspectorStats.appendChild(cell);
        }
        this.inspectorStats.hidden = false;
      } else {
        this.inspectorStats.replaceChildren();
        this.inspectorStats.hidden = true;
      }
      for (const cleanup of this._buffTooltipCleanups) {
        cleanup();
      }
      this._buffTooltipCleanups = [];
      if (statsData.buffs.length > 0) {
        this.inspectorBuffs.replaceChildren();
        for (const b of statsData.buffs) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `insp-buff-chip is-${b.kind || 'trait'}`;
          if (b.tone) chip.dataset.tone = b.tone;
          chip.dataset.label = b.label;
          chip.setAttribute('aria-label', b.title ? `${b.label} — ${b.title}` : b.label);
          const explicitIcon = getEntityBadgeIcon(b);
          if (explicitIcon) {
            chip.innerHTML = getBonusIconSvg(b.label, b.tone, b.kind, explicitIcon);
          } else {
            chip.innerHTML = getBonusIconSvg(b.label, b.tone, b.kind);
          }
          chip.dataset.tooltip = b.title || b.label;
          if (this.buildInfoCard) {
            const cleanup = attachFallbackTooltip(
              chip,
              this.buildInfoCard,
              (_trigger, popover) => {
                const tone = b.kind === 'debuff' ? 'crit' : b.kind === 'buff' ? 'buff' : 'info';
                this._renderSimpleTooltip(popover, b.label, b.title || '', tone);
              },
              { placement: 'top', gap: 8 }
            );
            this._buffTooltipCleanups.push(cleanup);
          }
          this.inspectorBuffs.appendChild(chip);
        }
        this.inspectorBuffs.hidden = false;
      } else {
        this.inspectorBuffs.replaceChildren();
        this.inspectorBuffs.hidden = true;
      }
    }
  }

  const hasUnits = isOwn && selectedUnits.length > 0;
  const hasStanceUnits = isOwn && selectedUnits.some((u) => acceptsStance(u.type));
  const hasMobileCombatUnits =
    isOwn && selectedUnits.some((u) => Boolean(UNITS[u.type]?.weapon) && !u.anchored && u.anchorTarget !== true);
  const hasHarv = isOwn && selectedUnits.some((u) => u.type === 'harvester');
  const hasMcv =
    isOwn && selectedUnits.some((u) => (u.type === 'mcv' || UNITS[u.type]?.isMcv) && !u.packedBuildingType);
  const unfinishedOwnBuildings =
    isOwn && isBuilding ? selectedBuildings.filter((b) => b.buildProgress !== undefined && b.buildProgress < 1.0) : [];
  const finishedOwnBuildings =
    isOwn && isBuilding ? selectedBuildings.filter((b) => b.buildProgress === undefined || b.buildProgress >= 1.0) : [];
  this._selectedUnfinishedIds = unfinishedOwnBuildings.map((b) => b.id);
  const hasProdBuilding = finishedOwnBuildings.some((b) => Boolean(BUILDINGS[b.type]?.trains));
  const hasOwnBuilding = finishedOwnBuildings.length > 0;
  const selectedYard = finishedOwnBuildings.find((b) => b.type === 'yard') || null;

  const firstCombatStance = selectedUnits.find((u) => acceptsStance(u.type))?.stance;

  this._setHidden('cmdAttackHidden', this.cmdAttackMove, !hasMobileCombatUnits);
  if (this.cmdPatrol) {
    this._setHidden('cmdPatrolHidden', this.cmdPatrol, !hasMobileCombatUnits);
    const patrolPressed = uiState.mode === 'patrol';
    if (this._domCache.cmdPatrolPressed !== patrolPressed) {
      this._domCache.cmdPatrolPressed = patrolPressed;
      this.cmdPatrol.setAttribute('aria-pressed', String(patrolPressed));
    }
  }
  if (this.cmdBasePatrol) {
    const patrol = sim.strategy?.ugvPatrol;
    const droids =
      isOwn && patrol && !sim.tacticalGauntlet?.active
        ? selectedUnits.filter((u) => u.team === playerTeam && isPatrolUgvType(u.type))
        : [];
    this._setHidden('cmdBasePatrolHidden', this.cmdBasePatrol, !droids.length);
    if (droids.length && patrol) {
      const on = droids.filter((u) => patrol.isEnabled(u.id)).length;
      const pressed = !on ? 'false' : on === droids.length ? 'true' : 'mixed';
      if (this.cmdBasePatrol.getAttribute('aria-pressed') !== pressed)
        this.cmdBasePatrol.setAttribute('aria-pressed', pressed);
    }
  }
  this._setHidden('cmdStopHidden', this.cmdStop, !hasUnits);
  const teamFaction = ownerFactionId;
  const inspectorRosterView = getCampaignHudRosterView(
    sim as unknown as CampaignRosterSimLike,
    playerTeam,
    teamFaction
  );
  if (this.cmdPackYard) {
    const canShowPackYard = Boolean(selectedYard && (inspectorRosterView.canPackYard || selectedYard.packing));
    this._setHidden('cmdPackHidden', this.cmdPackYard, !canShowPackYard);
    if (canShowPackYard && selectedYard) {
      const isPacking = Boolean(selectedYard.packing);
      const mcvShort = getDefShort(UNITS.mcv, teamFaction).toUpperCase();
      if (this._lastPackYardState !== isPacking || !this._cmdPackTextNode || this._lastPackTarget !== mcvShort) {
        this._lastPackYardState = isPacking;
        this._lastPackTarget = mcvShort;
        if (!this._cmdPackKeySpan || !this._cmdPackTextNode) {
          this.cmdPackYard.replaceChildren();
          const k = document.createElement('span');
          k.className = 'k cmd-key';
          k.textContent = formatKeyCodeLabel(this._keybinds.packDeploy);
          const textNode = document.createElement('span');
          this.cmdPackYard.append(k, textNode);
          this._cmdPackKeySpan = k;
          this._cmdPackTextNode = textNode;
        } else {
          this._cmdPackKeySpan.textContent = formatKeyCodeLabel(this._keybinds.packDeploy);
        }
        setToggleLabel(
          this._cmdPackTextNode,
          isPacking,
          t('uiHud.cmd.cancelPack', undefined, 'CANCEL PACK'),
          t('uiHud.cmd.packTo', { target: mcvShort }, `PACK TO ${mcvShort}`)
        );
      }
    }
  }
  if (this.cmdDeployMcv) {
    this._setHidden('cmdDeployHidden', this.cmdDeployMcv, !hasMcv);
    if (hasMcv) {
      const yardShort = getDefShort(BUILDINGS.yard, teamFaction).toUpperCase();
      const deployText = ` ${t('uiHud.cmd.deployTarget', { target: yardShort }, `DEPLOY ${yardShort}`)}`;
      if (this._cmdDeployText !== deployText) {
        this._cmdDeployText = deployText;
        const k = document.createElement('span');
        k.className = 'k cmd-key';
        k.textContent = formatKeyCodeLabel(this._keybinds.packDeploy);
        this.cmdDeployMcv.replaceChildren(k, document.createTextNode(deployText));
      }
    }
  }
  if (this.stanceGroup) {
    this._setHidden('stanceGroupHidden', this.stanceGroup, !hasStanceUnits);
    if (hasStanceUnits) {
      const activeStance = this._normalizeStance(firstCombatStance ?? primary.stance);
      if (this._domCache.activeStance !== activeStance) {
        this._domCache.activeStance = activeStance;
        for (const btn of this.stanceBtns) {
          btn.setAttribute('aria-pressed', String(btn.dataset.stance === activeStance));
        }
      }
    }
  }
  this._setHidden('cmdReturnHidden', this.cmdReturn, !hasHarv);
  this._setHidden('cmdRallyHidden', this.cmdRally, !hasProdBuilding);
  if (this.cmdRepair) {
    const action = hasOwnBuilding
      ? repairControl(
          sim as unknown as Parameters<typeof repairControl>[0],
          playerTeam,
          finishedOwnBuildings as unknown as Parameters<typeof repairControl>[2],
          ownerFactionId
        )
      : null;
    this._setHidden('cmdRepairHidden', this.cmdRepair, !action);
    if (action) {
      if (this._domCache.cmdRepairText !== action.label) reserveButtonLabels(this.cmdRepair, ...action.labels);
      this._setText('cmdRepairText', this.cmdRepair, action.label);
      if (this.cmdRepair.disabled !== action.disabled) this.cmdRepair.disabled = action.disabled;
      if (this.cmdRepair.title !== action.title) this.cmdRepair.title = action.title;
      if (this._domCache.cmdRepairPressed !== action.pressed) {
        this._domCache.cmdRepairPressed = action.pressed;
        if (action.pressed === null) this.cmdRepair.removeAttribute('aria-pressed');
        else this.cmdRepair.setAttribute('aria-pressed', String(action.pressed));
      }
    }
  }
  if (this.cmdSell) {
    const sellable = finishedOwnBuildings.some((b) => b.type !== 'yard');
    this._setHidden('cmdSellHidden', this.cmdSell, !sellable);
  }
  if (this.cmdPowerToggle) {
    this._setHidden('cmdPowerHidden', this.cmdPowerToggle, !hasOwnBuilding);
    if (hasOwnBuilding) {
      const isOff = Boolean(primary.powerDisabled || primary.poweredOff);
      if (this._lastPowerToggleOff !== isOff || !this._cmdPowerTextSpan) {
        this._lastPowerToggleOff = isOff;
        if (!this._cmdPowerLedSpan || !this._cmdPowerTextSpan) {
          this.cmdPowerToggle.replaceChildren();
          const led = document.createElement('span');
          led.className = 'power-led';
          led.setAttribute('aria-hidden', 'true');
          const lbl = document.createElement('span');
          this.cmdPowerToggle.append(led, lbl);
          this._cmdPowerLedSpan = led;
          this._cmdPowerTextSpan = lbl;
        }
        setToggleLabel(
          this._cmdPowerTextSpan,
          isOff,
          t('uiHud.cmd.powerOff', undefined, 'POWER: OFF'),
          t('uiHud.cmd.powerOn', undefined, 'POWER: ON')
        );
        this.cmdPowerToggle.classList.toggle('power-off', isOff);
        this.cmdPowerToggle.setAttribute('aria-pressed', String(isOff));
      }
    }
  }
  this._setHidden('cmdCancelHidden', this.cmdCancelConstruction, unfinishedOwnBuildings.length === 0);
  return { teamFaction, finishedOwnBuildings, selectedYard, inspectorRosterView };
}

function updateInspectorVitals(
  this: HUDController,
  isObserver: boolean,
  ownerColorHex: string,
  isOwn: boolean,
  isEnemy: boolean,
  isGhostBuilding: boolean,
  entities: { [x: string]: any }[],
  def: HudEntityDef | undefined,
  isBuilding: boolean,
  multi: boolean,
  primary: { [x: string]: any },
  playerTeam: number,
  uiState: Record<string, any>,
  sim: HudSimLike,
  ownerTeam: Record<string, any> | undefined,
  selectedUnits: { [x: string]: any }[]
) {
  const subBorderColor = isObserver ? ownerColorHex : isOwn ? '' : isEnemy ? ownerColorHex : '#3ef7ff';
  if (this.inspectorSub && this._domCache.inspSubColor !== subBorderColor) {
    this._domCache.inspSubColor = subBorderColor;
    this.inspectorSub.style.color = subBorderColor;
  }
  if (this.inspectorCard && this._domCache.inspCardBorder !== subBorderColor) {
    this._domCache.inspCardBorder = subBorderColor;
    this.inspectorCard.style.borderColor = subBorderColor;
  }

  let totalHp = 0;
  let totalMaxHp = 0;
  let totalKills = 0;
  let maxVetRank = 0;
  let anyRad = false;
  let anyCorrosion = false;
  let anyEmp = false;
  let anyLowPower = false;

  if (!isGhostBuilding) {
    for (const e of entities) {
      totalHp += Math.max(0, e.hp || 0);
      totalMaxHp += Math.max(1, e.maxHp || def?.hp || 100);
      totalKills += e.kills || 0;
      const rank = this._getUnitVetRank(e, isBuilding);
      if (rank > maxVetRank) maxVetRank = rank;
      if (e.takingRad || e.takingRadDamage || e.radExposure > 0 || e.irradiated) anyRad = true;
      if (e.corroding || (e.corrosion ?? 0) > 0) anyCorrosion = true;
      if ((e.empTimer ?? 0) > 0.05) anyEmp = true;
      if (e.lowPower || e.powered === false || e.powerDisabled || e.poweredOff) anyLowPower = true;
    }
  }

  if (this.inspectorEmblemCount) {
    this._setHidden('inspCountHidden', this.inspectorEmblemCount, !multi);
    if (multi) this._setText('inspCountText', this.inspectorEmblemCount, `×${entities.length}`);
  }

  if (isGhostBuilding) {
    this._setHidden('inspHpRowHidden', this.inspectorHpRow, true);
  } else {
    const hpRatio = clamp(totalHp / Math.max(1, totalMaxHp), 0, 1);
    if (this.inspectorHpFill) {
      this._setStyleWidth('inspHpW', this.inspectorHpFill, `${(hpRatio * 100).toFixed(1)}%`);
      this._setClass(
        'inspHpCls',
        this.inspectorHpFill,
        'bar-fill hp-fill' + (hpRatio < 0.3 ? ' crit pulse' : hpRatio < 0.6 ? ' warn' : '')
      );
    }
    this._setText('inspHpText', this.inspectorHpText, `${Math.ceil(totalHp)} / ${Math.ceil(totalMaxHp)}`);
  }

  // Harvester & Salvager Cargo Bar
  const harv = !multi && !isBuilding && primary.type === 'harvester' ? primary : null;
  const salv =
    !multi && !isBuilding && (primary.type === 'salvager' || UNITS[primary.type]?.isSalvager) ? primary : null;
  if (isOwn && !multi && primary.type === 'dropship') {
    const seats = primary.passengerCount ?? 0;
    this._setHidden('inspCargoHidden', this.inspectorCargoRow, false);
    this._setText('inspCargoLabel', this.inspectorCargoLabel, t('uiHud.airlift.seats', undefined, 'SEATS'));
    this._setStyleWidth('inspCargoW', this.inspectorCargoFill, `${(100 * seats) / DROPSHIP_CAPACITY}%`);
    this._setClass('inspCargoCls', this.inspectorCargoFill, 'bar-fill cargo-fill voltaic');
    this._setText('inspCargoText', this.inspectorCargoText, `${seats} / ${DROPSHIP_CAPACITY}`);
  } else if (harv) {
    const cap = Math.max(1, harv.cargoCapacity || def?.cargoCapacity || 35);
    const cargo = Math.max(0, harv.cargo || 0);
    const voltaic =
      harv.cargoVariant === 2 ||
      (harv.cargoVoltaic || 0) > (harv.cargoViridian || 0) ||
      harv.dominantVariant === 'voltaic';
    this._setHidden('inspCargoHidden', this.inspectorCargoRow, false);
    this._setText('inspCargoLabel', this.inspectorCargoLabel, t('uiHud.resource.vitrix', undefined, 'VITRIX'));
    this._setStyleWidth('inspCargoW', this.inspectorCargoFill, `${clamp((cargo / cap) * 100, 0, 100).toFixed(1)}%`);
    this._setClass(
      'inspCargoCls',
      this.inspectorCargoFill,
      voltaic ? 'bar-fill cargo-fill voltaic' : 'bar-fill cargo-fill'
    );
    this._setText('inspCargoText', this.inspectorCargoText, `${Math.floor(cargo)} / ${cap}`);
  } else if (salv) {
    const cap = Math.max(1, salv.cargoCapacity || def?.cargoCapacity || 32);
    const cargo = Math.max(0, salv.cargo || 0);
    this._setHidden('inspCargoHidden', this.inspectorCargoRow, false);
    this._setText('inspCargoLabel', this.inspectorCargoLabel, t('uiHud.resource.alloy', undefined, 'ALLOY'));
    this._setStyleWidth('inspCargoW', this.inspectorCargoFill, `${clamp((cargo / cap) * 100, 0, 100).toFixed(1)}%`);
    this._setClass('inspCargoCls', this.inspectorCargoFill, 'bar-fill cargo-fill alloy');
    this._setText('inspCargoText', this.inspectorCargoText, `${Math.floor(cargo)} / ${cap}`);
  } else {
    this._setHidden('inspCargoHidden', this.inspectorCargoRow, true);
  }

  // Individual heavy drone states are private to the owner and full-vision observers.
  this.logisticsBays?.sync(
    !multi && primary.type === 'logistics' && (primary.team === playerTeam || playerTeam < 0 || uiState.ignoreFog)
      ? (primary as UnitState)
      : null,
    sim.repairDrones ?? [],
    ownerTeam?.faction || this._activeFaction
  );

  // Drone Reserve Bar (Drone Carrier `swarmer`, Drone Hive `hive`, & Repair Depot `repairbay`)
  if (this.inspectorDroneRow) {
    const droneEnt =
      !isGhostBuilding &&
      !multi &&
      (primary.type === 'swarmer' || primary.type === 'hive' || primary.type === 'repairbay')
        ? primary
        : null;
    if (droneEnt && (droneEnt.droneMax || def?.droneMax)) {
      const dMax = Math.max(
        1,
        Math.round(
          droneEnt.droneMax ??
            def?.droneMax ??
            (primary.type === 'swarmer' ? 120 : primary.type === 'repairbay' ? 6 : 80)
        )
      );
      const dRes = clamp(Math.floor(droneEnt.droneReserve ?? dMax), 0, dMax);
      const dDep = Math.max(0, Math.round(droneEnt.droneDeployed ?? 0));
      const regen =
        droneEnt.droneRegenRate ??
        def?.droneRegenRate ??
        (primary.type === 'swarmer' ? 4.5 : primary.type === 'repairbay' ? 0.14 : 3.5);
      const ratio = clamp(dRes / dMax, 0, 1);
      this._setHidden('inspDroneHidden', this.inspectorDroneRow, false);
      if (this.inspectorDroneFill) {
        this._setStyleWidth('inspDroneW', this.inspectorDroneFill, `${(ratio * 100).toFixed(1)}%`);
        const droneBg =
          ratio < 0.2
            ? 'linear-gradient(90deg,#e25236,#ff8b4a)'
            : primary.type === 'repairbay'
              ? 'linear-gradient(90deg,#39d872,#8bff54)'
              : 'linear-gradient(90deg,#1eb8e6,#54f7ff)';
        if (this._domCache.inspDroneBg !== droneBg) {
          this._domCache.inspDroneBg = droneBg;
          this.inspectorDroneFill.style.background = droneBg;
        }
      }
      const extra =
        dDep > 0
          ? t('uiHud.inspector.dronesOut', { count: dDep }, ` · ${dDep} OUT`)
          : dRes < dMax
            ? ` +${regen.toFixed(2)}/s`
            : '';
      this._setText('inspDroneText', this.inspectorDroneText, `${dRes}/${dMax}${extra}`);
    } else {
      this._setHidden('inspDroneHidden', this.inspectorDroneRow, true);
    }
  }

  const ownerFactionId = ownerTeam?.faction || this._activeFaction || 'ironbloom';
  if (this.inspectorVet) {
    this._setHidden('inspVetHidden', this.inspectorVet, maxVetRank <= 0);
    if (maxVetRank > 0) {
      const rankTitle = getVetRankName(maxVetRank, ownerFactionId).toUpperCase();
      this._setText('inspVetText', this.inspectorVet, maxVetRank >= 2 ? `★★ ${rankTitle}` : `★ ${rankTitle}`);
      const isElite = maxVetRank >= 2;
      if (this._domCache.inspVetElite !== isElite) {
        this._domCache.inspVetElite = isElite;
        this.inspectorVet.classList.toggle('elite', isElite);
      }
    }
  }

  if (this.inspectorKills) {
    this._setHidden('inspKillsHidden', this.inspectorKills, totalKills <= 0);
    if (totalKills > 0) {
      this._setText(
        'inspKillsText',
        this.inspectorKills,
        t('uiHud.inspector.kills', { count: totalKills }, `KILLS ${totalKills}`)
      );
    }
  }
  if (this.inspectorRad) {
    this._setHidden('inspRadHidden', this.inspectorRad, !(anyRad || anyCorrosion));
    if (anyRad && anyCorrosion) {
      this._setText('inspRadText', this.inspectorRad, t('uiHud.inspector.radCorrosion', undefined, 'RAD / CORROSION'));
    } else if (anyCorrosion) {
      this._setText('inspRadText', this.inspectorRad, t('uiHud.inspector.corrosion', undefined, 'CORROSION'));
    } else if (anyRad) {
      this._setText('inspRadText', this.inspectorRad, t('uiHud.inspector.radHazard', undefined, 'RAD HAZARD'));
    }
  }
  this._setHidden('inspEmpHidden', this.inspectorEmp, !anyEmp);
  this._setHidden('inspPowerHidden', this.inspectorPower, !anyLowPower);

  const hasEngineer = !isBuilding && selectedUnits.some((u) => u.type === 'engineer' || UNITS[u.type]?.isEngineer);
  if (this.inspectorHint) {
    if (this._domCache.inspHintBrief !== false) {
      this._domCache.inspHintBrief = false;
      this.inspectorHint.classList.remove('is-map-brief');
    }
    if (this.readOnlyMode && isBuilding && !multi) {
      const trainsCat =
        def?.trains || (primary.type === 'yard' ? 'building' : primary.type === 'techlab' ? 'research' : '');
      const qItem = trainsCat ? ownerTeam?.queues?.[trainsCat]?.[0] : null;
      if (qItem) {
        const pct = Math.min(100, Math.round(((qItem.progress || 0) / Math.max(0.1, qItem.buildTime || 1)) * 100));
        const qType = String(qItem.type || '');
        const qDef =
          (Object.hasOwn(UNITS, qType) && UNITS[qType]) ||
          (Object.hasOwn(BUILDINGS, qType) && BUILDINGS[qType]) ||
          (Object.hasOwn(RESEARCH, qType) && RESEARCH[qType]) ||
          null;
        const qName = qDef ? getDefName(qDef, ownerFactionId) : qType;
        this._setText(
          'inspHintText',
          this.inspectorHint,
          t(
            'uiHud.inspector.activeQueue',
            { name: qName.toUpperCase(), pct },
            `ACTIVE QUEUE: ${qName.toUpperCase()} (${pct}%)`
          )
        );
        this._setHidden('inspHintHidden', this.inspectorHint, false);
      } else {
        this._setText('inspHintText', this.inspectorHint, '');
        this._setHidden('inspHintHidden', this.inspectorHint, true);
      }
    } else {
      this._setText('inspHintText', this.inspectorHint, '');
      this._setHidden('inspHintHidden', this.inspectorHint, true);
    }
  }

  // Multi-select squad chip summary (cached by summary key so DOM isn't rebuilt at 60 FPS)
  if (multi && this.inspectorSquadStrip) {
    const counts = new Map<string, number>();
    for (const e of entities) {
      counts.set(e.type, (counts.get(e.type) || 0) + 1);
    }
    let squadKey = '';
    for (const [type, cnt] of counts) {
      squadKey += `${type}:${cnt}|`;
    }
    this._setHidden('inspSquadHidden', this.inspectorSquadStrip, false);
    if (squadKey !== this._lastSquadKey) {
      this._lastSquadKey = squadKey;
      this.inspectorSquadStrip.replaceChildren();
      for (const [type, cnt] of counts) {
        const chip = document.createElement('span');
        chip.className = 'squad-chip';
        const short = (getDefShort(UNITS[type] || BUILDINGS[type], ownerTeam?.faction) || type).toUpperCase();
        chip.textContent = `${cnt}× ${short}`;
        this.inspectorSquadStrip.appendChild(chip);
      }
    }
  } else {
    this._setHidden('inspSquadHidden', this.inspectorSquadStrip, true);
    this._lastSquadKey = '';
  }
  return { ownerFactionId, hasEngineer };
}

export interface FactionInspectorAction {
  id: string;
  label: string;
  keyHint: string | null;
  className: string;
  tone: string;
  title: string;
  disabled: boolean;
  accentCyan?: boolean;
  onClick: () => void;
}

export function buildFactionInspectorActions(
  this: HUDController,
  sim: HudSimLike,
  uiState: Record<string, any>,
  playerTeam: number,
  factionId: string,
  ownUnits: any[],
  finishedOwnBuildings: any[]
): FactionInspectorAction[] {
  const actions: FactionInspectorAction[] = [];
  if (this.readOnlyMode || playerTeam < 0) return actions;

  const flagship = ownUnits.length === 1 ? ownUnits[0] : null;
  if (flagship?.type === 'leviathan' && flagship.team === playerTeam && flagship.hp > 0 && flagship.hasRelicId) {
    const unitId = flagship.id;
    const enabled = canDecommissionLeviathan(sim, playerTeam, unitId);
    actions.push({
      id: 'decommission',
      label: t('uiHud.support.decommission', undefined, 'DECOMMISSION'),
      keyHint: null,
      className: 'comic-btn cmd-btn cmd-danger',
      tone: 'amber',
      title: enabled
        ? t(
            'uiHud.support.decommissionTip',
            undefined,
            'Retire the vehicle without a refund and return its Core to a nearby vault.'
          )
        : t('uiHud.support.vaultRequired', undefined, 'Requires a nearby vault with a free socket.'),
      disabled: !enabled,
      onClick: () => {
        if (this.readOnlyMode || !enabled || !canDecommissionLeviathan(sim, playerTeam, unitId)) return;
        if (this.cb.onDispatchCommand?.('decommissionLeviathan', { unitId })) this.cb.onUiClick?.();
      },
    });
  }

  const ships = ownUnits.filter((u) => u.type === 'dropship' && u.team === playerTeam && u.hp > 0);
  if (ships.length) {
    actions.push(
      ...airliftActions(
        ships,
        ownUnits,
        (sim.units ?? []) as UnitState[],
        uiState.mode === 'airlift',
        (active) => {
          uiState.mode = active ? 'airlift' : 'normal';
        },
        (cmd, payload) => this._dispatchFactionAction(sim, playerTeam, cmd, payload)
      )
    );
  }

  // 1. Ironbloom [G] ANCHOR / UNANCHOR for selected siege units
  if (factionId === 'ironbloom' && ownUnits.length > 0) {
    const siegeUnits = ownUnits.filter((u) => u && u.type === 'siege' && u.hp > 0);
    if (siegeUnits.length > 0) {
      const anyAnchored = siegeUnits.some((u) => Boolean(u.anchored || u.anchorTarget === true));
      const unitIds = siegeUnits.map((u) => u.id);
      const anchorKey = formatKeyCodeLabel(this._keybinds?.siegeAnchor || DEFAULT_KEYBINDS.siegeAnchor);
      actions.push({
        id: 'faction-toggle-anchor',
        label: anyAnchored
          ? t('uiHud.factionAction.unanchor', undefined, 'UNANCHOR')
          : t('uiHud.factionAction.anchor', undefined, 'ANCHOR'),
        keyHint: anchorKey,
        className: 'comic-btn cmd-btn faction-action-btn',
        tone: 'cyan',
        title: anyAnchored
          ? t('uiHud.factionAction.unanchorTooltip', undefined, 'Unanchor siege battery')
          : t('uiHud.factionAction.anchorTooltip', undefined, 'Anchor siege battery (+35% range, slag shells)'),
        disabled: false,
        accentCyan: anyAnchored,
        onClick: () => this._dispatchFactionAction(sim, playerTeam, 'toggleAnchor', { unitIds }),
      });
    }
  }

  // 2. Chitin [M] MORPH buttons for selected droid (-> purge) and tank (-> siege / railgun)
  const rosterPolicy = getCampaignChapterRosterForTeam(sim as unknown as CampaignRosterSimLike, playerTeam);
  if (factionId === 'chitin' && ownUnits.length > 0) {
    const teamObj = sim.teams?.[playerTeam] || {};
    const credits = Number(teamObj.credits ?? 0);
    const alloy = Number(teamObj.alloy ?? 0);
    const effCost = (base: number): number =>
      typeof (sim as Record<string, any>).getEffectiveCost === 'function'
        ? (sim as Record<string, any>).getEffectiveCost(playerTeam, base, 'unit')
        : base;
    const canAffordMorph = (fromType: string, toType: string): { ok: boolean; dVtx: number; dAly: number } => {
      const fromDef = resolveUnitDef(fromType, 'chitin') || UNITS[fromType];
      const toDef = resolveUnitDef(toType, 'chitin') || UNITS[toType];
      const dVtx = Math.max(0, effCost(toDef?.cost ?? 0) - effCost(fromDef?.cost ?? 0));
      const dAly = Math.max(0, effCost(toDef?.alloyCost ?? 0) - effCost(fromDef?.alloyCost ?? 0));
      return { ok: credits >= dVtx && alloy >= dAly, dVtx, dAly };
    };
    const hasTech = Boolean(
      (sim.buildings || []).some(
        (b: any) =>
          b &&
          b.team === playerTeam &&
          b.type === 'tech' &&
          b.hp > 0 &&
          (b.buildProgress === undefined || b.buildProgress >= 1)
      )
    );
    const techName = getDefName(BUILDINGS.tech, 'chitin');
    const morphKey = formatKeyCodeLabel(this._keybinds?.morph || DEFAULT_KEYBINDS.morph);
    const morphTitle = (name: string, cost: string) =>
      rosterPolicy && !hasTech
        ? t('uiHud.prereq.requires', { name: techName }, `Requires ${techName}`)
        : t('uiHud.factionAction.morphTooltip', { name, cost }, `Morph into ${name} (${cost})`);

    const morphDroids = ownUnits.filter((u) => u && u.type === 'droid' && u.hp > 0 && !(u.morphProgress > 0));
    if (morphDroids.length > 0 && isChitinMorphEarned(rosterPolicy, 'droid', 'purge')) {
      const { ok, dVtx, dAly } = canAffordMorph('droid', 'purge');
      const ready = rosterPolicy ? ok && hasTech : ok;
      const unitIds = morphDroids.map((u) => u.id);
      const purgeShort = getDefShort(UNITS.purge, 'chitin').toUpperCase();
      const purgeName = getDefName(UNITS.purge, 'chitin');
      const purgeCostStr = dAly > 0 ? `$${dVtx} · ${dAly} ALY` : `$${dVtx}`;
      actions.push({
        id: 'faction-morph-purge',
        label: t('uiHud.factionAction.morphLabel', { target: purgeShort }, `MORPH ${purgeShort}`),
        keyHint: morphKey,
        className: 'comic-btn cmd-btn faction-action-btn',
        tone: 'cyan',
        title: morphTitle(purgeName, purgeCostStr),
        disabled: !ready,
        accentCyan: ready,
        onClick: () => this._dispatchFactionAction(sim, playerTeam, 'morphUnit', { unitIds, morphType: 'purge' }),
      });
    }

    const morphTanks = ownUnits.filter((u) => u && u.type === 'tank' && u.hp > 0 && !(u.morphProgress > 0));
    if (morphTanks.length > 0) {
      const unitIds = morphTanks.map((u) => u.id);
      const siegeEarned = isChitinMorphEarned(rosterPolicy, 'tank', 'siege');
      const railEarned = isChitinMorphEarned(rosterPolicy, 'tank', 'railgun') && (Boolean(rosterPolicy) || hasTech);
      if (siegeEarned) {
        const siegeCost = canAffordMorph('tank', 'siege');
        const siegeReady = rosterPolicy ? siegeCost.ok && hasTech : siegeCost.ok;
        const siegeShort = getDefShort(UNITS.siege, 'chitin').toUpperCase();
        const siegeName = getDefName(UNITS.siege, 'chitin');
        const siegeCostStr = siegeCost.dAly > 0 ? `$${siegeCost.dVtx} · ${siegeCost.dAly} ALY` : `$${siegeCost.dVtx}`;
        actions.push({
          id: 'faction-morph-siege',
          label: t('uiHud.factionAction.morphLabel', { target: siegeShort }, `MORPH ${siegeShort}`),
          keyHint: railEarned ? null : morphKey,
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title: morphTitle(siegeName, siegeCostStr),
          disabled: !siegeReady,
          accentCyan: siegeReady && !railEarned,
          onClick: () => this._dispatchFactionAction(sim, playerTeam, 'morphUnit', { unitIds, morphType: 'siege' }),
        });
      }
      if (railEarned) {
        const railCost = canAffordMorph('tank', 'railgun');
        const railReady = rosterPolicy ? railCost.ok && hasTech : railCost.ok;
        const railShort = getDefShort(UNITS.railgun, 'chitin').toUpperCase();
        const railName = getDefName(UNITS.railgun, 'chitin');
        const railCostStr = railCost.dAly > 0 ? `$${railCost.dVtx} · ${railCost.dAly} ALY` : `$${railCost.dVtx}`;
        actions.push({
          id: 'faction-morph-railgun',
          label: t('uiHud.factionAction.morphLabel', { target: railShort }, `MORPH ${railShort}`),
          keyHint: morphKey,
          className: 'comic-btn cmd-btn faction-action-btn',
          tone: 'cyan',
          title: morphTitle(railName, railCostStr),
          disabled: !railReady,
          accentCyan: railReady,
          onClick: () => this._dispatchFactionAction(sim, playerTeam, 'morphUnit', { unitIds, morphType: 'railgun' }),
        });
      }
    }
  }
  appendRustbornActions.call(
    this,
    factionId,
    finishedOwnBuildings,
    rosterPolicy,
    actions,
    sim,
    playerTeam,
    ownUnits,
    uiState
  );

  return actions;
}

function appendRustbornActions(
  this: HUDController,
  factionId: string,
  finishedOwnBuildings: any[],
  rosterPolicy: import('../../game/campaign/chapterRoster.js').CampaignChapterRosterPolicy | null,
  actions: FactionInspectorAction[],
  sim: HudSimLike,
  playerTeam: number,
  ownUnits: any[],
  uiState: Record<string, any>
): void {
  // 3. Rustborn [U] PACK RIG (factory/droidbay), [U] DEPLOY (packed trailer), and HARPOON (towrig)
  if (factionId === 'rustborn') {
    const packable = finishedOwnBuildings.find(
      (b) =>
        b &&
        (b.type === 'factory' || b.type === 'droidbay') &&
        !b.packing &&
        (!rosterPolicy || rosterPolicy.packableFacilities.has(b.type as RustbornPackableFacilityType))
    );
    if (packable) {
      const bId = packable.id;
      const packName = getDefName(BUILDINGS[packable.type], 'rustborn');
      actions.push({
        id: 'faction-pack-facility',
        label: t('uiHud.factionAction.packRig', undefined, 'PACK RIG'),
        keyHint: formatKeyCodeLabel(this._keybinds?.packFacility || DEFAULT_KEYBINDS.packFacility),
        className: 'comic-btn cmd-btn faction-action-btn',
        tone: 'cyan',
        title: t('uiHud.factionAction.packRigTooltip', { name: packName }, `Pack ${packName} into a convoy trailer`),
        disabled: false,
        accentCyan: true,
        onClick: () => this._dispatchFactionAction(sim, playerTeam, 'packFacility', { buildingId: bId }),
      });
    }

    const packedTrailer = ownUnits.find(
      (u) => u && u.hp > 0 && (u.packedBuildingType === 'factory' || u.packedBuildingType === 'droidbay')
    );
    if (packedTrailer) {
      const uId = packedTrailer.id;
      const bDef = BUILDINGS[packedTrailer.packedBuildingType];
      const deployName = bDef ? getDefName(bDef, 'rustborn') : packedTrailer.packedBuildingType;
      actions.push({
        id: 'faction-deploy-trailer',
        label: t('uiHud.factionAction.deploy', undefined, 'DEPLOY'),
        keyHint: formatKeyCodeLabel(this._keybinds?.packFacility || DEFAULT_KEYBINDS.packFacility),
        className: 'comic-btn cmd-btn faction-action-btn',
        tone: 'cyan',
        title: t('uiHud.factionAction.deployTooltip', { name: deployName }, `Deploy ${deployName}`),
        disabled: false,
        accentCyan: true,
        onClick: () => this._dispatchFactionAction(sim, playerTeam, 'deployTrailer', { unitId: uId, unitIds: [uId] }),
      });
    }

    const towRigs = ownUnits.filter((u) => u && u.type === 'towrig' && u.hp > 0);
    if (towRigs.length > 0) {
      let minCd = Infinity;
      let readyRig: any = null;
      for (const r of towRigs) {
        const cd = Math.max(0, Number(r.harpoonCooldown ?? 0));
        if (cd < minCd) minCd = cd;
        if (cd <= 0.05 && !readyRig) readyRig = r;
      }
      const ready = Boolean(readyRig);
      const unitIds = towRigs.map((r) => r.id);
      const isHarpoonMode = uiState.mode === 'harpoon';
      actions.push({
        id: 'faction-harpoon-target',
        label: isHarpoonMode
          ? t('uiHud.factionAction.harpoonTarget', undefined, 'HARPOON TARGET')
          : ready
            ? t('uiHud.factionAction.harpoon', undefined, 'HARPOON')
            : t('uiHud.factionAction.harpoonCooldown', { sec: Math.ceil(minCd) }, `HARPOON ${Math.ceil(minCd)}s`),
        keyHint: null,
        className: 'comic-btn cmd-btn faction-action-btn',
        tone: 'cyan',
        title: t(
          'uiHud.factionAction.harpoonTooltip',
          undefined,
          'Snare an enemy vehicle with the Magnetic Harpoon (−60% speed, 7.5u range)'
        ),
        disabled: !ready,
        accentCyan: ready && isHarpoonMode,
        onClick: () => {
          if (!readyRig) return;
          const isEnemy = (t: number): boolean =>
            typeof sim.isEnemyTeam === 'function' ? sim.isEnemyTeam(playerTeam, t) : t !== playerTeam;
          let bestTarget: any = null;
          let bestDist = 7.5;
          for (const cand of sim.units || []) {
            if (!cand || cand.hp <= 0 || cand.flying || !isEnemy(cand.team)) continue;
            const uDef = UNITS[cand.type];
            if (cand.category !== 'vehicle' && uDef?.category !== 'vehicle') continue;
            const d = Math.hypot((cand.x ?? 0) - (readyRig.x ?? 0), (cand.z ?? 0) - (readyRig.z ?? 0));
            if (d <= bestDist) {
              bestDist = d;
              bestTarget = cand;
            }
          }
          if (bestTarget) {
            uiState.mode = 'normal';
            this._dispatchFactionAction(sim, playerTeam, 'harpoonTarget', { unitIds, targetId: bestTarget.id });
          } else {
            uiState.mode = isHarpoonMode ? 'normal' : 'harpoon';
            this.cb.onUiClick?.();
          }
        },
      });
    }
  }
}

export function renderMapObjectInspector(this: HUDController, sim: HudSimLike, uiState: Record<string, any>): void {
  const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
  const isObserver = this.readOnlyMode || playerTeam < 0;
  const info = siteReadout(sim as unknown as SimulationLike, uiState.selectedMapObject, playerTeam, isObserver);
  if (!info) {
    uiState.selectedMapObject = null;
    this._lastMapObjKey = '';
    this._setHidden('inspCardHidden', this.inspectorCard, true);
    this._lastInspectorKey = '';
    this._lastSquadKey = '';
    this._lastExpKey = '';
    return;
  }

  const accent = info.accentColor || '#f5c438';
  const emblemKey = `mapobj:${info.emblemKey || info.kind}`;
  const pct = clamp(Number(info.barRatio ?? 1) * 100, 0, 100);
  const mapObjKey = `${info.id}|${info.canEject}|${emblemKey}|${info.title || ''}|${info.subtitle || ''}|${accent}|${info.barLabel || ''}|${info.barText || ''}|${info.barClass || ''}|${pct.toFixed(1)}|${(info.badges || []).join(',')}|${info.ringBadge || ''}|${info.benefit || ''}|${info.howToUse || ''}`;
  if (this._lastMapObjKey === mapObjKey) return;
  this._lastMapObjKey = mapObjKey;

  if (this.inspectorCard) {
    this._setHidden('inspCardHidden', this.inspectorCard, false);
    if (this._domCache.inspMapObjCls !== true) {
      this._domCache.inspMapObjCls = true;
      this.inspectorCard.classList.add('is-map-object');
    }
  }
  this._lastSquadKey = '';
  this._lastExpKey = '';

  if (this._lastInspectorKey !== emblemKey && this.inspectorEmblem) {
    this._lastInspectorKey = emblemKey;
    this.inspectorEmblem.innerHTML =
      (info.emblemKey && MAP_OBJECT_EMBLEMS[info.emblemKey]) ||
      MAP_OBJECT_EMBLEMS[info.kind] ||
      EMBLEM_SVGS.squad ||
      '';
  }
  if (this.inspectorEmblem) {
    this._domCache.inspEmblemBorder = accent;
    this.inspectorEmblem.style.borderColor = accent;
    this.inspectorEmblem.style.color = accent;
  }

  this._setText('inspName', this.inspectorName, info.title || t('uiHud.inspector.mapObject', undefined, 'MAP OBJECT'));
  this._setText(
    'inspSub',
    this.inspectorSub,
    info.subtitle || t('uiHud.inspector.interactable', undefined, 'INTERACTABLE')
  );
  if (this.inspectorSub) {
    this._domCache.inspSubColor = accent;
    this.inspectorSub.style.color = accent;
  }
  if (this.inspectorCard) {
    this._domCache.inspCardBorder = accent;
    this.inspectorCard.style.borderColor = accent;
  }

  if (this.inspectorHpRow) {
    if (info.barText || info.barLabel) {
      this._setHidden('inspHpRowHidden', this.inspectorHpRow, false);
      this._setText(
        'inspHpLabel',
        this.inspectorHpLabel,
        info.barLabel || t('uiHud.inspector.infoLabel', undefined, 'INFO')
      );
      if (this.inspectorHpFill) {
        this._setStyleWidth('inspHpW', this.inspectorHpFill, `${pct.toFixed(1)}%`);
        this._setClass('inspHpCls', this.inspectorHpFill, `bar-fill ${info.barClass || 'hp-fill'}`);
      }
      this._setText('inspHpText', this.inspectorHpText, info.barText || '');
    } else {
      this._setHidden('inspHpRowHidden', this.inspectorHpRow, true);
    }
  }

  this._setHidden('inspCargoHidden', this.inspectorCargoRow, true);
  this._setHidden('inspDroneHidden', this.inspectorDroneRow, true);
  if (this.logisticsBays) this.logisticsBays.row.hidden = true;
  if (this.inspectorDesc) this.inspectorDesc.hidden = true;
  if (this.inspectorStats) this.inspectorStats.hidden = true;
  if (this.inspectorBuffs) this.inspectorBuffs.hidden = true;
  this._lastStatsKey = '';
  this._setHidden('inspVetHidden', this.inspectorVet, true);
  this._setHidden('inspKillsHidden', this.inspectorKills, true);
  this._setHidden('inspRadHidden', this.inspectorRad, true);
  this._setHidden('inspEmpHidden', this.inspectorEmp, true);
  this._setHidden('inspPowerHidden', this.inspectorPower, true);
  this._setHidden('inspSquadHidden', this.inspectorSquadStrip, true);

  if (this._expBadgesEl) {
    this._expBadgesEl.replaceChildren();
    if (info.ringBadge) {
      const ringEl = document.createElement('span');
      ringEl.className = 'ch badge map-ring-badge';
      ringEl.textContent = info.ringBadge;
      ringEl.style.borderColor = accent;
      ringEl.style.color = accent;
      this._expBadgesEl.appendChild(ringEl);
    }
    for (const bLabel of info.badges || []) {
      if (!bLabel || bLabel === info.ringBadge) continue;
      const sp = document.createElement('span');
      sp.className = 'ch badge';
      sp.textContent = bLabel;
      this._expBadgesEl.appendChild(sp);
    }
  }
  const eject = this._expActionsEl && info.canEject && !isObserver ? this.cb.onEjectGarrison : undefined;
  if (this._expActionsEl) {
    this._expActionHandlers.clear();
    this._expActionsEl.replaceChildren();
    if (eject) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'comic-btn cmd-btn exp-action exp-eject';
      button.textContent = t('uiHud.expInspector.ejectGarrison', undefined, 'EJECT GARRISON');
      button.addEventListener(
        'click',
        () => {
          if (
            !this.readOnlyMode &&
            uiState.selectedMapObject?.kind === 'garrison' &&
            uiState.selectedMapObject.id === info.id
          )
            eject?.(info.id);
        },
        listenerOptions(this)
      );
      this._expActionsEl.appendChild(button);
    }
  }

  if (this.inspectorHint) {
    this._domCache.inspHintBrief = true;
    this._domCache.inspHintHidden = false;
    this._domCache.inspHintText = undefined;
    this.inspectorHint.classList.add('is-map-brief');
    this.inspectorHint.hidden = false;
    this.inspectorHint.replaceChildren();

    const appendParagraph = (text: string | null | undefined): void => {
      if (!text || !this.inspectorHint) return;
      const row = document.createElement('div');
      row.className = 'inspector-map-row';
      row.textContent = text;
      this.inspectorHint.appendChild(row);
    };

    appendParagraph(info.benefit);
    if (info.howToUse && info.howToUse !== info.benefit) {
      appendParagraph(info.howToUse);
    }
  }

  this._selectedUnfinishedIds = [];
  if (this.cmdAttackMove) this.cmdAttackMove.hidden = true;
  this._setHidden('cmdBasePatrolHidden', this.cmdBasePatrol, true);
  if (this.cmdPatrol) this.cmdPatrol.hidden = true;
  if (this.cmdStop) this.cmdStop.hidden = true;
  if (this.cmdPackYard) this.cmdPackYard.hidden = true;
  if (this.cmdDeployMcv) this.cmdDeployMcv.hidden = true;
  if (this.stanceGroup) this.stanceGroup.hidden = true;
  if (this.cmdReturn) this.cmdReturn.hidden = true;
  if (this.cmdRally) this.cmdRally.hidden = true;
  if (this.cmdPowerToggle) this.cmdPowerToggle.hidden = true;
  if (this.cmdCancelConstruction) this.cmdCancelConstruction.hidden = true;
  if (this.inspectorActionsEl) this.inspectorActionsEl.hidden = !eject;
}
