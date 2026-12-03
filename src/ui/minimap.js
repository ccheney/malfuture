/**
 * Tactical Minimap Controller.
 * Renders terrain biomes, Vitrix crystal blooms, Fog of War shroud, team units/buildings,
 * alert ping rings, and live white camera frustum trapezoid.
 */
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp, unprojectRay, rayIntersectsPlane } from '../engine/math.js';
import { PALETTE, getTeamColor } from '../assets/palette.js';
import { renderMinimapLensOverlay } from './hudV2.js';

const BIOME_RGB = {
  0: [196, 115, 77],   // BIOME.DIRT
  dirt: [196, 115, 77],
  1: [156, 155, 143],  // BIOME.CONCRETE
  concrete: [156, 155, 143],
  2: [77, 86, 98],     // BIOME.ASPHALT
  asphalt: [77, 86, 98],
  3: [45, 89, 72],     // BIOME.MARSH
  marsh: [45, 89, 72],
  4: [114, 200, 92],   // BIOME.SEEP
  seep: [114, 200, 92],
  5: [108, 73, 59],    // BIOME.CLIFF
  cliff: [108, 73, 59],
  rock: [108, 73, 59],
  6: [26, 111, 130],   // BIOME.WATER
  water: [26, 111, 130],
  7: [61, 147, 153],   // BIOME.FORD
  ford: [61, 147, 153],
  8: [122, 108, 94],   // BIOME.RAMP
  ramp: [122, 108, 94],
};

export class MinimapController {
  constructor(canvas, { onPanCamera, onIssueMove } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPanCamera = onPanCamera || (() => {});
    this.onIssueMove = onIssueMove || (() => {});
    this.activeLens = 'standard';

    this.size = canvas.width || 228;
    this._terrainCanvas = document.createElement('canvas');
    this._terrainCanvas.width = MAP_SIZE;
    this._terrainCanvas.height = MAP_SIZE;
    this._terrainCtx = this._terrainCanvas.getContext('2d');
    this._terrainMapId = null;

    this._crystalCanvas = document.createElement('canvas');
    this._crystalCanvas.width = MAP_SIZE;
    this._crystalCanvas.height = MAP_SIZE;
    this._crystalCtx = this._crystalCanvas.getContext('2d');
    this._crystalImage = this._crystalCtx.createImageData(MAP_SIZE, MAP_SIZE);
    this._lastCrystalSim = null;
    this._lastCrystalVer = null;
    this._lastCrystalFogVer = null;

    this._fogCanvas = document.createElement('canvas');
    this._fogCanvas.width = MAP_SIZE;
    this._fogCanvas.height = MAP_SIZE;
    this._fogCtx = this._fogCanvas.getContext('2d');
    this._fogImage = this._fogCtx.createImageData(MAP_SIZE, MAP_SIZE);
    this._lastFogSim = null;
    this._lastFogVer = null;

    this._influenceCanvas = document.createElement('canvas');
    this._influenceCanvas.width = MAP_SIZE;
    this._influenceCanvas.height = MAP_SIZE;
    this._influenceCtx = this._influenceCanvas.getContext('2d');
    this._influenceImage = this._influenceCtx.createImageData(MAP_SIZE, MAP_SIZE);
    this._lastInfSim = null;
    this._lastInfVer = -1;
    this._appEl = typeof document !== 'undefined' ? document.getElementById('app') : null;

    this._draggingLeft = false;
    this._bindEvents();
  }

  _bindEvents() {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0) {
        this._draggingLeft = true;
        this.canvas.setPointerCapture?.(e.pointerId);
        const { wx, wz } = this._eventToWorld(e);
        this.onPanCamera(wx, wz);
      } else if (e.button === 2) {
        const { wx, wz } = this._eventToWorld(e);
        this.onIssueMove(wx, wz, Boolean(e.shiftKey));
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this._draggingLeft) return;
      const { wx, wz } = this._eventToWorld(e);
      this.onPanCamera(wx, wz);
    });

    const endDrag = (e) => {
      if (this._draggingLeft) {
        this._draggingLeft = false;
        if (this.canvas.hasPointerCapture?.(e.pointerId)) {
          this.canvas.releasePointerCapture(e.pointerId);
        }
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  _eventToWorld(e) {
    const rect = this.canvas.getBoundingClientRect();
    const u = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const v = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    return {
      wx: u * WORLD_SIZE,
      wz: v * WORLD_SIZE,
    };
  }

  invalidateTerrain() {
    this._terrainMapId = null;
    this._lastCrystalSim = null;
    this._lastCrystalVer = null;
    this._lastCrystalFogVer = null;
    this._lastFogSim = null;
    this._lastFogVer = null;
    this._lastInfSim = null;
    this._lastInfVer = -1;
  }

  _bakeTerrain(sim) {
    const mapKey = `${sim.map?.id || sim.mapId || sim.mapName || 'default'}:${sim.map?.seed ?? sim.seed ?? 0}`;
    if (this._terrainMapId === mapKey && sim._minimapDirty !== true) return;
    this._terrainMapId = mapKey;
    sim._minimapDirty = false;

    const img = this._terrainCtx.createImageData(MAP_SIZE, MAP_SIZE);
    const data = img.data;
    const terrain = sim.terrain || sim.map || sim;
    const biomes = terrain.biomes || terrain.biome || terrain.tiles;
    const heights = terrain.heights || terrain.height;

    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        const idx = tz * MAP_SIZE + tx;
        let b = 'dirt';
        if (biomes) {
          const cell = biomes[idx];
          b = typeof cell === 'object' && cell !== null ? (cell.biome ?? cell.type ?? 'dirt') : cell;
        } else if (typeof sim.getTileBiome === 'function') {
          b = sim.getTileBiome(tx, tz);
        }
        const rgb = BIOME_RGB[b] || BIOME_RGB.dirt;
        const h = heights ? heights[idx] || 0 : 0;
        const shade = clamp(0.82 + h * 0.06, 0.6, 1.18);
        const p = idx * 4;
        data[p] = clamp(Math.round(rgb[0] * shade), 0, 255);
        data[p + 1] = clamp(Math.round(rgb[1] * shade), 0, 255);
        data[p + 2] = clamp(Math.round(rgb[2] * shade), 0, 255);
        data[p + 3] = 255;
      }
    }
    this._terrainCtx.putImageData(img, 0, 0);
  }

  _getFogArray(sim, playerTeam) {
    if (sim.fog?.grid instanceof Uint8Array) return sim.fog.grid;
    if (sim.fogOfWar?.grid instanceof Uint8Array) return sim.fogOfWar.grid;
    if (sim.fog instanceof Uint8Array || Array.isArray(sim.fog)) return sim.fog;
    if (sim.fogOfWar instanceof Uint8Array || Array.isArray(sim.fogOfWar)) return sim.fogOfWar;
    const teamObj = sim.teams?.[playerTeam] || sim.players?.[playerTeam];
    if (teamObj?.fog?.grid instanceof Uint8Array) return teamObj.fog.grid;
    if (teamObj?.fog) return teamObj.fog;
    return null;
  }

  render(sim, camera, timeSec = 0) {
    if (!sim || !this.ctx) return;
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;

    this._bakeTerrain(sim);

    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this._terrainCanvas, 0, 0, W, H);

    const fog = this._getFogArray(sim, playerTeam);
    const fogVer = sim.fog?.version ?? sim.fogOfWar?.version;

    // Vitrix crystal concentrations (cached offscreen by crystalSim.version & fog.version)
    const crystals = sim.crystalSim || sim.crystals;
    const crystalAmount = crystals?.amount || sim.crystalAmount;
    const crystalVariant = crystals?.variant || crystals?.type || sim.crystalVariant || sim.crystalType;
    if (crystalAmount) {
      const crystalVer = crystals?.version;
      const canSkipCrystals =
        crystalVer !== undefined &&
        (fog ? fogVer !== undefined : true) &&
        this._lastCrystalSim === sim &&
        this._lastCrystalVer === crystalVer &&
        this._lastCrystalFogVer === fogVer;

      if (!canSkipCrystals) {
        const cData = this._crystalImage.data;
        for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
          const p = i * 4;
          const amt = crystalAmount[i];
          if (amt <= 0 || (fog && fog[i] === 0)) {
            cData[p + 3] = 0;
            continue;
          }
          const v = crystalVariant ? crystalVariant[i] : 1;
          const isStarfire = v === 3 || v === 'starfire';
          const isVoltaic = v === 2 || v === 'voltaic';
          if (isStarfire) {
            if (amt > 60) {
              cData[p] = 255; cData[p + 1] = 240; cData[p + 2] = 185;
            } else {
              cData[p] = 255; cData[p + 1] = 130; cData[p + 2] = 220;
            }
          } else if (isVoltaic) {
            if (amt > 60) {
              cData[p] = 198; cData[p + 1] = 255; cData[p + 2] = 255;
            } else {
              cData[p] = 44; cData[p + 1] = 246; cData[p + 2] = 255;
            }
          } else if (amt > 60) {
            cData[p] = 168; cData[p + 1] = 255; cData[p + 2] = 74;
          } else {
            cData[p] = 60; cData[p + 1] = 232; cData[p + 2] = 110;
          }
          cData[p + 3] = 255;
        }
        this._crystalCtx.putImageData(this._crystalImage, 0, 0);
        this._lastCrystalSim = sim;
        this._lastCrystalVer = crystalVer;
        this._lastCrystalFogVer = fogVer;
      }

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._crystalCanvas, 0, 0, W, H);
    }

    // Fog of War overlay (cached offscreen by fog.version)
    if (fog) {
      const canSkipFog =
        fogVer !== undefined &&
        this._lastFogSim === sim &&
        this._lastFogVer === fogVer;

      if (!canSkipFog) {
        const fData = this._fogImage.data;
        for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
          const vis = fog[i];
          const p = i * 4;
          fData[p] = 13;
          fData[p + 1] = 16;
          fData[p + 2] = 22;
          fData[p + 3] = vis === 0 ? 235 : vis === 1 ? 125 : 0;
        }
        this._fogCtx.putImageData(this._fogImage, 0, 0);
        this._lastFogSim = sim;
        this._lastFogVer = fogVer;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._fogCanvas, 0, 0, W, H);
    }

    // Unified Base Influence Frontier contour (cached offscreen; bright while placing, subtle otherwise)
    const infField = sim.influenceField;
    if (infField && infField.length >= MAP_SIZE * MAP_SIZE) {
      const infVer = sim._influenceVersion ?? (sim.buildings?.length || 0);
      const needsInfRebuild =
        this._lastInfSim !== sim ||
        this._lastInfVer !== infVer ||
        Boolean(sim.influenceDirty);

      if (needsInfRebuild) {
        const iData = this._influenceImage.data;
        const teamHex = this._teamColorHex(sim, playerTeam);
        const hr = parseInt(teamHex.slice(1, 3), 16) || 44;
        const hg = parseInt(teamHex.slice(3, 5), 16) || 246;
        const hb = parseInt(teamHex.slice(5, 7), 16) || 255;
        const rCol = Math.round(hr * 0.55 + 44 * 0.45);
        const gCol = Math.round(hg * 0.55 + 246 * 0.45);
        const bCol = Math.round(hb * 0.55 + 255 * 0.45);

        for (let z = 0; z < MAP_SIZE; z++) {
          const row = z * MAP_SIZE;
          for (let x = 0; x < MAP_SIZE; x++) {
            const idx = row + x;
            const p = idx * 4;
            const v = infField[idx];
            if (v >= 128) {
              const isEdge =
                (x > 0 && infField[idx - 1] < 128) ||
                (x < MAP_SIZE - 1 && infField[idx + 1] < 128) ||
                (z > 0 && infField[idx - MAP_SIZE] < 128) ||
                (z < MAP_SIZE - 1 && infField[idx + MAP_SIZE] < 128);
              if (isEdge) {
                iData[p] = rCol;
                iData[p + 1] = gCol;
                iData[p + 2] = bCol;
                iData[p + 3] = 255;
              } else {
                iData[p] = rCol;
                iData[p + 1] = gCol;
                iData[p + 2] = bCol;
                iData[p + 3] = 26;
              }
            } else {
              iData[p + 3] = 0;
            }
          }
        }
        this._influenceCtx.putImageData(this._influenceImage, 0, 0);
        this._lastInfSim = sim;
        this._lastInfVer = infVer;
      }

      const isPlacing = (this._appEl?.dataset?.cursor === 'place');
      ctx.save();
      ctx.globalAlpha = isPlacing ? 0.92 : 0.28;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._influenceCanvas, 0, 0, W, H);
      ctx.restore();
    }

    // Destructible & Holo Bridges + Maglev Rail Route
    this._drawExpansionInfrastructure(ctx, sim, fog, W, H, timeSec);

    // Buildings
    const buildings = sim.buildings || [];
    for (const b of buildings) {
      if (!b || b.hp <= 0 || b.dead) continue;
      const btx = b.tx ?? Math.floor((b.wx ?? b.x ?? 0) / TILE_SIZE);
      const btz = b.tz ?? Math.floor((b.wz ?? b.z ?? 0) / TILE_SIZE);
      const bw = b.w ?? 2;
      const bh = b.h ?? 2;
      if (!this._isFriendlyTeam(sim, b.team) && fog) {
        let seen = false;
        for (let dz = 0; dz < bh && !seen; dz++) {
          for (let dx = 0; dx < bw; dx++) {
            const tx = clamp(btx + dx, 0, MAP_SIZE - 1);
            const tz = clamp(btz + dz, 0, MAP_SIZE - 1);
            if (fog[tz * MAP_SIZE + tx] > 0) seen = true;
          }
        }
        if (!seen) continue;
      }
      const color = this._teamColorHex(sim, b.team);
      const px = (btx / MAP_SIZE) * W;
      const py = (btz / MAP_SIZE) * H;
      const pw = Math.max(4, (bw / MAP_SIZE) * W);
      const ph = Math.max(4, (bh / MAP_SIZE) * H);
      ctx.fillStyle = '#111318';
      ctx.fillRect(px - 1, py - 1, pw + 2, ph + 2);
      ctx.fillStyle = color;
      ctx.fillRect(px, py, pw, ph);
    }

    // Units
    const units = sim.units || [];
    for (const u of units) {
      if (!u || u.hp <= 0 || u.dead) continue;
      const wx = u.wx ?? u.x ?? 0;
      const wz = u.wz ?? u.z ?? 0;
      const tx = clamp(Math.floor(wx / TILE_SIZE), 0, MAP_SIZE - 1);
      const tz = clamp(Math.floor(wz / TILE_SIZE), 0, MAP_SIZE - 1);
      if (!this._isFriendlyTeam(sim, u.team) && fog && fog[tz * MAP_SIZE + tx] < 2) continue;

      const px = (wx / WORLD_SIZE) * W;
      const py = (wz / WORLD_SIZE) * H;
      if (u.type === 'gunship') {
        const d = 3.8;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(px, py - d);
        ctx.lineTo(px + d, py);
        ctx.lineTo(px, py + d);
        ctx.lineTo(px - d, py);
        ctx.closePath();
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.fillStyle = u.team === playerTeam ? '#2cf6ff' : this._teamColorHex(sim, u.team);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(px - 0.8, py - 0.8, 1.6, 1.6);
        ctx.restore();
        continue;
      }

      const r = u.type === 'harvester' ? 2.5 : 2.0;
      ctx.fillStyle = '#111318';
      ctx.fillRect(px - r - 1, py - r - 1, (r + 1) * 2, (r + 1) * 2);
      ctx.fillStyle = u.type === 'harvester' && u.team === playerTeam ? '#f5c438' : this._teamColorHex(sim, u.team);
      ctx.fillRect(px - r, py - r, r * 2, r * 2);
    }

    // Finite Alloy Scrap Fields (explored or visible, amount > 0)
    const scrapFields = sim.scrapFields || [];
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (!sf || (sf.amount ?? 0) <= 0) continue;
      const pos = this._entityWorldPos(sf);
      if (!pos) continue;
      const tx = sf.tx ?? Math.floor(pos.wx / TILE_SIZE);
      const tz = sf.tz ?? Math.floor(pos.wz / TILE_SIZE);
      if (!this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const d = 3.0;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(px, py - d);
      ctx.lineTo(px + d, py);
      ctx.lineTo(px, py + d);
      ctx.lineTo(px - d, py);
      ctx.closePath();
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#d47e3c';
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 185, 59, 0.72)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    }

    // Map Salvage Relays
    const salvageNodes = sim.salvageNodes || [];
    for (const sn of salvageNodes) {
      if (!sn) continue;
      if (fog && fog[clamp(sn.tz, 0, MAP_SIZE - 1) * MAP_SIZE + clamp(sn.tx, 0, MAP_SIZE - 1)] < 1) continue;
      const sx = (sn.x / WORLD_SIZE) * W;
      const sy = (sn.z / WORLD_SIZE) * H;
      const d = 4.2;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sx, sy - d);
      ctx.lineTo(sx + d, sy);
      ctx.lineTo(sx, sy + d);
      ctx.lineTo(sx - d, sy);
      ctx.closePath();
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.fillStyle = sn.owner >= 0
        ? (sn.owner === playerTeam ? '#a8ff4a' : this._teamColorHex(sim, sn.owner))
        : '#f5c438';
      ctx.fill();
      ctx.restore();
    }

    // Active Recon Sweep Tactical Phosphor Radar Discs
    const reconZones = sim.reconZones || [];
    for (let i = 0; i < reconZones.length; i++) {
      const z = reconZones[i];
      if (!z || (z.life != null && z.life <= 0)) continue;
      if (z.team != null && !this._isFriendlyTeam(sim, z.team)) continue;
      const rx = ((z.x ?? z.wx ?? 0) / WORLD_SIZE) * W;
      const ry = ((z.z ?? z.wz ?? 0) / WORLD_SIZE) * H;
      const worldR = z.radius ?? ((z.radiusTiles ?? 13) * TILE_SIZE);
      const pr = Math.max(8, (worldR / WORLD_SIZE) * W);
      const fade = z.life != null && z.life < 1.2 ? clamp(z.life / 1.2, 0.2, 1.0) : 1.0;
      this._drawRadarSweep(ctx, rx, ry, pr, timeSec * 1.95 + i * 1.7, 0.95 * fade);
    }

    // Orbiting LEO Satellite Ground-Track & Tactical Phosphor Radar Sweep
    const sat = sim.orbitalSat;
    if (sat && sat.active) {
      const x0 = (sat.startX / WORLD_SIZE) * W;
      const y0 = (sat.startZ / WORLD_SIZE) * H;
      const x1 = (sat.endX / WORLD_SIZE) * W;
      const y1 = (sat.endZ / WORLD_SIZE) * H;
      const sx = (sat.x / WORLD_SIZE) * W;
      const sy = (sat.z / WORLD_SIZE) * H;
      const worldR = ((sim.teams?.[playerTeam]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles) || 22) * TILE_SIZE;
      const pr = Math.max(10, (worldR / WORLD_SIZE) * W);

      ctx.save();
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.34)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      this._drawRadarSweep(ctx, sx, sy, pr, timeSec * 1.25, 0.88);
    }

    // Tactical Radar Alert Pings (sim.alertPings: expanding concentric rings + flashing crosshair diamond)
    const alertPings = sim.alertPings || [];
    for (let i = 0; i < alertPings.length; i++) {
      const p = alertPings[i];
      if (!p) continue;
      const life = p.life ?? (p.duration != null && p.createdAt != null ? (p.duration - (timeSec - p.createdAt)) : 1);
      if (life <= 0) continue;
      const duration = Math.max(0.5, p.duration ?? p.maxLife ?? 5.5);
      const age = Math.max(0, duration - life);
      const fade = clamp(life < 1.0 ? life : 1.0, 0, 1);
      const px = ((p.x ?? p.wx ?? 0) / WORLD_SIZE) * W;
      const py = ((p.z ?? p.wz ?? 0) / WORLD_SIZE) * H;
      const kind = p.kind || 'enemy';
      const primaryCol =
        kind === 'attack' || kind === 'enemy'
          ? '#ff3b5c'
          : kind === 'unit_attack'
            ? '#ffae2b'
            : kind === 'superweapon'
              ? '#c842ff'
              : '#2cf6ff';
      const secondaryCol = kind === 'superweapon' ? '#2cf6ff' : primaryCol;

      ctx.save();
      // 2 staggered expanding concentric radar ping rings
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const phase = (age * 1.45 + rIdx * 0.5) % 1;
        const radius = 3.5 + phase * 19.0;
        ctx.strokeStyle = rIdx === 0 ? primaryCol : secondaryCol;
        ctx.lineWidth = rIdx === 0 ? 2.2 : 1.5;
        ctx.globalAlpha = (1 - phase) * 0.95 * fade;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Flashing tactical crosshair diamond
      const flash = 0.45 + 0.55 * Math.abs(Math.sin(timeSec * 12.0 + i * 1.3));
      const d = 4.6;
      ctx.globalAlpha = flash * fade;
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(px, py - d);
      ctx.lineTo(px + d, py);
      ctx.lineTo(px, py + d);
      ctx.lineTo(px - d, py);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = primaryCol;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(px - d - 3, py);
      ctx.lineTo(px - d + 0.5, py);
      ctx.moveTo(px + d - 0.5, py);
      ctx.lineTo(px + d + 3, py);
      ctx.moveTo(px, py - d - 3);
      ctx.lineTo(px, py - d + 0.5);
      ctx.moveTo(px, py + d - 0.5);
      ctx.lineTo(px, py + d + 3);
      ctx.stroke();
      ctx.restore();
    }

    // Legacy alert ping rings
    const alerts = sim.alerts || [];
    for (const a of alerts) {
      const age = timeSec - (a.time ?? 0);
      if (age < 0 || age > 6.0) continue;
      const px = ((a.x ?? a.wx ?? 0) / WORLD_SIZE) * W;
      const py = ((a.z ?? a.wz ?? 0) / WORLD_SIZE) * H;
      const pulse = (age * 1.6) % 1;
      const radius = 4 + pulse * 16;
      ctx.save();
      ctx.strokeStyle = (a.type === 'attack' || a.kind === 'attack') ? '#ff463d' : '#f5c438';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 1 - pulse;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Expansion Landmarks, Vaults, Sacred Resonators, Caches, Maglev Train & Relics
    this._drawExpansionFeatures(ctx, sim, fog, playerTeam, W, H, timeSec);
    this._drawExpansionRelics(ctx, sim, fog, playerTeam, W, H, timeSec);

    // Orbital Impact Ballistic Corridor & Target Reticle
    this._drawOrbitalWarning(ctx, sim, W, H, timeSec);

    // Electromagnetic Scanline / Static Interference during Ion Storm
    if (sim.disasters?.ionStormActive || sim.disasterSystem?.ionStormActive || sim.ionStormActive) {
      this._drawIonStormStatic(ctx, W, H, timeSec);
    }

    if (this.activeLens && this.activeLens !== 'standard') {
      renderMinimapLensOverlay(ctx, sim, this.activeLens, W, H, timeSec);
    }

    // Camera view trapezoid
    this._drawCameraFrustum(ctx, camera, W, H);
  }

  setLens(lens) {
    this.activeLens = lens || 'standard';
  }

  _isTileExplored(fog, tx, tz) {
    if (!fog) return true;
    const cx = clamp(Math.floor(tx), 0, MAP_SIZE - 1);
    const cz = clamp(Math.floor(tz), 0, MAP_SIZE - 1);
    return fog[cz * MAP_SIZE + cx] >= 1;
  }

  _entityWorldPos(obj) {
    if (!obj) return null;
    if (obj.wx != null && obj.wz != null) return { wx: obj.wx, wz: obj.wz };
    if (obj.x != null && obj.z != null) return { wx: obj.x, wz: obj.z };
    if (obj.tx != null && obj.tz != null) return { wx: (obj.tx + 0.5) * TILE_SIZE, wz: (obj.tz + 0.5) * TILE_SIZE };
    if (Array.isArray(obj) && obj.length >= 2) return { wx: obj[0], wz: obj[1] };
    return null;
  }

  _drawExpansionInfrastructure(ctx, sim, fog, W, H, timeSec) {
    const worldSys = sim.world || sim.worldMechanics || null;

    // Maglev Freight Rail Loop
    const route = worldSys?.maglevRoute || sim.maglevRoute || sim.map?.maglevRoute;
    const routePts = Array.isArray(route) ? route : route?.points || route?.waypoints || null;
    if (Array.isArray(routePts) && routePts.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(154, 180, 208, 0.36)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      routePts.forEach((pt, idx) => {
        const pos = this._entityWorldPos(pt);
        if (!pos) return;
        const px = (pos.wx / WORLD_SIZE) * W;
        const py = (pos.wz / WORLD_SIZE) * H;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (route?.closed !== false) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Destructible & Repairable Bridges (solid vs destroyed dashed red vs holo cyan)
    if (sim.mutators?.bridges !== false) {
      const bridges = worldSys?.bridges || sim.bridges || sim.map?.bridges || [];
      for (const br of bridges) {
        if (!br) continue;
        let x0;
        let y0;
        let x1;
        let y1;
        if (Array.isArray(br.tiles) && br.tiles.length > 0) {
          let minTx = Infinity;
          let minTz = Infinity;
          let maxTx = -Infinity;
          let maxTz = -Infinity;
          for (const t of br.tiles) {
            const tx = Array.isArray(t) ? t[0] : t.tx;
            const tz = Array.isArray(t) ? t[1] : t.tz;
            if (tx < minTx) minTx = tx;
            if (tz < minTz) minTz = tz;
            if (tx > maxTx) maxTx = tx;
            if (tz > maxTz) maxTz = tz;
          }
          x0 = ((minTx + 0.5) / MAP_SIZE) * W;
          y0 = ((minTz + 0.5) / MAP_SIZE) * H;
          x1 = ((maxTx + 0.5) / MAP_SIZE) * W;
          y1 = ((maxTz + 0.5) / MAP_SIZE) * H;
        } else {
          const tx = br.tx ?? Math.floor((br.wx ?? br.x ?? 0) / TILE_SIZE);
          const tz = br.tz ?? Math.floor((br.wz ?? br.z ?? 0) / TILE_SIZE);
          const len = Math.max(2, br.length ?? 6);
          const vertical = br.axis === 'z' || br.axis === 'vertical';
          x0 = ((tx + 0.5) / MAP_SIZE) * W;
          y0 = ((tz + 0.5) / MAP_SIZE) * H;
          x1 = (((vertical ? tx : tx + len - 1) + 0.5) / MAP_SIZE) * W;
          y1 = (((vertical ? tz + len - 1 : tz) + 0.5) / MAP_SIZE) * H;
        }

        const state = br.state || (br.destroyed ? 'destroyed' : br.holo ? 'holo' : 'intact');
        ctx.save();
        ctx.lineCap = 'butt';
        if (state === 'destroyed') {
          ctx.strokeStyle = 'rgba(255, 71, 87, 0.92)';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([3, 2.2]);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        } else if (state === 'holo') {
          const pulse = 0.7 + 0.3 * Math.sin(timeSec * 5.0);
          ctx.strokeStyle = `rgba(44, 246, 255, ${(0.38 * pulse).toFixed(2)})`;
          ctx.lineWidth = 6.0;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          ctx.strokeStyle = '#2cf6ff';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        } else {
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 5.0;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          ctx.strokeStyle = '#a4b5c6';
          ctx.lineWidth = 3.0;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  _drawExpansionFeatures(ctx, sim, fog, playerTeam, W, H, timeSec) {
    const worldSys = sim.world || sim.worldMechanics || null;
    const cacheSys = sim.caches || sim.cacheVaults || sim.cacheVaultSystem || null;

    // Garrison Strongpoints
    const garrisons = worldSys?.garrisons || sim.map?.garrisons || [];
    for (const g of garrisons) {
      const pos = this._entityWorldPos(g);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      const occ = g.occupants || g.garrison || [];
      const owner = g.team ?? g.owner ?? -1;
      if (owner !== playerTeam && !this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      ctx.fillStyle = '#111318';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillStyle = occ.length > 0 && owner >= 0 ? this._teamColorHex(sim, owner) : '#6f7f91';
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }

    // Waystations
    const waystations = worldSys?.waystations || sim.map?.waystations || [];
    for (const ws of waystations) {
      const pos = this._entityWorldPos(ws);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      const owner = ws.owner ?? ws.team ?? -1;
      if (owner !== playerTeam && !this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      ctx.fillStyle = '#111318';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillStyle = owner >= 0 ? this._teamColorHex(sim, owner) : '#d0dbe8';
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }

    // Guarded Corporate Vaults
    const vaults = cacheSys?.vaults || sim.map?.vaultSpawns || [];
    for (const v of vaults) {
      const pos = this._entityWorldPos(v);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      if (!v.exposed && !this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const cracked = Boolean(v.cracked || v.opened || v.looted);
      ctx.save();
      if (cracked) {
        ctx.strokeStyle = 'rgba(255, 159, 67, 0.45)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(px - 3, py - 3, 6, 6);
      } else {
        ctx.fillStyle = '#111318';
        ctx.fillRect(px - 4.2, py - 4.2, 8.4, 8.4);
        ctx.fillStyle = '#ff9f43';
        ctx.fillRect(px - 3.2, py - 3.2, 6.4, 6.4);
        ctx.fillStyle = '#111318';
        ctx.fillRect(px - 1.2, py - 1.2, 2.4, 2.4);
        const hasGuards = (v.guardCount ?? v.guardsAlive ?? (v.unlocked ? 0 : 1)) > 0;
        if (hasGuards) {
          ctx.fillStyle = '#ff4757';
          ctx.fillRect(px + 2, py - 4, 2.2, 2.2);
        }
      }
      ctx.restore();
    }

    // Neutral Tech Landmarks
    const landmarks = worldSys?.techLandmarks || sim.map?.techLandmarks || [];
    for (const l of landmarks) {
      const pos = this._entityWorldPos(l);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      const owner = l.owner ?? l.team ?? -1;
      if (owner < 0 && !this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const col = owner >= 0 ? this._teamColorHex(sim, owner) : '#2cf6ff';
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#111318';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.fillStyle = owner >= 0 ? '#ffffff' : '#f5c438';
      ctx.fillRect(px - 1.3, py - 1.3, 2.6, 2.6);
      ctx.restore();
    }

    // Sacred Resonators (strategic KOTH spires — always shown)
    const sacredSites = worldSys?.sacredSites || sim.map?.sacredSites || [];
    for (let i = 0; i < sacredSites.length; i++) {
      const s = sacredSites[i];
      const pos = this._entityWorldPos(s);
      if (!pos) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const owner = s.owner ?? s.team ?? -1;
      const col = owner >= 0 ? this._teamColorHex(sim, owner) : '#e2f7ff';
      const pulse = 0.65 + 0.35 * Math.sin(timeSec * 3.5 + i);

      ctx.save();
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.48 * pulse;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(px, py, 6.2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#111318';
      ctx.beginPath();
      ctx.moveTo(px, py - 4.3);
      ctx.lineTo(px + 3.8, py + 3.0);
      ctx.lineTo(px - 3.8, py + 3.0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(px, py - 3.2);
      ctx.lineTo(px + 2.7, py + 2.2);
      ctx.lineTo(px - 2.7, py + 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Supply Caches & Drop Pods
    const caches = cacheSys?.caches || cacheSys?.items || [];
    for (const c of caches) {
      if (!c || c.collected || c.pickedUp) continue;
      const pos = this._entityWorldPos(c);
      if (!pos) continue;
      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      if (!c.exposed && !this._isTileExplored(fog, tx, tz)) continue;
      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const isDecoy = c.type === 'voltaic_decoy' || c.armed;
      ctx.fillStyle = '#111318';
      ctx.fillRect(px - 2.4, py - 2.4, 4.8, 4.8);
      ctx.fillStyle = isDecoy ? '#ff4757' : '#a8ff4a';
      ctx.fillRect(px - 1.5, py - 1.5, 3.0, 3.0);
    }

    // Live Moving Maglev Train Blip
    const train = worldSys?.maglevTrain || sim.maglevTrain || null;
    if (train) {
      const pos = this._entityWorldPos(train);
      if (pos) {
        const px = (pos.wx / WORLD_SIZE) * W;
        const py = (pos.wz / WORLD_SIZE) * H;
        const ang = train.angle ?? train.heading ?? Math.atan2(train.vz || 0, train.vx || 1);
        const derailed = Boolean(train.derailed || train.stalled);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(ang);
        ctx.fillStyle = '#111318';
        ctx.fillRect(-6, -2.8, 12, 5.6);
        ctx.fillStyle = derailed ? '#ff4757' : '#f5b93b';
        ctx.fillRect(-5, -1.8, 10, 3.6);
        ctx.fillStyle = derailed ? '#ffd2d6' : '#2cf6ff';
        ctx.fillRect(2.2, -1.3, 2.5, 2.6);
        ctx.restore();
      }
    }
  }

  _drawExpansionRelics(ctx, sim, fog, playerTeam, W, H, timeSec) {
    const relicSys = sim.relics || sim.relicSystem || null;
    const relics = relicSys?.relics || relicSys?.cores || [];
    if (!Array.isArray(relics) || relics.length === 0) return;

    const unitById = new Map();
    for (const u of sim.units || []) {
      if (u && !u.dead) unitById.set(u.id, u);
    }
    const bldgById = new Map();
    for (const b of sim.buildings || []) {
      if (b && !b.dead) bldgById.set(b.id, b);
    }

    for (let i = 0; i < relics.length; i++) {
      const r = relics[i];
      if (!r) continue;
      let pos = null;
      const isCarried = r.carrierId != null;
      const isSocketed = r.socketBuildingId != null;

      if (isCarried) {
        pos = this._entityWorldPos(unitById.get(r.carrierId)) || this._entityWorldPos(r);
      } else if (isSocketed) {
        pos = this._entityWorldPos(bldgById.get(r.socketBuildingId)) || this._entityWorldPos(r);
      } else {
        pos = this._entityWorldPos(r);
      }
      if (!pos) continue;

      const tx = Math.floor(pos.wx / TILE_SIZE);
      const tz = Math.floor(pos.wz / TILE_SIZE);
      const globalReveal = isCarried || Boolean(r.exposed) || (r.revealAt != null && (sim.time || 0) >= r.revealAt);
      const friendlySocket = isSocketed && r.socketTeam >= 0 && this._isFriendlyTeam(sim, r.socketTeam);
      if (!globalReveal && !friendlySocket && !this._isTileExplored(fog, tx, tz)) continue;

      const px = (pos.wx / WORLD_SIZE) * W;
      const py = (pos.wz / WORLD_SIZE) * H;
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 5.2 + i * 1.1);

      ctx.save();
      if (isCarried) {
        // Expanding carrier beacon visible through Fog of War
        const ringPhase = (timeSec * 1.15 + i * 0.25) % 1;
        const cTeam = r.carrierTeam ?? unitById.get(r.carrierId)?.team ?? -1;
        const ringCol = cTeam >= 0 ? this._teamColorHex(sim, cTeam) : '#2cf6ff';
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = (1 - ringPhase) * 0.92;
        ctx.beginPath();
        ctx.arc(px, py, 4.5 + ringPhase * 12.0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.strokeStyle = ringCol;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(px, py, 6.2, 0, Math.PI * 2);
        ctx.stroke();
      } else if (!isSocketed) {
        // Pulsing ground Singularity Core halo
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = 0.38 + 0.45 * pulse;
        ctx.beginPath();
        ctx.arc(px, py, 5.5 + pulse * 3.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const sCol = r.socketTeam >= 0 ? this._teamColorHex(sim, r.socketTeam) : '#ffe066';
        ctx.strokeStyle = sCol;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 5.4, 0, Math.PI * 2);
        ctx.stroke();
      }

      const d = isCarried ? 4.8 : 4.2 + pulse * 0.7;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(px, py - d);
      ctx.lineTo(px + d, py);
      ctx.lineTo(px, py + d);
      ctx.lineTo(px - d, py);
      ctx.closePath();
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.fillStyle = isCarried ? '#ffffff' : '#ffe066';
      ctx.fill();
      ctx.strokeStyle = isCarried ? '#2cf6ff' : '#f5b93b';
      ctx.lineWidth = 1.0;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawOrbitalWarning(ctx, sim, W, H, timeSec) {
    const d = sim.disasters || sim.disasterSystem || null;
    if (!d) return;
    const vis = typeof d.getVisualState === 'function' ? d.getVisualState() : d;
    const phase = vis.phase || d.phase || 'idle';
    const type = vis.activeType || vis.type || vis.kind || d.activeType || '';
    const isOrbital = phase === 'warning' || (phase === 'impact' && (type === 'orbital' || type === '' || vis.impactTarget)) || Boolean(vis.reentryWarning);
    if (!isOrbital) return;

    const target = vis.impactTarget || d.impactTarget || (vis.wx != null ? vis : null);
    const pos = this._entityWorldPos(target);
    if (!pos) return;

    const px = (pos.wx / WORLD_SIZE) * W;
    const py = (pos.wz / WORLD_SIZE) * H;
    const worldRadius = Math.max(4, Number(vis.radius ?? target?.radius ?? 11.5) * TILE_SIZE * 0.5);
    const pr = Math.max(7, (worldRadius / WORLD_SIZE) * W);

    // Ballistic entry corridor
    const startPos = this._entityWorldPos(vis.corridorStart || vis.freighterStart) || {
      wx: pos.wx - 70,
      wz: pos.wz - 52,
    };
    const sx = (startPos.wx / WORLD_SIZE) * W;
    const sy = (startPos.wz / WORLD_SIZE) * H;
    const dx = px - sx;
    const dy = py - sy;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const halfW = pr * 0.75;

    ctx.save();
    // Corridor cone fill
    ctx.fillStyle = 'rgba(232, 76, 61, 0.16)';
    ctx.beginPath();
    ctx.moveTo(sx + nx * halfW * 1.4, sy + ny * halfW * 1.4);
    ctx.lineTo(px + nx * halfW, py + ny * halfW);
    ctx.lineTo(px - nx * halfW, py - ny * halfW);
    ctx.lineTo(sx - nx * halfW * 1.4, sy - ny * halfW * 1.4);
    ctx.closePath();
    ctx.fill();

    // Animated ballistic centerline
    ctx.strokeStyle = '#ffae2b';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.lineDashOffset = -(timeSec * 28);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pulsing blast radius reticle
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 8.0);
    ctx.fillStyle = `rgba(255, 71, 87, ${(0.14 + 0.14 * pulse).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = pulse > 0.5 ? '#ff4757' : '#f5b93b';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crosshair ticks
    const tick = pr + 4;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(px - tick, py);
    ctx.lineTo(px - pr * 0.35, py);
    ctx.moveTo(px + pr * 0.35, py);
    ctx.lineTo(px + tick, py);
    ctx.moveTo(px, py - tick);
    ctx.lineTo(px, py - pr * 0.35);
    ctx.moveTo(px, py + pr * 0.35);
    ctx.lineTo(px, py + tick);
    ctx.stroke();
    ctx.restore();
  }

  _drawIonStormStatic(ctx, W, H, timeSec) {
    ctx.save();
    // Subtle violet-cyan electromagnetic scanline tint
    ctx.fillStyle = 'rgba(130, 52, 220, 0.12)';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(44, 246, 255, 0.08)';
    for (let y = 0; y < H; y += 3) {
      if (((y + Math.floor(timeSec * 36)) % 6) < 2) {
        ctx.fillRect(0, y, W, 1);
      }
    }

    // Travelling EM interference glitch bars
    const seedBase = Math.floor(timeSec * 18);
    for (let i = 0; i < 6; i++) {
      const h = ((seedBase * 37 + i * 73) % 997) / 997;
      const y = h * H;
      const bandH = 1.5 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(200, 66, 255, 0.24)' : 'rgba(44, 246, 255, 0.24)';
      ctx.fillRect(0, y, W, bandH);
    }

    // Crisp sparse EM noise speckles
    ctx.fillStyle = 'rgba(220, 248, 255, 0.28)';
    for (let i = 0; i < 24; i++) {
      const rx = ((seedBase * 131 + i * 193) % 991) / 991;
      const ry = ((seedBase * 257 + i * 97) % 983) / 983;
      ctx.fillRect(rx * W, ry * H, 2, 1);
    }
    ctx.restore();
  }

  _isFriendlyTeam(sim, teamId) {
    const playerTeam = sim.localTeam ?? sim.playerTeam ?? 0;
    if (teamId === playerTeam) return true;
    if (typeof sim.isEnemyTeam === 'function') return !sim.isEnemyTeam(playerTeam, teamId);
    const pAll = sim.teams?.[playerTeam]?.allianceTeam;
    const oAll = sim.teams?.[teamId]?.allianceTeam;
    if (pAll !== undefined && oAll !== undefined) return pAll === oAll;
    return false;
  }

  _teamColorHex(sim, team) {
    const teams = Array.isArray(sim?.teams) ? sim.teams : [];
    const teamObj = teams[team] || sim.players?.[team] || null;
    const defaultFaction = team === 1 ? 'glassbone' : team === 2 ? 'chitin' : 'ironbloom';
    const faction = teamObj?.faction || defaultFaction;
    const isTwoPlayerDistinct =
      teams.length <= 2 &&
      (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));
    if (isTwoPlayerDistinct && team <= 1) {
      return PALETTE.factions[faction]?.primaryHex || (team === 0 ? '#e25236' : '#2b9bf0');
    }
    return getTeamColor(teamObj?.colorIndex ?? team).primaryHex;
  }

  _drawRadarSweep(ctx, cx, cy, pr, sweepAngle, alpha = 1.0) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    // Subtle dark-teal radar scope disc
    ctx.fillStyle = 'rgba(20, 195, 220, 0.10)';
    ctx.beginPath();
    ctx.arc(cx, cy, pr, 0, Math.PI * 2);
    ctx.fill();

    // ~72 deg exponential phosphor afterglow wedge trailing behind clockwise beam
    const wedgeSpan = 1.26;
    const steps = 8;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const a0 = sweepAngle - t1 * wedgeSpan;
      const a1 = sweepAngle - t0 * wedgeSpan;
      const wAlpha = Math.exp(-t0 * 3.1) * 0.36;
      ctx.fillStyle = `rgba(44, 246, 255, ${wAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, pr, a0, a1);
      ctx.closePath();
      ctx.fill();
    }

    // Concentric range rings at 0.33, 0.66 (subtle) and 1.0 (crisp perimeter)
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.36)';
    ctx.lineWidth = 0.85;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.arc(cx, cy, pr * 0.33, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, pr * 0.66, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Faint tactical crosshair axes
    ctx.strokeStyle = 'rgba(44, 246, 255, 0.24)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - pr, cy);
    ctx.lineTo(cx - pr * 0.14, cy);
    ctx.moveTo(cx + pr * 0.14, cy);
    ctx.lineTo(cx + pr, cy);
    ctx.moveTo(cx, cy - pr);
    ctx.lineTo(cx, cy - pr * 0.14);
    ctx.moveTo(cx, cy + pr * 0.14);
    ctx.lineTo(cx, cy + pr);
    ctx.stroke();

    // Outer perimeter ring
    ctx.strokeStyle = '#2cf6ff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, pr, 0, Math.PI * 2);
    ctx.stroke();

    // Single-radius leading scan beam (center -> perimeter)
    ctx.strokeStyle = '#d6ffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(sweepAngle) * pr, cy + Math.sin(sweepAngle) * pr);
    ctx.stroke();

    // Center lock dot
    ctx.fillStyle = '#d6ffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawCameraFrustum(ctx, camera, W, H) {
    if (!camera) return;
    let corners = null;
    if (typeof camera.getFrustumGroundQuad === 'function') {
      corners = camera.getFrustumGroundQuad();
    } else if (typeof camera.getGroundFrustumCorners === 'function') {
      corners = camera.getGroundFrustumCorners();
    } else if (camera.invViewProj) {
      const ndcCorners = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ];
      corners = [];
      for (const [nx, ny] of ndcCorners) {
        const ray = unprojectRay(nx, ny, camera.invViewProj);
        const hit = rayIntersectsPlane(ray, 0);
        if (hit) {
          corners.push([
            clamp(hit[0], -20, WORLD_SIZE + 20),
            clamp(hit[2], -20, WORLD_SIZE + 20),
          ]);
        }
      }
    }

    if (!corners || corners.length < 3) return;

    ctx.save();
    ctx.beginPath();
    corners.forEach(([wx, wz], i) => {
      const px = (wx / WORLD_SIZE) * W;
      const py = (wz / WORLD_SIZE) * H;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();

    ctx.strokeStyle = 'rgba(17, 19, 24, 0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
}
