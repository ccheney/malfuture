/**
 * Tactical Minimap Controller.
 * Renders terrain biomes, Vitrix crystal blooms, Fog of War shroud, team units/buildings,
 * alert ping rings, and live white camera frustum trapezoid.
 */
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE, clamp, unprojectRay, rayIntersectsPlane } from '../engine/math.js';
import { PALETTE } from '../assets/palette.js';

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
};

export class MinimapController {
  constructor(canvas, { onPanCamera, onIssueMove } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPanCamera = onPanCamera || (() => {});
    this.onIssueMove = onIssueMove || (() => {});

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
  }

  _bakeTerrain(sim) {
    const mapKey = sim.map?.id || sim.mapId || sim.mapName || sim.seed || 'default';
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
    const playerTeam = sim.playerTeam ?? 0;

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
          const isVoltaic = v === 2 || v === 'voltaic';
          if (isVoltaic) {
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

    // Buildings
    const buildings = sim.buildings || [];
    for (const b of buildings) {
      if (!b || b.hp <= 0 || b.dead) continue;
      const btx = b.tx ?? Math.floor((b.wx ?? b.x ?? 0) / TILE_SIZE);
      const btz = b.tz ?? Math.floor((b.wz ?? b.z ?? 0) / TILE_SIZE);
      const bw = b.w ?? 2;
      const bh = b.h ?? 2;
      if (b.team !== playerTeam && fog) {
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
      if (u.team !== playerTeam && fog && fog[tz * MAP_SIZE + tx] < 2) continue;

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
      ctx.fillStyle = sn.owner === 0 ? '#a8ff4a' : sn.owner === 1 ? '#ff463d' : '#f5c438';
      ctx.fill();
      ctx.restore();
    }

    // Pulsing cyan Recon Sweep zones
    const reconZones = sim.reconZones || [];
    for (const z of reconZones) {
      if (!z || (z.life != null && z.life <= 0)) continue;
      if (z.team != null && z.team !== playerTeam) continue;
      const rx = ((z.x ?? z.wx ?? 0) / WORLD_SIZE) * W;
      const ry = ((z.z ?? z.wz ?? 0) / WORLD_SIZE) * H;
      const worldR = z.radius ?? ((z.radiusTiles ?? 13) * TILE_SIZE);
      const pr = Math.max(6, (worldR / WORLD_SIZE) * W);
      const pulse = (timeSec * 0.85) % 1;

      ctx.save();
      ctx.fillStyle = 'rgba(44, 246, 255, 0.14)';
      ctx.beginPath();
      ctx.arc(rx, ry, pr, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(rx, ry, pr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.globalAlpha = 1 - pulse;
      ctx.strokeStyle = '#c6ffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rx, ry, pr * (0.25 + 0.75 * pulse), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Orbiting LEO Satellite Ground-Track & Footprint
    const sat = sim.orbitalSat;
    if (sat && sat.active) {
      const x0 = (sat.startX / WORLD_SIZE) * W;
      const y0 = (sat.startZ / WORLD_SIZE) * H;
      const x1 = (sat.endX / WORLD_SIZE) * W;
      const y1 = (sat.endZ / WORLD_SIZE) * H;
      const sx = (sat.x / WORLD_SIZE) * W;
      const sy = (sat.z / WORLD_SIZE) * H;
      const worldR = ((sim.teams?.[playerTeam]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles) || 22) * TILE_SIZE;
      const pr = Math.max(8, (worldR / WORLD_SIZE) * W);

      ctx.save();
      ctx.strokeStyle = 'rgba(44, 246, 255, 0.38)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(44, 246, 255, 0.12)';
      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, pr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#c6ffff';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Alert ping rings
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

    // Camera view trapezoid
    this._drawCameraFrustum(ctx, camera, W, H);
  }

  _teamColorHex(sim, team) {
    const teamObj = sim.teams?.[team] || sim.players?.[team];
    const faction = teamObj?.faction || (team === 0 ? 'ironbloom' : 'glassbone');
    return PALETTE.factions[faction]?.primaryHex || (team === 0 ? '#e25236' : '#2b9bf0');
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
