import {
  BUILDING_ORDER,
  UNIT_ORDER,
  RESEARCH_ORDER,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveUnitDef,
  resolveResearchDef,
} from './config.js';
import type {
  CampaignHudRosterView,
  CampaignProductionTabId,
  CampaignPowerId,
  CampaignDirectiveId,
} from './campaign/chapterRoster.js';

export const CAMPAIGN_TAB_ORDER: readonly CampaignProductionTabId[] = Object.freeze([
  'structures',
  'droids',
  'vehicles',
  'research',
]);

export const CAMPAIGN_POWER_ORDER: readonly CampaignPowerId[] = Object.freeze([
  'emp_shockwave',
  'recon_sweep',
  'catalyst_strike',
]);

export const CAMPAIGN_DIRECTIVE_ORDER: readonly CampaignDirectiveId[] = Object.freeze([
  'martial_overdrive',
  'silent_grid',
  'scorched_earth',
]);

export function unrestrictedRoster(factionId: string, wondersDisabled: boolean): CampaignHudRosterView {
  const structures = BUILDING_ORDER.filter((id) => {
    if (id === 'wonder' && wondersDisabled) return false;
    const def = resolveBuildingDef(id, factionId);
    return Boolean(def && def.buildable !== false && isAllowedForFaction(def, factionId));
  });
  const droids = UNIT_ORDER.filter((id) => {
    const def = resolveUnitDef(id, factionId);
    return Boolean(def && def.category === 'droid' && isAllowedForFaction(def, factionId));
  });
  const vehicles = UNIT_ORDER.filter((id) => {
    const def = resolveUnitDef(id, factionId);
    return Boolean(def && def.category === 'vehicle' && isAllowedForFaction(def, factionId));
  });
  const research = RESEARCH_ORDER.filter((id) => isAllowedForFaction(resolveResearchDef(id, factionId), factionId));
  const hotkeys = new Set<string>([
    'home',
    'harv',
    'techTree',
    'packYard',
    'power:emp_shockwave',
    'power:recon_sweep',
    'power:catalyst_strike',
  ]);
  if (factionId === 'chitin') {
    hotkeys.add('morphDroid');
    hotkeys.add('morphTank');
  }
  if (factionId === 'rustborn') {
    hotkeys.add('packFacility');
  }
  return {
    restricted: false,
    key: `unrestricted:${factionId}:${wondersDisabled ? 'nowonder' : 'wonder'}`,
    commandId: null,
    missionIndex: null,
    hasAnyProduction: true,
    hasHiddenFuturePlans: false,
    visibleTabs: CAMPAIGN_TAB_ORDER,
    hiddenTabs: [],
    itemsByTab: { structures, droids, vehicles, research },
    countsByTab: {
      structures: structures.length,
      droids: droids.length,
      vehicles: vehicles.length,
      research: research.length,
    },
    visiblePowers: CAMPAIGN_POWER_ORDER,
    hiddenPowers: [],
    activeHotkeys: hotkeys,
    allowedDoctrines: [],
    allowedDirectives: [...CAMPAIGN_DIRECTIVE_ORDER],
    maxYardTier: 4,
    maxFacilityTier: 3,
    maxSiloTier: 2,
    canPackYard: true,
    packableFacilities: factionId === 'rustborn' ? ['factory', 'droidbay'] : [],
    allowedChitinMorphs:
      factionId === 'chitin' ? { droid: ['purge'], tank: ['siege', 'railgun'] } : { droid: [], tank: [] },
    showTechTreeButton: true,
    showHomeButton: true,
    showHarvButton: true,
    showSalvButton: true,
    showMarketBar: true,
    showSidebarFooter: true,
    fieldOnlyCoreObjective: false,
  };
}
