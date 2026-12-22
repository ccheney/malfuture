import type { CampaignRuntimeObjectiveDef, CampaignRuntimeStateSnapshot } from '../../campaign/runtime/types.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import { SURVEY_GRID_COORDS } from '../../campaign/types.js';
import type { Field, OperationGoal } from './types.js';

// Only small, deterministic scenario flags cross the checkpoint boundary.
// Never store unit objects, closures, or an extra mutable objective state here.
export function runOperation(
  goal: OperationGoal,
  sim: Field,
  def: CampaignRuntimeObjectiveDef,
  state: CampaignRuntimeStateSnapshot,
  dt: number,
  hostile: (coord: SurveyGridCoord, radius?: number) => boolean
) {
  const engine = sim.campaignRuntime!;
  const flag = (key: string, value: string | boolean) => {
    if (engine.getFlag(key) !== value) engine.setFlag(key, value);
  };
  const visited = (c: SurveyGridCoord) => 'obj:' + def.id + ':coord:' + c;
  const key = 'stage:' + def.id;
  const pos = (c: SurveyGridCoord) => sim.map.campaign.cells[c].worldCenter;
  return goal.step({
    sim,
    engine,
    def,
    state,
    dt,
    hostile,
    visited: (c) => engine.getFlag(visited(c)) === true,
    visit: (c) => flag(visited(c), true),
    crew(c, radius = 10.5, workers = false) {
      const p = pos(c);
      return sim.units.filter(
        (u) =>
          !u.dead &&
          u.team === 0 &&
          u.hp > 0 &&
          !u.isDecoy &&
          !u.garrisonedIn &&
          (workers || (u.type !== 'harvester' && u.type !== 'salvager')) &&
          (u.x - p.x) ** 2 + (u.z - p.z) ** 2 <= radius * radius
      );
    },
    say(c, line) {
      const p = pos(c);
      sim.pushAlert('campaign', line, p.x, p.z, 0);
    },
    guide(text, metric = '', markers) {
      flag(key, text);
      flag(key + ':count', metric);
      if (!markers && !engine.getFlag(key + ':marked')) return;
      flag(key + ':marked', !!markers);
      if (!markers) return;
      for (const c of SURVEY_GRID_COORDS) {
        const site = key + ':' + c;
        const order = markers.find((m) => m[0] === c)?.[1];
        if (order !== undefined || engine.getFlag(site)) flag(site, order ?? '');
      }
    },
  });
}
