import { TILE_SIZE } from '../../engine/math.js';
import { BUILDINGS, FACTION_ORDER, FACTIONS, RESEARCH, UNITS } from '../../game/config.js';
import { CRYSTAL_STARFIRE, CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC, getCrystalMaxAmount } from '../../game/crystalSim.js';
import { FOG_VISIBLE } from '../../game/fogOfWar.js';
import { BIOME, generateMap, type ProceduralMapOptions } from '../../game/mapGen.js';
import { EXPANSION_PROP_SPECS, PROP_SPECS } from '../../game/sim/propsAndCraters.js';
import { Simulation, type SimProp } from '../../game/simulation.js';

export const crystals: Record<string, number> = {
  Viridian: CRYSTAL_VIRIDIAN,
  Voltaic: CRYSTAL_VOLTAIC,
  Starfire: CRYSTAL_STARFIRE,
};

export type Brush = { kind: 'unit' | 'building' | 'prop' | 'resource' | 'base'; type: string };
export type Footprint = { tx: number; tz: number; w: number; h: number };

export function footprint(brush: Brush, x: number, z: number): Footprint {
  const building = brush.kind === 'base' ? BUILDINGS.yard : brush.kind === 'building' ? BUILDINGS[brush.type] : null;
  const prop = brush.kind === 'prop' ? (PROP_SPECS[brush.type] ?? EXPANSION_PROP_SPECS[brush.type]) : null;
  const size = Math.max(1, Math.round(prop?.footprint ?? 1));
  const w = building?.w ?? size;
  const h = building?.h ?? size;
  return { tx: Math.round(x / TILE_SIZE - w / 2), tz: Math.round(z / TILE_SIZE - h / 2), w, h };
}

// This subclass is instantiated only by the standalone local editor. No match flags,
// network commands or changes to the normal simulation prototype are needed.
export class SandboxWorld extends Simulation {
  constructor(mapId: string, seed?: number, options?: ProceduralMapOptions) {
    const map = generateMap(mapId, seed, options);
    // The match constructor caps team slots at the number of spawn pads. Reuse
    // pads during setup only, leaving the generated terrain and spawn list intact.
    const spawns = map.spawns;
    if (spawns.length < FACTION_ORDER.length) map.spawns = FACTION_ORDER.map((_, i) => spawns[i % spawns.length]);
    super(map, {
      mapId,
      enableAI: false,
      slots: FACTION_ORDER.map((faction) => ({ faction, name: FACTIONS[faction].name, isHuman: true })),
      dayNightEnabled: false,
      weatherEnabled: false,
      mutators: { disasters: 'off', sacredVictory: false, relicVictory: false, diplomacy: false },
    });
    map.spawns = spawns;
    for (const team of this.teams) {
      for (const id of Object.keys(RESEARCH)) team.research.add(id);
    }
    this.recalculateEconomy();
    for (const fog of this.teamFogs) {
      fog.grid.fill(FOG_VISIBLE);
      fog.syncTexData();
      fog.version++;
    }
  }

  override _initStartingForces() {}
  override _updateFog() {}
  override updateTeamFog(team = 0) {
    return this.getTeamFog(team);
  }

  override _checkVictory() {
    // A wonder can finish during the strategy update, before the normal victory check.
    this.gameOver = false;
    this.winner = null;
    this.victoryReason = null;
    this.winningTeam = -1;
    this.winningAlliance = -1;
  }

  override getEffectiveCost() {
    return 0;
  }

  override recalculateEconomy() {
    super.recalculateEconomy();
    for (const team of this.teams) {
      team.credits = team.storageCap = 1_000_000;
      team.alloy = team.alloyStorageCap = 1_000_000;
      team.powerProduced = Math.max(team.powerConsumed, team.powerProduced);
      team.powerFactor = 1;
      team.lowPower = false;
    }
  }

  control(team: number) {
    if (!this.teams[team]) return;
    this.playerTeam = this.localTeam = team;
    this.fog = this.teamFogs[team];
    this._rebuildInfluenceField();
  }

  canStamp(brush: Brush, { tx, tz, w, h }: Footprint) {
    if (!this.map.inBounds(tx, tz) || !this.map.inBounds(tx + w - 1, tz + h - 1)) return false;
    if (brush.kind === 'unit') return Boolean(UNITS[brush.type]);
    if (brush.kind === 'resource') {
      if (!this.pathfinder.isTileWalkable(tx, tz) || this.crystalObstructGrid?.[tz * this.map.size + tx]) return false;
    }
    return !this.buildings.some((b) => b.tx < tx + w && b.tx + b.w > tx && b.tz < tz + h && b.tz + b.h > tz);
  }

  stamp(brush: Brush, wx: number, wz: number, yaw = 0) {
    const area = footprint(brush, wx, wz);
    if (!this.canStamp(brush, area)) return false;
    const { tx, tz, w, h } = area;
    const { kind, type } = brush;
    const team = this.localTeam;
    const x = (tx + w / 2) * TILE_SIZE;
    const z = (tz + h / 2) * TILE_SIZE;
    if (kind === 'unit') return !!this.spawnUnit(team, type, wx, wz, yaw);
    if (kind === 'prop') {
      // Generated IDs occupy the low 52 bits. Allocate from the other end
      // so multiple props can be placed at the same anchor tile.
      const props = (this.map.props ??= []);
      const prop = {
        id: Number.MAX_SAFE_INTEGER - props.length,
        type,
        x,
        z,
        y: this.map.getHeightAtWorld(x, z),
        yaw,
        scale: 1,
      } as SimProp;
      props.push(prop);
      this._registerMapProps([prop]);
      return true;
    }
    if (kind === 'resource') {
      if (type === 'Scrap') return !!this._dropWreckageScrap(x, z, 500);
      const variant = crystals[type];
      if (!variant) return false;
      const cs = this.crystalSim;
      const i = tz * this.map.size + tx;
      cs.amount[i] = getCrystalMaxAmount(variant);
      cs.variant[i] = cs.rootVariant[i] = variant;
      cs.amountFrac[i] = 0;
      cs.loose[i] = this.map.biomes[i] === BIOME.CONCRETE || this.map.biomes[i] === BIOME.ASPHALT ? 1 : 0;
      cs.growthScale[i] = cs.roots[i] = 1;
      cs.rebuildRenderData();
      return cs.amount[i] > 0;
    }
    const building = this.placeBuilding(team, kind === 'base' ? 'yard' : type, tx, tz, {
      free: true,
      instant: true,
      ignoreInfluence: true,
      yardTier: 4,
    });
    if (!building) return false;
    this._rebuildCrystalObstructGrid();
    if (kind === 'base') {
      for (const [i, unit] of ['droid', 'tank', 'engineer'].entries()) {
        this.spawnUnit(team, unit, x + (i - 1) * 3, z + (h / 2 + 1) * TILE_SIZE, yaw);
      }
    }
    return true;
  }

  erase(x: number, z: number, entityId?: number) {
    const entity = entityId === undefined ? null : (this.unitById.get(entityId) ?? this.buildingById.get(entityId));
    if (entity) {
      // Remove quietly, without a death blast damaging nearby edits.
      entity.hp = 0;
      entity._deadHandled = true;
      this._cleanupDead();
      this._rebuildUnitSpatialGrid();
      this._rebuildInfluenceField();
      return true;
    }
    if (!this.map.inBounds(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))) return false;
    const { tx, tz } = this.map.worldToTile(x, z);
    const props = this.map.props ?? [];
    const prop =
      props.findLast((p) => p.state !== 'destroyed' && Math.hypot(p.x - x, p.z - z) < TILE_SIZE * 0.75) ??
      this.pickDestructibleProp(x, z, 1);
    if (prop) {
      prop.state = 'destroyed';
      prop.scale = prop.hp = 0;
      prop.blocksPath = false;
      this._unlockDemolishedTiles(prop.blockedTiles);
      this.pathfinder.updatePropObstacles(this.destructibleProps);
      this.propsVersion++;
      this._rebuildCrystalObstructGrid();
      return true;
    }
    if (this.clearCrystalsInArea(tx, tz, 1, 1)) return true;
    const pile = this.scrapFields.find((p) => Math.hypot(p.x - x, p.z - z) < 2 && p.hulkPieceId == null);
    if (!pile) return false;
    this.scrapFields.splice(this.scrapFields.indexOf(pile), 1);
    this.scrapFieldById.delete(pile.id);
    return true;
  }
}
