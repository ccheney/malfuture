import { TILE_SIZE } from '../../engine/math.js';
import { campaignLegendMission } from '../campaign/runtime/legendAppearances.js';
import { missionScript } from '../campaign/runtime/missionScript.js';
import { UNITS } from '../config.js';
import { LEGENDS } from '../legendRoster.js';
import type { CampaignGameMap } from '../map/campaign/types.js';
import type { Simulation, SimUnitState } from '../simulation.js';
import { initWar, stepWar } from './operations/war/index.js';
import { initWarHome, stepWarHome } from './operations/warHome.js';
import { resolveClearCampaignPos } from './operations/encounter.js';

export function isCampaignSim(sim: Simulation): sim is Simulation & { map: CampaignGameMap } {
  return Boolean(sim.campaignRuntime && (sim.map as { isCampaignMap?: boolean } | null)?.isCampaignMap);
}

export function emitCampaignNotice(sim: Simulation, text: string, x: number, z: number): void {
  // One navigable event in the standard alert feed. World labels already mark the location.
  sim.pushAlert?.('campaign', text, x, z, 0);
}

export function registerNamedHeroUnit(sim: Simulation, unit: SimUnitState | null | undefined, rawLabel: string): void {
  if (!unit || !sim.campaignRuntime) return;
  const cleaned = rawLabel
    .replace(/\s*\([^)]*\)\s*/g, '')
    .trim()
    .toUpperCase()
    .slice(0, 38);
  if (!cleaned) return;
  sim.campaignRuntime.setFlag(`campaign:named_unit:${unit.id}`, cleaned);
}

// The first playable step follows the briefing and precedes the arrival
// checkpoint. A disabled guest still has a roster slot, including on retry.
function introduceLegend(sim: Simulation & { map: CampaignGameMap }) {
  const engine = sim.campaignRuntime!;
  const { id, commandId } = engine.definition;
  if (
    sim.legends.active ||
    !campaignLegendMission(engine) ||
    sim.map.campaign.spec.missionId !== id ||
    sim.teams[0]?.faction !== commandId
  )
    return;
  const squad = sim.units.filter(
    (u) =>
      u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && !u.flying && u.type !== 'harvester' && u.type !== 'salvager'
  );
  const tractor = commandId === 'rustborn' ? squad.find((u) => u.type === 'towrig') : undefined;
  const lead = tractor ?? squad[0];
  if (!lead) return;
  // Stay in support range of the formation, with room to select the Legend.
  const [x, z] = resolveClearCampaignPos(sim, lead.x, lead.z, UNITS.scout.radius + TILE_SIZE / 2);
  const inspection = sim.legends.unit(Number(engine.getFlag('legend:inspection')));
  const guest = sim.legends.joinStory({ x, z }, inspection);
  if (!guest) return;
  if (id === 'rustborn-08' && tractor && sim.tick <= 2) {
    // The workshop has a real job on arrival. One repair restores the
    // damage, and ignoring it still leaves both tractors fully mobile.
    tractor.hp = Math.min(tractor.hp, tractor.maxHp - 50);
  }
  const name = LEGENDS[commandId].name;
  engine.setFlag('legend:arrival', sim.time);
  emitCampaignNotice(sim, name + ' joined the crew', guest.x, guest.z);
}

export function initCampaignStartingForces(sim: Simulation): boolean {
  if (!isCampaignSim(sim)) return false;
  if (initWarHome(sim) || initWar(sim)) return true;
  return missionScript(sim.campaignRuntime!.definition)?.deploy(sim) ?? false;
}

export function stepCampaignMissionRuntime(sim: Simulation, dt: number): void {
  if (!isCampaignSim(sim) || sim.gameOver) return;
  const engine = sim.campaignRuntime!;
  if (engine.getState().outcome !== 'running' || engine.briefingPaused) return;

  if (stepWarHome(sim)) return;
  introduceLegend(sim);
  if (!stepWar(sim, dt)) missionScript(engine.definition)?.step(sim, dt);
}
