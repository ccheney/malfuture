// Implementation Plan #306 (#305 -> #302, #303, #304):
// WebMCP combat delta, loss telemetry, unit movement & targeting diagnostics,
// relic vault clarity, bounded multi-candidate placement, named squad groups,
// consistent match-end status, post-match summary, lobby wait, and zero-cheat advisor.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { generateMap } from '../src/game/mapGen.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { WebMcpBridge } from '../src/net/webmcp.js';
import { findValidBuildingPlacement } from '../src/net/webmcp/placementHelpers.js';
import { resolveSessionStatus, WEBMCP_ENDED_TOOL_NAMES } from '../src/net/webmcp/session.js';
import { buildLobbyStatus } from '../src/net/webmcp/chatLobbyTools.js';
import { invokeWebMcpTool as invokeToolAny, type AnyRecord as AnyRec } from './uiBatchHelpers.js';

type WebMcpBridgeOpts = NonNullable<ConstructorParameters<typeof WebMcpBridge>[0]>;
type WebMcpSimLike = NonNullable<WebMcpBridgeOpts['sim']>;
type WebMcpSessionInfo = Parameters<typeof resolveSessionStatus>[0];
type SimBuildingState = Simulation['buildings'][number];
type SimSlotConfig = NonNullable<NonNullable<ConstructorParameters<typeof Simulation>[1]>['slots']>[number] & {
  slotIndex?: number;
};

interface MakeSimOpts {
  slots?: SimSlotConfig[];
  mapId?: string;
  localTeam?: number;
  isNetClient?: boolean;
  startingCredits?: number;
}

function makeSim(opts: MakeSimOpts = {}): Simulation {
  const slots: SimSlotConfig[] = opts.slots || [
    {
      slotIndex: 0,
      name: 'Grok',
      isHuman: true,
      faction: 'ironbloom',
      difficulty: 'normal',
      allianceTeam: 1,
      colorIndex: 0,
    },
    {
      slotIndex: 1,
      name: 'Gemini',
      isHuman: true,
      faction: 'aurelia',
      difficulty: 'normal',
      allianceTeam: 2,
      colorIndex: 1,
    },
  ];
  return new Simulation(generateMap(opts.mapId || 'rustbasin'), {
    slots,
    localTeam: opts.localTeam ?? 0,
    isNetClient: Boolean(opts.isNetClient),
    enableAI: false,
    startingCredits: opts.startingCredits ?? 3000,
  });
}

function makeHostGuestPair() {
  const hostSim = makeSim({ localTeam: 0 });
  const guestSim = makeSim({ localTeam: 0, isNetClient: true });
  const yard = hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  return { hostSim, guestSim, yard };
}

function makeSocketedRelic(id: number, yard: SimBuildingState, source = 'test') {
  return {
    id,
    x: yard.x,
    y: 0,
    z: yard.z,
    carrierId: null,
    carrierTeam: -1,
    socketBuildingId: yard.id,
    socketTeam: 1,
    cooldown: 0,
    exposed: true,
    revealAt: 0,
    phase: 0,
    source,
  };
}

function hostUnit(sim: Simulation, type: Parameters<Simulation['spawnUnit']>[1], x: number, z: number) {
  const u = sim.spawnUnit(0, type, x, z, 0);
  assert.ok(u);
  return u;
}

// ---------------------------------------------------------------------------
// 1. Consistent match-end status, rich winner metadata, startingCredits, and tool index
// ---------------------------------------------------------------------------
test('#306: match-end status agrees across get_session_status, get_match_status, and get_post_match_summary', async () => {
  const sim = makeSim({ startingCredits: 7500 });
  sim.gameOver = true;
  sim.winner = 2; // alliance 2 -> team 1 (Gemini, aurelia)
  sim.winningAlliance = 2;
  sim.victoryReason = 'elimination';
  sim.teams[0].defeated = true;
  sim.stats[1].kills = 14;
  sim.stats[0].unitsLost = 9;
  sim.stats[0].buildingsLost = 3;

  // Simulate stale NetSession diagnostics that would otherwise report stalled + canCommand: true + reconnect hint
  const staleNetInfo: WebMcpSessionInfo = {
    role: 'guest',
    roomCode: 'MALF-4CDU',
    inMatch: true,
    localTeam: 0,
    firstSnapshotReceived: true,
    lastSnapshotAt: 1000,
    stalled: true,
    stallReason: 'No authoritative snapshot from Host for 12.0s',
    stalledPeer: 'Host',
    canCommand: true,
    canReclaimSlot: true,
    recoveryHint: 'Wait for host snapshots to resume or call reconnect_session if the stall persists.',
  };

  const resolved = resolveSessionStatus(staleNetInfo, { gameOver: true, now: 20_000 });
  assert.equal(resolved.state, 'ended');
  assert.equal(resolved.canCommand, false);
  assert.equal(resolved.stalled, false);
  assert.equal(resolved.stallReason, null);
  assert.equal(resolved.recoveryHint, null);

  const bridge = new WebMcpBridge({
    sim: sim as unknown as WebMcpSimLike,
    getLocalTeam: () => 0,
    getSessionInfo: () => staleNetInfo,
    now: () => 20_000,
  });
  bridge.syncMatchState({ phase: 'ended' });

  const sessionRes = await invokeToolAny(bridge, 'get_session_status');
  const matchRes = await invokeToolAny(bridge, 'get_match_status');
  const postRes = await invokeToolAny(bridge, 'get_post_match_summary');

  assert.equal(sessionRes.ok, true);
  assert.equal(sessionRes.phase, 'ended');
  assert.equal(sessionRes.state, 'ended');
  assert.equal(sessionRes.canCommand, false);
  assert.equal(sessionRes.stalled, false);
  assert.equal(sessionRes.stallReason, null);
  assert.equal(sessionRes.recoveryHint, null);
  assert.ok(Array.isArray(sessionRes.availableTools), 'publishes full active tool index');
  assert.equal(sessionRes.toolCount, sessionRes.availableTools.length);
  for (const name of WEBMCP_ENDED_TOOL_NAMES) {
    assert.ok(sessionRes.availableTools.includes(name), `ended tool index includes ${name}`);
  }

  assert.equal(matchRes.ok, true);
  assert.equal(matchRes.gameOver, true);
  assert.equal(matchRes.localResult, 'defeat');
  assert.equal(matchRes.startingCredits, 7500);
  assert.equal(matchRes.session.state, 'ended');
  assert.equal(matchRes.session.canCommand, false);
  assert.equal(matchRes.session.stalled, false);
  assert.equal(matchRes.session.recoveryHint, null);
  assert.equal(matchRes.winnerDetails.teams[0].name, 'Gemini');
  assert.equal(matchRes.winnerDetails.teams[0].faction, 'aurelia');
  assert.ok(matchRes.winnerDetails.label.includes('Gemini'));
  assert.equal(matchRes.teams[0].name, 'Grok');
  assert.equal(matchRes.teams[1].name, 'Gemini');

  assert.equal(postRes.ok, true);
  assert.equal(postRes.localResult, 'defeat');
  assert.equal(postRes.winnerDetails.teams[0].name, 'Gemini');
  assert.equal(postRes.teams[0].buildingsLost, 3);
  assert.equal(postRes.teams[0].unitsLost, 9);
  assert.equal(postRes.teams[1].kills, 14);
});

// ---------------------------------------------------------------------------
// 2. Unit movement progress, targeting diagnostics, and host->guest snapshot parity
// ---------------------------------------------------------------------------
test('#306: unit movement progress and targeting diagnostics explain idle units out of acquire range (host and guest)', async () => {
  const { hostSim, guestSim, yard } = makeHostGuestPair();

  // Spawn an aggressive droid near base and a visible enemy tank OUTSIDE droid acquireRange
  const droid = hostSim.spawnUnit(0, 'droid', yard.x + 2, yard.z + 2, 0);
  assert.ok(droid);
  droid.stance = 'aggressive';
  droid.state = 'IDLE';

  const farX = yard.x + 24;
  const farZ = yard.z + 2;
  const enemyTank = hostSim.spawnUnit(1, 'tank', farX, farZ, 0);
  assert.ok(enemyTank);
  // Put a friendly scout near the tank so the enemy tank is visible through FoW, while still outside droid acquire range
  const spotter = hostSim.spawnUnit(0, 'scout', farX - 3, farZ, 0);
  assert.ok(spotter);
  hostSim._updateFog();

  // Issue a move order to spotter so destination & movementState are populated
  hostSim.issueMove([spotter.id], yard.x + 10, yard.z + 4, { attackMove: true });

  // Sync host -> guest snapshot and verify telemetry survives multiplayer snapshot packing
  const fullSnap = hostSim.packNetSnapshot(0);
  assert.equal(guestSim.applyNetSnapshot(fullSnap), true);
  assert.equal(guestSim.startingCredits, 3000);
  assert.equal(guestSim.teams[0].name, 'Grok');
  assert.equal(guestSim.teams[1].name, 'Gemini');

  for (const [label, s] of [
    ['host', hostSim],
    ['guest', guestSim],
  ] as const) {
    const bridge = new WebMcpBridge({ sim: s as unknown as WebMcpSimLike, getLocalTeam: () => 0 });
    const unitsRes = await invokeToolAny(bridge, 'get_visible_units');
    assert.equal(unitsRes.ok, true, `${label}: get_visible_units ok`);

    const dSummary = unitsRes.units.find((u: AnyRec) => u.id === droid.id);
    assert.ok(dSummary, `${label}: droid found`);
    assert.equal(dSummary.role, 'infantry');
    assert.equal(dSummary.movementState, 'idle');
    assert.ok(dSummary.acquireRange > 0, `${label}: acquireRange exposed`);
    assert.ok(dSummary.weaponRange > 0, `${label}: weaponRange exposed`);
    assert.ok(dSummary.nearestVisibleEnemy, `${label}: nearestVisibleEnemy populated`);
    assert.equal(dSummary.nearestVisibleEnemy.id, enemyTank.id);
    assert.equal(dSummary.nearestVisibleEnemy.inAcquireRange, false);
    assert.equal(dSummary.acquiring, false);

    const sSummary = unitsRes.units.find((u: AnyRec) => u.id === spotter.id);
    assert.ok(sSummary, `${label}: spotter found`);
    assert.equal(sSummary.role, 'scout');
    assert.equal(sSummary.currentOrder, 'attackMove');
    assert.ok(sSummary.destination, `${label}: destination synced`);
    assert.ok(
      sSummary.movementState === 'moving' || sSummary.movementState === 'no_path',
      `${label}: movementState reflects active move (${sSummary.movementState})`
    );
  }
});

// ---------------------------------------------------------------------------
// 3. Compact combat delta, recentLosses (units + buildings), enemy ghosts, and subscribe()
// ---------------------------------------------------------------------------
test('#306: get_tactical_delta tracks losses (host & guest), enemy sightings/ghosts, underAttack attackers, and events', async () => {
  const { hostSim, guestSim, yard } = makeHostGuestPair();

  const defender = hostSim.spawnUnit(0, 'droid', yard.x + 3, yard.z + 3, 0);
  const powerSpot = findValidBuildingPlacement(hostSim as unknown as WebMcpSimLike, 0, 'power');
  assert.ok(powerSpot, 'valid tile found for power plant');
  const turbine = hostSim.placeBuilding(0, 'power', powerSpot.tx, powerSpot.tz, {
    instant: true,
    free: true,
  });
  assert.ok(defender && turbine);
  hostSim._updateFog();

  const snap0 = hostSim.packNetSnapshot(0);
  guestSim.applyNetSnapshot(snap0);

  const subscribedEvents: unknown[] = [];
  const bridge = new WebMcpBridge({ sim: guestSim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });
  const unsub = bridge.subscribeEvents((ev) => subscribedEvents.push(ev));

  // Initial snapshot baseline
  const t0 = await invokeToolAny(bridge, 'get_tactical_snapshot', { compact: true });
  assert.equal(t0.ok, true);
  assert.ok(t0.mapSummary && t0.mapSummary.tileSizeWorld === TILE_SIZE);
  assert.ok(t0.threatSummary);
  const tick0 = t0.match.tick;

  // Advance sim: enemy tank enters vision, damages yard, kills defender and turbine
  hostSim.tick += 10;
  hostSim.time += 0.5;
  const raider = hostSim.spawnUnit(1, 'tank', yard.x + 5, yard.z + 3, 0);
  assert.ok(raider);
  hostSim.damageBuilding(yard, 80, raider);
  hostSim.damageUnit(defender, 9999, raider);
  hostSim.damageBuilding(turbine, 9999, raider);
  hostSim._updateFog();

  const snap1 = hostSim.packNetSnapshot(snap0.eventSeq || 0);
  guestSim.applyNetSnapshot(snap1);

  const delta1 = await invokeToolAny(bridge, 'get_tactical_delta', { sinceTick: tick0 });
  assert.equal(delta1.ok, true);
  assert.equal(delta1.tick, hostSim.tick);
  assert.ok(delta1.recentLosses.some((l: AnyRec) => l.kind === 'unit' && l.id === defender.id && l.killerTeam === 1));
  assert.ok(
    delta1.recentLosses.some((l: AnyRec) => l.kind === 'building' && l.id === turbine.id && l.killerTeam === 1)
  );
  assert.ok(delta1.enemyChanges.entered.some((e: AnyRec) => e.id === raider.id));
  assert.ok(delta1.underAttack.active);
  assert.ok(delta1.underAttack.buildings[0].attackerIds.includes(raider.id));
  assert.ok(delta1.events.some((e: AnyRec) => e.type === 'building_lost'));
  assert.ok(delta1.events.some((e: AnyRec) => e.type === 'unit_lost'));
  assert.ok(delta1.events.some((e: AnyRec) => e.type === 'enemy_spotted' && e.data.nearBase === true));
  assert.ok(subscribedEvents.length > 0, 'subscribeEvents fires on delta events');

  // Move raider back into fog & have a scout spot a second enemy then retreat so its tile falls into fog
  const farEnemy = hostSim.spawnUnit(1, 'tank', 130, 130, 0);
  const scout = hostSim.spawnUnit(0, 'scout', 124, 130, 0);
  assert.ok(farEnemy && scout);
  const spottedX = Math.round(farEnemy.x * 10) / 10;
  hostSim.tick += 5;
  hostSim.time += 0.25;
  hostSim._updateFog();
  const snapScout = hostSim.packNetSnapshot(snap1.eventSeq || 0);
  guestSim.applyNetSnapshot(snapScout);
  const deltaSpot = await invokeToolAny(bridge, 'get_tactical_delta', { sinceTick: delta1.tick });
  assert.ok(deltaSpot.enemyChanges.entered.some((e: AnyRec) => e.id === farEnemy.id));

  // Scout retreats back to base & farEnemy moves deep into fog
  hostSim.tick += 10;
  hostSim.time += 0.5;
  scout.x = yard.x;
  scout.z = yard.z;
  farEnemy.x = 220;
  farEnemy.z = 220;
  hostSim._updateFog();
  const snap2 = hostSim.packNetSnapshot(snapScout.eventSeq || 0);
  guestSim.applyNetSnapshot(snap2);
  // Step guest interpolation so unit positions advance to the authoritative snapshot targets
  for (let i = 0; i < 40; i++) guestSim.stepNetClient(0.05);
  guestSim._updateFog();

  const delta2 = await invokeToolAny(bridge, 'get_tactical_delta', { sinceTick: deltaSpot.tick });
  assert.ok(delta2.enemyChanges.left.some((e: AnyRec) => e.id === farEnemy.id));
  const snapWithGhosts = await invokeToolAny(bridge, 'get_tactical_snapshot', {
    compact: true,
    sinceTick: tick0,
  });
  assert.ok(snapWithGhosts.changesSince, 'sinceTick attaches changesSince');
  assert.ok(
    Array.isArray(snapWithGhosts.enemyGhosts) && snapWithGhosts.enemyGhosts.some((g: AnyRec) => g.id === farEnemy.id),
    'remembered ghost has last seen coords, not fogged live coords'
  );
  const ghost = snapWithGhosts.enemyGhosts.find((g: AnyRec) => g.id === farEnemy.id);
  assert.ok(
    Math.abs(ghost.x - spottedX) < 1,
    `ghost remembers last-seen x=${spottedX}, never leaks fogged live (220, 220)`
  );
  unsub();
});

// ---------------------------------------------------------------------------
// 4. Relic uniqueness and socketedVaults summary
// ---------------------------------------------------------------------------
test('#306: visibleRelics deduplicates ids and groups multi-core Yards in socketedVaults', async () => {
  const sim = makeSim();
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(enemyYard);
  sim.relics.relics = [
    makeSocketedRelic(1, enemyYard, 'test'),
    makeSocketedRelic(2, enemyYard, 'test'),
    // Duplicate id=2 should be filtered out cleanly
    makeSocketedRelic(2, enemyYard, 'test-dup'),
  ];

  const bridge = new WebMcpBridge({ sim: sim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });
  const snap = await invokeToolAny(bridge, 'get_tactical_snapshot', { compact: true });
  assert.equal(snap.ok, true);
  assert.equal(snap.objectives.relics.length, 2, 'duplicate core id removed');
  assert.equal(snap.objectives.socketedVaults.length, 1);
  assert.equal(snap.objectives.socketedVaults[0].buildingId, enemyYard.id);
  assert.deepEqual(snap.objectives.socketedVaults[0].coreIds, [1, 2]);
  assert.equal(snap.objectives.socketedVaults[0].coreCount, 2);
  assert.ok(snap.objectives.relics[0].actionHint.includes('holds 2 cores'));
});

// ---------------------------------------------------------------------------
// 5. Bounded multi-candidate find_placement + suggestedTiles on blocked place_building
// ---------------------------------------------------------------------------
test('#306: find_placement returns bounded ranked candidates and blocked place_building suggests nearby tiles', async () => {
  const sim = makeSim({ startingCredits: 5000 });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const bridge = new WebMcpBridge({ sim: sim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });

  const candidatesRes = await invokeToolAny(bridge, 'find_placement', {
    type: 'turret',
    near: { x: yard.x, z: yard.z },
    maxRadius: 10,
    maxResults: 4,
  });
  assert.equal(candidatesRes.ok, true);
  assert.ok(Array.isArray(candidatesRes.candidates));
  assert.ok(candidatesRes.candidates.length >= 2 && candidatesRes.candidates.length <= 4);
  for (const c of candidatesRes.candidates) {
    assert.ok(c.distTiles <= 15, 'candidate stays within bounded search radius');
  }

  // Attempting to place on the Yard's occupied tile fails with suggestedTiles nearby
  const blockedRes = await invokeToolAny(bridge, 'place_building', {
    type: 'turret',
    tx: yard.tx,
    tz: yard.tz,
  });
  assert.equal(blockedRes.ok, false);
  assert.ok(Array.isArray(blockedRes.suggestedTiles) && blockedRes.suggestedTiles.length >= 1);
});

// ---------------------------------------------------------------------------
// 6. Named squad groups, auto-nearest harvest, catalog shortfall, game rules, lobby wait, advisor
// ---------------------------------------------------------------------------
test('#306: manage_unit_group, auto-nearest harvest, catalog shortfall, faction cheat sheet, wait_for_match_start, and get_advice', async () => {
  const sim = makeSim({ startingCredits: 2500 });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  const d1 = hostUnit(sim, 'droid', yard.x + 2, yard.z + 2);
  const d2 = hostUnit(sim, 'droid', yard.x + 4, yard.z + 2);
  const harv = hostUnit(sim, 'harvester', yard.x + 3, yard.z + 5);
  harv.state = 'IDLE';
  sim._updateFog();

  const bridge = new WebMcpBridge({ sim: sim as unknown as WebMcpSimLike, getLocalTeam: () => 0 });

  // Named squad group
  const gSet = await invokeToolAny(bridge, 'manage_unit_group', {
    action: 'set',
    name: 'Defense',
    unitIds: [d1.id, d2.id],
  });
  assert.equal(gSet.ok, true);
  assert.equal(gSet.selector, 'group:defense');
  assert.deepEqual(gSet.unitIds, [d1.id, d2.id]);

  const gMove = await invokeToolAny(bridge, 'issue_unit_order', {
    unitIds: 'group:defense',
    order: 'attackMove',
    x: yard.x + 8,
    z: yard.z + 4,
  });
  assert.equal(gMove.ok, true);
  assert.equal(gMove.unitCount, 2);

  // Reveal a real crystal field via a scout so auto-nearest harvest finds a FoW-visible crystal
  const firstCrystal = sim.map?.initialCrystals?.[0];
  if (firstCrystal) {
    hostUnit(sim, 'scout', (firstCrystal.tx + 0.5) * TILE_SIZE, (firstCrystal.tz + 0.5) * TILE_SIZE);
    sim._updateFog();
  }

  // Auto-nearest harvest without coords
  const harvRes = await invokeToolAny(bridge, 'issue_unit_order', {
    unitIds: [harv.id],
    order: 'harvest',
  });
  assert.equal(harvRes.ok, true);

  // Catalog unavailableReason & shortfall + unit role
  sim.teams[0].credits = 100;
  sim.teams[0].alloy = 0;
  const techRes = await invokeToolAny(bridge, 'get_tech_and_build_options', { kind: 'all' });
  assert.equal(techRes.ok, true);
  const powerOpt = techRes.buildings.find((b: AnyRec) => b.id === 'power');
  assert.equal(powerOpt.unavailableReason, 'short_credits');
  assert.ok(powerOpt.shortfall.credits > 0);
  const harvOpt = techRes.units.find((u: AnyRec) => u.id === 'harvester');
  assert.equal(harvOpt.role, 'harvester');

  // Faction cheat sheet + counter matrix in get_game_rules
  const rulesRes = await invokeToolAny(bridge, 'get_game_rules', { faction: 'ironbloom' });
  assert.equal(rulesRes.ok, true);
  assert.equal(rulesRes.factionCheatSheet.length, 1);
  assert.equal(rulesRes.factionCheatSheet[0].id, 'ironbloom');
  assert.ok(Array.isArray(rulesRes.unitCounterMatrix) && rulesRes.unitCounterMatrix.length > 0);

  // Zero-cheat advisor
  const adviceRes = await invokeToolAny(bridge, 'get_advice');
  assert.equal(adviceRes.ok, true);
  assert.ok(adviceRes.adviceCount >= 1 && adviceRes.adviceCount <= 3);

  // Lobby startingCredits + wait_for_match_start
  const lobbyStatus = buildLobbyStatus({
    role: 'guest',
    inMatch: false,
    localPeerId: 'p2',
    roomCode: 'MALF-9999',
    getLobbyState: () => ({
      roomCode: 'MALF-9999',
      mapId: 'rustbasin',
      startingCredits: 7500,
      slots: [
        {
          slotIndex: 0,
          type: 'human',
          peerId: 'p1',
          name: 'Host',
          faction: 'ironbloom',
          allianceTeam: 1,
          ready: true,
        },
        {
          slotIndex: 1,
          type: 'human',
          peerId: 'p2',
          name: 'Guest',
          faction: 'chitin',
          allianceTeam: 2,
          ready: true,
        },
      ],
    }),
  });
  assert.ok(lobbyStatus);
  assert.equal(lobbyStatus.startingCredits, 7500);

  let phase = 'lobby';
  const lobbyBridge = new WebMcpBridge({
    getLobbyStatus: () => lobbyStatus,
    getSessionInfo: () => ({ role: 'guest', roomCode: 'MALF-9999', inMatch: phase === 'live' }),
    waitForPhase: async () => {
      phase = 'live';
      return { ok: true, phase: 'live' };
    },
  });
  lobbyBridge.syncMatchState({ phase: 'lobby' });
  const waitRes = await invokeToolAny(lobbyBridge, 'wait_for_match_start', { timeoutMs: 1000 });
  assert.equal(waitRes.ok, true);
  assert.equal(waitRes.started, true);
  assert.equal(waitRes.phase, 'live');
});
