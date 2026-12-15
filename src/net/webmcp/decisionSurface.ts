/**
 * Neutral, Unbiased WebMCP Decision Surface (`src/net/webmcp/decisionSurface.ts`).
 *
 * Exposes `get_decision_options`: a read-only, strictly FoW-safe tool that projects the live
 * game state and ALL currently legal player actions into a standardized `{ state, questions, actions }`
 * envelope (compatible with Decision APIs and structured WebMCP clients).
 *
 * Design principles:
 * - Zero harness bias: neutral factual descriptions straight from game definitions (no "URGENT",
 *   "HIGH PRIORITY", or scripted build orders).
 * - Zero artificial caps or truncation: every legal structure, unit, research, orbital, wonder,
 *   environmental, diplomatic, and squad-group action a human can take is presented equally.
 * - Zero sim mutation & strict FoW purity: built strictly from `buildTacticalSnapshot`,
 *   `getTechAndBuildOptions`, and the bridge's own unit-group map.
 */

import {
  BUILDINGS,
  POWERS,
  RESEARCH,
  TECH_LANDMARKS,
  UNITS,
  YARD_TIERS,
  isAllowedForFaction,
  resolveBuildingDef,
  resolveResearchDef,
  resolveUnitDef,
} from '../../game/config.js';
import { DIRECTIVES, DOCTRINES, canUseDiplomacy, getWonderStageCost } from '../../game/strategySystem.js';
import type { WebMcpSimLike, WebMcpToolDefinitionLike } from '../webmcp.js';
import { findValidBuildingPlacements, inspectGeoVentReach } from './placementHelpers.js';
import {
  buildCalldownsStatus,
  buildFactionProfile,
  buildIncomingStrikes,
  buildPublicBounties,
  buildRecentEventsDigest,
  buildRichUnitGroupStatus,
  buildRivalStandings,
  buildTechProgression,
  buildVictoryCountdowns,
  computeBaseCrystalReserve,
  computeExplorationSummary,
  formatActivePlan,
  formatBuildingCombatProfile,
  formatUnitCombatProfile,
  pickBestPowerClusterTarget,
  resolveSectorForPos,
  type CalldownsStatus,
  type DecisionHistoryEntry,
  type IncomingStrikeEntry,
  type PublicBountyEntry,
  type StrategicPlanState,
  type VictoryCountdownEntry,
} from './strategicContext.js';
import type { WebMcpCommandRunnerContext } from './tacticalTools.js';

export interface DecisionQuestionChoice {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string>;
}

export interface DecisionActionSpec {
  tool: string;
  args: Record<string, unknown>;
}

export interface DecisionSurfaceContext extends Pick<WebMcpCommandRunnerContext, 'wrapTool' | 'requireActiveSim'> {
  getTacticalSnapshot: () => Record<string, unknown> | Promise<Record<string, unknown>>;
  getTechOptions: () => Record<string, unknown> | Promise<Record<string, unknown>>;
  listUnitGroups: () => Record<string, number[]>;
  getStrategicPlan?: () => StrategicPlanState | null;
  getRecentDecisions?: () => readonly DecisionHistoryEntry[];
}

const FAST_UNIT_TYPES = new Set(['scout', 'gunship', 'flamer', 'swarmer']);
const HEAVY_UNIT_TYPES = new Set(['tank', 'railgun', 'siege', 'empwalker', 'rocket', 'purge']);
const WORKER_OR_AUTO_TYPES = new Set(['harvester', 'salvager', 'mcv', 'towrig', 'leviathan', 'logistics']);
const UGV_PATROL_TYPES = new Set(['droid', 'rocket', 'purge']);
const GARRISONABLE_INFANTRY_TYPES = new Set(['droid', 'rocket', 'sapper']);
const HIGH_VALUE_ENEMY_BUILDINGS = ['wonder', 'superweapon', 'yard', 'power', 'geotap'] as const;
const SHEDDABLE_POWER_BUILDINGS = ['radar', 'launchpad', 'tech', 'helipad', 'factory', 'droidbay'] as const;
const SPATIALLY_GATED_BUILDINGS = new Set(['geotap', 'wall', 'wallgate', 'wallturret', 'relay_pylon']);

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function dist2d(a: { x?: number; z?: number }, b: { x?: number; z?: number }): number {
  return Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.z ?? 0) - (b.z ?? 0));
}

function countByKey<T>(items: readonly T[], keyFn: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < items.length; i++) {
    const k = keyFn(items[i]);
    if (k) out[k] = (out[k] || 0) + 1;
  }
  return out;
}

function generateMapSectors(worldSize: number, base: { x: number; z: number }) {
  const margin = Math.round(worldSize * 0.16);
  const mid = Math.round(worldSize * 0.5);
  const far = Math.round(worldSize - margin);
  return [
    { id: 'center', x: mid, z: mid },
    { id: 'nw', x: margin, z: margin },
    { id: 'ne', x: far, z: margin },
    { id: 'sw', x: margin, z: far },
    { id: 'se', x: far, z: far },
  ].filter((pt) => dist2d(pt, base) > worldSize * 0.18);
}

/**
 * Pure builder for `get_decision_options` output.
 */
export function buildDecisionOptions(params: {
  snapshot: Record<string, unknown>;
  techOptions: Record<string, unknown>;
  unitGroups: Record<string, number[]>;
  sim?: WebMcpSimLike | null;
  activePlan?: StrategicPlanState | null;
  recentDecisions?: readonly DecisionHistoryEntry[];
}) {
  const { snapshot, techOptions, unitGroups, sim = null, activePlan = null, recentDecisions = [] } = params;
  const localTeam = Number(snapshot.localTeam ?? 0);
  const match = (snapshot.match || {}) as Record<string, unknown>;
  const econ = (snapshot.economy || {}) as Record<string, unknown>;
  const mapSummary = (snapshot.mapSummary || {}) as { sizeWorld?: number; ownBase?: { x: number; z: number } | null };
  const ownUnits = (Array.isArray(snapshot.ownUnits) ? snapshot.ownUnits : []) as Array<Record<string, unknown>>;
  const ownBuildings = (Array.isArray(snapshot.ownBuildings) ? snapshot.ownBuildings : []) as Array<
    Record<string, unknown>
  >;
  const visibleEnemies = (snapshot.visibleEnemies || {}) as {
    units?: Array<Record<string, unknown>>;
    buildings?: Array<Record<string, unknown>>;
  };
  const enemyUnits = Array.isArray(visibleEnemies.units) ? visibleEnemies.units : [];
  const enemyBuildings = Array.isArray(visibleEnemies.buildings) ? visibleEnemies.buildings : [];
  const enemyGhosts = (Array.isArray(snapshot.enemyGhosts) ? snapshot.enemyGhosts : []) as Array<
    Record<string, unknown>
  >;
  const underAttack = (snapshot.underAttack || { active: false }) as {
    active?: boolean;
    buildings?: Array<Record<string, unknown>>;
    units?: Array<Record<string, unknown>>;
  };
  const objectives = (snapshot.objectives || {}) as Record<string, unknown>;
  const tacticalMap = (snapshot.tacticalMap || {}) as Record<string, unknown>;
  const orbital = snapshot.orbital || null;
  const composition = snapshot.composition || null;

  const localDefeated = Boolean(
    (sim?.teams?.[localTeam] as { defeated?: boolean } | undefined)?.defeated ||
    (snapshot.match as { defeated?: boolean } | undefined)?.defeated
  );
  if (localDefeated) {
    return {
      ok: true,
      localTeam,
      tick: Number(match.tick || 0),
      timeSec: Math.round(Number(match.timeSec) || 0),
      questionCount: 0,
      state: {
        timeSec: Math.round(Number(match.timeSec) || 0),
        faction: match.faction || techOptions.faction || 'unknown',
        defeated: true,
        economy: {
          credits: Number(econ.credits ?? 0),
          alloy: Number(econ.alloy ?? 0),
          popUsed: 0,
          popDeployed: 0,
          popQueued: 0,
          popCap: 0,
        },
        ownBase: { buildings: {}, units: {} },
      },
      questions: {},
      actions: {},
    };
  }

  const worldSize = Number(mapSummary.sizeWorld) || 512;
  const completedYards = ownBuildings.filter((b) => b.type === 'yard' && !b.constructing);
  const hasYard = ownBuildings.some((b) => b.type === 'yard');
  const yard = completedYards[0] || ownBuildings.find((b) => b.type === 'yard') || ownBuildings[0] || null;
  const baseAnchor = mapSummary.ownBase || {
    x: Number(yard?.x ?? worldSize * 0.5),
    z: Number(yard?.z ?? worldSize * 0.5),
  };

  const underAttackBuildings = Array.isArray(underAttack.buildings) ? underAttack.buildings : [];
  const underAttackUnits = Array.isArray(underAttack.units) ? underAttack.units : [];
  const combatHitUnits = underAttackUnits.filter(
    (u) =>
      (Array.isArray(u.nearbyEnemyIds) && u.nearbyEnemyIds.length > 0) ||
      Boolean(u.attackType) ||
      (enemyUnits.length > 0 && dist2d(u, baseAnchor) <= 55)
  );
  const combatUnderAttack =
    Boolean(underAttack.active) && (underAttackBuildings.length > 0 || combatHitUnits.length > 0);
  const hazardOnlyDamage = Boolean(underAttack.active) && !combatUnderAttack && underAttackUnits.length > 0;

  const credits = Number(econ.credits ?? 0);
  const alloy = Number(econ.alloy ?? 0);
  // The decision surface has always used popUsed for the committed total.
  const popDeployed = Number(econ.popUsed ?? 0);
  const popQueued = Number(econ.popQueued ?? 0);
  const popUsed = popDeployed + popQueued;
  const popCap = Number(econ.popCap ?? YARD_TIERS[1]?.popCap ?? 75);
  const queueLengths = (econ.queueLengths || {}) as Record<string, number>;

  const buildingCounts = countByKey(ownBuildings, (b) => String(b.type || ''));
  const constructingBuildings = ownBuildings.filter((b) => b.constructing);
  const constructingTypes = constructingBuildings.map((b) => String(b.type || ''));
  const constructingByType = countByKey(constructingBuildings, (b) => String(b.type || ''));
  const idleProduction: string[] = [];
  if (ownBuildings.some((b) => !b.constructing && b.type === 'droidbay') && (queueLengths.droid ?? 0) === 0) {
    idleProduction.push('droidbay');
  }
  if (ownBuildings.some((b) => !b.constructing && b.type === 'factory') && (queueLengths.vehicle ?? 0) === 0) {
    idleProduction.push('factory');
  }
  if (ownBuildings.some((b) => !b.constructing && b.type === 'helipad') && (queueLengths.vehicle ?? 0) === 0) {
    idleProduction.push('helipad');
  }
  const teamFactionRaw = String(match.faction || techOptions.faction || sim?.teams?.[localTeam]?.faction || '');
  const factionKey = teamFactionRaw && teamFactionRaw !== 'unknown' ? teamFactionRaw : null;
  const pendingPower = constructingBuildings.reduce((sum, b) => {
    const pwr = Number(
      (resolveBuildingDef(String(b.type || ''), factionKey) ?? BUILDINGS[String(b.type || '')])?.power || 0
    );
    return sum + (pwr > 0 ? pwr : 0);
  }, 0);
  const unitCounts = countByKey(ownUnits, (u) => String(u.type || ''));
  const geoVentReach = sim ? inspectGeoVentReach(sim, localTeam) : null;

  const harvesters = ownUnits.filter((u) => u.type === 'harvester');
  const idleHarvesters = harvesters.filter((u) => u.isIdle);
  const salvagers = ownUnits.filter((u) => u.type === 'salvager');
  const idleSalvagers = salvagers.filter((u) => u.isIdle);
  const engineers = ownUnits.filter((u) => u.type === 'engineer');
  const mcvs = ownUnits.filter((u) => u.type === 'mcv');
  const coreCarriers = ownUnits.filter(
    (u) => u.type !== 'leviathan' && u.hasRelicId !== null && u.hasRelicId !== undefined
  );
  const combatUnits = ownUnits.filter(
    (u) => !WORKER_OR_AUTO_TYPES.has(String(u.type || '')) && u.type !== 'engineer' && u.hasRelicId == null
  );

  const salvageNodes = (Array.isArray(objectives.salvageNodes) ? objectives.salvageNodes : []) as Array<
    Record<string, unknown>
  >;
  const isHostileOwner = (owner: unknown): boolean => {
    const o = Number(owner ?? -1);
    if (!Number.isFinite(o) || o < 0) return true;
    if (o === localTeam) return false;
    if (sim && typeof sim.isEnemyTeam === 'function') return Boolean(sim.isEnemyTeam(localTeam, o));
    return true;
  };
  const openRelays = salvageNodes
    .filter((n) => isHostileOwner(n.owner))
    .sort((a, b) => dist2d(a, baseAnchor) - dist2d(b, baseAnchor));
  const scrapFields = (Array.isArray(objectives.scrapFields) ? objectives.scrapFields : []) as Array<
    Record<string, unknown>
  >;
  const caches = (Array.isArray(objectives.caches) ? objectives.caches : []) as Array<Record<string, unknown>>;
  const vaults = (Array.isArray(objectives.vaults) ? objectives.vaults : []) as Array<Record<string, unknown>>;
  const openLandmarks = (Array.isArray(objectives.techLandmarks) ? objectives.techLandmarks : []).filter((l) =>
    isHostileOwner((l as Record<string, unknown>).owner)
  ) as Array<Record<string, unknown>>;
  const openResonators = (Array.isArray(objectives.sacredResonators) ? objectives.sacredResonators : []).filter((r) =>
    isHostileOwner((r as Record<string, unknown>).owner)
  ) as Array<Record<string, unknown>>;
  const relics = (Array.isArray(objectives.relics) ? objectives.relics : []) as Array<Record<string, unknown>>;
  const groundCores = relics.filter((r) => r.state === 'ground');
  const enemyCarriedCore = relics.find(
    (r) => r.state === 'carried' && typeof r.ownerTeam === 'number' && r.ownerTeam !== localTeam
  );
  const garrisons = (Array.isArray(objectives.garrisons) ? objectives.garrisons : []) as Array<Record<string, unknown>>;
  const openGarrisons = garrisons
    .filter((g) => (Number(g.owner ?? -1) < 0 || Number(g.owner) === localTeam) && Number(g.occupants ?? 0) < 4)
    .sort((a, b) => dist2d(a, baseAnchor) - dist2d(b, baseAnchor));
  const ownOccupiedGarrison = garrisons.find((g) => Number(g.owner) === localTeam && Number(g.occupants ?? 0) > 0);

  const stealthParks = (Array.isArray(tacticalMap.stealthParks) ? tacticalMap.stealthParks : []) as Array<
    Record<string, unknown>
  >;
  const activeTransformers = (
    Array.isArray(tacticalMap.activeTransformers) ? tacticalMap.activeTransformers : []
  ) as Array<Record<string, unknown>>;
  const activeCryoLeaks = (Array.isArray(tacticalMap.activeCryoLeaks) ? tacticalMap.activeCryoLeaks : []) as Array<
    Record<string, unknown>
  >;
  const bridges = (Array.isArray(tacticalMap.bridges) ? tacticalMap.bridges : []) as Array<Record<string, unknown>>;
  const intactBridges = bridges.filter((b) => b.state !== 'destroyed');
  const destroyedBridges = bridges.filter((b) => b.state === 'destroyed');
  const intactChokes = (Array.isArray(tacticalMap.chokes) ? tacticalMap.chokes : []).filter(
    (c) => (c as Record<string, unknown>).state === 'intact'
  ) as Array<Record<string, unknown>>;

  const yardUpgrade = (techOptions.yardUpgrade || null) as {
    buildingId?: number;
    currentTier?: number;
    nextTier?: number | null;
    nextTierName?: string | null;
    desc?: string;
    cost?: number;
    alloyCost?: number;
    popCapAfter?: number;
    upgrading?: boolean;
    canUpgrade?: boolean;
  } | null;

  const timeSec = Math.round(Number(match.timeSec) || 0);
  const factionId = match.faction || techOptions.faction || 'unknown';
  const factionProfile = buildFactionProfile(factionId);
  const techProgression = buildTechProgression(techOptions);
  const exploration = sim ? computeExplorationSummary(sim, localTeam) : null;
  const standings = sim ? buildRivalStandings(sim, localTeam, snapshot) : null;
  const victoryCountdowns: VictoryCountdownEntry[] = Array.isArray(snapshot.victoryCountdowns)
    ? (snapshot.victoryCountdowns as VictoryCountdownEntry[])
    : sim
      ? buildVictoryCountdowns(sim, localTeam, snapshot)
      : [];
  const calldowns: CalldownsStatus | null =
    snapshot.calldowns && typeof snapshot.calldowns === 'object'
      ? (snapshot.calldowns as CalldownsStatus)
      : sim
        ? buildCalldownsStatus(sim, localTeam)
        : null;
  const bounties: PublicBountyEntry[] = Array.isArray(snapshot.bounties)
    ? (snapshot.bounties as PublicBountyEntry[])
    : sim
      ? buildPublicBounties(sim)
      : [];
  const incomingStrikes: IncomingStrikeEntry[] = Array.isArray(snapshot.incomingStrikes)
    ? (snapshot.incomingStrikes as IncomingStrikeEntry[])
    : sim
      ? buildIncomingStrikes(sim, localTeam)
      : [];
  const ownBaseSector = resolveSectorForPos(baseAnchor.x, baseAnchor.z, worldSize);
  const homeCrystalReserve = sim ? computeBaseCrystalReserve(sim, baseAnchor) : null;
  const expansionYard = completedYards.length >= 2 ? completedYards[1] : null;
  const expansionAnchor = expansionYard
    ? { x: Number(expansionYard.x ?? baseAnchor.x), z: Number(expansionYard.z ?? baseAnchor.z) }
    : null;
  const expansionCrystalReserve = sim && expansionAnchor ? computeBaseCrystalReserve(sim, expansionAnchor) : null;
  const canEventuallyPlaceBuildings = hasYard || mcvs.length > 0;
  const groupStatus = buildRichUnitGroupStatus(ownUnits, unitGroups, enemyUnits);
  const formattedPlan = formatActivePlan(activePlan, {
    timeSec,
    credits,
    alloy,
    techOptions,
    yardUpgrade,
  });
  const recentEvents = buildRecentEventsDigest(snapshot);
  const recentDecisionLines = recentDecisions
    .slice(-8)
    .map((d) => `${d.timeSec}s: ${d.summary || d.tool}${d.ok ? '' : ' [failed]'}`);

  const allBuildings = ((techOptions.buildings || []) as Array<Record<string, unknown>>).filter((b) => {
    const id = String(b.id || '');
    const def = resolveBuildingDef(id, factionKey) ?? BUILDINGS[id];
    return !def || isAllowedForFaction(def, factionKey);
  });
  const allUnits = ((techOptions.units || []) as Array<Record<string, unknown>>).filter((u) => {
    const id = String(u.id || '');
    const def = resolveUnitDef(id, factionKey) ?? UNITS[id];
    return !def || isAllowedForFaction(def, factionKey);
  });
  const alloyGatedUnits = allUnits
    .filter((u) => u.prereqsMet && !u.canQueue && Number(u.alloyCost ?? 0) > alloy && credits >= Number(u.cost ?? 0))
    .map((u) => String(u.id));
  const unlockedUnits = allUnits
    .filter((u) => u.prereqsMet && !WORKER_OR_AUTO_TYPES.has(String(u.id || '')))
    .map((u) => {
      const id = String(u.id);
      const def = resolveUnitDef(id, factionKey) ?? UNITS[id];
      return {
        id,
        name: String(u.name || def?.name || id),
        cost: Number(u.cost ?? 0),
        alloyCost: Number(u.alloyCost ?? 0),
        canQueue: Boolean(u.canQueue),
        owned: unitCounts[id] || 0,
        stats: formatUnitCombatProfile(id),
        desc: String(u.desc || def?.desc || def?.name || id),
      };
    });

  const simMutators = (sim?.mutators || (snapshot.mutators as Record<string, unknown> | undefined) || {}) as Record<
    string,
    unknown
  >;
  const wondersAllowed = simMutators.wonders !== false;
  const relicsAllowed = simMutators.relics !== false && simMutators.relicVictory !== false;
  const sacredAllowed = simMutators.sacredVictory !== false;
  const activeWinModes: string[] = ['Destroy all enemy bases'];
  if (relicsAllowed) activeWinModes.push('hold all Singularity Cores socketed at Yard/Tech Lab (300s countdown)');
  if (sacredAllowed) activeWinModes.push('hold all Sacred Resonators (360s countdown)');
  if (wondersAllowed) activeWinModes.push('advance a Wonder to Stage 3 (240s countdown)');
  const victoryConditionsText =
    activeWinModes.length === 1
      ? 'Pure elimination match: destroy all enemy bases to win (Wonders, Relic Victory, and Sacred Resonator Victory are disabled).'
      : `${activeWinModes.join(', ')}. Active timer-based victory countdowns are broadcast globally in state.victoryCountdowns with target coordinates — when any reaches 0s, that alliance wins immediately unless the objective is destroyed or neutralized.`;

  // Factual, neutral game-state context (no prescriptive strategy coaching)
  const state: Record<string, unknown> = {
    rules: {
      victoryConditions: victoryConditionsText,
      unitCounters:
        'Enforcer droids (145 HP) are T1 light infantry countered hard by splash anti-droid vehicles: Thermite Crawler (470 HP, splash 2.0, +45% vs droids, +40% vs bldgs), Aegis Disruptor (580 HP, splash 3.2, +60% vs droids, +100% vs air, EMP stun), and Scrapper Tank (600 HP, splash 1.2). Rocket Troopers (+40% vs armor, +50% vs air), Hover-Skimmers (+25% vs armor), and Maglev Rail-Tanks (+35% vs armor) counter vehicles. Siege Striders break fortified bases. Unarmed combat logistics rigs repair allied units and drones. The unarmed Apex Leviathan boosts nearby allies. An installed Singularity Core no longer grants vault bonuses and drops on destruction.',
      economy:
        'Harvesters mine Vitrix crystals for Refineries; Yard trickles 0.5 Alloy/s; Alloy Salvage Relays grant passive Alloy/s when captured; Salvagers gather Alloy from scrap fields; Smelters convert overflow Vitrix (>=90% storage) to Alloy; Black Market trades Vitrix and Alloy.',
      powerAndPop:
        'Power below consumption slows production and disables defenses/superweapons. Construction Yard tiers 1-4 raise population cap (75/130/200/280, plus +30 per additional Yard up to 340); losing your last Yard drops pop cap to 0 and prevents building placement. MCVs (trained at War Foundry or packed from a Yard) can drive to expansion sites and deploy into additional Construction Yards for secondary bases or rebuilding.',
      passiveAutomations:
        'Un-ordered armed droid-class UGVs inside your base auto-patrol your perimeter. Tow Rigs auto-salvage visible wrecks and guard Harvesters/Salvagers between jobs.',
      mapMechanics:
        'GeoTaps tap geothermal vents for clean power (Relay Pylons extend build reach). Stealth Parks conceal units inside. Street Transformers emit an EMP burst when destroyed by splash/combat fire. Cryo Leaks slow/freeze units (Engineers seal them). Bridges and Chokes can be destroyed or hacked/restored. Data Vaults crack when attacked; Supply Caches grant crates on contact; Tech Landmarks are captured by Engineers. Orbital Launchpad builds a reusable Starship, loads 5 Starshield satellites, and launches orbital recon passes.',
    },
    timeSec,
    faction: factionId,
    ...(victoryCountdowns.length > 0 ? { victoryCountdowns } : {}),
    ...(calldowns ? { calldowns } : {}),
    ...(bounties.length > 0 ? { bounties } : {}),
    ...(factionProfile ? { factionProfile } : {}),
    activePlan: formattedPlan,
    ...(recentDecisionLines.length > 0 ? { recentDecisions: recentDecisionLines } : {}),
    ...(recentEvents.length > 0 ? { recentEvents } : {}),
    economy: {
      credits,
      alloy,
      alloyIncome: econ.alloyIncome ?? 0,
      rawVtx: econ.rawVtx ?? 0,
      rawVtxCap: econ.rawVtxCap ?? 0,
      vtxProcessCap: econ.vtxProcessCap ?? 0,
      vtxProcessRate: econ.vtxProcessRate ?? 0,
      rawScrap: econ.rawScrap ?? 0,
      rawScrapCap: econ.rawScrapCap ?? 0,
      scrapProcessCap: econ.scrapProcessCap ?? 0,
      scrapProcessRate: econ.scrapProcessRate ?? 0,
      ...(alloyGatedUnits.length > 0 ? { alloyGatedUnits } : {}),
      storageCap: econ.storageCap ?? 0,
      alloyStorageCap: econ.alloyStorageCap ?? 0,
      powerProduced: econ.powerProduced ?? 0,
      powerConsumed: econ.powerConsumed ?? 0,
      powerSurplus: Number(econ.powerProduced ?? 0) - Number(econ.powerConsumed ?? 0),
      pendingPower,
      lowPower: Boolean(econ.lowPower),
      popUsed,
      popDeployed,
      popQueued,
      popCap,
      marketPrice: econ.marketPrice ?? null,
      queues: queueLengths,
    },
    ownBase: {
      sector: ownBaseSector,
      yardCount: completedYards.length,
      yardTier: yardUpgrade?.currentTier ?? Number(yard?.yardTier ?? 1),
      ...(homeCrystalReserve ? { nearbyCrystalRemaining: homeCrystalReserve.nearbyCrystalRemaining } : {}),
      ...(expansionCrystalReserve ? { expansionCrystalRemaining: expansionCrystalReserve.nearbyCrystalRemaining } : {}),
      nextYardUpgrade: yardUpgrade?.nextTier
        ? {
            tier: yardUpgrade.nextTier,
            cost: yardUpgrade.cost,
            alloyCost: yardUpgrade.alloyCost,
            popCapAfter: yardUpgrade.popCapAfter,
            canUpgrade: yardUpgrade.canUpgrade,
            upgrading: yardUpgrade.upgrading,
          }
        : null,
      buildings: buildingCounts,
      constructing: constructingTypes,
      ...(idleProduction.length > 0 ? { idleProduction } : {}),
      units: unitCounts,
      combatUnitCount: combatUnits.length,
      workerCounts: { harvesters: harvesters.length, salvagers: salvagers.length },
      unitGroups,
      ...(groupStatus ? { groupStatus } : {}),
      completedResearch: (techOptions.completedResearch || []) as string[],
    },
    ...(snapshot.ownStats && typeof snapshot.ownStats === 'object' ? { ownStats: snapshot.ownStats } : {}),
    ...(techProgression ? { techProgression } : {}),
    ...(exploration || standings
      ? {
          intel: {
            ...(exploration ? exploration : {}),
            ...(standings ? standings : {}),
          },
        }
      : {}),
    ...(geoVentReach
      ? {
          mapReach: {
            inReachGeoVents: geoVentReach.inReachGeoVents,
            outOfReachGeoVents: geoVentReach.outOfReachGeoVents,
            ...(geoVentReach.nearestOutOfReachGeoVent
              ? { nearestOutOfReachGeoVentDist: geoVentReach.nearestOutOfReachGeoVent.distTiles }
              : {}),
          },
        }
      : {}),
    ...(composition ? { composition } : {}),
    ...(orbital ? { orbital } : {}),
    objectives: {
      ownedRelays: salvageNodes.length - openRelays.length,
      openRelays: openRelays.slice(0, 4).map((r) => ({ id: r.id, dist: Math.round(dist2d(r, baseAnchor)) })),
      scrapFields: scrapFields.length,
      caches: caches.length,
      vaults: vaults.length,
      openLandmarks: openLandmarks.length,
      openResonators: openResonators.length,
      groundCores: groundCores.length,
      carryingCoreCount: coreCarriers.length,
      ownSocketedCores: ((objectives.relicStatus || {}) as Record<string, unknown>).ownSocketed ?? 0,
      ...(openGarrisons.length > 0 ? { openGarrisons: openGarrisons.length } : {}),
    },
    ...(Object.keys(tacticalMap).length > 0 ? { tacticalMap } : {}),
    threats: {
      underAttack: combatUnderAttack,
      ...(hazardOnlyDamage
        ? {
            environmentalHazardDamage: true,
            hazardNote:
              'Units taking Vitrix crystal corrosion or environmental hazard damage with no enemies spotted; move infantry off crystal fields.',
          }
        : {}),
      ...(incomingStrikes.length > 0 ? { incomingStrikes } : {}),
      hitBuildings: underAttackBuildings.slice(0, 4).map((b) => ({
        id: b.id,
        type: b.type,
        hp: b.hp,
      })),
      visibleEnemyUnits: enemyUnits.slice(0, 6).map((u) => ({
        id: u.id,
        type: u.type,
        team: u.team,
        dist: Math.round(dist2d(u, baseAnchor)),
      })),
      visibleEnemyBuildings: enemyBuildings.slice(0, 5).map((b) => ({
        id: b.id,
        type: b.type,
        team: b.team,
        dist: Math.round(dist2d(b, baseAnchor)),
      })),
      enemyGhostCount: enemyGhosts.length,
      recentLosses: Array.isArray(snapshot.recentLosses) ? snapshot.recentLosses.length : 0,
    },
    unlockedButUnaffordable: allBuildings
      .filter((b) => b.prereqsMet && !b.canQueue)
      .map((b) => {
        const id = String(b.id || '');
        const def = resolveBuildingDef(id, factionKey) ?? BUILDINGS[id];
        return {
          id,
          name: String(b.name || def?.name || id),
          cost: b.cost,
          alloyCost: b.alloyCost,
          desc: String(b.desc || def?.desc || def?.name || id),
        };
      }),
    ...(unlockedUnits.length > 0 ? { unlockedUnits } : {}),
  };

  const questions: Record<string, DecisionQuestionChoice> = {};
  const actions: Record<string, Record<string, DecisionActionSpec>> = {};

  // -------------------------------------------------------------------------
  // 1. SPEND (Shared Vitrix/Alloy Budget): Save vs Train Unit vs Build Structure
  //    Unified into a single resource-allocation choice so structures and units
  //    never race on the same credits and cheap fortifications cannot silently
  //    drain funds away from army production or higher-tier structures.
  // -------------------------------------------------------------------------
  const nearPopCap = popUsed >= Math.floor(popCap * 0.65);
  const unaffordableTargets: string[] = [];
  if (nearPopCap && yardUpgrade?.nextTier && !yardUpgrade.canUpgrade && !yardUpgrade.upgrading) {
    unaffordableTargets.push(
      `yard_T${yardUpgrade.nextTier} (${yardUpgrade.cost} cr${Number(yardUpgrade.alloyCost) > 0 ? `, ${yardUpgrade.alloyCost} al` : ''})`
    );
  }
  if (canEventuallyPlaceBuildings) {
    for (const b of allBuildings) {
      const id = String(b.id || '');
      if (!b.prereqsMet || b.canQueue || (buildingCounts[id] || 0) > 0) continue;
      const al = Number(b.alloyCost) > 0 ? `, ${b.alloyCost} al` : '';
      unaffordableTargets.push(`${id} (${b.cost} cr${al})`);
      if (unaffordableTargets.length >= 5) break;
    }
  }
  for (const u of allUnits) {
    if (!u.prereqsMet || u.canQueue) continue;
    const id = String(u.id);
    const al = Number(u.alloyCost) > 0 ? `, ${u.alloyCost} al` : '';
    const stats = formatUnitCombatProfile(id);
    unaffordableTargets.push(`${id} (${u.cost} cr${al}${stats ? `; ${stats}` : ''})`);
    if (unaffordableTargets.length >= 9) break;
  }
  const allResearch = (
    (Array.isArray(techOptions.research) ? techOptions.research : []) as Array<Record<string, unknown>>
  ).filter((r) => {
    const id = String(r.id || '');
    const def = resolveResearchDef(id, factionKey) ?? RESEARCH[id];
    return !def || isAllowedForFaction(def, factionKey);
  });
  for (const r of allResearch) {
    if (!r.prereqsMet || r.completed || r.canQueue) continue;
    const id = String(r.id);
    const al = Number(r.alloyCost) > 0 ? `, ${r.alloyCost} al` : '';
    unaffordableTargets.push(`${id} (${r.cost} cr${al})`);
    if (unaffordableTargets.length >= 11) break;
  }
  const ownWonderForCost = ownBuildings.find((b) => b.type === 'wonder' && !b.constructing);
  const wonderStageCost = getWonderStageCost(sim, localTeam);
  if (
    ownWonderForCost &&
    Number(ownWonderForCost.wonderStage ?? 1) < 3 &&
    (credits < wonderStageCost.vtx || alloy < wonderStageCost.alloy)
  ) {
    unaffordableTargets.push(
      `wonder_stage_${Number(ownWonderForCost.wonderStage ?? 1) + 1} (${wonderStageCost.vtx} cr, ${wonderStageCost.alloy} al)`
    );
  }

  const currentFocus = String(activePlan?.focus || 'none');
  const planTarget = currentFocus.startsWith('save_for:') ? currentFocus.slice('save_for:'.length) : '';
  const planTargetIsUnit = Boolean(planTarget && UNITS[planTarget] && !BUILDINGS[planTarget]);
  const planHeldSec = Number(formattedPlan.heldSec || 0);
  const planSaveCompleted =
    currentFocus.startsWith('save_for:') &&
    (Boolean(formattedPlan.affordableNow) ||
      (!planTargetIsUnit && ((buildingCounts[planTarget] || 0) > 0 || !canEventuallyPlaceBuildings)));

  const activeSaveNote =
    currentFocus.startsWith('save_for:') && !planSaveCompleted && formattedPlan.affordableNow === false
      ? `Active plan "${formattedPlan.focus}" progress: credits ${formattedPlan.creditsProgress}${formattedPlan.alloyProgress ? `, alloy ${formattedPlan.alloyProgress}` : ''}. `
      : '';
  const saveSummary =
    unaffordableTargets.length > 0
      ? `${activeSaveNote}Hold current resources (${credits} cr, ${alloy} al) to save toward unlocked options: ${unaffordableTargets.join(', ')}.`
      : `${activeSaveNote}Hold current resources (${credits} cr, ${alloy} al) without building or training this tick.`;

  const spendCriteria: Record<string, string> = {
    save: saveSummary,
  };
  const spendActions: Record<string, DecisionActionSpec> = {};

  if (yardUpgrade?.canUpgrade && yardUpgrade.nextTier) {
    const ytDef = YARD_TIERS[yardUpgrade.nextTier];
    const ytName = yardUpgrade.nextTierName || ytDef?.name || `Tier ${yardUpgrade.nextTier}`;
    const ytDesc = yardUpgrade.desc || ytDef?.desc || `raises pop cap from ${popCap} to ${yardUpgrade.popCapAfter}.`;
    spendCriteria.upgrade_yard = `Upgrade Construction Yard to Tier ${yardUpgrade.nextTier} (${ytName}; ${yardUpgrade.cost} cr, ${yardUpgrade.alloyCost} al): ${ytDesc}`;
    spendActions.upgrade_yard = { tool: 'upgrade_yard', args: { buildingId: yardUpgrade.buildingId } };
  }

  const totalUnitQueued = (queueLengths.droid ?? 0) + (queueLengths.vehicle ?? 0);
  if (totalUnitQueued < 6) {
    for (let i = 0; i < allUnits.length; i++) {
      const u = allUnits[i];
      if (!u.canQueue) continue;
      const id = String(u.id);
      const def = resolveUnitDef(id, factionKey) ?? UNITS[id];
      const unitPop = Number(u.popCost ?? def?.popCost ?? 1);
      // MCV is pop-cap exempt in the sim when your Construction Yard has been lost (`isMcvPopCapExempt`).
      if (unitPop > 0 && id !== 'mcv' && popUsed + unitPop > popCap) continue;
      const costStr = Number(u.alloyCost) > 0 ? `${u.cost} cr, ${u.alloyCost} al` : `${u.cost} cr`;
      const statsStr = formatUnitCombatProfile(id);
      const desc = String(u.desc || def?.desc || def?.name || id);
      spendCriteria[`train_${id}`] =
        `Train ${def?.name || id} (${costStr}, ${unitPop} pop, owned: ${unitCounts[id] || 0}${statsStr ? `, ${statsStr}` : ''}): ${desc}`;
      spendActions[`train_${id}`] = { tool: 'train_unit', args: { type: id, count: 1 } };
    }
  }

  for (let i = 0; i < allBuildings.length; i++) {
    const b = allBuildings[i];
    if (!b.canQueue) continue;
    const id = String(b.id);
    // Pure spatial legality check for terrain/perimeter-constrained structures
    if (sim && SPATIALLY_GATED_BUILDINGS.has(id)) {
      const validSpots = findValidBuildingPlacements(sim, localTeam, id, { maxResults: 1 });
      if (validSpots.length === 0) continue;
    }
    const def = resolveBuildingDef(id, factionKey) ?? BUILDINGS[id];
    const costStr = Number(b.alloyCost) > 0 ? `${b.cost} cr, ${b.alloyCost} al` : `${b.cost} cr`;
    const owned = buildingCounts[id] || 0;
    const underC = constructingByType[id] || 0;
    const countStr = underC > 0 ? `owned: ${owned}, building: ${underC}` : `owned: ${owned}`;
    let desc = String(b.desc || def?.desc || def?.name || id);
    if (id === 'wall') {
      desc = `Passive 1x1 perimeter barrier (no weapon). ${def?.desc || 'Extends outer base wall ring.'}`;
    } else if (id === 'power') {
      const pProd = Number(econ.powerProduced ?? 0);
      const pCons = Number(econ.powerConsumed ?? 0);
      const pSurp = pProd - pCons;
      const pendStr = pendingPower > 0 ? `, +${pendingPower} constructing` : '';
      desc = `Generates +100 Grid Power (current: ${pProd}/${pCons}, surplus ${pSurp >= 0 ? '+' : ''}${pSurp}${pendStr}; surplus above demand grants no bonus).`;
    } else if (id === 'relay_pylon') {
      const reachNote =
        geoVentReach && geoVentReach.outOfReachGeoVents > 0
          ? `Extends build influence +16 tiles from outer base edge toward out-of-reach GeoVent (${geoVentReach.outOfReachGeoVents} explored).`
          : 'Extends build influence +16 tiles from outer base edge (no out-of-reach GeoVents currently explored).';
      desc = `${reachNote} Supplies +35 power (vs Turbine Plant +100 power for 0 al).`;
    }
    const useExpansionRefinery =
      id === 'refinery' &&
      expansionAnchor &&
      expansionCrystalReserve &&
      (!homeCrystalReserve ||
        expansionCrystalReserve.nearbyCrystalRemaining > homeCrystalReserve.nearbyCrystalRemaining);
    const bStats = formatBuildingCombatProfile(id);
    const bStatsStr = bStats ? `, ${bStats}` : '';
    spendCriteria[`build_${id}`] = `Build ${def?.name || id} (${costStr}, ${countStr}${bStatsStr}): ${desc}`;
    spendActions[`build_${id}`] = {
      tool: 'place_building',
      args: {
        type: id,
        autoPlaceNearBase: true,
        zone: 'auto',
        ...(useExpansionRefinery ? { near: expansionAnchor } : {}),
      },
    };
    if (expansionAnchor && (id === 'turret' || id === 'factory' || id === 'refinery')) {
      spendCriteria[`build_expansion_${id}`] =
        `Build ${def?.name || id} at secondary expansion Yard (${round1(expansionAnchor.x)}, ${round1(expansionAnchor.z)}) (${costStr}): ${desc}`;
      spendActions[`build_expansion_${id}`] = {
        tool: 'place_building',
        args: { type: id, autoPlaceNearBase: true, zone: 'auto', near: expansionAnchor },
      };
    }
  }

  if (Object.keys(spendCriteria).length > 1) {
    questions.spend = {
      type: 'choice',
      instructions:
        'Allocate shared Vitrix/Alloy resources: select one unit to train, one structure/upgrade to build, or "save" to accumulate resources.',
      criteria: spendCriteria,
    };
    actions.spend = spendActions;
  }

  // -------------------------------------------------------------------------
  // 1b. SELF-CHOSEN STRATEGIC PLAN (Session-local memory for multi-tick goals)
  //     Re-evaluated when unset, when a save_for target becomes affordable,
  //     or after >= 12s to prevent 700ms posture oscillation.
  // -------------------------------------------------------------------------
  const shouldAskPlan = currentFocus === 'none' || planSaveCompleted || planHeldSec >= 12;

  if (shouldAskPlan) {
    const planCriteria: Record<string, string> = {
      keep_plan: `Keep current strategic focus unchanged ("${currentFocus}").`,
    };
    const planActions: Record<string, DecisionActionSpec> = {};
    if (currentFocus !== 'none') {
      planCriteria.clear_plan = 'Clear active strategic focus back to "none".';
      planActions.clear_plan = { tool: 'set_strategic_plan', args: { focus: 'none' } };
    }
    const PLAN_SAVE_CANDIDATES = new Set([
      'droidbay',
      'refinery',
      'extractor',
      'factory',
      'radar',
      'launchpad',
      'helipad',
      'tech',
      'repairbay',
      'aegis_dome',
      'wonder',
      'superweapon',
    ]);
    const PLAN_SAVE_UNIT_CANDIDATES = new Set([
      'flamer',
      'tank',
      'skimmer',
      'empwalker',
      'swarmer',
      'gunship',
      'siege',
      'railgun',
      'leviathan',
      'logistics',
      'mcv',
    ]);
    if (nearPopCap && yardUpgrade?.nextTier && !yardUpgrade.canUpgrade && !yardUpgrade.upgrading) {
      const fKey = `save_for:yard_T${yardUpgrade.nextTier}`;
      if (currentFocus !== fKey) {
        planCriteria[`plan_yard_T${yardUpgrade.nextTier}`] =
          `Set plan to "${fKey}" (${yardUpgrade.cost} cr${Number(yardUpgrade.alloyCost) > 0 ? `, ${yardUpgrade.alloyCost} al` : ''}; raises pop cap to ${yardUpgrade.popCapAfter}).`;
        planActions[`plan_yard_T${yardUpgrade.nextTier}`] = { tool: 'set_strategic_plan', args: { focus: fKey } };
      }
    }
    let savePlansAdded = 0;
    if (canEventuallyPlaceBuildings) {
      for (const b of allBuildings) {
        const id = String(b.id || '');
        if (!b.prereqsMet || b.canQueue || (buildingCounts[id] || 0) > 0 || !PLAN_SAVE_CANDIDATES.has(id)) continue;
        const fKey = `save_for:${id}`;
        if (currentFocus === fKey) continue;
        const al = Number(b.alloyCost) > 0 ? `, ${b.alloyCost} al` : '';
        const bDesc = String(b.desc || (resolveBuildingDef(id, factionKey) ?? BUILDINGS[id])?.desc || '');
        planCriteria[`plan_${id}`] = `Set plan to "${fKey}" (${b.cost} cr${al})${bDesc ? `: ${bDesc}` : '.'}`;
        planActions[`plan_${id}`] = { tool: 'set_strategic_plan', args: { focus: fKey } };
        savePlansAdded++;
        if (savePlansAdded >= 4) break;
      }
    }
    let unitPlansAdded = 0;
    for (const u of allUnits) {
      const id = String(u.id || '');
      if (!u.prereqsMet || u.canQueue || !PLAN_SAVE_UNIT_CANDIDATES.has(id)) continue;
      const fKey = `save_for:${id}`;
      if (currentFocus === fKey) continue;
      const al = Number(u.alloyCost) > 0 ? `, ${u.alloyCost} al` : '';
      const stats = formatUnitCombatProfile(id);
      const uDesc = String(u.desc || (resolveUnitDef(id, factionKey) ?? UNITS[id])?.desc || '');
      planCriteria[`plan_unit_${id}`] =
        `Set plan to "${fKey}" (${u.cost} cr${al}${stats ? `; ${stats}` : ''})${uDesc ? `: ${uDesc}` : '.'}`;
      planActions[`plan_unit_${id}`] = { tool: 'set_strategic_plan', args: { focus: fKey } };
      unitPlansAdded++;
      if (unitPlansAdded >= 4) break;
    }
    for (const [pId, pDesc] of [
      ['posture:economy', 'Focus on harvesting, relays, scrap extractors, and economic scaling.'],
      ['posture:military', 'Focus on army production, map control, and attacking rivals.'],
      ['posture:tech', 'Focus on climbing to Radar, Foundry, Tech Lab, research, and Orbital Launchpad.'],
      ['posture:objectives', 'Focus on Singularity Cores, Tech Landmarks, Data Vaults, or Wonder victory.'],
    ] as const) {
      if (currentFocus === pId) continue;
      const key = pId.replace(':', '_');
      planCriteria[key] = `Set strategic posture to "${pId}": ${pDesc}`;
      planActions[key] = { tool: 'set_strategic_plan', args: { focus: pId } };
    }
    if (Object.keys(planCriteria).length > 1) {
      questions.plan = {
        type: 'choice',
        instructions:
          'Optionally set, change, or clear your own medium-term strategic plan (persisted in state.activePlan across ticks).',
        criteria: planCriteria,
      };
      actions.plan = planActions;
    }
  }

  // -------------------------------------------------------------------------
  // 3. UNIT GROUP ORGANIZATION: Let the model decide its own squad structure!
  // -------------------------------------------------------------------------
  if (combatUnits.length >= 2) {
    const groupCriteria: Record<string, string> = {
      keep_groups: 'Keep existing unit group assignments unchanged.',
    };
    const groupActions: Record<string, DecisionActionSpec> = {};

    const fastIds = combatUnits.filter((u) => FAST_UNIT_TYPES.has(String(u.type || ''))).map((u) => Number(u.id));
    const heavyIds = combatUnits.filter((u) => HEAVY_UNIT_TYPES.has(String(u.type || ''))).map((u) => Number(u.id));
    const nonHomeIds = combatUnits
      .filter((u, idx) => !(UGV_PATROL_TYPES.has(String(u.type || '')) && dist2d(u, baseAnchor) < 55 && idx < 2))
      .map((u) => Number(u.id));
    const scoutSlice = combatUnits.slice(0, Math.min(2, combatUnits.length)).map((u) => Number(u.id));

    if (fastIds.length > 0 && JSON.stringify(unitGroups.raiders || []) !== JSON.stringify(fastIds)) {
      groupCriteria.set_raiders_group = `Assign ${fastIds.length} fast units (scouts/gunships/flamers/swarmers) to group "raiders".`;
      groupActions.set_raiders_group = {
        tool: 'manage_unit_group',
        args: { action: 'set', name: 'raiders', unitIds: fastIds },
      };
    }
    if (heavyIds.length > 0 && JSON.stringify(unitGroups.heavy || []) !== JSON.stringify(heavyIds)) {
      groupCriteria.set_heavy_group = `Assign ${heavyIds.length} heavy/anti-armor units (tanks/railguns/siege/rockets/walkers) to group "heavy".`;
      groupActions.set_heavy_group = {
        tool: 'manage_unit_group',
        args: { action: 'set', name: 'heavy', unitIds: heavyIds },
      };
    }
    if (scoutSlice.length > 0 && JSON.stringify(unitGroups.specops || []) !== JSON.stringify(scoutSlice)) {
      groupCriteria.set_specops_group = `Assign ${scoutSlice.length} unit(s) to dedicated objective group "specops".`;
      groupActions.set_specops_group = {
        tool: 'manage_unit_group',
        args: { action: 'set', name: 'specops', unitIds: scoutSlice },
      };
    }
    if (nonHomeIds.length > 0 && JSON.stringify(unitGroups.strike || []) !== JSON.stringify(nonHomeIds)) {
      groupCriteria.set_strike_group = `Assign ${nonHomeIds.length} mobile combat units to group "strike" (leaves nearby base-patrol UGVs un-grouped for automatic base patrol).`;
      groupActions.set_strike_group = {
        tool: 'manage_unit_group',
        args: { action: 'set', name: 'strike', unitIds: nonHomeIds },
      };
    }
    if (Object.keys(unitGroups).length > 0) {
      const firstGroup = Object.keys(unitGroups)[0];
      groupCriteria[`clear_${firstGroup}`] = `Clear group "${firstGroup}" so its units return to unassigned pool.`;
      groupActions[`clear_${firstGroup}`] = {
        tool: 'manage_unit_group',
        args: { action: 'clear', name: firstGroup },
      };
    }

    if (Object.keys(groupCriteria).length > 1) {
      questions.unit_groups = {
        type: 'choice',
        instructions:
          'Optionally create, update, or clear a named unit group to command multiple fronts independently.',
        criteria: groupCriteria,
      };
      actions.unit_groups = groupActions;
    }
  }

  // Helper to build a neutral tactical order menu for any target selector (a named group or unassigned units)
  const completedRepairBay = ownBuildings.find((b) => !b.constructing && b.type === 'repairbay') || null;
  const enemyStrikes = incomingStrikes.filter((s) => s.relation === 'enemy');
  const buildUnitOrderMenu = (
    selector: string | number[],
    members: ReadonlyArray<Record<string, unknown>>,
    qKey: string,
    label: string
  ) => {
    const unitCount = members.length;
    const crit: Record<string, string> = {
      hold: `Keep ${label} on current orders.`,
    };
    const act: Record<string, DecisionActionSpec> = {};

    let hpSum = 0;
    let maxHpSum = 0;
    let cx = 0;
    let cz = 0;
    let hasGarrisonableInfantry = false;
    for (const u of members) {
      hpSum += Number(u.hp ?? 0);
      maxHpSum += Math.max(1, Number(u.maxHp ?? 100));
      cx += Number(u.x ?? baseAnchor.x);
      cz += Number(u.z ?? baseAnchor.z);
      if (GARRISONABLE_INFANTRY_TYPES.has(String(u.type || ''))) hasGarrisonableInfantry = true;
    }
    const avgHpPct = maxHpSum > 0 ? Math.round((hpSum / maxHpSum) * 100) : 100;
    const centroid = unitCount > 0 ? { x: cx / unitCount, z: cz / unitCount } : baseAnchor;

    for (const strike of enemyStrikes) {
      const d = dist2d(centroid, strike);
      if (d <= strike.radius + 18) {
        const dx = centroid.x - strike.x;
        const dz = centroid.z - strike.z;
        const mag = Math.hypot(dx, dz) || 1;
        const dodgeX = Math.max(16, Math.min(worldSize - 16, round1(strike.x + (dx / mag) * (strike.radius + 22))));
        const dodgeZ = Math.max(16, Math.min(worldSize - 16, round1(strike.z + (dz / mag) * (strike.radius + 22))));
        crit.dodge_incoming_strike = `Move ${label} (${unitCount}) out of incoming ${strike.teamName} superweapon blast at (${strike.x}, ${strike.z}) (${strike.remainingSec}s to impact) toward (${dodgeX}, ${dodgeZ}).`;
        act.dodge_incoming_strike = {
          tool: 'issue_unit_order',
          args: { unitIds: selector, order: 'move', x: dodgeX, z: dodgeZ },
        };
        break;
      }
    }

    for (const cd of victoryCountdowns) {
      if (!cd.targetPos) continue;
      if (cd.relation === 'enemy') {
        const key = `contest_${cd.kind}`;
        if (!crit[key]) {
          crit[key] =
            `Attack-move ${label} (${unitCount}) to (${cd.targetPos.x}, ${cd.targetPos.z}) to interrupt ${cd.teamName}'s ${cd.kind} victory countdown (${cd.timeLeftSec}s left before they win).`;
          act[key] = {
            tool: 'issue_unit_order',
            args: { unitIds: selector, order: 'attackMove', x: cd.targetPos.x, z: cd.targetPos.z },
          };
        }
      } else {
        const key = `defend_${cd.kind}`;
        if (!crit[key]) {
          crit[key] =
            `Attack-move ${label} (${unitCount}) to (${cd.targetPos.x}, ${cd.targetPos.z}) to defend your ${cd.kind} objective (${cd.timeLeftSec}s left until victory).`;
          act[key] = {
            tool: 'issue_unit_order',
            args: { unitIds: selector, order: 'attackMove', x: cd.targetPos.x, z: cd.targetPos.z },
          };
        }
      }
    }

    if (combatUnderAttack) {
      const hit = underAttackBuildings[0] || combatHitUnits[0] || baseAnchor;
      crit.defend_base = `Attack-move ${label} (${unitCount}) to (${round1(Number(hit.x))}, ${round1(Number(hit.z))}) where entities are taking combat damage.`;
      act.defend_base = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: hit.x, z: hit.z },
      };
    } else if (hazardOnlyDamage) {
      crit.evacuate_hazard = `Move ${label} (${unitCount}) off corrosive Vitrix crystals / hazard ground back to safe base staging at (${round1(baseAnchor.x)}, ${round1(baseAnchor.z)}).`;
      act.evacuate_hazard = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'move', x: baseAnchor.x, z: baseAnchor.z },
      };
    }

    if (enemyUnits.length > 0) {
      const nearest = enemyUnits[0];
      crit.attack_enemy_unit = `Attack-move ${label} (${unitCount}) toward visible enemy ${nearest.type} #${nearest.id} at (${round1(Number(nearest.x))}, ${round1(Number(nearest.z))}), dist ${Math.round(dist2d(nearest, baseAnchor))}.`;
      act.attack_enemy_unit = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: nearest.x, z: nearest.z },
      };

      const enemyEco = enemyUnits.find((u) => u.type === 'harvester' || u.type === 'salvager');
      if (enemyEco) {
        crit.target_enemy_harvester = `Attack visible enemy ${enemyEco.type} #${enemyEco.id} at (${round1(Number(enemyEco.x))}, ${round1(Number(enemyEco.z))}).`;
        act.target_enemy_harvester = {
          tool: 'issue_unit_order',
          args: { unitIds: selector, order: 'attackTarget', targetId: enemyEco.id, x: enemyEco.x, z: enemyEco.z },
        };
      }
    }

    if (enemyCarriedCore) {
      crit.intercept_core_carrier = `Intercept enemy Singularity Core carrier (Team ${enemyCarriedCore.ownerTeam}) at (${round1(Number(enemyCarriedCore.x))}, ${round1(Number(enemyCarriedCore.z))}) to force a core drop.`;
      act.intercept_core_carrier =
        typeof enemyCarriedCore.carrierId === 'number' &&
        enemyUnits.some((u) => Number(u.id) === Number(enemyCarriedCore.carrierId))
          ? {
              tool: 'issue_unit_order',
              args: {
                unitIds: selector,
                order: 'attackTarget',
                targetId: enemyCarriedCore.carrierId,
                x: enemyCarriedCore.x,
                z: enemyCarriedCore.z,
              },
            }
          : {
              tool: 'issue_unit_order',
              args: { unitIds: selector, order: 'attackMove', x: enemyCarriedCore.x, z: enemyCarriedCore.z },
            };
    }

    if (avgHpPct < 65 && (completedRepairBay || dist2d(centroid, baseAnchor) > 24)) {
      const retreatPt = completedRepairBay
        ? { x: Number(completedRepairBay.x), z: Number(completedRepairBay.z) }
        : baseAnchor;
      const destLabel = completedRepairBay ? `Repair Bay #${completedRepairBay.id}` : 'home base';
      crit.retreat_to_repair = `Retreat wounded ${label} (avg ${avgHpPct}% HP) back to ${destLabel} at (${round1(retreatPt.x)}, ${round1(retreatPt.z)}) to repair.`;
      act.retreat_to_repair = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'move', x: retreatPt.x, z: retreatPt.z },
      };
    }

    if (enemyBuildings.length > 0) {
      const eb = enemyBuildings[0];
      crit.attack_enemy_building = `Attack-move ${label} (${unitCount}) toward visible enemy ${eb.type} #${eb.id} at (${round1(Number(eb.x))}, ${round1(Number(eb.z))}).`;
      act.attack_enemy_building = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: eb.x, z: eb.z },
      };
      for (const hvType of HIGH_VALUE_ENEMY_BUILDINGS) {
        const hv = enemyBuildings.find((b) => b.type === hvType && b.id !== eb.id);
        if (hv) {
          crit[`focus_enemy_${hvType}`] =
            `Focus-fire visible enemy ${hvType} #${hv.id} at (${round1(Number(hv.x))}, ${round1(Number(hv.z))}).`;
          act[`focus_enemy_${hvType}`] = {
            tool: 'issue_unit_order',
            args: { unitIds: selector, order: 'attackTarget', targetId: hv.id, x: hv.x, z: hv.z },
          };
          break;
        }
      }
    } else if (enemyGhosts.length > 0) {
      const g = enemyGhosts[0];
      crit.move_last_seen_enemy = `Attack-move ${label} (${unitCount}) to last-seen enemy position (${round1(Number(g.x))}, ${round1(Number(g.z))}).`;
      act.move_last_seen_enemy = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: g.x, z: g.z },
      };
    }

    if (openRelays.length > 0) {
      const relay = openRelays[0];
      crit.capture_relay = `Attack-move ${label} to unowned Alloy Salvage Relay #${relay.id} at (${round1(Number(relay.x))}, ${round1(Number(relay.z))}), dist ${Math.round(dist2d(relay, baseAnchor))}.`;
      act.capture_relay = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: relay.x, z: relay.z },
      };
    }

    if (groundCores.length > 0) {
      const core = groundCores[0];
      crit.pickup_core = `Order ${label} to pick up ground Singularity Core #${core.id} at (${round1(Number(core.x))}, ${round1(Number(core.z))}).`;
      act.pickup_core = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'pickupRelic', relicId: core.id },
      };
    }

    if (caches.length > 0) {
      const c = caches[0];
      crit.collect_cache = `Move ${label} onto visible Supply Cache (${c.kind}) at (${round1(Number(c.x))}, ${round1(Number(c.z))}).`;
      act.collect_cache = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'move', x: c.x, z: c.z },
      };
    }

    if (vaults.length > 0) {
      const v = vaults[0];
      crit.attack_vault = `Attack visible Data Vault #${v.id} at (${round1(Number(v.x))}, ${round1(Number(v.z))}).`;
      act.attack_vault = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackTarget', targetId: `neutral:${String(v.id)}`, x: v.x, z: v.z },
      };
    }

    if (openResonators.length > 0) {
      const res = openResonators[0];
      crit.move_resonator = `Attack-move ${label} to unowned Sacred Resonator #${res.id} at (${round1(Number(res.x))}, ${round1(Number(res.z))}).`;
      act.move_resonator = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: res.x, z: res.z },
      };
    }

    if (stealthParks.length > 0) {
      const park = stealthParks[0];
      crit.enter_stealth_park = `Move ${label} into explored Stealth Park at (${round1(Number(park.x))}, ${round1(Number(park.z))}) for concealment.`;
      act.enter_stealth_park = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'move', x: park.x, z: park.z },
      };
    }

    if (hasGarrisonableInfantry && openGarrisons.length > 0) {
      const g = openGarrisons[0];
      crit.garrison_strongpoint = `Garrison infantry from ${label} into fortified ${g.type || 'strongpoint'} #${g.id} at (${round1(Number(g.x))}, ${round1(Number(g.z))}) for cover and vision.`;
      act.garrison_strongpoint = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'garrison', strongpointId: g.id },
      };
    }

    if (intactBridges.length > 0) {
      const br = intactBridges[0];
      crit.attack_bridge = `Attack intact bridge #${br.id} at (${round1(Number(br.x))}, ${round1(Number(br.z))}) to destroy the crossing.`;
      act.attack_bridge = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackTarget', targetId: String(br.targetId), x: br.x, z: br.z },
      };
    }

    if (intactChokes.length > 0) {
      const ch = intactChokes[0];
      crit.attack_choke = `Attack intact chokepoint #${ch.id} at (${round1(Number(ch.x))}, ${round1(Number(ch.z))}) to collapse it.`;
      act.attack_choke = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackTarget', targetId: String(ch.targetId), x: ch.x, z: ch.z },
      };
    }

    if (activeTransformers.length > 0 && enemyUnits.length > 0) {
      let bestTr: Record<string, unknown> | null = null;
      let bestEnemyDist = Infinity;
      for (const tr of activeTransformers) {
        for (const eu of enemyUnits) {
          const d = dist2d(tr, eu);
          if (d < bestEnemyDist) {
            bestEnemyDist = d;
            bestTr = tr;
          }
        }
      }
      if (bestTr && bestEnemyDist <= 28) {
        crit.engage_near_transformer = `Attack-move ${label} onto active Street Transformer #${bestTr.id} at (${round1(Number(bestTr.x))}, ${round1(Number(bestTr.z))}) — visible enemy within ${Math.round(bestEnemyDist)}u (destroying it triggers an EMP burst).`;
        act.engage_near_transformer = {
          tool: 'issue_unit_order',
          args: { unitIds: selector, order: 'attackMove', x: bestTr.x, z: bestTr.z },
        };
      }
    }

    const sectors = generateMapSectors(worldSize, baseAnchor);
    for (let i = 0; i < sectors.length; i++) {
      const s = sectors[i];
      crit[`move_${s.id}`] = `Attack-move ${label} toward ${s.id.toUpperCase()} sector (${s.x}, ${s.z}).`;
      act[`move_${s.id}`] = {
        tool: 'issue_unit_order',
        args: { unitIds: selector, order: 'attackMove', x: s.x, z: s.z },
      };
    }

    if (Object.keys(crit).length > 1) {
      questions[qKey] = {
        type: 'choice',
        instructions: `Select a tactical order for ${label}.`,
        criteria: crit,
      };
      actions[qKey] = act;
    }
  };

  // -------------------------------------------------------------------------
  // 4. PARALLEL ORDERS PER ACTIVE UNIT GROUP + UNASSIGNED + SPECIALISTS
  // -------------------------------------------------------------------------
  const unitById = new Map<number, Record<string, unknown>>();
  for (const u of ownUnits) unitById.set(Number(u.id), u);

  const assignedIds = new Set<number>();
  const groupNames = Object.keys(unitGroups).slice(0, 4);
  for (let i = 0; i < groupNames.length; i++) {
    const name = groupNames[i];
    const ids = unitGroups[name] || [];
    if (ids.length === 0) continue;
    const members: Array<Record<string, unknown>> = [];
    for (let j = 0; j < ids.length; j++) {
      assignedIds.add(ids[j]);
      const u = unitById.get(ids[j]);
      if (u) members.push(u);
    }
    if (members.length === 0) continue;
    buildUnitOrderMenu(`group:${name}`, members, `group_${name}_order`, `group:${name}`);
  }

  const unassignedCombat = combatUnits.filter((u) => !assignedIds.has(Number(u.id)));
  if (unassignedCombat.length > 0) {
    buildUnitOrderMenu(
      unassignedCombat.map((u) => Number(u.id)),
      unassignedCombat,
      'unassigned_units_order',
      `unassigned combat units`
    );
  }

  // Dedicated Core Carrier control (individual unit!)
  if (coreCarriers.length > 0) {
    const carrier = coreCarriers[0];
    const socketBld = ownBuildings.find((b) => !b.constructing && (b.type === 'yard' || b.type === 'tech'));
    const cCrit: Record<string, string> = {
      hold: `Keep core carrier #${carrier.id} on current movement.`,
    };
    const cAct: Record<string, DecisionActionSpec> = {};
    if (socketBld) {
      cCrit.return_core_to_socket = `Move Singularity Core carrier #${carrier.id} to own ${socketBld.type} #${socketBld.id} at (${round1(Number(socketBld.x))}, ${round1(Number(socketBld.z))}) to socket the core.`;
      cAct.return_core_to_socket = {
        tool: 'issue_unit_order',
        args: { unitIds: [carrier.id], order: 'move', x: socketBld.x, z: socketBld.z },
      };
    }
    if (Object.keys(cCrit).length > 1) {
      questions.core_carrier_order = {
        type: 'choice',
        instructions: `Select an order for Singularity Core carrier #${carrier.id}.`,
        criteria: cCrit,
      };
      actions.core_carrier_order = cAct;
    }
  }

  // Dedicated Engineer specialist control (individual unit!)
  if (engineers.length > 0) {
    const eng = engineers[0];
    const eCrit: Record<string, string> = { hold: `Keep Engineer #${eng.id} on current order.` };
    const eAct: Record<string, DecisionActionSpec> = {};
    if (openLandmarks.length > 0) {
      const lm = openLandmarks[0];
      const lmDef = (TECH_LANDMARKS as Record<string, { name?: string; desc?: string }>)[String(lm.type || '')];
      const lmLabel = lmDef ? `${lmDef.name} (${lmDef.desc})` : String(lm.type || lm.id);
      eCrit.capture_landmark = `Send Engineer #${eng.id} to capture Tech Landmark ${lmLabel} at (${round1(Number(lm.x))}, ${round1(Number(lm.z))}).`;
      eAct.capture_landmark = {
        tool: 'issue_unit_order',
        args: { unitIds: [eng.id], order: 'capture', landmarkId: lm.id },
      };
    }
    if (destroyedBridges.length > 0) {
      const br = destroyedBridges[0];
      eCrit.hack_bridge = `Send Engineer #${eng.id} to hack and restore destroyed bridge #${br.id} at (${round1(Number(br.x))}, ${round1(Number(br.z))}).`;
      eAct.hack_bridge = {
        tool: 'use_tactical_ability',
        args: { ability: 'hack_bridge', unitIds: [eng.id], bridgeId: br.id },
      };
    }
    if (activeCryoLeaks.length > 0) {
      const leak = activeCryoLeaks[0];
      eCrit.seal_cryo_leak = `Move Engineer #${eng.id} to seal Cryo Coolant Leak at (${round1(Number(leak.x))}, ${round1(Number(leak.z))}).`;
      eAct.seal_cryo_leak = {
        tool: 'issue_unit_order',
        args: { unitIds: [eng.id], order: 'move', x: leak.x, z: leak.z },
      };
    }
    const enemyProd = enemyBuildings.find((b) => b.type === 'factory' || b.type === 'droidbay' || b.type === 'helipad');
    if (enemyProd) {
      eCrit.sabotage_factory = `Send Engineer #${eng.id} to sabotage enemy ${enemyProd.type} #${enemyProd.id}.`;
      eAct.sabotage_factory = {
        tool: 'use_tactical_ability',
        args: { ability: 'sabotage_factory', unitIds: [eng.id], buildingId: enemyProd.id },
      };
    }
    if (Object.keys(eCrit).length > 1) {
      questions.engineer_order = {
        type: 'choice',
        instructions: `Select a specialist order for Engineer #${eng.id}.`,
        criteria: eCrit,
      };
      actions.engineer_order = eAct;
    }
  }

  // Dedicated MCV expansion / base-rebuilding control
  if (mcvs.length > 0) {
    const mcv = mcvs[0];
    const mcvPos = { x: Number(mcv.x ?? baseAnchor.x), z: Number(mcv.z ?? baseAnchor.z) };
    const mCrit: Record<string, string> = {
      hold: `Keep MCV #${mcv.id} on current orders.`,
      deploy_mcv: `Deploy MCV #${mcv.id} into a Construction Yard at its current position (${round1(mcvPos.x)}, ${round1(mcvPos.z)}) to establish a base and grant build reach / pop cap.`,
    };
    const mAct: Record<string, DecisionActionSpec> = {
      deploy_mcv: { tool: 'pack_or_deploy_yard', args: { action: 'deploy_mcv', unitId: mcv.id } },
    };
    const distantScrap = scrapFields
      .filter((sf) => dist2d(sf, baseAnchor) > 30 && dist2d(sf, mcvPos) > 14)
      .sort((a, b) => dist2d(a, mcvPos) - dist2d(b, mcvPos))[0];
    if (distantScrap) {
      mCrit.move_mcv_scrap_expansion = `Drive MCV #${mcv.id} to explored expansion scrap field at (${round1(Number(distantScrap.x))}, ${round1(Number(distantScrap.z))}) before deploying a secondary base.`;
      mAct.move_mcv_scrap_expansion = {
        tool: 'issue_unit_order',
        args: { unitIds: [mcv.id], order: 'move', x: distantScrap.x, z: distantScrap.z },
      };
    }
    const expSectors = generateMapSectors(worldSize, mcvPos);
    for (let i = 0; i < expSectors.length; i++) {
      const s = expSectors[i];
      mCrit[`move_mcv_${s.id}`] =
        `Drive MCV #${mcv.id} toward ${s.id.toUpperCase()} sector (${s.x}, ${s.z}) to expand or relocate.`;
      mAct[`move_mcv_${s.id}`] = {
        tool: 'issue_unit_order',
        args: { unitIds: [mcv.id], order: 'move', x: s.x, z: s.z },
      };
    }
    questions.mcv_order = {
      type: 'choice',
      instructions: `Select a movement or deployment order for MCV #${mcv.id}.`,
      criteria: mCrit,
    };
    actions.mcv_order = mAct;
  }

  // -------------------------------------------------------------------------
  // 5. STRATEGY: Research, Orbital Launchpad, Wonder, Doctrines, Directives
  // -------------------------------------------------------------------------
  const stratCriteria: Record<string, string> = {
    none: 'Take no research, orbital, wonder, doctrine, or directive action this tick.',
  };
  const stratActions: Record<string, DecisionActionSpec> = {};

  const launchpad = ownBuildings.find((b) => b.type === 'launchpad' && !b.constructing);
  if (launchpad) {
    const stage = String(launchpad.rocketStage || 'empty');
    const orbFull = Boolean((orbital as { orbitFull?: boolean } | null)?.orbitFull);
    if (stage === 'empty' && credits >= 900 && alloy >= 220) {
      stratCriteria.launchpad_build_rocket = 'Build reusable Starship stack on Orbital Launchpad (900 cr, 220 al).';
      stratActions.launchpad_build_rocket = {
        tool: 'launchpad_action',
        args: { action: 'build_rocket', buildingId: launchpad.id },
      };
    } else if (stage === 'rocket_ready' && credits >= 325 && alloy >= 75) {
      stratCriteria.launchpad_build_sat = 'Load 5 Starshield satellites onto Starship (325 cr, 75 al).';
      stratActions.launchpad_build_sat = {
        tool: 'launchpad_action',
        args: { action: 'build_sat', buildingId: launchpad.id },
      };
    } else if (stage === 'ready_to_launch' && !orbFull) {
      stratCriteria.launchpad_launch =
        'Launch Starship (0 cr): deploys 5 Starshield satellites across 2 orbital FoW-sweep passes.';
      stratActions.launchpad_launch = {
        tool: 'launchpad_action',
        args: { action: 'launch', buildingId: launchpad.id },
      };
    }
  }

  const wonder = wondersAllowed ? ownWonderForCost : undefined;
  if (
    wonder &&
    Number(wonder.wonderStage ?? 1) < 3 &&
    credits >= wonderStageCost.vtx &&
    alloy >= wonderStageCost.alloy
  ) {
    const nextStage = Number(wonder.wonderStage ?? 1) + 1;
    stratCriteria.advance_wonder = `Advance Wonder #${wonder.id} to Stage ${nextStage}/3 (${wonderStageCost.vtx} cr, ${wonderStageCost.alloy} al): ${BUILDINGS.wonder?.desc || 'Completing Stage 3 radiates faction-wide buffs and starts Wonder Victory.'}`;
    stratActions.advance_wonder = { tool: 'advance_wonder', args: { buildingId: wonder.id } };
  }

  const hasCompletedTech = ownBuildings.some((b) => b.type === 'tech' && !b.constructing);
  const doctrines = (techOptions.doctrines || {}) as {
    activeId?: string | null;
    options?: Array<{ id: string; branch: string; name: string; desc?: string }>;
  };
  if (hasCompletedTech && !doctrines.activeId && Array.isArray(doctrines.options)) {
    for (const d of doctrines.options) {
      const docDef = (DOCTRINES as Record<string, { desc?: string }>)[d.id];
      const docDesc = d.desc || docDef?.desc || '';
      stratCriteria[`doc_${d.id}`] =
        `Select permanent faction doctrine "${d.name}" (${d.branch} branch)${docDesc ? `: ${docDesc}` : '.'}`;
      stratActions[`doc_${d.id}`] = { tool: 'choose_doctrine', args: { doctrineId: d.id } };
    }
  }

  const directives = (techOptions.directives || {}) as {
    activeId?: string | null;
    cooldownTimer?: number;
    options?: Array<{ id: string; name: string; desc?: string; unlocked: boolean }>;
  };
  if (!directives.activeId && (directives.cooldownTimer ?? 0) <= 0 && Array.isArray(directives.options)) {
    for (const d of directives.options.filter((x) => x.unlocked)) {
      const dirDef = (DIRECTIVES as Record<string, { desc?: string }>)[d.id];
      const dirDesc = d.desc || dirDef?.desc || '';
      stratCriteria[`dir_${d.id}`] = `Activate directive "${d.name}"${dirDesc ? `: ${dirDesc}` : '.'}`;
      stratActions[`dir_${d.id}`] = { tool: 'set_directive', args: { directiveId: d.id } };
    }
  }

  if ((queueLengths.research ?? 0) === 0 && allResearch.length > 0) {
    const availRes = allResearch.filter((r) => r.canQueue && !r.completed);
    for (const r of availRes) {
      const id = String(r.id);
      const def = resolveResearchDef(id, factionKey) ?? RESEARCH[id];
      const desc = String(r.desc || def?.desc || '');
      stratCriteria[`res_${id}`] =
        `Research ${r.name || def?.name || id} (${r.cost} cr${Number(r.alloyCost) ? `, ${r.alloyCost} al` : ''}): ${desc}`;
      stratActions[`res_${id}`] = { tool: 'research_tech', args: { id } };
    }
  }

  if (Object.keys(stratCriteria).length > 1) {
    questions.strategy = {
      type: 'choice',
      instructions: 'Select a research, orbital launchpad, wonder, doctrine, or directive action, or "none".',
      criteria: stratCriteria,
    };
    actions.strategy = stratActions;
  }

  // -------------------------------------------------------------------------
  // 6. UTILITY, POWERS, WORKERS, LOCKDOWN, MARKET, MCV & DIPLOMACY
  // -------------------------------------------------------------------------
  const utilCriteria: Record<string, string> = {
    none: 'Take no power, worker, repair, market, or diplomacy action this tick.',
  };
  const utilActions: Record<string, DecisionActionSpec> = {};

  if (idleHarvesters.length > 0) {
    utilCriteria.harvest_idle = `Order ${idleHarvesters.length} idle Harvester(s) to harvest nearest visible Vitrix crystals.`;
    utilActions.harvest_idle = {
      tool: 'issue_unit_order',
      args: { unitIds: idleHarvesters.map((h) => h.id), order: 'harvest' },
    };
  }
  if (idleSalvagers.length > 0 && scrapFields.length > 0) {
    const sf = scrapFields[0];
    utilCriteria.salvage_idle = `Order ${idleSalvagers.length} idle Salvager(s) to salvage scrap field at (${round1(Number(sf.x))}, ${round1(Number(sf.z))}).`;
    utilActions.salvage_idle = {
      tool: 'issue_unit_order',
      args: { unitIds: idleSalvagers.map((s) => s.id), order: 'salvage', x: sf.x, z: sf.z },
    };
  }
  if (completedYards.length > 0 && !yardUpgrade?.upgrading) {
    const packTarget = completedYards[0];
    const onlyYardNote =
      completedYards.length === 1
        ? ' (packing your only Yard temporarily drops pop cap to 0 and halts building placement until redeployed)'
        : ` (${completedYards.length} Yards owned)`;
    utilCriteria.pack_yard = `Pack Construction Yard #${packTarget.id} into a mobile MCV to relocate${onlyYardNote}.`;
    utilActions.pack_yard = { tool: 'pack_or_deploy_yard', args: { action: 'pack_yard', buildingId: packTarget.id } };
  }

  const damagedBld = ownBuildings
    .filter((b) => !b.constructing && !b.repairing && Number(b.maxHp) > 0 && Number(b.hp) / Number(b.maxHp) < 0.85)
    .sort((a, b) => Number(a.hp) / Number(a.maxHp) - Number(b.hp) / Number(b.maxHp))[0];
  if (damagedBld && credits >= 100) {
    utilCriteria.repair_building = `Enable field repair on ${damagedBld.type} #${damagedBld.id} (${Math.round((Number(damagedBld.hp) / Number(damagedBld.maxHp)) * 100)}% HP).`;
    utilActions.repair_building = { tool: 'repair_building', args: { buildingId: damagedBld.id } };
  }
  if (damagedBld && !damagedBld.lockedDown && underAttack.active) {
    utilCriteria.lockdown_building = `Activate Compound Lockdown (+60% armor) on ${damagedBld.type} #${damagedBld.id}.`;
    utilActions.lockdown_building = {
      tool: 'use_tactical_ability',
      args: { ability: 'lockdown', buildingId: damagedBld.id },
    };
  }

  // Concealed Sleeper Ambush Bunker trigger when enemies are nearby
  if (enemyUnits.length > 0) {
    const readySleeper = ownBuildings.find(
      (b) => !b.constructing && b.type === 'sleeper' && enemyUnits.some((eu) => dist2d(b, eu) <= 32)
    );
    if (readySleeper) {
      utilCriteria.spring_sleeper = `Spring camouflaged Sleeper Bunker #${readySleeper.id} (+50% opening ambush damage on nearby enemies).`;
      utilActions.spring_sleeper = {
        tool: 'use_tactical_ability',
        args: { ability: 'spring_sleeper', buildingId: readySleeper.id },
      };
    }
  }

  // Emergency Power Shedding / Restoration, Selling, Construction Cancel, Ungarrison & Rally Points
  const powerSurplus = Number(econ.powerProduced ?? 0) - Number(econ.powerConsumed ?? 0);
  if (econ.lowPower) {
    for (const pType of SHEDDABLE_POWER_BUILDINGS) {
      const onBld = ownBuildings.find((b) => !b.constructing && b.type === pType && !b.poweredOff);
      if (onBld) {
        utilCriteria[`power_down_${pType}`] =
          `Power down ${pType} #${onBld.id} to relieve brownout and keep defenses/production at full speed.`;
        utilActions[`power_down_${pType}`] = {
          tool: 'repair_building',
          args: { buildingId: onBld.id, togglePower: true },
        };
        break;
      }
    }
  } else if (powerSurplus >= 35) {
    const offBld = ownBuildings.find((b) => !b.constructing && Boolean(b.poweredOff));
    if (offBld) {
      utilCriteria[`power_up_${offBld.type}`] =
        `Restore power to offline ${offBld.type} #${offBld.id} (current surplus +${powerSurplus}).`;
      utilActions[`power_up_${offBld.type}`] = {
        tool: 'repair_building',
        args: { buildingId: offBld.id, togglePower: true },
      };
    }
  }

  const doomedBld = ownBuildings.find(
    (b) =>
      !b.constructing &&
      b.type !== 'yard' &&
      b.type !== 'wall' &&
      Number(b.maxHp) > 0 &&
      Number(b.hp) / Number(b.maxHp) < 0.35
  );
  if (doomedBld) {
    utilCriteria.sell_damaged_building = `Sell critically damaged ${doomedBld.type} #${doomedBld.id} (${Math.round((Number(doomedBld.hp) / Number(doomedBld.maxHp)) * 100)}% HP) for 50% Vitrix refund.`;
    utilActions.sell_damaged_building = { tool: 'sell_building', args: { buildingId: doomedBld.id } };
  }

  if (constructingBuildings.length > 0) {
    const cb = constructingBuildings[0];
    utilCriteria.cancel_construction = `Cancel in-progress ${cb.type} #${cb.id} construction to refund remaining credits/alloy.`;
    utilActions.cancel_construction = {
      tool: 'sell_building',
      args: { buildingId: cb.id },
    };
  }

  if (ownOccupiedGarrison) {
    utilCriteria.ungarrison_strongpoint = `Eject ${ownOccupiedGarrison.occupants} garrisoned unit(s) from strongpoint #${ownOccupiedGarrison.id} back into the field.`;
    utilActions.ungarrison_strongpoint = {
      tool: 'issue_unit_order',
      args: { unitIds: [], order: 'ungarrison', strongpointId: ownOccupiedGarrison.id },
    };
  }

  const prodBuilding = ownBuildings.find(
    (b) => !b.constructing && (b.type === 'factory' || b.type === 'droidbay' || b.type === 'helipad')
  );
  const rallyTarget = openRelays[0] || enemyBuildings[0] || enemyGhosts[0] || null;
  if (prodBuilding && rallyTarget) {
    const rx = round1((baseAnchor.x + Number(rallyTarget.x)) * 0.5);
    const rz = round1((baseAnchor.z + Number(rallyTarget.z)) * 0.5);
    utilCriteria.set_rally_forward = `Set forward rally point for ${prodBuilding.type} #${prodBuilding.id} to (${rx}, ${rz}) so newly trained units stage forward.`;
    utilActions.set_rally_forward = { tool: 'set_rally_point', args: { buildingId: prodBuilding.id, x: rx, z: rz } };
  }

  // Tier-2 Relic Drop-Bunker & Sky-Drop Pad Calldowns
  const bestClusterTarget = pickBestPowerClusterTarget(enemyUnits, enemyBuildings, enemyGhosts, victoryCountdowns);
  if (calldowns?.dropBunker?.ready) {
    const bunkerPt = underAttack.active
      ? underAttack.buildings?.[0] || baseAnchor
      : openRelays[0] || bestClusterTarget || baseAnchor;
    utilCriteria.calldown_drop_bunker = `Deploy orbital Drop-Bunker calldown at (${round1(Number(bunkerPt.x))}, ${round1(Number(bunkerPt.z))}): drops a fortified auto-turret bunker onto the battlefield (free, 75s cooldown).`;
    utilActions.calldown_drop_bunker = {
      tool: 'use_tactical_ability',
      args: { ability: 'drop_bunker', x: Number(bunkerPt.x), z: Number(bunkerPt.z) },
    };
  }
  if (calldowns?.skyDrop?.ready) {
    const podPt = bestClusterTarget || openRelays[0] || baseAnchor;
    utilCriteria.calldown_drop_pod = `Deploy Sky-Drop reinforcement pod at (${round1(Number(podPt.x))}, ${round1(Number(podPt.z))}): lands a free orbital infantry squad directly on target (90s cooldown).`;
    utilActions.calldown_drop_pod = {
      tool: 'use_tactical_ability',
      args: { ability: 'drop_pod', x: Number(podPt.x), z: Number(podPt.z) },
    };
  }

  // Commander Powers (Recon Sweep targets unexplored sectors; EMP/Catalyst target highest-value cluster)
  const readyPowers = ((techOptions.powers || []) as Array<Record<string, unknown>>).filter((p) => p.ready);
  const allSectorsMap = new Map(generateMapSectors(worldSize, { x: -999, z: -999 }).map((s) => [s.id, s]));
  const unexploredSectorPt = exploration?.unexploredSectors?.length
    ? allSectorsMap.get(exploration.unexploredSectors[0]) || null
    : null;
  for (const p of readyPowers) {
    const pId = String(p.id);
    const pDef = POWERS[pId];
    const pName = String(p.name || pDef?.name || pId);
    const pDesc = String(p.desc || pDef?.desc || '');
    if (pId === 'recon_sweep') {
      const target = unexploredSectorPt || bestClusterTarget || { x: worldSize * 0.5, z: worldSize * 0.5 };
      const targetNote = unexploredSectorPt
        ? `unexplored ${exploration!.unexploredSectors[0].toUpperCase()} sector`
        : 'contested area';
      utilCriteria.power_recon_sweep = `Trigger ${pName} on ${targetNote} (${round1(Number(target.x))}, ${round1(Number(target.z))}): ${pDesc || 'Reveals Fog of War.'}`;
      utilActions.power_recon_sweep = {
        tool: 'trigger_superweapon',
        args: { powerId: 'recon_sweep', x: target.x, z: target.z },
      };
    } else if (bestClusterTarget && (pId === 'emp_shockwave' || pId === 'catalyst_strike')) {
      utilCriteria[`power_${pId}`] =
        `Trigger ${pName} at (${bestClusterTarget.x}, ${bestClusterTarget.z}) on ${bestClusterTarget.reason}${pDesc ? `: ${pDesc}` : '.'}`;
      utilActions[`power_${pId}`] = {
        tool: 'trigger_superweapon',
        args: { powerId: pId, x: bestClusterTarget.x, z: bestClusterTarget.z },
      };
    }
  }

  // Black Market trades (strictly gated on actual sim legality: funds + free storage cap)
  const marketPrice = Number(econ.marketPrice || 0);
  const storageCap = Number(econ.storageCap || 0);
  const alloyStorageCap = Number(econ.alloyStorageCap || 0);
  if (marketPrice > 0) {
    if (credits >= marketPrice && (alloyStorageCap === 0 || alloy < alloyStorageCap)) {
      const spend = Math.round(marketPrice);
      const gateNote =
        alloyGatedUnits.length > 0
          ? ` (Alloy currently gates unlocked units: ${alloyGatedUnits.slice(0, 4).join(', ')})`
          : '';
      utilCriteria.market_buy_alloy = `Black Market: spend ${spend} Vitrix credits to buy ~100 Alloy${gateNote}.`;
      utilActions.market_buy_alloy = { tool: 'trade_alloy', args: { action: 'buy', spendCredits: spend } };
    }
    if (alloy >= 200 && (storageCap === 0 || credits < storageCap)) {
      utilCriteria.market_sell_alloy = `Black Market: sell 200 Alloy for Vitrix credits (current rate ~${Math.round(marketPrice)} cr / 100 al).`;
      utilActions.market_sell_alloy = { tool: 'trade_alloy', args: { action: 'sell', sellAlloy: 200 } };
    }
  }

  // Multiplayer Bounties & Full 6P Diplomacy (strictly gated on sim legality + 30s cooldown)
  const canDiploWith = (targetTeam: number): boolean => {
    if (!sim) return true;
    return canUseDiplomacy(sim as unknown as Parameters<typeof canUseDiplomacy>[0], localTeam, targetTeam);
  };
  const isDiploOnCooldown = (targetTeam: number): boolean => {
    const diploMap = (sim?.strategy as { diplomacy?: Record<string, { cooldown?: number }> } | null)?.diplomacy;
    if (!diploMap) return false;
    const key = localTeam < targetTeam ? `${localTeam}:${targetTeam}` : `${targetTeam}:${localTeam}`;
    return Number(diploMap[key]?.cooldown ?? 0) > 0;
  };
  const leaderRival =
    standings?.rivals
      ?.slice()
      .sort((a, b) => b.wonderStage * 10 + b.socketedCores * 4 - (a.wonderStage * 10 + a.socketedCores * 4))[0] || null;
  const bountyTargetTeam =
    leaderRival?.team ??
    (typeof enemyBuildings[0]?.team === 'number' ? Number(enemyBuildings[0].team) : null) ??
    (typeof enemyUnits[0]?.team === 'number' ? Number(enemyUnits[0].team) : null);
  if (
    typeof bountyTargetTeam === 'number' &&
    bountyTargetTeam !== localTeam &&
    credits >= 300 &&
    canDiploWith(bountyTargetTeam)
  ) {
    const existingBounty = bounties.find((b) => b.targetTeam === bountyTargetTeam)?.amount ?? 0;
    const bName = leaderRival && leaderRival.team === bountyTargetTeam ? leaderRival.name : `Team ${bountyTargetTeam}`;
    utilCriteria.post_bounty = `Post a 300 cr bounty on ${bName} (Team ${bountyTargetTeam}${existingBounty > 0 ? `, current pool ${existingBounty} cr` : ''}).`;
    utilActions.post_bounty = { tool: 'post_bounty', args: { targetTeam: bountyTargetTeam, amount: 300 } };
  }
  if (standings && standings.playersAlive >= 3 && standings.rivals.length > 0) {
    const dipCandidates = standings.rivals
      .filter((r) => canDiploWith(r.team) && !isDiploOnCooldown(r.team))
      .sort(
        (a, b) =>
          (b.diplomacy === 'war' ? 1 : 0) - (a.diplomacy === 'war' ? 1 : 0) ||
          b.wonderStage * 10 + b.socketedCores * 4 - (a.wonderStage * 10 + a.socketedCores * 4)
      )
      .slice(0, 3);
    for (const dipTarget of dipCandidates) {
      if (dipTarget.diplomacy === 'war') {
        utilCriteria[`diplomacy_ceasefire_${dipTarget.team}`] =
          `Propose ceasefire with Team ${dipTarget.team} (${dipTarget.name}, ${dipTarget.faction}).`;
        utilActions[`diplomacy_ceasefire_${dipTarget.team}`] = {
          tool: 'set_diplomacy',
          args: { targetTeam: dipTarget.team, stance: 'ceasefire' },
        };
      } else {
        utilCriteria[`diplomacy_war_${dipTarget.team}`] =
          `Declare war on Team ${dipTarget.team} (${dipTarget.name}, currently ${dipTarget.diplomacy}).`;
        utilActions[`diplomacy_war_${dipTarget.team}`] = {
          tool: 'set_diplomacy',
          args: { targetTeam: dipTarget.team, stance: 'war' },
        };
      }
    }
  }

  if (Object.keys(utilCriteria).length > 1) {
    questions.utility = {
      type: 'choice',
      instructions: 'Select a worker, repair, lockdown, commander power, black market, or bounty action, or "none".',
      criteria: utilCriteria,
    };
    actions.utility = utilActions;
  }

  return {
    ok: true,
    localTeam,
    tick: Number(match.tick || 0),
    timeSec: Math.round(Number(match.timeSec) || 0),
    questionCount: Object.keys(questions).length,
    state,
    questions,
    actions,
  };
}

export function buildDecisionSurfaceTool(ctx: DecisionSurfaceContext): WebMcpToolDefinitionLike {
  return ctx.wrapTool(
    {
      name: 'get_decision_options',
      description:
        'Return a neutral, strictly FoW-safe decision surface ({ state, questions, actions }) covering all currently legal structures, units, named unit-group actions, multi-front orders, orbital launchpad, wonders, research, powers, black market, and diplomacy — directly compatible with Decision APIs without client-side heuristics.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    async () => {
      const { sim } = ctx.requireActiveSim();
      const [snapshot, techOptions] = await Promise.all([
        Promise.resolve(ctx.getTacticalSnapshot()),
        Promise.resolve(ctx.getTechOptions()),
      ]);
      const unitGroups = ctx.listUnitGroups();
      const activePlan = ctx.getStrategicPlan ? ctx.getStrategicPlan() : null;
      const recentDecisions = ctx.getRecentDecisions ? ctx.getRecentDecisions() : [];
      return buildDecisionOptions({ snapshot, techOptions, unitGroups, sim, activePlan, recentDecisions });
    }
  );
}
