import { getLocale, setLocaleForTest } from '../src/i18n/index.js';
import { SUPPORTED_LOCALES } from '../src/i18n/types.js';
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { InputController } from '../src/game/input.js';
import { Camera } from '../src/engine/camera.js';
import { projectToScreen } from '../src/engine/math.js';
import { describeMapObject, getInspectableMapObjects, pickMapObjectAtScreen } from '../src/game/mapObjects.js';
import type { SimulationLike } from '../src/game/types.js';
import { siteReadout } from '../src/ui/siteReadout.js';
import { HUDController } from '../src/ui/hud.js';
import { installFrontHarness } from './uiBatchHelpers.js';

function mapInput(sim: SimulationLike, screenToWorld: () => { wx: number; wz: number }) {
  const cam = new Camera({ targetX: 50, targetZ: 50, height: 48, aspect: 1.6 });
  cam.update(0.1);
  return Object.assign(Object.create(InputController.prototype), {
    camera: cam,
    getSim: () => sim,
    uiState: { mode: 'normal', marquee: { active: false } },
    pointerClientX: 640,
    pointerClientY: 400,
    _mapHoverQueued: true,
    _mapHoverCamera: new Float32Array(16),
    _pickUnitAtScreen: () => null,
    _pickBuildingAtScreen: () => null,
    _getCanvasRect: () => ({ width: 1280, height: 800 }),
    screenToWorld,
  });
}

test('scenery gets no hover, click or stale readout and leaves nearby objectives pickable', () => {
  const sim = {
    localTeam: 0,
    map: {
      size: 192,
      sceneSites: [{ id: 'pump', kitId: 'pump_station', name: 'Marrow Pump', x: 50, z: 50 }],
      vignettes: [{ id: 4000, kind: 'geothermal_flare_station', name: 'Cobalt Cache', x: 70, z: 50 }],
    },
    worldMechanics: { techLandmarks: [{ id: 5, type: 'geo_reactor', x: 73, z: 50, owner: -1 }] },
  };
  let clicks = 0;
  const input = mapInput(sim, () => ({ wx: 50, wz: 50 }));
  input.audio = { playClick: () => clicks++ };
  input._refreshMapHover(200);
  input._finishLeftClick({});
  assert.equal(input.uiState.hoveredMapObject, null);
  assert.equal(input.uiState.selectedMapObject, null);
  assert.equal(clicks, 0);
  for (const id of ['pump', 4000]) {
    const stale = { kind: 'vignette', id };
    assert.equal(siteReadout(sim, stale, 0), null);
    assert.equal(siteReadout(sim, stale, -1, true), null);
  }

  // The reactor is within picking distance even when the cursor sits
  // directly on the nearer decorative flare station.
  input.camera.jumpTo(70, 50, true);
  input.screenToWorld = () => ({ wx: 70, wz: 50 });
  input._refreshMapHover(300);
  input._finishLeftClick({});
  const reactor = { kind: 'tech_landmark', id: 5 };
  assert.deepEqual(input.uiState.hoveredMapObject, reactor);
  assert.deepEqual(input.uiState.selectedMapObject, reactor);
  assert.equal(clicks, 1);
  assert.equal(siteReadout(sim, reactor, 0)?.owner, -1);
});

test('a direct spill pick beats an adjacent higher-priority pump, and a tall spire has a clickable crown', () => {
  const sim: SimulationLike = {
    hazards: { cryoLeaks: [{ id: 'cold', x: 70, z: 70, pumpX: 73, pumpZ: 70, radius: 6 }] },
    worldMechanics: {
      sacredSites: [{ id: 'spire', x: 40, z: 40 }],
      maglev: { waystations: [{ id: 'platform', x: 55, z: 55 }] },
    },
  };
  const world = (wx: number, wz: number) => pickMapObjectAtScreen(sim, 0, 0, 0, null, 0, 0, { wx, wz });
  assert.equal(world(70, 70)?.kind, 'cryo_leak');
  assert.equal(world(73, 70)?.kind, 'cryo_pump_station');
  assert.equal(world(55, 55)?.id, 'platform');
  const view = new Camera({ targetX: 40, targetZ: 40, height: 20, aspect: 1.6 });
  view.update(0.1);
  const crown = projectToScreen(40, 5, 40, view.viewProj, 1280, 800)!;
  assert.equal(
    pickMapObjectAtScreen(sim, 0, crown.x, crown.y, view.viewProj, 1280, 800, { wx: 45, wz: 35 })?.id,
    'spire'
  );
});

test('vent countdown reads seconds remaining, and unseen source reserves stay hidden through POV changes', () => {
  const fog = { isWorldExplored: (x: number) => x < 30, isWorldVisible: () => false };
  const sim = {
    map: { seepNodes: [{ tx: 8, tz: 11, reserve: 600, maxReserve: 850 }] },
    hazards: { geoVents: [{ id: 'vent', x: 20, z: 20, eruptionTimer: 8.6, eruptionInterval: 30 }] },
    getTeamFog: (team: number) => (team === 1 ? { isWorldExplored: () => false } : fog),
  };
  const source = { kind: 'seep', id: 0 },
    vent = { kind: 'geovent', id: 'vent' };
  assert.ok(getInspectableMapObjects(sim, 0).some((o) => o.kind === 'seep'));
  assert.equal(siteReadout(sim, source, 1, true), null);
  assert.equal(siteReadout(sim, source, 0, true)?.barRatio, null);
  assert.equal(siteReadout(sim, vent, 0)?.barText, 'ACTIVE VENT');
  fog.isWorldVisible = () => true;
  assert.equal(siteReadout(sim, source, 0)?.barText, '600 / 850');
  assert.equal(siteReadout(sim, vent, 0)?.barText, '9s');
  assert.equal(siteReadout(sim, vent, 0)?.progress, 1 - 8.6 / 30);
});

test('resource pickups, continuous relays and finite scrap have distinct readouts', () => {
  const sim: SimulationLike = {
    salvageNodes: [{ x: 70, z: 70, id: 1, owner: 0, captureProgress: 0.42 }],
    scrapFields: [{ x: 10, z: 10, id: 2, maxAmount: 10000, amount: 7240 }],
    caches: { caches: [{ id: 3, x: 90, z: 90, kind: 'alloy_pallet', amount: 151 }] },
  };
  const relay = siteReadout(sim, { kind: 'salvage_relay', id: 1 }, 0);
  assert.equal(relay?.progress, 0.42);
  assert.match(relay?.detail ?? '', /\+2 Alloy\/s/);
  assert.match(siteReadout(sim, { kind: 'scrap_field', id: 2 }, 0)?.detail ?? '', /7240 \/ 10000/);
  assert.equal(describeMapObject(sim, { kind: 'cache', id: 3 })?.benefit, '+151 Alloy');
});

test('a selected occupied strongpoint ejects by string id and a read-only observer cannot issue the order', () => {
  const sim: SimulationLike = {
    worldMechanics: {
      garrisons: [{ id: 'fort_3', owner: 0, occupants: [{ id: 5 }], x: 11, z: 8, hp: 400, maxHp: 900 }],
    },
  };
  const state = { selectedMapObject: { kind: 'garrison', id: 'fort_3' } };
  const sent: (number | string)[] = [];
  const dom = installFrontHarness();
  try {
    const actions = dom.reg('exp-actions');
    const hud = Object.assign(Object.create(HUDController.prototype), {
      _domCache: {},
      _expActionHandlers: new Map(),
      _expActionsEl: actions,
      inspectorActionsEl: dom.reg('inspector-actions'),
      cb: { onEjectGarrison: (id: number | string) => sent.push(id) },
    });
    hud._renderMapObjectInspector(sim, state);
    assert.equal(hud.inspectorActionsEl.hidden, false);
    assert.equal(actions.children.length, 1);
    actions.children[0].click();
    assert.deepEqual(sent, ['fort_3']);
    hud.readOnlyMode = true;
    hud._renderMapObjectInspector(sim, state);
    assert.equal(actions.children.length, 0);
    assert.equal(hud.inspectorActionsEl.hidden, true);
  } finally {
    dom.restore();
  }
});

test('map hover samples the trailing move, follows a pan and respects a replay POV', () => {
  const sim = {
    localTeam: 0,
    getTeamFog: (team: number) => ({ isWorldExplored: () => team === 0 }),
    hazards: { geoVents: [{ id: 'heat', x: 50, z: 50 }] },
  };
  let wx = 50;
  const input = mapInput(sim, () => ({ wx, wz: 50 }));
  input._refreshMapHover(200);
  assert.equal(input.uiState.hoveredMapObject.id, 'heat');
  input._mapHoverQueued = true;
  input.pointerClientX = 800;
  wx = 71;
  input._refreshMapHover(210);
  assert.equal(input._mapHoverQueued, true);
  input._refreshMapHover(270);
  assert.equal(input.uiState.hoveredMapObject, null);
  input.camera.jumpTo(40, 50, true);
  input.pointerClientX = 640;
  wx = 50;
  input._refreshMapHover(340);
  assert.equal(input.uiState.hoveredMapObject.id, 'heat');
  input.readOnly = true;
  input.uiState.observerPovTeam = 1;
  input._refreshMapHover(410);
  assert.equal(input.uiState.hoveredMapObject, null);
});

test('selected landmark fields use the active catalog and substitute live numbers in every locale', async () => {
  const previous = getLocale();
  const sim: SimulationLike = {
    hazards: {
      geoVents: [{ id: 'vent', x: 20, z: 20, eruptionTimer: 8.6, eruptionInterval: 30 }],
      streetTransformers: [{ id: 'node', x: 60, z: 60, hp: 182, maxHp: 254, empDuration: 4.5 }],
    },
    caches: { neutralEntities: [{ id: 8, type: 'sentry_mech', x: 10, z: 10, hp: 200, maxHp: 350 }] },
    worldMechanics: { maglev: { waystations: [{ id: 'station_3', x: 26, z: 26, owner: 0, captureProgress: 0.73 }] } },
  };
  try {
    for (const locale of SUPPORTED_LOCALES) {
      await setLocaleForTest(locale);
      const vent = siteReadout(sim, { kind: 'geovent', id: 'vent' }, 0)!;
      const relay = siteReadout(sim, { kind: 'transformer', id: 'node' }, 0)!;
      const station = siteReadout(sim, { kind: 'waystation', id: 'station_3' }, 0)!;
      const guardian = siteReadout(sim, { kind: 'neutral_guard', id: 8 }, 0)!;
      assert.match(vent.barText, /9/);
      assert.match(vent.benefit, /30/);
      assert.equal(relay.barText, '182 / 254');
      assert.match(station.detail, /180/);
      assert.equal(station.barText, '73%');
      for (const item of [vent, relay, station, guardian]) {
        const row = [
          item.title,
          item.subtitle,
          item.detail,
          item.ringBadge,
          item.barLabel,
          item.barText,
          item.benefit,
          item.howToUse,
          ...item.badges,
        ].join(' ');
        assert.doesNotMatch(row, /\{\w+\}|uiHud\.|NaN|undefined/);
        if (locale !== 'en')
          assert.doesNotMatch(
            row,
            /\b(?:Eruption|guarded|Waystation|Sentry Mech|Hold|Your Control|stuns|power|vent)\b/i
          );
      }
    }
  } finally {
    await setLocaleForTest(previous);
  }
});
