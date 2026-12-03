/**
 * Shader program compilation, MRT G-Buffer / Bloom / RT-GI render targets,
 * model library normalization, and map data texture uploads.
 */

import { TILE_SIZE, MAP_SIZE, clamp } from '../math.js';
import { PALETTE } from '../../assets/palette.js';
import { WAVE5_LIGHT_EMITTERS } from '../../assets/cityPropsWave5.js';
import {
  VERTEX_STRIDE_FLOATS,
  acquireProgram,
  bindVertexLayout,
  uploadMesh,
  createTexture2D,
  createFramebuffer,
} from '../gl.js';
import {
  SHADOW_DEPTH_VS,
  SHADOW_DEPTH_FS,
  SHADOW_INSTANCED_VS,
  TERRAIN_CEL_VS,
  TERRAIN_CEL_FS,
  MESH_CEL_VS,
  MESH_CEL_FS,
  PROP_INSTANCED_VS,
  PROP_INSTANCED_FS,
  CRYSTAL_INSTANCED_VS,
  CRYSTAL_INSTANCED_FS,
  FULLSCREEN_VS,
  BLOOM_BLUR_FS,
  RT_GI_FS,
  RT_BLUR_FS,
  COMPOSITE_FS,
  FX_OVERLAY_VS,
  FX_OVERLAY_FS,
  SIGNAGE_VS,
  SIGNAGE_FS,
} from '../shaders.js';

export const SHADOW_RES = 2048;
export const MAX_CRYSTAL_INSTANCES = MAP_SIZE * MAP_SIZE;
export const MAX_POINT_LIGHTS = 24;
export const MAX_PARTICLES = 900;

export const NON_BUILDING_PROP_TYPES = new Set([
  'streetLamp',
  'parkedCar',
  'cyberFence',
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'rockCrag',
  'acidIslet',
  'cyberCrateCluster',
  'pipeBridge',
]);

export const isCityBuildingProp = (type) => Boolean(type && !NON_BUILDING_PROP_TYPES.has(type));

// AoE4-style unit-to-building visual scaling on the battlefield (sidebar UI icons keep 1.0x)
export const UNIT_VISUAL_SCALE = {
  droid: 0.54,
  rocket: 0.54,
  engineer: 0.54,
  purge: 0.56,
  scout: 0.62,
  harvester: 0.66,
  salvager: 0.68,
  flamer: 0.66,
  tank: 0.66,
  skimmer: 0.66,
  towrig: 0.68,
  siege: 0.74,
  railgun: 0.74,
  empwalker: 0.74,
  swarmer: 0.74,
  mcv: 0.76,
  gunship: 0.74,
  leviathan: 0.88,
};

export function getUnitVisualScale(type) {
  return UNIT_VISUAL_SCALE[type] ?? 0.66;
}

export const TILE_COLOR_MAP = {
  0: PALETTE.terrain.dirt,
  1: PALETTE.terrain.concrete,
  2: PALETTE.terrain.asphalt,
  3: PALETTE.terrain.marsh,
  4: PALETTE.terrain.seep,
  5: PALETTE.terrain.cliff,
  6: PALETTE.terrain.water,
  7: PALETTE.terrain.ford,
  8: PALETTE.terrain.ramp,
  dirt: PALETTE.terrain.dirt,
  dirtDark: PALETTE.terrain.dirtDark,
  concrete: PALETTE.terrain.concrete,
  concreteLight: PALETTE.terrain.concreteLight,
  asphalt: PALETTE.terrain.asphalt,
  marsh: PALETTE.terrain.marsh,
  seep: PALETTE.terrain.seep,
  cliff: PALETTE.terrain.cliff,
  water: PALETTE.terrain.water,
  ford: PALETTE.terrain.ford,
  ramp: PALETTE.terrain.ramp,
};

export function normalizeTileKind(tile) {
  if (typeof tile === 'string') return tile;
  switch (tile) {
    case 1:
      return 'concrete';
    case 2:
      return 'asphalt';
    case 3:
      return 'marsh';
    case 4:
      return 'seep';
    case 5:
      return 'cliff';
    case 6:
      return 'water';
    case 7:
      return 'ford';
    case 8:
      return 'ramp';
    default:
      return 'dirt';
  }
}

export function getFactionColors(faction) {
  const f = PALETTE.factions[faction] || PALETTE.factions.ironbloom;
  return {
    primary: f.primary,
    secondary: f.secondary,
    accent: f.accent,
    glow: f.glow || f.secondary,
  };
}

/**
 * Normalize an encoded integer entity id into (0, 1] suitable for both RGBA16F and RGBA8 RT1.
 * Strictly > 0.0 (terrain reserves 0.0).
 */
export function encodeObjectId(index) {
  const slot = 1 + (index % 254);
  return slot / 255.0;
}

/**
 * Return shader program descriptor list for ComicRenderer (used by both sync and async compilation).
 * @returns {Array<{ key: string, vs: string, fs: string }>}
 */
export function getRendererProgramSpecs() {
  return [
    { key: 'shadowDepth', vs: SHADOW_DEPTH_VS, fs: SHADOW_DEPTH_FS },
    { key: 'shadowInstanced', vs: SHADOW_INSTANCED_VS, fs: SHADOW_DEPTH_FS },
    { key: 'terrainCel', vs: TERRAIN_CEL_VS, fs: TERRAIN_CEL_FS },
    { key: 'meshCel', vs: MESH_CEL_VS, fs: MESH_CEL_FS },
    { key: 'propInstanced', vs: PROP_INSTANCED_VS, fs: PROP_INSTANCED_FS },
    { key: 'crystalInstanced', vs: CRYSTAL_INSTANCED_VS, fs: CRYSTAL_INSTANCED_FS },
    { key: 'bloomBlur', vs: FULLSCREEN_VS, fs: BLOOM_BLUR_FS },
    { key: 'rtGi', vs: FULLSCREEN_VS, fs: RT_GI_FS },
    { key: 'rtBlur', vs: FULLSCREEN_VS, fs: RT_BLUR_FS },
    { key: 'composite', vs: FULLSCREEN_VS, fs: COMPOSITE_FS },
    { key: 'fxOverlay', vs: FX_OVERLAY_VS, fs: FX_OVERLAY_FS },
    { key: 'signage', vs: SIGNAGE_VS, fs: SIGNAGE_FS },
  ];
}

/**
 * Compile all WebGL2 shader programs used by ComicRenderer via per-context ShaderRegistry.
 */
export function createRendererPrograms(gl) {
  const programs = Object.create(null);
  for (const spec of getRendererProgramSpecs()) {
    programs[spec.key] = acquireProgram(gl, spec.vs, spec.fs);
  }
  return programs;
}

// District neon palettes matching resolveBuildingPalette() in shaders.js
const STYLE_NEONS = [
  [1.0, 0.18, 0.62, 0.18, 0.94, 1.0], // 0: Neo-Tokyo Magenta
  [1.0, 0.66, 0.18, 1.0, 0.92, 0.62], // 1: Brutalist Terracotta
  [0.2, 0.96, 0.56, 0.1, 0.8, 0.78], // 2: Bio-Corp Ceramic
  [1.0, 0.22, 0.28, 1.0, 0.52, 0.14], // 3: Syndicate Crimson
  [0.22, 0.6, 1.0, 0.82, 0.96, 1.0], // 4: Arcology Cobalt
  [0.76, 1.0, 0.22, 1.0, 0.68, 0.14], // 5: Acid Ochre Yard
  [0.68, 0.32, 1.0, 1.0, 0.36, 0.56], // 6: Ultraviolet Market
  [1.0, 0.82, 0.28, 0.28, 0.9, 0.88], // 7: Chalk Solar-Tech
  [1.0, 0.42, 0.12, 0.34, 0.95, 0.68], // 8: Verdigris Foundry
  [0.95, 0.18, 0.24, 0.34, 0.72, 1.0], // 9: Stealth Blacknet
];

const STATIC_CITY_GLOW_SPECS = {
  ...WAVE5_LIGHT_EMITTERS,
  megaTower: { r: 0.28, g: 0.9, b: 1.0, intensity: 1.25 },
  cyberSpire: { r: 0.96, g: 0.28, b: 0.78, intensity: 1.35 },
  holoMall: { r: 0.34, g: 0.88, b: 1.0, intensity: 1.15 },
  neonBillboardStack: { r: 1.0, g: 0.42, b: 0.78, intensity: 1.2 },
  vertSignTower: { r: 1.0, g: 0.56, b: 0.24, intensity: 1.15 },
  nightMarketBazaar: { r: 1.0, g: 0.72, b: 0.26, intensity: 1.05 },
  holoBillboard: { r: 0.3, g: 0.94, b: 1.0, intensity: 0.9 },
  neonSign: { r: 1.0, g: 0.32, b: 0.68, intensity: 0.85 },
  streetLamp: { r: 1.0, g: 0.78, b: 0.38, intensity: 0.45 },
  ramenArcade: { r: 1.0, g: 0.62, b: 0.25, intensity: 1.05 },
  transitArcade: { r: 0.35, g: 0.88, b: 1.0, intensity: 1.0 },
  skylineCitadel: { r: 0.36, g: 0.86, b: 1.0, intensity: 1.25 },
  corpPyramid: { r: 1.0, g: 0.44, b: 0.76, intensity: 1.25 },
  skybridgeTwin: { r: 0.32, g: 0.92, b: 1.0, intensity: 1.15 },
  dataMonolith: { r: 0.28, g: 0.94, b: 0.96, intensity: 1.1 },
  holoMonument: { r: 0.32, g: 0.94, b: 1.0, intensity: 1.05 },
  neoPagoda: { r: 1.0, g: 0.38, b: 0.46, intensity: 1.05 },
  cantileverPlaza: { r: 1.0, g: 0.7, b: 0.3, intensity: 0.95 },
  serverVault: { r: 0.28, g: 0.84, b: 1.0, intensity: 0.95 },
  commsRelayTower: { r: 1.0, g: 0.48, b: 0.32, intensity: 0.9 },
  monorailGantry: { r: 0.35, g: 0.88, b: 1.0, intensity: 0.85 },
  habBlock: { r: 1.0, g: 0.74, b: 0.4, intensity: 0.75 },
  arcologyBlock: { r: 0.4, g: 0.86, b: 1.0, intensity: 0.85 },
  megaplexBlock: { r: 0.98, g: 0.46, b: 0.74, intensity: 0.9 },
  neonShantyStack: { r: 1.0, g: 0.68, b: 0.28, intensity: 0.8 },
};

export const programsAndBuffersMethods = {
  /**
   * Register/upload modelLibrary meshes (accepts either pre-uploaded VAOs or raw vertex/index arrays).
   */
  setModelLibrary(modelLibrary) {
    this.modelLibrary = modelLibrary;
    this._iconCache = {};
    if (!modelLibrary) return;

    const computeBoundsFromParts = (parts) => {
      let minX = Infinity,
        minY = Infinity,
        minZ = Infinity;
      let maxX = -Infinity,
        maxY = -Infinity,
        maxZ = -Infinity;
      const pivotByRole = new Map();
      for (const p of parts) {
        if (p && p.role) pivotByRole.set(p.role, p.pivot || [0, 0, 0]);
      }
      for (const p of parts) {
        if (!p) continue;
        const pv = p.pivot || [0, 0, 0];
        const ppv = p.parent ? pivotByRole.get(p.parent) || [0, 0, 0] : [0, 0, 0];
        const ox = pv[0] + ppv[0];
        const oy = pv[1] + ppv[1];
        const oz = pv[2] + ppv[2];
        const pb = p.bounds || p.mesh?.bounds;
        if (pb) {
          if (pb.minX + ox < minX) minX = pb.minX + ox;
          if (pb.maxX + ox > maxX) maxX = pb.maxX + ox;
          if (pb.minY + oy < minY) minY = pb.minY + oy;
          if (pb.maxY + oy > maxY) maxY = pb.maxY + oy;
          if (pb.minZ + oz < minZ) minZ = pb.minZ + oz;
          if (pb.maxZ + oz > maxZ) maxZ = pb.maxZ + oz;
          continue;
        }
        const verts = p.vertices || p.mesh?.vertices;
        if (!verts || verts.length < VERTEX_STRIDE_FLOATS) continue;
        for (let i = 0; i < verts.length; i += VERTEX_STRIDE_FLOATS) {
          const x = verts[i] + ox;
          const y = verts[i + 1] + oy;
          const z = verts[i + 2] + oz;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;
        }
      }
      if (!Number.isFinite(minX)) return null;
      return { minX, minY, minZ, maxX, maxY, maxZ };
    };

    const normalizeParts = (item) => {
      if (!item) return null;
      if (Array.isArray(item.parts)) {
        const parts = item.parts.map((part) => {
          const base = part.mesh ? { ...part, ...part.mesh } : part;
          const uploaded = base.vao ? base : { ...base, ...uploadMesh(this.gl, base) };
          if (!uploaded.vertices && base.vertices) uploaded.vertices = base.vertices;
          return uploaded;
        });
        const bounds = item.bounds || computeBoundsFromParts(parts);
        return { ...item, parts, bounds };
      }
      if (item.parts && typeof item.parts === 'object') {
        const order = {
          body: 0,
          turret: 1,
          barrel: 2,
          scoop: 3,
          cargo: 4,
          radar: 5,
          crane: 6,
          ring: 7,
          beacon: 8,
          crystal: 9,
          legL: 10,
          legR: 11,
          rotor: 12,
        };
        const entries = Object.entries(item.parts).sort((a, b) => (order[a[0]] ?? 99) - (order[b[0]] ?? 99));
        const parts = entries.map(([role, part]) => {
          const rawMesh = part.mesh || part;
          const uploaded = rawMesh.vao ? rawMesh : uploadMesh(this.gl, rawMesh);
          return {
            ...uploaded,
            vertices: rawMesh.vertices || uploaded.vertices || null,
            role,
            pivot: part.pivot || [0, 0, 0],
            parent: part.parent || null,
          };
        });
        const bounds = item.bounds || computeBoundsFromParts(parts);
        return { ...item, parts, bounds };
      }
      if (!item.vao && item.vertices && item.indices) {
        return { ...item, ...uploadMesh(this.gl, item) };
      }
      return item;
    };

    const mergedModels = { ...(modelLibrary.models || {}) };
    for (const groupKey of ['buildings', 'units']) {
      if (modelLibrary[groupKey]) {
        for (const [key, entry] of Object.entries(modelLibrary[groupKey])) {
          const norm = normalizeParts(entry);
          modelLibrary[groupKey][key] = norm;
          mergedModels[key] = norm;
        }
      }
    }
    for (const key of Object.keys(mergedModels)) {
      mergedModels[key] = normalizeParts(mergedModels[key]);
    }
    modelLibrary.models = mergedModels;

    for (const facGroupKey of ['buildingsByFaction', 'unitsByFaction']) {
      const byFaction = modelLibrary[facGroupKey];
      if (!byFaction || typeof byFaction !== 'object') continue;
      for (const facKey of Object.keys(byFaction)) {
        const mapObj = byFaction[facKey];
        if (!mapObj || typeof mapObj !== 'object') continue;
        for (const [id, entry] of Object.entries(mapObj)) {
          mapObj[id] = normalizeParts(entry);
        }
      }
    }

    if (modelLibrary.crystals) {
      for (const key of Object.keys(modelLibrary.crystals)) {
        const entry = modelLibrary.crystals[key];
        if (Array.isArray(entry)) {
          modelLibrary.crystals[key] = entry.map((m) => normalizeParts(m));
        } else {
          modelLibrary.crystals[key] = normalizeParts(entry);
        }
      }
    }
    for (const group of ['props', 'ambient', 'debris', 'wave2', 'features']) {
      if (modelLibrary[group]) {
        for (const key of Object.keys(modelLibrary[group])) {
          modelLibrary[group][key] = normalizeParts(modelLibrary[group][key]);
        }
      }
    }

    this._setupCrystalInstancing();
    this._rebuildPropBatches();
    this._setupAmbientBatches();
    this._setupDebrisBatches();
    this.expansionRenderer?.setModelLibrary(modelLibrary);
    this.wave2Renderer?.setModels?.(modelLibrary);
  },

  _createInstancedVao(mesh, instVbo) {
    const gl = this.gl;
    if (!mesh || !mesh.vao) return null;
    const instVao = gl.createVertexArray();
    gl.bindVertexArray(instVao);

    if (mesh.vbo) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
      bindVertexLayout(gl);
    }

    if (mesh.ebo) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ebo);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(5, 1);

    gl.enableVertexAttribArray(6);
    gl.vertexAttribPointer(6, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(6, 1);

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    return instVao;
  },

  _initShadowMap() {
    const gl = this.gl;
    this.shadowDepthTex = createTexture2D(
      gl,
      SHADOW_RES,
      SHADOW_RES,
      gl.DEPTH_COMPONENT24,
      gl.DEPTH_COMPONENT,
      gl.UNSIGNED_INT,
      null,
      {
        minFilter: gl.NEAREST,
        magFilter: gl.NEAREST,
        wrapS: gl.CLAMP_TO_EDGE,
        wrapT: gl.CLAMP_TO_EDGE,
      }
    );
    this.shadowFbo = createFramebuffer(gl, {
      colorAttachments: [],
      depthAttachment: this.shadowDepthTex,
    });
  },

  _disposeRenderTargets() {
    const gl = this.gl;
    if (this.gbuffer) {
      gl.deleteFramebuffer(this.gbuffer.fbo);
      gl.deleteTexture(this.gbuffer.rt0);
      gl.deleteTexture(this.gbuffer.rt1);
      gl.deleteTexture(this.gbuffer.rt2);
      gl.deleteRenderbuffer(this.gbuffer.depthRbo);
      this.gbuffer = null;
    }
    if (this.bloom) {
      gl.deleteFramebuffer(this.bloom.fboA);
      gl.deleteFramebuffer(this.bloom.fboB);
      gl.deleteTexture(this.bloom.texA);
      gl.deleteTexture(this.bloom.texB);
      this.bloom = null;
    }
    if (this.rtgi) {
      gl.deleteFramebuffer(this.rtgi.fboA);
      gl.deleteFramebuffer(this.rtgi.fboB);
      gl.deleteTexture(this.rtgi.texA);
      gl.deleteTexture(this.rtgi.texB);
      this.rtgi = null;
    }
  },

  _initRenderTargets(w, h) {
    const gl = this.gl;
    this._disposeRenderTargets();

    // Preserve floating-point headroom across MRT emissive, bloom & RT-GI when HDR is active
    const useHdrFloat = Boolean(this.hdrActive && gl._caps?.colorBufferFloat && gl._caps?.floatLinear);
    const useFloatRt0 = Boolean(useHdrFloat && this.graphics?.quality !== 'low');

    const rt0 = useFloatRt0
      ? createTexture2D(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        })
      : createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        });

    // RT1: RGBA16F when EXT_color_buffer_float is available, else clean RGBA8 packed fallback
    const rt1 = this.hasFloatRT1
      ? createTexture2D(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, {
          minFilter: gl.NEAREST,
          magFilter: gl.NEAREST,
        })
      : createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
          minFilter: gl.NEAREST,
          magFilter: gl.NEAREST,
        });

    const rt2 = useHdrFloat
      ? createTexture2D(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, null, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        })
      : createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
          minFilter: gl.LINEAR,
          magFilter: gl.LINEAR,
        });

    const depthRbo = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthRbo);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);

    const gbufferFbo = createFramebuffer(gl, {
      colorAttachments: [rt0, rt1, rt2],
      depthRenderbuffer: depthRbo,
    });

    this.gbuffer = { fbo: gbufferFbo, rt0, rt1, rt2, depthRbo, width: w, height: h, floatHdr: useHdrFloat };

    const bw = Math.max(1, Math.floor(w / 2));
    const bh = Math.max(1, Math.floor(h / 2));
    const bloomIntFmt = useHdrFloat ? gl.RGBA16F : gl.RGBA8;
    const bloomType = useHdrFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    const texA = createTexture2D(gl, bw, bh, bloomIntFmt, gl.RGBA, bloomType, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
    });
    const texB = createTexture2D(gl, bw, bh, bloomIntFmt, gl.RGBA, bloomType, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
    });
    const fboA = createFramebuffer(gl, { colorAttachments: [texA] });
    const fboB = createFramebuffer(gl, { colorAttachments: [texB] });

    this.bloom = { fboA, fboB, texA, texB, width: bw, height: bh };

    const rtTexA = createTexture2D(gl, bw, bh, bloomIntFmt, gl.RGBA, bloomType, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    const rtTexB = createTexture2D(gl, bw, bh, bloomIntFmt, gl.RGBA, bloomType, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    const rtFboA = createFramebuffer(gl, { colorAttachments: [rtTexA] });
    const rtFboB = createFramebuffer(gl, { colorAttachments: [rtTexB] });
    this.rtgi = { fboA: rtFboA, fboB: rtFboB, texA: rtTexA, texB: rtTexB, width: bw, height: bh };
  },

  _uploadMapTex(tex, pixels, w, h) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindTexture(gl.TEXTURE_2D, null);
  },

  _buildAndUploadCityGlowTex(map) {
    if (!this.cityGlowTex || !this._cityGlowPixels) return;
    const W = this.cityGlowSize || 128;
    const N = W * W;
    const bufA = new Float32Array(N * 3);
    const bufB = new Float32Array(N * 3);
    const worldSize = Math.max(1, (map?.width || map?.size || this.mapSize || MAP_SIZE) * TILE_SIZE);

    const splat = (wx, wz, r, g, b, weight = 1.0) => {
      if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
      const fx = clamp((wx / worldSize) * (W - 1), 0, W - 1);
      const fz = clamp((wz / worldSize) * (W - 1), 0, W - 1);
      const x0 = Math.floor(fx);
      const z0 = Math.floor(fz);
      const x1 = Math.min(W - 1, x0 + 1);
      const z1 = Math.min(W - 1, z0 + 1);
      const tx = fx - x0;
      const tz = fz - z0;
      const w00 = (1 - tx) * (1 - tz) * weight;
      const w10 = tx * (1 - tz) * weight;
      const w01 = (1 - tx) * tz * weight;
      const w11 = tx * tz * weight;
      const add = (idx, w) => {
        const o = idx * 3;
        bufA[o] += r * w;
        bufA[o + 1] += g * w;
        bufA[o + 2] += b * w;
      };
      add(z0 * W + x0, w00);
      add(z0 * W + x1, w10);
      add(z1 * W + x0, w01);
      add(z1 * W + x1, w11);
    };

    // 1. Splat ONLY static neutral map props (never player buildings or enemy units!)
    const props = Array.isArray(map?.props) ? map.props : [];
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (!p || p.state === 'destroyed') continue;
      const spec = STATIC_CITY_GLOW_SPECS[p.type];
      let r, g, b, weight;
      if (spec) {
        r = spec.r;
        g = spec.g;
        b = spec.b;
        weight = (spec.intensity ?? 0.85) * (p.scale ?? 1.0);
      } else if (isCityBuildingProp(p.type)) {
        r = 0.45;
        g = 0.78;
        b = 0.95;
        weight = 0.55 * (p.scale ?? 1.0);
      } else {
        continue;
      }

      if (Number.isFinite(p.colorStyle) && p.colorStyle >= 0) {
        const pal = STYLE_NEONS[Math.round(p.colorStyle) % STYLE_NEONS.length];
        if (pal) {
          r = r * 0.4 + (pal[0] * 0.62 + pal[3] * 0.38) * 0.6;
          g = g * 0.4 + (pal[1] * 0.62 + pal[4] * 0.38) * 0.6;
          b = b * 0.4 + (pal[2] * 0.62 + pal[5] * 0.38) * 0.6;
        }
      }
      splat(p.x ?? 0, p.z ?? 0, r, g, b, weight);
    }

    // 2. Subtle neutral crystal seep & acid glows from static map terrain/nodes
    const mapTiles = map?.width || map?.size || this.mapSize || MAP_SIZE;
    if (map?.biomes && map.biomes.length >= mapTiles * mapTiles) {
      const biomes = map.biomes;
      for (let tz = 0; tz < mapTiles; tz++) {
        for (let tx = 0; tx < mapTiles; tx++) {
          if (biomes[tz * mapTiles + tx] === 4) {
            splat((tx + 0.5) * TILE_SIZE, (tz + 0.5) * TILE_SIZE, 0.38, 0.88, 0.32, 0.14);
          }
        }
      }
    }
    const seeps = map?.seepNodes || map?.seeps || [];
    for (let i = 0; i < seeps.length; i++) {
      const s = seeps[i];
      if (!s) continue;
      const wx = s.x ?? (s.tx + 0.5) * TILE_SIZE;
      const wz = s.z ?? (s.tz + 0.5) * TILE_SIZE;
      splat(wx, wz, 0.34, 0.92, 0.44, 0.55);
    }
    if (Array.isArray(map?.crystals)) {
      for (let i = 0; i < map.crystals.length; i++) {
        const c = map.crystals[i];
        if (!c || (c.amount !== undefined && c.amount <= 0)) continue;
        const wx = c.x ?? (c.tx + 0.5) * TILE_SIZE;
        const wz = c.z ?? (c.tz + 0.5) * TILE_SIZE;
        const isStar = c.type === 'starfire' || c.variant === 3;
        const isVol = c.type === 'voltaic' || c.variant === 2;
        if (isStar) splat(wx, wz, 0.95, 0.45, 0.72, 0.18);
        else if (isVol) splat(wx, wz, 0.22, 0.84, 1.0, 0.14);
        else splat(wx, wz, 0.24, 0.88, 0.42, 0.1);
      }
    }

    // 3. Four wide separable box-blur passes (radii 5, 5, 4, 4) so zero structures are distinguishable
    const boxBlurPass = (radius) => {
      const invSpan = 1.0 / (2 * radius + 1);
      // Horizontal: bufA -> bufB
      for (let z = 0; z < W; z++) {
        const rowOff = z * W;
        let sumR = 0,
          sumG = 0,
          sumB = 0;
        for (let dx = -radius; dx <= radius; dx++) {
          const cx = clamp(dx, 0, W - 1);
          const o = (rowOff + cx) * 3;
          sumR += bufA[o];
          sumG += bufA[o + 1];
          sumB += bufA[o + 2];
        }
        for (let x = 0; x < W; x++) {
          const dst = (rowOff + x) * 3;
          bufB[dst] = sumR * invSpan;
          bufB[dst + 1] = sumG * invSpan;
          bufB[dst + 2] = sumB * invSpan;
          const addX = clamp(x + radius + 1, 0, W - 1);
          const remX = clamp(x - radius, 0, W - 1);
          const addO = (rowOff + addX) * 3;
          const remO = (rowOff + remX) * 3;
          sumR += bufA[addO] - bufA[remO];
          sumG += bufA[addO + 1] - bufA[remO + 1];
          sumB += bufA[addO + 2] - bufA[remO + 2];
        }
      }
      // Vertical: bufB -> bufA
      for (let x = 0; x < W; x++) {
        let sumR = 0,
          sumG = 0,
          sumB = 0;
        for (let dz = -radius; dz <= radius; dz++) {
          const cz = clamp(dz, 0, W - 1);
          const o = (cz * W + x) * 3;
          sumR += bufB[o];
          sumG += bufB[o + 1];
          sumB += bufB[o + 2];
        }
        for (let z = 0; z < W; z++) {
          const dst = (z * W + x) * 3;
          bufA[dst] = sumR * invSpan;
          bufA[dst + 1] = sumG * invSpan;
          bufA[dst + 2] = sumB * invSpan;
          const addZ = clamp(z + radius + 1, 0, W - 1);
          const remZ = clamp(z - radius, 0, W - 1);
          const addO = (addZ * W + x) * 3;
          const remO = (remZ * W + x) * 3;
          sumR += bufB[addO] - bufB[remO];
          sumG += bufB[addO + 1] - bufB[remO + 1];
          sumB += bufB[addO + 2] - bufB[remO + 2];
        }
      }
    };

    boxBlurPass(5);
    boxBlurPass(5);
    boxBlurPass(4);
    boxBlurPass(4);

    // 4. Soft exponential tone curve & upload RGBA8
    const out = this._cityGlowPixels;
    const exposure = 4.6;
    for (let i = 0; i < N; i++) {
      const s = i * 3;
      const d = i * 4;
      out[d] = clamp(Math.round((1.0 - Math.exp(-bufA[s] * exposure)) * 255), 0, 255);
      out[d + 1] = clamp(Math.round((1.0 - Math.exp(-bufA[s + 1] * exposure)) * 255), 0, 255);
      out[d + 2] = clamp(Math.round((1.0 - Math.exp(-bufA[s + 2] * exposure)) * 255), 0, 255);
      out[d + 3] = 255;
    }
    this._uploadMapTex(this.cityGlowTex, out, W, W);
  },

  _updateMapDataTextures(sim) {
    const size = this.mapSize;
    const total = size * size;

    // Update Fog of War texture only when sim.fog.version changes (or version is undefined)
    const fogObj = sim?.fog || null;
    const fogVersion = fogObj?.version;
    const fogDirty = fogObj !== this._lastFogRef || fogVersion === undefined || fogVersion !== this._lastFogVersion;
    if (fogDirty) {
      if (fogObj?.texData && fogObj.texData.length >= total * 4) {
        this._uploadMapTex(this.fogTex, fogObj.texData, size, size);
      } else {
        const fogArr = fogObj?.grid || fogObj || sim?.fogOfWar || sim?.playerFog;
        if (fogArr && fogArr.length >= total) {
          const pix = this._fogPixels;
          for (let i = 0; i < total; i++) {
            const f = fogArr[i];
            const val = f >= 2 ? 255 : f === 1 ? 128 : 0;
            const p = i * 4;
            pix[p] = val;
            pix[p + 1] = val;
            pix[p + 2] = val;
            pix[p + 3] = 255;
          }
          this._uploadMapTex(this.fogTex, pix, size, size);
        }
      }
      this._lastFogRef = fogObj;
      if (fogVersion !== undefined) {
        this._lastFogVersion = fogVersion;
      }
    }

    // Update Vitrix root veins & moisture texture only when crystalSim.renderVersion/version changes
    const cSys = sim?.crystalSim || sim?.crystals || sim?.map || this.map || null;
    const rootVersion = cSys?.renderVersion !== undefined ? cSys.renderVersion : cSys?.version;
    const rootDirty = cSys !== this._lastRootRef || rootVersion === undefined || rootVersion !== this._lastRootVersion;
    if (!rootDirty) {
      this._updateSnowTrackTexture(sim);
      return;
    }

    this._lastRootRef = cSys;
    if (rootVersion !== undefined) {
      this._lastRootVersion = rootVersion;
    }

    if (cSys?.rootTexData && cSys.rootTexData.length >= total * 4) {
      this._uploadMapTex(this.rootTex, cSys.rootTexData, size, size);
      this._updateSnowTrackTexture(sim);
      return;
    }

    const virRoots = cSys?.rootsViridian || cSys?.viridianRoots;
    const volRoots = cSys?.rootsVoltaic || cSys?.voltaicRoots;
    const sharedRoots = cSys?.roots;
    const cTypes = cSys?.variant || cSys?.types || cSys?.crystalType;
    const moisture = cSys?.moisture || this.map?.moisture;

    const rPix = this._rootPixels;
    for (let i = 0; i < total; i++) {
      let rv = 0;
      let rg = 0;
      if (virRoots && volRoots) {
        rv = virRoots[i] || 0;
        rg = volRoots[i] || 0;
      } else if (sharedRoots) {
        const rVal = sharedRoots[i] || 0;
        const t = cTypes ? cTypes[i] : 0;
        if (t === 2 || t === 'voltaic') rg = rVal;
        else rv = rVal;
      }
      const rByte = rv > 1.01 ? clamp(Math.round(rv), 0, 255) : clamp(Math.round(rv * 255), 0, 255);
      const gByte = rg > 1.01 ? clamp(Math.round(rg), 0, 255) : clamp(Math.round(rg * 255), 0, 255);
      const mVal = moisture ? moisture[i] || 0 : 0;
      const bByte = mVal > 1.01 ? clamp(Math.round(mVal), 0, 255) : clamp(Math.round(mVal * 255), 0, 255);

      const p = i * 4;
      rPix[p] = rByte;
      rPix[p + 1] = gByte;
      rPix[p + 2] = bByte;
      rPix[p + 3] = 255;
    }
    this._uploadMapTex(this.rootTex, rPix, size, size);
    this._updateSnowTrackTexture(sim);
  },

  _updateSnowTrackTexture(sim) {
    const grid = sim?.snowTrackGrid;
    if (!grid || !this.snowTrackTex) return;
    const ver = sim.snowTrackVersion ?? 0;
    if (ver === this._lastSnowTrackVersion) return;
    this._lastSnowTrackVersion = ver;
    const sz = sim.snowTrackSize || this.snowTrackSize || 256;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.snowTrackTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sz, sz, gl.RED, gl.UNSIGNED_BYTE, grid);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  },
};
