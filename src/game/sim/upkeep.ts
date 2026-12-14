import { BUILDINGS, UNITS } from '../config.js';
import type { Simulation } from '../simulation.js';

export const UPKEEP_GRACE_SEC = 30;
export const MAX_UPKEEP_SHORTFALL_SEC = 150;

export function upkeepFactor(shortfallSec = 0): number {
  const ramp = (shortfallSec - UPKEEP_GRACE_SEC) / (MAX_UPKEEP_SHORTFALL_SEC - UPKEEP_GRACE_SEC);
  return 1 - 0.2 * Math.max(0, Math.min(1, ramp));
}

// One five-hundredth of list price per minute. Free starting assets,
// walls and field reinforcements still carry a small maintenance bill.
function minuteRate(cost = 0): number {
  return Math.max(0.25, cost * 0.002);
}

export function updateUpkeep(sim: Simulation, dt: number): void {
  const seconds = Math.floor(sim.time + 1e-7) - Math.floor(sim.time - dt + 1e-7);
  if (seconds <= 0 || sim.isNetClient) return;

  const teams = sim.teams;
  for (const team of teams) team.upkeepPerMinute = 0;
  for (const b of sim.buildings) {
    if (b.hp > 0 && teams[b.team]) teams[b.team].upkeepPerMinute += minuteRate(BUILDINGS[b.type]?.cost);
  }
  for (const u of sim.units) {
    if (u.hp <= 0 || u.isDecoy || !teams[u.team]) continue;
    teams[u.team].upkeepPerMinute += minuteRate(UNITS[u.type]?.cost);
    if (u.passengers) {
      for (const p of u.passengers) {
        if (p.hp > 0 && teams[p.team]) teams[p.team].upkeepPerMinute += minuteRate(UNITS[p.type]?.cost);
      }
    }
  }
  for (const g of sim.worldMechanics?.garrisons ?? []) {
    if (g.destroyed || g.owner < 0) continue;
    for (const row of g.occupants ?? []) {
      const p = row as { team: number; type: string; hp?: number };
      if (p && (p.hp ?? 1) > 0 && teams[p.team]) teams[p.team].upkeepPerMinute += minuteRate(UNITS[p.type]?.cost);
    }
  }

  // Campaign mode disables skirmish unit/building maintenance upkeep so authored chapter budgets never bleed down.
  const isCampaignMode = Boolean(sim.campaignRuntime && (sim.map as { isCampaignMap?: boolean } | null)?.isCampaignMap);
  if (isCampaignMode) {
    for (const team of teams) {
      team.upkeepPerMinute = 0;
      team.upkeepShortfallSec = 0;
    }
    return;
  }

  for (const team of teams) {
    // Scripted forces have no operating economy. Use the saved encounter
    // roster here because lobby slot flags are absent after loading.
    const scripted = sim.tacticalGauntlet?.active && sim.tacticalGauntlet.isHostileTeam(team.id);
    if (team.defeated || team.isWaveDirector || scripted || !team.upkeepPerMinute) {
      team.upkeepPerMinute = team.upkeepShortfallSec = 0;
      continue;
    }
    const due = (team.upkeepPerMinute * seconds) / 60;
    const paid = Math.min(Math.max(0, team.credits), due);
    team.credits -= paid;
    // No debt. A funded second clears three unpaid seconds.
    const funded = seconds * (paid / due);
    team.upkeepShortfallSec = Math.min(
      MAX_UPKEEP_SHORTFALL_SEC,
      Math.max(0, team.upkeepShortfallSec + seconds - 4 * funded)
    );
  }
}
