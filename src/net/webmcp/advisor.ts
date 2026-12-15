/**
 * Zero-cheat tactical advisor (`get_advice`) for WebMCP (`src/net/webmcp/advisor.ts`).
 *
 * Evaluates strictly local-team visible state (economy, own buildings/units, FoW-filtered enemies,
 * underAttack, and visible objectives) and returns 1-3 prioritized, actionable recommendations.
 */

import type { VisibleSnapshot, WebMcpSimLike } from '../webmcp.js';

export interface AdviceItem {
  priority: 'critical' | 'high' | 'medium' | 'low';
  category: 'defense' | 'objective' | 'economy' | 'production' | 'tech' | 'scouting';
  action: string;
  reason: string;
  suggestedTool?: string;
  suggestedArgs?: Record<string, unknown>;
}

export function buildTacticalAdvice(params: {
  sim: WebMcpSimLike;
  localTeam: number;
  snap: VisibleSnapshot;
  underAttack: {
    active: boolean;
    buildings?: Array<{ id: number; type: string; x: number; z: number; hp: number }>;
    units?: Array<{ id: number; type: string; x: number; z: number; hp: number }>;
  };
}): {
  ok: true;
  tick: number;
  localTeam: number;
  adviceCount: number;
  advice: AdviceItem[];
} {
  const { sim, localTeam, snap, underAttack } = params;
  const ts = sim.teams?.[localTeam];
  const ownUnits = snap.ownUnits.filter((u) => u.isOwn);
  const ownBuildings = snap.ownBuildings.filter((b) => b.isOwn);
  const combatUnits = ownUnits.filter(
    (u) =>
      u.type !== 'harvester' &&
      u.type !== 'salvager' &&
      u.type !== 'mcv' &&
      u.type !== 'logistics' &&
      u.type !== 'leviathan'
  );
  const harvesters = ownUnits.filter((u) => u.type === 'harvester');
  const yard = ownBuildings.find((b) => b.type === 'yard') || ownBuildings[0] || null;
  const hasPower = ownBuildings.some((b) => b.type === 'power');
  const hasRefinery = ownBuildings.some((b) => b.type === 'refinery');
  const hasDroidbay = ownBuildings.some((b) => b.type === 'droidbay');
  const hasFactory = ownBuildings.some((b) => b.type === 'factory');
  const hasTurret = ownBuildings.some((b) => b.type === 'turret' || b.type === 'aa_turret');
  const pop = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(localTeam) : { used: 0, queued: 0, cap: 32 };
  const credits = Math.floor(ts?.credits ?? 0);
  const alloy = Math.floor(ts?.alloy ?? 0);

  const items: AdviceItem[] = [];

  // 1. Escort any own Singularity Core carrier back to Yard/Tech Lab
  const carrier = ownUnits.find((u) => u.type !== 'leviathan' && u.hasRelicId != null);
  const socketTarget = ownBuildings.find((b) => !b.constructing && (b.type === 'yard' || b.type === 'tech'));
  if (carrier && socketTarget) {
    items.push({
      priority: 'critical',
      category: 'objective',
      action: `Escort Singularity Core carrier #${carrier.id} to ${socketTarget.type} #${socketTarget.id}`,
      reason: 'Socketing a Singularity Core grants permanent tier bonuses and prevents losing the core in combat.',
      suggestedTool: 'issue_unit_order',
      suggestedArgs: { unitIds: [carrier.id], order: 'move', x: socketTarget.x, z: socketTarget.z },
    });
  }

  // 2. Defend base under attack
  if (underAttack.active && (underAttack.buildings?.length || 0) > 0) {
    const hitBld = underAttack.buildings![0];
    items.push({
      priority: 'critical',
      category: 'defense',
      action: `Defend ${hitBld.type} #${hitBld.id} under attack at (${hitBld.x}, ${hitBld.z})`,
      reason: `Base structure ${hitBld.type} is taking fire (${hitBld.hp} HP remaining).`,
      suggestedTool: combatUnits.length > 0 ? 'issue_unit_order' : 'place_building',
      suggestedArgs:
        combatUnits.length > 0
          ? { unitIds: 'army', order: 'attackMove', x: hitBld.x, z: hitBld.z }
          : { type: 'turret', autoPlaceNearBase: true, near: { x: hitBld.x, z: hitBld.z }, maxRadius: 8 },
    });
  }

  // 3. Fix low power
  if (ts?.lowPower) {
    items.push({
      priority: 'high',
      category: 'economy',
      action: 'Build a Turbine Plant (power) immediately',
      reason: `Low power (${ts.powerProduced ?? 0}/${ts.powerConsumed ?? 0}) slows all production and disables defenses.`,
      suggestedTool: 'place_building',
      suggestedArgs: { type: 'power', autoPlaceNearBase: true },
    });
  }

  // 4. Replace missing harvesters
  if (hasRefinery && harvesters.length === 0 && credits >= 900) {
    items.push({
      priority: 'high',
      category: 'economy',
      action: 'Train a replacement Harvester',
      reason: 'You have a Refinery but 0 active Harvesters; Vitrix credit income has stalled.',
      suggestedTool: 'train_unit',
      suggestedArgs: { type: 'harvester', count: 1 },
    });
  } else if (harvesters.some((h) => h.isIdle)) {
    const idleHarv = harvesters.find((h) => h.isIdle)!;
    items.push({
      priority: 'high',
      category: 'economy',
      action: `Reassign idle Harvester #${idleHarv.id} to visible Vitrix crystals`,
      reason: 'An idle Harvester generates zero income.',
      suggestedTool: 'issue_unit_order',
      suggestedArgs: { unitIds: [idleHarv.id], order: 'harvest' },
    });
  }

  // 5. Capture unowned explored Alloy Salvage Relay
  const openRelay = snap.visibleObjectives.salvageNodes.find((n) => n.owner !== localTeam);
  if (openRelay && combatUnits.length > 0) {
    items.push({
      priority: 'high',
      category: 'objective',
      action: `Capture Alloy Salvage Relay #${openRelay.id} at (${openRelay.x}, ${openRelay.z})`,
      reason: 'Salvage Relays are the primary source of passive Alloy/sec (Smelters generate 0 passive Alloy).',
      suggestedTool: 'issue_unit_order',
      suggestedArgs: { unitIds: [combatUnits[0].id], order: 'attackMove', x: openRelay.x, z: openRelay.z },
    });
  }

  // 6. Pick up ground Singularity Core
  const groundCore = snap.visibleRelics.find((r) => r.state === 'ground');
  if (groundCore && combatUnits.length > 0) {
    items.push({
      priority: 'high',
      category: 'objective',
      action: `Claim ground Singularity Core #${groundCore.id} at (${groundCore.x}, ${groundCore.z})`,
      reason: 'Ground Singularity Core is exposed and available for pickup.',
      suggestedTool: 'issue_unit_order',
      suggestedArgs: { unitIds: [combatUnits[0].id], order: 'pickupRelic', relicId: groundCore.id },
    });
  }

  // 7. Opening build order / tech progression
  if (!hasPower && credits >= 550) {
    items.push({
      priority: 'medium',
      category: 'economy',
      action: 'Place your first Turbine Plant (power)',
      reason: 'Opening power prevents brownouts when Refinery and production structures come online.',
      suggestedTool: 'place_building',
      suggestedArgs: { type: 'power', autoPlaceNearBase: true },
    });
  } else if (!hasRefinery && credits >= 2000) {
    items.push({
      priority: 'medium',
      category: 'economy',
      action: 'Place a Vitrix Refinery (refinery)',
      reason: 'Refineries grant +1500 credit cap and include 1 free Harvester.',
      suggestedTool: 'place_building',
      suggestedArgs: { type: 'refinery', autoPlaceNearBase: true },
    });
  } else if (!hasDroidbay && credits >= 600) {
    items.push({
      priority: 'medium',
      category: 'production',
      action: 'Build an Infantry Barracks (droidbay)',
      reason: 'Enables early defenders, scouts, and relay capture squads.',
      suggestedTool: 'place_building',
      suggestedArgs: { type: 'droidbay', autoPlaceNearBase: true },
    });
  } else if (!hasFactory && hasRefinery && credits >= 1600) {
    items.push({
      priority: 'medium',
      category: 'tech',
      action: 'Build a War Factory (factory)',
      reason: 'Unlocks armored vehicles, replacement Harvesters, and anti-armor firepower.',
      suggestedTool: 'place_building',
      suggestedArgs: { type: 'factory', autoPlaceNearBase: true },
    });
  } else if (!hasTurret && hasDroidbay && credits >= 650 && yard) {
    items.push({
      priority: 'medium',
      category: 'defense',
      action: 'Place a perimeter Defense Turret (turret)',
      reason: 'A single turret deters early raids and buys time for defenders to respond.',
      suggestedTool: 'place_building',
      suggestedArgs: { type: 'turret', autoPlaceNearBase: true, near: { x: yard.x, z: yard.z }, maxRadius: 10 },
    });
  }

  // 8. Population cap upgrade
  if (
    yard &&
    (yard.yardTier || 1) < 4 &&
    pop.cap > 0 &&
    pop.used + pop.queued >= pop.cap - 4 &&
    credits >= 800 &&
    alloy >= 250
  ) {
    items.push({
      priority: 'medium',
      category: 'production',
      action: `Upgrade Construction Yard #${yard.id} to Tier ${(yard.yardTier || 1) + 1}`,
      reason: `Population is nearly full (${pop.used + pop.queued}/${pop.cap}).`,
      suggestedTool: 'upgrade_yard',
      suggestedArgs: { buildingId: yard.id },
    });
  }

  // 9. Train combat units or scout if everything else is healthy
  if (items.length === 0) {
    if (combatUnits.length < 6 && (hasFactory || hasDroidbay)) {
      items.push({
        priority: 'low',
        category: 'production',
        action: hasFactory ? 'Train Tanks (tank) to expand your army' : 'Train Combat Droids (droid)',
        reason: `Standing army is small (${combatUnits.length} combat units).`,
        suggestedTool: 'train_unit',
        suggestedArgs: { type: hasFactory ? 'tank' : 'droid', count: 2 },
      });
    } else {
      items.push({
        priority: 'low',
        category: 'scouting',
        action: 'Call get_map_objectives to inspect unexplored scoutFrontiers and send scouts',
        reason: 'Maintain map vision over Singularity Cores, Alloy Salvage Relays, and enemy approaches.',
        suggestedTool: 'get_map_objectives',
        suggestedArgs: {},
      });
    }
  }

  const top = items.slice(0, 3);
  return {
    ok: true,
    tick: snap.tick,
    localTeam,
    adviceCount: top.length,
    advice: top,
  };
}
