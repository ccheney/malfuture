// Phase 5 review fixes (#26, #93 to #102): sign list, sign truth, wayfinding atlas, WebMCP fog,
// reactive signs and Prompt API copy. Every case runs on a small hand-made input.
import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { buildWayfindingSignList, turnArrowForHeadings, wayfindingPropKey } from '../src/game/map/wayfindingSigns.js';
import { auditSignTruth } from '../src/game/map/mapAudit.js';
import {
  WAYFINDING_SLOTS,
  WayfindingAtlas,
  buildWayfindingPlan,
  fitPlateFontPx,
  formatHazardTypeLabel,
  formatWayfindingPlateText,
  isWayfindingMountCompatible,
  resolveWayfindingSlotForProp,
} from '../src/engine/wayfindingAtlas.js';
import { Simulation } from '../src/game/simulation.js';
import { FOG_EXPLORED, FOG_UNEXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { WebMcpBridge } from '../src/net/webmcp.js';
import { TILE_SIZE } from '../src/engine/math.js';
import { createRustbasinRewindSim } from './testModeHelpers.js';
import {
  type SignageFakeElement,
  createProxySignageGl,
  createSignageDomHost,
  createSignageMockGl,
} from './mapRenderBatchHelpers.js';

const TILE = 2;
// World position of a prop standing on tile (tx, tz).
const at = (tx: number, tz: number) => ({ x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE });
// Prop yaw whose first sign face is read by traffic heading (dx, dz): the face normal points back
// at the reader, so normal = -(dx, dz) = (sin yaw, cos yaw).
const yawForTravel = (dx: number, dz: number) => Math.atan2(-dx, -dz);

interface HandProp {
  id: number;
  type: string;
  x: number;
  z: number;
  y: number;
  yaw: number;
  scale: number;
}

interface HandGeoVent {
  id: string;
  tx: number;
  tz: number;
  radius: number;
}

interface HandSceneSite {
  id: string;
  kitId: string;
  name: string;
  hazardKind?: string;
  tx: number;
  tz: number;
  tier: string;
}

/**
 * Hand-made map, tiles:
 *
 *   Ashfall Commons (10,50) ── L0 highway ── Kestrel Junction (50,50) ── L1 highway ── Basalt Terrace (90,50)
 *                                                    │
 *                                               L2 arterial
 *                                                    │
 *                                            Drift Arcade (50,90)
 *
 * One two-faced gantry stands on L0 at tile (30,50), facing traffic both ways.
 */
function makeHandMap({
  severL1 = false,
  extraProps = [],
  geoVents = [],
  sceneSites = [],
}: {
  severL1?: boolean;
  extraProps?: HandProp[];
  geoVents?: HandGeoVent[];
  sceneSites?: HandSceneSite[];
} = {}) {
  const places = [
    { id: 0, kind: 'district', tx: 10, tz: 50, name: 'Ashfall Commons' },
    { id: 1, kind: 'junction', tx: 50, tz: 50, name: 'Kestrel Junction' },
    { id: 2, kind: 'district', tx: 90, tz: 50, name: 'Basalt Terrace' },
    { id: 3, kind: 'scene', tx: 50, tz: 90, name: 'Drift Arcade' },
  ];
  const links = [
    {
      id: 0,
      cls: 'highway' as const,
      from: 0,
      to: 1,
      path: [
        [10, 50],
        [30, 50],
        [50, 50],
      ] as Array<[number, number]>,
      crossings: [],
      state: 'intact' as const,
    },
    {
      id: 1,
      cls: 'highway' as const,
      from: 1,
      to: 2,
      path: [
        [50, 50],
        [70, 50],
        [90, 50],
      ] as Array<[number, number]>,
      crossings: [],
      state: (severL1 ? 'severed' : 'intact') as 'severed' | 'intact',
    },
    {
      id: 2,
      cls: 'arterial' as const,
      from: 1,
      to: 3,
      path: [
        [50, 50],
        [50, 70],
        [50, 90],
      ] as Array<[number, number]>,
      crossings: [],
      state: 'intact' as const,
    },
  ];
  const gantry: HandProp = {
    id: 1,
    type: 'highwayGantrySpan',
    ...at(30, 50),
    y: 0,
    yaw: yawForTravel(1, 0),
    scale: 1,
  };
  return {
    id: 'hand',
    seed: 1,
    size: 128,
    tileSize: TILE,
    worldGraph: { places, links },
    props: [gantry, ...extraProps],
    sceneSites,
    urbanDistricts: [],
    edgePortals: [],
    geoVents,
  };
}

type SignListMapArg = Parameters<typeof buildWayfindingSignList>[0];
type AuditMapArg = Parameters<typeof auditSignTruth>[0];
type PlanMapArg = Parameters<typeof buildWayfindingPlan>[0];

test('#94: destination signs name the next two places along the link the face is read from', () => {
  const map = makeHandMap();
  const signs = buildWayfindingSignList(map as unknown as SignListMapArg);
  const dest = signs.filter((s) => s.kind === 'destination');
  assert.equal(dest.length, 2, 'one sign per gantry face');

  const east = dest.find((s) => s.face === 0);
  const west = dest.find((s) => s.face === 1);
  assert.ok(east && east.destinations && west && west.destinations);
  // Heading east from tile 30: the junction is 20 tiles on, Basalt Terrace 20 + 40 tiles, straight on.
  assert.deepEqual(
    east.destinations.map((d) => [d.placeName, d.distanceTiles, d.arrow]),
    [
      ['Kestrel Junction', 20, '↑'],
      ['Basalt Terrace', 60, '↑'],
    ]
  );
  // Heading west: Ashfall Commons, 20 tiles, and nothing beyond it.
  assert.deepEqual(
    west.destinations.map((d) => [d.placeName, d.distanceTiles, d.arrow]),
    [['Ashfall Commons', 20, '↑']]
  );
  assert.equal(auditSignTruth(map as unknown as AuditMapArg, signs).passed, true);
});

test('#94: turn arrows use +X east, +Z south, so a left bend never gets a right arrow', () => {
  assert.equal(turnArrowForHeadings(1, 0, 1, 0), '↑');
  assert.equal(turnArrowForHeadings(1, 0, 0, 1), '→', 'east then south is a right turn');
  assert.equal(turnArrowForHeadings(1, 0, 0, -1), '←', 'east then north is a left turn');
  assert.equal(turnArrowForHeadings(0, -1, 1, -1), '↗', 'north then north-east bears right');
  assert.equal(turnArrowForHeadings(1, 0, -1, 0), null, 'a U-turn is never on a sign');

  // With L1 severed, the walk past Kestrel Junction turns south onto L2: a right turn heading east.
  const map = makeHandMap({ severL1: true });
  const east = buildWayfindingSignList(map as unknown as SignListMapArg).find(
    (s) => s.kind === 'destination' && s.face === 0
  );
  assert.ok(east && east.destinations);
  assert.deepEqual(
    east.destinations.map((d) => [d.placeName, d.distanceTiles, d.arrow]),
    [
      ['Kestrel Junction', 20, '↑'],
      ['Drift Arcade', 60, '→'],
    ]
  );
});

test('#100: sign truth fails when a road a sign depends on is severed, and checks closed-road boards', () => {
  const intact = makeHandMap();
  const signs = buildWayfindingSignList(intact as unknown as SignListMapArg);
  assert.equal(auditSignTruth(intact as unknown as AuditMapArg, signs).passed, true);

  // Same signs, L1 now severed: Basalt Terrace can no longer be reached from the gantry.
  const severed = makeHandMap({ severL1: true });
  const report = auditSignTruth(severed as unknown as AuditMapArg, signs);
  assert.equal(report.passed, false);
  assert.equal(report.unreachableOrMissingDestinationCount, 1);
  assert.match(report.violations.join('\n'), /unreachable place "Basalt Terrace"/);

  // A barrier at the junction end of the severed link carries ROAD CLOSED, and passes.
  const barrier = { id: 2, type: 'jerseyBarrierRun', ...at(53, 50), y: 0, yaw: 0, scale: 1 };
  const closedMap = makeHandMap({ severL1: true, extraProps: [barrier] });
  const closedSigns = buildWayfindingSignList(closedMap as unknown as SignListMapArg);
  const closed = closedSigns.filter((s) => s.kind === 'closed_road');
  assert.equal(closed.length, 1);
  assert.equal(closed[0].closedLinkId, 1);
  const closedReport = auditSignTruth(closedMap as unknown as AuditMapArg, closedSigns);
  assert.equal(closedReport.closedRoadSignsCount, 1);
  assert.equal(closedReport.closedRoadViolationCount, 0);
  assert.equal(closedReport.passed, true);

  // The same board once the link is intact again is a lie, and is not skipped.
  const reopened = makeHandMap({ extraProps: [barrier] });
  const reopenedReport = auditSignTruth(reopened as unknown as AuditMapArg, closedSigns);
  assert.equal(reopenedReport.closedRoadViolationCount, 1);
  assert.equal(reopenedReport.passed, false);
});

test('#100: a hazard counts as signed only by a board for that hazard', () => {
  const vents = [
    { id: 'vent_a', tx: 70, tz: 70, radius: 3 },
    { id: 'vent_b', tx: 20, tz: 80, radius: 3 },
  ];
  const board = { id: 3, type: 'jerseyBarrierRun', ...at(73, 70), y: 0, yaw: 0, scale: 1 };
  const crosswalk = { id: 4, type: 'crosswalkSignalArch', ...at(22, 80), y: 0, yaw: 0, scale: 1 };
  const map = makeHandMap({ geoVents: vents, extraProps: [board, crosswalk] });
  const signs = buildWayfindingSignList(map as unknown as SignListMapArg);
  const hazardSigns = signs.filter((s) => s.kind === 'hazard');
  assert.equal(hazardSigns.length, 1, 'a crosswalk arch has no sign mount, so it carries no board');
  assert.equal(hazardSigns[0].hazardId, 'vent_a');
  assert.equal(hazardSigns[0].causeName, 'Geothermal Vent');

  const report = auditSignTruth(map as unknown as AuditMapArg, signs);
  assert.equal(report.hazardsTotal, 2);
  assert.equal(report.hazardsWithWarningSignCount, 1);
  assert.equal(report.passed, false);
  assert.match(report.violations.join('\n'), /hazard heat:vent_b/);

  // A board for vent_a moved next to vent_b still does not sign vent_b.
  const moved = signs.map((s) => (s.kind === 'hazard' ? { ...s, tx: 22, tz: 80 } : s));
  assert.equal(auditSignTruth(map as unknown as AuditMapArg, moved).hazardsWithWarningSignCount, 1);
});

test('#94: hazard boards name type and cause only, cover every hazard kind, and never cut a word', () => {
  for (const kind of ['acid', 'cryo', 'heat', 'emp', 'stealth', 'choke', 'cryo_leak']) {
    assert.notEqual(formatHazardTypeLabel(kind), 'HAZARD', `${kind} needs a type label`);
  }
  const text = formatWayfindingPlateText({
    id: 'h',
    kind: 'hazard',
    tx: 0,
    tz: 0,
    hazardKind: 'cryo',
    hazardId: 'x',
    causeName: 'Cryo Relief Pump House',
  });
  assert.ok(text);
  assert.equal(text.kicker, 'HAZARD // CRYO');
  assert.equal(text.title, 'CAUSE: CRYO RELIEF PUMP HOUSE');

  // Two hazards of the same kit share one board, and that board names no site.
  const sites = [
    {
      id: 's1',
      kitId: 'hazard_x',
      name: 'Pyre Shanty 01',
      hazardKind: 'heat',
      tx: 70,
      tz: 70,
      tier: 'minor',
    },
    {
      id: 's2',
      kitId: 'hazard_x',
      name: 'Onyx Watchpost',
      hazardKind: 'heat',
      tx: 20,
      tz: 80,
      tier: 'minor',
    },
  ];
  const map = makeHandMap({
    geoVents: [
      { id: 'vent_a', tx: 70, tz: 70, radius: 3 },
      { id: 'vent_b', tx: 20, tz: 80, radius: 3 },
    ],
    sceneSites: sites,
    extraProps: [
      { id: 3, type: 'jerseyBarrierRun', ...at(73, 70), y: 0, yaw: 0, scale: 1 },
      { id: 4, type: 'checkpointBarricade', ...at(23, 80), y: 0, yaw: 0, scale: 1 },
    ],
  });
  const plan = buildWayfindingPlan(map as unknown as PlanMapArg);
  const hazardPlates = plan.plates.filter((p) => p.plateKind === 'hazard');
  assert.equal(hazardPlates.length, 1, 'same type and cause share one board');
  for (const plate of plan.plates) {
    const words = `${plate.kicker} ${plate.title} ${plate.sub}`;
    assert.ok(!words.includes('…'), `plate "${words}" must not cut a word`);
    for (const site of sites) {
      assert.ok(!words.includes(site.name.toUpperCase()), `shared board must not name ${site.name}`);
    }
  }
});

test('#94: plates fit the whole name, both paths use one font size, and long names step down', () => {
  const longName = 'Cinder Weighstation Terminal';
  const text = formatWayfindingPlateText({
    id: 'd',
    kind: 'destination',
    tx: 0,
    tz: 0,
    linkId: 4,
    linkCls: 'highway',
    destinations: [{ placeName: longName, placeId: 9, distanceTiles: 62, arrow: '↑' }],
  });
  assert.ok(text);
  assert.equal(text.title, `↑ ${longName.toUpperCase()} · 124M`);
  assert.equal(text.sub, '', 'a one-place sign leaves the second line empty');
  const wide = WAYFINDING_SLOTS[0];
  const px = fitPlateFontPx(text.title, 32, wide.w - 32, (0.6 + 0.05) * 1.04);
  assert.ok(px < 32, 'a long destination line steps the font down instead of cutting the name');
  assert.ok(Array.from(text.title).length * px * 0.65 <= wide.w - 32);
});

test('#94: a prop shows only its own sign, per face, and keeps its tile when it has none', () => {
  const stray = { id: 9, type: 'highwayGantrySpan', ...at(120, 120), y: 0, yaw: 0, scale: 1 };
  const map = makeHandMap({ extraProps: [stray] });
  const plan = buildWayfindingPlan(map as unknown as PlanMapArg);
  const gantry = map.props[0];
  const front = resolveWayfindingSlotForProp(gantry, plan, 'highway', 0);
  const back = resolveWayfindingSlotForProp(gantry, plan, 'highway', Math.PI);
  assert.ok(front >= 0 && back >= 0 && front !== back, 'each face of a gantry has its own plate');
  const plate = (slot: number) => {
    const found = plan.plates.find((p) => p.slotIndex === slot);
    assert.ok(found, `missing plate for slot ${slot}`);
    return found;
  };
  assert.equal(plate(front).title, '↑ KESTREL JUNCTION · 40M');
  assert.equal(plate(front).sub, 'NEXT: ↑ BASALT TERRACE · 120M');
  assert.equal(plate(back).title, '↑ ASHFALL COMMONS · 40M');
  assert.equal(resolveWayfindingSlotForProp(stray, plan, 'highway', 0), -1, 'no road, no plate');
  assert.equal(
    resolveWayfindingSlotForProp({ ...gantry, x: gantry.x + 3 }, plan, 'highway', 0),
    -1,
    'a nearby prop does not borrow another prop’s plate'
  );

  // What every prop resolves to is exactly the list the audit checks.
  const painted: typeof plan.signs = [];
  for (const sign of plan.signs) {
    const prop = map.props.find((p) => wayfindingPropKey(p) === sign.propKey);
    if (!prop) continue;
    const mountYaw = sign.face === 1 ? Math.PI : 0;
    const slot = resolveWayfindingSlotForProp(prop, plan, 'highway', mountYaw);
    if (slot < 0) continue;
    const formatted = formatWayfindingPlateText(sign);
    assert.ok(formatted);
    assert.deepEqual(
      [plate(slot).kicker, plate(slot).title, plate(slot).sub],
      [formatted.kicker, formatted.title, formatted.sub]
    );
    painted.push(sign);
  }
  assert.ok(painted.length >= 2);
  assert.equal(auditSignTruth(map as unknown as AuditMapArg, painted).passed, true);
});

test('#94: plates go only on mounts close to their shape', () => {
  const wide = 0;
  const square = 48;
  assert.equal(isWayfindingMountCompatible(wide, 3.4, 0.68), true, 'gantry 5:1');
  assert.equal(isWayfindingMountCompatible(wide, 1.65, 0.36), true, 'lantern arch');
  assert.equal(isWayfindingMountCompatible(wide, 0.56, 1.08), false, 'tall neon sign');
  assert.equal(isWayfindingMountCompatible(wide, 1.44, 0.82), false, 'holo billboard');
  assert.equal(isWayfindingMountCompatible(square, 0.38, 0.38), true, 'hazard fence plate');
  assert.equal(isWayfindingMountCompatible(square, 2.4, 0.42), false);
});

test('#94: the HTML path bakes Canvas2D first and uploads only once its own plates are painted', () => {
  const prevDoc = globalThis.document;
  const { document, makeEl, ctx2d } = createSignageDomHost();
  globalThis.document = document as unknown as Document;
  try {
    const canvas = makeEl('canvas');
    let paintRequests = 0;
    canvas.requestPaint = () => paintRequests++;
    const calls: string[] = [];
    const gl = createSignageMockGl({
      withElementUpload: true,
      onTexSubImage: () => calls.push('canvas2d'),
      onTexElementSubImage: (_t, _l, _x, _y, el) => calls.push(`html:${(el as { id?: string } | null)?.id}`),
    });
    const atlas = new WayfindingAtlas(gl, canvas as unknown as HTMLCanvasElement);
    const map = makeHandMap();
    assert.equal(atlas.ensureBaked(map as unknown as PlanMapArg, 0), true);
    assert.deepEqual(calls, ['canvas2d'], 'Canvas2D fills the texture before any paint event');
    assert.ok(ctx2d.texts.includes('↑ KESTREL JUNCTION · 40M'));
    assert.equal(atlas.useHtmlInCanvas, true);
    assert.equal(paintRequests, 1);

    // A paint event for the live sign atlas on the same canvas is not ours: nothing uploads.
    const otherRoot = makeEl('div');
    canvas.dispatchPaint({ changedElements: [otherRoot] });
    assert.deepEqual(calls, ['canvas2d']);
    assert.equal(atlas.htmlUploadCount, 0);

    // Once the wayfinding root is reported painted, it uploads once.
    const root = canvas.children.find((c) => c.id === 'world-wayfinding-atlas');
    if (!root || !atlas.plan) assert.fail('wayfinding root and plan must exist');
    assert.equal(root.children.length, atlas.plan.plates.length);
    canvas.dispatchPaint({ changedElements: [root] });
    assert.deepEqual(calls, ['canvas2d', 'html:world-wayfinding-atlas']);
    canvas.dispatchPaint({ changedElements: [root] });
    assert.equal(atlas.htmlUploadCount, 1, 'never repainted after the bake');

    // Same words on both paths: the DOM title of each plate is its Canvas2D title.
    for (let i = 0; i < root.children.length; i++) {
      const title: SignageFakeElement = root.children[i].children[1];
      assert.equal(title.textContent, atlas.plan.plates[i].titleLines.join('\n'));
      assert.equal(title.style.fontSize, `${atlas.plan.plates[i].titlePx}px`);
    }

    // PerfGovernor level 2: the same plan is repainted at half size straight away, on Canvas2D.
    const planBefore = atlas.plan;
    assert.equal(atlas.ensureBaked(map as unknown as PlanMapArg, 2), true);
    assert.equal(atlas.plan, planBefore, 'the plan is kept across a resolution change');
    assert.equal(atlas.width, 1024);
    assert.equal(calls.at(-1), 'canvas2d');
    atlas.dispose();
  } finally {
    globalThis.document = prevDoc;
  }
});

// ============================================================================
// #101 WebMCP fog rules, on a real Simulation
// ============================================================================
interface BridgeLike {
  id: string;
  tx: number;
  tz: number;
  kind?: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

interface WorldMechanicsLike {
  bridges: BridgeLike[];
  _findLinksForCrossing: (
    id: string,
    tx: number,
    tz: number,
    kind: string | undefined,
    ax: number,
    az: number,
    bx: number,
    bz: number
  ) => Array<{ from: number; to: number; state: string }>;
  destroyBridge: (id: string) => boolean;
}

interface SimFogGridLike {
  grid: Uint8Array;
  size: number;
}

interface WorldGraphPlaceLike {
  id: number;
  kind: string;
  tx: number;
  tz: number;
  name: string;
}

interface WorldGraphLike {
  places: WorldGraphPlaceLike[];
  links: Array<{ from: number; to: number; state: string }>;
}

interface SceneSiteLike {
  id: string;
  kitId: string;
  name: string;
  tx: number;
  tz: number;
}

function getBridge0Info(sim: Simulation) {
  const graph = sim.map.worldGraph as WorldGraphLike | undefined;
  if (!graph) assert.fail('sim.map.worldGraph must exist');
  const wm = sim.worldMechanics as unknown as WorldMechanicsLike;
  const br = wm.bridges.find((b) => b.id === 'bridge_0');
  assert.ok(br, 'rustbasin seed 202 has bridge_0');
  const [link] = wm._findLinksForCrossing(br.id, br.tx, br.tz, br.kind, br.ax, br.az, br.bx, br.bz);
  assert.ok(link);
  return {
    graph,
    wm,
    br,
    link,
    fromName: graph.places[link.from].name,
    toName: graph.places[link.to].name,
  };
}

function webMcpHarness() {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 202 });
  const tools = new Map<string, { name: string; execute: (input: Record<string, unknown>) => Promise<string> }>();
  type BridgeOpts = NonNullable<ConstructorParameters<typeof WebMcpBridge>[0]>;
  const bridge = new WebMcpBridge({
    modelContext: {
      registerTool(tool) {
        tools.set(
          tool.name,
          tool as unknown as { name: string; execute: (input: Record<string, unknown>) => Promise<string> }
        );
      },
    },
    getSim: () => sim as unknown as NonNullable<ReturnType<NonNullable<BridgeOpts['getSim']>>>,
    getLocalTeam: () => 0,
  });
  bridge.syncMatchState({ inMatch: true, modalOpen: false });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (name: string, input: Record<string, unknown> = {}): Promise<any> => {
    const tool = tools.get(name);
    assert.ok(tool, `missing WebMCP tool ${name}`);
    return JSON.parse(await tool.execute(input));
  };
  const fog = sim.fog as unknown as SimFogGridLike;
  const setFog = (value: number) => fog.grid.fill(value);
  const setTile = (tx: number, tz: number, value: number, r = 0) => {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = tx + dx;
        const z = tz + dz;
        if (x >= 0 && z >= 0 && x < fog.size && z < fog.size) fog.grid[z * fog.size + x] = value;
      }
    }
  };
  return { sim, fog, bridge, call, setFog, setTile };
}

test('WebMCP: a bridge destroyed out of sight keeps its last-seen state until it is seen again (#101)', async () => {
  const { sim, bridge, call, setFog } = webMcpHarness();
  const { wm, link, fromName, toName } = getBridge0Info(sim);
  const linkState = (geo: { links: Array<{ fromName: string; toName: string; state: string }> }) =>
    geo.links.find(
      (l) => (l.fromName === fromName && l.toName === toName) || (l.fromName === toName && l.toName === fromName)
    )?.state;
  const routeUsesLink = (route: { ok: boolean; linkChain: Array<{ from: string; to: string }> }) =>
    route.ok &&
    route.linkChain.some((s) => (s.from === fromName && s.to === toName) || (s.from === toName && s.to === fromName));

  // Seen intact.
  setFog(FOG_VISIBLE);
  assert.equal(linkState(await call('get_sector_geography', { include: ['links'], maxItemsPerList: 200 })), 'intact');
  const routeBefore = await call('find_route', { from: fromName, to: toName });
  assert.ok(routeUsesLink(routeBefore));

  // Destroyed while only explored: answers are the same as before.
  setFog(FOG_EXPLORED);
  assert.equal(wm.destroyBridge('bridge_0'), true);
  assert.equal(link.state, 'severed', 'the live graph knows');
  assert.equal(linkState(await call('get_sector_geography', { include: ['links'], maxItemsPerList: 200 })), 'intact');
  assert.deepEqual(await call('find_route', { from: fromName, to: toName }), routeBefore);

  // Seen destroyed: the link is severed and routing avoids it; it stays so once out of sight again.
  setFog(FOG_VISIBLE);
  assert.equal(linkState(await call('get_sector_geography', { include: ['links'], maxItemsPerList: 200 })), 'severed');
  assert.equal(routeUsesLink(await call('find_route', { from: fromName, to: toName })), false);
  setFog(FOG_EXPLORED);
  assert.equal(linkState(await call('get_sector_geography', { include: ['links'], maxItemsPerList: 200 })), 'severed');
  const severedOk = await call('find_route', { from: fromName, to: toName, allowSevered: true });
  assert.ok(routeUsesLink(severedOk), 'allowSevered routes over the link seen severed');
  bridge.destroy();
});

test('WebMCP: the sim fog memory, with no tool call while visible, keeps a bridge intact once out of sight (#101)', async () => {
  const { syncFogMemory } = await import('../src/game/fogMemory.js');
  const { sim, fog, bridge, call, setFog } = webMcpHarness();
  const { graph, wm, fromName, toName } = getBridge0Info(sim);
  setFog(FOG_VISIBLE);
  syncFogMemory(sim as unknown as Parameters<typeof syncFogMemory>[0], 0);
  setFog(FOG_EXPLORED);
  wm.destroyBridge('bridge_0');
  const geo = await call('get_sector_geography', {
    include: ['links', 'crossings'],
    maxItemsPerList: 200,
  });
  const l = (geo.links as Array<{ fromName: string; toName: string; state: string }>).find(
    (x) => (x.fromName === fromName && x.toName === toName) || (x.fromName === toName && x.toName === fromName)
  );
  assert.ok(l);
  assert.equal(l.state, 'intact');
  // Crossings follow one rule in both tools: listed once their midpoint is explored.
  setFog(FOG_UNEXPLORED);
  for (const p of graph.places) fog.grid[p.tz * fog.size + p.tx] = FOG_EXPLORED;
  const route = await call('find_route', { from: fromName, to: toName, allowSevered: true });
  assert.equal(route.ok, true);
  assert.deepEqual(route.crossings, [], 'unexplored crossings are not listed');
  bridge.destroy();
});

test('WebMCP: unexplored places of every kind are hidden like unknown names; site names resolve (#101)', async () => {
  const { sim, bridge, call, setFog, setTile } = webMcpHarness();
  const graph = sim.map.worldGraph as WorldGraphLike | undefined;
  if (!graph) assert.fail('worldGraph required');
  setFog(FOG_UNEXPLORED);
  const kinds = [...new Set(graph.places.map((p) => p.kind))];
  assert.ok(kinds.includes('base') && kinds.includes('junction'));
  const unknown = await call('describe_place', { name: 'No Such Place' });
  assert.equal(unknown.ok, false);
  for (const kind of kinds) {
    const p: WorldGraphPlaceLike | undefined = graph.places.find((q) => q.kind === kind);
    if (!p) assert.fail(`missing place for kind ${kind}`);
    const res = await call('describe_place', { name: p.name });
    assert.equal(res.ok, false, `${kind} hidden until explored`);
    assert.equal(res.error.replace(p.name, 'X'), unknown.error.replace('No Such Place', 'X'), 'same error');
  }
  const geo = await call('get_sector_geography', {});
  assert.deepEqual([geo.places.length, geo.links.length, geo.crossings.length], [0, 0, 0]);

  // A scene site name resolves once explored.
  const sceneSites = (sim.map.sceneSites ?? []) as SceneSiteLike[];
  const site = sceneSites[0];
  assert.ok(site);
  assert.equal((await call('describe_place', { name: site.name })).ok, false);
  setTile(site.tx, site.tz, FOG_EXPLORED);
  const desc = await call('describe_place', { name: site.name });
  assert.equal(desc.ok, true);
  assert.equal(desc.sceneKit.id, site.kitId);

  // An explored base resolves; its neighbours are only named once explored too.
  const base = graph.places.find((p) => p.kind === 'base');
  if (!base) assert.fail('missing base place');
  setTile(base.tx, base.tz, FOG_EXPLORED);
  const baseDesc = await call('describe_place', { name: base.name });
  assert.equal(baseDesc.ok, true);
  assert.deepEqual(baseDesc.connectedPlaces, []);
  bridge.destroy();
});

test('WebMCP: live fields of an explored place come only from what is visible now (#101)', async () => {
  const { sim, bridge, call, setFog, setTile } = webMcpHarness();
  const caches = sim.caches as unknown as { vaults: Array<{ id: number; x: number; z: number }> };
  const relics = sim.relics as unknown as {
    relics: Array<{
      id: number;
      x: number;
      z: number;
      ownerTeam: number;
      carrierId: number | null;
      socketBuildingId: number | null;
    }>;
  };
  const vault = caches.vaults[0];
  const vtx = Math.floor(vault.x / TILE_SIZE);
  const vtz = Math.floor(vault.z / TILE_SIZE);
  const graph = sim.map.worldGraph as WorldGraphLike | undefined;
  if (!graph) assert.fail('worldGraph required');
  graph.places.push({
    id: graph.places.length,
    kind: 'junction',
    tx: vtx,
    tz: vtz,
    name: 'Probe Yard',
  });
  relics.relics.push({
    id: 99,
    x: vault.x + 2,
    z: vault.z,
    ownerTeam: 1,
    carrierId: null,
    socketBuildingId: null,
  });

  setFog(FOG_UNEXPLORED);
  setTile(vtx, vtz, FOG_EXPLORED, 3);
  const fogged = await call('describe_place', { name: 'Probe Yard' });
  assert.equal(fogged.ok, true);
  assert.deepEqual(fogged.nearbySecrets.vaults, [], 'no vault hit points from memory');
  assert.equal(
    (fogged.nearbySecrets.relics as Array<{ id: number }>).some((r) => r.id === 99),
    false,
    'no relic owner from memory'
  );

  setTile(vtx, vtz, FOG_VISIBLE, 3);
  const seen = await call('describe_place', { name: 'Probe Yard' });
  assert.equal(
    (seen.nearbySecrets.vaults as Array<{ id: number; hp?: number }>).some(
      (v) => v.id === vault.id && typeof v.hp === 'number'
    ),
    true
  );
  assert.equal(
    (seen.nearbySecrets.relics as Array<{ id: number; ownerTeam: number }>).find((r) => r.id === 99)?.ownerTeam,
    1
  );
  bridge.destroy();
});

test('WebMCP geography: no numeric ids, no vignettes that mirror sites, bounded lists (#101)', async () => {
  const { sim, bridge, call, setFog } = webMcpHarness();
  setFog(FOG_EXPLORED);
  const geo = await call('get_sector_geography', { maxItemsPerList: 200 });
  for (const p of geo.places as Array<Record<string, unknown>>) assert.equal('id' in p, false);
  for (const l of geo.links as Array<Record<string, unknown>>) {
    for (const key of ['id', 'from', 'to', 'linkId']) assert.equal(key in l, false, `link.${key}`);
    assert.equal(typeof l.fromName, 'string');
  }
  for (const c of geo.crossings as Array<Record<string, unknown>>) assert.equal('linkId' in c, false);
  const sceneSites = (sim.map.sceneSites ?? []) as SceneSiteLike[];
  const siteKeys = new Set(sceneSites.map((s) => `${s.kitId}|${s.name}`));
  assert.equal(
    (geo.vignettes as Array<{ kind: string; name: string }>).some((v) => siteKeys.has(`${v.kind}|${v.name}`)),
    false
  );

  // Cap and truncation count; include picks sections.
  const total = (sim.map.worldGraph as WorldGraphLike | undefined)?.places.length ?? 0;
  assert.ok(total > 5);
  const capped = await call('get_sector_geography', { include: ['places'], maxItemsPerList: 5 });
  assert.equal(capped.places.length, 5);
  assert.equal(capped.truncated.places, total - 5);
  assert.equal(capped.links, undefined);
  assert.equal(capped.hazards, undefined);
  bridge.destroy();
});

// ============================================================================
// #96 Reactive signs: one writer, real update() then draw() order
// ============================================================================
test('a sign crossing the screen edge stays visible and clipped signs keep their atlas slots', async () => {
  const { SignagePass } = await import('../src/engine/render/signagePass.js');
  const gl = createProxySignageGl({ omitCreateTexture: true });
  const pass = new SignagePass(gl);
  const viewProj = Float32Array.of(1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 1);
  let slots: number[] = [];
  const opts = {
    program: { _uniforms: {} },
    atlas: {
      enabled: true,
      texture: {},
      setVisibleSlots: (live: Set<number>) => {
        slots = [...live];
      },
    },
    staticProps: [
      { type: 'monorailStation', x: 2, y: 0, z: 0 },
      { type: 'substationRelayTower', x: 8, y: 0, z: 0 },
    ],
    camera: { viewProj },
    ignoreFog: true,
  } as unknown as Parameters<typeof pass.draw>[0];
  pass.draw(opts);
  assert.equal(pass.lastQuadCount, 1);
  assert.equal(slots.length, 2);
  const firstSlots = slots;
  viewProj[12] = 20;
  pass.draw(opts);
  assert.equal(pass.lastQuadCount, 0);
  assert.deepEqual(slots, firstSlots);
  viewProj[12] = 0;
  viewProj[0] = 0.1;
  pass.draw(opts);
  assert.equal(pass.lastQuadCount, 2);
  pass.dispose();
});

test('reactive signs: a landmark captured in fog paints nothing new; once seen, POWER LOST is painted; own brownout is LOW PWR (#96)', async () => {
  const { HtmlSignageAtlas, extractSignageStateFromSim } = await import('../src/engine/htmlSignageAtlas.js');
  const { SignagePass } = await import('../src/engine/render/signagePass.js');
  const { OffscreenCanvasClass } = createSignageDomHost();
  const prevOffscreen = globalThis.OffscreenCanvas;
  const prevDoc = globalThis.document;
  globalThis.OffscreenCanvas = OffscreenCanvasClass;
  globalThis.document = undefined as unknown as Document;
  try {
    // Atlas GL: enough for the Canvas2D upload path. Pass GL: every call is a no-op, and no
    // createTexture, so the pass builds no wayfinding atlas of its own.
    const atlasGl = createProxySignageGl();
    const passGl = createProxySignageGl({ omitCreateTexture: true });
    const atlas = new HtmlSignageAtlas(atlasGl, null);
    assert.equal(atlas.useHtmlInCanvas, false);
    const painted: Array<{ slotIdx: number; title: string }> = [];
    const atlasInternal = atlas as unknown as {
      _paintFallbackSlot: (
        ctx: unknown,
        s: unknown,
        d: { title: string; sub?: string },
        idx: number,
        t: number
      ) => unknown;
    };
    const origPaint = atlasInternal._paintFallbackSlot.bind(atlas);
    atlasInternal._paintFallbackSlot = (ctx, s, d, slotIdx, t) => {
      painted.push({ slotIdx, title: d.title });
      return origPaint(ctx, s, d, slotIdx, t);
    };
    const pass = new SignagePass(passGl);

    const size = 64;
    const grid = new Uint8Array(size * size).fill(1);
    const sim = {
      time: 10,
      localTeam: 0,
      fog: { grid },
      teams: [
        { id: 0, faction: 'ironbloom', lowPower: false, powerProduced: 40, powerConsumed: 20 },
        { id: 1, faction: 'glassbone', lowPower: false },
      ],
      buildings: [],
      worldMechanics: {
        // Landmarks start neutral on real maps.
        techLandmarks: [
          {
            id: 'substation_north',
            type: 'geo_reactor',
            tx: 40,
            tz: 40,
            owner: -1,
            powerLost: false,
          },
        ],
      },
      map: { size, urbanDistricts: [] },
    };
    let nowMs = 0;
    const frame = () => {
      nowMs += 250;
      atlas.update(sim as unknown as Parameters<typeof atlas.update>[0], null, nowMs / 1000, nowMs);
      // main.ts pushes a full extracted state every few ticks through renderer.updateSignageState().
      atlas.updateState(
        extractSignageStateFromSim(
          sim as unknown as Parameters<typeof extractSignageStateFromSim>[0],
          null,
          nowMs / 1000
        )
      );
      pass.draw({
        program: {} as unknown as Parameters<typeof pass.draw>[0]['program'],
        atlas,
        sim: sim as unknown as Parameters<typeof pass.draw>[0]['sim'],
        staticProps: [],
        buildings: [],
        bindCommonLightingUniforms: () => {},
      });
    };
    const telemetry = () => painted.filter((p) => p.slotIdx === 9).map((p) => p.title);

    frame();
    frame();
    assert.equal(telemetry().at(-1), 'SYNC OK');
    // The local team takes the neutral landmark (out of sight): still SYNC OK.
    sim.worldMechanics.techLandmarks[0].owner = 0;
    frame();
    frame();
    assert.equal(telemetry().at(-1), 'SYNC OK');

    // Own brownout: LOW PWR, never POWER LOST.
    sim.teams[0].lowPower = true;
    frame();
    frame();
    assert.equal(telemetry().at(-1), 'LOW PWR');
    sim.teams[0].lowPower = false;
    frame();
    frame();
    assert.equal(telemetry().at(-1), 'SYNC OK');

    // Captured while the landmark is in fog: nothing new is painted.
    sim.worldMechanics.techLandmarks[0].owner = 1;
    const before = painted.length;
    for (let i = 0; i < 4; i++) frame();
    assert.deepEqual(
      painted.slice(before).filter((p) => p.slotIdx === 9),
      [],
      'no repaint of the telemetry tile while the landmark is in fog'
    );

    // Landmark seen: POWER LOST is painted, and stays without the writers fighting.
    grid[40 * size + 40] = 2;
    frame();
    frame();
    assert.equal(telemetry().at(-1), 'POWER LOST');
    const settled = painted.length;
    for (let i = 0; i < 4; i++) frame();
    assert.deepEqual(
      painted.slice(settled).filter((p) => p.slotIdx === 9),
      [],
      'no repaint every frame once settled'
    );
    atlas.dispose();
  } finally {
    globalThis.OffscreenCanvas = prevOffscreen;
    globalThis.document = prevDoc;
  }
});

// ============================================================================
// #95 Turn arrows mark right bends only (+X east, +Z south)
// ============================================================================
test('road bends: the forward-right turn arrow is chosen for right bends only (#95)', async () => {
  const { classifyRoadBend } = await import('../src/engine/render/groundLayers.js');
  // East then south: a right turn. East then north: a left turn.
  assert.equal(classifyRoadBend(0, 0, 10, 0, 10, 10), 'right');
  assert.equal(classifyRoadBend(0, 0, 10, 0, 10, -10), 'left');
  // North then east: right. North then west: left.
  assert.equal(classifyRoadBend(0, 0, 0, -10, 10, -10), 'right');
  assert.equal(classifyRoadBend(0, 0, 0, -10, -10, -10), 'left');
  // Gentle bends and a too-short next leg read as straight.
  assert.equal(classifyRoadBend(0, 0, 10, 0, 20, 3), 'straight');
  assert.equal(classifyRoadBend(0, 0, 10, 0, 11, 1), 'straight');
});

// ============================================================================
// #102 Prompt API copy: model-only site lore, sampling mode on create(), named debrief fields
// ============================================================================
test('Prompt API: samplingMode goes to create() with a retry, model lore only for sent sites, debrief by named fields (#102)', async () => {
  const { LocalAiManager, buildDeterministicMatchSignageCopy, SIGNAGE_BATCH_JSON_SCHEMA, DEBRIEF_JSON_SCHEMA } =
    await import('../src/ai/localAi.js');
  const sites = [
    {
      id: 'site_a',
      name: 'Cooling Tower Nine',
      kitId: 'cooling_tower_ruin',
      authoredLore: 'Authored line A.',
    },
    {
      id: 'site_b',
      name: 'Vesper Viaduct',
      kitId: 'ruined_overpass',
      authoredLore: 'Authored line B.',
    },
  ];
  const input = {
    mapId: 'rustbasin',
    mapName: 'Rustbasin',
    faction: 'ironbloom',
    districtNames: ['Slag Quarter', 'Cinder Market'],
    landmarkNames: [],
    sites,
    signTone: 'industrial',
  };

  // Fallback lore is the authored line, unchanged.
  const fb = buildDeterministicMatchSignageCopy(input);
  assert.equal(fb.siteLore.site_a, 'Authored line A.');
  assert.equal(fb.siteLore['Vesper Viaduct'], 'Authored line B.');

  // create() rejects samplingMode (no origin-trial token): the plain session is used instead.
  const createCalls: Array<string | null> = [];
  const prompts: Array<{ text: string; popts: { responseConstraint?: unknown } }> = [];
  const LanguageModel = {
    async availability() {
      return 'available';
    },
    async create(opts: { samplingMode?: string } = {}) {
      createCalls.push(opts.samplingMode ?? null);
      if (opts.samplingMode) throw new TypeError('samplingMode not allowed');
      return {
        async clone() {
          return {
            async prompt(text: string, popts: { responseConstraint?: unknown }) {
              prompts.push({ text, popts });
              if (popts.responseConstraint === SIGNAGE_BATCH_JSON_SCHEMA) {
                return JSON.stringify({
                  tickerLines: ['SLAG QUARTER // NIGHT SHIFT ON'],
                  adSlogans: ['FORGED IN SLAG QUARTER'],
                  shopNames: ['CINDER NOODLE'],
                  siteLore: [
                    { siteName: 'Cooling Tower Nine', lore: 'Model line for the tower.' },
                    { siteName: 'Invented Plaza', lore: 'A place the map does not have.' },
                  ],
                });
              }
              if (popts.responseConstraint === DEBRIEF_JSON_SCHEMA) {
                return JSON.stringify({
                  headline: 'H',
                  tacticalGrade: 'A',
                  turningPoint: 'T',
                  strengths: ['S'],
                  improvements: ['I'],
                  commanderSignoff: 'C',
                });
              }
              throw new Error('unexpected schema');
            },
            destroy() {},
          };
        },
        destroy() {},
      };
    },
  };
  const ai = new LocalAiManager({ LanguageModel } as unknown as ConstructorParameters<typeof LocalAiManager>[0]);
  const batch = await ai.generateMatchSignageCopyBatch(input);
  assert.equal(batch.source, 'ai');
  assert.deepEqual(
    createCalls,
    ['creative', null],
    'creative mode tried first, falls back to base session when refused'
  );
  assert.equal('samplingMode' in prompts[0].popts, false);
  assert.deepEqual(batch.siteLore, {
    site_a: 'Model line for the tower.',
    'Cooling Tower Nine': 'Model line for the tower.',
  });

  // A refused mode is not retried on every call.
  await ai.generateMatchSignageCopyBatch(input);
  assert.deepEqual(createCalls, ['creative', null]);

  // Debrief: named fields; only the places with counts, all of them reach the model.
  const manyPlaces = Array.from({ length: 80 }, (_, i) => `Filler District ${i}`);
  await ai.generateOrbitalDebrief({
    victory: true,
    faction: 'ironbloom',
    mapName: 'Rustbasin',
    placeNames: manyPlaces,
    placeKillCounts: [
      { placeName: 'Vesper Viaduct', kills: 11, losses: 2 },
      { placeName: 'Slag Quarter', kills: 4, losses: 1 },
    ],
    durationSec: 600,
    enemiesDestroyed: 15,
    unitsLost: 3,
    buildingsBuilt: 7,
    creditsHarvested: 8000,
  });
  const lastPrompt = prompts.at(-1);
  assert.ok(lastPrompt);
  const debriefPrompt = lastPrompt.text;
  assert.match(
    debriefPrompt,
    /Vesper Viaduct: 11 enemy losses seen, 2 own losses; Slag Quarter: 4 enemy losses seen, 1 own losses/
  );
  assert.match(debriefPrompt, /15 enemies destroyed, 3 units lost/);
  assert.match(debriefPrompt, /8000 credits harvested/);
  assert.equal(debriefPrompt.includes('Filler District'), false, 'the full place list is not sent');
  assert.deepEqual(createCalls, ['creative', null, 'predictable']);
  ai.destroy();
});

test('live atlas: the batch ad slogan and shop name reach their tiles and survive the per-tick extract (#102)', async () => {
  const { HtmlSignageAtlas, extractSignageStateFromSim } = await import('../src/engine/htmlSignageAtlas.js');
  const { OffscreenCanvasClass } = createSignageDomHost();
  const prevOffscreen = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas = OffscreenCanvasClass;
  try {
    const gl = createProxySignageGl();
    const atlas = new HtmlSignageAtlas(gl, null);
    const painted = new Map<number, { sub?: string }>();
    const atlasInternal = atlas as unknown as {
      _paintFallbackSlot: (ctx: unknown, s: unknown, d: { sub?: string }, idx: number, t: number) => unknown;
      _state: { adSlogan?: string };
    };
    const orig = atlasInternal._paintFallbackSlot.bind(atlas);
    atlasInternal._paintFallbackSlot = (ctx, s, d, i, t) => {
      painted.set(i, d);
      return orig(ctx, s, d, i, t);
    };
    const sim = {
      time: 1,
      localTeam: 0,
      teams: [{ faction: 'ironbloom', powerProduced: 40, powerConsumed: 10 }],
    } as unknown as Parameters<typeof atlas.update>[0];
    atlas.update(sim, null, 1, 1000);
    assert.equal(painted.get(3)?.sub, 'VITRIX GRID NOMINAL // 24H');
    assert.equal(painted.get(6)?.sub, 'CYBER RAMEN');
    // main.ts pushes the extracted state with the slogan and shop name, then update() runs again.
    atlas.updateState({
      ...extractSignageStateFromSim(sim as unknown as Parameters<typeof extractSignageStateFromSim>[0], null, 2),
      adSlogan: 'FORGED IN SLAG QUARTER',
      shopName: 'CINDER NOODLE',
    });
    atlas.update(sim, null, 3, 3000);
    assert.equal(painted.get(3)?.sub, 'FORGED IN SLAG QUARTER');
    assert.equal(painted.get(6)?.sub, 'CINDER NOODLE');
    atlas.update(sim, null, 5, 5000);
    assert.equal(atlasInternal._state.adSlogan, 'FORGED IN SLAG QUARTER', 'kept across the next extract');
    // A new match pushes empty lines: the old slogan does not carry over.
    atlas.updateState({ adSlogan: '', shopName: '' });
    atlas.update(sim, null, 7, 7000);
    assert.equal(painted.get(3)?.sub, 'VITRIX GRID NOMINAL // 24H');
    assert.equal(painted.get(6)?.sub, 'CYBER RAMEN');
    atlas.dispose();
  } finally {
    globalThis.OffscreenCanvas = prevOffscreen;
  }
});

test('road paint bake: a right bend gets the turn arrow, its mirror (a left bend) does not (#95)', async () => {
  const { bakeGroundDecalMap, createGroundLayersState } = await import('../src/engine/render/groundLayers.js');
  const turnStamps = (path: Array<[number, number]>) => {
    const map = {
      size: 64,
      worldGraph: {
        places: [],
        links: [{ cls: 'arterial', state: 'intact', path, crossings: [] }],
      },
    };
    const st = createGroundLayersState();
    bakeGroundDecalMap(st, map as unknown as Parameters<typeof bakeGroundDecalMap>[1]);
    let turn = 0;
    let straight = 0;
    for (let i = 0; i < st.decalPixels.length; i += 4) {
      const id = st.decalPixels[i] & 0x0f;
      if (id === 11) turn++;
      if (id === 10) straight++;
    }
    return { turn, straight };
  };
  // East along z = 10, then south (+Z): a right bend. Then north (-Z) from z = 40: a left bend.
  const right = turnStamps([
    [5, 10],
    [35, 10],
    [35, 40],
  ]);
  const left = turnStamps([
    [5, 40],
    [35, 40],
    [35, 10],
  ]);
  assert.ok(right.straight > 0 && left.straight > 0, 'both roads carry straight arrows');
  assert.ok(right.turn > 0, 'right bend: turn arrow stamped');
  assert.equal(left.turn, 0, 'left bend: no forward-right arrow');
});

test('Prompt API copy with nothing explored yet: fallback lines name only the map, no undefined (#102)', async () => {
  const { buildDeterministicMatchSignageCopy, buildDeterministicSectorHeadline } = await import('../src/ai/localAi.js');
  for (const tone of ['corporate', 'industrial', 'frontier', 'bio', 'military', 'blackout']) {
    const res = buildDeterministicMatchSignageCopy({
      mapId: 'rustbasin',
      mapName: 'Rustbasin Fringe',
      faction: 'ironbloom',
      districtNames: [],
      landmarkNames: [],
      sites: [],
      signTone: tone,
    });
    const all = [...res.tickerLines, ...res.adSlogans, ...res.shopNames].join(' | ');
    assert.ok(res.tickerLines.length > 0 && res.adSlogans.length > 0, tone);
    assert.equal(/undefined|null|NaN/i.test(all), false, `${tone}: ${all}`);
  }
  const head = buildDeterministicSectorHeadline({
    mapName: 'Rustbasin Fringe',
    districtNames: [],
    landmarkNames: [],
  });
  assert.equal(/undefined|null/i.test(head.headline), false);
});

// ============================================================================
// #95 Road words and arrows: the decal frame in terrainCel.frag is a rotation, never a reflection
// ============================================================================
// Run a GLSL function from a shader source in JS: scalar maths, vec2/vec4 values as {x, y, z, w}.
interface GlslVec2 {
  x: number;
  y: number;
}
interface GlslVec4 {
  x: number;
  y: number;
  z: number;
  w: number;
}
const GLSL_LIB = {
  sin: Math.sin,
  cos: Math.cos,
  exp: Math.exp,
  pow: Math.pow,
  floor: Math.floor,
  max: Math.max,
  min: Math.min,
  fract: (x: number) => x - Math.floor(x),
  mod: (x: number, y: number) => x - y * Math.floor(x / y),
  step: (edge: number, x: number) => (x < edge ? 0 : 1),
  mix: (a: number, b: number, t: number) => a * (1 - t) + b * t,
  clamp: (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi),
  dot: (a: GlslVec2, b: GlslVec2) => a.x * b.x + a.y * b.y,
  vec2: (x: number, y: number): GlslVec2 => ({ x, y }),
  vec4: (x: number, y: number, z: number, w: number): GlslVec4 => ({ x, y, z, w }),
};
function glslScalarFn<R = number>(source: string, name: string): (...args: unknown[]) => R {
  const m = source.match(new RegExp(`(?:float|vec2|vec4)\\s+${name}\\s*\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `GLSL function ${name} not found`);
  const params = m[1].split(',').map((p) => p.trim().split(/\s+/).pop() ?? '');
  const body = m[2].replace(/\b(?:float|int|vec2|vec4)\s+(?=\w+\s*=)/g, 'let ').replace(/(\d)\.(\d)/g, '$1.$2');
  const fn = new Function('lib', ...params, `const { ${Object.keys(GLSL_LIB).join(', ')} } = lib;\n${body}`) as (
    lib: typeof GLSL_LIB,
    ...args: unknown[]
  ) => R;
  return (...args: unknown[]) => fn(GLSL_LIB, ...args);
}

function makeDecalFrameHelpers(terrainFs: string) {
  const localX = glslScalarFn<number>(terrainFs, 'decalLocalX');
  const localY = glslScalarFn<number>(terrainFs, 'decalLocalY');
  // The yaw the shader decodes from a packed texel (same bit layout as terrainCel.frag).
  const decodeYaw = (r: number, a: number) => (((r >> 7) << 3) | (a & 7)) * ((Math.PI * 2) / 16);
  return { localX, localY, decodeYaw };
}

test('road paint: the decal frame the shader uses reads a word left to right for a viewer facing its yaw (#95)', async () => {
  const { TERRAIN_CEL_FS } = await import('../src/engine/shaders.js');
  const { bakeGroundDecalMap, createGroundLayersState, packDecalTexel } =
    await import('../src/engine/render/groundLayers.js');
  const { localX, localY, decodeYaw } = makeDecalFrameHelpers(TERRAIN_CEL_FS);

  for (let code = 0; code < 16; code++) {
    const [r, , , a] = packDecalTexel(13, 0, (code / 16) * Math.PI * 2, 0, 0, 0, 0, false);
    const yaw = decodeYaw(r, a);
    assert.ok(Math.abs(yaw - (code / 16) * Math.PI * 2) < 1e-9, `yaw code ${code} round-trips`);
    // Jacobian of world (x east, z south) -> atlas (u right, v down). Both frames have the same
    // handedness, so a non-mirrored mapping has determinant +1.
    const ux = localX(1, 0, yaw);
    const uz = localX(0, 1, yaw);
    const vx = localY(1, 0, yaw);
    const vz = localY(0, 1, yaw);
    assert.ok(Math.abs(ux * vz - uz * vx - 1) < 1e-9, `yaw code ${code}: the frame is a rotation, not a reflection`);
    // Forward maps to the top of the tile (v decreasing) and the viewer's right to u increasing.
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    assert.ok(localY(fx, fz, yaw) < -0.999, `yaw code ${code}: forward is the top of the word`);
    assert.ok(localX(-fz, fx, yaw) > 0.999, `yaw code ${code}: the viewer's right is the end of the word`);
  }

  // A highway running east: the SLOW stencil and the arrows are stamped with a yaw whose forward is east.
  const map = {
    size: 64,
    worldGraph: {
      places: [],
      links: [
        {
          cls: 'highway',
          state: 'intact',
          path: [
            [5, 10],
            [45, 10],
          ],
          crossings: [],
        },
      ],
    },
  };
  const st = createGroundLayersState();
  bakeGroundDecalMap(st, map as unknown as Parameters<typeof bakeGroundDecalMap>[1]);
  const seen = new Set<number>();
  for (let i = 0; i < st.decalPixels.length; i += 4) {
    const id = st.decalPixels[i] & 0x0f;
    if (id !== 13 && id !== 10) continue;
    seen.add(id);
    const yaw = decodeYaw(st.decalPixels[i], st.decalPixels[i + 3]);
    // East is +X; for a viewer heading east, the word's top is east and its first letter is north.
    assert.ok(localY(1, 0, yaw) < -0.999, `decal ${id}: the top of the paint faces the way the road runs`);
    assert.ok(localX(0, -1, yaw) < -0.999, `decal ${id}: the first letter is on the driver's left (north)`);
  }
  assert.deepEqual([...seen].sort(), [10, 13], 'the road carries a SLOW stencil and straight arrows');
});

test('road paint: every road word reads upright and unmirrored from the default camera on the presets (#95)', async () => {
  const { TERRAIN_CEL_FS } = await import('../src/engine/shaders.js');
  const { DECAL_ID, bakeGroundDecalMap, createGroundLayersState } =
    await import('../src/engine/render/groundLayers.js');
  const { RTSCamera } = await import('../src/engine/camera.js');
  const { generateMap, resolveMapSeed } = await import('../src/game/mapGen.js');
  const { localX, localY, decodeYaw } = makeDecalFrameHelpers(TERRAIN_CEL_FS);
  const names: Record<number, string> = { 12: 'STOP', 13: 'SLOW', 14: 'XING', 15: 'EXIT' };
  const seen = new Set<number>();
  let checked = 0;

  for (const mapId of ['blackout_megaplex', 'rustbasin', 'bridgehead', 'sunken_harbor', 'quadrant_megaplex']) {
    const map = generateMap(mapId, resolveMapSeed(mapId));
    const st = createGroundLayersState();
    bakeGroundDecalMap(st, map as unknown as Parameters<typeof bakeGroundDecalMap>[1]);
    const cell = st.worldSize / st.size;
    const decals = new Map<string, { id: number; cx: number; cz: number; yaw: number }>();
    for (let pz = 0; pz < st.size; pz++) {
      for (let px = 0; px < st.size; px++) {
        const o = (pz * st.size + px) * 4;
        const id = st.decalPixels[o] & 0x0f;
        if (id < DECAL_ID.ROAD_ARROW_STRAIGHT) continue;
        // The decal centre the shader recovers from the texel's stored offset.
        const cx = (px + 0.5) * cell - (st.decalPixels[o + 1] / 255 - 0.5) * 32;
        const cz = (pz + 0.5) * cell - (st.decalPixels[o + 2] / 255 - 0.5) * 32;
        const yaw = decodeYaw(st.decalPixels[o], st.decalPixels[o + 3]);
        decals.set(`${id}@${Math.round(cx)},${Math.round(cz)}`, { id, cx, cz, yaw });
      }
    }
    for (const { id, cx, cz, yaw } of decals.values()) {
      // World (x, z) -> atlas (u, v) as the shader applies it; invert it to get the world directions of
      // the paint's right (+u) and top (-v).
      const a = localX(1, 0, yaw);
      const b = localX(0, 1, yaw);
      const c = localY(1, 0, yaw);
      const d = localY(0, 1, yaw);
      const det = a * d - b * c;
      const right = [d / det, -c / det];
      const top = [b / det, -a / det];
      // Project through the default camera centred on the decal (screen y up).
      const cam = new RTSCamera({ targetX: cx, targetZ: cz });
      const atScreen = (x: number, z: number) => {
        const p = cam.worldToScreen(x, 0, z, 1920, 1080);
        if (!p) assert.fail('worldToScreen returned null');
        return [p.x, -p.y];
      };
      const o0 = atScreen(cx, cz);
      const r1 = atScreen(cx + right[0], cz + right[1]);
      const t1 = atScreen(cx + top[0], cz + top[1]);
      const sr = [r1[0] - o0[0], r1[1] - o0[1]];
      const su = [t1[0] - o0[0], t1[1] - o0[1]];
      const label = `${mapId}: decal ${id} at (${cx.toFixed(1)}, ${cz.toFixed(1)}), yaw ${((yaw * 180) / Math.PI).toFixed(1)}`;
      assert.ok(sr[0] * su[1] - sr[1] * su[0] > 0, `${label} is mirrored on screen`);
      if (names[id]) {
        seen.add(id);
        checked++;
        assert.ok(su[1] > 1e-6, `${label}: ${names[id]} must have its top toward the top of the screen`);
      }
    }
  }
  assert.ok(checked > 0);
  assert.deepEqual([...seen].sort(), [12, 13, 14, 15], 'STOP, SLOW, XING and EXIT are all checked');
});

// ============================================================================
// #94 Wayfinding atlas resolution follows the PerfGovernor's own level, through renderer.ts
// ============================================================================
test('wayfinding atlas: the renderer hands the governor level to the sign pass, which bakes with it (#94)', async () => {
  const { ComicRenderer } = await import('../src/engine/renderer.js');
  const { SignagePass } = await import('../src/engine/render/signagePass.js');

  // The renderer forwards perfRelief.level, whatever the live atlas update interval is.
  let drawOpts: { perfLevel?: number } | null = null;
  const fakeRenderer = {
    liveSignageEnabled: true,
    signageAtlas: { update() {}, updateIntervalMs: 33 },
    signagePass: {
      lastQuadCount: 0,
      draw(o: { perfLevel?: number }) {
        drawOpts = { ...o };
      },
    },
    programs: { signage: {} },
    gbuffer: { fbo: {}, width: 4, height: 4 },
    gl: { FRAMEBUFFER: 1, bindFramebuffer() {}, viewport() {} },
    staticProps: [],
    perfRelief: { level: 3 },
    _stats: {},
    ignoreFog: false,
    hdrActive: false,
  };
  type DrawSignageFn = (sim: unknown, cam: unknown, t: number, env: unknown) => void;
  const drawSignagePass = (ComicRenderer.prototype as unknown as { _drawSignagePass: DrawSignageFn })._drawSignagePass;
  drawSignagePass.call(fakeRenderer, null, {}, 0, {});
  assert.equal((drawOpts as { perfLevel?: number } | null)?.perfLevel, 3);
  fakeRenderer.perfRelief.level = 0;
  drawSignagePass.call(fakeRenderer, null, {}, 0, {});
  assert.equal((drawOpts as { perfLevel?: number } | null)?.perfLevel, 0);

  // The pass bakes with that level; a slow live-atlas interval alone no longer halves the plates.
  const bakes: number[] = [];
  const stop = new Error('stop after bake');
  const fakePass = {
    gl: {},
    batch: {},
    reactiveState: null,
    _resolveWayfindingAtlas: (w: unknown) => w,
    collect() {
      throw stop;
    },
  };
  const wf = {
    plan: null,
    ensureBaked: (_map: unknown, level: number) => {
      bakes.push(level);
    },
  };
  const atlas = { enabled: true, texture: {}, updateIntervalMs: 400, canvas: null };
  const sim = { map: { id: 'm', worldGraph: { places: [], links: [] } }, buildings: [] };
  for (const perfLevel of [0, 2, undefined]) {
    try {
      SignagePass.prototype.draw.call(fakePass as unknown as InstanceType<typeof SignagePass>, {
        program: {} as unknown as Parameters<InstanceType<typeof SignagePass>['draw']>[0]['program'],
        atlas: atlas as unknown as Parameters<InstanceType<typeof SignagePass>['draw']>[0]['atlas'],
        wayfindingAtlas: wf as unknown as Parameters<InstanceType<typeof SignagePass>['draw']>[0]['wayfindingAtlas'],
        perfLevel,
        sim: sim as unknown as Parameters<InstanceType<typeof SignagePass>['draw']>[0]['sim'],
        staticProps: [],
      });
    } catch (e) {
      if (e !== stop && !(e instanceof TypeError)) throw e;
    }
  }
  assert.deepEqual(bakes, [0, 2, 0], 'an interval of 400 ms with no level given bakes full size');
});

// ============================================================================
// #87 carry-over: the sprite and smoke batch is rebuilt after a lost context and freed on dispose
// ============================================================================
interface CountingGl extends WebGL2RenderingContext {
  counts: { createVertexArray: number; createBuffer: number; deleteBuffer: number; deleteVertexArray: number };
}

function makeCountingGl(): CountingGl {
  const counts: Record<string, number> = {
    createVertexArray: 0,
    createBuffer: 0,
    deleteBuffer: 0,
    deleteVertexArray: 0,
  };
  let nextId = 1;
  const targetObj: Record<string, unknown> = { counts, isContextLost: () => false };
  const gl = new Proxy(targetObj, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in target) return target[prop];
      if (typeof prop === 'string' && /^[A-Z0-9_]+$/.test(prop)) return 0x1000;
      return (...args: unknown[]) => {
        if (typeof prop === 'string' && prop in counts) counts[prop]++;
        if (typeof prop === 'string' && /^create/.test(prop)) return { id: nextId++ };
        if (prop === 'getExtension' || prop === 'getParameter') return null;
        if (prop === 'getShaderParameter' || prop === 'getProgramParameter') return true;
        return args.length ? undefined : undefined;
      };
    },
  });
  return gl as unknown as CountingGl;
}

test('sprite and smoke batch: a restored context builds a new one, dispose frees it (#87)', async () => {
  const { ComicRenderer } = await import('../src/engine/renderer.js');
  const { fxPassMethods, getPreBloomBatch, hasPreBloomBatch } = await import('../src/engine/render/fxPass.js');

  const gl = makeCountingGl();
  const ctx = { gl, _disposePreBloomBatch: fxPassMethods._disposePreBloomBatch };
  type BatchCtx = Parameters<typeof getPreBloomBatch>[0];
  const first = getPreBloomBatch(ctx as unknown as BatchCtx, gl);
  assert.equal(
    getPreBloomBatch(ctx as unknown as BatchCtx, gl),
    first,
    'one batch per renderer while the context lives'
  );

  // Lost and restored: the old buffers belong to the dead context, so they are dropped, not deleted.
  const deletesBefore = gl.counts.deleteBuffer;
  const vaoDeletesBefore = gl.counts.deleteVertexArray;
  ctx._disposePreBloomBatch.call(
    ctx as unknown as ThisParameterType<typeof fxPassMethods._disposePreBloomBatch>,
    false
  );
  assert.equal(hasPreBloomBatch(ctx as unknown as BatchCtx), false);
  assert.equal(gl.counts.deleteBuffer, deletesBefore);
  assert.equal(gl.counts.deleteVertexArray, vaoDeletesBefore);
  const second = getPreBloomBatch(ctx as unknown as BatchCtx, gl);
  assert.notEqual(second, first, 'the next draw builds a batch on the new context');

  // Both blend modes own a VAO plus UV, index and instance buffers.
  ctx._disposePreBloomBatch.call(ctx as unknown as ThisParameterType<typeof fxPassMethods._disposePreBloomBatch>, true);
  assert.equal(hasPreBloomBatch(ctx as unknown as BatchCtx), false);
  assert.equal(gl.counts.deleteBuffer - deletesBefore, 6);
  assert.equal(gl.counts.deleteVertexArray - vaoDeletesBefore, 2);

  // The renderer calls it from both paths.
  const calls: boolean[] = [];
  const fakeBase: Record<string, unknown> = {
    gl,
    width: 4,
    height: 4,
    mapSize: 16,
    cityGlowSize: 4,
    snowTrackSize: 4,
    staticProps: [],
  };
  const fake = new Proxy(fakeBase, {
    get(target, prop) {
      if (prop === '_disposePreBloomBatch') return (free: boolean) => calls.push(free);
      if (typeof prop === 'string' && prop in target) return target[prop];
      if (prop === 'groundLayers') return null;
      // Private methods are no-ops; private fields read as empty.
      if (typeof prop === 'string' && /^_(dispose|init|configure|upload)/.test(prop)) return () => {};
      return undefined;
    },
    set(target, prop, value) {
      if (typeof prop === 'string') target[prop] = value;
      return true;
    },
  });
  try {
    (ComicRenderer.prototype as unknown as { _handleContextRestored: () => void })._handleContextRestored.call(fake);
  } catch {
    // The fake context cannot rebuild everything; the batch is dropped before anything is rebuilt.
  }
  try {
    ComicRenderer.prototype.dispose.call(fake as unknown as InstanceType<typeof ComicRenderer>);
  } catch {
    // Same: only the order up to the batch matters here.
  }
  assert.deepEqual(calls, [false, true]);
});

// ============================================================================
// #100 Every hazard has a board, and every board the list names is the board the pass draws
// ============================================================================
test('hazard boards: every hazard on a played preset has one, and each listed board is drawn on its prop (#100)', async () => {
  const { generateMap, resolveMapSeed } = await import('../src/game/mapGen.js');
  const { collectMapHazards, HAZARD_BOARD_RADIUS } = await import('../src/game/map/wayfindingSigns.js');
  const { buildWayfindingPlan, resolveWayfindingSlotForProp } = await import('../src/engine/wayfindingAtlas.js');
  const { collectVisibleSignageQuads, resolvePropSignageMounts, PROP_SIGNAGE_MOUNTS } =
    await import('../src/engine/render/signagePass.js');
  for (const mapId of ['bridgehead', 'maglev_ringline']) {
    const map = generateMap(mapId, resolveMapSeed(mapId));
    const signs = buildWayfindingSignList(map as unknown as SignListMapArg);
    const report = auditSignTruth(map as unknown as AuditMapArg, signs);
    assert.equal(report.hazardsMissingWarningSignCount, 0, `${mapId}: ${report.violations.join('; ')}`);
    assert.equal(report.passed, true, `${mapId}: ${report.violations.join('; ')}`);

    // One board names one hazard, and every hazard is named by at least one board.
    const hazards = collectMapHazards(map as unknown as Parameters<typeof collectMapHazards>[0]);
    const boards = signs.filter((s) => s.kind === 'hazard');
    for (const h of hazards)
      assert.ok(
        boards.some((b) => b.hazardId === h.id),
        `${mapId}: ${h.id} has a board`
      );

    // Each listed board stands on a prop whose hazard mount the pass keeps, and the pass draws it there.
    const anchors: Array<[number, number]> = hazards.map((h) => [(h.tx + 0.5) * TILE_SIZE, (h.tz + 0.5) * TILE_SIZE]);
    const plan = buildWayfindingPlan(map as unknown as PlanMapArg);
    const propByKey = new Map(map.props.map((p) => [wayfindingPropKey(p), p]));
    const boardProps = boards
      .map((b) => (b.propKey ? propByKey.get(b.propKey) : undefined))
      .filter((p): p is NonNullable<typeof p> => Boolean(p && PROP_SIGNAGE_MOUNTS[p.type]));
    assert.ok(boardProps.length >= hazards.length, `${mapId}: a mounted board per hazard`);
    for (const p of boardProps) {
      const kept = resolvePropSignageMounts(p.type, p.x, p.z, anchors);
      assert.ok(
        kept.some((m) => m.slotType === 'hazard'),
        `${mapId}: ${p.type} board within ${HAZARD_BOARD_RADIUS} tiles keeps its mount`
      );
      const quads = collectVisibleSignageQuads({
        staticProps: [p],
        sim: { map, fog: null } as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
        wayfindingPlan: plan,
        camTargetX: p.x,
        camTargetZ: p.z,
        maxDist: 1e6,
        ignoreFog: true,
      });
      assert.ok(
        quads.some((q) => Math.hypot(q.cx - p.x, q.cz - p.z) < 3),
        `${mapId}: the ${p.type} board at (${p.x}, ${p.z}) is drawn`
      );
      const slot = resolveWayfindingSlotForProp(p, plan, 'hazard', 0);
      if (slot >= 0) assert.equal(plan.signBySlot.get(slot)?.kind, 'hazard', 'its plate is a hazard plate');
    }
  }
});

// ============================================================================
// #99 One name per crossing: the plate, the inspector card and the map tools agree
// ============================================================================
test('crossing names: each bridge carries one name on its plate, its inspector card and the map tools (#99)', async () => {
  const { describeMapObject } = await import('../src/game/mapObjects.js');
  const { bridgeDisplayName } = await import('../src/game/map/wayfindingSigns.js');
  const { sim, call, setFog } = webMcpHarness();
  setFog(FOG_VISIBLE);
  const signs = buildWayfindingSignList(sim.map as unknown as SignListMapArg);
  const crossingPlates = signs.filter((s) => s.kind === 'crossing');
  const geo = await call('get_sector_geography', {
    include: ['bridges', 'crossings'],
    maxItemsPerList: 200,
  });
  const bridges = (sim.worldMechanics as unknown as WorldMechanicsLike).bridges;
  assert.ok(bridges.length >= 2, 'rustbasin has bridges');
  const worldGraphArg = sim.map.worldGraph as Parameters<typeof bridgeDisplayName>[0];
  let checked = 0;
  for (const br of bridges) {
    const name = bridgeDisplayName(worldGraphArg, br.id);
    if (!name) continue;
    checked++;
    assert.doesNotMatch(name, /#|bridge_\d/, `${br.id}: a display name, not an id`);
    const card = describeMapObject(
      sim as unknown as Parameters<typeof describeMapObject>[0],
      { kind: 'bridge', id: br.id },
      0
    );
    assert.equal(card?.title, name.toUpperCase(), `${br.id}: inspector title`);
    assert.equal(
      (geo.bridges as Array<{ id: string; name: string }>).find((b) => b.id === br.id)?.name,
      name,
      `${br.id}: get_sector_geography bridge name`
    );
    assert.ok(
      (geo.crossings as Array<{ bridgeId: string; name: string }>).some((c) => c.bridgeId === br.id && c.name === name),
      `${br.id}: get_sector_geography crossing name`
    );
    const plate = crossingPlates.find(
      (s) => Math.hypot(s.tx - br.tx, s.tz - br.tz) <= 6 && s.crossingKind === (br.kind ?? 'bridge')
    );
    if (plate) assert.equal(plate.placeName, name, `${br.id}: crossing plate`);
  }
  assert.ok(checked >= 2, 'at least two bridges are named');
  assert.ok(
    crossingPlates.some((p) => bridges.some((br) => bridgeDisplayName(worldGraphArg, br.id) === p.placeName)),
    'some crossing plate names a bridge'
  );
});

// ============================================================================
// Shader behaviour, run in JS from the shipped GLSL (#95, #96, #97)
// ============================================================================
test('ground decals: only hazard rings glow; painted road words and arrows stay matte (#95)', async () => {
  const { TERRAIN_CEL_FS } = await import('../src/engine/shaders.js');
  const glow = glslScalarFn<number>(TERRAIN_CEL_FS, 'decalGlowWeight');
  assert.ok(glow(3, 1, 0) > 0.1 && glow(3, 1, 1) > glow(3, 1, 0), 'a hazard ring glows, more at night');
  for (let id = 0; id < 16; id++) {
    if (id === 3) continue;
    assert.equal(glow(id, 1, 1), 0, `decal ${id} adds no glow`);
  }
});

test('signage shader: every atlas slot is its own tile, and animations stay inside it (#97)', async () => {
  const { SIGNAGE_FS } = await import('../src/engine/shaders.js');
  const { SIGNAGE_SLOTS, getAtlasSlotUv } = await import('../src/engine/htmlSignageAtlas.js');
  const tileRect = glslScalarFn<GlslVec4>(SIGNAGE_FS, 'getSignageTileRect');
  const marquee = glslScalarFn<number>(SIGNAGE_FS, 'marqueeScrollU');
  const wipe = glslScalarFn<number>(SIGNAGE_FS, 'wipeBoostAt');
  const flip = glslScalarFn<number>(SIGNAGE_FS, 'flipCellAt');
  const eps = 1e-6;
  for (let i = 0; i < SIGNAGE_SLOTS.length; i++) {
    const [u0, v0, u1, v1] = getAtlasSlotUv(i);
    const rect = tileRect({ x: (u0 + u1) / 2, y: (v0 + v1) / 2 });
    // The shader's tile holds the whole slot, and every point of the slot resolves to the same tile.
    assert.ok(rect.x <= u0 + eps && rect.y <= v0 + eps, `slot ${i}: tile starts at or before the slot`);
    assert.ok(rect.x + rect.z >= u1 - eps && rect.y + rect.w >= v1 - eps, `slot ${i}: tile ends at or after the slot`);
    for (const [fx, fy] of [
      [0.01, 0.01],
      [0.99, 0.01],
      [0.01, 0.99],
      [0.99, 0.99],
    ]) {
      const r = tileRect({ x: u0 + (u1 - u0) * fx, y: v0 + (v1 - v0) * fy });
      assert.deepEqual(r, rect, `slot ${i}: one tile across the slot`);
    }
    // No other slot overlaps this tile, so a scroll inside it never shows a neighbour.
    for (let j = 0; j < SIGNAGE_SLOTS.length; j++) {
      if (j === i) continue;
      const [a0, b0, a1, b1] = getAtlasSlotUv(j);
      const overlapX = Math.min(a1, rect.x + rect.z) - Math.max(a0, rect.x);
      const overlapY = Math.min(b1, rect.y + rect.w) - Math.max(b0, rect.y);
      assert.ok(overlapX <= eps || overlapY <= eps, `slot ${j} overlaps the tile of slot ${i}`);
    }
    // The marquee wraps inside the tile at every time.
    let moved = false;
    for (let t = 0; t < 40; t += 0.37) {
      for (const fx of [0, 0.25, 0.5, 0.999]) {
        const u = marquee(u0 + (u1 - u0) * fx, rect.x, rect.z, t, 0.4);
        assert.ok(u >= rect.x - eps && u <= rect.x + rect.z + eps, `slot ${i}: marquee u ${u} left its tile at t=${t}`);
        if (Math.abs(u - marquee(u0 + (u1 - u0) * fx, rect.x, rect.z, 0, 0.4)) > 1e-3) moved = true;
      }
    }
    assert.ok(moved, `slot ${i}: the marquee scrolls`);
  }
  // The wipe is a band: bright at its position, dark half a tile away.
  const t = 0.8;
  const pos = (t * 0.45 + 0.2 * 0.73) % 1;
  assert.ok(Math.abs(wipe(pos, t, 0.2) - 0.48) < 1e-9);
  assert.ok(wipe((pos + 0.5) % 1, t, 0.2) < 0.01);
  // The flipbook shows 4 cells in turn, 2.5 a second.
  const cells: number[] = [];
  for (let k = 0; k < 8; k++) cells.push(flip(k * 0.4 + 0.01, 0));
  assert.deepEqual(cells, [0, 1, 2, 3, 0, 1, 2, 3]);
});

test('signage shader: a dead sign loses some of its letters, the same ones every frame (#96)', async () => {
  const { SIGNAGE_FS } = await import('../src/engine/shaders.js');
  const mask = glslScalarFn<number>(SIGNAGE_FS, 'deadLetterMask');
  for (const seed of [0.13, 0.57, 0.91]) {
    let dark = 0;
    let total = 0;
    const shift = seed * 3.7;
    for (let cy = 0; cy < 6; cy++) {
      // Letter cell k spans x in [(k - shift) / 18, (k + 1 - shift) / 18).
      for (let k = Math.ceil(shift); k < 18 + Math.floor(shift); k++) {
        const m = mask({ x: (k - shift + 0.5) / 18, y: (cy + 0.5) / 6 }, seed);
        assert.ok(m === 0.1 || m === 1, `mask is dark or lit, got ${m}`);
        // Every point of one letter cell is the same.
        assert.equal(mask({ x: (k - shift + 0.1) / 18, y: (cy + 0.9) / 6 }, seed), m);
        assert.equal(mask({ x: (k - shift + 0.9) / 18, y: (cy + 0.1) / 6 }, seed), m);
        if (m === 0.1) dark++;
        total++;
      }
    }
    assert.ok(dark / total > 0.2 && dark / total < 0.6, `seed ${seed}: ${dark} of ${total} letters dark`);
  }
});

test('signs follow a replay rewind: a sign on a prop destroyed after a keyframe is drawn again once the keyframe is restored', async () => {
  const { collectVisibleSignageQuads, PROP_SIGNAGE_MOUNTS } = await import('../src/engine/render/signagePass.js');
  const { SIM_DT } = await import('../src/game/config.js');
  const sim = createRustbasinRewindSim(20);
  const heldProps = sim.map.props ?? [];
  const sign = sim.destructibleProps.find(
    (p) => p.state !== 'destroyed' && (PROP_SIGNAGE_MOUNTS[p.type] || []).some((m) => m.slotType !== 'hazard')
  );
  assert.ok(sign, 'the map has a destructible prop that carries a sign');
  const near = () =>
    collectVisibleSignageQuads({
      staticProps: heldProps,
      sim: sim as unknown as Parameters<typeof collectVisibleSignageQuads>[0]['sim'],
      camBounds: { minX: sign.x - 4, maxX: sign.x + 4, minZ: sign.z - 4, maxZ: sign.z + 4 },
      camTargetX: sign.x,
      camTargetZ: sign.z,
      ignoreFog: true,
    }).filter((q) => q.tier === 'street' && Math.hypot(q.cx - sign.x, q.cz - sign.z) < 3);
  const before = near().length;
  assert.ok(before > 0, 'the sign is drawn');

  const kf = sim.captureKeyframe();
  sim.damageProp(sign, 1e6, null);
  for (let i = 0; i < 80; i++) sim.update(SIM_DT);
  assert.equal(sign.state, 'destroyed');
  assert.equal(near().length, 0, 'a destroyed prop shows no sign');

  assert.equal(sim.restoreKeyframe(kf), true);
  assert.equal(sim.map.props, heldProps, 'the renderer still holds the map props array');
  assert.equal(near().length, before, 'after the rewind the sign is drawn again');
});

test('road paint: EXIT is painted on the road inside each edge portal, turned to read from the camera (#95)', async () => {
  const { generateMap, resolveMapSeed } = await import('../src/game/mapGen.js');
  const { DECAL_ID, bakeGroundDecalMap, createGroundLayersState, readableRoadWordYaw } =
    await import('../src/engine/render/groundLayers.js');
  const map = generateMap('rustbasin', resolveMapSeed('rustbasin'));
  const st = createGroundLayersState();
  bakeGroundDecalMap(st, map as unknown as Parameters<typeof bakeGroundDecalMap>[1]);
  const { decalPixels: px, size: n, worldSize: ws } = st;
  const exits = new Map<string, { cx: number; cz: number; yaw: number }>();
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const o = (z * n + x) * 4;
      if ((px[o] & 0x0f) !== DECAL_ID.ROAD_TEXT_EXIT) continue;
      const cx = ((x + 0.5) * ws) / n - (px[o + 1] / 255 - 0.5) * 32;
      const cz = ((z + 0.5) * ws) / n - (px[o + 2] / 255 - 0.5) * 32;
      const yaw = ((((px[o] >> 7) << 3) | (px[o + 3] & 7)) * Math.PI) / 8;
      exits.set(`${Math.round(cx)},${Math.round(cz)}`, { cx, cz, yaw });
    }
  }
  const edgePortals = map.edgePortals ?? [];
  assert.equal(exits.size, edgePortals.length, 'one EXIT per edge portal');
  for (const ep of edgePortals) {
    const e = [...exits.values()].find((v) => Math.hypot(v.cx - ep.x, v.cz - ep.z) < 8);
    assert.ok(e, `an EXIT stands inside ${ep.id}`);
    assert.ok(e.cx > 0 && e.cx < ws && e.cz > 0 && e.cz < ws, 'on the map');
    // The paint stands inside the portal, toward the map from it.
    const inward = Math.sin(ep.yaw ?? 0) * (e.cx - ep.x) + Math.cos(ep.yaw ?? 0) * (e.cz - ep.z);
    assert.ok(inward > 0, `${ep.id}: EXIT is painted inside the portal`);
    // The word faces out of the map, turned (by whole quarter turns) to read upright from the camera.
    const expected = readableRoadWordYaw((ep.yaw ?? 0) + Math.PI);
    assert.ok(Math.abs(Math.cos(e.yaw - expected) - 1) < 1e-9, `${ep.id}: EXIT yaw is its readable turn`);
  }
});
