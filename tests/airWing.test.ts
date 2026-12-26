import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AI_DIFFICULTIES, FACTION_ORDER, getDefName, getFactionUnitOrder, resolveUnitDef } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { directAirWing } from '../src/game/ai/airWing.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import type { AISimulationLike } from '../src/game/ai/perception.js';
import { InputController } from '../src/game/input.js';
import { createProxyCanvas2dCtx } from './uiBatchHelpers.js';
import { Mat4 } from '../src/engine/math.js';
import { HUDController, getOrderPathPoints } from '../src/ui/hud.js';
import { passengerManifest } from '../src/ui/airliftHud.js';
import { buildVisibleSnapshot, WebMcpBridge, type WebMcpSimLike } from '../src/net/webmcp.js';
import { WebMcpDeltaTracker } from '../src/net/webmcp/deltaTracker.js';
import { placeNearSpawn } from './helpers.js';

const flight = () =>
  new Simulation({
    mapId: 'rustbasin',
    seed: 1337,
    enableAI: false,
    playerFaction: 'ironbloom',
    weatherEnabled: false,
  });
const point = { x: 57, z: 349 };

test('Every flight deck fields a distinct escort and a costly, unarmed two-population shuttle', () => {
  const names = new Set<string>();
  for (const faction of FACTION_ORDER) {
    const order = getFactionUnitOrder(faction);
    const fighter = resolveUnitDef('interceptor', faction)!;
    const carrier = resolveUnitDef('dropship', faction)!;
    for (const craft of [fighter, carrier]) {
      assert.equal(craft.flying, true);
      assert.ok(order.includes(craft.id));
      assert.equal(craft.trainedAt, 'helipad');
      names.add(getDefName(craft, faction));
    }
    assert.equal(fighter.weapon?.airOnly, true);
    assert.ok(fighter.speed > carrier.speed);
    assert.equal(carrier.weapon, null);
    assert.equal(carrier.popCost, 2);
    assert.ok(carrier.cost > fighter.cost * 2);
    assert.ok(carrier.prereq.includes('tech'));
  }
  assert.equal(names.size, 10);
});

test('Air production responds to observed threats, requires advanced tech for transports, and limits the AI to a single shuttle', () => {
  const sim = flight();
  const ts = sim.teams[0];
  ts.credits = 11000;
  ts.alloy = 4500;
  const pad = placeNearSpawn(sim, 0, 'helipad')!;
  assert.ok(pad);
  assert.ok(sim.canQueueProduction(0, 'vehicle', 'interceptor'));
  assert.equal(sim.canQueueProduction(0, 'vehicle', 'dropship'), false);
  assert.ok(placeNearSpawn(sim, 0, 'tech'));
  const solver = new AIEconomicSolver(sim as unknown as AISimulationLike, 0, AI_DIFFICULTIES.hard);
  const buildings = sim.buildings.filter((b) => b.team === 0);
  const choose = (air: number) =>
    solver.chooseNextUnit(
      'helipad',
      ts,
      buildings,
      sim.units.filter((u) => u.team === 0),
      {
        observedThreats: { air, swarm: 0, heavy: 0, walls: 0, infantry: 0, hover: 0, sleepers: 0 },
      }
    );
  assert.equal(choose(0), 'gunship');
  assert.equal(choose(2), 'interceptor');
  sim.spawnUnit(0, 'gunship', pad.x, pad.z);
  for (let i = 0; i < 12; i++) sim.spawnUnit(0, 'rocket', point.x, point.z);
  assert.equal(choose(0), 'dropship');
  assert.ok(sim.queueProduction(0, 'vehicle', 'dropship'));
  assert.notEqual(choose(0), 'dropship');
});

test('AI flights reinforce a visible friendly push, avoid SAMs and assign fighters exclusively to visible aircraft', () => {
  const sim = flight();
  const { x, z } = point;
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const rocket = sim.spawnUnit(0, 'rocket', x + 1, z)!;
  const droid = sim.spawnUnit(0, 'droid', x - 1, z)!;
  const tank = sim.spawnUnit(0, 'tank', x + 24, z)!;
  tank.state = 'ATTACK_MOVE';
  const escort = sim.spawnUnit(0, 'interceptor', x, z)!;
  const attacks: number[] = [];
  const mock: AISimulationLike = {
    pathfinder: { isWorldWalkable: () => true },
    executeNetCommand: (team, cmd, payload) => sim.executeNetCommand(team, cmd, payload),
    issueAttack(_ids, target) {
      attacks.push(Number(target));
    },
  };
  const contacts = [
    { id: 800, type: 'tank', x: x + 2, z },
    { id: 801, type: 'gunship', x: x + 3, z, flying: true },
    { id: 802, type: 'dropship', x: x + 5, z, flying: true },
  ];
  const update = (visible: boolean, defended = false) =>
    directAirWing({
      sim: mock,
      team: 0,
      home: point,
      units: [ship, rocket, droid, tank, escort],
      isReserved: () => false,
      visible: { units: contacts, buildings: defended ? [{ id: 803, type: 'sam', x: tank.x, z: tank.z }] : [] },
      fog: { isWorldVisible: () => visible },
    });
  update(false);
  assert.equal(ship.passengerCount, 0);
  assert.deepEqual(attacks, []);
  update(true, true);
  assert.equal(ship.passengerCount, 0);
  assert.deepEqual(attacks, [802]);
  update(true);
  assert.equal(ship.passengerCount, 2);
  update(true);
  assert.ok(ship.dropTarget);
  assert.ok(Math.hypot(ship.dropTarget.x - tank.x, ship.dropTarget.z - tank.z) < 4);
});

test('Board and drop-zone controls use validated orders and hide all actions from observers', () => {
  const sim = flight();
  const { x, z } = point;
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const ally = sim.spawnUnit(0, 'rocket', x, z)!;
  const uiState = { mode: 'normal', selectedIds: [ship.id], placement: { active: false } };
  const hud = Object.create(HUDController.prototype) as HUDController;
  const dispatch = (cmd: string, payload?: Record<string, unknown>) => sim.executeNetCommand(0, cmd, payload);
  hud.cb = { onDispatchCommand: dispatch };
  const actions = () => hud._buildFactionInspectorActions(sim as never, uiState, 0, 'ironbloom', [ship], []);
  hud.readOnlyMode = true;
  assert.deepEqual(actions(), []);
  hud.readOnlyMode = false;
  const input = Object.assign(Object.create(InputController.prototype) as InputController, {
    uiState,
    getSim: () => sim,
    _syncVirtualCursorState() {},
    _pushMarker() {},
    _clearPropHover() {},
    onModeChange() {},
    dispatchCommand: dispatch,
    screenToWorld: () => ({ wx: x + 5, wz: z }),
    _pickUnitAtScreen: (_s: unknown, _x: number, _z: number, filter: (u: typeof ship) => boolean) =>
      filter(ship) ? ship : null,
    _pickBuildingAtScreen: () => null,
  });
  const board = actions().find((a) => a.id === 'airlift-board')!;
  assert.equal(board.disabled, false);
  uiState.selectedIds = [ally.id];
  input._handleRightClick({});
  assert.deepEqual(uiState.selectedIds, [ship.id]);
  assert.equal(ship.passengerCount, 1);
  assert.ok(passengerManifest(ship, 'ironbloom').includes('1×'));
  actions()
    .find((a) => a.id === 'airlift-zone')!
    .onClick();
  assert.equal(uiState.mode, 'airlift');
  input._handleLeftDown({} as PointerEvent);
  assert.equal(uiState.mode, 'normal');
  assert.deepEqual(ship.dropTarget, { x: x + 5, z });
  actions()
    .find((a) => a.id === 'airlift-unload')!
    .onClick();
  assert.equal(ship.passengerCount, 0);
  assert.equal(actions()[0].id, 'airlift-refuel');
  assert.equal(actions()[0].disabled, true);
});

test('Airborne passengers never produce a false loss or reinforcement in tactical telemetry', async () => {
  const sim = flight();
  const { x, z } = point;
  const ship = sim.spawnUnit(0, 'dropship', x, z)!;
  const squad = sim.spawnUnit(0, 'droid', x, z)!;
  const view = sim as unknown as WebMcpSimLike;
  const tracker = new WebMcpDeltaTracker();
  const snapshot = () => buildVisibleSnapshot(view, 0, { includeCrystals: false })!;
  const read = () =>
    tracker.buildDelta({
      sim: view,
      localTeam: 0,
      snap: snapshot(),
      underAttack: { active: false },
      alerts: [],
      isPosVisible: () => false,
      economy: {
        credits: 0,
        alloy: 0,
        powerProduced: 0,
        powerConsumed: 0,
        lowPower: false,
        queueBuilding: 0,
        queueVehicle: 0,
        queueDroid: 0,
        queueResearch: 0,
        phase: 'active',
        canCommand: true,
      },
    });
  read();
  sim.tick++;
  const bridge = new WebMcpBridge({ getSim: () => view, getLocalTeam: () => 0 });
  const order = (ability: string, args: Record<string, unknown>) =>
    bridge.invokeTool('use_tactical_ability', { ability, dropshipId: ship.id, ...args }) as Promise<{ ok: boolean }>;
  assert.ok((await order('load_dropship', { unitIds: [squad.id] })).ok);
  const info = snapshot().ownUnits.find((u) => u.id === ship.id)!;
  assert.deepEqual(info.airlift?.passengers, [{ id: squad.id, type: 'droid' }]);
  assert.equal(
    read().events.some((e) => e.type === 'unit_lost'),
    false
  );
  sim.tick++;
  assert.ok((await order('unload_dropship', { x, z })).ok);
  assert.equal(
    read().events.some((e) => e.type === 'production_complete'),
    false
  );
});

test('The selected shuttle shows its landing leg without sampling terrain hidden by fog', () => {
  const hud = Object.assign(Object.create(HUDController.prototype) as HUDController, {
    _overlaySelectedSet: new Set<number>(),
  });
  const ship = Object.freeze({
    type: 'dropship',
    id: 51,
    team: 0,
    hp: 500,
    x: 40,
    z: 40,
    dropTarget: { x: 65, z: 42 },
    liftOrigin: { x: 40, z: 40 },
    passengerCount: 2,
  });
  assert.deepEqual(getOrderPathPoints(ship), [ship.liftOrigin, ship.dropTarget]);
  const sim = {
    units: [ship],
    localTeam: 0,
    fog: { isWorldVisible: () => false },
    map: { getHeightAtWorld: () => assert.fail('sampled hidden terrain') },
  };
  hud._drawWaypointAndPatrolPaths(
    createProxyCanvas2dCtx() as unknown as CanvasRenderingContext2D,
    sim as never,
    { selectedIds: [51] },
    Mat4.create(),
    1440,
    900
  );
});
