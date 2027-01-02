import { cargoStop } from '../src/game/sim/campaignFieldOps.js';
import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { getCampaignMission } from '../src/game/campaign/catalog.js';
import { loadAuthoredCampaignMissionMap } from '../src/game/campaign/content/index.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import { buildLiveCampaignScenarioDef } from '../src/game/campaign/runtime/liveMissionBuilder.js';
import { LEGACY_LEGEND_MISSIONS } from '../src/game/campaign/runtime/legendAppearances.js';
import { CAMPAIGN_COMMAND_ORDER, type CampaignMissionId } from '../src/game/campaign/types.js';
import { Simulation } from '../src/game/simulation.js';
import { SIM_DT } from '../src/game/config.js';
import { LEGENDS } from '../src/game/legendRoster.js';

function play(id: CampaignMissionId, earned = false) {
  const mission = getCampaignMission(id)!;
  const map = loadAuthoredCampaignMissionMap(id);
  return new Simulation(map as unknown as ConstructorParameters<typeof Simulation>[0], {
    seed: map.seed,
    enableAI: false,
    weatherEnabled: false,
    localTeam: 0,
    playerFaction: mission.commandId,
    aiFaction: mission.commandId === 'aurelia' ? 'rustborn' : 'aurelia',
    campaignScenario: buildLiveCampaignScenarioDef(mission, map),
    legendSeats: earned ? { 0: { [mission.commandId]: 'second' } } : undefined,
  });
}
const checkpoint = (sim: Simulation) => sim as unknown as CampaignCheckpointSimLike;

for (const faction of CAMPAIGN_COMMAND_ORDER) {
  const mission = LEGACY_LEGEND_MISSIONS[faction];
  test(
    mission + ' brings one controllable guest on a first run and preserves the live order across a checkpoint',
    () => {
      const sim = play(mission);
      assert.equal(sim.legends.active, false);
      const initialCoreCount = sim.relics.relics.length;
      sim.step(SIM_DT);
      const hero = sim.legends.get(0)!;
      assert.equal(hero.faction, faction);
      const actor = sim.legends.unit(hero.id)!;
      assert.equal(actor.popCost, 0);
      assert.equal(actor.weapon?.damage, 12);
      assert.ok(actor.maxHp >= 1850);
      assert.equal(hero.core, 0);
      assert.equal(
        sim.campaignRuntime!.getFlag('campaign:named_unit:' + actor.id),
        LEGENDS[faction].name.toUpperCase()
      );
      assert.equal(sim.legends.canAct(0, { action: 3, coreId: 1 }), false);
      assert.equal(sim.legends.canAct(1, { action: 0 }), false);
      const act = (action: number) => sim.executeNetCommand(0, 'legend', { action, x: hero.x + 6, z: hero.z });
      switch (faction) {
        case 'ironbloom':
          assert.ok(act(1));
          assert.equal(hero.barrier, 600);
          break;
        case 'glassbone':
          assert.equal(sim.units.filter((u) => u.team === 0).length, 9);
          assert.equal(sim.campaignRuntime!.getFlag('legend:inspection'), actor.id);
          assert.ok(act(0));
          assert.ok(sim.legends.unit(hero.sensor)?.isDecoy);
          assert.ok(act(1));
          assert.ok(act(2));
          assert.equal(hero.channel?.kind, 'recall');
          break;
        case 'chitin':
          assert.ok(act(2));
          assert.ok(sim.legends.unit(hero.heart)?.isDecoy);
          break;
        case 'aurelia':
          assert.ok(act(2));
          assert.ok(hero.photo?.shields.some(([id, amount]) => id !== actor.id && amount > 0));
          break;
        case 'rustborn': {
          assert.equal(hero.parts, 4);
          const rig = sim.units.find((u) => u.team === 0 && u.type === 'towrig' && u.hp < u.maxHp)!;
          assert.ok(rig);
          assert.ok(act(0));
          sim.step(SIM_DT);
          assert.equal(rig.hp, rig.maxHp);
          assert.equal(hero.parts, 3);
          break;
        }
      }
      actor.hp -= 37;
      const raw = serializeCampaignCheckpointBundle(
        captureCampaignCheckpointBundle(checkpoint(sim), { checkpointId: mission + ':legend' })
      );
      const resumed = play(mission, true);
      assert.ok(restoreCampaignCheckpointBundle(checkpoint(resumed), raw, { expectedMissionId: mission }).ok);
      assert.deepEqual(resumed.legends.serialize(), sim.legends.serialize());
      assert.equal(resumed.legends.unit(hero.id)?.hp, actor.hp);
      resumed.step(SIM_DT);
      assert.equal(resumed.legends.roster.length, 1);
      assert.equal(resumed.legends.get(0)?.id, hero.id);
      assert.equal(resumed.relics.relics.length, initialCoreCount);
      assert.equal(resumed.legends.socket(resumed.legends.get(0)!), undefined);
    }
  );
}

test('profile seats cannot bring a Legend into an earlier story chapter', () => {
  for (const faction of CAMPAIGN_COMMAND_ORDER) {
    const sim = play(`${faction}-01`, true);
    sim.step(SIM_DT);
    assert.equal(sim.legends.active, false);
    assert.equal(sim.executeNetCommand(0, 'legend', { action: 0 }), false);
  }
});
test('losing a guest leaves a recovery marker and does not introduce a second one', () => {
  const sim = play('ironbloom-09');
  sim.step(SIM_DT);
  const hero = sim.legends.get(0)!;
  const unit = sim.legends.unit(hero.id)!;
  unit.hp = 0;
  sim.legends.onDeath(unit);
  for (let i = 0; i < 6; i++) sim.step(SIM_DT);
  assert.equal(sim.legends.roster.length, 1);
  assert.equal(hero.id, 0);
  assert.ok(hero.reviveAt > sim.time);
  assert.equal(sim.legends.canAct(0, { action: 1, x: hero.x, z: hero.z + 4 }), false);
});

test('the gate protects the Bell while a real crew member takes custody', () => {
  const sim = play('ironbloom-09');
  sim.step(SIM_DT);
  const warden = sim.legends.get(0)!;
  const actor = sim.legends.unit(warden.id)!;
  const engine = sim.campaignRuntime!;
  const order = engine.definition.objectives.find((o) => o.kind === 'relay_handoff')!;
  const field = sim as Parameters<typeof cargoStop>[0];
  const stop = field.map.campaign.cells.E5.worldCenter;
  const handoff = () => cargoStop(field, engine.getState(), order, ['E5', 'C1'], SIM_DT);
  actor.x = stop.x;
  actor.z = stop.z;
  const dummy = sim.spawnUnit(0, 'scout', stop.x, stop.z)!;
  dummy.isDecoy = true;
  handoff();
  assert.ok(!engine.getFlag('cargo:unit'));
  const striker = sim.units.find((u) => u.team === 0 && u.type === 'droid')!;
  striker.x = stop.x;
  striker.z = stop.z;
  handoff();
  assert.equal(engine.getFlag('cargo:unit'), striker.id);
  assert.equal(warden.core, 0);
});
