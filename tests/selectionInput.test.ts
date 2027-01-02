import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Camera } from '../src/engine/camera.js';
import { angleDiff, projectToScreen } from '../src/engine/math.js';
import { InputController } from '../src/game/input.js';
import { FIELD_REVISION } from '../src/game/campaign/deadWeight/scenario.js';
import { Simulation } from '../src/game/simulation.js';
import { clearSyntheticTile } from './helpers.js';
import { must } from './simBatchHelpers.js';

const W = 1280;
const H = 720;

/** A match on open ground, with the mouse driven through the events of the canvas. */
function table() {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false, weatherEnabled: false });
  for (let tz = 30; tz <= 75; tz++) for (let tx = 30; tx <= 75; tx++) clearSyntheticTile(sim, tx, tz);
  sim.map.heights.fill(0);
  sim.fog = null as unknown as Simulation['fog'];
  sim.scrapFields = [];
  const camera = new Camera({ targetX: 100, targetZ: 100, height: 48, aspect: W / H });
  camera.update(0.1);
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: W,
    clientHeight: H,
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
  });
  const uiState = {
    selectedIds: [] as number[],
    selectedMapObject: null as { kind: string; id: number | string } | null,
    hoveredMapObject: null as { kind: string; id: number | string } | null,
    mode: 'normal',
    placement: { active: false, type: null },
    marquee: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 },
    orderMarkers: [],
  };
  const input = new InputController(canvas as unknown as HTMLCanvasElement, {
    camera: camera as never,
    uiState: uiState as never,
    getSim: () => sim as never,
  });
  const at = (x: number, z: number) => {
    const p = must(projectToScreen(x, 0.6, z, must(camera.viewProj), W, H));
    return { clientX: p.x, clientY: p.y };
  };
  const fire = (type: string, pos: { clientX: number; clientY: number }) =>
    canvas.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 1, ...pos }));
  const click = (x: number, z: number) => {
    fire('pointerdown', at(x, z));
    fire('pointerup', at(x, z));
  };
  /** Drags a box between two spots, `pad` pixels beyond each. */
  const drag = (from: [number, number], to: [number, number], pad = 0, during = () => {}) => {
    const start = at(...from);
    const dir = { x: Math.sign(at(...to).clientX - start.clientX), y: Math.sign(at(...to).clientY - start.clientY) };
    fire('pointerdown', { clientX: start.clientX - dir.x * pad, clientY: start.clientY - dir.y * pad });
    during();
    const end = at(...to);
    const release = { clientX: end.clientX + dir.x * pad, clientY: end.clientY + dir.y * pad };
    fire('pointermove', release);
    fire('pointerup', release);
  };
  /** What the pointer shows over this spot. */
  const pointer = (x: number, z: number) => {
    fire('pointermove', at(x, z));
    input._hoverOrderAt = -Infinity;
    return input._getCursorMode();
  };
  const spawn = (team: number, type: string, x: number, z: number) => must(sim.spawnUnit(team, type, x, z));
  return { sim, camera, uiState, input, fire, click, drag, pointer, spawn };
}

test('rotation keys make repeated full turns with stable picking, panning and reset', () => {
  const { camera, input } = table();
  const press = (code: string, repeat = false) => input._onKeyDown({ code, repeat } as KeyboardEvent);
  const frame = (dt: number) => {
    input.update(dt);
    camera.update(dt);
  };
  for (const [code, direction, fps] of [
    ['KeyE', 1, 60],
    ['KeyQ', -1, 30],
  ] as const) {
    press(code);
    const step = (direction * Math.PI) / 9;
    assert.ok(Math.abs(angleDiff(camera.defaultYaw, camera.goalYaw) - step) < 1e-9);
    // OS repeat must not add to the angle accumulated through elapsed time.
    press(code, true);
    let traveled = 0;
    for (let i = 0; i < fps * 7.2; i++) {
      const previous = camera.yaw;
      frame(1 / fps);
      const delta = angleDiff(previous, camera.yaw);
      assert.ok(delta * direction >= 0 && Math.abs(delta) < 0.15);
      traveled += delta;
      if (i % 10 === 0) {
        const pixel = must(camera.worldToScreen(107, 0, 96, W, H));
        const point = must(camera.screenToWorld(pixel.x, pixel.y, W, H));
        assert.ok(Math.hypot(point[0] - 107, point[2] - 96) < 0.01);
      }
    }
    assert.ok(Math.abs(traveled - 4 * Math.PI * direction) < 0.2);
    input.keysDown.delete(code);
    frame(1);
    assert.ok(Math.abs(camera.yaw - camera.defaultYaw) < 1e-5);
  }
  input.setKeybind('yawRight', 'KeyY', false);
  press('KeyY');
  for (let i = 0; i < 108; i++) frame(1 / 60);
  assert.ok(Math.abs(angleDiff(camera.defaultYaw, camera.goalYaw)) > 3.14);
  press('KeyR');
  press('KeyY', true);
  frame(1);
  assert.ok(Math.abs(camera.yaw - camera.defaultYaw) < 1e-5);
});

test('panning and selection follow the opposite side of the map after nine taps', () => {
  const { camera, input, spawn, fire, uiState } = table();
  for (let i = 0; i < 9; i++) {
    input._onKeyDown({ code: 'KeyE' } as KeyboardEvent);
    input.keysDown.delete('KeyE');
    camera.update(0.3);
  }
  camera.update(1);
  assert.ok(Math.abs(Math.abs(angleDiff(camera.defaultYaw, camera.yaw)) - Math.PI) < 1e-5);
  const tank = spawn(0, 'tank', 105, 98);
  const pixel = must(camera.worldToScreen(tank.x, tank.y + 0.6, tank.z, W, H));
  const point = { clientX: pixel.x, clientY: pixel.y };
  fire('pointerdown', point);
  fire('pointerup', point);
  assert.deepEqual(uiState.selectedIds, [tank.id]);
  camera.panBy(5, 0);
  assert.ok(camera.goalTargetX < camera.targetX && camera.goalTargetZ < camera.targetZ);
});

test('looking around never costs you your units', () => {
  const { uiState, click, drag, spawn, input } = table();
  const army = [spawn(0, 'tank', 98, 100).id, spawn(0, 'tank', 102, 100).id];
  drag([98, 100], [102, 100], 20);
  assert.deepEqual([...uiState.selectedIds].sort(), army);

  click(112, 92);
  assert.deepEqual([...uiState.selectedIds].sort(), army, 'a click on open ground');
  drag([112, 88], [120, 96]);
  assert.deepEqual([...uiState.selectedIds].sort(), army, 'an empty box');
  click(88, 108);
  assert.deepEqual([...uiState.selectedIds].sort(), army, 'a second click somewhere else');

  input._lastGroundClick = null;
  click(112, 92);
  click(112, 92);
  assert.deepEqual(uiState.selectedIds, [], 'a double-click on open ground lets them go');
});

test('box and type selection leave the train on its rails while direct clicks still inspect a carriage', () => {
  const { sim, uiState, input, click, drag, spawn } = table();
  const car = spawn(0, 'logistics', 96, 100);
  const twin = spawn(0, 'logistics', 100, 100);
  const truck = spawn(0, 'logistics', 104, 100);
  const flags = new Map<string, string | number>([
    ['dw:revision', FIELD_REVISION],
    ['dw:site:car', car.id],
    ['dw:site:twin', twin.id],
  ]);
  Object.assign(sim, { campaignRuntime: { scenarioId: 'glassbone-04', getFlag: (k: string) => flags.get(k) } });
  drag([96, 100], [104, 100], 26);
  assert.deepEqual(uiState.selectedIds, [truck.id]);
  click(96, 100);
  assert.deepEqual(uiState.selectedIds, [car.id]);
  input._selectAllVisibleOfType(sim as never, 'logistics');
  assert.deepEqual(uiState.selectedIds, [truck.id]);
  flags.delete('dw:revision');
  drag([96, 100], [104, 100], 26);
  assert.deepEqual(uiState.selectedIds, [car.id, twin.id, truck.id]);
});

test('going home keeps your units, and going again selects the yard', () => {
  const { sim, camera, uiState, input, spawn } = table();
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const tank = spawn(0, 'tank', 100, 100);
  uiState.selectedIds = [tank.id];
  input.goHome(sim as never);
  assert.deepEqual([camera.goalTargetX, camera.goalTargetZ], [yard.x, yard.z]);
  assert.deepEqual(uiState.selectedIds, [tank.id]);
  input.goHome(sim as never);
  assert.deepEqual(uiState.selectedIds, [yard.id], 'even while the camera is still on its way');

  camera.jumpTo(100, 100, true);
  uiState.selectedIds = [];
  input.goHome(sim as never);
  assert.deepEqual(uiState.selectedIds, [yard.id], 'with nothing to lose, the first press selects it');
});

test('a click on open ground still closes the card of a building or an enemy', () => {
  const { sim, uiState, click, spawn } = table();
  const enemy = spawn(1, 'tank', 100, 100);
  click(100, 100);
  assert.deepEqual(uiState.selectedIds, [enemy.id]);
  click(112, 92);
  assert.deepEqual(uiState.selectedIds, []);
  const turret = must(sim.placeBuilding(0, 'turret', 50, 50, { free: true, instant: true, ignoreInfluence: true }));
  uiState.selectedIds = [turret.id];
  click(112, 92);
  assert.deepEqual(uiState.selectedIds, []);
});

test('the box stays on the ground where it began while the map scrolls', () => {
  const { camera, uiState, drag, spawn } = table();
  const near = spawn(0, 'tank', 96, 100);
  const far = spawn(0, 'tank', 116, 100);
  drag([96, 100], [116, 100], 20, () => {
    camera.jumpTo(112, 100, true);
    camera.update(0.1);
  });
  assert.deepEqual([...uiState.selectedIds].sort(), [near.id, far.id]);
});

test('a box that touches the side of a vehicle picks it up', () => {
  const { uiState, input, fire, spawn } = table();
  const tank = spawn(0, 'tank', 100, 100);
  const centre = must(input._projectUnitToScreen(tank, W, H));
  const box = (gap: number) => {
    uiState.selectedIds = [];
    fire('pointerdown', { clientX: centre.x - 80, clientY: centre.y - 30 });
    fire('pointermove', { clientX: centre.x - gap, clientY: centre.y + 30 });
    fire('pointerup', { clientX: centre.x - gap, clientY: centre.y + 30 });
    return uiState.selectedIds;
  };
  assert.deepEqual(box(9), [tank.id]);
  assert.deepEqual(box(40), [], 'but not one that stops short of it');
});

test('the pointer tells whether you have units selected and what they would do', () => {
  const { sim, uiState, input, pointer, spawn } = table();
  const tank = spawn(0, 'tank', 96, 100);
  const hauler = spawn(0, 'harvester', 96, 108);
  const sapper = spawn(0, 'engineer', 90, 100);
  spawn(1, 'tank', 106, 100);
  const refinery = must(sim.placeBuilding(0, 'refinery', 54, 44, { free: true, instant: true, ignoreInfluence: true }));
  // The refinery comes with a hauler parked in front of it.
  for (const u of sim.units) if (u.id > refinery.id) u.hp = 0;

  assert.equal(pointer(112, 108), 'normal');
  assert.equal(pointer(96, 100), 'select');
  assert.equal(pointer(106, 100), 'select');

  uiState.selectedIds = [tank.id];
  assert.equal(pointer(112, 108), 'move');
  assert.equal(pointer(106, 100), 'attack');
  assert.equal(pointer(96, 108), 'select');

  uiState.selectedIds = [hauler.id];
  assert.equal(pointer(106, 100), 'select', 'a hauler cannot shoot');
  assert.equal(pointer(refinery.x, refinery.z), 'harvest');

  uiState.selectedIds = [sapper.id];
  assert.equal(pointer(refinery.x, refinery.z), 'select');
  refinery.hp -= 100;
  assert.equal(pointer(refinery.x, refinery.z), 'repair');

  sim.pickDestructibleProp = () => null;
  uiState.mode = 'attackMove';
  assert.equal(pointer(112, 108), 'attackMove');
  uiState.mode = 'normal';
  input.readOnly = true;
  assert.equal(pointer(112, 108), 'normal', 'an observer gives no orders');
});

test('the pointer does not give away an enemy in the fog', () => {
  const { uiState, input, pointer, spawn } = table();
  const tank = spawn(0, 'tank', 96, 100);
  spawn(1, 'tank', 106, 100);
  uiState.selectedIds = [tank.id];
  input._isWorldVisible = () => false;
  assert.equal(pointer(106, 100), 'move');
});

test('orders, audio and faction actions dispatch independently after rebinding', () => {
  const { input } = table();
  const pressed: string[] = [];
  const mark = (label: string) => () => {
    pressed.push(label);
    return true;
  };
  Object.assign(input, {
    _tryChitinMorphHotkey: mark('morph'),
    _tryToggleIronbloomAnchor: mark('siegeAnchor'),
    _tryRustbornPackOrDeploy: mark('packFacility'),
    onToggleMute: mark('mute'),
    onPackOrDeploy: mark('pack'),
    hasCombatSelection: () => {
      pressed.push('attackMove');
      return false;
    },
  });
  input.setKeybinds(
    { morph: 'Quote', packFacility: 'Slash', siegeAnchor: 'Backspace', attackMove: 'KeyA', panLeft: 'KeyG' },
    false
  );
  for (const code of ['KeyM', 'KeyU', 'KeyG', 'KeyA', 'Quote', 'Slash', 'Backspace']) {
    input._onKeyDown({ code } as KeyboardEvent);
  }
  assert.deepEqual(pressed, ['mute', 'pack', 'attackMove', 'morph', 'packFacility', 'siegeAnchor']);
  input.destroy();
});
