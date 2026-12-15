import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { getAllHomeOutingSpecs, getHomeOutingSpec } from '../src/game/campaign/homes/index.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import { buildLiveCampaignScenarioDef } from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { Simulation } from '../src/game/simulation.js';
import { favorBenefits } from '../src/ui/campaignFavors.js';

test('home decisions group effects by target chapter, with no supplies on a yardless run', () => {
  for (const outing of getAllHomeOutingSpecs())
    for (const choice of outing.choices) {
      const rows = favorBenefits(choice);
      const ids = Array.from(new Set(choice.effects.flatMap((e) => e.targetMissionIds))).sort();
      assert.equal(rows.length, ids.length);
      for (const [i, id] of ids.entries()) {
        const mission = getCampaignMission(id)!;
        assert.equal(mission.commandId, outing.commandId);
        assert.equal(rows[i].chapterNumber, mission.index);
        assert.ok(rows[i].chapter.includes(mission.title));
        assert.equal(Boolean(rows[i].supplies), mission.economy.basePreset !== 'none');
        assert.equal(rows[i].details.length, choice.effects.filter((e) => e.targetMissionIds.includes(id)).length);
      }
    }
});

test('a favored route reveals the named street in tile coordinates and grants the advertised supplies', () => {
  const choice = getHomeOutingSpec('glassbone-visit-1')!.choices.find((c) => c.id === 'over-mast-uncreased')!;
  const mission = getCampaignMission('glassbone-02')!;
  const map = loadAuthoredCampaignMissionMap(mission.id);
  const start = (withFavor: boolean) =>
    new Simulation(map as unknown as Simulation['map'], {
      localTeam: 0,
      playerFaction: 'glassbone',
      aiFaction: 'ironbloom',
      enableAI: false,
      campaignScenario: buildLiveCampaignScenarioDef(mission, map, { favorEffects: withFavor ? choice.effects : [] }),
    });
  const normal = start(false),
    funded = start(true);
  const route = map.campaign.cells.C4;
  assert.ok(funded.fog.isWorldExplored(route.worldCenter.x, route.worldCenter.z));
  const [row] = favorBenefits(choice);
  assert.equal(funded.teams[0].credits - normal.teams[0].credits, 1050);
  assert.equal((funded.teams[0].alloy ?? 0) - (normal.teams[0].alloy ?? 0), 450);
  assert.equal(row.supplies, '+1,050 Vitrix · +450 Alloy');
  assert.ok(row.details.includes(mission.map.grid.C4 + ' revealed at the start'));
});
