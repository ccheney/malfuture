/**
 * Strategic Game Rules & Mechanics Reference for WebMCP Agents (`src/net/webmcp/gameRules.ts`).
 *
 * Gives AI commanders a concise, accurate, zero-cheat briefing on every core mechanic so they can
 * infer winning strategy: Singularity Cores (socketing tiers, escort rules, Ascendance Victory),
 * Alloy economy (Alloy Salvage Relays + Scrap Fields + Black Market), Construction Yard tiers,
 * map objectives, doctrines/directives, and coordinate/tool usage.
 */

import { TILE_SIZE } from '../../engine/math.js';
import { FACTIONS, FACTION_ORDER, UNITS, UNIT_ORDER, YARD_TIERS } from '../../game/config.js';
import { ASCENDANCE_DURATION, RELIC_CARRIER_SPEED_MULT, RELIC_REVEAL_TIME } from '../../game/relicSystem.js';
import type { WebMcpSimLike } from '../webmcp.js';
import { resolveUnitRole } from './unitTelemetry.js';

function buildUnitCounterMatrix() {
  return UNIT_ORDER.map((id) => UNITS[id])
    .filter((def): def is NonNullable<typeof def> => Boolean(def))
    .map((def) => {
      const w = def.weapon;
      const strongAgainst: string[] = [];
      if (w?.bonusVsDroid && w.bonusVsDroid > 1.05) strongAgainst.push('infantry');
      if (w?.bonusVsVehicle && w.bonusVsVehicle > 1.05) strongAgainst.push('armor');
      if (w?.bonusVsAir && w.bonusVsAir > 1.05) strongAgainst.push('air');
      if (w?.bonusVsBuilding && w.bonusVsBuilding > 1.05) strongAgainst.push('buildings');
      if (w?.canHitAir && !strongAgainst.includes('air')) strongAgainst.push('air (can hit)');
      return {
        id: def.id,
        role: resolveUnitRole(def.id, def),
        cost: def.cost,
        alloyCost: def.alloyCost || 0,
        hp: def.hp,
        range: w?.range ?? 0,
        canHitAir: Boolean(w?.canHitAir),
        strongAgainst,
      };
    });
}

function buildFactionCheatSheet(targetFaction?: string | null) {
  const keys =
    targetFaction && FACTIONS[targetFaction] ? [targetFaction] : FACTION_ORDER.filter((id) => Boolean(FACTIONS[id]));
  return keys.map((id) => {
    const f = FACTIONS[id];
    const traits: string[] = [];
    if ((f.hpMult ?? 1) !== 1) traits.push(`${Math.round(((f.hpMult ?? 1) - 1) * 100)}% HP`);
    if ((f.damageMult ?? 1) !== 1) traits.push(`${Math.round(((f.damageMult ?? 1) - 1) * 100)}% damage`);
    if ((f.speedMult ?? 1) !== 1) traits.push(`${Math.round(((f.speedMult ?? 1) - 1) * 100)}% speed`);
    if ((f.costMult ?? 1) !== 1) traits.push(`${Math.round(((f.costMult ?? 1) - 1) * 100)}% cost`);
    if ((f.buildSpeedMult ?? 1) !== 1) traits.push(`${Math.round(((f.buildSpeedMult ?? 1) - 1) * 100)}% build speed`);
    if ((f.harvestMult ?? 1) !== 1) traits.push(`${Math.round(((f.harvestMult ?? 1) - 1) * 100)}% harvest yield`);
    if (f.vitrixImmune) traits.push('Vitrix radiation immune');
    return {
      id: f.id,
      name: f.name,
      tagline: f.tagline,
      traits,
      openingBuildOrder: [
        '1. Place Turbine (power) + send starting scout/units to capture nearest Alloy Salvage Relay.',
        '2. Place Barracks (droidbay) and train 3-4 droids/rockets for relay control and early raid defense.',
        '3. Place Vitrix Refinery (refinery) for a second Harvester, then War Factory (factory) + 1 Defense Turret (turret).',
        '4. Transition into Tanks/Anti-Air/Siege, grab Singularity Cores (escort carriers to Yard/Tech Lab), and upgrade Yard before hitting pop cap.',
      ],
    };
  });
}

export function buildGameRulesBrief(sim?: WebMcpSimLike | null, localTeam = 0, opts: { faction?: string | null } = {}) {
  const mutators = (sim?.mutators || {}) as Record<string, unknown>;
  const gameMode = sim?.gameMode || 'skirmish';
  const relicsEnabled = mutators.relics !== false;
  const relicVictoryEnabled = mutators.relicVictory !== false;
  const sacredVictoryEnabled = mutators.sacredVictory !== false;
  const yardPopCaps = Object.entries(YARD_TIERS).map(([tierKey, t]) => ({
    tier: Number(tierKey),
    popCap: t.popCap,
    cost: t.cost,
    alloyCost: t.alloyCost,
  }));

  const ts = localTeam >= 0 ? sim?.teams?.[localTeam] : null;
  const ownRelicBonuses = localTeam >= 0 && sim?.relics?.getTeamBonuses ? sim.relics.getTeamBonuses(localTeam) : null;

  return {
    ok: true,
    gameMode,
    activeMutators: mutators,
    coordinates: {
      tileSizeWorld: TILE_SIZE,
      tip: 'move, attackMove, and patrol accept EITHER world (x, z) OR tile (tx, tz) coordinates. Buildings place at integer tile (tx, tz) or autoPlaceNearBase: true (with optional near anchor).',
    },
    strategicPriorities: [
      'EARLY GAME ECONOMY (CRITICAL): Your Construction Yard trickles 0.5 Alloy/s and Alloy Smelters only smelt overflow VTX (4 VTX : 1 Alloy, up to 1 Alloy/s each, while VTX storage is 90% full or more). Immediately send your starting scout/droids out to explore and CAPTURE Alloy Salvage Relays (salvageNodes) by moving any unit within 7.5 world units for free passive Alloy/sec. Also train Salvagers to harvest Scrap Fields or use trade_alloy when needed.',
      'SINGULARITY CORES (MASSIVE BONUSES & VICTORY): Whenever a Singularity Core (relic) is visible or exposed on the ground, send units immediately with pickupRelic (or move within 3.0 world units). As soon as ANY own unit has hasRelicId != null (carryingRelicUnitIds in get_tactical_snapshot), IMMEDIATELY ESCORT THAT CARRIER BACK TO YOUR CONSTRUCTION YARD (yard) OR RESONANCE LAB (tech) to socket it (auto-sockets within 3.6 world units). Carriers move 35% slower and drop the core on death — NEVER march a core carrier into an enemy base!',
      'DENY ENEMY CORES: Intercept enemy core carriers (state: "carried") to force a drop and steal the core. Destroy enemy Construction Yards or Resonance Labs holding socketed cores to dislodge them and stop Ascendance Victory.',
      'POWER & POP CAP: Keep powerProduced >= powerConsumed (low power slows production and disables defenses/superweapons). Upgrade your Construction Yard (upgrade_yard) to raise population cap (32 -> 56 -> 84 -> 120).',
      'MAP OBJECTIVES: Walk over Supply Caches for instant crates; attack Data Vaults to crack them open; send Engineers with order "capture" to claim Tech Landmarks; garrison infantry in Garrisons for cover/vision; claim Sacred Resonators if sacredVictory is active.',
    ],
    mechanics: {
      economy: {
        vitrixCredits: 'Harvested from crystal fields by Harvesters and refined at Refineries.',
        alloy:
          'Construction Yards trickle 0.5 Alloy/s. Each Alloy Smelter smelts overflow VTX into Alloy (4 VTX : 1 Alloy, up to 1 Alloy/s) only while VTX storage is 90% full or more, never below that line. Acquire more Alloy via: (1) Capturing Alloy Salvage Relays (park any unit within 7.5 world units until captured for continuous passive Alloy/sec), (2) Harvesting Scrap Fields and battlefield wreckage with Salvager units, or (3) Buying/selling on the Black Market (trade_alloy).',
        power:
          'Turbines (power) generate power. Low power slows unit/building production and disables defenses & Catalyst Strike.',
        yardTiers: yardPopCaps,
      },
      singularityCores: {
        enabled: relicsEnabled,
        ascendanceVictoryEnabled: relicVictoryEnabled,
        globalRevealTimeSec: RELIC_REVEAL_TIME,
        ascendanceCountdownSec: ASCENDANCE_DURATION,
        carrierSpeedMult: RELIC_CARRIER_SPEED_MULT,
        howToPickup:
          'Move any ground unit within 3.0 world units of a ground core, or call issue_unit_order with order: "pickupRelic" and relicId.',
        howToSocket:
          'Move the carrier unit (hasRelicId != null) within 3.6 world units of your own completed Construction Yard (yard) or Resonance Lab (tech). It sockets automatically on arrival.',
        tiers: [
          {
            cores: 1,
            name: 'Tier 1 — Industrial Overdrive',
            effect: '+15% Vitrix & Alloy harvest yield and +20% build/production speed.',
          },
          {
            cores: 2,
            name: 'Tier 2 — Faction Apex Protocol',
            effect:
              'Unlocks major faction-wide combat bonuses (e.g. +20% armor & siege splash, +1 beam chain bounce, 2x regen & death sporelings, orbital drop-bunker).',
          },
          {
            cores: 3,
            name: 'Tier 3 — Singularity Supercharge & Ascendance Victory',
            effect:
              '-35% superweapon cooldown, +25% defense damage & fire rate, and starts the Ascendance Victory countdown if relicVictory is enabled.',
          },
        ],
        ...(ownRelicBonuses
          ? {
              yourCurrentCores: ownRelicBonuses.coreCount ?? 0,
              yourCurrentTier: ownRelicBonuses.tier ?? 0,
              yourActiveEffects: ownRelicBonuses.activeEffects ?? [],
            }
          : {}),
      },
      mapObjectives: {
        salvageNodes:
          'Explored Alloy Salvage Relays stay visible in get_tactical_snapshot & get_map_objectives. Move any unit within 7.5 world units and hold briefly to capture for passive Alloy/sec.',
        scrapFields: 'Order a Salvager (order: "salvage") to gather Alloy from scrap fields and wreckage.',
        cachesAndVaults: 'Move any unit onto Supply Caches to collect bonuses; attack Data Vaults to crack them open.',
        techLandmarks:
          'Send an Engineer (order: "capture", landmarkId) to capture neutral Tech Landmarks for passive buffs.',
        garrisons:
          'Use order: "garrison" with infantry (droid/rocket/sapper) for fortified fire positions; "ungarrison" to exit.',
        sacredResonators: sacredVictoryEnabled
          ? 'Hold all Sacred Resonators to trigger Sacred Victory countdown.'
          : 'Sacred Victory mutator is disabled in this match.',
        doctrinesAndDirectives:
          'Use choose_doctrine to lock in a faction specialization and set_directive to activate researched corporate edicts (inspect unlocked options in get_tech_and_build_options).',
      },
    },
    ...(ts ? { yourFaction: ts.faction } : {}),
    practiceMode:
      'Solo skirmish (configure_skirmish + start_skirmish on the home screen) runs against the built-in AI with the exact same tactical WebMCP tool interface for offline iteration.',
    factionCheatSheet: buildFactionCheatSheet(opts.faction ?? ts?.faction ?? null),
    unitCounterMatrix: buildUnitCounterMatrix(),
    recommendedTurnLoop: [
      '1. Call get_tactical_snapshot({ compact: true }) once to establish baseline, then poll get_tactical_delta({ sinceTick }) every 2-5 seconds for compact raids, losses, enemy sightings, and unit movement changes.',
      '2. Check objectives.carryingRelicUnitIds first: if non-empty, immediately move those carriers to your own Yard or Tech Lab to socket!',
      '3. Check objectives.relics for any state: "ground" cores or enemy carriers to grab/intercept, and objectives.salvageNodes for unowned relays to capture early.',
      '4. Use manage_unit_group to keep separate "defense" and "strike" squads, and find_placement({ type, near, maxResults: 4, maxRadius: 10 }) for defensive bunkers/turrets.',
      '5. Use place_building, train_unit, research_tech, upgrade_yard, set_rally_point, repair_building, get_advice, and issue_unit_order (supports world x/z OR tile tx/tz, plus "army" or "group:<name>").',
    ],
  };
}
