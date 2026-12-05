/**
 * Unified Map Interactable Discovery, Picking & Inspector Intel (mapObjects.ts)
 *
 * Allows players to click or hover any circled objective, capture spire,
 * guarded vault, singularity relic, supply cache, strongpoint, bridge, or
 * tactical terrain hazard on the map and read clear what-it-is / how-to-use /
 * reward details in the bottom-left inspector card.
 */

import { TILE_SIZE, MAP_SIZE, clamp, projectToScreen, type Mat4Like } from '../engine/math.js';
import {
  BUILDINGS,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_INFLUENCE_RADIUS,
  UNITS,
  getDefName,
} from './config.js';
import { isNewSceneRuleItem } from './expansionConfig.js';
import {
  getRememberedBridge,
  getRememberedCache,
  getRememberedChoke,
  getRememberedCryoLeak,
  getRememberedGarrison,
  getRememberedSacredSite,
  getRememberedSalvageNode,
  getRememberedTechLandmark,
  getRememberedVault,
  getRememberedWaystation,
} from './fogMemory.js';
import type { MapObjectDescription, MapObjectKind, MapObjectStub, SimulationLike } from './types.js';

export type { MapObjectDescription, MapObjectKind, MapObjectStub };

interface LandmarkMetaEntry {
  title: string;
  badges: string[];
  howToUse: string;
  benefit: string;
}

interface CacheMetaEntry {
  label: string;
  benefit: string;
}

export interface MapObjectRef {
  kind: MapObjectKind | string;
  id: number | string;
}

export interface WorldPickPos {
  wx: number;
  wz: number;
}

const LANDMARK_META: Record<string, LandmarkMetaEntry> = {
  overwatch_spire: {
    title: 'OVERWATCH SENSOR SPIRE',
    badges: ['24-TILE RADAR', 'EXPOSES STEALTH'],
    howToUse: 'Move ground combat units inside the holographic triad for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Permanently reveals a 24-tile radar zone and exposes nearby Stealth Parks & Sleeper pods.',
  },
  nano_gantry: {
    title: 'NANO-REPAIR GANTRY',
    badges: ['+2.5 HP/s REPAIR', '12-TILE AURA'],
    howToUse: 'Move ground units inside the holographic triad for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Automatically repairs nearby friendly vehicles & droids (+2.5 HP/s) within 12 tiles.',
  },
  skydrop_pad: {
    title: 'ORBITAL SKYDROP PAD',
    badges: ['90s DROP-POD', 'REINFORCEMENTS'],
    howToUse: 'Move ground units inside the holographic triad for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Unlocks orbital reinforcement Skydrop pods (90s cooldown).',
  },
  geo_reactor: {
    title: 'GEOTHERMAL REACTOR',
    badges: ['+90 POWER', '+1.5 ALLOY/s'],
    howToUse: 'Move ground units inside the holographic triad for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Grants +90 global Power grid capacity and +1.5 Alloy/s passive income.',
  },
  substation: {
    title: 'GRID SUBSTATION',
    badges: ['+60 POWER', 'FAST CAPTURE'],
    howToUse: 'Move ground units inside the holographic triad for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Grants +60 global Power grid capacity while controlled.',
  },
  watch_post: {
    title: 'FRONTIER WATCH POST',
    badges: ['10-TILE RADAR', 'SCOUT POST'],
    howToUse: 'Move ground units inside the holographic triad for 6s or capture instantly with a Sapper Droid.',
    benefit: 'Reveals a permanent 10-tile radar radius around the watch post.',
  },
};

const CACHE_LABEL_META: Record<string, CacheMetaEntry> = {
  alloy_pallet: { label: 'Alloy Salvage', benefit: '+220 Alloy immediately upon pickup.' },
  vitrix_canister: { label: 'Vitrix Canister', benefit: '+450 Vitrix Credits immediately upon pickup.' },
  nano_kit: { label: 'Nano-Repair Kit', benefit: 'Instantly repairs nearby friendly units & nearby structures.' },
  combat_chip: { label: 'Combat Telemetry Chip', benefit: 'Promotes the collecting squad or boosts combat XP.' },
  recon_burst: { label: 'Orbital Recon Burst', benefit: 'Pulses temporary satellite vision across nearby Fog of War.' },
  droid_squad: { label: 'Stasis Droid Pod', benefit: 'Unlocks free reinforcement Droids at the drop site.' },
};

function isExploredOrVisible(
  sim: SimulationLike | null | undefined,
  localTeam: number,
  wx: number,
  wz: number,
  radiusTiles = 1
): boolean {
  if (!sim || !sim.fog) return true;
  const fog = typeof sim.getTeamFog === 'function' ? sim.getTeamFog(localTeam) : sim.fog;
  if (!fog) return true;
  if (typeof fog.isWorldExplored === 'function' && fog.isWorldExplored(wx, wz)) return true;
  if (typeof fog.isExplored === 'function') {
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
    for (let dz = -radiusTiles; dz <= radiusTiles; dz++) {
      for (let dx = -radiusTiles; dx <= radiusTiles; dx++) {
        const cx = clamp(tx + dx, 0, MAP_SIZE - 1);
        const cz = clamp(tz + dz, 0, MAP_SIZE - 1);
        if (fog.isExplored(cx, cz)) return true;
      }
    }
  }
  return false;
}

function getTeamLabel(
  sim: SimulationLike | null | undefined,
  team: number | null | undefined,
  localTeam: number
): string {
  if (team === undefined || team === null || team < 0) return 'NEUTRAL';
  if (team === localTeam) return 'YOUR CONTROL';
  if (typeof sim?.isAllyTeam === 'function' && sim.isAllyTeam(localTeam, team)) {
    return `ALLY P${team + 1}`;
  }
  return `HOSTILE P${team + 1}`;
}

function getTeamAccent(
  sim: SimulationLike | null | undefined,
  team: number | null | undefined,
  localTeam: number,
  neutralHex = '#f5c438'
): string {
  if (team === undefined || team === null || team < 0) return neutralHex;
  if (team === localTeam) return '#8bff54';
  if (typeof sim?.isAllyTeam === 'function' && sim.isAllyTeam(localTeam, team)) return '#2cf6ff';
  return '#ff4757';
}

function groundY(sim: SimulationLike | null | undefined, x: number, z: number, fallbackY = 0): number {
  const gy = sim?.map?.getHeightAtWorld?.(x, z);
  return Number.isFinite(gy) ? (gy as number) : Number.isFinite(fallbackY) ? fallbackY : 0;
}

const _inspectableMapObjCache = new WeakMap<SimulationLike, { key: string; items: MapObjectStub[] }>();

/**
 * Returns lightweight selectable map-object stubs currently visible/explored for `localTeam`.
 */
export function getInspectableMapObjects(sim: SimulationLike | null | undefined, localTeam = 0): MapObjectStub[] {
  if (!sim) return [];
  const simTick = typeof sim.tick === 'number' ? sim.tick : -1;
  const fogVer = (sim.fog as { version?: number } | null | undefined)?.version ?? -1;
  if (simTick > 0) {
    const cacheKey = `${localTeam}:${simTick}:${fogVer}:${sim.caches?.caches?.length ?? 0}:${sim.relics?.relics?.length ?? 0}`;
    const cached = _inspectableMapObjCache.get(sim);
    if (cached && cached.key === cacheKey) {
      return cached.items;
    }
  }
  const items: MapObjectStub[] = [];

  // 1. Salvage Relays (yellow rings)
  const nodes = sim.salvageNodes || [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n) continue;
    if (!isExploredOrVisible(sim, localTeam, n.x, n.z, 2)) continue;
    items.push({
      kind: 'salvage_relay',
      id: n.id,
      x: n.x,
      y: groundY(sim, n.x, n.z, n.y),
      z: n.z,
      hitRadiusPx: 30,
      worldRadius: 7.5,
      priority: 8,
    });
  }

  // 2. Sacred Resonators
  const sacred = sim.worldMechanics?.sacredSites || [];
  for (let i = 0; i < sacred.length; i++) {
    const s = sacred[i];
    if (!s) continue;
    if (!isExploredOrVisible(sim, localTeam, s.x, s.z, 2)) continue;
    items.push({
      kind: 'sacred_site',
      id: s.id,
      x: s.x,
      y: groundY(sim, s.x, s.z, s.y),
      z: s.z,
      hitRadiusPx: 32,
      worldRadius: 6.5,
      priority: 9,
    });
  }

  // 3. Tech Landmarks
  const hideNewSceneRules = sim.mutators?.sceneRules === false;
  const landmarks = sim.worldMechanics?.techLandmarks || [];
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    if (!lm || (hideNewSceneRules && isNewSceneRuleItem('techLandmark', lm))) continue;
    if (!isExploredOrVisible(sim, localTeam, lm.x, lm.z, 2)) continue;
    items.push({
      kind: 'tech_landmark',
      id: lm.id,
      x: lm.x,
      y: groundY(sim, lm.x, lm.z, lm.y),
      z: lm.z,
      hitRadiusPx: 30,
      worldRadius: 6.0,
      priority: 8,
    });
  }

  // 4. Pre-Fracture Vaults (red locked ring / unlocked ring)
  const vaults = sim.caches?.vaults || [];
  for (let i = 0; i < vaults.length; i++) {
    const v = vaults[i];
    if (!v) continue;
    if (!isExploredOrVisible(sim, localTeam, v.x, v.z, 2)) continue;
    const memV = getRememberedVault(sim, v, localTeam, false);
    if (memV.cracked || memV.opened || v.collected) continue;
    items.push({
      kind: 'vault',
      id: v.id,
      x: v.x,
      y: groundY(sim, v.x, v.z, v.y),
      z: v.z,
      hitRadiusPx: 30,
      worldRadius: 6.5,
      priority: 9,
    });
  }

  // 5. Vault Security Guardians (red ring / hostile neutrals)
  const guards = sim.caches?.neutralEntities || [];
  for (let i = 0; i < guards.length; i++) {
    const g = guards[i];
    if (!g || g.hp <= 0) continue;
    if (!isExploredOrVisible(sim, localTeam, g.x, g.z, 1)) continue;
    items.push({
      kind: 'neutral_guard',
      id: g.id,
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      hitRadiusPx: 26,
      worldRadius: 4.0,
      priority: 10,
    });
  }

  // 6. Singularity Relics (white/holo ground pickups)
  const relics = sim.relics?.relics || [];
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i];
    if (!r || r.socketBuildingId !== null || r.carrierId !== null) continue;
    if (!r.exposed && !isExploredOrVisible(sim, localTeam, r.x, r.z, 1)) continue;
    items.push({
      kind: 'relic',
      id: r.id,
      x: r.x,
      y: groundY(sim, r.x, r.z, r.y),
      z: r.z,
      hitRadiusPx: 28,
      worldRadius: 4.5,
      priority: 11,
    });
  }

  // 7. Supply Caches & Orbital Drop-Pods (white/teal ring)
  const caches = sim.caches?.caches || [];
  for (let i = 0; i < caches.length; i++) {
    const c = caches[i];
    if (!c) continue;
    if (!isExploredOrVisible(sim, localTeam, c.x, c.z, 1)) continue;
    const memC = getRememberedCache(sim, c, localTeam, false);
    if (memC.collected) continue;
    items.push({
      kind: 'cache',
      id: c.id,
      x: c.x,
      y: groundY(sim, c.x, c.z, c.y),
      z: c.z,
      hitRadiusPx: 26,
      worldRadius: 4.2,
      priority: 10,
    });
  }

  // 8. Fortified Strongpoint Garrisons
  const garrisons = sim.worldMechanics?.garrisons || [];
  for (let i = 0; i < garrisons.length; i++) {
    const g = garrisons[i];
    if (!g || (hideNewSceneRules && isNewSceneRuleItem('garrison', g))) continue;
    if (!isExploredOrVisible(sim, localTeam, g.x, g.z, 2)) continue;
    const memG = getRememberedGarrison(sim, g, localTeam, false);
    if (memG.destroyed || g.hp <= 0) continue;
    items.push({
      kind: 'garrison',
      id: g.id,
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      hitRadiusPx: 28,
      worldRadius: 5.5,
      priority: 7,
    });
  }

  // 9. Destructible / Holo Bridges & Highway Spans
  const seenBridgeKeys = new Set<string>();
  const bridges = sim.worldMechanics?.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (!br) continue;
    seenBridgeKeys.add(`${Math.round(br.x)}:${Math.round(br.z)}`);
    if (!isExploredOrVisible(sim, localTeam, br.x, br.z, 2)) continue;
    items.push({
      kind: 'bridge',
      id: br.id,
      x: br.x,
      y: groundY(sim, br.x, br.z, br.y),
      z: br.z,
      hitRadiusPx: 32,
      worldRadius: 7.5,
      priority: 5,
    });
  }
  const mapGeo = (sim.map || {}) as {
    bridges?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      tx?: number;
      tz?: number;
      name?: string;
    }>;
    tunnels?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      x1?: number;
      z1?: number;
      tx?: number;
      tz?: number;
      name?: string;
    }>;
    edgePortals?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      tx?: number;
      tz?: number;
      edge?: string;
      name?: string;
    }>;
    vignettes?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      cx?: number;
      cz?: number;
      tx?: number;
      tz?: number;
      kind?: string;
      name?: string;
      label?: string;
    }>;
  };
  const mapBridges = Array.isArray(mapGeo.bridges) ? mapGeo.bridges : [];
  for (let i = 0; i < mapBridges.length; i++) {
    const br = mapBridges[i];
    if (!br) continue;
    const bx = typeof br.x === 'number' ? br.x : ((br.tx ?? 0) + 0.5) * TILE_SIZE;
    const bz = typeof br.z === 'number' ? br.z : ((br.tz ?? 0) + 0.5) * TILE_SIZE;
    if (seenBridgeKeys.has(`${Math.round(bx)}:${Math.round(bz)}`)) continue;
    if (!isExploredOrVisible(sim, localTeam, bx, bz, 2)) continue;
    items.push({
      kind: 'bridge',
      id: typeof br.id === 'number' ? br.id : 1000 + i,
      x: bx,
      y: groundY(sim, bx, bz, br.y),
      z: bz,
      hitRadiusPx: 32,
      worldRadius: 7.5,
      priority: 5,
    });
  }

  // 10. Geothermal Vents
  const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
  for (let i = 0; i < geoVents.length; i++) {
    const gv = geoVents[i];
    if (!gv) continue;
    const gx = gv.x ?? (gv.tx + 0.5) * TILE_SIZE;
    const gz = gv.z ?? (gv.tz + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, gx, gz, 2)) continue;
    items.push({
      kind: 'geovent',
      id: gv.id ?? i + 1,
      x: gx,
      y: groundY(sim, gx, gz, gv.y),
      z: gz,
      hitRadiusPx: 28,
      worldRadius: gv.radius || 5.0,
      priority: 6,
    });
  }

  // 11. Street Transformers (destructible EMP nodes)
  const transformers = sim.hazards?.streetTransformers || [];
  for (let i = 0; i < transformers.length; i++) {
    const tr = transformers[i];
    if (!tr || tr.destroyed || (tr.hp !== undefined && tr.hp <= 0)) continue;
    if (!isExploredOrVisible(sim, localTeam, tr.x, tr.z, 1)) continue;
    items.push({
      kind: 'transformer',
      id: tr.id,
      x: tr.x,
      y: groundY(sim, tr.x, tr.z, tr.y),
      z: tr.z,
      hitRadiusPx: 26,
      worldRadius: 3.8,
      priority: 7,
    });
  }

  // 12. Orbital Derelict Hulks
  const hulks = sim.disasters?.crashedHulks || [];
  for (let i = 0; i < hulks.length; i++) {
    const h = hulks[i];
    if (!h || h.salvaged || h.hp <= 0) continue;
    if (!isExploredOrVisible(sim, localTeam, h.x, h.z, 2)) continue;
    items.push({
      kind: 'crashed_hulk',
      id: h.id,
      x: h.x,
      y: groundY(sim, h.x, h.z, h.y),
      z: h.z,
      hitRadiusPx: 30,
      worldRadius: 5.5,
      priority: 8,
    });
  }

  // 13. Stealth Bio-Parks (area cover zones)
  const parks = sim.hazards?.stealthParks || [];
  for (let i = 0; i < parks.length; i++) {
    const pk = parks[i];
    if (!pk) continue;
    if (!isExploredOrVisible(sim, localTeam, pk.x, pk.z, 2)) continue;
    items.push({
      kind: 'stealth_park',
      id: pk.id ?? i + 1,
      x: pk.x,
      y: groundY(sim, pk.x, pk.z, pk.y),
      z: pk.z,
      hitRadiusPx: 26,
      worldRadius: pk.radius || 8.5,
      priority: 3,
    });
  }

  // 14. Cryo-Coolant Leaks (hazard pools) & Cryo Relief Pump Stations
  const cryo = sim.hazards?.cryoLeaks || [];
  for (let i = 0; i < cryo.length; i++) {
    const cl = cryo[i];
    if (!cl) continue;
    if (isExploredOrVisible(sim, localTeam, cl.x, cl.z, 2)) {
      items.push({
        kind: 'cryo_leak',
        id: cl.id ?? i + 1,
        x: cl.x,
        y: groundY(sim, cl.x, cl.z, cl.y),
        z: cl.z,
        hitRadiusPx: 24,
        worldRadius: cl.radius || 6.5,
        priority: 2,
      });
    }
    if (!hideNewSceneRules) {
      const px = cl.pumpX ?? cl.x;
      const pz = cl.pumpZ ?? cl.z;
      if (isExploredOrVisible(sim, localTeam, px, pz, 2)) {
        items.push({
          kind: 'cryo_pump_station',
          id: cl.id ?? i + 1,
          x: px,
          y: groundY(sim, px, pz, cl.y),
          z: pz,
          hitRadiusPx: 28,
          worldRadius: 4.5,
          priority: 7,
        });
      }
    }
  }

  // 15. Finite Scrap Fields & Wreckage Piles
  const scrapFields = sim.scrapFields || [];
  for (let i = 0; i < scrapFields.length; i++) {
    const sf = scrapFields[i];
    if (!sf || (sf.amount ?? 0) <= 0) continue;
    if (!isExploredOrVisible(sim, localTeam, sf.x, sf.z, 2)) continue;
    items.push({
      kind: 'scrap_field',
      id: sf.id,
      x: sf.x,
      y: groundY(sim, sf.x, sf.z, sf.y),
      z: sf.z,
      hitRadiusPx: 28,
      worldRadius: 4.5,
      priority: 8,
    });
  }

  // 16. Sub-Arterial Tunnels (defer to collapsibleChokes when present)
  const chokes = sim.worldMechanics?.collapsibleChokes || [];
  const tunnels = hideNewSceneRules ? [] : Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels : [];
  for (let i = 0; i < tunnels.length; i++) {
    const tn = tunnels[i];
    if (!tn) continue;
    const tx = typeof tn.x === 'number' ? tn.x : typeof tn.x1 === 'number' ? tn.x1 : ((tn.tx ?? 0) + 0.5) * TILE_SIZE;
    const tz = typeof tn.z === 'number' ? tn.z : typeof tn.z1 === 'number' ? tn.z1 : ((tn.tz ?? 0) + 0.5) * TILE_SIZE;
    if (chokes.some((ch) => ch && ch.kind === 'tunnel' && Math.hypot(ch.x - tx, ch.z - tz) <= 6.0)) continue;
    if (!isExploredOrVisible(sim, localTeam, tx, tz, 2)) continue;
    items.push({
      kind: 'tunnel',
      id: typeof tn.id === 'number' ? tn.id : 2000 + i,
      x: tx,
      y: groundY(sim, tx, tz, tn.y),
      z: tz,
      hitRadiusPx: 28,
      worldRadius: 6.0,
      priority: 6,
    });
  }

  // 17. Sector Edge Blast Portals
  const edgePortals = Array.isArray(mapGeo.edgePortals) ? mapGeo.edgePortals : [];
  for (let i = 0; i < edgePortals.length; i++) {
    const ep = edgePortals[i];
    if (!ep) continue;
    const ex = typeof ep.x === 'number' ? ep.x : ((ep.tx ?? 0) + 0.5) * TILE_SIZE;
    const ez = typeof ep.z === 'number' ? ep.z : ((ep.tz ?? 0) + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, ex, ez, 2)) continue;
    items.push({
      kind: 'edge_portal',
      id: typeof ep.id === 'number' ? ep.id : 3000 + i,
      x: ex,
      y: groundY(sim, ex, ez, ep.y),
      z: ez,
      hitRadiusPx: 28,
      worldRadius: 6.5,
      priority: 6,
    });
  }

  // 18. Maglev Waystations & Collapsible Gantry Chokes
  const waystations = sim.worldMechanics?.maglev?.waystations || [];
  for (let i = 0; i < waystations.length; i++) {
    const ws = waystations[i];
    if (!ws) continue;
    if (!isExploredOrVisible(sim, localTeam, ws.x, ws.z, 2)) continue;
    items.push({
      kind: 'waystation',
      id: typeof ws.id === 'number' ? ws.id : i + 1,
      x: ws.x,
      y: groundY(sim, ws.x, ws.z, ws.y),
      z: ws.z,
      hitRadiusPx: 28,
      worldRadius: 5.5,
      priority: 6,
    });
  }

  for (let i = 0; i < chokes.length; i++) {
    const ch = chokes[i];
    if (!ch || (hideNewSceneRules && isNewSceneRuleItem('choke', ch))) continue;
    if (!isExploredOrVisible(sim, localTeam, ch.x, ch.z, 2)) continue;
    const memCh = getRememberedChoke(sim, ch, localTeam, false);
    if (memCh.state === 'cleared') continue;
    items.push({
      kind: 'choke',
      id: typeof ch.id === 'number' ? ch.id : i + 1,
      x: ch.x,
      y: groundY(sim, ch.x, ch.z, ch.y),
      z: ch.z,
      hitRadiusPx: 28,
      worldRadius: 5.5,
      priority: 8,
    });
  }

  // 19. Urban Diorama Vignettes & Sector Landmarks (decorative only; lowest picking priority)
  const vignettes = Array.isArray(mapGeo.vignettes) ? mapGeo.vignettes : [];
  for (let i = 0; i < vignettes.length; i++) {
    const vg = vignettes[i];
    if (!vg || (typeof vg.kind === 'string' && vg.kind.startsWith('rule_'))) continue;
    const vx = typeof vg.x === 'number' ? vg.x : typeof vg.cx === 'number' ? vg.cx : ((vg.tx ?? 0) + 0.5) * TILE_SIZE;
    const vz = typeof vg.z === 'number' ? vg.z : typeof vg.cz === 'number' ? vg.cz : ((vg.tz ?? 0) + 0.5) * TILE_SIZE;
    if (!isExploredOrVisible(sim, localTeam, vx, vz, 2)) continue;
    items.push({
      kind: 'vignette',
      id: typeof vg.id === 'number' ? vg.id : 4000 + i,
      x: vx,
      y: groundY(sim, vx, vz, vg.y),
      z: vz,
      hitRadiusPx: 26,
      worldRadius: 5.5,
      // Below every objective (lowest is 2), so a click at an objective never opens a scene card (#51).
      priority: 1,
    });
  }

  if (simTick > 0) {
    const cacheKey = `${localTeam}:${simTick}:${fogVer}:${sim.caches?.caches?.length ?? 0}:${sim.relics?.relics?.length ?? 0}`;
    _inspectableMapObjCache.set(sim, { key: cacheKey, items });
  }
  return items;
}

/**
 * Picks the best inspectable map object under screen coordinates (sx, sy) or worldPos.
 */
export function pickMapObjectAtScreen(
  sim: SimulationLike | null | undefined,
  localTeam: number,
  sx: number,
  sy: number,
  viewProj: Mat4Like | null | undefined,
  w: number,
  h: number,
  worldPos: WorldPickPos | null = null
): MapObjectStub | null {
  const candidates = getInspectableMapObjects(sim, localTeam);
  if (candidates.length === 0) return null;

  let best: MapObjectStub | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    let hit = false;
    let score = Infinity;

    if (worldPos && Number.isFinite(worldPos.wx) && Number.isFinite(worldPos.wz)) {
      const wd = Math.hypot(worldPos.wx - c.x, worldPos.wz - c.z);
      if (wd <= c.worldRadius) {
        hit = true;
        score = wd * 4 - c.priority * 10;
      }
    }

    if (viewProj && w > 0 && h > 0) {
      const scr = projectToScreen(c.x, c.y + 0.9, c.z, viewProj, w, h);
      if (scr && scr.visible) {
        const sd = Math.hypot(scr.x - sx, scr.y - sy);
        if (sd <= c.hitRadiusPx) {
          hit = true;
          score = Math.min(score, sd - c.priority * 10);
        }
      }
    }

    if (hit && score < bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best;
}

/**
 * Resolves full player-facing inspector details for a `{ kind, id }` map object reference.
 */
export function describeMapObject(
  sim: SimulationLike | null | undefined,
  ref: MapObjectRef | null | undefined,
  localTeam = 0
): MapObjectDescription | null {
  if (!sim || !ref || !ref.kind) return null;
  const { kind, id } = ref;
  // Unit and building names in the how-to text are the viewer's own faction names (#125).
  const viewerFaction = (sim.teams?.[localTeam] as { faction?: string } | undefined)?.faction || 'ironbloom';
  const kitName = (def: { id?: string; name?: string } | undefined): string => getDefName(def, viewerFaction);

  if (kind === 'salvage_relay') {
    const n = (sim.salvageNodes || []).find((item) => item && item.id === id);
    if (!n) return null;
    const mem = getRememberedSalvageNode(sim, n, localTeam, false);
    const owner = mem.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam);
    const accent = getTeamAccent(sim, owner, localTeam, '#f5c438');
    const prog = owner >= 0 ? 1 : clamp(mem.captureProgress || 0, 0, 1);
    const ringLabel = owner < 0 ? 'AMBER BRACKETS · CAPTURE POINT' : `CLAIMED · ${ownerLabel}`;
    return {
      kind,
      id: n.id,
      title: `SALVAGE RELAY #${n.id}`,
      subtitle: owner < 0 ? 'CONTESTABLE OBJECTIVE · NEUTRAL' : `OBJECTIVE · ${ownerLabel}`,
      ringBadge: ringLabel,
      accentColor: accent,
      emblemKey: 'salvage_relay',
      barLabel: owner >= 0 ? 'ONLINE' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'ACTIVE INCOME' : `${Math.round(prog * 100)}%`,
      barClass: owner >= 0 ? 'hp-fill' : 'cargo-fill',
      badges: [
        ringLabel,
        `+${SALVAGE_RELAY_RATE} ALLOY/s`,
        `+${SALVAGE_RELAY_VTX_RATE} VTX/s`,
        `+${SALVAGE_INFLUENCE_RADIUS}T BUILD ZONE`,
      ],
      howToUse: 'Move any ground unit inside the amber corner brackets and hold uncontested for 3.5s to claim control.',
      benefit: `Pays +${SALVAGE_RELAY_RATE} Alloy/s and +${SALVAGE_RELAY_VTX_RATE} VTX/s while projecting a friendly build zone around the relay.`,
      x: n.x,
      y: groundY(sim, n.x, n.z, n.y),
      z: n.z,
      worldRadius: 7.5,
    };
  }

  if (kind === 'sacred_site') {
    const s = (sim.worldMechanics?.sacredSites || []).find((item) => item && item.id === id);
    if (!s) return null;
    const mem = getRememberedSacredSite(sim, s, localTeam, false);
    const owner = mem.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam);
    const accent = getTeamAccent(sim, owner, localTeam, '#ffd447');
    const prog = owner >= 0 ? 1 : clamp(mem.captureProgress || 0, 0, 1);
    return {
      kind,
      id: s.id,
      title: `SACRED RESONATOR #${s.id}`,
      subtitle: owner < 0 ? 'KING-OF-THE-HILL SPIRE · NEUTRAL' : `RESONATOR HELD · ${ownerLabel}`,
      ringBadge: owner < 0 ? 'STAR RUNE · SACRED OBJECTIVE' : `HELD · ${ownerLabel}`,
      accentColor: accent,
      emblemKey: 'sacred_site',
      barLabel: owner >= 0 ? 'HELD' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'CONNECTED' : `${Math.round(prog * 100)}%`,
      barClass: 'cargo-fill voltaic',
      badges: ['HOLD ALL 3 TO WIN', '4.5s CAPTURE'],
      howToUse:
        'Station friendly ground units inside the 8-point star rune for 4.5s to capture. Hold all 3 Resonators on the map simultaneously.',
      benefit:
        'Controlling all 3 Sacred Resonators starts a 6-minute Sacred Ascendance Victory countdown for your alliance.',
      x: s.x,
      y: groundY(sim, s.x, s.z, s.y),
      z: s.z,
      worldRadius: 6.5,
    };
  }

  if (kind === 'tech_landmark') {
    const lm = (sim.worldMechanics?.techLandmarks || []).find((item) => item && item.id === id);
    if (!lm || (sim.mutators?.sceneRules === false && isNewSceneRuleItem('techLandmark', lm))) return null;
    const meta = LANDMARK_META[lm.type] || {
      title: 'PRE-FRACTURE TECH LANDMARK',
      badges: ['TECH FACILITY'],
      howToUse: 'Move ground units or a Sapper Droid into the holographic triad to claim.',
      benefit: 'Grants strategic map bonuses while controlled.',
    };
    const mem = getRememberedTechLandmark(sim, lm, localTeam, false);
    const owner = mem.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam);
    const accent = getTeamAccent(sim, owner, localTeam, '#2cf6ff');
    const prog = owner >= 0 ? 1 : clamp(mem.captureProgress || 0, 0, 1);
    return {
      kind,
      id: lm.id,
      title: meta.title,
      subtitle: owner < 0 ? 'TECH LANDMARK · CLAIMABLE' : `LANDMARK · ${ownerLabel}`,
      ringBadge: owner < 0 ? 'HOLO TRIAD · TECH FACILITY' : `ONLINE · ${ownerLabel}`,
      accentColor: accent,
      emblemKey: 'tech_landmark',
      barLabel: owner >= 0 ? 'ONLINE' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'ACTIVE' : `${Math.round(prog * 100)}%`,
      barClass: 'cargo-fill',
      badges: ['TECH FACILITY', ...meta.badges, ownerLabel],
      howToUse: meta.howToUse,
      benefit: meta.benefit,
      x: lm.x,
      y: groundY(sim, lm.x, lm.z, lm.y),
      z: lm.z,
      worldRadius: 6.0,
    };
  }

  if (kind === 'vault') {
    const v = (sim.caches?.vaults || []).find((item) => item && item.id === id);
    if (!v) return null;
    const memV = getRememberedVault(sim, v, localTeam, false);
    if (memV.cracked || memV.opened || v.collected) return null;
    const aliveGuards = (sim.caches?.neutralEntities || []).filter(
      (e) => e && e.vaultId === v.id && (e.hp ?? 0) > 0
    ).length;
    const locked = !memV.unlocked && aliveGuards > 0;
    const accent = locked ? '#ff4757' : '#8bff54';
    return {
      kind,
      id: v.id,
      title: `PRE-FRACTURE VAULT #${v.id}`,
      subtitle: locked ? `LOCKED TREASURY · ${aliveGuards} GUARDIAN(S) ALIVE` : 'UNLOCKED TREASURY · READY TO LOOT',
      ringBadge: locked ? 'RED HEX LOCK · GUARDED VAULT' : 'OPEN HEX · UNLOCKED',
      accentColor: accent,
      emblemKey: 'vault',
      barLabel: locked ? 'GUARDS' : 'VAULT',
      barRatio: locked ? 0 : 1,
      barText: locked ? `${aliveGuards} ACTIVE` : 'UNLOCKED',
      barClass: locked ? 'hp-fill crit' : 'hp-fill',
      badges: [locked ? 'RED HEX · LOCKED' : 'OPEN PICKUP', 'JACKPOT REWARD'],
      howToUse: locked
        ? 'Destroy every Rogue Turret and Sentry Mech guarding this Vault, then drive any ground unit into the hex perimeter.'
        : 'All guards are eliminated! Move any friendly ground unit into the open Vault hex to claim its stockpile.',
      benefit: 'Drops a massive VTX + Alloy stockpile, combat boost, or heavy reinforcement prize.',
      x: v.x,
      y: groundY(sim, v.x, v.z, v.y),
      z: v.z,
      worldRadius: 6.5,
    };
  }

  if (kind === 'neutral_guard') {
    const g = (sim.caches?.neutralEntities || []).find((item) => item && item.id === id);
    if (!g || g.hp <= 0) return null;
    const isMech = g.type === 'sentry_mech';
    const ratio = clamp(g.hp / Math.max(1, g.maxHp || 380), 0, 1);
    return {
      kind,
      id: g.id,
      title: isMech ? 'PRE-FRACTURE SENTRY MECH' : 'ROGUE SECURITY TURRET',
      subtitle: 'HOSTILE NEUTRAL GUARDIAN · TARGETABLE',
      ringBadge: 'HEX SECURITY · VAULT GUARD',
      accentColor: '#ff4757',
      emblemKey: 'neutral_guard',
      barLabel: 'HP',
      barRatio: ratio,
      barText: `${Math.ceil(g.hp)} / ${Math.ceil(g.maxHp || 380)}`,
      barClass: 'hp-fill crit',
      badges: ['HOSTILE NEUTRAL', 'ALLOY SALVAGE'],
      howToUse: 'Select a squad (3+ combat units or tanks recommended) and right-click this guardian to destroy it.',
      benefit: 'Drops Alloy salvage on destruction and helps unlock the nearby Pre-Fracture Vault.',
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      worldRadius: 4.0,
    };
  }

  if (kind === 'relic') {
    const r = (sim.relics?.relics || []).find((item) => item && item.id === id);
    if (!r || r.socketBuildingId !== null || r.carrierId !== null) return null;
    return {
      kind,
      id: r.id,
      title: `SINGULARITY CORE #${r.id}`,
      subtitle: 'PRE-FRACTURE RELIC · COLLECTIBLE OBJECTIVE',
      ringBadge: 'DIAMOND SIGIL · RELIC',
      accentColor: '#2cf6ff',
      emblemKey: 'relic',
      barLabel: 'CORE',
      barRatio: 1,
      barText: 'UNCLAIMED ON GROUND',
      barClass: 'cargo-fill voltaic',
      badges: ['GLOBAL REVEAL ON PICKUP', '-35% CARRIER SPD', 'VAULT TIERS 1-3'],
      howToUse:
        'Right-click with any ground combat unit (Sapper Droids carry fastest), then escort the carrier back to your Yard or Tech Lab.',
      benefit:
        'Core 1: +20% Vitrix/Alloy yield & +15% build speed. Core 2: Faction Apex Protocol. 3+ Cores: triggers 300s Ascendance Victory.',
      x: r.x,
      y: groundY(sim, r.x, r.z, r.y),
      z: r.z,
      worldRadius: 4.5,
    };
  }

  if (kind === 'cache') {
    const c = (sim.caches?.caches || []).find((item) => item && item.id === id);
    if (!c) return null;
    const memC = getRememberedCache(sim, c, localTeam, false);
    if (memC.collected) return null;
    const isChaos = Boolean(c.kind === 'voltaic_decoy' || c.isChaos || c.chaotic);
    const meta = CACHE_LABEL_META[c.kind] || {
      label: 'Orbital Supply Drop',
      benefit: 'Grants instant Vitrix, Alloy, repairs, or unit reinforcements.',
    };
    return {
      kind,
      id: c.id,
      title: isChaos ? 'VOLATILE DROP-POD' : `SUPPLY CACHE · ${meta.label.toUpperCase()}`,
      subtitle: 'COLLECTIBLE SUPPLY CRATE',
      ringBadge: 'DROP CHEVRONS · INSTANT PICKUP',
      accentColor: '#a8ff4a',
      emblemKey: 'cache',
      barLabel: 'CRATE',
      barRatio: 1,
      barText: 'READY TO COLLECT',
      barClass: 'hp-fill',
      badges: [c.isDropPod || c.isPod ? 'ORBITAL POD' : 'FIELD CACHE', isChaos ? 'HIGH VOLATILITY' : 'SAFE PICKUP'],
      howToUse: 'Move any friendly ground unit directly onto the drop-zone chevrons to open the cache immediately.',
      benefit: meta.benefit,
      x: c.x,
      y: groundY(sim, c.x, c.z, c.y),
      z: c.z,
      worldRadius: 4.2,
    };
  }

  if (kind === 'garrison') {
    const g = (sim.worldMechanics?.garrisons || []).find((item) => item && item.id === id);
    if (!g || g.hp <= 0 || (sim.mutators?.sceneRules === false && isNewSceneRuleItem('garrison', g))) return null;
    const memG = getRememberedGarrison(sim, g, localTeam, false);
    if (memG.destroyed) return null;
    const occCount = memG.occupantsCount;
    const isRuin = g.type === 'fortified_ruin';
    const isPrecinct = g.type === 'precinct_bunker';
    const cap = g.maxOccupants || g.capacity || (isRuin ? 3 : 4);
    const armorPct = isRuin ? 20 : isPrecinct ? 40 : 35;
    const rangeBonus = isRuin ? '+1.5 RANGE' : isPrecinct ? '+3.0 RANGE' : '+2.5 RANGE';
    const ownerLabel = occCount > 0 ? getTeamLabel(sim, memG.owner, localTeam) : 'EMPTY BUNKER';
    const ratio = clamp(g.hp / Math.max(1, g.maxHp || 1200), 0, 1);
    const title = isRuin ? 'FORTIFIED RUIN' : isPrecinct ? 'PRECINCT WATCHHOUSE' : 'FORTIFIED STRONGPOINT';
    return {
      kind,
      id: g.id,
      title,
      subtitle: `GARRISONABLE STRUCTURE · ${ownerLabel} (${occCount}/${cap})`,
      ringBadge: 'AMBER RING · INFANTRY GARRISON',
      accentColor: getTeamAccent(sim, occCount > 0 ? memG.owner : -1, localTeam, '#f5b93b'),
      emblemKey: 'garrison',
      barLabel: 'HP',
      barRatio: ratio,
      barText: `${Math.ceil(g.hp)} / ${Math.ceil(g.maxHp || 1200)} · ${occCount}/${cap} INSIDE`,
      barClass: 'hp-fill',
      badges: [`${cap} INFANTRY GARRISON`, `CAPACITY ${occCount}/${cap}`, `+${armorPct}% ARMOR`, rangeBonus],
      howToUse: isRuin
        ? 'Select Enforcer or Rocket Droids (up to 3) and right-click the Fortified Ruin to garrison inside (select to eject).'
        : 'Select Enforcer, Rocket, Purge, or Sapper Droids and right-click the Strongpoint to garrison inside (select to eject).',
      benefit: `Garrisoned infantry gain +${armorPct}% armor cover and fire out with ${rangeBonus.toLowerCase()} to lock down street chokepoints.`,
      x: g.x,
      y: groundY(sim, g.x, g.z, g.y),
      z: g.z,
      worldRadius: 5.5,
    };
  }

  if (kind === 'bridge') {
    const br = (sim.worldMechanics?.bridges || []).find((item) => item && item.id === id);
    if (!br) {
      const mapGeo = (sim.map || {}) as {
        bridges?: Array<{
          id?: number | string;
          x?: number;
          y?: number;
          z?: number;
          tx?: number;
          tz?: number;
          name?: string;
        }>;
      };
      const mapBridges = Array.isArray(mapGeo.bridges) ? mapGeo.bridges : [];
      const fallbackIdx = typeof id === 'number' && id >= 1000 ? id - 1000 : -1;
      const mbr =
        mapBridges.find((item) => item && item.id === id) ||
        (fallbackIdx >= 0 ? mapBridges[fallbackIdx] : undefined) ||
        null;
      if (!mbr) return null;
      const bx = typeof mbr.x === 'number' ? mbr.x : ((mbr.tx ?? 0) + 0.5) * TILE_SIZE;
      const bz = typeof mbr.z === 'number' ? mbr.z : ((mbr.tz ?? 0) + 0.5) * TILE_SIZE;
      return {
        kind,
        id,
        title: String(mbr.name || `HIGHWAY BRIDGE #${id}`).toUpperCase(),
        subtitle: 'ELEVATED TRANSIT CROSSING · INTACT',
        ringBadge: 'CYAN TRANSIT SPAN',
        accentColor: '#2cf6ff',
        emblemKey: 'bridge',
        barLabel: 'INTEGRITY',
        barRatio: 1,
        barText: 'PASSABLE SPAN',
        barClass: 'hp-fill',
        badges: ['HIGHWAY CORRIDOR', 'GROUND PASSABLE'],
        howToUse: 'Move armor and infantry columns across the highway span to bypass river/chasm terrain.',
        benefit: 'Provides high-speed armored transit across sector chokepoints.',
        x: bx,
        y: groundY(sim, bx, bz, mbr.y),
        z: bz,
        worldRadius: 7.5,
      };
    }
    const memBr = getRememberedBridge(sim, br, localTeam, false);
    const intact = memBr.state !== 'destroyed';
    const holo = memBr.state === 'holo' || (memBr.state !== 'destroyed' && Boolean(br.holoActive));
    const ratio = intact
      ? clamp(memBr.hp / Math.max(1, br.maxHp || 900), 0, 1)
      : holo
        ? clamp((br.holoTimer || 0) / 45, 0, 1)
        : 0;
    const crossingLabel =
      br.kind === 'viaduct' ? 'ELEVATED VIADUCT' : br.kind === 'causeway' ? 'CAUSEWAY SPAN' : 'HIGHWAY BRIDGE';
    return {
      kind,
      id: br.id,
      title: `${crossingLabel} #${br.id}`,
      subtitle: holo ? 'HOLO-BRIDGE ACTIVE' : intact ? 'DESTRUCTIBLE CROSSING · INTACT' : 'COLLAPSED SPAN · IMPASSABLE',
      ringBadge: intact ? 'CROSSING · DESTRUCTIBLE' : holo ? 'CYAN HOLO-SPAN' : 'DESTROYED · HACKABLE',
      accentColor: holo ? '#2cf6ff' : intact ? '#f5c438' : '#ff4757',
      emblemKey: 'bridge',
      barLabel: intact ? 'SPAN HP' : holo ? 'HOLO' : 'WRECKED',
      barRatio: ratio,
      barText: intact
        ? `${Math.ceil(memBr.hp)} / ${Math.ceil(br.maxHp || 900)}`
        : holo
          ? `${Math.ceil(br.holoTimer || 0)}s LEFT`
          : 'SEND SAPPER TO REBUILD',
      barClass: intact ? 'hp-fill' : holo ? 'cargo-fill voltaic' : 'hp-fill crit',
      badges: [
        'DESTROY / HACK CROSSING',
        '45s HOLO-SPAN',
        intact ? 'GROUND PASSABLE' : holo ? 'HOLO PASSABLE' : 'BLOCKED',
      ],
      howToUse: intact
        ? 'Cross freely with ground armies, or Force-Attack/destroy the crossing to strand enemy columns (Sappers hack kiosks for a 45s Holo-Span).'
        : 'Send a Sapper Droid to the bridgehead kiosk to hack and project a temporary 45s cyan Holo-Bridge.',
      benefit:
        'Destroyable crossing spanning rivers, bays, and chasms; Sappers can hack destroyed crossings into temporary 45s Holo-Bridges.',
      x: br.x,
      y: groundY(sim, br.x, br.z, br.y),
      z: br.z,
      worldRadius: 7.5,
    };
  }

  if (kind === 'geovent') {
    const geoVents = sim.hazards?.geoVents || sim.map?.geoVents || [];
    const idx = Number(id) - 1;
    const gv = geoVents.find((item) => item && item.id === id) || geoVents[idx] || null;
    if (!gv) return null;
    const gx = gv.x ?? (gv.tx + 0.5) * TILE_SIZE;
    const gz = gv.z ?? (gv.tz + 0.5) * TILE_SIZE;
    const tapped = Boolean(gv.tappedByBuildingId || gv.suppressed);
    const cycle = 45.0;
    const timer = Number.isFinite(gv.eruptionTimer) ? gv.eruptionTimer : (gv.timer ?? 0);
    return {
      kind,
      id: gv.id ?? id,
      title: 'GEOTHERMAL STEAM VENT',
      subtitle: tapped ? 'HARNESSED BY GEO-TAP TURBINE' : 'ACTIVE PLASMA HAZARD · BUILDABLE VENT',
      ringBadge: tapped ? 'TAPPED · +120 POWER' : 'ORANGE HAZARD RING · GEO-VENT',
      accentColor: tapped ? '#8bff54' : '#ff8b3d',
      emblemKey: 'geovent',
      barLabel: tapped ? 'TURBINE' : 'ERUPTION',
      barRatio: tapped ? 1 : clamp(timer / cycle, 0, 1),
      barText: tapped ? 'SUPPRESSED (+120 PWR)' : `${Math.max(0, Math.ceil(cycle - timer))}s`,
      barClass: tapped ? 'hp-fill' : 'cargo-fill',
      badges: ['+120 POWER W/ GEO-TAP', '45s PLASMA ERUPTION'],
      howToUse:
        'Keep units off the orange ring during eruptions, OR build a Geo-Tap Turbine right on top of this vent.',
      benefit:
        'A Geo-Tap Turbine built on a vent suppresses dangerous 110-dmg eruptions and outputs a massive +120 Power.',
      x: gx,
      y: groundY(sim, gx, gz, gv.y),
      z: gz,
      worldRadius: gv.radius || 5.0,
    };
  }

  if (kind === 'stealth_park') {
    const parks = sim.hazards?.stealthParks || [];
    const idx = Number(id) - 1;
    const pk = parks.find((item) => item && item.id === id) || parks[idx] || null;
    if (!pk) return null;
    return {
      kind,
      id: pk.id ?? id,
      title: 'STEALTH BIO-PARK',
      subtitle: 'TACTICAL CONCEALMENT CANOPY',
      ringBadge: 'GREEN CANOPY · STEALTH COVER',
      accentColor: '#45e585',
      emblemKey: 'stealth_park',
      barLabel: null,
      barRatio: null,
      barText: '',
      barClass: '',
      badges: ['GROUND STEALTH', 'AMBUSH COVER'],
      howToUse:
        'Park ground units inside the bio-park canopy to ambush passing columns (revealed if firing or radar-scanned).',
      benefit: 'Conceals ground units from enemy vision outside 4.5-tile close detection range.',
      x: pk.x,
      y: groundY(sim, pk.x, pk.z, pk.y),
      z: pk.z,
      worldRadius: pk.radius || 8.5,
    };
  }

  if (kind === 'cryo_leak') {
    const leaks = sim.hazards?.cryoLeaks || [];
    const idx = Number(id) - 1;
    const cl = leaks.find((item) => item && item.id === id) || leaks[idx] || null;
    if (!cl) return null;
    const memCl = getRememberedCryoLeak(sim, cl, localTeam, false);
    const sealed = memCl.sealed;
    const steam = !sealed && (cl.steamTimer || 0) > 0;
    return {
      kind,
      id: cl.id ?? id,
      title: sealed ? 'SEALED CRYO-COOLANT LEAK' : steam ? 'BOILING CRYO STEAM CLOUD' : 'CRYO-COOLANT SPILL',
      subtitle: sealed
        ? 'LEAK CONTAINED · HAZARD NEUTRALIZED'
        : steam
          ? `BLINDING STEAM · ${Math.ceil(cl.steamTimer)}s`
          : 'SUB-ZERO TERRAIN HAZARD',
      ringBadge: sealed
        ? 'SEALED BY ENGINEER · SAFE PASSAGE'
        : steam
          ? 'STEAM SCREEN · CONCEALMENT'
          : 'CYAN SPILL · -40% HEAVY SPD',
      accentColor: sealed ? '#8bff54' : '#54d9ff',
      emblemKey: 'cryo_leak',
      barLabel: steam ? 'STEAM' : null,
      barRatio: steam ? clamp(cl.steamTimer / 10, 0, 1) : null,
      barText: steam ? `${Math.ceil(cl.steamTimer)}s` : '',
      barClass: 'cargo-fill voltaic',
      badges:
        sim.mutators?.sceneRules === false
          ? ['-40% HEAVY VEHICLE SPD', 'FLAME BOILS STEAM']
          : sealed
            ? ['SEALED BY ENGINEER', 'HAZARD CLEARED']
            : ['ENGINEER SEALS CRYO LEAK', '-40% HEAVY VEHICLE SPD', 'FLAME BOILS STEAM'],
      howToUse:
        sim.mutators?.sceneRules === false
          ? 'Lure enemy Tanks/Siege Striders into the spill, or shoot it with Thermite Crawlers to flash-boil a blinding steam screen.'
          : sealed
            ? 'An Engineer has sealed the adjacent pump house, clearing the cryo hazard.'
            : 'Send an Engineer within 4.2 tiles of the adjacent Cryo Relief Pump House to seal the leak, or shoot it with Thermite Crawlers for steam.',
      benefit:
        'Slows heavy tracked armor by 40%, and thermal hits create a 10s vision-blocking steam cloud unless sealed by an Engineer.',
      x: cl.x,
      y: groundY(sim, cl.x, cl.z, cl.y),
      z: cl.z,
      worldRadius: cl.radius || 6.5,
    };
  }

  if ((kind as string) === 'cryo_pump_station') {
    if (sim.mutators?.sceneRules === false) return null;
    const leaks = sim.hazards?.cryoLeaks || [];
    const idx = Number(id) - 1;
    const cl = leaks.find((item) => item && item.id === id) || leaks[idx] || null;
    if (!cl) return null;
    const memCl = getRememberedCryoLeak(sim, cl, localTeam, false);
    const sealed = memCl.sealed;
    const px = cl.pumpX ?? cl.x;
    const pz = cl.pumpZ ?? cl.z;
    return {
      kind: 'cryo_pump_station',
      id: cl.id ?? id,
      title: 'CRYO RELIEF PUMP HOUSE',
      subtitle: sealed ? 'VALVE SEALED · CRYO LEAK CONTAINED' : 'SEALABLE HAZARD VALVE · ACTIVE LEAK',
      ringBadge: sealed ? 'SEALED BY ENGINEER' : 'ENGINEER SEALS CRYO LEAK',
      accentColor: sealed ? '#8bff54' : '#54d9ff',
      emblemKey: 'cryo_leak',
      barLabel: 'VALVE',
      barRatio: sealed ? 1 : clamp(memCl.sealProgress || 0, 0, 1),
      barText: sealed ? 'SEALED' : 'ENGINEER TO SEAL',
      barClass: sealed ? 'hp-fill' : 'cargo-fill voltaic',
      badges: [sealed ? 'SEALED BY ENGINEER' : 'ENGINEER SEALS CRYO LEAK', '4.2-TILE CONTACT', '-40% HEAVY SPD'],
      howToUse: sealed
        ? 'The Cryo Relief Pump House valve has been sealed by an Engineer, clearing the nearby coolant spill.'
        : 'Move any Engineer within 4.2 tiles of this pump house to permanently seal the adjacent Cryo-Coolant Leak.',
      benefit:
        'Sealing the pump house clears the -40% heavy vehicle slowdown pool and stops thermal steam-screen hazards.',
      x: px,
      y: groundY(sim, px, pz, cl.y),
      z: pz,
      worldRadius: 4.5,
    };
  }

  if (kind === 'transformer') {
    const tr = (sim.hazards?.streetTransformers || []).find((item) => item && item.id === id);
    if (!tr || tr.destroyed || (tr.hp !== undefined && tr.hp <= 0)) return null;
    const maxHp = tr.maxHp || 250;
    const ratio = clamp((tr.hp ?? maxHp) / maxHp, 0, 1);
    return {
      kind,
      id: tr.id,
      title: 'SUB-GRID STREET TRANSFORMER',
      subtitle: 'DESTRUCTIBLE VOLATILE EMP NODE',
      ringBadge: 'ELECTRIC NODE · SHOOT TO DETONATE',
      accentColor: '#3ef7ff',
      emblemKey: 'transformer',
      barLabel: 'HP',
      barRatio: ratio,
      barText: `${Math.ceil(tr.hp ?? maxHp)} / ${maxHp}`,
      barClass: 'cargo-fill voltaic',
      badges: ['9-TILE EMP BLAST', '4.5s STUN + 35 DMG'],
      howToUse: 'Wait for enemy vehicles or drones to pass near this transformer, then destroy it with weapons fire.',
      benefit: 'Detonates a 9-tile EMP chain-arc that stuns mechanized units for 4.5s and deals 35 overload damage.',
      x: tr.x,
      y: groundY(sim, tr.x, tr.z, tr.y),
      z: tr.z,
      worldRadius: 3.8,
    };
  }

  if (kind === 'crashed_hulk') {
    const h = (sim.disasters?.crashedHulks || []).find((item) => item && item.id === id);
    if (!h || h.salvaged || h.hp <= 0) return null;
    return {
      kind,
      id: h.id,
      title: 'ORBITAL DERELICT HULK',
      subtitle: 'SALVAGEABLE CRASH WRECKAGE',
      ringBadge: 'STARFIRE SITE · TOWABLE HULK',
      accentColor: '#ffb74a',
      emblemKey: 'crashed_hulk',
      barLabel: 'SALVAGE',
      barRatio: 1,
      barText: 'TOW TO REFINERY',
      barClass: 'cargo-fill',
      badges: ['TOW-RIG TARGET', 'BLUEPRINT +10% DMG'],
      howToUse: `Select a ${kitName(UNITS.towrig)} and right-click this derelict to haul it back to your ${kitName(BUILDINGS.refinery)}, and harvest nearby Starfire crystals.`,
      benefit: 'Delivering the hulk awards a huge Alloy jackpot and a 60s +10% Blueprint weapon damage boost.',
      x: h.x,
      y: groundY(sim, h.x, h.z, h.y),
      z: h.z,
      worldRadius: 5.5,
    };
  }

  if (kind === 'scrap_field') {
    const sf = (sim.scrapFields || []).find((item) => item && item.id === id);
    if (!sf || (sf.amount ?? 0) <= 0) return null;
    const maxAmt = Math.max(1, sf.maxAmount || sf.amount || 1400);
    const ratio = clamp((sf.amount ?? 0) / maxAmt, 0, 1);
    const title = sf.isWreckagePile
      ? `BATTLEFIELD WRECKAGE #${sf.id}`
      : sf.isStarter
        ? `STARTER SCRAP DEPOSIT #${sf.id}`
        : `CONTESTED SALVAGE YARD #${sf.id}`;
    return {
      kind,
      id: sf.id,
      title,
      subtitle: `${Math.round(sf.amount ?? 0)} / ${Math.round(maxAmt)} ALLOY REMAINING`,
      ringBadge: 'AMBER SCRAP FIELD · SALVAGER TARGET',
      accentColor: '#f5a623',
      emblemKey: 'salvage_relay',
      barLabel: 'ALLOY',
      barRatio: ratio,
      barText: `${Math.round(sf.amount ?? 0)} / ${Math.round(maxAmt)} ALY`,
      barClass: 'cargo-fill',
      badges: [
        sf.isWreckagePile ? 'WRECK SALVAGE' : sf.isStarter ? 'BASE DEPOSIT' : 'CONTESTED YARD',
        'FINITE ALLOY',
        '4.0 ALY/s',
      ],
      howToUse: `Build a ${kitName(BUILDINGS.extractor)} (spawns 1 free ${kitName(UNITS.salvager)}) or train more at the ${kitName(BUILDINGS.factory)} and right-click this scrap field.`,
      benefit: `Each ${kitName(UNITS.salvager)} hauls up to 32 Alloy per trip back to your nearest ${kitName(BUILDINGS.extractor)} (or ${kitName(BUILDINGS.yard)} fallback).`,
      x: sf.x,
      y: groundY(sim, sf.x, sf.z, sf.y),
      z: sf.z,
      worldRadius: 4.5,
    };
  }

  const kindStr = kind as string;
  const mapGeo = (sim.map || {}) as {
    tunnels?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      x1?: number;
      z1?: number;
      tx?: number;
      tz?: number;
      name?: string;
      kind?: string;
    }>;
    edgePortals?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      tx?: number;
      tz?: number;
      edge?: string;
      name?: string;
    }>;
    vignettes?: Array<{
      id?: number | string;
      x?: number;
      y?: number;
      z?: number;
      cx?: number;
      cz?: number;
      tx?: number;
      tz?: number;
      kind?: string;
      name?: string;
      label?: string;
      description?: string;
    }>;
  };

  if (kindStr === 'tunnel') {
    const tunnels = Array.isArray(mapGeo.tunnels) ? mapGeo.tunnels : [];
    const idx = typeof id === 'number' && id >= 2000 ? id - 2000 : -1;
    const tn = tunnels.find((item) => item && item.id === id) || (idx >= 0 ? tunnels[idx] : undefined) || null;
    if (!tn) return null;
    const tx = typeof tn.x === 'number' ? tn.x : typeof tn.x1 === 'number' ? tn.x1 : ((tn.tx ?? 0) + 0.5) * TILE_SIZE;
    const tz = typeof tn.z === 'number' ? tn.z : typeof tn.z1 === 'number' ? tn.z1 : ((tn.tz ?? 0) + 0.5) * TILE_SIZE;
    return {
      kind: 'tunnel',
      id,
      title: String(tn.name || 'SUB-ARTERIAL TUNNEL PORTAL').toUpperCase(),
      subtitle: 'UNDERGROUND TRANSIT CORRIDOR · REINFORCED',
      ringBadge: 'AMBER CORRIDOR NODE',
      accentColor: '#f5b93b',
      emblemKey: 'bridge',
      barLabel: 'CORRIDOR',
      barRatio: 1,
      barText: 'PORTAL ACTIVE',
      barClass: 'cargo-fill',
      badges: ['SUBTERRANEAN LANE', 'FLANK ROUTE'],
      howToUse: 'Use tunnel portal approaches as fortified staging lanes or ambush chokepoints near districts.',
      benefit: 'Marks a reinforced sub-surface highway portal linking contested city quadrants.',
      x: tx,
      y: groundY(sim, tx, tz, tn.y),
      z: tz,
      worldRadius: 6.0,
    };
  }

  if (kindStr === 'edge_portal') {
    const portals = Array.isArray(mapGeo.edgePortals) ? mapGeo.edgePortals : [];
    const idx = typeof id === 'number' && id >= 3000 ? id - 3000 : -1;
    const ep = portals.find((item) => item && item.id === id) || (idx >= 0 ? portals[idx] : undefined) || null;
    if (!ep) return null;
    const ex = typeof ep.x === 'number' ? ep.x : ((ep.tx ?? 0) + 0.5) * TILE_SIZE;
    const ez = typeof ep.z === 'number' ? ep.z : ((ep.tz ?? 0) + 0.5) * TILE_SIZE;
    const edgeTag = ep.edge ? `${String(ep.edge).toUpperCase()} PERIMETER` : 'SECTOR PERIMETER';
    return {
      kind: 'edge_portal',
      id,
      title: String(ep.name || 'SECTOR EDGE BLAST PORTAL').toUpperCase(),
      subtitle: `${edgeTag} · BULKHEAD GATEWAY`,
      ringBadge: 'VIOLET PERIMETER SEAL',
      accentColor: '#c842ff',
      emblemKey: 'garrison',
      barLabel: 'SEAL',
      barRatio: 1,
      barText: 'PERIMETER LOCKED',
      barClass: 'cargo-fill',
      badges: ['BLAST GATEWAY', edgeTag],
      howToUse:
        'Anchor perimeter defense turrets and radar pylons around edge blast portals to guard flank approaches.',
      benefit: 'Heavy armored bulkhead gateway marking a strategic sector boundary entry corridor.',
      x: ex,
      y: groundY(sim, ex, ez, ep.y),
      z: ez,
      worldRadius: 6.5,
    };
  }

  if (kindStr === 'waystation') {
    const waystations = sim.worldMechanics?.maglev?.waystations || [];
    const ws =
      waystations.find((item, idx) => item && (item.id === id || (typeof item.id !== 'number' && idx + 1 === id))) ||
      null;
    if (!ws) return null;
    const memWs = getRememberedWaystation(sim, ws, localTeam, false);
    const owner = memWs.owner;
    const ownerLabel = getTeamLabel(sim, owner, localTeam);
    const prog = owner >= 0 ? 1 : Math.max(0, Math.min(1, memWs.captureProgress));
    const accent = getTeamAccent(sim, owner, localTeam, '#ffd166');
    return {
      kind: 'waystation',
      id: ws.id ?? id,
      title: `MAGLEV WAYSTATION #${ws.id ?? id}`,
      subtitle: owner < 0 ? 'FREIGHT PLATFORM · CAPTURABLE' : `FREIGHT PLATFORM · ${ownerLabel}`,
      ringBadge: owner < 0 ? 'MAGLEV NETWORK · TRANSFER' : `CONTROLLED · ${ownerLabel}`,
      accentColor: accent,
      emblemKey: 'tech_landmark',
      barLabel: owner >= 0 ? 'ONLINE' : 'CAPTURE',
      barRatio: prog,
      barText: owner >= 0 ? 'DOCK ACTIVE' : `${Math.round(prog * 100)}%`,
      barClass: 'cargo-fill',
      badges: ['MAGLEV TRANSFER', ownerLabel],
      howToUse: 'Park ground units inside the 5u platform ring to claim freight train cargo drops.',
      benefit: 'Periodically receives automated Alloy & Vitrix freight drops from the armored Maglev train.',
      x: ws.x,
      y: groundY(sim, ws.x, ws.z, ws.y),
      z: ws.z,
      worldRadius: 5.5,
    };
  }

  if (kindStr === 'choke') {
    const chokes = sim.worldMechanics?.collapsibleChokes || [];
    const ch =
      chokes.find((item, idx) => item && (item.id === id || (typeof item.id !== 'number' && idx + 1 === id))) || null;
    if (!ch || (sim.mutators?.sceneRules === false && isNewSceneRuleItem('choke', ch))) return null;
    const memCh = getRememberedChoke(sim, ch, localTeam, false);
    if (memCh.state === 'cleared') return null;
    const isTunnel = ch.kind === 'tunnel';
    const collapsed = memCh.state === 'collapsed';
    const curHp = collapsed ? (ch.debrisHp ?? 0) : memCh.hp;
    const maxHp = collapsed ? (ch.debrisMaxHp ?? 350) : (ch.maxHp ?? 240);
    const ratio = maxHp > 0 ? Math.max(0, Math.min(1, curHp / maxHp)) : 1;
    const clearSecs = Math.round(ch.clearTime ?? 45);
    return {
      kind: 'choke',
      id: ch.id ?? id,
      title: isTunnel ? `COLLAPSIBLE TUNNEL #${ch.id ?? id}` : `AVENUE GANTRY CHOKE #${ch.id ?? id}`,
      subtitle: collapsed
        ? isTunnel
          ? 'COLLAPSED TUNNEL RUBBLE · IMPASSABLE'
          : 'COLLAPSED BARRICADE · IMPASSABLE'
        : isTunnel
          ? 'COLLAPSIBLE CLIFF TUNNEL PORTAL'
          : 'DESTRUCTIBLE OVERPASS GANTRY',
      ringBadge: collapsed ? 'RUBBLE SEAL' : isTunnel ? 'COLLAPSIBLE PORTAL' : 'TACTICAL CHOKE',
      accentColor: collapsed ? '#ff4757' : '#ffaa33',
      emblemKey: 'bridge',
      barLabel: collapsed ? 'DEBRIS HP' : isTunnel ? 'PORTAL HP' : 'GANTRY HP',
      barRatio: ratio,
      barText: `${Math.round(curHp)}/${Math.round(maxHp)}`,
      barClass: 'hp-fill',
      badges: [isTunnel ? 'COLLAPSIBLE PORTAL' : 'CHOKEPOINT', `${clearSecs}s CLEAR`, collapsed ? 'BLOCKED' : 'OPEN'],
      howToUse: collapsed
        ? `Focus fire on the rubble heap or wait ${clearSecs}s for auto-clearance to reopen the corridor.`
        : isTunnel
          ? `Force-attack or destroy the tunnel portal brace to collapse it into a ${clearSecs}s rubble blockade.`
          : `Destroy the overhead gantry span to seal off the avenue with a ${clearSecs}s rubble barricade.`,
      benefit: `Lets defenders dynamically seal key highway or cliff-tunnel chokepoints for ${clearSecs}s during pushes.`,
      x: ch.x,
      y: groundY(sim, ch.x, ch.z, ch.y),
      z: ch.z,
      worldRadius: 5.0,
    };
  }

  if (kindStr === 'vignette') {
    const vignettes = Array.isArray(mapGeo.vignettes) ? mapGeo.vignettes : [];
    const idx = typeof id === 'number' && id >= 4000 ? id - 4000 : -1;
    const vg = vignettes.find((item) => item && item.id === id) || (idx >= 0 ? vignettes[idx] : undefined) || null;
    if (!vg) return null;
    const vx = typeof vg.x === 'number' ? vg.x : typeof vg.cx === 'number' ? vg.cx : ((vg.tx ?? 0) + 0.5) * TILE_SIZE;
    const vz = typeof vg.z === 'number' ? vg.z : typeof vg.cz === 'number' ? vg.cz : ((vg.tz ?? 0) + 0.5) * TILE_SIZE;
    const label = String(vg.label || vg.name || vg.kind || 'URBAN SECTOR VIGNETTE').toUpperCase();
    return {
      kind: 'vignette',
      id,
      title: label,
      subtitle: vg.description ? String(vg.description).toUpperCase() : 'CIVIC INFRASTRUCTURE LANDMARK',
      ringBadge: 'SECTOR DIORAMA · LANDMARK',
      accentColor: '#3ce8ff',
      emblemKey: 'tech_landmark',
      barLabel: 'STATUS',
      barRatio: 1,
      barText: 'CIVIC GRID ONLINE',
      barClass: 'hp-fill',
      badges: ['CITY LANDMARK', String(vg.kind || 'URBAN').toUpperCase()],
      howToUse: 'Use civic plaza geometry for line-of-sight breaks, infantry staging, and urban flank maneuvers.',
      benefit: 'Dense megacity landmark anchoring local street blocks and tactical cover lanes.',
      x: vx,
      y: groundY(sim, vx, vz, vg.y),
      z: vz,
      worldRadius: 5.5,
    };
  }

  return null;
}
