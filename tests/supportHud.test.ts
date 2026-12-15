import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { UNITS } from '../src/game/config.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { Simulation } from '../src/game/simulation.js';
import type { SimulationLike } from '../src/game/types.js';
import { HUDController, getEffectiveItemCost, type HudSimLike } from '../src/ui/hud.js';
import { logisticsBays } from '../src/ui/supportHud.js';
import { must, relicsOf } from './simBatchHelpers.js';

const setup = (relics = true) =>
  new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 31781,
    playerFaction: 'ironbloom',
    mutators: { relics },
  });

test('all three bays report individual flight, power, work and replacement status without changing simulation state', () => {
  const rig = { id: 12, logisticsSlots: [180, 84, 0], logisticsCooldown: 2, logisticsRebuild: 3.5, empTimer: 0 };
  const flight = [
    { ownerUnitId: 41, slotIndex: 0, hp: 90, beamActive: true },
    { ownerUnitId: 12, slotIndex: 1, hp: 84, beamActive: true, empTimer: 0 },
  ];
  const before = JSON.stringify([rig, flight]);
  const read = () => logisticsBays(rig, flight);
  assert.deepEqual(
    read().map((b) => b.state),
    ['docked', 'repairing', 'rebuild']
  );
  assert.deepEqual(
    read().map((b) => b.value),
    ['180', '84', '14s']
  );
  assert.equal(JSON.stringify([rig, flight]), before);
  flight[1].beamActive = false;
  assert.equal(read()[1].state, 'flying');
  flight[1].empTimer = 0.5;
  assert.equal(read()[1].state, 'disabled');
  rig.empTimer = 1;
  assert.equal(read()[0].state, 'disabled');
});

test('the Leviathan offer changes on a Core deposit, Ascendance and the sealed reactor ruleset', () => {
  const sim = setup();
  const world = sim as unknown as HudSimLike;
  const card = { dataset: {}, innerHTML: '' };
  const hud = Object.assign(Object.create(HUDController.prototype) as HUDController, { buildInfoCard: card });
  const preview = () => {
    hud._renderBuildInfoCard('unit', UNITS.leviathan, world, '');
    return card.innerHTML;
  };
  assert.match(preview(), /Need 1 Core/i);
  const vault = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const relics = relicsOf(sim);
  Object.assign(relics.relics[0], { socketTeam: 0, socketBuildingId: vault.id });
  assert.match(preview(), /T1 → T0/);
  assert.match(preview(), />0 POP</);
  assert.doesNotMatch(preview(), /Need 1 Core/i);
  relics.relics.forEach((r) => Object.assign(r, { socketTeam: 0, socketBuildingId: vault.id }));
  relics.update(0.05);
  assert.match(preview(), /ends Ascendance/);
  const sealed = setup(false) as unknown as HudSimLike;
  assert.deepEqual(getEffectiveItemCost(sealed, 0, 'unit', UNITS.leviathan), { vtx: 16000, alloy: 4500 });
  hud._renderBuildInfoCard('unit', UNITS.leviathan, sealed, '');
  assert.match(card.innerHTML, /Sealed reactor/);
  assert.match(card.innerHTML, />12 POP</);
  assert.doesNotMatch(card.innerHTML, /Need 1 Core/i);
});

test('the command inspector counts only recipients served by this hull, hides private intel and never shows a carrier penalty', () => {
  const sim = setup();
  const ship = must(sim.spawnUnit(0, 'leviathan', 49, 333));
  ship.hasRelicId = 1;
  const ally = must(sim.spawnUnit(0, 'tank', ship.x + 4, ship.z));
  sim.units = [ship, ally];
  const world = sim as unknown as SimulationLike;
  const data = () => getEntityInspectorData(world, ship);
  assert.equal(data().stats.find((s) => s.id === 'boosted')?.value, '1');
  assert.ok(data().buffs.some((b) => /Core installed/i.test(b.label)));
  assert.ok(data().buffs.every((b) => !/-35% SPD/.test(b.label)));
  ally.x = ship.x + 30.01;
  assert.equal(data().stats.find((s) => s.id === 'boosted')?.value, '0');
  assert.equal(
    getEntityInspectorData({ ...world, localTeam: 1 }, ship).stats.some((s) => s.id === 'boosted'),
    false
  );
});

test('only an installed command ship at a vault can issue a single-owner decommission order', () => {
  const sim = setup();
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const ship = must(sim.spawnUnit(0, 'leviathan', yard.x + 5, yard.z));
  const hud = Object.create(HUDController.prototype) as HUDController;
  const commands: unknown[] = [];
  hud.cb = { onDispatchCommand: (cmd, payload) => Boolean(commands.push([cmd, payload])) };
  const actions = () =>
    hud._buildFactionInspectorActions(sim as never, { selectedIds: [ship.id] }, 0, 'ironbloom', [ship], []);
  assert.deepEqual(actions(), []);
  const core = must(relicsOf(sim).relics[0]);
  ship.hasRelicId = core.id;
  Object.assign(core, { carrierId: ship.id, carrierTeam: 0 });
  hud.readOnlyMode = true;
  assert.deepEqual(actions(), []);
  hud.readOnlyMode = false;
  ship.x = yard.x + 4;
  ship.z = yard.z;
  const action = must(actions().find((a) => a.id === 'decommission'));
  assert.equal(action.disabled, false);
  action.onClick();
  assert.deepEqual(commands, [['decommissionLeviathan', { unitId: ship.id }]]);
  ship.x += 80;
  assert.equal(actions()[0].disabled, true);
  action.onClick();
  assert.equal(commands.length, 1);
});
