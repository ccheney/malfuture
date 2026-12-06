/**
 * Monolith Siege — Zero-DOM Asymmetric Fortress Holdout Director
 *
 * Manages:
 *  - Deterministic SeededRNG state machine
 *  - Orbital Relief Siege Clock (15m / 20m / 25m countdown to Defender relief victory)
 *  - Citadel Integrity telemetry (Outer Bailey vs. Inner Keep breach phase & HP)
 *  - Tick-0 Pre-Built Citadel Bootstrapper (T2/T3 Yard, Power, Refinery, Smelter,
 *    Repair Depot, Droid Bay, T2 Bastion Walls, Gates, Wall Turrets, Flak Bunkers,
 *    and Garrisoned Strongpoints) strictly respecting hasExitApron & pathfinder grids
 *  - Dual Economy Clock (capped internal Defender deposits vs. rich outer Attacker deposits)
 *  - Save/Restore & Host-Authoritative NetSync (_netVer)
 */

import { MAP_SIZE, SeededRNG, TILE_SIZE, clamp } from '../engine/math.js';
import {
  BUILDINGS,
  CRYSTAL_CONFIG,
  GARRISON_TYPES,
  MONOLITH_SIEGE_CONFIG,
  normalizeMonolithSiegeConfig,
} from './config.js';
import type { SimBuildingState, Simulation } from './simulation.js';
import type {
  CitadelBreachPhase,
  CitadelIntegrityTelemetry,
  MonolithSiegeConfig,
  MonolithSiegeDurationSec,
  MonolithSiegeState,
} from './types.js';

interface IntegrityBaselineEntry {
  id: number;
  maxHp: number;
}

interface CitadelBlueprintStructureHint {
  type: string;
  tx?: number;
  tz?: number;
  dx?: number;
  dz?: number;
}

interface CitadelBlueprintHint {
  centerTx?: number;
  centerTz?: number;
  radius?: number;
  structures?: CitadelBlueprintStructureHint[];
}

type PerimeterSide = 'north' | 'south' | 'west' | 'east';

export class MonolithSiegeSystem {
  sim: Simulation;
  rng: SeededRNG;
  active: boolean;
  config: MonolithSiegeConfig;
  siegeDurationSec: MonolithSiegeDurationSec;
  clockRemainingSec: number;
  elapsedSec: number;
  reliefArrived: boolean;
  defenderTeams: number[];
  attackerTeams: number[];
  citadelCenter: { tx: number; tz: number; x: number; z: number } | null;
  outerBaileyBaseline: IntegrityBaselineEntry[];
  innerKeepBaseline: IntegrityBaselineEntry[];
  garrisonIds: Array<number | string>;
  firstOuterBreachAtSec: number | null;
  firstInnerBreachAtSec: number | null;
  bootstrapped: boolean;
  _netVer: number;
  private _lastNetClockStep: number;
  private _lastNetHpSum: number;

  constructor(sim: Simulation, options: { skipBootstrap?: boolean } = {}) {
    this.sim = sim;
    this.rng = new SeededRNG(((sim.seed || 1337) ^ 0x51e9e195) >>> 0);
    this.active = sim.gameMode === 'monolith_siege';
    this.config = normalizeMonolithSiegeConfig(sim.monolithSiegeConfig);
    this.siegeDurationSec = this.config.siegeDurationSec;
    this.clockRemainingSec = this.config.siegeDurationSec;
    this.elapsedSec = 0;
    this.reliefArrived = false;
    this.defenderTeams = [];
    this.attackerTeams = [];
    this.citadelCenter = null;
    this.outerBaileyBaseline = [];
    this.innerKeepBaseline = [];
    this.garrisonIds = [];
    this.firstOuterBreachAtSec = null;
    this.firstInnerBreachAtSec = null;
    this.bootstrapped = false;
    this._netVer = 1;
    this._lastNetClockStep = -1;
    this._lastNetHpSum = -1;

    this._syncTeamRoleLists();
    if (this.active && !options.skipBootstrap) {
      this.bootstrapCitadel();
    }
  }

  markNetDirty(): void {
    this._netVer++;
  }

  isReliefArrived(): boolean {
    return this.active && (this.reliefArrived || this.clockRemainingSec <= 0);
  }

  private _syncTeamRoleLists(): void {
    const defenders: number[] = [];
    const attackers: number[] = [];
    const teams = this.sim.teams || [];
    for (let i = 0; i < teams.length; i++) {
      const ts = teams[i];
      if (!ts || ts.isWaveDirector) continue;
      if (ts.siegeRole === 'defender') defenders.push(i);
      else if (ts.siegeRole === 'attacker') attackers.push(i);
    }
    if (defenders.length === 0 && teams.length > 0) defenders.push(0);
    if (attackers.length === 0 && teams.length > 1) {
      for (let i = 0; i < teams.length; i++) {
        if (!defenders.includes(i) && !teams[i]?.isWaveDirector) attackers.push(i);
      }
    }
    this.defenderTeams = defenders;
    this.attackerTeams = attackers;
  }

  private _recordInnerKeepBuilding(b: SimBuildingState | null | undefined): void {
    if (!b || b.hp <= 0) return;
    if (this.innerKeepBaseline.some((entry) => entry.id === b.id)) return;
    this.innerKeepBaseline.push({ id: b.id, maxHp: Math.max(1, b.maxHp || 1) });
  }

  private _recordOuterBaileyBuilding(b: SimBuildingState | null | undefined): void {
    if (!b || b.hp <= 0) return;
    if (this.outerBaileyBaseline.some((entry) => entry.id === b.id)) return;
    this.outerBaileyBaseline.push({ id: b.id, maxHp: Math.max(1, b.maxHp || 1) });
  }

  private _isExitApronClear(team: number, type: string, tx: number, tz: number): boolean {
    if (!this.sim.hasExitApron(type)) return true;
    const apron = this.sim.getBuildingExitApron(type, tx, tz);
    if (apron.length === 0) return false;
    const alliance = this.sim._getAlliance(team);
    let walkableCount = 0;
    for (let i = 0; i < apron.length; i++) {
      const { tx: ax, tz: az } = apron[i];
      if (this.sim.pathfinder.isTileWalkable(ax, az, { teamAlliance: alliance, teamId: team })) {
        walkableCount++;
      }
      // Also require at least 1 walkable step south of the exit apron so harvesters/units don't exit into a dead end
      if (
        this.sim.map.inBounds(ax, az + 1) &&
        this.sim.pathfinder.isTileWalkable(ax, az + 1, { teamAlliance: alliance, teamId: team })
      ) {
        walkableCount++;
      }
    }
    return walkableCount >= 2;
  }

  private _tryPlaceCitadelStructure(
    team: number,
    type: string,
    tx: number,
    tz: number,
    allowOutsideInfluence = false
  ): SimBuildingState | null {
    const fail = this.sim.getPlacementFailureReason(team, type, tx, tz, { ignoreInfluence: allowOutsideInfluence });
    if (fail !== null) return null;
    if (!this._isExitApronClear(team, type, tx, tz)) return null;
    // Place with ignoreInfluence=false whenever already in range; if allowOutsideInfluence was needed, we already
    // verified getPlacementFailureReason(ignoreInfluence=true) === null above (preserving apron & obstacle checks).
    const inNormalInfluence =
      this.sim.getPlacementFailureReason(team, type, tx, tz, { ignoreInfluence: false }) === null;
    return this.sim.placeBuilding(team, type, tx, tz, {
      free: true,
      instant: true,
      ignoreInfluence: !inNormalInfluence,
    });
  }

  private _placeCitadelInnerBuilding(
    team: number,
    type: string,
    anchorTx: number,
    anchorTz: number,
    preferredOffsets: Array<[number, number]>,
    minRadius = 4,
    maxRadius = 16
  ): SimBuildingState | null {
    const def = BUILDINGS[type];
    if (!def) return null;
    for (let i = 0; i < preferredOffsets.length; i++) {
      const candTx = clamp(preferredOffsets[i][0], 2, MAP_SIZE - def.w - 2);
      const candTz = clamp(preferredOffsets[i][1], 2, MAP_SIZE - def.h - 2);
      const placed = this._tryPlaceCitadelStructure(team, type, candTx, candTz, false);
      if (placed) return placed;
    }

    for (let r = minRadius; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const candTx = clamp(anchorTx + dx, 2, MAP_SIZE - def.w - 2);
          const candTz = clamp(anchorTz + dz, 2, MAP_SIZE - def.h - 2);
          const placed = this._tryPlaceCitadelStructure(team, type, candTx, candTz, false);
          if (placed) return placed;
        }
      }
    }

    for (let r = minRadius; r <= maxRadius + 4; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const candTx = clamp(anchorTx + dx, 2, MAP_SIZE - def.w - 2);
          const candTz = clamp(anchorTz + dz, 2, MAP_SIZE - def.h - 2);
          const placed = this._tryPlaceCitadelStructure(team, type, candTx, candTz, true);
          if (placed) return placed;
        }
      }
    }
    return null;
  }

  private _applyDualEconomy(): void {
    const resCfg = MONOLITH_SIEGE_CONFIG.defenderResources[this.config.defenderResources];
    const dual = MONOLITH_SIEGE_CONFIG.dualEconomy;

    for (let i = 0; i < this.defenderTeams.length; i++) {
      const ts = this.sim.teams[this.defenderTeams[i]];
      if (!ts) continue;
      ts.credits = Math.max(ts.credits, resCfg.defenderCredits);
      ts.baseStorage = Math.max(ts.baseStorage, resCfg.defenderCredits);
      ts.alloy = Math.max(ts.alloy, resCfg.defenderAlloy);
      ts.research.add('upg_wall_t2');
    }
    for (let i = 0; i < this.attackerTeams.length; i++) {
      const ts = this.sim.teams[this.attackerTeams[i]];
      if (!ts) continue;
      ts.credits = resCfg.attackerCredits;
      ts.alloy = resCfg.attackerAlloy;
    }

    const defSpawns: Array<{ tx: number; tz: number }> = [];
    const atkSpawns: Array<{ tx: number; tz: number }> = [];
    for (let i = 0; i < this.defenderTeams.length; i++) {
      const t = this.defenderTeams[i];
      const yard = this.sim.buildings.find((b) => b && b.team === t && b.type === 'yard' && b.hp > 0);
      if (yard) {
        defSpawns.push({ tx: yard.tx + Math.floor(yard.w / 2), tz: yard.tz + Math.floor(yard.h / 2) });
      }
    }
    if (defSpawns.length === 0 && this.citadelCenter) {
      defSpawns.push({ tx: this.citadelCenter.tx, tz: this.citadelCenter.tz });
    }
    for (let i = 0; i < this.attackerTeams.length; i++) {
      const t = this.attackerTeams[i];
      const yard = this.sim.buildings.find((b) => b && b.team === t && b.type === 'yard' && b.hp > 0);
      if (yard) {
        atkSpawns.push({ tx: yard.tx + Math.floor(yard.w / 2), tz: yard.tz + Math.floor(yard.h / 2) });
      }
    }

    const isNearAny = (tx: number, tz: number, list: Array<{ tx: number; tz: number }>, radius: number): boolean => {
      const r2 = radius * radius;
      for (let i = 0; i < list.length; i++) {
        const dx = tx - list[i].tx;
        const dz = tz - list[i].tz;
        if (dx * dx + dz * dz <= r2) return true;
      }
      return false;
    };

    const cs = this.sim.crystalSim;
    if (cs?.amount && defSpawns.length > 0) {
      let crystalsChanged = false;
      for (let idx = 0; idx < cs.amount.length; idx++) {
        const amt = cs.amount[idx];
        if (amt <= 0) continue;
        const tx = idx % MAP_SIZE;
        const tz = (idx - tx) / MAP_SIZE;
        if (isNearAny(tx, tz, defSpawns, dual.internalDepositRadiusTiles)) {
          const capped = clamp(
            Math.round(amt * resCfg.internalCrystalCapFrac),
            dual.minCappedCrystalTileAmount,
            dual.maxCappedCrystalTileAmount
          );
          if (amt > capped) {
            cs.amount[idx] = capped;
            crystalsChanged = true;
          }
        } else if (isNearAny(tx, tz, atkSpawns, dual.attackerDepositRadiusTiles)) {
          const boosted = clamp(Math.round(amt * resCfg.outerCrystalBoostMult), amt, CRYSTAL_CONFIG.maxAmount);
          if (boosted !== amt) {
            cs.amount[idx] = boosted;
            crystalsChanged = true;
          }
        }
      }
      if (crystalsChanged) {
        cs._dirty = true;
        cs.rebuildRenderData();
      }
    }

    const scrapFields = this.sim.scrapFields || [];
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (!sf) continue;
      const stx = sf.tx ?? Math.floor((sf.x || 0) / TILE_SIZE);
      const stz = sf.tz ?? Math.floor((sf.z || 0) / TILE_SIZE);
      if (isNearAny(stx, stz, defSpawns, dual.internalDepositRadiusTiles)) {
        const baseMax = sf.maxAmount || sf.amount || 1400;
        const capped = clamp(
          Math.round(baseMax * resCfg.internalScrapCapFrac),
          dual.minCappedScrapAmount,
          dual.maxCappedScrapAmount
        );
        sf.maxAmount = Math.min(baseMax, capped);
        sf.amount = Math.min(sf.amount || sf.maxAmount, sf.maxAmount);
      } else if (isNearAny(stx, stz, atkSpawns, dual.attackerDepositRadiusTiles)) {
        const baseMax = sf.maxAmount || sf.amount || 1400;
        sf.maxAmount = Math.round(baseMax * resCfg.outerScrapBoostMult);
        sf.amount = Math.round((sf.amount || baseMax) * resCfg.outerScrapBoostMult);
      }
    }
  }

  private _chooseGateSides(
    defTeam: number,
    minTx: number,
    maxTx: number,
    minTz: number,
    maxTz: number,
    gateCount: number
  ): PerimeterSide[] {
    const cx = (minTx + maxTx) * 0.5;
    const cz = (minTz + maxTz) * 0.5;

    // Aim primary gates toward map center, attacker spawns, and nearest crystals/scrap so harvesters/units flow cleanly.
    const targets: Array<{ tx: number; tz: number; weight: number }> = [
      { tx: MAP_SIZE * 0.5, tz: MAP_SIZE * 0.5, weight: 1.0 },
    ];
    for (let i = 0; i < this.attackerTeams.length; i++) {
      const ay = this.sim.buildings.find((b) => b && b.team === this.attackerTeams[i] && b.type === 'yard' && b.hp > 0);
      if (ay) targets.push({ tx: ay.tx, tz: ay.tz, weight: 1.2 });
    }
    const scrap = this.sim.scrapFields || [];
    let nearestScrap: { tx: number; tz: number } | null = null;
    let nearestScrapD = Infinity;
    for (let i = 0; i < scrap.length; i++) {
      const sf = scrap[i];
      const stx = sf.tx ?? Math.floor((sf.x || 0) / TILE_SIZE);
      const stz = sf.tz ?? Math.floor((sf.z || 0) / TILE_SIZE);
      const d = Math.hypot(stx - cx, stz - cz);
      if (d < nearestScrapD) {
        nearestScrapD = d;
        nearestScrap = { tx: stx, tz: stz };
      }
    }
    if (nearestScrap) targets.push({ tx: nearestScrap.tx, tz: nearestScrap.tz, weight: 1.35 });

    const sideAnchors: Array<{ side: PerimeterSide; tx: number; tz: number; nx: number; nz: number }> = [
      { side: 'north', tx: Math.round(cx), tz: minTz, nx: 0, nz: -1 },
      { side: 'south', tx: Math.round(cx), tz: maxTz, nx: 0, nz: 1 },
      { side: 'west', tx: minTx, tz: Math.round(cz), nx: -1, nz: 0 },
      { side: 'east', tx: maxTx, tz: Math.round(cz), nx: 1, nz: 0 },
    ];

    const alliance = this.sim._getAlliance(defTeam);
    const scored = sideAnchors.map((sa) => {
      let score = 0;
      for (let i = 0; i < targets.length; i++) {
        const dx = targets[i].tx - cx;
        const dz = targets[i].tz - cz;
        const len = Math.hypot(dx, dz) || 1;
        score += ((dx / len) * sa.nx + (dz / len) * sa.nz) * targets[i].weight;
      }
      // Bonus if tiles along this side have walkable terrain
      let walkableTiles = 0;
      const isHoriz = sa.side === 'north' || sa.side === 'south';
      for (let off = -4; off <= 4; off++) {
        const tx = isHoriz ? clamp(sa.tx + off, 2, MAP_SIZE - 3) : sa.tx;
        const tz = isHoriz ? sa.tz : clamp(sa.tz + off, 2, MAP_SIZE - 3);
        if (this.sim.pathfinder.isTileWalkable(tx, tz, { teamAlliance: alliance, teamId: defTeam })) {
          walkableTiles++;
        }
      }
      if (walkableTiles < 2) score -= 100;
      return { side: sa.side, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, clamp(gateCount, 2, 4)).map((s) => s.side);
  }

  private _stampPerimeterRing(
    defTeam: number,
    minTx: number,
    maxTx: number,
    minTz: number,
    maxTz: number,
    tierCfg: (typeof MONOLITH_SIEGE_CONFIG.citadelTiers)['standard']
  ): Array<{ tx: number; tz: number; nx: number; nz: number }> {
    const alliance = this.sim._getAlliance(defTeam);
    const gateSides = this._chooseGateSides(defTeam, minTx, maxTx, minTz, maxTz, tierCfg.gateCount);
    const gateCoords: Array<{ tx: number; tz: number; nx: number; nz: number }> = [];
    const occupiedRingKeys = new Set<string>();
    const keyOf = (tx: number, tz: number) => `${tx},${tz}`;

    const placeGatePair = (side: PerimeterSide): void => {
      const isHoriz = side === 'north' || side === 'south';
      const nx = side === 'west' ? -1 : side === 'east' ? 1 : 0;
      const nz = side === 'north' ? -1 : side === 'south' ? 1 : 0;
      const mid = isHoriz ? Math.floor((minTx + maxTx) * 0.5) : Math.floor((minTz + maxTz) * 0.5);
      const spanMin = isHoriz ? minTx + 3 : minTz + 3;
      const spanMax = isHoriz ? maxTx - 4 : maxTz - 4;
      for (let off = 0; off <= Math.max(4, spanMax - spanMin); off++) {
        for (const sign of off === 0 ? [0] : [1, -1]) {
          const c = clamp(mid + sign * off, spanMin, spanMax);
          const t1x = isHoriz ? c : side === 'west' ? minTx : maxTx;
          const t1z = isHoriz ? (side === 'north' ? minTz : maxTz) : c;
          const t2x = isHoriz ? c + 1 : t1x;
          const t2z = isHoriz ? t1z : c + 1;
          const ok1 =
            this.sim.getPlacementFailureReason(defTeam, 'wallgate', t1x, t1z, { ignoreInfluence: true }) === null &&
            this.sim.pathfinder.isTileWalkable(t1x + nx, t1z + nz, { teamAlliance: alliance, teamId: defTeam }) &&
            this.sim.pathfinder.isTileWalkable(t1x - nx, t1z - nz, { teamAlliance: alliance, teamId: defTeam });
          const ok2 =
            this.sim.getPlacementFailureReason(defTeam, 'wallgate', t2x, t2z, { ignoreInfluence: true }) === null &&
            this.sim.pathfinder.isTileWalkable(t2x + nx, t2z + nz, { teamAlliance: alliance, teamId: defTeam }) &&
            this.sim.pathfinder.isTileWalkable(t2x - nx, t2z - nz, { teamAlliance: alliance, teamId: defTeam });
          if (!ok1 || !ok2) continue;

          const g1 = this._tryPlaceCitadelStructure(defTeam, 'wallgate', t1x, t1z, true);
          const g2 = this._tryPlaceCitadelStructure(defTeam, 'wallgate', t2x, t2z, true);
          if (g1) {
            this._recordOuterBaileyBuilding(g1);
            occupiedRingKeys.add(keyOf(t1x, t1z));
          }
          if (g2) {
            this._recordOuterBaileyBuilding(g2);
            occupiedRingKeys.add(keyOf(t2x, t2z));
          }
          if (g1 || g2) {
            gateCoords.push({ tx: t1x, tz: t1z, nx, nz });
            return;
          }
        }
      }
    };

    for (let i = 0; i < gateSides.length; i++) {
      placeGatePair(gateSides[i]);
    }

    // Place Wall Bastion Turrets at corners / gate flanks facing threat direction
    const nearGate = (tx: number, tz: number, dist = 1.5): boolean => {
      for (let i = 0; i < gateCoords.length; i++) {
        if (Math.hypot(tx - gateCoords[i].tx, tz - gateCoords[i].tz) <= dist) return true;
      }
      return false;
    };

    const wtCandidates: Array<{ tx: number; tz: number; score: number }> = [];
    const corners: Array<[number, number]> = [
      [minTx, minTz],
      [maxTx, minTz],
      [minTx, maxTz],
      [maxTx, maxTz],
    ];
    const centerMapTx = MAP_SIZE * 0.5;
    const centerMapTz = MAP_SIZE * 0.5;
    const firstAtk = this.sim.buildings.find(
      (b) => b && this.attackerTeams.includes(b.team) && b.type === 'yard' && b.hp > 0
    );
    const threatTx = firstAtk ? firstAtk.tx : centerMapTx;
    const threatTz = firstAtk ? firstAtk.tz : centerMapTz;

    for (let i = 0; i < corners.length; i++) {
      const [ctx, ctz] = corners[i];
      wtCandidates.push({
        tx: ctx,
        tz: ctz,
        score: -Math.hypot(ctx - threatTx, ctz - threatTz),
      });
    }
    for (let i = 0; i < gateCoords.length; i++) {
      const g = gateCoords[i];
      const isHoriz = g.nz !== 0;
      const f1x = isHoriz ? g.tx - 2 : g.tx;
      const f1z = isHoriz ? g.tz : g.tz - 2;
      const f2x = isHoriz ? g.tx + 3 : g.tx;
      const f2z = isHoriz ? g.tz : g.tz + 3;
      wtCandidates.push({ tx: f1x, tz: f1z, score: -Math.hypot(f1x - threatTx, f1z - threatTz) - 4 });
      wtCandidates.push({ tx: f2x, tz: f2z, score: -Math.hypot(f2x - threatTx, f2z - threatTz) - 4 });
    }
    wtCandidates.sort((a, b) => b.score - a.score);

    let wallTurretsPlaced = 0;
    for (let i = 0; i < wtCandidates.length && wallTurretsPlaced < tierCfg.wallTurretCount; i++) {
      const c = wtCandidates[i];
      const k = keyOf(c.tx, c.tz);
      if (occupiedRingKeys.has(k) || nearGate(c.tx, c.tz, 1.5)) continue;
      const wt = this._tryPlaceCitadelStructure(defTeam, 'wallturret', c.tx, c.tz, true);
      if (wt) {
        this._recordOuterBaileyBuilding(wt);
        occupiedRingKeys.add(k);
        wallTurretsPlaced++;
      }
    }

    // Stamp T2 Bastion Walls along the perimeter rectangle
    const ringTiles: Array<[number, number]> = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      ringTiles.push([tx, minTz]);
      ringTiles.push([tx, maxTz]);
    }
    for (let tz = minTz + 1; tz <= maxTz - 1; tz++) {
      ringTiles.push([minTx, tz]);
      ringTiles.push([maxTx, tz]);
    }
    for (let i = 0; i < ringTiles.length; i++) {
      const [wx, wz] = ringTiles[i];
      const k = keyOf(wx, wz);
      if (occupiedRingKeys.has(k)) continue;
      // Keep an extra tile of breathing room around gates so wide vehicles steer smoothly
      if (nearGate(wx, wz, 0.9)) continue;
      const wall = this._tryPlaceCitadelStructure(defTeam, 'wall', wx, wz, true);
      if (wall) {
        this._recordOuterBaileyBuilding(wall);
        occupiedRingKeys.add(k);
      }
    }

    // Stamp Flak Bunkers (turret, 2x2) flanking the main gates/corners inside or along the outer ring
    let turretsPlaced = 0;
    const turretAnchors: Array<{ tx: number; tz: number }> = [];
    for (let i = 0; i < gateCoords.length; i++) {
      const g = gateCoords[i];
      // Place flanking bunkers just inside the perimeter on either side of each gate
      const inX = g.tx - g.nx * 3;
      const inZ = g.tz - g.nz * 3;
      const perpX = g.nz !== 0 ? 3 : 0;
      const perpZ = g.nx !== 0 ? 3 : 0;
      turretAnchors.push({ tx: inX + perpX, tz: inZ + perpZ });
      turretAnchors.push({ tx: inX - perpX, tz: inZ - perpZ });
    }
    for (let i = 0; i < corners.length; i++) {
      const [cx0, cz0] = corners[i];
      const sx = cx0 === minTx ? cx0 + 2 : cx0 - 3;
      const sz = cz0 === minTz ? cz0 + 2 : cz0 - 3;
      turretAnchors.push({ tx: sx, tz: sz });
    }
    for (let i = 0; i < turretAnchors.length && turretsPlaced < tierCfg.turretCount; i++) {
      const a = turretAnchors[i];
      const placed = this._placeCitadelInnerBuilding(defTeam, 'turret', a.tx, a.tz, [[a.tx, a.tz]], 1, 5);
      if (placed) {
        this._recordOuterBaileyBuilding(placed);
        turretsPlaced++;
      }
    }

    return gateCoords;
  }

  private _bootstrapGarrisonStrongpoints(
    defTeam: number,
    gateCoords: Array<{ tx: number; tz: number; nx: number; nz: number }>,
    tierCfg: (typeof MONOLITH_SIEGE_CONFIG.citadelTiers)['standard']
  ): void {
    const wm = this.sim.worldMechanics;
    if (!wm || !Array.isArray(wm.garrisons)) return;
    const center = this.citadelCenter;
    if (!center) return;

    const targetCount = tierCfg.garrisonStrongpointCount;
    const selectedIds: Array<number | string> = [];
    const alliance = this.sim._getAlliance(defTeam);

    // 1. Prefer existing nearby strongpoints within 26 tiles of Citadel center
    const nearby = wm.garrisons
      .filter((g) => g && !g.destroyed && Math.hypot(g.x - center.x, g.z - center.z) <= 26 * TILE_SIZE)
      .sort((a, b) => Math.hypot(a.x - center.x, a.z - center.z) - Math.hypot(b.x - center.x, b.z - center.z));
    for (let i = 0; i < nearby.length && selectedIds.length < targetCount; i++) {
      selectedIds.push(nearby[i].id);
    }

    // 2. Stamp additional Citadel strongpoints on clean walkable flank tiles if fewer than targetCount exist
    const candidateSpots: Array<{ tx: number; tz: number }> = [];
    for (let i = 0; i < gateCoords.length; i++) {
      const g = gateCoords[i];
      const perpX = g.nz !== 0 ? 4 : 0;
      const perpZ = g.nx !== 0 ? 4 : 0;
      candidateSpots.push({ tx: g.tx + g.nx * 2 + perpX, tz: g.tz + g.nz * 2 + perpZ });
      candidateSpots.push({ tx: g.tx + g.nx * 2 - perpX, tz: g.tz + g.nz * 2 - perpZ });
    }
    for (let r = 6; r <= 18; r += 2) {
      candidateSpots.push({ tx: center.tx + r, tz: center.tz - 2 });
      candidateSpots.push({ tx: center.tx - r, tz: center.tz + 2 });
      candidateSpots.push({ tx: center.tx + 2, tz: center.tz + r });
      candidateSpots.push({ tx: center.tx - 2, tz: center.tz - r });
    }

    const apronGrid = this.sim._ensureExitApronGrid();
    const isStrongpointTileSafe = (tx: number, tz: number): boolean => {
      if (!this.sim.map.inBounds(tx, tz)) return false;
      const idx = tz * MAP_SIZE + tx;
      if (apronGrid[idx] !== 0) return false;
      if (!this.sim.pathfinder.isTileWalkable(tx, tz, { teamAlliance: alliance, teamId: defTeam })) return false;
      if (this.sim.pathfinder.gateTeamGrid && this.sim.pathfinder.gateTeamGrid[idx] >= 0) return false;
      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      for (let i = 0; i < wm.garrisons.length; i++) {
        const g = wm.garrisons[i];
        if (g && Math.hypot(g.x - wx, g.z - wz) < 5 * TILE_SIZE) return false;
      }
      return true;
    };

    const spec = GARRISON_TYPES.garrison_strongpoint;
    let spSeq = 0;
    for (let i = 0; i < candidateSpots.length && selectedIds.length < targetCount; i++) {
      const cand = candidateSpots[i];
      const tx = clamp(cand.tx, 3, MAP_SIZE - 4);
      const tz = clamp(cand.tz, 3, MAP_SIZE - 4);
      if (!isStrongpointTileSafe(tx, tz)) continue;
      const wx = (tx + 0.5) * TILE_SIZE;
      const wz = (tz + 0.5) * TILE_SIZE;
      const spId = `citadel_sp_${spSeq++}`;
      wm.garrisons.push({
        id: spId,
        type: 'garrison_strongpoint',
        tx,
        tz,
        x: wx,
        y: this.sim.map.getHeightAtWorld(wx, wz),
        z: wz,
        owner: defTeam,
        hp: spec?.hp ?? 1100,
        maxHp: spec?.hp ?? 1100,
        maxOccupants: spec?.maxOccupants ?? 4,
        armor: spec?.armor ?? 0.35,
        destroyed: false,
        occupants: [],
        cooldown: 0,
        turretYaw: 0,
        radius: 2.2,
      });
      selectedIds.push(spId);
    }

    // 3. Garrison infantry inside each selected strongpoint
    for (let i = 0; i < selectedIds.length; i++) {
      const spId = selectedIds[i];
      const sp = wm.garrisons.find((g) => g && g.id === spId);
      if (!sp || sp.destroyed) continue;
      if (sp.owner < 0) sp.owner = defTeam;
      const wantInfantry = tierCfg.garrisonInfantryPerStrongpoint;
      const existingOcc = sp.occupants?.length ?? 0;
      for (let k = existingOcc; k < wantInfantry; k++) {
        const unitType = k % 2 === 0 ? 'droid' : 'rocket';
        const u = this.sim.spawnUnit(defTeam, unitType, sp.x, sp.z, 0);
        if (!u) continue;
        wm.enterGarrison(u, sp.id);
      }
      this.garrisonIds.push(spId);
    }
    (wm as { markNetDirty?: () => void }).markNetDirty?.();
  }

  bootstrapCitadel(): void {
    if (!this.active || this.bootstrapped) return;
    this.bootstrapped = true;
    this._syncTeamRoleLists();

    const tierCfg = MONOLITH_SIEGE_CONFIG.citadelTiers[this.config.citadelTier];
    const defTeam = this.defenderTeams[0] ?? 0;

    // 1. Dual economy starting credits/alloy & deposit adjustments
    this._applyDualEconomy();

    // 2. Locate or place primary Defender Yard & upgrade to T2/T3
    let yard = this.sim.buildings.find((b) => b && b.team === defTeam && b.type === 'yard' && b.hp > 0);
    if (!yard) {
      const sp = this.sim.map.roleSpawns?.defender?.[0] ?? this.sim.map.spawns?.[0] ?? { tx: 24, tz: 24 };
      const yw = BUILDINGS.yard?.w || 4;
      const yh = BUILDINGS.yard?.h || 4;
      yard =
        this.sim.placeBuilding(
          defTeam,
          'yard',
          clamp(sp.tx - 2, 2, MAP_SIZE - yw - 2),
          clamp(sp.tz - 2, 2, MAP_SIZE - yh - 2),
          {
            free: true,
            instant: true,
            ignoreInfluence: true,
          }
        ) ?? undefined;
    }
    if (!yard) return;

    this.sim._applyYardTierStats(yard, tierCfg.yardTier, { healDelta: true });
    this._recordInnerKeepBuilding(yard);

    this.citadelCenter = {
      tx: yard.tx + Math.floor(yard.w / 2),
      tz: yard.tz + Math.floor(yard.h / 2),
      x: yard.x,
      z: yard.z,
    };

    // Upgrade any co-op secondary Defender Yards to T2 as well
    for (let i = 1; i < this.defenderTeams.length; i++) {
      const subTeam = this.defenderTeams[i];
      const subYard = this.sim.buildings.find((b) => b && b.team === subTeam && b.type === 'yard' && b.hp > 0);
      if (subYard) {
        this.sim._applyYardTierStats(subYard, Math.max(2, subYard.yardTier || 1), { healDelta: true });
      }
    }

    // Record starter Refinery if already placed by _initStartingForces, else place one
    let refinery = this.sim.buildings.find((b) => b && b.team === defTeam && b.type === 'refinery' && b.hp > 0);
    if (!refinery) {
      refinery =
        this._placeCitadelInnerBuilding(
          defTeam,
          'refinery',
          yard.tx,
          yard.tz,
          [
            [yard.tx + yard.w + 1, yard.tz],
            [yard.tx - 5, yard.tz],
            [yard.tx, yard.tz + yard.h + 2],
          ],
          4,
          16
        ) ?? undefined;
    }
    this._recordInnerKeepBuilding(refinery);

    // 3. Apply optional citadelBlueprint hints (from #196 signature maps) before spiral fallback
    const blueprint = this.sim.map?.citadelBlueprint as CitadelBlueprintHint | undefined;
    const blueprintByType = new Map<string, Array<[number, number]>>();
    if (blueprint && Array.isArray(blueprint.structures)) {
      const baseTx = blueprint.centerTx ?? yard.tx;
      const baseTz = blueprint.centerTz ?? yard.tz;
      for (let i = 0; i < blueprint.structures.length; i++) {
        const item = blueprint.structures[i];
        if (!item || !item.type) continue;
        const tx = item.tx ?? baseTx + (item.dx ?? 0);
        const tz = item.tz ?? baseTz + (item.dz ?? 0);
        let list = blueprintByType.get(item.type);
        if (!list) {
          list = [];
          blueprintByType.set(item.type, list);
        }
        list.push([tx, tz]);
      }
    }

    // 4. Place starter Inner Keep buildings (Smelter, Repair Depot, Droid Bay, Power Plants)
    const powerSlots: Array<[number, number]> = [
      ...(blueprintByType.get('power') || []),
      [yard.tx - 4, yard.tz - 2],
      [yard.tx, yard.tz - 3],
      [yard.tx + yard.w + 1, yard.tz - 2],
      [yard.tx - 4, yard.tz + 2],
    ];
    for (let p = 0; p < tierCfg.powerCount; p++) {
      const pwr = this._placeCitadelInnerBuilding(defTeam, 'power', yard.tx, yard.tz, powerSlots, 3, 16);
      this._recordInnerKeepBuilding(pwr);
    }

    const smelter = this._placeCitadelInnerBuilding(
      defTeam,
      'extractor',
      yard.tx,
      yard.tz,
      [
        ...(blueprintByType.get('extractor') || []),
        [yard.tx - 4, yard.tz + 1],
        [yard.tx + yard.w + 1, yard.tz + 3],
        [yard.tx, yard.tz + yard.h + 2],
      ],
      4,
      16
    );
    this._recordInnerKeepBuilding(smelter);

    const repairDepot = this._placeCitadelInnerBuilding(
      defTeam,
      'repairbay',
      yard.tx,
      yard.tz,
      [
        ...(blueprintByType.get('repairbay') || []),
        [yard.tx + 1, yard.tz - 4],
        [yard.tx - 5, yard.tz - 3],
        [yard.tx + yard.w + 1, yard.tz - 3],
      ],
      4,
      16
    );
    this._recordInnerKeepBuilding(repairDepot);

    const droidBay = this._placeCitadelInnerBuilding(
      defTeam,
      'droidbay',
      yard.tx,
      yard.tz,
      [
        ...(blueprintByType.get('droidbay') || []),
        [yard.tx + yard.w + 2, yard.tz + 1],
        [yard.tx - 4, yard.tz + yard.h],
        [yard.tx + 1, yard.tz + yard.h + 2],
      ],
      4,
      16
    );
    this._recordInnerKeepBuilding(droidBay);

    // Ensure Defender is never in low power at tick 0
    this.sim.recalculateEconomy();
    if (this.sim.teams[defTeam]?.lowPower) {
      const extraPower = this._placeCitadelInnerBuilding(defTeam, 'power', yard.tx, yard.tz, powerSlots, 3, 18);
      this._recordInnerKeepBuilding(extraPower);
    }

    // 5. Compute perimeter ring enclosing all Inner Keep structures + exit aprons + courtyard buffer
    let minTx = yard.tx;
    let maxTx = yard.tx + yard.w - 1;
    let minTz = yard.tz;
    let maxTz = yard.tz + yard.h - 1;
    for (let i = 0; i < this.sim.buildings.length; i++) {
      const b = this.sim.buildings[i];
      if (!b || b.team !== defTeam || b.hp <= 0) continue;
      if (b.tx < minTx) minTx = b.tx;
      if (b.tx + b.w - 1 > maxTx) maxTx = b.tx + b.w - 1;
      if (b.tz < minTz) minTz = b.tz;
      const southExtent = b.tz + b.h - 1 + (this.sim.hasExitApron(b.type) ? 1 : 0);
      if (southExtent > maxTz) maxTz = southExtent;
    }

    const pad = 3;
    minTx = clamp(minTx - pad, 3, MAP_SIZE - 16);
    maxTx = clamp(maxTx + pad, minTx + 12, MAP_SIZE - 4);
    minTz = clamp(minTz - pad, 3, MAP_SIZE - 16);
    maxTz = clamp(maxTz + pad, minTz + 12, MAP_SIZE - 4);

    // 6. Stamp Outer Bailey (Gates, Wall Turrets, T2 Bastion Walls, Flak Bunkers)
    const gateCoords = this._stampPerimeterRing(defTeam, minTx, maxTx, minTz, maxTz, tierCfg);

    // 7. Stamp & populate Garrisoned Strongpoints
    this._bootstrapGarrisonStrongpoints(defTeam, gateCoords, tierCfg);

    // 8. Refresh grids, connections, economy & influence
    this.sim._updateWallConnections();
    this.sim.pathfinder.updateBuildingObstacles(this.sim.buildings, this.sim.teams);
    this.sim._rebuildEntityIndexMaps();
    this.sim.recalculateEconomy();
    this.sim._rebuildInfluenceField();

    const integrity = this.computeIntegrity();
    this._lastNetClockStep = Math.round(this.clockRemainingSec * 10);
    this._lastNetHpSum = integrity.totalHp;
    this._netVer++;
  }

  computeIntegrity(): CitadelIntegrityTelemetry {
    let outerHp = 0;
    let outerMax = 0;
    let outerStanding = 0;
    for (let i = 0; i < this.outerBaileyBaseline.length; i++) {
      const entry = this.outerBaileyBaseline[i];
      const b = this.sim.buildingById.get(entry.id);
      const maxHp = Math.max(entry.maxHp, b && b.hp > 0 ? b.maxHp : 0);
      outerMax += maxHp;
      if (b && b.hp > 0) {
        outerHp += Math.min(maxHp, b.hp);
        outerStanding++;
      }
    }

    let innerHp = 0;
    let innerMax = 0;
    let innerStanding = 0;
    for (let i = 0; i < this.innerKeepBaseline.length; i++) {
      const entry = this.innerKeepBaseline[i];
      const b = this.sim.buildingById.get(entry.id);
      const maxHp = Math.max(entry.maxHp, b && b.hp > 0 ? b.maxHp : 0);
      innerMax += maxHp;
      if (b && b.hp > 0) {
        innerHp += Math.min(maxHp, b.hp);
        innerStanding++;
      }
    }

    const totalHp = outerHp + innerHp;
    const totalMaxHp = outerMax + innerMax;
    const outerPct = outerMax > 0 ? clamp(outerHp / outerMax, 0, 1) : 1;
    const innerPct = innerMax > 0 ? clamp(innerHp / innerMax, 0, 1) : 1;
    const totalPct = totalMaxHp > 0 ? clamp(totalHp / totalMaxHp, 0, 1) : 1;

    let phase: CitadelBreachPhase = 'intact';
    if (this.innerKeepBaseline.length > 0 && innerStanding === 0) {
      phase = 'collapsed';
    } else if (innerStanding < this.innerKeepBaseline.length || innerPct < 0.95 || outerPct <= 0.35) {
      phase = 'inner_keep';
    } else if (outerStanding < this.outerBaileyBaseline.length || outerPct < 0.99) {
      phase = 'outer_bailey';
    }

    return {
      outerBaileyHp: Math.round(outerHp),
      outerBaileyMaxHp: Math.round(outerMax),
      outerBaileyPct: Math.round(outerPct * 1000) / 1000,
      outerBaileyStanding: outerStanding,
      outerBaileyTotal: this.outerBaileyBaseline.length,
      innerKeepHp: Math.round(innerHp),
      innerKeepMaxHp: Math.round(innerMax),
      innerKeepPct: Math.round(innerPct * 1000) / 1000,
      innerKeepStanding: innerStanding,
      innerKeepTotal: this.innerKeepBaseline.length,
      totalHp: Math.round(totalHp),
      totalMaxHp: Math.round(totalMaxHp),
      totalPct: Math.round(totalPct * 1000) / 1000,
      phase,
    };
  }

  update(dt: number): void {
    if (!this.active || this.sim.gameOver) return;
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (stepDt <= 0) return;

    this.elapsedSec += stepDt;
    this.clockRemainingSec = Math.max(0, this.clockRemainingSec - stepDt);
    if (this.clockRemainingSec <= 0) {
      this.reliefArrived = true;
    }

    const integrity = this.computeIntegrity();
    if (
      this.firstOuterBreachAtSec === null &&
      (integrity.phase === 'outer_bailey' || integrity.phase === 'inner_keep' || integrity.phase === 'collapsed')
    ) {
      this.firstOuterBreachAtSec = Math.round(this.elapsedSec * 10) / 10;
    }
    if (this.firstInnerBreachAtSec === null && (integrity.phase === 'inner_keep' || integrity.phase === 'collapsed')) {
      this.firstInnerBreachAtSec = Math.round(this.elapsedSec * 10) / 10;
    }

    const clockStep = Math.round(this.clockRemainingSec * 10);
    if (clockStep !== this._lastNetClockStep || integrity.totalHp !== this._lastNetHpSum || this.reliefArrived) {
      this._lastNetClockStep = clockStep;
      this._lastNetHpSum = integrity.totalHp;
      this._netVer++;
    }
  }

  getState(): MonolithSiegeState {
    return {
      active: this.active,
      siegeDurationSec: this.siegeDurationSec,
      clockRemainingSec: Math.round(this.clockRemainingSec * 100) / 100,
      elapsedSec: Math.round(this.elapsedSec * 100) / 100,
      reliefArrived: this.reliefArrived,
      citadelTier: this.config.citadelTier,
      defenderResources: this.config.defenderResources,
      defenderTeams: [...this.defenderTeams],
      attackerTeams: [...this.attackerTeams],
      citadelCenter: this.citadelCenter ? { ...this.citadelCenter } : null,
      outerBaileyBuildingIds: this.outerBaileyBaseline.map((e) => e.id),
      innerKeepBuildingIds: this.innerKeepBaseline.map((e) => e.id),
      garrisonIds: [...this.garrisonIds],
      integrity: this.computeIntegrity(),
      firstOuterBreachAtSec: this.firstOuterBreachAtSec,
      firstInnerBreachAtSec: this.firstInnerBreachAtSec,
    };
  }

  serialize(): Record<string, unknown> {
    return {
      active: this.active,
      rngState: this.rng.state,
      config: { ...this.config },
      siegeDurationSec: this.siegeDurationSec,
      clockRemainingSec: this.clockRemainingSec,
      elapsedSec: this.elapsedSec,
      reliefArrived: this.reliefArrived,
      defenderTeams: [...this.defenderTeams],
      attackerTeams: [...this.attackerTeams],
      citadelCenter: this.citadelCenter ? { ...this.citadelCenter } : null,
      outerBaileyBaseline: this.outerBaileyBaseline.map((e) => ({ ...e })),
      innerKeepBaseline: this.innerKeepBaseline.map((e) => ({ ...e })),
      garrisonIds: [...this.garrisonIds],
      firstOuterBreachAtSec: this.firstOuterBreachAtSec,
      firstInnerBreachAtSec: this.firstInnerBreachAtSec,
      bootstrapped: this.bootstrapped,
    };
  }

  restore(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'monolith_siege';
    if (typeof data.rngState === 'number' && Number.isFinite(data.rngState)) {
      this.rng.state = data.rngState >>> 0;
    }
    this.config = normalizeMonolithSiegeConfig(
      (data.config as Partial<MonolithSiegeConfig>) || this.sim.monolithSiegeConfig
    );
    this.siegeDurationSec = this.config.siegeDurationSec;
    this.clockRemainingSec =
      typeof data.clockRemainingSec === 'number' && Number.isFinite(data.clockRemainingSec)
        ? Math.max(0, data.clockRemainingSec)
        : this.siegeDurationSec;
    this.elapsedSec =
      typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec) ? Math.max(0, data.elapsedSec) : 0;
    this.reliefArrived = Boolean(data.reliefArrived) || this.clockRemainingSec <= 0;
    this.defenderTeams = Array.isArray(data.defenderTeams) ? data.defenderTeams.map(Number) : [];
    this.attackerTeams = Array.isArray(data.attackerTeams) ? data.attackerTeams.map(Number) : [];
    if (this.defenderTeams.length === 0 && this.attackerTeams.length === 0) {
      this._syncTeamRoleLists();
    }
    const cc = data.citadelCenter as { tx?: number; tz?: number; x?: number; z?: number } | null | undefined;
    this.citadelCenter =
      cc && typeof cc.tx === 'number' && typeof cc.tz === 'number'
        ? {
            tx: cc.tx,
            tz: cc.tz,
            x: typeof cc.x === 'number' ? cc.x : (cc.tx + 0.5) * TILE_SIZE,
            z: typeof cc.z === 'number' ? cc.z : (cc.tz + 0.5) * TILE_SIZE,
          }
        : null;
    this.outerBaileyBaseline = Array.isArray(data.outerBaileyBaseline)
      ? (data.outerBaileyBaseline as IntegrityBaselineEntry[]).map((e) => ({
          id: Number(e.id),
          maxHp: Math.max(1, Number(e.maxHp) || 1),
        }))
      : [];
    this.innerKeepBaseline = Array.isArray(data.innerKeepBaseline)
      ? (data.innerKeepBaseline as IntegrityBaselineEntry[]).map((e) => ({
          id: Number(e.id),
          maxHp: Math.max(1, Number(e.maxHp) || 1),
        }))
      : [];
    this.garrisonIds = Array.isArray(data.garrisonIds) ? [...(data.garrisonIds as Array<number | string>)] : [];
    this.firstOuterBreachAtSec =
      typeof data.firstOuterBreachAtSec === 'number' && Number.isFinite(data.firstOuterBreachAtSec)
        ? data.firstOuterBreachAtSec
        : null;
    this.firstInnerBreachAtSec =
      typeof data.firstInnerBreachAtSec === 'number' && Number.isFinite(data.firstInnerBreachAtSec)
        ? data.firstInnerBreachAtSec
        : null;
    this.bootstrapped = data.bootstrapped !== undefined ? Boolean(data.bootstrapped) : true;
    this._lastNetClockStep = Math.round(this.clockRemainingSec * 10);
    this._lastNetHpSum = this.computeIntegrity().totalHp;
    this._netVer++;
    return true;
  }

  packNet(): Record<string, unknown> | null {
    if (!this.active) return null;
    const r2 = (n: number) => Math.round((n || 0) * 100) / 100;
    return {
      active: this.active,
      config: { ...this.config },
      siegeDurationSec: this.siegeDurationSec,
      clockRemainingSec: r2(this.clockRemainingSec),
      elapsedSec: r2(this.elapsedSec),
      reliefArrived: this.reliefArrived,
      defenderTeams: [...this.defenderTeams],
      attackerTeams: [...this.attackerTeams],
      citadelCenter: this.citadelCenter ? { ...this.citadelCenter } : null,
      outerBaileyBaseline: this.outerBaileyBaseline.map((e) => [e.id, e.maxHp]),
      innerKeepBaseline: this.innerKeepBaseline.map((e) => [e.id, e.maxHp]),
      garrisonIds: [...this.garrisonIds],
      firstOuterBreachAtSec: this.firstOuterBreachAtSec,
      firstInnerBreachAtSec: this.firstInnerBreachAtSec,
    };
  }

  applyNet(data: Record<string, unknown> | null | undefined): boolean {
    if (!data || typeof data !== 'object') return false;
    this.active = data.active !== undefined ? Boolean(data.active) : this.sim.gameMode === 'monolith_siege';
    if (data.config && typeof data.config === 'object') {
      this.config = normalizeMonolithSiegeConfig(data.config as Partial<MonolithSiegeConfig>);
      this.siegeDurationSec = this.config.siegeDurationSec;
    }
    if (typeof data.clockRemainingSec === 'number' && Number.isFinite(data.clockRemainingSec)) {
      this.clockRemainingSec = Math.max(0, data.clockRemainingSec);
    }
    if (typeof data.elapsedSec === 'number' && Number.isFinite(data.elapsedSec)) {
      this.elapsedSec = Math.max(0, data.elapsedSec);
    }
    this.reliefArrived = Boolean(data.reliefArrived) || this.clockRemainingSec <= 0;
    if (Array.isArray(data.defenderTeams)) this.defenderTeams = data.defenderTeams.map(Number);
    if (Array.isArray(data.attackerTeams)) this.attackerTeams = data.attackerTeams.map(Number);
    if (data.citadelCenter !== undefined) {
      const cc = data.citadelCenter as { tx?: number; tz?: number; x?: number; z?: number } | null;
      this.citadelCenter =
        cc && typeof cc.tx === 'number' && typeof cc.tz === 'number'
          ? {
              tx: cc.tx,
              tz: cc.tz,
              x: typeof cc.x === 'number' ? cc.x : (cc.tx + 0.5) * TILE_SIZE,
              z: typeof cc.z === 'number' ? cc.z : (cc.tz + 0.5) * TILE_SIZE,
            }
          : null;
    }
    if (Array.isArray(data.outerBaileyBaseline)) {
      this.outerBaileyBaseline = (data.outerBaileyBaseline as unknown[]).map((entry) =>
        Array.isArray(entry)
          ? { id: Number(entry[0]), maxHp: Math.max(1, Number(entry[1]) || 1) }
          : {
              id: Number((entry as IntegrityBaselineEntry).id),
              maxHp: Math.max(1, Number((entry as IntegrityBaselineEntry).maxHp) || 1),
            }
      );
    }
    if (Array.isArray(data.innerKeepBaseline)) {
      this.innerKeepBaseline = (data.innerKeepBaseline as unknown[]).map((entry) =>
        Array.isArray(entry)
          ? { id: Number(entry[0]), maxHp: Math.max(1, Number(entry[1]) || 1) }
          : {
              id: Number((entry as IntegrityBaselineEntry).id),
              maxHp: Math.max(1, Number((entry as IntegrityBaselineEntry).maxHp) || 1),
            }
      );
    }
    if (Array.isArray(data.garrisonIds)) {
      this.garrisonIds = [...(data.garrisonIds as Array<number | string>)];
    }
    if (data.firstOuterBreachAtSec !== undefined) {
      this.firstOuterBreachAtSec =
        typeof data.firstOuterBreachAtSec === 'number' && Number.isFinite(data.firstOuterBreachAtSec)
          ? data.firstOuterBreachAtSec
          : null;
    }
    if (data.firstInnerBreachAtSec !== undefined) {
      this.firstInnerBreachAtSec =
        typeof data.firstInnerBreachAtSec === 'number' && Number.isFinite(data.firstInnerBreachAtSec)
          ? data.firstInnerBreachAtSec
          : null;
    }
    this.bootstrapped = true;
    this._netVer++;
    return true;
  }
}
