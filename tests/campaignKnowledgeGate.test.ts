import assert from 'node:assert/strict';
import { describe, test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import {
  CAMPAIGN_OBSERVATION_TIERS,
  advanceCampaignKnowledgeLedger,
  createCampaignKnowledgeViewer,
  getCampaignEntityInspectorView,
  isCampaignPointInCurrentSight,
  isCampaignSensoryCueVisible,
  projectCampaignAudioObservation,
  projectCampaignCaptionObservation,
  projectCampaignHudObservation,
  projectCampaignWebMcpObservation,
  resolveCampaignClueObservation,
  type CampaignKnowledgeSimLike,
  type CampaignKnowledgeViewer,
  type CampaignKnowledgeWorld,
  type CampaignTeamKnowledgeLedger,
} from '../src/game/campaign/knowledgeGate.js';
import { SIM_DT } from '../src/game/config.js';
import { getCampaignSafeEntityInspectorData } from '../src/game/entityStats.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import {
  createPovSimView,
  inspectCampaignEntityForObserver,
  isCampaignCueVisibleToObserver,
  projectCampaignObserverObservation,
  resolveCampaignObserverViewer,
  type CampaignObserverContext,
} from '../src/game/observerGate.js';
import { Simulation } from '../src/game/simulation.js';
import type { SimulationLike } from '../src/game/types.js';
import {
  WEBMCP_TOOL_NAMES,
  WebMcpBridge,
  buildCampaignKnowledgeWebMcpSummary,
  type WebMcpSimLike,
} from '../src/net/webmcp.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

const SHOP_POS = { x: 84, z: 84 };
const BRIDGE_POS = { x: 110, z: 84 };
const PELL_DART_POS = { x: 140, z: 120 };
const RUMOR_POS = { x: 156, z: 60 };
const VISIBLE_TILE_POS = { x: 30, z: 30 };

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) {
      deepFreeze(v);
    }
  }
  return value;
}

function setFogTile(sim: Simulation, wx: number, wz: number, state: number, radiusTiles = 1): void {
  const cx = Math.floor(wx / TILE_SIZE);
  const cz = Math.floor(wz / TILE_SIZE);
  const minX = Math.max(0, cx - radiusTiles);
  const maxX = Math.min(MAP_SIZE - 1, cx + radiusTiles);
  const minZ = Math.max(0, cz - radiusTiles);
  const maxZ = Math.min(MAP_SIZE - 1, cz + radiusTiles);
  const team0Grid = sim.teamFogs?.[0]?.grid;
  for (let tz = minZ; tz <= maxZ; tz++) {
    const row = tz * MAP_SIZE;
    for (let tx = minX; tx <= maxX; tx++) {
      sim.fog.grid[row + tx] = state;
      if (team0Grid) team0Grid[row + tx] = state;
    }
  }
}

interface FixtureOptions {
  readonly shopOwner?: number;
  readonly shopStatus?: 'shutter_closed' | 'occupied' | 'shutter_open';
  readonly shopSign?: string;
  readonly shopHp?: number;
  readonly bridgeState?: 'intact' | 'collapsed';
  readonly rivalPos?: { readonly x: number; readonly z: number };
  readonly rivalAlive?: boolean;
  readonly rivalStealthed?: boolean;
  readonly includeStealthedUnit?: boolean;
  readonly includeArmedSleeper?: boolean;
  readonly includeScan?: boolean;
  readonly scanDetectsStealth?: boolean;
  readonly includeExtraDispatchFields?: boolean;
  readonly receivedPhoneCall?: boolean;
  readonly tick?: number;
}

function buildSunkenHarborFixture(opts: FixtureOptions = {}) {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 332, enableAI: false, weatherEnabled: false });
  sim.localTeam = 0;
  sim.tick = opts.tick ?? 300;
  sim.time = sim.tick / 20;

  // Clear all fog to unexplored, then reveal ONLY the player's own dock sector and freeze memories elsewhere.
  sim.fog.grid.fill(FOG_UNEXPLORED);
  sim.teamFogs?.[0]?.grid.fill(FOG_UNEXPLORED);
  setFogTile(sim, VISIBLE_TILE_POS.x, VISIBLE_TILE_POS.z, FOG_VISIBLE, 4);
  setFogTile(sim, SHOP_POS.x, SHOP_POS.z, FOG_EXPLORED, 2);
  setFogTile(sim, BRIDGE_POS.x, BRIDGE_POS.z, FOG_EXPLORED, 2);

  const friendlyTank = must(sim.spawnUnit(0, 'tank', VISIBLE_TILE_POS.x, VISIBLE_TILE_POS.z));
  const friendlySkimmer = must(sim.spawnUnit(0, 'skimmer', VISIBLE_TILE_POS.x + 4, VISIBLE_TILE_POS.z));
  const rivalPos = opts.rivalPos ?? RUMOR_POS;
  const rivalUnit = must(sim.spawnUnit(1, 'skimmer', rivalPos.x, rivalPos.z));
  if (opts.rivalStealthed) rivalUnit.cloaked = true;

  let stealthedScout: ReturnType<Simulation['spawnUnit']> = null;
  if (opts.includeStealthedUnit !== false) {
    stealthedScout = must(sim.spawnUnit(1, 'scout', VISIBLE_TILE_POS.x + 2, VISIBLE_TILE_POS.z + 2));
    stealthedScout.cloaked = true;
    stealthedScout.stealthed = true;
  }

  let armedSleeper: ReturnType<Simulation['placeBuilding']> = null;
  if (opts.includeArmedSleeper !== false) {
    armedSleeper = must(placeNearSpawn(sim, 1, 'sleeper', { free: true, instant: true }));
    for (let s = 0; s < 46; s++) sim.sleepers.update(1.0);
    setFogTile(sim, armedSleeper.x, armedSleeper.z, FOG_VISIBLE, 1);
  }

  const team0Ledger: CampaignTeamKnowledgeLedger = {
    team: 0,
    rememberedStructures: {
      'struct-corner-shop': {
        id: 'struct-corner-shop',
        label: 'Corner Shop (60-Min Photo)',
        coord: 'C4',
        x: SHOP_POS.x,
        z: SHOP_POS.z,
        ownerTeam: -1,
        status: 'shutter_closed',
        hp: 800,
        maxHp: 800,
        signText: '60-MIN PHOTO',
        observedAtTick: 40,
        observedAtSimSec: 2,
      },
    },
    rememberedBridges: {
      'bridge-harbor-causeway': {
        id: 'bridge-harbor-causeway',
        bridgeId: 'causeway-b3',
        label: 'Harbor Causeway (B3)',
        coord: 'B3',
        x: BRIDGE_POS.x,
        z: BRIDGE_POS.z,
        state: 'intact',
        ownerTeam: -1,
        observedAtTick: 40,
        observedAtSimSec: 2,
      },
    },
    witnessedClues: {},
    knownRumors: [
      {
        id: 'addr-boathouse-top-line',
        kind: 'briefing_survey',
        label: 'Boathouse roll · Top line',
        coord: 'B5',
        x: 60,
        z: 140,
        source: "Postman's roll (Briefing)",
        reportedAtTick: 0,
        reportedAtSimSec: 0,
        claim: 'First street eye lies near Front Gardens.',
      },
      {
        id: 'rumor-rival-docked',
        kind: 'phone_report',
        label: 'Caller report · Salvage launch',
        coord: 'D4',
        x: RUMOR_POS.x,
        z: RUMOR_POS.z,
        source: 'Phone caller (Night Watchman)',
        reportedAtTick: 100,
        reportedAtSimSec: 5,
        claim: 'Index salvage launch moored by the false terrace.',
        staleAfterTicks: 150,
        claimedSubjectId: 'contact-rival-launch',
      },
    ],
    receivedPhoneCallIds: opts.receivedPhoneCall !== false ? ['cue-phone-watchman'] : [],
  };

  const baseDispatch = {
    id: 'dispatch-harbor-tide',
    channel: 'Harbor Emergency Band',
    scope: 'district' as const,
    issuedAtTick: 120,
    issuedAtSimSec: 6,
    headline: 'Sunken Harbor pump outage',
    verbatimText: 'Harbor floodgates closed across the northern basin; expect rising surge.',
    soundDescription: 'Three low harbor horn blasts across the flooded basin.',
    districtArea: 'Sunken Harbor',
    ...(opts.includeExtraDispatchFields
      ? { hiddenSquadX: rivalPos.x, hiddenSquadZ: rivalPos.z, secretSquadId: 'index-patrol-alpha' }
      : {}),
  };

  const world: CampaignKnowledgeWorld = {
    scenarioId: 'glassbone-06',
    clues: [
      {
        id: 'clue-pell-lens',
        kind: 'passenger',
        coord: 'D2',
        x: PELL_DART_POS.x,
        z: PELL_DART_POS.z,
        entityId: 'contact-pell-dart',
        team: 0,
        moving: true,
        shapeLabel: 'Cracked skimmer silhouette',
        shapeClass: 'vehicle',
        scanCanRevealShape: true,
        scanExposesPatrol: false,
        witnessedTitle: "Pell's Refraction Dart",
        witnessedSummary: 'Pell is riding inside the cracked guidance lens.',
        passengerIdentity: 'Pell (inside cracked guidance lens)',
        noteText: 'Meet at the tile ramp once three genuine street eyes align.',
        parcelId: 'optical-case-pell',
        parcelSummary: 'Sealed guidance optical case',
        witnessRequirement: {
          requiresCurrentSight: true,
          requiredUnitTypes: ['skimmer', 'scout'],
          maxDistance: 10,
        },
      },
      {
        id: 'clue-hidden-shutter',
        kind: 'note',
        coord: 'C4',
        x: SHOP_POS.x,
        z: SHOP_POS.z,
        entityId: 'struct-corner-shop',
        behindClosedShutter: (opts.shopStatus ?? 'occupied') === 'shutter_closed',
        shapeLabel: 'Sealed shop interior',
        shapeClass: 'structure',
        scanCanRevealShape: false,
        witnessedTitle: 'Counterfeit delivery ledger',
        witnessedSummary: 'Genuine street mark painted behind the delivery hatch.',
        noteText: 'Bath locker token 28 / 82.',
        witnessRequirement: {
          requiresCurrentSight: true,
          maxDistance: 8,
        },
      },
      ...(opts.includeStealthedUnit !== false && stealthedScout
        ? [
            {
              id: 'clue-stealthed-patrol',
              kind: 'patrol' as const,
              coord: 'A1' as const,
              x: stealthedScout.x,
              z: stealthedScout.z,
              entityId: stealthedScout.id,
              team: 1,
              moving: true,
              cloaked: true,
              stealthed: true,
              shapeLabel: 'Cloaked patrol contact',
              shapeClass: 'patrol' as const,
              scanCanRevealShape: true,
              scanExposesPatrol: true,
              witnessedTitle: 'Index Watcher',
              witnessedSummary: 'Armed Index watcher shadowing the dock road.',
              passengerIdentity: 'Index Scout Pilot',
              witnessRequirement: { requiresCurrentSight: true as const, maxDistance: 8 },
            },
          ]
        : []),
    ],
    contacts: [
      {
        id: 'contact-pell-dart',
        callsign: "Pell's Dart",
        shapeLabel: 'Small hover hull silhouette',
        team: -1,
        coord: 'D2',
        x: PELL_DART_POS.x,
        z: PELL_DART_POS.z,
        alive: true,
        moving: true,
        scanCanRevealShape: true,
        scanExposesPatrol: false,
        passengerIdentity: 'Pell (inside cracked guidance lens)',
        noteText: 'Locker 28/82',
        parcelSummary: 'Guidance lens case',
        witnessRequirement: {
          requiresCurrentSight: true,
          requiredUnitTypes: ['skimmer', 'scout'],
          maxDistance: 10,
        },
      },
      {
        id: 'contact-rival-launch',
        entityId: rivalUnit.id,
        callsign: 'Index Salvage Launch',
        shapeLabel: 'Patrol vessel silhouette',
        team: 1,
        coord: rivalPos.x === RUMOR_POS.x ? 'D4' : 'E5',
        x: rivalPos.x,
        z: rivalPos.z,
        alive: opts.rivalAlive ?? true,
        moving: true,
        cloaked: opts.rivalStealthed,
        scanCanRevealShape: true,
        scanExposesPatrol: true,
        witnessRequirement: { requiresCurrentSight: true, maxDistance: 14 },
      },
    ],
    structures: [
      {
        id: 'struct-corner-shop',
        label: 'Corner Shop (60-Min Photo)',
        coord: 'C4',
        x: SHOP_POS.x,
        z: SHOP_POS.z,
        ownerTeam: opts.shopOwner ?? 1,
        status: opts.shopStatus ?? 'occupied',
        hp: opts.shopHp ?? 420,
        maxHp: 800,
        signText: opts.shopSign ?? 'INDEX SEIZED',
      },
    ],
    bridges: [
      {
        id: 'bridge-harbor-causeway',
        bridgeId: 'causeway-b3',
        label: 'Harbor Causeway (B3)',
        coord: 'B3',
        x: BRIDGE_POS.x,
        z: BRIDGE_POS.z,
        spanPoints: [
          { x: BRIDGE_POS.x - 4, z: BRIDGE_POS.z },
          { x: BRIDGE_POS.x + 4, z: BRIDGE_POS.z },
        ],
        state: opts.bridgeState ?? 'collapsed',
        ownerTeam: -1,
        hp: opts.bridgeState === 'intact' ? 900 : 0,
        maxHp: 900,
      },
    ],
    publicDispatches: [baseDispatch],
    sensoryCues: [
      {
        id: 'cue-visible-dock-lamp',
        channel: 'local_light',
        emittedAtTick: 280,
        emittedAtSimSec: 14,
        x: VISIBLE_TILE_POS.x,
        z: VISIBLE_TILE_POS.z,
        coord: 'A3',
        sourceTeam: 0,
        audioCueId: 'amb_harbor',
        soundDescription: 'Dock searchlight clicks on over the gravel bank.',
        verbatimText: 'Dock lamp powered on.',
        speaker: 'Dock Watch',
      },
      {
        id: 'cue-unseen-bridge-collapse',
        channel: 'local_audio',
        emittedAtTick: 290,
        emittedAtSimSec: 14.5,
        x: BRIDGE_POS.x,
        z: BRIDGE_POS.z,
        coord: 'B3',
        audioCueId: 'bridge_collapse',
        soundDescription: 'Concrete span cracks and plunges into the canal.',
        verbatimText: 'Causeway span collapsed.',
      },
      {
        id: 'cue-unseen-sign-change',
        channel: 'sign_change',
        emittedAtTick: 292,
        emittedAtSimSec: 14.6,
        x: SHOP_POS.x,
        z: SHOP_POS.z,
        coord: 'C4',
        sourceEntityId: 'struct-corner-shop',
        soundDescription: 'Shop marquee flips from 60-MIN PHOTO to INDEX SEIZED.',
        verbatimText: 'Shop sign changed to INDEX SEIZED.',
      },
      {
        id: 'cue-unseen-shutter-latch',
        channel: 'shutter_latch',
        emittedAtTick: 294,
        emittedAtSimSec: 14.7,
        x: SHOP_POS.x,
        z: SHOP_POS.z,
        coord: 'C4',
        audioCueId: 'shutter_latch_click',
        soundDescription: 'Iron latch slides behind the corner shop shutter.',
      },
      ...(opts.includeStealthedUnit !== false && stealthedScout
        ? [
            {
              id: 'cue-stealthed-whisper',
              channel: 'local_audio' as const,
              emittedAtTick: 295,
              emittedAtSimSec: 14.75,
              x: stealthedScout.x,
              z: stealthedScout.z,
              coord: 'A1' as const,
              sourceEntityId: stealthedScout.id,
              sourceTeam: 1,
              audioCueId: 'sleeper_spring',
              soundDescription: 'Cloaked drive hums beside the dock.',
              verbatimText: 'Hidden patrol reporting target.',
              speaker: 'Index Watcher',
            },
          ]
        : []),
      {
        id: 'cue-phone-watchman',
        channel: 'phone_call',
        emittedAtTick: 100,
        emittedAtSimSec: 5,
        phoneReportId: 'rumor-rival-docked',
        audioCueId: 'phone_ring',
        soundDescription: 'Crackling payphone line from the false terrace.',
        verbatimText: 'Saw an Index salvage launch tied up at D4.',
        speaker: 'Night Watchman',
      },
      {
        id: 'cue-unpicked-phone',
        channel: 'phone_call',
        emittedAtTick: 200,
        emittedAtSimSec: 10,
        audioCueId: 'phone_ring',
        soundDescription: 'Unanswered kiosk phone ringing in fog.',
        verbatimText: 'Secret warning never picked up by player.',
        speaker: 'Unheard Caller',
      },
      {
        id: 'cue-public-horn',
        channel: 'public_broadcast',
        emittedAtTick: 120,
        emittedAtSimSec: 6,
        dispatchId: 'dispatch-harbor-tide',
        x: rivalPos.x,
        z: rivalPos.z,
        audioCueId: 'amb_oneshot_ship_horn',
        soundDescription: 'Three low harbor horn blasts across the flooded basin.',
        verbatimText: 'Harbor floodgates closed across the northern basin; expect rising surge.',
        speaker: 'Harbor Emergency Band',
      },
    ],
    activeScans: opts.includeScan
      ? [
          {
            id: 'scan-radar-sweep',
            team: 0,
            x: PELL_DART_POS.x,
            z: PELL_DART_POS.z,
            radius: 25,
            startedAtTick: 250,
            expiresAtTick: 400,
            canExposePatrol: true,
            detectsStealth: Boolean(opts.scanDetectsStealth),
          },
          {
            id: 'scan-patrol-sweep',
            team: 0,
            x: rivalPos.x,
            z: rivalPos.z,
            radius: 25,
            startedAtTick: 250,
            expiresAtTick: 400,
            canExposePatrol: true,
            detectsStealth: Boolean(opts.scanDetectsStealth),
          },
        ]
      : [],
    teamLedgers: { 0: team0Ledger },
  };

  const simLike = sim as unknown as CampaignKnowledgeSimLike;
  return {
    sim,
    simLike,
    world,
    friendlyTank,
    friendlySkimmer,
    rivalUnit,
    stealthedScout,
    armedSleeper,
  };
}

async function collectAllSixSurfaceOutputs(
  sim: Simulation,
  world: CampaignKnowledgeWorld,
  viewer: CampaignKnowledgeViewer,
  observerCtx: CampaignObserverContext,
  inspectTargets: {
    readonly rivalId: number;
    readonly stealthedId: number;
    readonly friendlyId: number;
  }
) {
  const simLike = sim as unknown as CampaignKnowledgeSimLike;
  const simAsTypes = sim as unknown as SimulationLike;
  const hud = projectCampaignHudObservation(simLike, world, viewer);
  const audio = projectCampaignAudioObservation(simLike, world, viewer);
  const captions = projectCampaignCaptionObservation(simLike, world, viewer);

  const entityViews = {
    shop: getCampaignSafeEntityInspectorData(
      simAsTypes,
      { id: 'struct-corner-shop', kind: 'building' },
      {
        viewer,
        campaignWorld: world,
      }
    ),
    bridge: getCampaignSafeEntityInspectorData(
      simAsTypes,
      { id: 'bridge-harbor-causeway', kind: 'bridge' },
      {
        viewer,
        campaignWorld: world,
      }
    ),
    rival: getCampaignSafeEntityInspectorData(
      simAsTypes,
      sim.units.find((u) => u.id === inspectTargets.rivalId) ?? { id: inspectTargets.rivalId, kind: 'unit' },
      { viewer, campaignWorld: world }
    ),
    stealthed: getCampaignSafeEntityInspectorData(
      simAsTypes,
      sim.units.find((u) => u.id === inspectTargets.stealthedId) ?? { id: inspectTargets.stealthedId, kind: 'unit' },
      { viewer, campaignWorld: world }
    ),
    clue: getCampaignEntityInspectorView(simLike, { id: 'clue-pell-lens', kind: 'clue' }, world, viewer),
    friendly: getCampaignSafeEntityInspectorData(
      simAsTypes,
      sim.units.find((u) => u.id === inspectTargets.friendlyId) ?? null,
      { viewer, campaignWorld: world }
    ),
  };

  const observer = projectCampaignObserverObservation(simLike, world, observerCtx);
  const observerShop = inspectCampaignEntityForObserver(
    simLike,
    { id: 'struct-corner-shop', kind: 'building' },
    world,
    observerCtx
  );

  const webMcpDirect = buildCampaignKnowledgeWebMcpSummary(
    sim as unknown as WebMcpSimLike,
    world,
    viewer.ignoreFog ? -1 : viewer.viewerTeam,
    viewer.ignoreFog,
    observerCtx.playbackActive || observerCtx.spectatorHost
  );

  const bridge = new WebMcpBridge({
    getSim: () => sim as unknown as WebMcpSimLike,
    getLocalTeam: () => (viewer.ignoreFog ? -1 : viewer.viewerTeam),
    ignoreFog: viewer.ignoreFog,
    isObserving: () => observerCtx.playbackActive || observerCtx.spectatorHost,
    getCampaignKnowledge: () => world,
    now: () => 10_000,
  });
  const webMcpTool = await bridge.invokeTool('get_campaign_knowledge', {});
  const webMcpInspectShop = await bridge.invokeTool('get_campaign_knowledge', {
    entityId: 'struct-corner-shop',
    entityKind: 'building',
  });
  const webMcpInspectBridge = await bridge.invokeTool('get_campaign_knowledge', {
    entityId: 'bridge-harbor-causeway',
    entityKind: 'bridge',
  });
  const webMcpInspectRival = await bridge.invokeTool('get_campaign_knowledge', {
    entityId: inspectTargets.rivalId,
    entityKind: 'unit',
  });
  const webMcpInspectStealthed = await bridge.invokeTool('get_campaign_knowledge', {
    entityId: inspectTargets.stealthedId,
    entityKind: 'unit',
  });

  return {
    hud,
    audio,
    captions,
    entityViews,
    observer,
    observerShop,
    webMcpDirect,
    webMcpTool,
    webMcpInspectShop,
    webMcpInspectBridge,
    webMcpInspectRival,
    webMcpInspectStealthed,
  };
}

describe('Campaign Knowledge Gate (#332)', () => {
  test('separates all 4 observation tiers and enforces scan shape_contact vs specified friendly witness', () => {
    assert.deepEqual(CAMPAIGN_OBSERVATION_TIERS, [
      'current_sight',
      'remembered_scene',
      'known_address_or_rumor',
      'public_dispatch',
    ]);

    const { sim, simLike, world, friendlyTank, friendlySkimmer } = buildSunkenHarborFixture({
      includeScan: true,
      shopOwner: 1,
      bridgeState: 'collapsed',
    });
    const playerViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });

    // 1. Scan alone reveals ONLY shape_contact — never note text, passenger identity, parcel, or owner.
    const hudScanned = projectCampaignHudObservation(simLike, world, playerViewer);
    const scannedPellClue = hudScanned.currentSight.clues.find((c) => c.id === 'clue-pell-lens');
    assert.ok(scannedPellClue, 'Allied scan should pick up a coarse silhouette for Pell Dart clue');
    assert.equal(scannedPellClue.tier, 'current_sight');
    assert.equal(scannedPellClue.discoveryMode, 'shape_contact');
    assert.equal(scannedPellClue.shapeLabel, 'Cracked skimmer silhouette');
    assert.equal(scannedPellClue.passengerIdentity, null, 'Scan MUST NOT identify passenger');
    assert.equal(scannedPellClue.noteText, null, 'Scan MUST NOT read a note');
    assert.equal(scannedPellClue.parcelSummary, null, 'Scan MUST NOT inspect a parcel');
    assert.equal(scannedPellClue.witnessedTitle, null);

    // Scan may expose an unstealthed patrol contact as shape_contact without leaking owner/identity.
    const scannedRival = hudScanned.currentSight.contacts.find((c) => c.id === 'contact-rival-launch');
    assert.ok(scannedRival);
    assert.equal(scannedRival.discoveryMode, 'shape_contact');
    assert.equal(scannedRival.patrolExposed, true);
    assert.equal(scannedRival.ownerTeam, null);

    // 2. Bringing live sight with the WRONG unit type (tank instead of required skimmer/scout) STILL cannot identify Pell.
    setFogTile(sim, PELL_DART_POS.x, PELL_DART_POS.z, FOG_VISIBLE, 3);
    friendlyTank.x = PELL_DART_POS.x - 4;
    friendlyTank.z = PELL_DART_POS.z;
    const wrongWitnessClue = resolveCampaignClueObservation(simLike, world, world.clues[0], playerViewer);
    assert.ok(wrongWitnessClue);
    assert.equal(wrongWitnessClue.discoveryMode, 'shape_contact');
    assert.equal(wrongWitnessClue.passengerIdentity, null);
    assert.equal(wrongWitnessClue.noteText, null);

    // 3. Specified friendly witness (skimmer) within maxDistance AND current sight unlocks witnessed_discovery.
    friendlySkimmer.x = PELL_DART_POS.x - 5;
    friendlySkimmer.z = PELL_DART_POS.z;
    const witnessedClue = resolveCampaignClueObservation(simLike, world, world.clues[0], playerViewer);
    assert.ok(witnessedClue);
    assert.equal(witnessedClue.tier, 'current_sight');
    assert.equal(witnessedClue.discoveryMode, 'witnessed_discovery');
    assert.equal(witnessedClue.witnessUnitId, friendlySkimmer.id);
    assert.equal(witnessedClue.witnessUnitType, 'skimmer');
    assert.equal(witnessedClue.passengerIdentity, 'Pell (inside cracked guidance lens)');
    assert.equal(witnessedClue.noteText, 'Meet at the tile ramp once three genuine street eyes align.');
    assert.equal(witnessedClue.parcelSummary, 'Sealed guidance optical case');

    // 4. Pure ledger advancement records witnessed clue without mutating previous ledger, and when vision drops
    // the moving clue keeps its witnessed record in remembered_scene WITHOUT live coordinates.
    const prevLedgerSnapshot = structuredClone(world.teamLedgers[0]);
    const nextLedger = advanceCampaignKnowledgeLedger(world.teamLedgers[0], simLike, world, playerViewer);
    assert.deepEqual(world.teamLedgers[0], prevLedgerSnapshot, 'advanceCampaignKnowledgeLedger must not mutate input');
    assert.ok(nextLedger.witnessedClues['clue-pell-lens']);
    // Unseen Corner Shop and Bridge remain frozen at tick 40 in nextLedger
    assert.equal(nextLedger.rememberedStructures['struct-corner-shop'].ownerTeam, -1);
    assert.equal(nextLedger.rememberedBridges['bridge-harbor-causeway'].state, 'intact');

    setFogTile(sim, PELL_DART_POS.x, PELL_DART_POS.z, FOG_EXPLORED, 3);
    const updatedWorld: CampaignKnowledgeWorld = { ...world, activeScans: [], teamLedgers: { 0: nextLedger } };
    const afterLeavingHud = projectCampaignHudObservation(simLike, updatedWorld, playerViewer);
    assert.equal(afterLeavingHud.currentSight.clues.length, 0);
    const archivedPell = afterLeavingHud.rememberedScene.witnessedClues.find((c) => c.id === 'clue-pell-lens');
    assert.ok(archivedPell);
    assert.equal(archivedPell.tier, 'remembered_scene');
    assert.equal(archivedPell.passengerIdentity, 'Pell (inside cracked guidance lens)');
    assert.equal(archivedPell.x, null, 'Moving witnessed clue must not leak live coordinates out of sight');
    assert.equal(archivedPell.z, null);
  });

  test('preserves stale caller rumors, strips hidden squad telemetry from public dispatches, and keeps silent-playthrough caption parity', () => {
    const { sim, simLike, world, rivalUnit } = buildSunkenHarborFixture({
      rivalPos: { x: 180, z: 180 }, // Rival ALREADY LEFT D4 while out of sight
      includeExtraDispatchFields: true,
      tick: 300,
    });
    const playerViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });

    // Out of sight: rumor preserves caller's stale report at D4 and NEVER substitutes live E5 position.
    const hud = projectCampaignHudObservation(simLike, world, playerViewer);
    const watchmanRumor = hud.knownAddressesAndRumors.find((r) => r.id === 'rumor-rival-docked');
    assert.ok(watchmanRumor);
    assert.equal(watchmanRumor.tier, 'known_address_or_rumor');
    assert.equal(watchmanRumor.coord, 'D4');
    assert.equal(watchmanRumor.reportedAtTick, 100);
    assert.equal(watchmanRumor.source, 'Phone caller (Night Watchman)');
    assert.equal(watchmanRumor.stale, true);
    assert.equal(watchmanRumor.verificationStatus, 'unverified');

    // Public dispatch is district-wide only and drops any smuggled hidden squad coordinates.
    assert.equal(hud.publicDispatches.length, 1);
    const dispatch = hud.publicDispatches[0] as unknown as Record<string, unknown>;
    assert.equal(dispatch.tier, 'public_dispatch');
    assert.equal(dispatch.scope, 'district');
    assert.equal('hiddenSquadX' in dispatch, false);
    assert.equal('hiddenSquadZ' in dispatch, false);
    assert.equal('secretSquadId' in dispatch, false);

    // Audio & captions obey exact same sight/stealth/phone/broadcast rules + silent playthrough parity.
    const audio = projectCampaignAudioObservation(simLike, world, playerViewer);
    const captions = projectCampaignCaptionObservation(simLike, world, playerViewer);
    const audioIds = audio.cues.map((c) => c.id);
    const captionIds = captions.captions.map((c) => c.id);
    assert.deepEqual(audioIds, ['cue-visible-dock-lamp', 'cue-phone-watchman', 'cue-public-horn']);
    assert.deepEqual(captionIds, ['cue-visible-dock-lamp', 'cue-phone-watchman', 'cue-public-horn']);

    // District broadcast audio/caption MUST NOT expose rival coordinates even if raw cue carried x/z.
    const hornAudio = must(audio.cues.find((c) => c.id === 'cue-public-horn'));
    const hornCaption = must(captions.captions.find((c) => c.id === 'cue-public-horn'));
    assert.equal(hornAudio.x, null);
    assert.equal(hornAudio.z, null);
    assert.equal(hornCaption.x, null);
    assert.equal(hornCaption.z, null);
    assert.ok(hornCaption.verbatimText && hornCaption.soundDescription, 'Silent playthrough needs verbatim + sound');

    // Moving allied sight onto D4 contradicts the stale caller report without revealing where the rival went.
    setFogTile(sim, RUMOR_POS.x, RUMOR_POS.z, FOG_VISIBLE, 3);
    assert.equal(isCampaignPointInCurrentSight(simLike, RUMOR_POS.x, RUMOR_POS.z, playerViewer), true);
    const verifiedHud = projectCampaignHudObservation(simLike, world, playerViewer);
    const verifiedRumor = must(verifiedHud.knownAddressesAndRumors.find((r) => r.id === 'rumor-rival-docked'));
    assert.equal(verifiedRumor.verificationStatus, 'contradicted');
    assert.equal(verifiedRumor.stale, true);
    assert.equal(verifiedRumor.coord, 'D4');

    // Even if the rival is actually sitting at D4 while CLOAKED, stealth still prevents confirming it!
    rivalUnit.x = RUMOR_POS.x;
    rivalUnit.z = RUMOR_POS.z;
    rivalUnit.cloaked = true;
    const stealthedWorld: CampaignKnowledgeWorld = {
      ...world,
      contacts: world.contacts.map((c) =>
        c.id === 'contact-rival-launch' ? { ...c, x: RUMOR_POS.x, z: RUMOR_POS.z, cloaked: true } : c
      ),
    };
    const stealthCheckHud = projectCampaignHudObservation(simLike, stealthedWorld, playerViewer);
    const stealthRumor = must(stealthCheckHud.knownAddressesAndRumors.find((r) => r.id === 'rumor-rival-docked'));
    assert.equal(stealthRumor.verificationStatus, 'contradicted');
  });

  test('gates unseen ownership, moving targets, stealth, and bridge changes across HUD, audio, captions, inspectors, observers, and WebMCP', async () => {
    const { sim, simLike, world, friendlyTank, rivalUnit, stealthedScout, armedSleeper } = buildSunkenHarborFixture({
      shopOwner: 1,
      shopStatus: 'occupied',
      shopSign: 'INDEX SEIZED',
      bridgeState: 'collapsed',
      rivalPos: { x: 170, z: 170 },
      includeStealthedUnit: true,
      includeArmedSleeper: true,
    });
    const scout = must(stealthedScout);
    const sleeper = must(armedSleeper);

    const playerViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
    const playerCtx: CampaignObserverContext = {
      playbackActive: false,
      spectatorHost: false,
      localTeam: 0,
      ignoreFog: true, // Active players MUST NEVER bypass fog even if caller sets ignoreFog!
    };
    assert.equal(resolveCampaignObserverViewer(playerCtx).ignoreFog, false);
    assert.equal(resolveCampaignObserverViewer(playerCtx).mode, 'player');

    const povCtx: CampaignObserverContext = {
      playbackActive: true,
      spectatorHost: false,
      localTeam: -1,
      povTeam: 0,
    };
    const omniscientCtx: CampaignObserverContext = {
      playbackActive: true,
      spectatorHost: true,
      localTeam: -1,
    };

    const playerOut = await collectAllSixSurfaceOutputs(sim, world, playerViewer, playerCtx, {
      rivalId: rivalUnit.id,
      stealthedId: scout.id,
      friendlyId: friendlyTank.id,
    });

    // 1. HUD: frozen remembered shop/bridge; zero moving enemy, stealthed unit, or unseen clue leaks.
    assert.equal(playerOut.hud.currentSight.structures.length, 0);
    assert.equal(playerOut.hud.currentSight.bridges.length, 0);
    assert.equal(playerOut.hud.currentSight.contacts.length, 0);
    assert.equal(playerOut.hud.currentSight.clues.length, 0);
    assert.equal(playerOut.hud.rememberedScene.structures[0].ownerTeam, -1);
    assert.equal(playerOut.hud.rememberedScene.structures[0].signText, '60-MIN PHOTO');
    assert.equal(playerOut.hud.rememberedScene.bridges[0].state, 'intact');

    // 2 & 3. Audio & Captions: silent for unseen collapse, unseen sign/shutter, stealthed whisper, unpicked phone.
    for (const blockedId of [
      'cue-unseen-bridge-collapse',
      'cue-unseen-sign-change',
      'cue-unseen-shutter-latch',
      'cue-stealthed-whisper',
      'cue-unpicked-phone',
    ]) {
      assert.equal(
        playerOut.audio.cues.some((c) => c.id === blockedId),
        false,
        `Audio must hide ${blockedId}`
      );
      assert.equal(
        playerOut.captions.captions.some((c) => c.id === blockedId),
        false,
        `Captions must hide ${blockedId}`
      );
    }

    // 4. Entity Inspector (`entityStats.ts` + `knowledgeGate.ts`):
    assert.equal(playerOut.entityViews.shop.tier, 'remembered_scene');
    assert.equal(playerOut.entityViews.shop.campaignView.ownerTeam, -1);
    assert.equal(playerOut.entityViews.shop.campaignView.signText, '60-MIN PHOTO');
    assert.equal(playerOut.entityViews.shop.inspector, null, 'Remembered structure must not leak live inspector stats');

    assert.equal(playerOut.entityViews.bridge.tier, 'remembered_scene');
    assert.equal(playerOut.entityViews.bridge.campaignView.status, 'intact');
    assert.equal(playerOut.entityViews.bridge.inspector, null);

    assert.equal(playerOut.entityViews.rival.visible, false);
    assert.equal(playerOut.entityViews.rival.inspector, null);
    assert.equal(playerOut.entityViews.stealthed.visible, false);
    assert.equal(playerOut.entityViews.stealthed.inspector, null);
    assert.equal(playerOut.entityViews.clue.visible, false);

    // Armed enemy sleeper inside visible tile stays hidden in campaign-safe inspector.
    const sleeperInspect = getCampaignSafeEntityInspectorData(sim as unknown as SimulationLike, sleeper, {
      viewer: playerViewer,
      campaignWorld: world,
    });
    assert.equal(sleeperInspect.visible, false);
    assert.equal(sleeperInspect.inspector, null);

    // Own visible unit gets full live inspector stats.
    assert.equal(playerOut.entityViews.friendly.visible, true);
    assert.equal(playerOut.entityViews.friendly.tier, 'current_sight');
    assert.ok(playerOut.entityViews.friendly.inspector && playerOut.entityViews.friendly.inspector.maxHp > 0);

    // 5. Observer Gate: locked team-0 POV (even through PovSimView) matches player fog; omniscient sees full truth.
    const povView = createPovSimView(sim, 0).view as unknown as CampaignKnowledgeSimLike;
    const povProj = projectCampaignObserverObservation(povView, world, povCtx);
    assert.equal(povProj.observing, true);
    assert.equal(povProj.canCommand, false);
    assert.equal(povProj.viewer.mode, 'observer_pov');
    assert.equal(povProj.hud.rememberedScene.structures[0].ownerTeam, -1);
    assert.equal(povProj.hud.rememberedScene.bridges[0].state, 'intact');
    assert.equal(
      isCampaignCueVisibleToObserver(
        must(world.sensoryCues.find((c) => c.id === 'cue-stealthed-whisper')),
        povView,
        world,
        povCtx
      ),
      false
    );

    const omniProj = projectCampaignObserverObservation(simLike, world, omniscientCtx);
    assert.equal(omniProj.observing, true);
    assert.equal(omniProj.canCommand, false);
    assert.equal(omniProj.viewer.mode, 'observer_all');
    assert.equal(omniProj.hud.currentSight.structures[0].ownerTeam, 1);
    assert.equal(omniProj.hud.currentSight.bridges[0].state, 'collapsed');
    assert.equal(omniProj.hud.currentSight.contacts.length, 2);
    assert.equal(
      isCampaignCueVisibleToObserver(
        must(world.sensoryCues.find((c) => c.id === 'cue-stealthed-whisper')),
        simLike,
        world,
        omniscientCtx
      ),
      true
    );

    // 6. WebMCP: campaign bridge registers readOnly get_campaign_knowledge + match status summary without leaking FoW,
    // while non-campaign skirmish bridges preserve the exact canonical tool list untouched.
    const skirmishBridge = new WebMcpBridge({
      getSim: () => sim as unknown as WebMcpSimLike,
      getLocalTeam: () => 0,
    });
    assert.deepEqual(
      skirmishBridge.listTools().map((t) => t.name),
      [...WEBMCP_TOOL_NAMES],
      'Non-campaign WebMCP bridge must leave canonical tool list untouched'
    );

    const campaignBridge = new WebMcpBridge({
      getSim: () => sim as unknown as WebMcpSimLike,
      getLocalTeam: () => 0,
      getCampaignKnowledge: () => world,
      now: () => 10_000,
    });
    const campaignToolMeta = campaignBridge.listTools().find((t) => t.name === 'get_campaign_knowledge');
    assert.ok(campaignToolMeta && campaignToolMeta.annotations?.readOnlyHint === true);

    const matchStatus = (await campaignBridge.invokeTool('get_match_status', {})) as {
      ok: boolean;
      campaignKnowledge?: { rememberedScene: { bridges: Array<{ state: string }> } };
    };
    assert.equal(matchStatus.ok, true);
    assert.equal(matchStatus.campaignKnowledge?.rememberedScene.bridges[0].state, 'intact');
    assert.equal((playerOut.webMcpInspectShop.inspectedEntity as { ownerTeam: number }).ownerTeam, -1);
    assert.equal((playerOut.webMcpInspectBridge.inspectedEntity as { status: string }).status, 'intact');
    assert.equal((playerOut.webMcpInspectRival.inspectedEntity as { visible: boolean }).visible, false);
    assert.equal((playerOut.webMcpInspectStealthed.inspectedEntity as { visible: boolean }).visible, false);
  });

  test('enforces zero simulation/ledger mutation and hidden-state indistinguishability across all 6 surfaces', async () => {
    // Scenario A vs Scenario B differ ONLY in unobserved hidden state:
    // - unseen structure ownership/status/sign/HP
    // - unseen bridge state (intact vs collapsed)
    // - unseen moving rival position & liveness
    // - stealthed enemy unit present on a visible tile vs absent
    // - extra smuggled metadata on public dispatch
    const fixA = buildSunkenHarborFixture({
      shopOwner: -1,
      shopStatus: 'shutter_closed',
      shopSign: '60-MIN PHOTO',
      shopHp: 800,
      bridgeState: 'intact',
      rivalPos: RUMOR_POS,
      rivalAlive: true,
      includeStealthedUnit: true,
      includeArmedSleeper: true,
      includeExtraDispatchFields: false,
    });
    const fixB = buildSunkenHarborFixture({
      shopOwner: 1,
      shopStatus: 'occupied',
      shopSign: 'INDEX SEIZED',
      shopHp: 120,
      bridgeState: 'collapsed',
      rivalPos: { x: 184, z: 184 },
      rivalAlive: false,
      includeStealthedUnit: false,
      includeArmedSleeper: false,
      includeExtraDispatchFields: true,
    });

    // Deep-freeze both campaign knowledge worlds so ANY attempted mutation throws immediately.
    deepFreeze(fixA.world);
    deepFreeze(fixB.world);

    const simASerializedBefore = structuredClone(fixA.sim.serializeState());
    const simAFogBefore = Array.from(fixA.sim.fog.grid);
    const worldABefore = structuredClone(fixA.world);

    const playerViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
    const povViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'observer_pov' });
    const playerCtx: CampaignObserverContext = { playbackActive: false, spectatorHost: false, localTeam: 0 };
    const povCtx: CampaignObserverContext = { playbackActive: true, spectatorHost: false, localTeam: -1, povTeam: 0 };

    const stealthedTargetId = must(fixA.stealthedScout).id;
    const outAPlayer = await collectAllSixSurfaceOutputs(fixA.sim, fixA.world, playerViewer, playerCtx, {
      rivalId: fixA.rivalUnit.id,
      stealthedId: stealthedTargetId,
      friendlyId: fixA.friendlyTank.id,
    });
    const outBPlayer = await collectAllSixSurfaceOutputs(fixB.sim, fixB.world, playerViewer, playerCtx, {
      rivalId: fixB.rivalUnit.id,
      stealthedId: stealthedTargetId,
      friendlyId: fixB.friendlyTank.id,
    });

    // 1. Strict zero-mutation check before and after running all 6 projections + inspector + WebMCP queries.
    assert.deepEqual(fixA.sim.serializeState(), simASerializedBefore, 'Simulation state must never be mutated');
    assert.deepEqual(Array.from(fixA.sim.fog.grid), simAFogBefore, 'Fog grid must never be mutated');
    assert.deepEqual(fixA.world, worldABefore, 'Campaign knowledge world/ledger must never be mutated');

    // 2. Strict hidden-state indistinguishability across EVERY surface for fog-bound player!
    assert.deepEqual(outAPlayer.hud, outBPlayer.hud, 'HUD must be identical when only hidden state differs');
    assert.deepEqual(outAPlayer.audio, outBPlayer.audio, 'Audio must be identical when only hidden state differs');
    assert.deepEqual(
      outAPlayer.captions,
      outBPlayer.captions,
      'Captions must be identical when only hidden state differs'
    );
    assert.deepEqual(
      outAPlayer.entityViews,
      outBPlayer.entityViews,
      'Entity inspector views must be identical when only hidden state differs'
    );
    assert.deepEqual(
      outAPlayer.observer,
      outBPlayer.observer,
      'Observer projection must be identical when only hidden state differs'
    );
    assert.deepEqual(outAPlayer.observerShop, outBPlayer.observerShop);
    assert.deepEqual(
      outAPlayer.webMcpDirect,
      outBPlayer.webMcpDirect,
      'WebMCP summary must be identical when only hidden state differs'
    );
    assert.deepEqual(outAPlayer.webMcpTool, outBPlayer.webMcpTool);
    assert.deepEqual(outAPlayer.webMcpInspectShop, outBPlayer.webMcpInspectShop);
    assert.deepEqual(outAPlayer.webMcpInspectBridge, outBPlayer.webMcpInspectBridge);
    assert.deepEqual(outAPlayer.webMcpInspectRival, outBPlayer.webMcpInspectRival);
    assert.deepEqual(outAPlayer.webMcpInspectStealthed, outBPlayer.webMcpInspectStealthed);

    // 3. Same indistinguishability holds for locked team-0 POV observer!
    const outAPov = await collectAllSixSurfaceOutputs(fixA.sim, fixA.world, povViewer, povCtx, {
      rivalId: fixA.rivalUnit.id,
      stealthedId: stealthedTargetId,
      friendlyId: fixA.friendlyTank.id,
    });
    const outBPov = await collectAllSixSurfaceOutputs(fixB.sim, fixB.world, povViewer, povCtx, {
      rivalId: fixB.rivalUnit.id,
      stealthedId: stealthedTargetId,
      friendlyId: fixB.friendlyTank.id,
    });
    assert.deepEqual(outAPov, outBPov, 'Locked team POV observer must be identical when only hidden state differs');

    // 3b. Armed enemy sleeper on a FOG_VISIBLE tile (fixA) is bit-identical to no sleeper at all (fixB)!
    const sleeperA = must(fixA.armedSleeper);
    const sleeperInspA = getCampaignSafeEntityInspectorData(fixA.sim as unknown as SimulationLike, sleeperA, {
      viewer: playerViewer,
      campaignWorld: fixA.world,
    });
    const sleeperInspB = getCampaignSafeEntityInspectorData(
      fixB.sim as unknown as SimulationLike,
      { id: sleeperA.id, kind: 'building' },
      { viewer: playerViewer, campaignWorld: fixB.world }
    );
    assert.deepEqual(
      sleeperInspA,
      sleeperInspB,
      'Armed enemy sleeper on a visible tile must be indistinguishable from empty ground'
    );

    // 4. Sanity check: omniscient observer DOES distinguish Scenario A from Scenario B (non-vacuous test!).
    const omniViewer = createCampaignKnowledgeViewer({ viewerTeam: -1, mode: 'observer_all', ignoreFog: true });
    const omniA = projectCampaignWebMcpObservation(fixA.simLike, fixA.world, omniViewer);
    const omniB = projectCampaignWebMcpObservation(fixB.simLike, fixB.world, omniViewer);
    assert.notDeepEqual(omniA, omniB, 'Omniscient observer must see the underlying hidden-state differences');
    assert.equal(omniA.currentSight.bridges[0].state, 'intact');
    assert.equal(omniB.currentSight.bridges[0].state, 'collapsed');
    assert.equal(omniA.currentSight.structures[0].ownerTeam, -1);
    assert.equal(omniB.currentSight.structures[0].ownerTeam, 1);

    // Direct sensory cue predicate check
    const unseenCollapseCue = must(fixB.world.sensoryCues.find((c) => c.id === 'cue-unseen-bridge-collapse'));
    assert.equal(isCampaignSensoryCueVisible(unseenCollapseCue, fixB.simLike, fixB.world, playerViewer), false);
    assert.equal(isCampaignSensoryCueVisible(unseenCollapseCue, fixB.simLike, fixB.world, omniViewer), true);

    // 5. Compare simulation state before & after a frame + inspector/WebMCP queries: identical deterministic trajectory!
    const simQueried = new Simulation({ mapId: 'rustbasin', seed: 901, enableAI: false, weatherEnabled: false });
    const simControl = new Simulation({ mapId: 'rustbasin', seed: 901, enableAI: false, weatherEnabled: false });
    simQueried.step(SIM_DT);
    simControl.step(SIM_DT);
    const beforeQueries = structuredClone(simQueried.serializeState());
    await collectAllSixSurfaceOutputs(simQueried, fixA.world, playerViewer, playerCtx, {
      rivalId: fixA.rivalUnit.id,
      stealthedId: stealthedTargetId,
      friendlyId: simQueried.units[0]?.id ?? 1,
    });
    assert.deepEqual(simQueried.serializeState(), beforeQueries, 'Queries after a frame must cause zero sim writes');
    simQueried.step(SIM_DT);
    simControl.step(SIM_DT);
    assert.deepEqual(
      simQueried.serializeState(),
      simControl.serializeState(),
      'Queries must not perturb subsequent deterministic simulation frames'
    );
  });

  test('respects allied vision sharing, bridge span visibility, and stealth-scan boundaries', () => {
    const { sim, simLike, world, stealthedScout } = buildSunkenHarborFixture({
      includeScan: true,
      scanDetectsStealth: false,
      bridgeState: 'collapsed',
      includeStealthedUnit: true,
    });
    const scout = must(stealthedScout);
    const playerViewer = createCampaignKnowledgeViewer({
      viewerTeam: 0,
      mode: 'player',
      isAllyTeam: (a, b) => a === b || (a === 0 && b === 1),
    });

    // Standard scan without detectsStealth NEVER exposes cloaked patrol even if scan covers its coords.
    const worldWithScanOverStealth: CampaignKnowledgeWorld = {
      ...world,
      activeScans: [
        {
          id: 'std-scan',
          team: 0,
          x: scout.x,
          z: scout.z,
          radius: 15,
          startedAtTick: 0,
          expiresAtTick: 500,
          detectsStealth: false,
          canExposePatrol: true,
        },
      ],
    };
    const stealthClue = must(world.clues.find((c) => c.id === 'clue-stealthed-patrol'));
    const noDetectViewer = createCampaignKnowledgeViewer({ viewerTeam: 0, mode: 'player' });
    assert.equal(resolveCampaignClueObservation(simLike, worldWithScanOverStealth, stealthClue, noDetectViewer), null);

    // Detector scan (detectsStealth: true) exposes ONLY shape_contact (patrol), NEVER passengerIdentity!
    const worldWithDetectorScan: CampaignKnowledgeWorld = {
      ...world,
      activeScans: [{ ...worldWithScanOverStealth.activeScans![0], detectsStealth: true }],
    };
    const exposedPatrol = resolveCampaignClueObservation(simLike, worldWithDetectorScan, stealthClue, noDetectViewer);
    assert.ok(exposedPatrol);
    assert.equal(exposedPatrol.discoveryMode, 'shape_contact');
    assert.equal(exposedPatrol.patrolExposed, true);
    assert.equal(exposedPatrol.passengerIdentity, null);

    // Allied team fog grants allied current_sight on a bridge span point (updating bridge from remembered -> current_sight).
    const spanX = BRIDGE_POS.x + 4;
    const spanZ = BRIDGE_POS.z;
    const tx = Math.floor(spanX / TILE_SIZE);
    const tz = Math.floor(spanZ / TILE_SIZE);
    sim.teamFogs[1].grid[tz * MAP_SIZE + tx] = FOG_VISIBLE;
    const alliedHud = projectCampaignHudObservation(simLike, world, playerViewer);
    assert.equal(alliedHud.currentSight.bridges.length, 1);
    assert.equal(alliedHud.currentSight.bridges[0].state, 'collapsed');
    assert.equal(alliedHud.rememberedScene.bridges.length, 0);
  });
});
