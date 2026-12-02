/**
 * ComicRenderer — Zero-dependency WebGL2 MRT + Shadow Map + Bloom + Sobel Ink Pipeline.
 *
 * G-Buffer Layout:
 *   RT0 (RGBA8)                 : 3-step cel-shaded albedo + cross-hatching + 2048 shadow PCF + 8 point lights + Fog of War
 *   RT1 (RGBA16F or RGBA8 fallback): View normal (N.xy * 0.5 + 0.5), linear depth (dist/160), objectId
 *   RT2 (RGBA8)                 : Selective emissive glow (crystals, neon, beacons, obelisks, acid seeps)
 */

import {
  TILE_SIZE,
  MAP_SIZE,
  WORLD_SIZE,
  clamp,
  lerp,
  lerpAngle,
  Mat4,
  Vec3,
} from './math.js';
import { PALETTE } from '../assets/palette.js';
import { BUILDINGS, UNITS } from '../game/config.js';
import {
  VERTEX_STRIDE_FLOATS,
  createGL,
  compileProgram,
  bindVertexLayout,
  uploadMesh,
  destroyMesh,
  createDynamicBuffer,
  createFullscreenQuad,
  createTexture2D,
  createFramebuffer,
} from './gl.js';
import {
  createProceduralTextures,
  createMapDataTexture,
} from './proceduralTextures.js';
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
  COMPOSITE_FS,
  FX_OVERLAY_VS,
  FX_OVERLAY_FS,
} from './shaders.js';

const SHADOW_RES = 2048;
const MAX_CRYSTAL_INSTANCES = 8192;
const MAX_POINT_LIGHTS = 8;

const TILE_COLOR_MAP = {
  0: PALETTE.terrain.dirt,
  1: PALETTE.terrain.concrete,
  2: PALETTE.terrain.asphalt,
  3: PALETTE.terrain.marsh,
  4: PALETTE.terrain.seep,
  5: PALETTE.terrain.cliff,
  dirt: PALETTE.terrain.dirt,
  dirtDark: PALETTE.terrain.dirtDark,
  concrete: PALETTE.terrain.concrete,
  concreteLight: PALETTE.terrain.concreteLight,
  asphalt: PALETTE.terrain.asphalt,
  marsh: PALETTE.terrain.marsh,
  seep: PALETTE.terrain.seep,
  cliff: PALETTE.terrain.cliff,
};

function normalizeTileKind(tile) {
  if (typeof tile === 'string') return tile;
  switch (tile) {
    case 1: return 'concrete';
    case 2: return 'asphalt';
    case 3: return 'marsh';
    case 4: return 'seep';
    case 5: return 'cliff';
    default: return 'dirt';
  }
}

function getFactionColors(faction) {
  const f = PALETTE.factions[faction] || PALETTE.factions.ironbloom;
  return {
    primary: f.primary,
    secondary: f.secondary,
    accent: f.accent,
  };
}

/**
 * Normalize an encoded integer entity id into (0, 1] suitable for both RGBA16F and RGBA8 RT1.
 * Strictly > 0.0 (terrain reserves 0.0).
 */
function encodeObjectId(index) {
  const slot = 1 + (index % 254);
  return slot / 255.0;
}

export class ComicRenderer {
  constructor(canvas, modelLibrary = null) {
    this.canvas = canvas;
    this.gl = createGL(canvas);
    const gl = this.gl;

    this.hasFloatRT1 = Boolean(gl._caps?.colorBufferFloat);
    this.width = Math.max(1, canvas.width || canvas.clientWidth || 1280);
    this.height = Math.max(1, canvas.height || canvas.clientHeight || 720);
    this.ignoreFog = false;
    this.graphics = {
      quality: 'high',
      shadows: true,
      outlines: true,
      bloom: true,
    };

    // Sun lighting constants
    this.sunDir = Vec3.normalize(new Float32Array(3), [0.65, 0.68, 0.34]);
    this.sunColor = new Float32Array(PALETTE.sunLight);
    this.skyAmbient = new Float32Array(PALETTE.skyAmbient);
    this.shadowTint = new Float32Array(PALETTE.shadowTint);
    this.inkColor = new Float32Array(PALETTE.ink);
    this.fogExploredTint = new Float32Array(PALETTE.fogExploredTint);
    this.hazeColor = new Float32Array(PALETTE.haze);

    // Scratch matrices
    this._modelMat = Mat4.create();
    this._partMat = Mat4.create();
    this._invPivotMat = Mat4.create();
    this._localPartMat = Mat4.create();
    this._worldPartMat = Mat4.create();
    this._tmpMatA = Mat4.create();
    this._tmpMatB = Mat4.create();
    this._tmpMatC = Mat4.create();
    this._normalMat = new Float32Array(9);
    this._lightView = Mat4.create();
    this._lightProj = Mat4.create();
    this._lightViewProj = Mat4.create();
    this._lightEye = new Float32Array(3);
    this._lightTarget = new Float32Array(3);
    this._lightUp = new Float32Array([0, 1, 0]);

    // Dynamic point lights scratch
    this._pointLightPosRad = new Float32Array(MAX_POINT_LIGHTS * 4);
    this._pointLightColor = new Float32Array(MAX_POINT_LIGHTS * 4);
    this._pointLightCount = 0;

    // Compile all shader programs
    this.programs = {
      shadowDepth: compileProgram(gl, SHADOW_DEPTH_VS, SHADOW_DEPTH_FS),
      shadowInstanced: compileProgram(gl, SHADOW_INSTANCED_VS, SHADOW_DEPTH_FS),
      terrainCel: compileProgram(gl, TERRAIN_CEL_VS, TERRAIN_CEL_FS),
      meshCel: compileProgram(gl, MESH_CEL_VS, MESH_CEL_FS),
      propInstanced: compileProgram(gl, PROP_INSTANCED_VS, PROP_INSTANCED_FS),
      crystalInstanced: compileProgram(gl, CRYSTAL_INSTANCED_VS, CRYSTAL_INSTANCED_FS),
      bloomBlur: compileProgram(gl, FULLSCREEN_VS, BLOOM_BLUR_FS),
      composite: compileProgram(gl, FULLSCREEN_VS, COMPOSITE_FS),
      fxOverlay: compileProgram(gl, FX_OVERLAY_VS, FX_OVERLAY_FS),
    };

    // Procedural textures & map textures
    this.procTex = createProceduralTextures(gl);
    this.mapSize = MAP_SIZE;
    this.mapWorldSize = WORLD_SIZE;
    this.rootTex = createMapDataTexture(gl, MAP_SIZE, MAP_SIZE, gl.LINEAR);
    this.fogTex = createMapDataTexture(gl, MAP_SIZE, MAP_SIZE, gl.LINEAR);
    this.biomeTex = createMapDataTexture(gl, MAP_SIZE, MAP_SIZE, gl.LINEAR);
    this._rootPixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._fogPixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._biomePixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    // Default fog to fully visible until sim provides fog array
    for (let i = 0; i < MAP_SIZE * MAP_SIZE; i++) {
      this._fogPixels[i * 4] = 255;
      this._fogPixels[i * 4 + 3] = 255;
    }
    this._uploadMapTex(this.fogTex, this._fogPixels, MAP_SIZE, MAP_SIZE);

    // Fullscreen quad & dynamic FX batch (65k verts supports huge buzzing drone swarm clouds)
    this.quad = createFullscreenQuad(gl);
    this.fxBatch = createDynamicBuffer(gl, 65536, 196608);
    this._fxVerts = new Float32Array(65536 * VERTEX_STRIDE_FLOATS);
    this._fxIndices = new Uint32Array(196608);
    this._fxVertCount = 0;
    this._fxIndexCount = 0;

    // Shadow FBO (2048x2048)
    this._initShadowMap();

    // G-Buffer & Bloom FBOs
    this.gbuffer = null;
    this.bloom = null;
    this._initRenderTargets(this.width, this.height);

    // Crystal instancing data
    this.crystalInstData = new Float32Array(MAX_CRYSTAL_INSTANCES * 8);
    this.crystalInstCount = 0;
    this._viridianMesh = null;
    this._voltaicMesh = null;
    this.viridianInstCount = 0;
    this.voltaicInstCount = 0;
    this._crystalInstVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._crystalInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.crystalInstData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this._voltaicInstData = new Float32Array(MAX_CRYSTAL_INSTANCES * 8);
    this._voltaicInstVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this._voltaicInstVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this._voltaicInstData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this._crystalVaos = new Map();

    // Map & model library
    this.map = null;
    this.terrainMesh = null;
    this._ownsTerrainMesh = false;
    this.staticProps = [];
    this._propBatches = [];
    this.modelLibrary = null;
    this._lastFogVersion = -1;
    this._lastRootVersion = -1;
    this._lastCrystalVersion = -1;
    this._lastFogRef = null;
    this._lastRootRef = null;
    this._lastCrystalRef = null;
    if (modelLibrary) {
      this.setModelLibrary(modelLibrary);
    }

    // Frame stats
    this._stats = {
      drawCalls: 0,
      triangles: 0,
      crystalInstances: 0,
      pointLights: 0,
      fxVertices: 0,
      hasFloatRT1: this.hasFloatRT1,
      resolution: [this.width, this.height],
    };
  }

  /**
   * Register/upload modelLibrary meshes (accepts either pre-uploaded VAOs or raw vertex/index arrays).
   */
  setModelLibrary(modelLibrary) {
    this.modelLibrary = modelLibrary;
    if (!modelLibrary) return;

    const normalizeParts = (item) => {
      if (!item) return null;
      if (Array.isArray(item.parts)) {
        const parts = item.parts.map((part) => {
          const base = part.mesh ? { ...part, ...part.mesh } : part;
          return base.vao ? base : { ...base, ...uploadMesh(this.gl, base) };
        });
        return { ...item, parts };
      }
      if (item.parts && typeof item.parts === 'object') {
        const order = { body: 0, turret: 1, barrel: 2, scoop: 3, cargo: 4, radar: 5, crane: 6, ring: 7, beacon: 8, crystal: 9, legL: 10, legR: 11 };
        const entries = Object.entries(item.parts).sort((a, b) => (order[a[0]] ?? 99) - (order[b[0]] ?? 99));
        const parts = entries.map(([role, part]) => {
          const rawMesh = part.mesh || part;
          const uploaded = rawMesh.vao ? rawMesh : uploadMesh(this.gl, rawMesh);
          return {
            ...uploaded,
            role,
            pivot: part.pivot || [0, 0, 0],
            parent: part.parent || null,
          };
        });
        return { ...item, parts };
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
          mergedModels[key] = normalizeParts(entry);
        }
      }
    }
    for (const key of Object.keys(mergedModels)) {
      mergedModels[key] = normalizeParts(mergedModels[key]);
    }
    modelLibrary.models = mergedModels;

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
    if (modelLibrary.props) {
      for (const key of Object.keys(modelLibrary.props)) {
        modelLibrary.props[key] = normalizeParts(modelLibrary.props[key]);
      }
    }

    this._setupCrystalInstancing();
    this._rebuildPropBatches();
  }

  _extractPrimaryMesh(entry) {
    if (!entry) return null;
    if (Array.isArray(entry)) {
      return this._extractPrimaryMesh(entry[entry.length - 1]);
    }
    if (Array.isArray(entry.parts) && entry.parts.length > 0) {
      return entry.parts[0];
    }
    if (entry.mesh?.vao) return entry.mesh;
    return entry.vao ? entry : null;
  }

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
  }

  _setupCrystalInstancing() {
    const crystals = this.modelLibrary?.crystals;
    if (!crystals) return;

    const vir = this._extractPrimaryMesh(crystals.viridian);
    const vol = this._extractPrimaryMesh(crystals.voltaic) || vir;

    const attachInstanceAttrs = (mesh, instVbo) => {
      if (!mesh || !mesh.vao || this._crystalVaos.has(mesh)) return;
      const instVao = this._createInstancedVao(mesh, instVbo);
      if (instVao) this._crystalVaos.set(mesh, instVao);
    };

    if (vir) attachInstanceAttrs(vir, this._crystalInstVbo);
    if (vol) attachInstanceAttrs(vol, vol === vir ? this._crystalInstVbo : this._voltaicInstVbo);
    this._viridianMesh = vir;
    this._voltaicMesh = vol;
  }

  _disposePropBatches() {
    const gl = this.gl;
    for (let i = 0; i < this._propBatches.length; i++) {
      const batch = this._propBatches[i];
      if (batch.vbo) gl.deleteBuffer(batch.vbo);
      for (let p = 0; p < batch.parts.length; p++) {
        if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
      }
    }
    this._propBatches = [];
  }

  _rebuildPropBatches() {
    this._disposePropBatches();
    const gl = this.gl;
    const propModels = this.modelLibrary?.props;
    if (!propModels || !this.staticProps || this.staticProps.length === 0) return;

    const groups = new Map();
    const fallbackType = propModels.rockCrag ? 'rockCrag' : propModels.ruin ? 'ruin' : Object.keys(propModels)[0];
    if (!fallbackType) return;

    for (let i = 0; i < this.staticProps.length; i++) {
      const p = this.staticProps[i];
      if (!p) continue;
      const resolvedType = propModels[p.type] ? p.type : fallbackType;
      let list = groups.get(resolvedType);
      if (!list) {
        list = [];
        groups.set(resolvedType, list);
      }
      list.push(p);
    }

    let objCounter = 40;
    for (const [type, list] of groups.entries()) {
      const pm = propModels[type];
      if (!pm || list.length === 0) continue;
      const rawParts = Array.isArray(pm.parts) ? pm.parts : [pm];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(list.length * 8);
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const wx = p.x ?? 0;
        const wz = p.z ?? 0;
        const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
        const scale = p.scale ?? 1.0;
        const yaw = p.yaw ?? 0;
        const seed = p.seed ?? ((i * 0.61803398875 + wx * 0.13 + wz * 0.07) % 100);
        const o = i * 8;
        instData[o] = wx;
        instData[o + 1] = wy;
        instData[o + 2] = wz;
        instData[o + 3] = scale;
        instData[o + 4] = yaw;
        instData[o + 5] = seed;
        instData[o + 6] = 0.0;
        instData[o + 7] = encodeObjectId(objCounter++);
      }

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const parts = [];
      for (let k = 0; k < validParts.length; k++) {
        const vao = this._createInstancedVao(validParts[k], vbo);
        if (vao) {
          parts.push({ mesh: validParts[k], vao });
        }
      }

      if (parts.length > 0) {
        this._propBatches.push({
          type,
          count: list.length,
          vbo,
          parts,
          castShadow: type !== 'bushMoss' && type !== 'sporeFern' && type !== 'acidIslet' && type !== 'cyberCrateCluster',
        });
      } else {
        gl.deleteBuffer(vbo);
      }
    }
  }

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
      },
    );
    this.shadowFbo = createFramebuffer(gl, {
      colorAttachments: [],
      depthAttachment: this.shadowDepthTex,
    });
  }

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
  }

  _initRenderTargets(w, h) {
    const gl = this.gl;
    this._disposeRenderTargets();

    const rt0 = createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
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

    const rt2 = createTexture2D(gl, w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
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

    this.gbuffer = { fbo: gbufferFbo, rt0, rt1, rt2, depthRbo, width: w, height: h };

    const bw = Math.max(1, Math.floor(w / 2));
    const bh = Math.max(1, Math.floor(h / 2));
    const texA = createTexture2D(gl, bw, bh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
    });
    const texB = createTexture2D(gl, bw, bh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
    });
    const fboA = createFramebuffer(gl, { colorAttachments: [texA] });
    const fboB = createFramebuffer(gl, { colorAttachments: [texB] });

    this.bloom = { fboA, fboB, texA, texB, width: bw, height: bh };
  }

  resize(w, h) {
    const nextW = Math.max(1, Math.floor(w));
    const nextH = Math.max(1, Math.floor(h));
    if (nextW === this.width && nextH === this.height && this.gbuffer) {
      return;
    }
    this.width = nextW;
    this.height = nextH;
    if (this.canvas.width !== nextW) this.canvas.width = nextW;
    if (this.canvas.height !== nextH) this.canvas.height = nextH;
    this._initRenderTargets(nextW, nextH);
    this._stats.resolution = [nextW, nextH];
  }

  /**
   * Initialize terrain geometry and static map props from map data.
   */
  initMap(map) {
    const gl = this.gl;
    this.map = map;

    if (this._ownsTerrainMesh && this.terrainMesh) {
      destroyMesh(gl, this.terrainMesh);
      this.terrainMesh = null;
      this._ownsTerrainMesh = false;
    }

    const size = map?.width || map?.size || MAP_SIZE;
    this.mapSize = size;
    this.mapWorldSize = size * TILE_SIZE;

    if (size !== MAP_SIZE) {
      gl.deleteTexture(this.rootTex);
      gl.deleteTexture(this.fogTex);
      gl.deleteTexture(this.biomeTex);
      this.rootTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this.fogTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this.biomeTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this._rootPixels = new Uint8Array(size * size * 4);
      this._fogPixels = new Uint8Array(size * size * 4);
      this._biomePixels = new Uint8Array(size * size * 4);
      for (let i = 0; i < size * size; i++) {
        this._fogPixels[i * 4] = 255;
        this._fogPixels[i * 4 + 3] = 255;
      }
      this._uploadMapTex(this.fogTex, this._fogPixels, size, size);
    }

    // Build smooth 3x3-blurred 4-channel biome splat texture (R=SEEP, G=MARSH, B=CONCRETE, A=ASPHALT)
    const bPix = this._biomePixels;
    if (map?.biomes && bPix && map.biomes.length >= size * size) {
      const biomes = map.biomes;
      for (let z = 0; z < size; z++) {
        for (let x = 0; x < size; x++) {
          let rS = 0, gS = 0, bS = 0, aS = 0, wS = 0;
          for (let dz = -1; dz <= 1; dz++) {
            const nz = clamp(z + dz, 0, size - 1);
            for (let dx = -1; dx <= 1; dx++) {
              const nx = clamp(x + dx, 0, size - 1);
              const w = dx === 0 && dz === 0 ? 4 : (dx === 0 || dz === 0 ? 2 : 1);
              const bm = biomes[nz * size + nx];
              if (bm === 4) rS += w;
              else if (bm === 3) gS += w;
              else if (bm === 1) bS += w;
              else if (bm === 2) aS += w;
              wS += w;
            }
          }
          const o = (z * size + x) * 4;
          bPix[o] = Math.round((rS / wS) * 255);
          bPix[o + 1] = Math.round((gS / wS) * 255);
          bPix[o + 2] = Math.round((bS / wS) * 255);
          bPix[o + 3] = Math.round((aS / wS) * 255);
        }
      }
      this._uploadMapTex(this.biomeTex, bPix, size, size);
    } else if (bPix) {
      bPix.fill(0);
      this._uploadMapTex(this.biomeTex, bPix, size, size);
    }

    this._lastFogVersion = -1;
    this._lastRootVersion = -1;
    this._lastCrystalVersion = -1;
    this._lastFogRef = null;
    this._lastRootRef = null;
    this._lastCrystalRef = null;

    if (map?.terrainMesh) {
      if (map.terrainMesh.vao) {
        this.terrainMesh = map.terrainMesh;
        this._ownsTerrainMesh = false;
      } else {
        this.terrainMesh = uploadMesh(gl, map.terrainMesh);
        this._ownsTerrainMesh = true;
      }
    } else {
      const built = this._buildTerrainMesh(map, size);
      this.terrainMesh = uploadMesh(gl, built);
      this._ownsTerrainMesh = true;
    }

    // Cache static map props & build per-prop-type hardware instance VBOs
    this.staticProps = Array.isArray(map?.props) ? map.props : [];
    this._rebuildPropBatches();
  }

  /**
   * Sample terrain world elevation cleanly for entities, crystals, and ground FX.
   */
  sampleTerrainHeight(wx, wz) {
    if (this.map && typeof this.map.getHeightAt === 'function') {
      return this.map.getHeightAt(wx, wz);
    }
    const heights = this.map?.heights;
    if (!heights) return 0;
    const size = this.mapSize;
    const tx = clamp(Math.floor(wx / TILE_SIZE), 0, size - 1);
    const tz = clamp(Math.floor(wz / TILE_SIZE), 0, size - 1);
    return heights[tz * size + tx] || 0;
  }

  _buildTerrainMesh(map, size) {
    const heights = map?.heights || null;
    const tiles = map?.tiles || map?.biomes || null;

    // Build shared (size + 1) x (size + 1) corner heights so terrain is 100% watertight
    const vStride = size + 1;
    const cornerH = new Float32Array(vStride * vStride);
    const getTileH = (tx, tz) => {
      if (!heights) return 0;
      const cx = clamp(tx, 0, size - 1);
      const cz = clamp(tz, 0, size - 1);
      return heights[cz * size + cx] || 0;
    };

    for (let vz = 0; vz <= size; vz++) {
      for (let vx = 0; vx <= size; vx++) {
        const h00 = getTileH(vx - 1, vz - 1);
        const h10 = getTileH(vx, vz - 1);
        const h01 = getTileH(vx - 1, vz);
        const h11 = getTileH(vx, vz);
        cornerH[vz * vStride + vx] = (h00 + h10 + h01 + h11) * 0.25;
      }
    }

    // Smooth vertex normals on continuous terrain so flat ground has zero Sobel seam artifacts
    const cornerN = new Float32Array(vStride * vStride * 3);
    for (let vz = 0; vz <= size; vz++) {
      for (let vx = 0; vx <= size; vx++) {
        const hL = cornerH[vz * vStride + Math.max(0, vx - 1)];
        const hR = cornerH[vz * vStride + Math.min(size, vx + 1)];
        const hD = cornerH[Math.max(0, vz - 1) * vStride + vx];
        const hU = cornerH[Math.min(size, vz + 1) * vStride + vx];
        const nx = (hL - hR) / (TILE_SIZE * 2);
        const ny = 1.0;
        const nz = (hD - hU) / (TILE_SIZE * 2);
        const len = Math.hypot(nx, ny, nz) || 1;
        const o = (vz * vStride + vx) * 3;
        cornerN[o] = nx / len;
        cornerN[o + 1] = ny / len;
        cornerN[o + 2] = nz / len;
      }
    }

    const tileCount = size * size;
    const vertices = new Float32Array(tileCount * 4 * VERTEX_STRIDE_FLOATS);
    const indices = new Uint32Array(tileCount * 6);

    let vCursor = 0;
    let iCursor = 0;
    let baseVert = 0;

    for (let tz = 0; tz < size; tz++) {
      for (let tx = 0; tx < size; tx++) {
        const idx = tz * size + tx;
        const rawTile = tiles ? tiles[idx] : 0;
        const kind = normalizeTileKind(rawTile);

        const h00 = cornerH[tz * vStride + tx];
        const h10 = cornerH[tz * vStride + (tx + 1)];
        const h01 = cornerH[(tz + 1) * vStride + tx];
        const h11 = cornerH[(tz + 1) * vStride + (tx + 1)];

        const minH = Math.min(h00, h10, h01, h11);
        const maxH = Math.max(h00, h10, h01, h11);
        const isCliff = kind === 'cliff' || maxH - minH > 0.42;

        let emissive = 0.0;
        let specHatch = 0.28;
        let surfaceType = 0.0;

        if (isCliff) {
          specHatch = 0.55;
        } else if (kind === 'seep') {
          emissive = 0.85;
          specHatch = 0.1;
        } else if (kind === 'marsh') {
          specHatch = 0.2;
        } else if (kind === 'concrete') {
          specHatch = 0.18;
          surfaceType = 1.0;
        } else if (kind === 'asphalt') {
          specHatch = 0.22;
          surfaceType = 2.0;
        }

        // Compute flat face normal for cliffs so Sobel highlights ridges sharply
        let fnx = 0, fny = 1, fnz = 0;
        if (isCliff) {
          const ax = TILE_SIZE, ay = h10 - h00, az = 0;
          const bx = 0, by = h01 - h00, bz = TILE_SIZE;
          const cx = ay * bz - az * by;
          const cy = az * bx - ax * bz;
          const cz = ax * by - ay * bx;
          const len = Math.hypot(cx, cy, cz) || 1;
          fnx = cx / len;
          fny = Math.abs(cy / len);
          fnz = cz / len;
        }

        const x0 = tx * TILE_SIZE;
        const x1 = x0 + TILE_SIZE;
        const z0 = tz * TILE_SIZE;
        const z1 = z0 + TILE_SIZE;

        const corners = [
          [x0, h00, z0, 0, 0, tz * vStride + tx],
          [x1, h10, z0, 1, 0, tz * vStride + (tx + 1)],
          [x1, h11, z1, 1, 1, (tz + 1) * vStride + (tx + 1)],
          [x0, h01, z1, 0, 1, (tz + 1) * vStride + tx],
        ];

        for (let c = 0; c < 4; c++) {
          const [px, py, pz, u, v, cIdx] = corners[c];
          const nOff = cIdx * 3;
          const nx = isCliff ? fnx : cornerN[nOff];
          const ny = isCliff ? fny : cornerN[nOff + 1];
          const nz = isCliff ? fnz : cornerN[nOff + 2];

          // Continuous macro variation from world (wx, wz) coordinates (no 2m tile checkerboard)
          const wtx = px / TILE_SIZE;
          const wtz = pz / TILE_SIZE;
          const macro = Math.sin(wtx * 0.22) * Math.cos(wtz * 0.24);
          let cr, cg, cb;
          if (isCliff) {
            const cCol = PALETTE.terrain.cliff;
            const m = 0.94 + macro * 0.07;
            cr = clamp(cCol[0] * m, 0, 1);
            cg = clamp(cCol[1] * m, 0, 1);
            cb = clamp(cCol[2] * m, 0, 1);
          } else if (kind === 'concrete') {
            const t = clamp(0.22 + macro * 0.22, 0, 1);
            cr = clamp(lerp(PALETTE.terrain.concrete[0], PALETTE.terrain.concreteLight[0], t), 0, 1);
            cg = clamp(lerp(PALETTE.terrain.concrete[1], PALETTE.terrain.concreteLight[1], t), 0, 1);
            cb = clamp(lerp(PALETTE.terrain.concrete[2], PALETTE.terrain.concreteLight[2], t), 0, 1);
          } else if (kind === 'dirt') {
            const t = clamp(0.32 + macro * 0.28 + 0.10 * Math.sin((wtx + wtz) * 0.14), 0, 1);
            cr = clamp(lerp(PALETTE.terrain.dirt[0], PALETTE.terrain.dirtDark[0], t), 0, 1);
            cg = clamp(lerp(PALETTE.terrain.dirt[1], PALETTE.terrain.dirtDark[1], t), 0, 1);
            cb = clamp(lerp(PALETTE.terrain.dirt[2], PALETTE.terrain.dirtDark[2], t), 0, 1);
          } else {
            const baseCol = TILE_COLOR_MAP[kind] || PALETTE.terrain.dirt;
            const m = 0.96 + macro * 0.05;
            cr = clamp(baseCol[0] * m, 0, 1);
            cg = clamp(baseCol[1] * m, 0, 1);
            cb = clamp(baseCol[2] * m, 0, 1);
          }

          vertices[vCursor++] = px;
          vertices[vCursor++] = py;
          vertices[vCursor++] = pz;
          vertices[vCursor++] = nx;
          vertices[vCursor++] = ny;
          vertices[vCursor++] = nz;
          vertices[vCursor++] = u;
          vertices[vCursor++] = v;
          vertices[vCursor++] = cr;
          vertices[vCursor++] = cg;
          vertices[vCursor++] = cb;
          vertices[vCursor++] = emissive;
          vertices[vCursor++] = specHatch;
          vertices[vCursor++] = surfaceType;
        }

        // Counter-clockwise winding looking from +Y: (0, 3, 2), (0, 2, 1)
        indices[iCursor++] = baseVert;
        indices[iCursor++] = baseVert + 3;
        indices[iCursor++] = baseVert + 2;
        indices[iCursor++] = baseVert;
        indices[iCursor++] = baseVert + 2;
        indices[iCursor++] = baseVert + 1;
        baseVert += 4;
      }
    }

    return { vertices, indices };
  }

  _uploadMapTex(tex, pixels, w, h) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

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

    // Update Vitrix root veins & moisture texture only when crystalSim.version changes (or version is undefined)
    const cSys = sim?.crystalSim || sim?.crystals || sim?.map || this.map || null;
    const rootVersion = cSys?.version;
    const rootDirty = cSys !== this._lastRootRef || rootVersion === undefined || rootVersion !== this._lastRootVersion;
    if (!rootDirty) return;

    this._lastRootRef = cSys;
    if (rootVersion !== undefined) {
      this._lastRootVersion = rootVersion;
    }

    if (cSys?.rootTexData && cSys.rootTexData.length >= total * 4) {
      this._uploadMapTex(this.rootTex, cSys.rootTexData, size, size);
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
  }

  _gatherCrystalInstances(sim, time) {
    const cSys = sim?.crystalSim || sim?.crystals || sim?.crystalGrid || this.map?.crystals || null;
    const crystalVersion = cSys?.version;
    if (
      cSys &&
      cSys === this._lastCrystalRef &&
      crystalVersion !== undefined &&
      crystalVersion === this._lastCrystalVersion
    ) {
      return;
    }

    const virData = this.crystalInstData;
    const volData = this._voltaicInstData;
    const splitVoltaicMesh = Boolean(this._voltaicMesh && this._voltaicMesh !== this._viridianMesh);
    let virCount = 0;
    let volCount = 0;
    const size = this.mapSize;

    const pushCrystal = (wx, wy, wz, scale, yaw, phase, typeFloat, objSlot) => {
      const targetVol = splitVoltaicMesh && typeFloat > 0.5;
      const buf = targetVol ? volData : virData;
      const c = targetVol ? volCount : virCount;
      if (c >= MAX_CRYSTAL_INSTANCES) return;
      const o = c * 8;
      buf[o] = wx;
      buf[o + 1] = wy;
      buf[o + 2] = wz;
      buf[o + 3] = scale;
      buf[o + 4] = yaw;
      buf[o + 5] = phase;
      buf[o + 6] = typeFloat;
      buf[o + 7] = encodeObjectId(objSlot);
      if (targetVol) volCount++;
      else virCount++;
    };

    if (cSys && cSys.instanceData && typeof cSys.instanceCount === 'number') {
      const src = cSys.instanceData;
      const n = Math.min(cSys.instanceCount, MAX_CRYSTAL_INSTANCES);
      for (let i = 0; i < n; i++) {
        const s = i * 8;
        const typeFloat = src[s + 6] >= 1.5 ? 1.0 : 0.0;
        pushCrystal(
          src[s], src[s + 1], src[s + 2], src[s + 3],
          src[s + 4], src[s + 5], typeFloat, 180 + i,
        );
      }
    } else if (Array.isArray(cSys)) {
      for (let i = 0; i < cSys.length; i++) {
        const c = cSys[i];
        if (!c || (c.amount !== undefined && c.amount <= 0)) continue;
        const wx = c.x ?? ((c.tx + 0.5) * TILE_SIZE);
        const wz = c.z ?? ((c.tz + 0.5) * TILE_SIZE);
        const wy = c.y ?? this.sampleTerrainHeight(wx, wz);
        const amtNorm = c.amount !== undefined ? clamp(c.amount / 100, 0.15, 1.0) : 0.8;
        const sprout = c.sproutScale ?? 1.0;
        const scale = (c.scale ?? (0.42 + amtNorm * 0.78)) * sprout;
        const yaw = c.yaw ?? ((i * 2.39996) % (Math.PI * 2));
        const phase = c.phase ?? (i * 0.73);
        const typeFloat = (c.type === 'voltaic' || c.type === 2) ? 1.0 : 0.0;
        pushCrystal(wx, wy, wz, scale, yaw, phase, typeFloat, 180 + i);
      }
    } else if (cSys && (cSys.amount || cSys.amounts)) {
      const amounts = cSys.amount || cSys.amounts;
      const types = cSys.variant || cSys.type || cSys.types || cSys.crystalType;
      const sproutTime = cSys.sproutTime;
      for (let tz = 0; tz < size; tz++) {
        for (let tx = 0; tx < size; tx++) {
          const idx = tz * size + tx;
          const amt = amounts[idx];
          if (!amt || amt <= 0) continue;
          const tVal = types ? types[idx] : 1;
          const isVoltaic = tVal === 2 || tVal === 'voltaic' ? 1.0 : 0.0;

          const hash = Math.sin(tx * 12.9898 + tz * 78.233) * 43758.5453;
          const fractH = hash - Math.floor(hash);
          const wx = (tx + 0.35 + fractH * 0.3) * TILE_SIZE;
          const wz = (tz + 0.35 + ((fractH * 7.13) % 1) * 0.3) * TILE_SIZE;
          const wy = this.sampleTerrainHeight(wx, wz);

          const stage = amt >= 75 ? 1.0 : amt >= 50 ? 0.82 : amt >= 25 ? 0.64 : 0.44;
          let sprout = 1.0;
          if (sproutTime && sproutTime[idx] > 0) {
            const age = Math.max(0, time - sproutTime[idx]);
            if (age < 1.2) {
              const p = age / 1.2;
              sprout = 0.1 + 0.9 * (1 + Math.sin(p * Math.PI) * 0.18) * p;
            }
          }

          const yaw = fractH * Math.PI * 2;
          const phase = fractH * 6.283;
          pushCrystal(wx, wy, wz, stage * sprout, yaw, phase, isVoltaic, 180 + idx);
        }
      }
    }

    this.viridianInstCount = virCount;
    this.voltaicInstCount = volCount;
    this.crystalInstCount = virCount + volCount;
    const gl = this.gl;
    if (virCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this._crystalInstVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, virData.subarray(0, virCount * 8));
    }
    if (volCount > 0 && splitVoltaicMesh) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this._voltaicInstVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, volData.subarray(0, volCount * 8));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    this._lastCrystalRef = cSys;
    if (crystalVersion !== undefined) {
      this._lastCrystalVersion = crystalVersion;
    }
  }

  _isWorldVisible(sim, wx, wz) {
    return this.ignoreFog || !sim?.fog?.isWorldVisible || sim.fog.isWorldVisible(wx, wz);
  }

  _isBuildingExplored(sim, tx, tz, w, h) {
    if (this.ignoreFog || !sim?.fog) return true;
    if (typeof sim.fog.isFootprintExplored === 'function') {
      return sim.fog.isFootprintExplored(tx, tz, w, h);
    }
    if (typeof sim.fog.isExplored === 'function') {
      for (let dz = 0; dz < h; dz++) {
        for (let dx = 0; dx < w; dx++) {
          if (sim.fog.isExplored(tx + dx, tz + dz)) return true;
        }
      }
      return false;
    }
    return true;
  }

  _gatherPointLights(sim, camera) {
    const posRad = this._pointLightPosRad;
    const colInt = this._pointLightColor;
    let count = 0;

    const pushLight = (x, y, z, radius, r, g, b, intensity) => {
      if (count >= MAX_POINT_LIGHTS) return;
      const o = count * 4;
      posRad[o] = x;
      posRad[o + 1] = y;
      posRad[o + 2] = z;
      posRad[o + 3] = radius;
      colInt[o] = r;
      colInt[o + 1] = g;
      colInt[o + 2] = b;
      colInt[o + 3] = intensity;
      count++;
    };

    // Priority 1: explicit simulation dynamic lights + active explosion/prism FX
    const simLights = sim?.lights || [];
    for (let i = 0; i < simLights.length && count < MAX_POINT_LIGHTS; i++) {
      const l = simLights[i];
      if (!l || !this._isWorldVisible(sim, l.x, l.z)) continue;
      const fade = clamp((l.life ?? 1) / Math.max(0.01, l.maxLife ?? 1), 0, 1);
      pushLight(
        l.x, l.y ?? 1.2, l.z,
        l.radius ?? 9.0,
        l.r ?? 0.5, l.g ?? 1.0, l.b ?? 0.6,
        (l.intensity ?? 2.0) * fade,
      );
    }

    const effects = sim?.effects || sim?.fx || [];
    for (let i = 0; i < effects.length && count < MAX_POINT_LIGHTS; i++) {
      const fx = effects[i];
      if (!fx) continue;
      const kind = fx.kind || fx.type;
      if (
        kind === 'explosion' ||
        kind === 'crystalDetonate' ||
        kind === 'voltaic_burst' ||
        kind === 'voltaic' ||
        kind === 'prism' ||
        kind === 'catalyst_beam' ||
        kind === 'capture' ||
        fx.light
      ) {
        if (!this._isWorldVisible(sim, fx.x, fx.z)) continue;
        const life = fx.life ?? 1.0;
        const maxLife = fx.maxLife ?? 1.0;
        const fade = clamp(life / Math.max(0.01, maxLife), 0, 1);
        const isVoltaic =
          kind === 'crystalDetonate' ||
          kind === 'voltaic_burst' ||
          kind === 'voltaic' ||
          kind === 'prism' ||
          kind === 'catalyst_beam' ||
          kind === 'capture';
        const c = isVoltaic ? PALETTE.vitrix.voltaicGlow : PALETTE.fx.explosionOrange;
        const isCatalyst = kind === 'catalyst_beam';
        pushLight(
          fx.x,
          (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + (isCatalyst ? 3.5 : 1.2),
          fx.z,
          isCatalyst ? (fx.radius ?? 14.0) * 1.4 : (fx.radius ?? (fx.big ? 11.0 : 7.0)),
          c[0],
          c[1],
          c[2],
          fade * (isCatalyst ? 3.2 : fx.big ? 2.2 : 1.4),
        );
      }
    }

    // Priority 2: brightest crystal clusters closest to camera target
    const addCrystalLights = (buf, bufCount) => {
      if (bufCount <= 0 || count >= MAX_POINT_LIGHTS) return;
      const candidates = [];
      const cx = camera.targetX;
      const cz = camera.targetZ;
      const step = Math.max(1, Math.floor(bufCount / 40));
      for (let i = 0; i < bufCount; i += step) {
        const o = i * 8;
        const wx = buf[o];
        const wy = buf[o + 1];
        const wz = buf[o + 2];
        const scale = buf[o + 3];
        const type = buf[o + 6];
        const d2 = (wx - cx) * (wx - cx) + (wz - cz) * (wz - cz);
        if (d2 < 38 * 38) {
          candidates.push({ wx, wy, wz, scale, type, score: d2 - scale * 40 });
        }
      }
      candidates.sort((a, b) => a.score - b.score);
      for (let i = 0; i < candidates.length && count < MAX_POINT_LIGHTS; i++) {
        const k = candidates[i];
        const c = k.type > 0.5 ? PALETTE.vitrix.voltaicGlow : PALETTE.vitrix.viridianGlow;
        pushLight(k.wx, k.wy + 1.0, k.wz, 6.2 + k.scale * 2.2, c[0], c[1], c[2], 0.38 * k.scale);
      }
    };
    addCrystalLights(this._voltaicInstData, this.voltaicInstCount);
    addCrystalLights(this.crystalInstData, this.viridianInstCount);

    this._pointLightCount = count;
  }

  _updateLightMatrix(camera) {
    const halfSpan = 48.0;
    const texelWorld = (halfSpan * 2.0) / SHADOW_RES;

    // Snap target to shadow map texel grid to prevent shimmering when panning
    const tx = Math.round(camera.targetX / texelWorld) * texelWorld;
    const tz = Math.round(camera.targetZ / texelWorld) * texelWorld;

    this._lightTarget[0] = tx;
    this._lightTarget[1] = 0;
    this._lightTarget[2] = tz;

    const dist = 70.0;
    this._lightEye[0] = tx + this.sunDir[0] * dist;
    this._lightEye[1] = this.sunDir[1] * dist;
    this._lightEye[2] = tz + this.sunDir[2] * dist;

    Mat4.lookAt(this._lightView, this._lightEye, this._lightTarget, this._lightUp);
    Mat4.ortho(this._lightProj, -halfSpan, halfSpan, -halfSpan, halfSpan, 5.0, 155.0);
    Mat4.multiply(this._lightViewProj, this._lightProj, this._lightView);
  }

  _bindCommonLightingUniforms(program, camera, time) {
    const gl = this.gl;
    const u = program._uniforms;

    if (u.uViewProj) gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
    if (u.uView) gl.uniformMatrix4fv(u.uView, false, camera.view);
    if (u.uLightViewProj) gl.uniformMatrix4fv(u.uLightViewProj, false, this._lightViewProj);

    if (u.uSunDir) gl.uniform3fv(u.uSunDir, this.sunDir);
    if (u.uSunColor) gl.uniform3fv(u.uSunColor, this.sunColor);
    if (u.uSkyAmbient) gl.uniform3fv(u.uSkyAmbient, this.skyAmbient);
    if (u.uShadowTint) gl.uniform3fv(u.uShadowTint, this.shadowTint);
    if (u.uInkColor) gl.uniform3fv(u.uInkColor, this.inkColor);
    if (u.uFogExploredTint) gl.uniform3fv(u.uFogExploredTint, this.fogExploredTint);
    if (u.uHazeColor) gl.uniform3fv(u.uHazeColor, this.hazeColor);
    if (u.uCameraPos) gl.uniform3fv(u.uCameraPos, camera.eye);

    if (u.uMapWorldSize) gl.uniform1f(u.uMapWorldSize, this.mapWorldSize);
    if (u.uIgnoreFog) gl.uniform1f(u.uIgnoreFog, this.ignoreFog ? 1.0 : 0.0);
    if (u.uTime) gl.uniform1f(u.uTime, time);
    if (u.uShadowEnabled) gl.uniform1f(u.uShadowEnabled, this.graphics.shadows ? 1.0 : 0.0);

    if (u.uPointLightCount) gl.uniform1i(u.uPointLightCount, this._pointLightCount);
    if (u['uPointLightPosRad[0]'] || u.uPointLightPosRad) {
      gl.uniform4fv(u['uPointLightPosRad[0]'] || u.uPointLightPosRad, this._pointLightPosRad);
    }
    if (u['uPointLightColor[0]'] || u.uPointLightColor) {
      gl.uniform4fv(u['uPointLightColor[0]'] || u.uPointLightColor, this._pointLightColor);
    }

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowDepthTex);
    if (u.uShadowMap) gl.uniform1i(u.uShadowMap, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.procTex.hatchTex);
    if (u.uHatchTex) gl.uniform1i(u.uHatchTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.fogTex);
    if (u.uFogTex) gl.uniform1i(u.uFogTex, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.procTex.panelInkTex);
    if (u.uPanelInkTex) gl.uniform1i(u.uPanelInkTex, 3);
  }

  _computeNormalMat3(m) {
    // Upper-left 3x3 inverse transpose for uniform/non-uniform scaling
    const a00 = m[0], a01 = m[1], a02 = m[2];
    const a10 = m[4], a11 = m[5], a12 = m[6];
    const a20 = m[8], a21 = m[9], a22 = m[10];

    const b01 = a22 * a11 - a12 * a21;
    const b11 = -a22 * a10 + a12 * a20;
    const b21 = a21 * a10 - a11 * a20;
    let det = a00 * b01 + a01 * b11 + a02 * b21;
    if (!det) {
      this._normalMat.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      return this._normalMat;
    }
    det = 1.0 / det;
    const out = this._normalMat;
    out[0] = b01 * det;
    out[1] = (-a22 * a01 + a02 * a21) * det;
    out[2] = (a12 * a01 - a02 * a11) * det;
    out[3] = b11 * det;
    out[4] = (a22 * a00 - a02 * a20) * det;
    out[5] = (-a12 * a00 + a02 * a10) * det;
    out[6] = b21 * det;
    out[7] = (-a21 * a00 + a01 * a20) * det;
    out[8] = (a11 * a00 - a01 * a10) * det;
    return out;
  }

  _computePartMatrix(out, parentMat, part, entity, isBuilding, time, sim, allParts = null) {
    const role = part.role || 'body';
    const pivot = part.pivot || [0, 0, 0];
    let rx = 0, ry = 0, rz = 0;
    let tx = 0, ty = 0, tz = 0;
    let sx = 1, sy = 1, sz = 1;

    if (isBuilding) {
      const teamState = sim?.teams?.[entity.team];
      const poweredOff = Boolean(entity.poweredOff);
      const lowPower = entity.lowPower || teamState?.lowPower || sim?.lowPower?.[entity.faction];
      const powerMult = poweredOff ? 0.0 : lowPower ? 0.35 : 1.0;

      if (role === 'radar' || role === 'dish') {
        ry = poweredOff ? 0 : time * 0.8 * powerMult;
      } else if (role === 'crane') {
        const active = !poweredOff && (entity.active || (teamState?.queues?.building?.length > 0 || teamState?.queues?.vehicle?.length > 0));
        ry = active ? Math.sin(time * 1.4) * 0.35 : 0;
      } else if (role === 'turbine') {
        ry = time * 3.8 * powerMult;
      } else if (role === 'ring' || role === 'holo') {
        ry = poweredOff ? 0 : -time * 1.6 * powerMult;
        ty = poweredOff ? 0 : Math.sin(time * 2.0) * 0.15;
      } else if (role === 'beacon') {
        const pulse = !poweredOff && entity.unloading ? 1.0 + 0.15 * Math.sin(time * 8.0) : 1.0;
        sx = pulse; sy = pulse; sz = pulse;
      } else if (role === 'crusher') {
        ry = poweredOff ? 0 : (entity.unloading ? time * 5.2 : time * 0.8);
      } else if (role === 'cargo' && entity.type === 'silo') {
        const cap = Math.max(1, teamState?.storageCap || 1500);
        const fill = clamp((teamState?.credits || 500) / cap, 0.15, 1.0);
        sy = fill;
      } else if (role === 'turret' || role === 'head') {
        ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
        tz = entity.recoil ? entity.recoil * 0.7 : 0;
      } else if (role === 'spire' || role === 'crystal') {
        const charge = poweredOff ? 0 : (entity.charge || 0);
        ry = poweredOff ? 0 : time * (0.9 + charge * 4.5);
        ty = charge * 0.25;
      }
    } else {
      const walkPhase = entity.walkPhase || 0;
      const spd = Math.hypot(entity.vx || 0, entity.vz || 0);
      const moving = entity.moving || spd > 0.2 || (entity.speedNow ?? 0) > 0.2;
      const stateStr = String(entity.state || '').toLowerCase();

      if (role === 'chassis' || role === 'body') {
        if (entity.type === 'harvester' && moving) {
          rx = Math.sin(time * 9.0) * 0.03;
        } else if (entity.type === 'scout') {
          rz = entity.roll ?? clamp((entity.angularVel || 0) * 0.15, -0.18, 0.18);
        } else if (moving && (entity.type === 'droid' || entity.type === 'purge')) {
          ty = Math.abs(Math.sin(walkPhase)) * 0.06;
        }
      } else if (role === 'jaw' || role === 'scoop') {
        if (stateStr === 'harvesting') {
          rx = -0.05 + Math.sin(time * Math.PI * 2 * 4.5) * 0.2;
        }
      } else if (role === 'cargo') {
        const cargoAmt = entity.cargo || 0;
        if (cargoAmt <= 0) {
          sy = 0;
        } else {
          const cap = entity.cargoCapacity || entity.cargoCap || UNITS.harvester.cargoCapacity || 35;
          const frac = clamp(cargoAmt / cap, 0, 1);
          sy = Math.max(0.05, frac);
        }
      } else if (role === 'turret') {
        ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
        tz = entity.recoil ? entity.recoil : 0;
      } else if (role === 'torso') {
        ty = moving ? Math.abs(Math.sin(walkPhase)) * 0.12 : 0;
        ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
      } else if (role === 'legL') {
        rx = moving ? Math.sin(walkPhase) * 0.45 : 0;
      } else if (role === 'legR') {
        rx = moving ? -Math.sin(walkPhase) * 0.45 : 0;
      }
    }

    let baseMat = parentMat;
    if (part.parent && allParts) {
      const parentPart = allParts.find((p) => p.role === part.parent);
      if (parentPart) {
        const pPivot = parentPart.pivot || [0, 0, 0];
        const pYaw = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
        // Apply parent's rotation around parent pivot, and child pivot is local relative to parent pivot in models.js
        const tmpA = this._tmpMatA;
        const tmpB = this._tmpMatB;
        const tmpC = this._tmpMatC;
        Mat4.fromTRS(tmpA, pPivot[0], pPivot[1], pPivot[2], 0, pYaw, 0, 1, 1, 1);
        Mat4.fromTRS(tmpB, pivot[0], pivot[1], pivot[2], rx, ry, rz, sx, sy, sz);
        Mat4.multiply(tmpC, tmpA, tmpB);
        Mat4.fromTRS(tmpA, -(pPivot[0] + pivot[0]), -(pPivot[1] + pivot[1]), -(pPivot[2] + pivot[2]), 0, 0, 0, 1, 1, 1);
        Mat4.multiply(tmpB, tmpC, tmpA);
        // Also apply recoil translation along turret's forward direction before un-pivoting
        if (tz !== 0) {
          Mat4.fromTRS(tmpA, pPivot[0], pPivot[1], pPivot[2], 0, pYaw, 0, 1, 1, 1);
          Mat4.fromTRS(tmpC, pivot[0], pivot[1], pivot[2] + tz, rx, ry, rz, sx, sy, sz);
          Mat4.multiply(tmpB, tmpA, tmpC);
          Mat4.fromTRS(tmpA, -(pPivot[0] + pivot[0]), -(pPivot[1] + pivot[1]), -(pPivot[2] + pivot[2]), 0, 0, 0, 1, 1, 1);
          Mat4.multiply(tmpC, tmpB, tmpA);
          Mat4.multiply(out, parentMat, tmpC);
        } else {
          Mat4.multiply(out, parentMat, tmpB);
        }
        return;
      }
    }

    if (rx === 0 && ry === 0 && rz === 0 && tx === 0 && ty === 0 && tz === 0 && sx === 1 && sy === 1 && sz === 1) {
      out.set(baseMat);
      return;
    }

    // Pivot transform: T(pivot + offset) * R * S * T(-pivot)
    const [px, py, pz] = pivot;
    Mat4.fromTRS(this._partMat, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
    Mat4.fromTRS(this._invPivotMat, -px, -py, -pz, 0, 0, 0, 1, 1, 1);
    Mat4.multiply(this._localPartMat, this._partMat, this._invPivotMat);
    Mat4.multiply(out, baseMat, this._localPartMat);
  }

  _buildRenderables(sim, time, alpha) {
    const drawList = [];
    let objCounter = 1;
    const models = this.modelLibrary?.models || {};

    // Buildings
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const model = models[b.type];
      if (!model || !model.parts) continue;

      const def = BUILDINGS[b.type] || { w: 2, h: 2 };
      const bw = b.w ?? def.w;
      const bh = b.h ?? def.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bw * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bh * 0.5);
      if (b.team !== 0 && !this._isBuildingExplored(sim, btx, btz, bw, bh)) continue;

      const wx = b.x ?? ((btx + bw * 0.5) * TILE_SIZE);
      const wz = b.z ?? ((btz + bh * 0.5) * TILE_SIZE);
      const wy = b.y ?? this.sampleTerrainHeight(wx, wz);
      const buildProg = b.buildProgress ?? (b.built === false ? 0.5 : 1.0);
      const scaleY = buildProg < 1.0 ? 0.25 + 0.75 * buildProg : 1.0;

      const faction = b.faction || sim?.teams?.[b.team]?.faction || (b.team === 1 ? 'glassbone' : 'ironbloom');
      drawList.push({
        entity: b,
        model,
        isBuilding: true,
        wx,
        wy,
        wz,
        yaw: b.yaw || 0,
        sx: 1,
        sy: scaleY,
        sz: 1,
        objectId: encodeObjectId(objCounter++),
        factionColors: getFactionColors(faction),
        emissiveBoost: b.poweredOff ? 0.08 : (b.type === 'obelisk' ? 1.0 + (b.charge || 0) * 1.5 : 1.0),
        buildProgress: buildProg,
        hitFlash: b.hitFlash || 0,
      });
    }

    // Map Salvage Relays (neutral / captured Alloy capture points)
    const salvageNodes = sim?.salvageNodes || [];
    const salvageModel = models.salvageNode;
    if (salvageModel && salvageModel.parts) {
      for (let i = 0; i < salvageNodes.length; i++) {
        const sn = salvageNodes[i];
        if (!sn || !this._isBuildingExplored(sim, sn.tx, sn.tz, 1, 1)) continue;
        const ownerFaction = sn.owner === 0
          ? (sim?.teams?.[0]?.faction || 'ironbloom')
          : sn.owner === 1
            ? (sim?.teams?.[1]?.faction || 'glassbone')
            : null;
        const factionColors = ownerFaction
          ? getFactionColors(ownerFaction)
          : {
              primary: PALETTE.metal.gunmetal,
              secondary: PALETTE.fx.gold,
              accent: PALETTE.vitrix.voltaicMid,
            };
        drawList.push({
          entity: { id: 90000 + sn.id, yaw: sn.animPhase || 0, animPhase: sn.animPhase || 0, type: 'salvageNode' },
          model: salvageModel,
          isBuilding: true,
          wx: sn.x,
          wy: sn.y ?? this.sampleTerrainHeight(sn.x, sn.z),
          wz: sn.z,
          yaw: 0,
          sx: 1,
          sy: 1,
          sz: 1,
          objectId: encodeObjectId(objCounter++),
          factionColors,
          emissiveBoost: sn.owner >= 0 ? 1.25 : 0.7,
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    // Units
    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const model = models[u.type];
      if (!model || !model.parts) continue;

      const wx = lerp(u.prevX ?? u.x, u.x, alpha);
      const wz = lerp(u.prevZ ?? u.z, u.z, alpha);
      if (u.team !== 0 && !this._isWorldVisible(sim, wx, wz)) continue;
      let wy = this.sampleTerrainHeight(wx, wz);
      const isFlying = Boolean(u.flying || UNITS[u.type]?.flying);
      if (isFlying) {
        const hoverH = u.hoverHeight ?? UNITS[u.type]?.hoverHeight ?? 3.8;
        wy += hoverH + Math.sin(time * 4 + (u.id || i)) * 0.14;
      } else if (u.maglev || UNITS[u.type]?.maglev) {
        const hoverOff = u.hoverOffset ?? UNITS[u.type]?.hoverOffset ?? 0.35;
        wy = (u.y !== undefined ? u.y : wy) + hoverOff + Math.sin(time * 6 + (u.id || i)) * 0.05;
      } else if (u.y !== undefined) {
        wy = u.y;
      }
      const yaw = lerpAngle(u.prevYaw ?? u.yaw ?? 0, u.yaw ?? 0, alpha);
      const faction = u.faction || sim?.teams?.[u.team]?.faction || (u.team === 1 ? 'glassbone' : 'ironbloom');

      drawList.push({
        entity: u,
        model,
        isBuilding: false,
        wx,
        wy,
        wz,
        yaw,
        sx: 1,
        sy: 1,
        sz: 1,
        objectId: encodeObjectId(objCounter++),
        factionColors: getFactionColors(faction),
        emissiveBoost: 1.0,
        buildProgress: 1.0,
        hitFlash: u.hitFlash || 0,
      });
    }

    // Seep Mother Nodes
    const seeps = sim?.seeps || sim?.map?.seepNodes || sim?.map?.seeps || this.map?.seepNodes || this.map?.seeps || [];
    const seepModel = this.modelLibrary?.crystals?.seep;
    if (seepModel) {
      const parts = seepModel.parts || [seepModel];
      for (let i = 0; i < seeps.length; i++) {
        const s = seeps[i];
        if (!s) continue;
        const wx = s.x ?? ((s.tx + 0.5) * TILE_SIZE);
        const wz = s.z ?? ((s.tz + 0.5) * TILE_SIZE);
        const wy = s.y ?? this.sampleTerrainHeight(wx, wz);
        drawList.push({
          entity: s,
          model: { parts },
          isBuilding: true,
          wx,
          wy,
          wz,
          yaw: s.yaw || 0,
          sx: 1,
          sy: 1,
          sz: 1,
          objectId: encodeObjectId(objCounter++),
          factionColors: {
            primary: PALETTE.vitrix.voltaicMid,
            secondary: PALETTE.vitrix.viridianCore,
            accent: PALETTE.terrain.cliff,
          },
          emissiveBoost: 1.15 + 0.25 * Math.sin(time * 2.5 + i),
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    // Dynamic / Preview Props (static map.props are hardware-instanced via _propBatches)
    const previewProps = sim?.previewProp ? [sim.previewProp] : sim?.dynamicProps || [];
    if (previewProps.length > 0) {
      const propModels = this.modelLibrary?.props || {};
      for (let i = 0; i < previewProps.length; i++) {
        const p = previewProps[i];
        if (!p) continue;
        const pm = propModels[p.type] || propModels.rockCrag || propModels.ruin;
        if (!pm) continue;
        const parts = Array.isArray(pm.parts) ? pm.parts : [pm];
        const wx = p.x ?? 0;
        const wz = p.z ?? 0;
        const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
        const sc = p.scale ?? 1.0;
        drawList.push({
          entity: p,
          model: { parts },
          isBuilding: false,
          wx,
          wy,
          wz,
          yaw: p.yaw || 0,
          sx: sc,
          sy: sc,
          sz: sc,
          objectId: encodeObjectId(objCounter++),
          factionColors: getFactionColors('ironbloom'),
          emissiveBoost: 1.0,
          buildProgress: 1.0,
          hitFlash: 0,
        });
      }
    }

    return drawList;
  }

  _drawShadowPass(drawList, sim, time) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, SHADOW_RES, SHADOW_RES);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    const prog = this.programs.shadowDepth;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(prog._uniforms.uLightViewProj, false, this._lightViewProj);

    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (!part.vao || !part.indexCount) continue;
        if (!item.isBuilding && part.role === 'cargo' && (item.entity.cargo || 0) <= 0) continue;
        this._computePartMatrix(
          this._worldPartMat,
          this._modelMat,
          part,
          item.entity,
          item.isBuilding,
          time,
          sim,
          parts,
        );
        gl.uniformMatrix4fv(prog._uniforms.uModel, false, this._worldPartMat);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += part.indexCount / 3;
      }
    }

    // Instanced static environment props (skip tiny bushMoss to keep shadow pass super fast)
    if (this._propBatches.length > 0) {
      const iProg = this.programs.shadowInstanced;
      gl.useProgram(iProg);
      gl.uniformMatrix4fv(iProg._uniforms.uLightViewProj, false, this._lightViewProj);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        if (!batch.castShadow || batch.count <= 0) continue;
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, batch.count);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * batch.count;
        }
      }
    }

    // Skip instanced crystal shadow casting so translucent/emissive crystal clusters don't turn pitch black

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setGraphicsOptions(opts = {}) {
    this.graphics = {
      ...this.graphics,
      ...opts,
    };
  }

  _drawGBufferPass(drawList, sim, camera, time, uiState = null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.gbuffer.fbo);
    gl.viewport(0, 0, this.gbuffer.width, this.gbuffer.height);

    // Clear each MRT attachment cleanly
    gl.clearBufferfv(gl.COLOR, 0, [PALETTE.ink[0], PALETTE.ink[1], PALETTE.ink[2], 1.0]);
    gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 1.0, 0.0]);
    gl.clearBufferfv(gl.COLOR, 2, [0.0, 0.0, 0.0, 1.0]);
    gl.clearBufferfv(gl.DEPTH, 0, [1.0]);

    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    // 1. Terrain
    if (this.terrainMesh && this.terrainMesh.vao) {
      const tProg = this.programs.terrainCel;
      gl.useProgram(tProg);
      this._bindCommonLightingUniforms(tProg, camera, time);

      const placement = uiState?.placement;
      const showGrid = Boolean(placement && placement.tx !== undefined && placement.tz !== undefined);
      if (tProg._uniforms.uShowPlacementGrid) {
        gl.uniform1f(tProg._uniforms.uShowPlacementGrid, showGrid ? 1.0 : 0.0);
      }
      if (tProg._uniforms.uPlacementCenter) {
        const bDef = showGrid ? BUILDINGS[placement.type] : null;
        const pw = placement?.w ?? bDef?.w ?? 2;
        const ph = placement?.h ?? bDef?.h ?? 2;
        const cx = showGrid ? (placement.tx + pw * 0.5) * TILE_SIZE : 0;
        const cz = showGrid ? (placement.tz + ph * 0.5) * TILE_SIZE : 0;
        gl.uniform2f(tProg._uniforms.uPlacementCenter, cx, cz);
      }

      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.procTex.noiseTex);
      if (tProg._uniforms.uNoiseTex) gl.uniform1i(tProg._uniforms.uNoiseTex, 4);

      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.rootTex);
      if (tProg._uniforms.uRootTex) gl.uniform1i(tProg._uniforms.uRootTex, 5);

      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, this.biomeTex);
      if (tProg._uniforms.uBiomeTex) gl.uniform1i(tProg._uniforms.uBiomeTex, 6);

      gl.bindVertexArray(this.terrainMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.terrainMesh.indexCount, gl.UNSIGNED_INT, 0);
      this._stats.drawCalls++;
      this._stats.triangles += this.terrainMesh.indexCount / 3;
    }

    // 2. Buildings, Units, Seeps, Props
    if (drawList.length > 0) {
      const mProg = this.programs.meshCel;
      const u = mProg._uniforms;
      gl.useProgram(mProg);
      this._bindCommonLightingUniforms(mProg, camera, time);

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);

        gl.uniform1f(u.uObjectId, item.objectId);
        gl.uniform3fv(u.uFactionPrimary, item.factionColors.primary);
        gl.uniform3fv(u.uFactionSecondary, item.factionColors.secondary);
        gl.uniform3fv(u.uFactionAccent, item.factionColors.accent);
        gl.uniform1f(u.uHitFlash, item.hitFlash);
        gl.uniform1f(u.uEmissiveBoost, item.emissiveBoost);
        gl.uniform1f(u.uBuildProgress, item.buildProgress);

        const parts = item.model.parts;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          if (!part.vao || !part.indexCount) continue;
          if (!item.isBuilding && part.role === 'cargo' && (item.entity.cargo || 0) <= 0) continue;

          this._computePartMatrix(
            this._worldPartMat,
            this._modelMat,
            part,
            item.entity,
            item.isBuilding,
            time,
            sim,
            parts,
          );
          gl.uniformMatrix4fv(u.uModel, false, this._worldPartMat);
          gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(this._worldPartMat));

          // Cargo color override on Bulk Harvester rear cargo mesh
          if (!item.isBuilding && part.role === 'cargo') {
            const isVoltaic = item.entity.cargoType === 'voltaic' || item.entity.cargoVariant === 2;
            const cCol = isVoltaic ? PALETTE.vitrix.voltaicMid : PALETTE.vitrix.viridianCore;
            gl.uniform3fv(u.uTint, cCol);
          } else {
            gl.uniform3f(u.uTint, 1, 1, 1);
          }

          gl.bindVertexArray(part.vao);
          gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
          this._stats.drawCalls++;
          this._stats.triangles += part.indexCount / 3;
        }
      }
    }

    // 3. Hardware-Instanced Environment Props (~6 draw calls for 400+ trees, bushes, towers, signs, pipes, rocks)
    if (this._propBatches.length > 0) {
      const pProg = this.programs.propInstanced;
      gl.useProgram(pProg);
      this._bindCommonLightingUniforms(pProg, camera, time);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        if (batch.count <= 0) continue;
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, batch.count);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * batch.count;
        }
      }
    }

    // 4. Instanced Vitrix Crystals (Viridian + Voltaic)
    const drawCrystalBatch = (mesh, instCount) => {
      if (instCount <= 0 || !mesh) return;
      const instVao = this._crystalVaos.get(mesh);
      if (!instVao) return;
      const cProg = this.programs.crystalInstanced;
      gl.useProgram(cProg);
      this._bindCommonLightingUniforms(cProg, camera, time);
      gl.bindVertexArray(instVao);
      gl.drawElementsInstanced(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_INT, 0, instCount);
      this._stats.drawCalls++;
      this._stats.triangles += (mesh.indexCount / 3) * instCount;
    };
    drawCrystalBatch(this._viridianMesh, this.viridianInstCount);
    if (this._voltaicMesh && this._voltaicMesh !== this._viridianMesh) {
      drawCrystalBatch(this._voltaicMesh, this.voltaicInstCount);
    }

    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _drawBloomPass() {
    const gl = this.gl;
    const b = this.bloom;
    const prog = this.programs.bloomBlur;
    const u = prog._uniforms;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.bindVertexArray(this.quad.vao);
    gl.uniform2f(u.uTexelSize, 1 / b.width, 1 / b.height);

    // Pass 1: Horizontal RT2 -> bloomA
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fboA);
    gl.viewport(0, 0, b.width, b.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt2);
    gl.uniform1i(u.uTex, 0);
    gl.uniform2f(u.uDirection, 1, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 2: Vertical bloomA -> bloomB
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fboB);
    gl.bindTexture(gl.TEXTURE_2D, b.texA);
    gl.uniform2f(u.uDirection, 0, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 3 & 4: Soften wide glow radius
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fboA);
    gl.bindTexture(gl.TEXTURE_2D, b.texB);
    gl.uniform2f(u.uDirection, 1.5, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fboB);
    gl.bindTexture(gl.TEXTURE_2D, b.texA);
    gl.uniform2f(u.uDirection, 0, 1.5);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this._stats.drawCalls += 4;
    this._stats.triangles += 8;
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  _drawCompositePass() {
    const gl = this.gl;
    const prog = this.programs.composite;
    const u = prog._uniforms;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    gl.useProgram(prog);
    gl.bindVertexArray(this.quad.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt0);
    gl.uniform1i(u.uColorTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
    gl.uniform1i(u.uNormalDepthIdTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.bloom.texB);
    gl.uniform1i(u.uBloomTex, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt2);
    gl.uniform1i(u.uEmissiveTex, 3);

    gl.uniform2f(u.uResolution, this.width, this.height);
    gl.uniform3fv(u.uInkColor, this.inkColor);
    gl.uniform1f(u.uBloomStrength, this.graphics.bloom ? 0.92 : 0.0);
    if (u.uOutlineStrength) gl.uniform1f(u.uOutlineStrength, this.graphics.outlines ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    this._stats.drawCalls++;
    this._stats.triangles += 2;
    gl.bindVertexArray(null);
  }

  // ---- Dynamic FX Geometry Helpers ----

  _ensureFxCapacity(extraVerts, extraIndices) {
    if (this._fxVertCount + extraVerts > this._fxVerts.length / VERTEX_STRIDE_FLOATS) {
      const next = new Float32Array(this._fxVerts.length * 2);
      next.set(this._fxVerts);
      this._fxVerts = next;
    }
    if (this._fxIndexCount + extraIndices > this._fxIndices.length) {
      const next = new Uint32Array(this._fxIndices.length * 2);
      next.set(this._fxIndices);
      this._fxIndices = next;
    }
  }

  _pushFxVert(x, y, z, u, v, r, g, b, emissive, alpha, mode, skipDepth = 0) {
    const o = this._fxVertCount * VERTEX_STRIDE_FLOATS;
    const arr = this._fxVerts;
    arr[o] = x;
    arr[o + 1] = y;
    arr[o + 2] = z;
    arr[o + 3] = skipDepth;
    arr[o + 4] = 1;
    arr[o + 5] = 0;
    arr[o + 6] = u;
    arr[o + 7] = v;
    arr[o + 8] = r;
    arr[o + 9] = g;
    arr[o + 10] = b;
    arr[o + 11] = emissive;
    arr[o + 12] = alpha;
    arr[o + 13] = mode;
    return this._fxVertCount++;
  }

  _pushFxQuad(p0, p1, p2, p3, col, emissive, alpha, mode, skipDepth = 0) {
    this._ensureFxCapacity(4, 6);
    const v0 = this._pushFxVert(p0[0], p0[1], p0[2], 0, 0, col[0], col[1], col[2], emissive, alpha, mode, skipDepth);
    const v1 = this._pushFxVert(p1[0], p1[1], p1[2], 1, 0, col[0], col[1], col[2], emissive, alpha, mode, skipDepth);
    const v2 = this._pushFxVert(p2[0], p2[1], p2[2], 1, 1, col[0], col[1], col[2], emissive, alpha, mode, skipDepth);
    const v3 = this._pushFxVert(p3[0], p3[1], p3[2], 0, 1, col[0], col[1], col[2], emissive, alpha, mode, skipDepth);
    const idx = this._fxIndices;
    idx[this._fxIndexCount++] = v0;
    idx[this._fxIndexCount++] = v1;
    idx[this._fxIndexCount++] = v2;
    idx[this._fxIndexCount++] = v0;
    idx[this._fxIndexCount++] = v2;
    idx[this._fxIndexCount++] = v3;
  }

  _pushGroundLine(ax, ay, az, bx, by, bz, halfWidth, col, emissive, alpha, skipDepth = 0) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz) || 1;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;
    this._pushFxQuad(
      [ax - px, ay, az - pz],
      [ax + px, ay, az + pz],
      [bx + px, by, bz + pz],
      [bx - px, by, bz - pz],
      col,
      emissive,
      alpha,
      0.0,
      skipDepth,
    );
  }

  _pushBillboardQuad(cx, cy, cz, halfW, halfH, camera, col, emissive, alpha, mode) {
    // Extract camera right & up vectors from view matrix rows
    const v = camera.view;
    const rx = v[0], ry = v[4], rz = v[8];
    const ux = v[1], uy = v[5], uz = v[9];
    this._pushFxQuad(
      [cx - rx * halfW - ux * halfH, cy - ry * halfW - uy * halfH, cz - rz * halfW - uz * halfH],
      [cx + rx * halfW - ux * halfH, cy + ry * halfW - uy * halfH, cz + rz * halfW - uz * halfH],
      [cx + rx * halfW + ux * halfH, cy + ry * halfW + uy * halfH, cz + rz * halfW + uz * halfH],
      [cx - rx * halfW + ux * halfH, cy - ry * halfW + uy * halfH, cz - rz * halfW + uz * halfH],
      col,
      emissive,
      alpha,
      mode,
      0,
    );
  }

  _pushVerticalColumn(cx, baseY, cz, height, halfW, camera, col, emissive, alpha) {
    const v = camera.view;
    const rx = v[0];
    const rz = v[8];
    const hLen = Math.hypot(rx, rz) || 1;
    const hx = (rx / hLen) * halfW;
    const hz = (rz / hLen) * halfW;
    this._pushFxQuad(
      [cx - hx, baseY, cz - hz],
      [cx + hx, baseY, cz + hz],
      [cx + hx, baseY + height, cz + hz],
      [cx - hx, baseY + height, cz - hz],
      col,
      emissive,
      alpha,
      6.0,
      0,
    );
  }

  _pushDashedGroundPath(startX, startZ, rawPoints, col, closeLoop = false) {
    if (!Array.isArray(rawPoints) || rawPoints.length === 0) return;
    const pts = [];
    for (let i = 0; i < rawPoints.length; i++) {
      const pt = rawPoints[i];
      if (!pt) continue;
      if (Array.isArray(pt)) pts.push([pt[0], pt[1]]);
      else if (pt.x !== undefined && pt.z !== undefined) pts.push([pt.x, pt.z]);
      else if (pt.wx !== undefined && pt.wz !== undefined) pts.push([pt.wx, pt.wz]);
      else if (pt.tx !== undefined && pt.tz !== undefined) {
        pts.push([(pt.tx + 0.5) * TILE_SIZE, (pt.tz + 0.5) * TILE_SIZE]);
      }
    }
    if (pts.length === 0) return;

    const dashLen = 0.65;
    const gapLen = 0.45;
    const stepLen = dashLen + gapLen;
    let prevX = startX;
    let prevZ = startZ;

    const drawSeg = (ax, az, bx, bz) => {
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) return;
      for (let d = 0; d < len; d += stepLen) {
        const t0 = d / len;
        const t1 = Math.min(1.0, (d + dashLen) / len);
        const sx0 = lerp(ax, bx, t0);
        const sz0 = lerp(az, bz, t0);
        const sx1 = lerp(ax, bx, t1);
        const sz1 = lerp(az, bz, t1);
        const sy0 = this.sampleTerrainHeight(sx0, sz0) + 0.14;
        const sy1 = this.sampleTerrainHeight(sx1, sz1) + 0.14;
        this._pushGroundLine(sx0, sy0, sz0, sx1, sy1, sz1, 0.065, col, 1.0, 0.88, 1);
      }
    };

    for (let i = 0; i < pts.length; i++) {
      const [nx, nz] = pts[i];
      drawSeg(prevX, prevZ, nx, nz);
      const ny = this.sampleTerrainHeight(nx, nz) + 0.14;
      const r = 0.42;
      this._pushFxQuad(
        [nx - r, ny, nz - r],
        [nx + r, ny, nz - r],
        [nx + r, ny, nz + r],
        [nx - r, ny, nz + r],
        col,
        1.1,
        0.9,
        3.0,
        1,
      );
      prevX = nx;
      prevZ = nz;
    }
    if (closeLoop && pts.length >= 2) {
      drawSeg(prevX, prevZ, pts[0][0], pts[0][1]);
    }
  }

  _pushSelectionBrackets(cx, cy, cz, halfW, halfD, col, alpha = 0.95) {
    const cornerLen = Math.min(halfW, halfD) * 0.45;
    const lw = 0.08;
    const y = cy + 0.08;
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = corners[i];
      const vx = cx + sx * halfW;
      const vz = cz + sz * halfD;
      // Horizontal arm
      this._pushGroundLine(vx, y, vz, vx - sx * cornerLen, y, vz, lw, col, 0.85, alpha, 0);
      // Vertical arm
      this._pushGroundLine(vx, y, vz, vx, y, vz - sz * cornerLen, lw, col, 0.85, alpha, 0);
    }
  }

  _buildFxBatch(sim, camera, uiState, time, alpha) {
    this._fxVertCount = 0;
    this._fxIndexCount = 0;

    const selectedSet = uiState?.selectedIds instanceof Set ? uiState.selectedIds : null;

    // 1. Selection brackets (ref_hud_vfx.png corner bracket style) & Rally lines
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const isSelected = b.selected || (selectedSet && selectedSet.has(b.id));
      if (!isSelected) continue;

      const def = BUILDINGS[b.type] || { w: 2, h: 2 };
      const bw = (b.w ?? def.w) * TILE_SIZE * 0.5 + 0.25;
      const bd = (b.h ?? def.h) * TILE_SIZE * 0.5 + 0.25;
      const bx = b.x ?? ((b.tx + (b.w ?? def.w) * 0.5) * TILE_SIZE);
      const bz = b.z ?? ((b.tz + (b.h ?? def.h) * 0.5) * TILE_SIZE);
      const by = b.y ?? this.sampleTerrainHeight(bx, bz);
      this._pushSelectionBrackets(bx, by, bz, bw, bd, PALETTE.fx.selectGreen, 0.96);

      // Rally line for Droid Assembly / War Foundry
      if (b.rallyX !== undefined && b.rallyZ !== undefined) {
        const ry = this.sampleTerrainHeight(b.rallyX, b.rallyZ) + 0.1;
        const segments = 10;
        for (let s = 0; s < segments; s += 2) {
          const t0 = s / segments;
          const t1 = (s + 1) / segments;
          this._pushGroundLine(
            lerp(bx, b.rallyX, t0), lerp(by + 0.2, ry, t0), lerp(bz, b.rallyZ, t0),
            lerp(bx, b.rallyX, t1), lerp(by + 0.2, ry, t1), lerp(bz, b.rallyZ, t1),
            0.07,
            PALETTE.fx.harvestCyan,
            0.9,
            0.85,
            1,
          );
        }
        this._pushFxQuad(
          [b.rallyX - 0.8, ry, b.rallyZ - 0.8],
          [b.rallyX + 0.8, ry, b.rallyZ - 0.8],
          [b.rallyX + 0.8, ry, b.rallyZ + 0.8],
          [b.rallyX - 0.8, ry, b.rallyZ + 0.8],
          PALETTE.fx.harvestCyan,
          1.0,
          0.95,
          3.0,
          1,
        );
      }
    }

    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const ux = lerp(u.prevX ?? u.x, u.x, alpha);
      const uz = lerp(u.prevZ ?? u.z, u.z, alpha);
      const visible = this._isWorldVisible(sim, ux, uz);
      if (u.team !== 0 && !visible) continue;

      const groundY = this.sampleTerrainHeight(ux, uz);
      const isFlying = Boolean(u.flying || UNITS[u.type]?.flying);
      const uy = isFlying ? groundY : (u.y ?? groundY);
      const rad = (u.radius ?? UNITS[u.type]?.radius ?? 0.65) + 0.3;
      const isSelected = Boolean(u.selected || (selectedSet && selectedSet.has(u.id)));

      // Crisp dark-ink oval drop shadow & hover ring beneath flying gunships or maglev units
      if (isFlying) {
        const sw = rad * 1.05;
        const sd = rad * 0.82;
        const sy = groundY + 0.05;
        this._pushFxQuad(
          [ux - sw, sy, uz - sd],
          [ux + sw, sy, uz - sd],
          [ux + sw, sy, uz + sd],
          [ux - sw, sy, uz + sd],
          PALETTE.ink,
          0.0,
          0.46,
          5.0,
          0,
        );
        const hr = rad * 1.12;
        this._pushFxQuad(
          [ux - hr, sy + 0.02, uz - hr],
          [ux + hr, sy + 0.02, uz - hr],
          [ux + hr, sy + 0.02, uz + hr],
          [ux - hr, sy + 0.02, uz + hr],
          PALETTE.vitrix.voltaicMid,
          0.9,
          0.32,
          3.0,
          0,
        );
      } else if (u.maglev || UNITS[u.type]?.maglev) {
        const sy = groundY + 0.05;
        const hr = rad * 0.95;
        this._pushFxQuad(
          [ux - hr, sy, uz - hr],
          [ux + hr, sy, uz - hr],
          [ux + hr, sy, uz + hr],
          [ux - hr, sy, uz + hr],
          PALETTE.vitrix.voltaicMid,
          0.85,
          0.35 + 0.12 * Math.sin(time * 8 + i),
          3.0,
          0,
        );
      }

      // EMP disruption arcs around stunned units
      if ((u.empTimer || 0) > 0 && visible) {
        const er = rad * 0.95;
        const ay = uy + (isFlying ? 0.6 : 0.9);
        const ang = time * 14 + i * 1.7;
        this._pushGroundLine(
          ux + Math.cos(ang) * er * 0.4, ay + 0.3, uz + Math.sin(ang) * er * 0.4,
          ux - Math.cos(ang) * er * 0.5, ay - 0.1, uz - Math.sin(ang) * er * 0.5,
          0.06, PALETTE.vitrix.voltaicCore, 1.9, 0.9, 0,
        );
      }

      if (isSelected) {
        const col = u.type === 'harvester' ? PALETTE.fx.harvestCyan : PALETTE.fx.selectGreen;
        this._pushSelectionBrackets(ux, uy, uz, rad, rad, col, 0.95);
        if (u.waypoints?.length) {
          this._pushDashedGroundPath(ux, uz, u.waypoints, PALETTE.fx.harvestCyan, false);
        }
        if (u.patrolPoints?.length) {
          this._pushDashedGroundPath(ux, uz, u.patrolPoints, PALETTE.fx.gold, true);
        }
      }

      // Vitrix corrosion hazard ring beneath unshielded droids taking crystal damage (skip if in fog)
      if (u.irradiated && visible) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 8.0 + i);
        const r = rad * (1.1 + 0.15 * pulse);
        this._pushFxQuad(
          [ux - r, uy + 0.06, uz - r],
          [ux + r, uy + 0.06, uz - r],
          [ux + r, uy + 0.06, uz + r],
          [ux - r, uy + 0.06, uz + r],
          PALETTE.vitrix.viridianCore,
          1.1,
          0.7 * pulse,
          3.0,
          0,
        );
      }
    }

    // 2. Building Placement Footprint Ghost (uiState.placement)
    const placement = uiState?.placement;
    if (placement && placement.tx !== undefined && placement.tz !== undefined) {
      const def = BUILDINGS[placement.type] || { w: placement.w || 2, h: placement.h || 2 };
      const pw = placement.w ?? def.w;
      const ph = placement.h ?? def.h;
      const validCol = PALETTE.fx.selectGreen;
      const badCol = PALETTE.fx.attackRed;

      for (let dz = 0; dz < ph; dz++) {
        for (let dx = 0; dx < pw; dx++) {
          const tx = placement.tx + dx;
          const tz = placement.tz + dz;
          const x0 = tx * TILE_SIZE + 0.06;
          const x1 = (tx + 1) * TILE_SIZE - 0.06;
          const z0 = tz * TILE_SIZE + 0.06;
          const z1 = (tz + 1) * TILE_SIZE - 0.06;
          const y = this.sampleTerrainHeight((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.12;
          const tileValid = placement.tileMask
            ? Boolean(placement.tileMask[dz * pw + dx])
            : Boolean(placement.valid);
          const col = tileValid ? validCol : badCol;
          this._pushFxQuad(
            [x0, y, z0],
            [x1, y, z0],
            [x1, y, z1],
            [x0, y, z1],
            col,
            0.85,
            0.88,
            4.0,
            1,
          );
        }
      }
    }

    // 3. Projectiles
    const projectiles = sim?.projectiles || [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p) continue;
      const pKind = p.kind || p.type;
      const px = lerp(p.prevX ?? p.x, p.x, alpha);
      const py = lerp(p.prevY ?? p.y ?? 0.8, p.y ?? 0.8, alpha);
      const pz = lerp(p.prevZ ?? p.z, p.z, alpha);
      if (!this._isWorldVisible(sim, px, pz)) continue;

      if (pKind === 'chem') {
        this._pushBillboardQuad(px, py, pz, 0.34, 0.34, camera, PALETTE.vitrix.viridianCore, 1.2, 0.95, 1.0);
      } else if (pKind === 'swarm') {
        const dx = p.x - (p.prevX ?? p.x);
        const dy = (p.y ?? py) - (p.prevY ?? py);
        const dz = p.z - (p.prevZ ?? p.z);
        const dLen = Math.hypot(dx, dy, dz) || 1;
        const dirX = dx / dLen;
        const dirY = dy / dLen;
        const dirZ = dz / dLen;

        // Dense dark swarming haze halo representing a cloud of hundreds of micro-drones
        this._pushBillboardQuad(px, py, pz, 0.98, 0.98, camera, PALETTE.ink, 0.0, 0.34, 2.0);
        this._pushBillboardQuad(px - dirX * 0.3, py - dirY * 0.2, pz - dirZ * 0.3, 0.70, 0.70, camera, PALETTE.ink, 0.0, 0.28, 2.0);

        // 16 furiously orbiting/darting micro-drones per swarm cluster
        for (let k = 0; k < 16; k++) {
          const ang = time * (15.0 + (k % 3) * 2.5) + k * 2.13 + i * 0.91;
          const orbitR = 0.24 + (k % 4) * 0.23;
          const ox = px + Math.cos(ang) * orbitR;
          const oy = py + Math.sin(ang * 1.37 + k) * 0.38;
          const oz = pz + Math.sin(ang * 1.13 + k * 0.7) * orbitR;
          this._pushGroundLine(
            ox - dirX * 0.40, oy - dirY * 0.40, oz - dirZ * 0.40,
            ox, oy, oz, 0.036, PALETTE.fx.explosionOrange, 1.35, 0.85, 0,
          );
          this._pushBillboardQuad(ox, oy, oz, 0.145, 0.145, camera, PALETTE.ink, 0.0, 0.96, 5.0);
          const sparkCol = (k % 3 === 0) ? PALETTE.fx.explosionCore : PALETTE.fx.attackRed;
          this._pushBillboardQuad(ox, oy + 0.02, oz, 0.088, 0.088, camera, sparkCol, 1.8, 0.92, 1.0);
        }
      } else if (pKind === 'emp') {
        this._pushBillboardQuad(px, py, pz, 0.44, 0.44, camera, PALETTE.vitrix.voltaicMid, 1.8, 0.9, 1.0);
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.vitrix.voltaicCore, 2.2, 0.98, 1.0);
      } else if (pKind === 'missile') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : (p.x - (p.prevX ?? p.x)));
        const vy = p.vy ?? (p.ty !== undefined ? p.ty - py : (p.y - (p.prevY ?? py)));
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : (p.z - (p.prevZ ?? p.z)));
        const vLen = Math.hypot(vx, vy, vz) || 1;
        const dx = vx / vLen;
        const dy = vy / vLen;
        const dz = vz / vLen;
        this._pushGroundLine(px - dx * 0.95, py - dy * 0.95, pz - dz * 0.95, px, py, pz, 0.11, PALETTE.fx.explosionOrange, 1.6, 0.98, 0);
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.fx.explosionCore, 1.8, 1.0, 1.0);
        this._pushBillboardQuad(px - dx * 0.85, py - dy * 0.85, pz - dz * 0.85, 0.30, 0.30, camera, PALETTE.fx.smoke, 0.0, 0.72, 2.0);
        this._pushBillboardQuad(px - dx * 1.55, py - dy * 1.55, pz - dz * 1.55, 0.38, 0.38, camera, PALETTE.fx.smoke, 0.0, 0.45, 2.0);
      } else if (pKind === 'flame') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const dx = vx / vLen;
        const dz = vz / vLen;
        const wobble = Math.sin(time * 28 + i * 2.1) * 0.14;
        this._pushBillboardQuad(px - dx * 0.5, py, pz - dz * 0.5, 0.48, 0.48, camera, PALETTE.vitrix.viridianCore, 1.4, 0.65, 1.0);
        this._pushBillboardQuad(px + wobble, py + 0.06, pz - wobble, 0.42, 0.42, camera, PALETTE.fx.explosionOrange, 1.7, 0.92, 1.0);
        this._pushBillboardQuad(px + dx * 0.2, py + 0.1, pz + dz * 0.2, 0.24, 0.24, camera, PALETTE.fx.explosionCore, 2.0, 0.95, 1.0);
      } else if (pKind === 'mortar' || pKind === 'shell') {
        const col = pKind === 'mortar' ? PALETTE.fx.explosionOrange : PALETTE.fx.explosionCore;
        this._pushBillboardQuad(px, py, pz, 0.32, 0.32, camera, col, 1.4, 1.0, 1.0);
      } else {
        // Tracer streak
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const tail = 1.1;
        const tx = px - (vx / vLen) * tail;
        const tz = pz - (vz / vLen) * tail;
        this._pushGroundLine(tx, py, tz, px, py, pz, 0.08, PALETTE.fx.explosionCore, 1.5, 0.98, 0);
      }
    }

    // 3b. Instant Prism Obelisk, Maglev Railgun & Harvester Scoop Beams
    const beams = sim?.beams || [];
    for (let i = 0; i < beams.length; i++) {
      const bm = beams[i];
      if (!bm) continue;
      if (!this._isWorldVisible(sim, bm.x0, bm.z0) && !this._isWorldVisible(sim, bm.x1, bm.z1)) continue;
      const fade = clamp((bm.life ?? 0.25) / Math.max(0.01, bm.maxLife ?? 0.25), 0, 1);
      const ax = bm.x0, ay = bm.y0, az = bm.z0;
      const bx = bm.x1, by = bm.y1, bz = bm.z1;
      if (bm.kind === 'rail') {
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.28 * fade, PALETTE.vitrix.voltaicMid, 1.9, 0.75 * fade, 0);
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.11 * fade, PALETTE.vitrix.voltaicCore, 2.4, 0.98 * fade, 0);
        for (let r = 1; r <= 4; r++) {
          const rt = r / 5;
          const rx = lerp(ax, bx, rt);
          const ry = lerp(ay, by, rt);
          const rz = lerp(az, bz, rt);
          const rr = 0.55 * (1.2 - fade * 0.4);
          this._pushFxQuad([rx - rr, ry, rz - rr], [rx + rr, ry, rz - rr], [rx + rr, ry, rz + rr], [rx - rr, ry, rz + rr], PALETTE.vitrix.voltaicCore, 1.8, fade * 0.85, 3.0, 0);
        }
        continue;
      }
      const segs = 7;
      let prevX = ax, prevY = ay, prevZ = az;
      for (let s = 1; s <= segs; s++) {
        const frac = s / segs;
        const jitter = s === segs ? 0 : 0.42 * Math.sin(time * 55 + s * 4.7 + i);
        const nx = lerp(ax, bx, frac) + jitter;
        const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : 0.26);
        const nz = lerp(az, bz, frac) - jitter * 0.7;
        this._pushGroundLine(prevX, prevY, prevZ, nx, ny, nz, 0.22 * fade, PALETTE.vitrix.voltaicMid, 1.8, 0.78 * fade, 0);
        this._pushGroundLine(prevX, prevY, prevZ, nx, ny, nz, 0.08 * fade, PALETTE.vitrix.voltaicCore, 2.2, 0.98 * fade, 0);
        prevX = nx; prevY = ny; prevZ = nz;
      }
    }

    // 4. FX / Beams / Particles / Ground Ripples
    const effects = sim?.effects || sim?.fx || [];
    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      if (!fx) continue;
      const fxKind = fx.kind || fx.type;
      const life = fx.life ?? 0.5;
      const maxLife = fx.maxLife ?? 0.5;
      const t = clamp(1.0 - life / Math.max(0.01, maxLife), 0, 1);
      const fade = clamp(1.0 - t, 0, 1);

      if (fxKind === 'prism' || fxKind === 'beam') {
        const ax = fx.x1 ?? fx.x0 ?? fx.x;
        const az = fx.z1 ?? fx.z0 ?? fx.z;
        const bx = fx.x2 ?? fx.tx ?? ax;
        const bz = fx.z2 ?? fx.tz ?? az;
        if (!this._isWorldVisible(sim, ax, az) && !this._isWorldVisible(sim, bx, bz)) continue;
        const ay = fx.y1 ?? fx.y0 ?? (this.sampleTerrainHeight(ax, az) + 2.2);
        const by = fx.y2 ?? (this.sampleTerrainHeight(bx, bz) + 0.8);

        const segs = 7;
        let prevX = ax, prevY = ay, prevZ = az;
        for (let s = 1; s <= segs; s++) {
          const frac = s / segs;
          const jitter = s === segs ? 0 : 0.45 * Math.sin(time * 55 + s * 4.7 + i);
          const nx = lerp(ax, bx, frac) + jitter;
          const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : 0.28);
          const nz = lerp(az, bz, frac) - jitter * 0.7;
          this._pushGroundLine(prevX, prevY, prevZ, nx, ny, nz, 0.24 * fade, PALETTE.vitrix.voltaicMid, 1.8, 0.78 * fade, 0);
          this._pushGroundLine(prevX, prevY, prevZ, nx, ny, nz, 0.08 * fade, PALETTE.vitrix.voltaicCore, 2.2, 0.98 * fade, 0);
          prevX = nx; prevY = ny; prevZ = nz;
        }
      } else if (fxKind === 'harvest' || fxKind === 'harvest_spark') {
        if (!this._isWorldVisible(sim, fx.x, fx.z) && (fx.tx === undefined || !this._isWorldVisible(sim, fx.tx, fx.tz))) continue;
        const col = fx.variant === 2 ? PALETTE.vitrix.voltaicCore : PALETTE.vitrix.viridianCore;
        const r = (fx.size || 0.35) * (0.6 + 0.6 * fade);
        if (fxKind === 'harvest_spark' && fx.tx !== undefined && fx.tz !== undefined) {
          const sx = lerp(fx.x, fx.tx, t);
          const sz = lerp(fx.z, fx.tz, t);
          const ty = this.sampleTerrainHeight(fx.tx, fx.tz) + 0.75;
          const sy = lerp(fx.y ?? 0.6, ty, t);
          this._pushBillboardQuad(sx, sy, sz, r * 0.9, r * 0.9, camera, col, 1.8, fade, 1.0);
          this._pushGroundLine(fx.x, fx.y ?? 0.6, fx.z, sx, sy, sz, 0.06 * fade, col, 1.5, 0.75 * fade, 0);
        } else {
          this._pushBillboardQuad(fx.x, fx.y ?? 0.8, fx.z, r, r, camera, col, 1.6, fade, 1.0);
        }
      } else {
        if (!this._isWorldVisible(sim, fx.x, fx.z)) continue;
        if (fxKind === 'catalyst_beam') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fx.x, fx.z);
          const radius = fx.radius || 7.5;
          const beamFade = clamp(fade * 1.15, 0, 1);
          // Massive orbital cyan/green Vitrix column
          this._pushVerticalColumn(fx.x, baseY, fx.z, 42.0, 2.8 * beamFade, camera, PALETTE.vitrix.viridianMid, 1.6, 0.62 * beamFade);
          this._pushVerticalColumn(fx.x, baseY, fx.z, 42.0, 1.55 * beamFade, camera, PALETTE.vitrix.voltaicMid, 2.0, 0.85 * beamFade);
          this._pushVerticalColumn(fx.x, baseY, fx.z, 42.0, 0.72 * beamFade, camera, PALETTE.vitrix.voltaicCore, 2.4, 0.98 * beamFade);
          // Ground impact flash + expanding comic starburst ring
          const ringR = radius * (0.25 + 1.05 * t);
          const innerR = ringR * 0.62;
          const gy = baseY + 0.14;
          this._pushBillboardQuad(fx.x, baseY + 0.9, fx.z, 3.2 * beamFade, 3.2 * beamFade, camera, PALETTE.vitrix.voltaicCore, 2.2, beamFade, 1.0);
          this._pushFxQuad([fx.x - ringR, gy, fx.z - ringR], [fx.x + ringR, gy, fx.z - ringR], [fx.x + ringR, gy, fx.z + ringR], [fx.x - ringR, gy, fx.z + ringR], PALETTE.vitrix.voltaicCore, 1.8, fade, 3.0, 1);
          this._pushFxQuad([fx.x - innerR, gy + 0.02, fx.z - innerR], [fx.x + innerR, gy + 0.02, fx.z - innerR], [fx.x + innerR, gy + 0.02, fx.z + innerR], [fx.x - innerR, gy + 0.02, fx.z + innerR], PALETTE.vitrix.viridianCore, 1.5, fade * 0.85, 3.0, 1);
          for (let ray = 0; ray < 8; ray++) {
            const ang = (ray / 8) * Math.PI * 2 + t * 0.4;
            const r0 = ringR * 0.25;
            const r1 = ringR * 1.15;
            this._pushGroundLine(
              fx.x + Math.cos(ang) * r0, gy + 0.03, fx.z + Math.sin(ang) * r0,
              fx.x + Math.cos(ang) * r1, gy + 0.03, fx.z + Math.sin(ang) * r1,
              0.18 * fade, PALETTE.vitrix.voltaicCore, 1.8, fade * 0.9, 1,
            );
          }
        } else if (fxKind === 'emp_dome') {
          const r = (fx.radius || 10.0) * (0.18 + 0.92 * t);
          const rInner = r * 0.62;
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.18;
          this._pushFxQuad([fx.x - r, y, fx.z - r], [fx.x + r, y, fx.z - r], [fx.x + r, y, fx.z + r], [fx.x - r, y, fx.z + r], PALETTE.vitrix.voltaicCore, 2.0, fade * 0.95, 3.0, 1);
          this._pushFxQuad([fx.x - rInner, y + 0.16, fx.z - rInner], [fx.x + rInner, y + 0.16, fx.z - rInner], [fx.x + rInner, y + 0.16, fx.z + rInner], [fx.x - rInner, y + 0.16, fx.z + rInner], PALETTE.vitrix.voltaicMid, 1.7, fade * 0.72, 3.0, 1);
          this._pushBillboardQuad(fx.x, y + 0.65, fx.z, 1.4 * fade, 1.4 * fade, camera, PALETTE.vitrix.voltaicCore, 2.0, fade, 1.0);
        } else if (fxKind === 'emp_zap') {
          const r = (fx.radius || 1.0) * (0.6 + 0.6 * t);
          this._pushBillboardQuad(fx.x, fx.y ?? 1.5, fx.z, r, r, camera, PALETTE.vitrix.voltaicCore, 2.2, fade, 1.0);
        } else if (fxKind === 'recon_ring') {
          const r = (fx.radius || 24.0) * (0.15 + 0.9 * t);
          const rInner = r * 0.68;
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.16;
          this._pushFxQuad([fx.x - r, y, fx.z - r], [fx.x + r, y, fx.z - r], [fx.x + r, y, fx.z + r], [fx.x - r, y, fx.z + r], PALETTE.vitrix.voltaicMid, 1.6, fade * 0.92, 3.0, 1);
          this._pushFxQuad([fx.x - rInner, y + 0.02, fx.z - rInner], [fx.x + rInner, y + 0.02, fx.z - rInner], [fx.x + rInner, y + 0.02, fx.z + rInner], [fx.x - rInner, y + 0.02, fx.z + rInner], PALETTE.vitrix.voltaicCore, 1.4, fade * 0.55, 3.0, 1);
        } else if (fxKind === 'repair_spark') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fx.x, fx.z) + 0.9;
          if (fx.tx !== undefined && fx.tz !== undefined) {
            const ty = fx.ty ?? this.sampleTerrainHeight(fx.tx, fx.tz) + 0.8;
            this._pushGroundLine(fx.x, baseY, fx.z, fx.tx, ty, fx.tz, 0.07 * fade, PALETTE.fx.gold, 1.6, fade * 0.9, 0);
            this._pushBillboardQuad(fx.tx, ty, fx.tz, 0.45 * fade, 0.45 * fade, camera, PALETTE.fx.selectGreen, 1.8, fade, 1.0);
            this._pushBillboardQuad(fx.tx + Math.sin(time * 25 + i) * 0.25, ty + 0.2, fx.tz + Math.cos(time * 22 + i) * 0.25, 0.28 * fade, 0.28 * fade, camera, PALETTE.fx.gold, 2.0, fade, 1.0);
          } else {
            for (let sp = 0; sp < 3; sp++) {
              const ang = time * 8.0 + sp * 2.1 + i;
              const rad = 0.35 + t * 0.75;
              const col = sp % 2 === 0 ? PALETTE.fx.gold : PALETTE.fx.selectGreen;
              this._pushBillboardQuad(fx.x + Math.cos(ang) * rad, baseY + t * 0.6, fx.z + Math.sin(ang) * rad, 0.26 * fade, 0.26 * fade, camera, col, 1.8, fade, 1.0);
            }
          }
        } else if (fxKind === 'capture') {
          const r = (fx.radius || 2.8) * (0.45 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.14;
          const liftY = y + t * 2.4;
          this._pushFxQuad([fx.x - r, y, fx.z - r], [fx.x + r, y, fx.z - r], [fx.x + r, y, fx.z + r], [fx.x - r, y, fx.z + r], PALETTE.vitrix.voltaicMid, 1.7, fade, 3.0, 1);
          this._pushFxQuad([fx.x - r * 0.8, liftY, fx.z - r * 0.8], [fx.x + r * 0.8, liftY, fx.z - r * 0.8], [fx.x + r * 0.8, liftY, fx.z + r * 0.8], [fx.x - r * 0.8, liftY, fx.z + r * 0.8], PALETTE.vitrix.voltaicCore, 2.0, fade * 0.9, 3.0, 1);
        } else if (fxKind === 'ripple' || fxKind === 'ring' || fxKind === 'build_slam') {
          const r = (fx.radius || 1.6) * (0.4 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.1;
          const col = fx.color || (fx.attack ? PALETTE.fx.attackRed : fxKind === 'build_slam' ? PALETTE.factions.ironbloom.secondary : PALETTE.fx.selectGreen);
          this._pushFxQuad(
            [fx.x - r, y, fx.z - r],
            [fx.x + r, y, fx.z - r],
            [fx.x + r, y, fx.z + r],
            [fx.x - r, y, fx.z + r],
            col,
            1.1,
            fade,
            3.0,
            1,
          );
        } else if (fxKind === 'smoke' || fxKind === 'spore') {
          const col = fxKind === 'spore' ? PALETTE.vitrix.viridianMid : PALETTE.fx.smoke;
          const r = (fx.size || 0.7) * (0.7 + t * 0.9);
          this._pushBillboardQuad(fx.x, fx.y ?? 1.0, fx.z, r, r, camera, col, fxKind === 'spore' ? 0.5 : 0.0, fade * 0.85, 2.0);
        } else if (fxKind === 'explosion' || fxKind === 'crystalDetonate' || fxKind === 'voltaic_burst' || fxKind === 'voltaic' || fxKind === 'burst') {
          const isVol = fxKind === 'crystalDetonate' || fxKind === 'voltaic_burst' || fxKind === 'voltaic';
          const coreCol = isVol ? PALETTE.vitrix.voltaicCore : PALETTE.fx.explosionCore;
          const outerCol = isVol ? PALETTE.vitrix.voltaicMid : PALETTE.fx.explosionOrange;
          const r = (fx.radius || (fx.big ? 3.2 : 1.6)) * (0.35 + 0.85 * Math.sin(t * Math.PI * 0.5));
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.6;
          this._pushBillboardQuad(fx.x, y, fx.z, r, r, camera, outerCol, 1.5, fade * 0.9, 1.0);
          this._pushBillboardQuad(fx.x, y + 0.15, fx.z, r * 0.55, r * 0.55, camera, coreCol, 2.0, fade, 1.0);
          this._pushFxQuad(
            [fx.x - r * 1.15, y - 0.45, fx.z - r * 1.15],
            [fx.x + r * 1.15, y - 0.45, fx.z - r * 1.15],
            [fx.x + r * 1.15, y - 0.45, fx.z + r * 1.15],
            [fx.x - r * 1.15, y - 0.45, fx.z + r * 1.15],
            outerCol,
            1.2,
            fade * 0.85,
            3.0,
            0,
          );
        } else {
          const col = fx.color || PALETTE.fx.explosionCore;
          const r = fx.size || 0.25;
          this._pushBillboardQuad(fx.x, fx.y ?? 0.6, fx.z, r, r, camera, col, 1.4, fade, 1.0);
        }
      }
    }

    // 5. Salvage Relay Ground Rings + Active Orbital Pass Footprint + UI Ripples
    const salvageList = sim?.salvageNodes || [];
    for (let i = 0; i < salvageList.length; i++) {
      const sn = salvageList[i];
      if (!sn || !this._isBuildingExplored(sim, sn.tx, sn.tz, 1, 1)) continue;
      const y = (sn.y ?? this.sampleTerrainHeight(sn.x, sn.z)) + 0.08;
      const r = 3.2;
      const col = sn.owner === 0
        ? PALETTE.fx.selectGreen
        : sn.owner === 1
          ? PALETTE.fx.attackRed
          : sn.captureProgress > 0
            ? PALETTE.fx.gold
            : PALETTE.factions.ironbloom.secondary;
      const pulse = sn.captureProgress > 0 ? 0.65 + 0.35 * Math.sin(time * 9) : 0.55;
      this._pushFxQuad([sn.x - r, y, sn.z - r], [sn.x + r, y, sn.z - r], [sn.x + r, y, sn.z + r], [sn.x - r, y, sn.z + r], col, 0.9, pulse, 3.0, 1);
    }

    const sat = sim?.orbitalSat;
    if (sat && sat.active) {
      const sy = this.sampleTerrainHeight(sat.x, sat.z) + 0.14;
      const sr = (sim?.teams?.[0]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles || 22) * TILE_SIZE * 0.48;
      const spin = time * 0.6;
      this._pushFxQuad([sat.x - sr, sy, sat.z - sr], [sat.x + sr, sy, sat.z - sr], [sat.x + sr, sy, sat.z + sr], [sat.x - sr, sy, sat.z + sr], PALETTE.vitrix.voltaicMid, 1.1, 0.24, 3.0, 1);
      this._pushGroundLine(
        sat.x - Math.cos(spin) * sr, sy + 0.02, sat.z - Math.sin(spin) * sr,
        sat.x + Math.cos(spin) * sr, sy + 0.02, sat.z + Math.sin(spin) * sr,
        0.16, PALETTE.vitrix.voltaicCore, 1.4, 0.42, 1,
      );
    }

    const uiRipples = uiState?.ripples || [];
    for (let i = 0; i < uiRipples.length; i++) {
      const rp = uiRipples[i];
      if (!rp) continue;
      const age = time - (rp.startTime ?? time);
      const dur = rp.duration ?? 0.55;
      if (age < 0 || age > dur) continue;
      const t = age / dur;
      const fade = 1 - t;
      const r = (rp.radius ?? 1.4) * (0.4 + 0.8 * t);
      const y = this.sampleTerrainHeight(rp.x, rp.z) + 0.1;
      const col = rp.color || PALETTE.fx.selectGreen;
      this._pushFxQuad(
        [rp.x - r, y, rp.z - r],
        [rp.x + r, y, rp.z - r],
        [rp.x + r, y, rp.z + r],
        [rp.x - r, y, rp.z + r],
        col,
        1.1,
        fade,
        3.0,
        1,
      );
    }
    const orderMarkers = uiState?.orderMarkers || [];
    for (let i = 0; i < orderMarkers.length; i++) {
      const om = orderMarkers[i];
      if (!om) continue;
      const age = time - (om.bornAt ?? time);
      const dur = 0.65;
      if (age < 0 || age > dur) continue;
      const t = age / dur;
      const fade = 1 - t;
      const r = 1.3 * (0.35 + 0.85 * t);
      const y = (om.wy ?? this.sampleTerrainHeight(om.wx, om.wz)) + 0.12;
      const col = om.kind === 'attack' ? PALETTE.fx.attackRed : om.kind === 'harvest' ? PALETTE.fx.harvestCyan : PALETTE.fx.selectGreen;
      this._pushFxQuad(
        [om.wx - r, y, om.wz - r],
        [om.wx + r, y, om.wz - r],
        [om.wx + r, y, om.wz + r],
        [om.wx - r, y, om.wz + r],
        col,
        1.2,
        fade,
        3.0,
        1,
      );
    }
  }

  _drawFxPass(camera) {
    if (this._fxIndexCount === 0) return;
    const gl = this.gl;

    this.fxBatch.update(
      this._fxVerts,
      this._fxVertCount,
      this._fxIndices,
      this._fxIndexCount,
    );

    const prog = this.programs.fxOverlay;
    const u = prog._uniforms;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(prog);
    gl.uniformMatrix4fv(u.uViewProj, false, camera.viewProj);
    gl.uniformMatrix4fv(u.uView, false, camera.view);
    gl.uniform2f(u.uResolution, this.width, this.height);
    gl.uniform3fv(u.uInkColor, this.inkColor);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
    gl.uniform1i(u.uDepthTex, 0);

    gl.bindVertexArray(this.fxBatch.vao);
    gl.drawElements(gl.TRIANGLES, this._fxIndexCount, gl.UNSIGNED_INT, 0);

    this._stats.drawCalls++;
    this._stats.triangles += this._fxIndexCount / 3;
    this._stats.fxVertices = this._fxVertCount;

    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  /**
   * Render a full battlefield frame from sim state, camera, and UI overlay state.
   */
  render(sim, camera, uiState = null, time = 0, alpha = 1) {
    this._stats.drawCalls = 0;
    this._stats.triangles = 0;
    this._stats.fxVertices = 0;

    camera.setAspect(this.width, this.height);

    this._updateMapDataTextures(sim);
    this._gatherCrystalInstances(sim, time);
    this._gatherPointLights(sim, camera);
    this._updateLightMatrix(camera);

    this._stats.crystalInstances = this.crystalInstCount;
    this._stats.pointLights = this._pointLightCount;

    const drawList = this._buildRenderables(sim, time, alpha);

    if (this.graphics.shadows) {
      this._drawShadowPass(drawList, sim, time);
    }
    this._drawGBufferPass(drawList, sim, camera, time, uiState);
    if (this.graphics.bloom) {
      this._drawBloomPass();
    }
    this._drawCompositePass();

    this._buildFxBatch(sim, camera, uiState, time, alpha);
    this._drawFxPass(camera);
  }

  getStats() {
    return { ...this._stats };
  }

  dispose() {
    const gl = this.gl;
    this._disposePropBatches();
    this._disposeRenderTargets();
    if (this.shadowFbo) gl.deleteFramebuffer(this.shadowFbo);
    if (this.shadowDepthTex) gl.deleteTexture(this.shadowDepthTex);
    if (this.rootTex) gl.deleteTexture(this.rootTex);
    if (this.fogTex) gl.deleteTexture(this.fogTex);
    if (this.biomeTex) gl.deleteTexture(this.biomeTex);
    if (this._crystalInstVbo) gl.deleteBuffer(this._crystalInstVbo);
    if (this._voltaicInstVbo) gl.deleteBuffer(this._voltaicInstVbo);
    for (const vao of this._crystalVaos.values()) {
      gl.deleteVertexArray(vao);
    }
    this._crystalVaos.clear();
    if (this._ownsTerrainMesh && this.terrainMesh) {
      destroyMesh(gl, this.terrainMesh);
    }
    this.procTex.dispose();
    this.quad.dispose();
    this.fxBatch.dispose();
    for (const prog of Object.values(this.programs)) {
      gl.deleteProgram(prog);
    }
  }
}

/**
 * Lightweight preview renderer for tools/mesh-preview.html.
 * Renders a single unit, building, crystal, or prop on an orbital turntable
 * using the full MRT + Sobel ink + cel-shading + bloom pipeline.
 */
export function createPreviewRenderer(canvas, modelLibrary) {
  const renderer = new ComicRenderer(canvas, modelLibrary);
  renderer.ignoreFog = true;

  // Build a small concrete/dirt preview plinth (16x16 tiles centered at (80, 80))
  const size = 16;
  const tiles = new Array(size * size).fill('concrete');
  const heights = new Float32Array(size * size);
  renderer.initMap({ size, tiles, heights });

  const view = Mat4.create();
  const proj = Mat4.create();
  const viewProj = Mat4.create();
  const invViewProj = Mat4.create();
  const eye = new Float32Array(3);
  const target = new Float32Array([16, 1.2, 16]);
  const up = new Float32Array([0, 1, 0]);

  const previewCam = {
    targetX: 16,
    targetZ: 16,
    eye,
    view,
    proj,
    viewProj,
    invViewProj,
    setAspect(w, h) {
      Mat4.perspective(this.proj, (34 * Math.PI) / 180, Math.max(0.1, w / Math.max(1, h)), 0.5, 160);
    },
  };

  return {
    gl: renderer.gl,
    renderer,
    resize(w, h) {
      renderer.resize(w, h);
    },
    renderModel(key, faction = 'ironbloom', time = 0, options = {}) {
      const dist = options.distance ?? (key === 'megaTower' ? 20.0 : 13.5);
      const pitch = options.pitch ?? 0.48;
      const yaw = options.yaw ?? time * 0.55;

      const isBuilding = Boolean(BUILDINGS[key] || modelLibrary?.buildings?.[key]);
      const isUnit = Boolean(UNITS[key] || modelLibrary?.units?.[key]);
      const isProp = Boolean(modelLibrary?.props?.[key]);
      const isFlying = Boolean(UNITS[key]?.flying);

      target[1] = key === 'megaTower' ? 3.2 : isFlying ? 2.0 : 1.2;

      eye[0] = target[0] + Math.sin(yaw) * Math.cos(pitch) * dist;
      eye[1] = target[1] + Math.sin(pitch) * dist;
      eye[2] = target[2] + Math.cos(yaw) * Math.cos(pitch) * dist;
      Mat4.lookAt(view, eye, target, up);
      previewCam.setAspect(renderer.width, renderer.height);
      Mat4.multiply(viewProj, proj, view);
      Mat4.invert(invViewProj, viewProj);

      const sim = {
        buildings: isBuilding
          ? [{ id: 1, type: key, faction, x: 16, z: 16, y: 0, yaw: 0, built: true, buildProgress: 1, active: true, charge: 0.5, poweredOff: Boolean(options.poweredOff) }]
          : [],
        units: isUnit
          ? [{ id: 1, type: key, faction, x: 16, z: 16, y: 0, yaw: 0, state: options.state || 'idle', cargo: 20, cargoCap: 35, walkPhase: time * 5.0, moving: Boolean(options.moving), flying: isFlying, hoverHeight: isFlying ? 1.6 : 0 }]
          : [],
        crystals: key === 'viridian' || key === 'voltaic'
          ? [{ x: 16, z: 16, y: 0, amount: 95, type: key, scale: 1.25 }]
          : [],
        seeps: key === 'seep' ? [{ x: 16, z: 16, y: 0 }] : [],
        previewProp: isProp ? { type: key, x: 16, z: 16, y: 0, yaw: 0, scale: 1.0 } : null,
      };

      renderer.render(sim, previewCam, null, time, 1);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
