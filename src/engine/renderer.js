/**
 * ComicRenderer — Zero-dependency WebGL2 MRT + Shadow Map + Bloom + Sobel Ink Pipeline.
 *
 * G-Buffer Layout:
 *   RT0 (RGBA8)                 : 3-step cel-shaded albedo + cross-hatching + 2048 shadow PCF + 8 point lights + Fog of War
 *   RT1 (RGBA16F or RGBA8 fallback): View normal (N.xy * 0.5 + 0.5), linear depth (dist/160), objectId
 *   RT2 (RGBA8)                 : Selective emissive glow (crystals, neon, beacons, obelisks, acid seeps)
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp, lerp, lerpAngle, Mat4, Vec3 } from './math.js';
import { PALETTE, getTeamColor, hexToRgb } from '../assets/palette.js';
import { BUILDINGS, UNITS } from '../game/config.js';
import { buildTerrainMesh, deformTerrainVertices } from '../game/mapGen.js';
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
import { createProceduralTextures, createMapDataTexture } from './proceduralTextures.js';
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
} from './shaders.js';
import { ExpansionRenderer } from './expansionRenderer.js';
import { Wave2Renderer, getUnitSecondaryMotion, getUnitVeterancyStyle, getUnitStealthFade } from './wave2Renderer.js';
import { WAVE5_LIGHT_EMITTERS } from '../assets/cityPropsWave5.js';

const SHADOW_RES = 2048;
const MAX_CRYSTAL_INSTANCES = MAP_SIZE * MAP_SIZE;
const MAX_POINT_LIGHTS = 24;
const MAX_PARTICLES = 900;

const NON_BUILDING_PROP_TYPES = new Set([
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
const isCityBuildingProp = (type) => Boolean(type && !NON_BUILDING_PROP_TYPES.has(type));

// AoE4-style unit-to-building visual scaling on the battlefield (sidebar UI icons keep 1.0x)
const UNIT_VISUAL_SCALE = {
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

function getUnitVisualScale(type) {
  return UNIT_VISUAL_SCALE[type] ?? 0.66;
}

const TILE_COLOR_MAP = {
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

function normalizeTileKind(tile) {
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

function getFactionColors(faction) {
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
function encodeObjectId(index) {
  const slot = 1 + (index % 254);
  return slot / 255.0;
}

const ICON_STUDIO_VS = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec3 aFlags;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vColor;
out vec3 vFlags;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(uNormalMat * aNormal);
  vColor = aColor;
  vFlags = aFlags;
  gl_Position = uViewProj * wp;
}
`;

const ICON_STUDIO_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vColor;
in vec3 vFlags;

uniform vec3 uCamPos;
uniform vec3 uFactionPrimary;
uniform vec3 uFactionSecondary;
uniform vec3 uFactionAccent;

out vec4 outColor;

void main() {
  float fMask = vFlags.z;
  vec3 baseColor = vColor;
  if (fMask > 0.01) {
    if (fMask <= 1.05) {
      baseColor = mix(vColor, uFactionPrimary, clamp(fMask, 0.0, 1.0));
    } else if (fMask <= 2.2) {
      baseColor = mix(uFactionPrimary, uFactionSecondary, clamp(fMask - 1.0, 0.0, 1.0));
    } else {
      baseColor = uFactionAccent;
    }
  }

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(vec3(0.58, 0.76, 0.42));
  vec3 L2 = normalize(vec3(-0.62, 0.25, -0.55));
  float ndl = dot(N, L);
  float band = ndl > 0.42 ? 1.12 : (ndl > 0.02 ? 0.86 : 0.56);
  float fill = max(dot(N, L2), 0.0) * 0.22;
  float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.4);
  vec3 rimCol = mix(uFactionSecondary, vec3(0.72, 0.92, 1.0), 0.35);

  vec3 col = baseColor * (band + fill) + rimCol * fresnel * 0.28;

  // Crisp comic silhouette ink edge on grazing non-emissive silhouettes
  if (vFlags.x < 0.15) {
    float inkEdge = smoothstep(0.32, 0.10, abs(dot(N, V)));
    col = mix(col, vec3(0.05, 0.06, 0.09), inkEdge * 0.72);
  } else {
    float em = clamp(vFlags.x, 0.5, 1.8);
    col = mix(col, baseColor * (1.28 + em * 0.32), 0.86);
  }

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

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
      rayTracing: true,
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
      rtGi: compileProgram(gl, FULLSCREEN_VS, RT_GI_FS),
      rtBlur: compileProgram(gl, FULLSCREEN_VS, RT_BLUR_FS),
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
    this.roadTex = createMapDataTexture(gl, MAP_SIZE * 2, MAP_SIZE * 2, gl.LINEAR);
    this.influenceTex = createMapDataTexture(gl, MAP_SIZE, MAP_SIZE, gl.LINEAR);
    this.cityGlowSize = 128;
    this.cityGlowTex = createMapDataTexture(gl, this.cityGlowSize, this.cityGlowSize, gl.LINEAR);
    this._cityGlowPixels = new Uint8Array(this.cityGlowSize * this.cityGlowSize * 4);
    for (let i = 0; i < this.cityGlowSize * this.cityGlowSize; i++) {
      this._cityGlowPixels[i * 4 + 3] = 255;
    }
    this._uploadMapTex(this.cityGlowTex, this._cityGlowPixels, this.cityGlowSize, this.cityGlowSize);
    this.snowTrackSize = 256;
    this.snowTrackTex = createTexture2D(
      gl,
      this.snowTrackSize,
      this.snowTrackSize,
      gl.R8,
      gl.RED,
      gl.UNSIGNED_BYTE,
      new Uint8Array(this.snowTrackSize * this.snowTrackSize),
      {
        minFilter: gl.LINEAR,
        magFilter: gl.LINEAR,
        wrapS: gl.CLAMP_TO_EDGE,
        wrapT: gl.CLAMP_TO_EDGE,
      }
    );
    this._lastSnowTrackVersion = -1;
    this._envUniforms = {
      snow: 0,
      wetness: 0,
      night: 0,
      lightning: 0,
      disasterReentry: 0,
      ionStorm: 0,
      acidLevelOffset: 0,
    };
    this.expansionRenderer = new ExpansionRenderer(gl, this, null).init();
    this.wave2Renderer = new Wave2Renderer(gl, { renderer: this });
    this._baseSunDir = Vec3.normalize(new Float32Array(3), [0.65, 0.68, 0.34]);
    this._rootPixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._fogPixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._biomePixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
    this._roadPixels = new Uint8Array(MAP_SIZE * 2 * MAP_SIZE * 2 * 4);
    this._influencePixels = new Uint8Array(MAP_SIZE * MAP_SIZE * 4);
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
    this._terrainVerts = null;
    this._ownsTerrainMesh = false;
    this.staticProps = [];
    this._propBatches = [];
    this._ambientBatches = { hoverCar: null, groundCar: null, civilian: null };
    this._debrisBatches = { rubbleMound: null, unitWreck: null };
    this.modelLibrary = null;
    this._lastFogVersion = -1;
    this._lastRootVersion = -1;
    this._lastCrystalVersion = -1;
    this._lastPropsVersion = -1;
    this._lastTerrainVersion = -1;
    this._lastCraterTexVersion = -1;
    this._lastSnowTrackVersion = -1;
    this._lastInfluenceSim = null;
    this._lastCraterHeatRefresh = -10;
    this._lastFogRef = null;
    this._lastRootRef = null;
    this._lastCrystalRef = null;
    this._ambientCullBounds = null;
    this._shadowCullBounds = null;

    // Pooled battlefield particle physics system
    this._particles = [];
    this._particleCursor = 0;
    this._particleRng = 0x51f23a1d;
    this._seenFxIds = new Set();
    this._lastRenderTime = null;
    this._ruinSmokeAccum = 0;
    this._constructSparkAccum = 0;

    // 3D studio icon baker cache & resources
    this._iconCache = {};
    this._iconFbo = null;
    this._iconColorTex = null;
    this._iconDepthRb = null;
    this._iconProgram = null;
    this._iconCanvas = null;
    this._iconPixels = null;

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
    if (modelLibrary.props) {
      for (const key of Object.keys(modelLibrary.props)) {
        modelLibrary.props[key] = normalizeParts(modelLibrary.props[key]);
      }
    }
    if (modelLibrary.ambient) {
      for (const key of Object.keys(modelLibrary.ambient)) {
        modelLibrary.ambient[key] = normalizeParts(modelLibrary.ambient[key]);
      }
    }
    if (modelLibrary.debris) {
      for (const key of Object.keys(modelLibrary.debris)) {
        modelLibrary.debris[key] = normalizeParts(modelLibrary.debris[key]);
      }
    }
    if (modelLibrary.wave2) {
      for (const key of Object.keys(modelLibrary.wave2)) {
        modelLibrary.wave2[key] = normalizeParts(modelLibrary.wave2[key]);
      }
    }
    if (modelLibrary.features) {
      for (const key of Object.keys(modelLibrary.features)) {
        modelLibrary.features[key] = normalizeParts(modelLibrary.features[key]);
      }
    }

    this._setupCrystalInstancing();
    this._rebuildPropBatches();
    this._setupAmbientBatches();
    this._setupDebrisBatches();
    this.expansionRenderer?.setModelLibrary(modelLibrary);
    this.wave2Renderer?.setModels?.(modelLibrary);
  }

  _getBuildingModel(type, faction = 'ironbloom') {
    const lib = this.modelLibrary;
    if (!lib) return null;
    const fac = faction || 'ironbloom';
    return (
      lib.buildingsByFaction?.[fac]?.[type] ||
      lib.buildingsByFaction?.ironbloom?.[type] ||
      lib.buildings?.[type] ||
      lib.models?.[type] ||
      null
    );
  }

  _getUnitModel(type, faction = 'ironbloom') {
    const lib = this.modelLibrary;
    if (!lib) return null;
    const fac = faction || 'ironbloom';
    return (
      lib.unitsByFaction?.[fac]?.[type] ||
      lib.unitsByFaction?.ironbloom?.[type] ||
      lib.units?.[type] ||
      lib.models?.[type] ||
      null
    );
  }

  _getFactionFxPalette(faction = 'ironbloom') {
    if (faction === 'glassbone') {
      return {
        primary: [0.16, 0.92, 1.0],
        core: [0.8, 0.98, 1.0],
        trail: [0.1, 0.58, 1.0],
      };
    }
    if (faction === 'chitin') {
      return {
        primary: [0.78, 0.26, 1.0],
        core: [0.64, 1.0, 0.22],
        trail: [0.78, 0.26, 1.0],
      };
    }
    return {
      primary: [1.0, 0.6, 0.14],
      core: [1.0, 0.9, 0.44],
      trail: [0.96, 0.44, 0.1],
    };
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
    const CHUNK_GRID = 8;
    const chunkSize = Math.max(1, this.mapWorldSize / CHUNK_GRID);

    for (const [type, list] of groups.entries()) {
      const pm = propModels[type];
      if (!pm || list.length === 0) continue;
      const rawParts = Array.isArray(pm.parts) ? pm.parts : [pm];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      // Partition instances into a 6x6 (36-cell) spatial grid for fast zero-loss frustum culling
      const chunkMap = new Map();
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const wx = p.x ?? 0;
        const wz = p.z ?? 0;
        const cx = clamp(Math.floor(wx / chunkSize), 0, CHUNK_GRID - 1);
        const cz = clamp(Math.floor(wz / chunkSize), 0, CHUNK_GRID - 1);
        const cid = cz * CHUNK_GRID + cx;
        let bucket = chunkMap.get(cid);
        if (!bucket) {
          bucket = {
            cid,
            bitLo: cid < 32 ? (1 << cid) >>> 0 : 0,
            bitHi: cid >= 32 ? (1 << (cid - 32)) >>> 0 : 0,
            minX: cx * chunkSize,
            maxX: (cx + 1) * chunkSize,
            minZ: cz * chunkSize,
            maxZ: (cz + 1) * chunkSize,
            props: [],
            data: null,
          };
          chunkMap.set(cid, bucket);
        }
        bucket.props.push(p);
      }

      const chunks = [];
      let totalIndex = 0;
      const instData = new Float32Array(list.length * 8);
      const propScaleMult = isCityBuildingProp(type) ? 1.2 : 1.0;
      const heightScale = isCityBuildingProp(type) ? 1.18 : 1.0;
      for (const bucket of chunkMap.values()) {
        const cProps = bucket.props;
        const cData = new Float32Array(cProps.length * 8);
        for (let i = 0; i < cProps.length; i++) {
          const p = cProps[i];
          const wx = p.x ?? 0;
          const wz = p.z ?? 0;
          const wy = p.y ?? this.sampleTerrainHeight(wx, wz);
          const scale = p.state === 'destroyed' ? 0.0 : (p.scale ?? 1.0) * propScaleMult;
          const yaw = p.yaw ?? 0;
          const seed = p.seed ?? (totalIndex * 0.61803398875 + wx * 0.13 + wz * 0.07) % 100;
          const o = i * 8;
          cData[o] = wx;
          cData[o + 1] = wy;
          cData[o + 2] = wz;
          cData[o + 3] = scale;
          cData[o + 4] = yaw;
          cData[o + 5] = seed;
          cData[o + 6] = Number.isFinite(p.colorStyle) ? p.colorStyle : -1.0;
          cData[o + 7] = encodeObjectId(objCounter++);
          totalIndex++;
        }
        bucket.data = cData;
        chunks.push(bucket);
      }

      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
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
          scaleMult: propScaleMult,
          heightScale,
          count: list.length,
          visibleCount: 0,
          vbo,
          instData,
          props: list,
          chunks,
          chunkGrid: CHUNK_GRID,
          chunkSize,
          _lastMaskLo: -1,
          _lastMaskHi: -1,
          _dirty: true,
          parts,
          castShadow:
            type !== 'bushMoss' && type !== 'sporeFern' && type !== 'acidIslet' && type !== 'cyberCrateCluster',
        });
      } else {
        gl.deleteBuffer(vbo);
      }
    }
  }

  _syncDynamicProps(sim) {
    if (!sim) return;
    const forceDirty = Boolean(sim.propsDirty);
    if (!forceDirty && (sim.propsVersion === undefined || sim.propsVersion === this._lastPropsVersion)) return;
    if (sim.propsVersion !== undefined) this._lastPropsVersion = sim.propsVersion;
    if (forceDirty) sim.propsDirty = false;

    for (let b = 0; b < this._propBatches.length; b++) {
      const batch = this._propBatches[b];
      const chunks = batch.chunks;
      if (!chunks) continue;
      const scaleMult = batch.scaleMult ?? 1.0;

      let dirty = false;
      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        const props = chunk.props;
        const data = chunk.data;
        for (let i = 0; i < props.length; i++) {
          const p = props[i];
          const o = i * 8;
          const wx = p.x ?? 0;
          const wy = p.y ?? 0;
          const wz = p.z ?? 0;
          const sc = p.state === 'destroyed' ? 0.0 : (p.scale ?? 1.0) * scaleMult;
          const yaw = p.yaw ?? 0;
          if (data[o] !== wx || data[o + 1] !== wy || data[o + 2] !== wz || data[o + 3] !== sc || data[o + 4] !== yaw) {
            data[o] = wx;
            data[o + 1] = wy;
            data[o + 2] = wz;
            data[o + 3] = sc;
            data[o + 4] = yaw;
            dirty = true;
          }
        }
      }

      if (dirty) {
        batch._dirty = true;
      }
    }
  }

  _prepareVisiblePropBatches(camBounds, shadowBounds) {
    if (this._propBatches.length === 0) return;
    const minX = Math.min(camBounds.minX, shadowBounds.minX);
    const maxX = Math.max(camBounds.maxX, shadowBounds.maxX);
    const minZ = Math.min(camBounds.minZ, shadowBounds.minZ);
    const maxZ = Math.max(camBounds.maxZ, shadowBounds.maxZ);

    const CHUNK_GRID = 8;
    const chunkSize = Math.max(1, this.mapWorldSize / CHUNK_GRID);
    const cx0 = clamp(Math.floor(minX / chunkSize), 0, CHUNK_GRID - 1);
    const cx1 = clamp(Math.floor(maxX / chunkSize), 0, CHUNK_GRID - 1);
    const cz0 = clamp(Math.floor(minZ / chunkSize), 0, CHUNK_GRID - 1);
    const cz1 = clamp(Math.floor(maxZ / chunkSize), 0, CHUNK_GRID - 1);

    let maskLo = 0;
    let maskHi = 0;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const cid = cz * CHUNK_GRID + cx;
        if (cid < 32) maskLo = (maskLo | (1 << cid)) >>> 0;
        else maskHi = (maskHi | (1 << (cid - 32))) >>> 0;
      }
    }

    const gl = this.gl;
    let boundAny = false;
    for (let b = 0; b < this._propBatches.length; b++) {
      const batch = this._propBatches[b];
      if (!batch._dirty && batch._lastMaskLo === maskLo && batch._lastMaskHi === maskHi) {
        continue;
      }
      const chunks = batch.chunks;
      const dst = batch.instData;
      let writeFloats = 0;
      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        if ((chunk.bitLo & maskLo) === 0 && (chunk.bitHi & maskHi) === 0) continue;
        dst.set(chunk.data, writeFloats);
        writeFloats += chunk.data.length;
      }
      batch.visibleCount = writeFloats >> 3;
      batch._lastMaskLo = maskLo;
      batch._lastMaskHi = maskHi;
      batch._dirty = false;
      if (writeFloats > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, dst.subarray(0, writeFloats));
        boundAny = true;
      }
    }
    if (boundAny) gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  _disposeDebrisBatches() {
    const gl = this.gl;
    for (const key of ['rubbleMound', 'unitWreck']) {
      const batch = this._debrisBatches[key];
      if (!batch) continue;
      if (batch.vbo) gl.deleteBuffer(batch.vbo);
      for (let p = 0; p < batch.parts.length; p++) {
        if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
      }
      this._debrisBatches[key] = null;
    }
  }

  _setupDebrisBatches() {
    this._disposeDebrisBatches();
    const gl = this.gl;
    const debrisModels = this.modelLibrary?.debris;
    if (!debrisModels) return;

    const specs = [
      { key: 'rubbleMound', maxCount: 320 },
      { key: 'unitWreck', maxCount: 350 },
    ];

    for (let s = 0; s < specs.length; s++) {
      const { key, maxCount } = specs[s];
      const model = debrisModels[key];
      if (!model) continue;
      const rawParts = Array.isArray(model.parts) ? model.parts : [model];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(maxCount * 8);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const parts = [];
      for (let k = 0; k < validParts.length; k++) {
        const vao = this._createInstancedVao(validParts[k], vbo);
        if (vao) parts.push({ mesh: validParts[k], vao });
      }

      if (parts.length > 0) {
        this._debrisBatches[key] = {
          key,
          maxCount,
          count: 0,
          vbo,
          instData,
          parts,
        };
      } else {
        gl.deleteBuffer(vbo);
      }
    }
  }

  _updateDebrisBatches(sim, bounds) {
    const gl = this.gl;
    const { minX, maxX, minZ, maxZ } = bounds;
    let boundAny = false;

    const packDebris = (batch, list, seedOffset) => {
      if (!batch) return;
      if (!Array.isArray(list) || list.length === 0) {
        batch.count = 0;
        return;
      }
      const data = batch.instData;
      const max = batch.maxCount;
      let count = 0;
      for (let i = 0; i < list.length && count < max; i++) {
        const item = list[i];
        if (!item) continue;
        const wx = item.x ?? 0;
        const wz = item.z ?? 0;
        if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;
        const wy = item.y !== undefined ? item.y : this.sampleTerrainHeight(wx, wz);
        const o = count * 8;
        data[o] = wx;
        data[o + 1] = wy;
        data[o + 2] = wz;
        data[o + 3] = item.scale ?? 1.0;
        data[o + 4] = item.yaw ?? 0;
        data[o + 5] = ((item.id ?? i) * 1.6180339 + seedOffset) % 100;
        data[o + 6] = Number.isFinite(item.colorStyle) ? item.colorStyle : -1.0;
        data[o + 7] = encodeObjectId(195 + (count % 14));
        count++;
      }
      batch.count = count;
      if (count > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * 8));
        boundAny = true;
      }
    };

    packDebris(this._debrisBatches.rubbleMound, sim?.rubblePiles, 13.7);
    packDebris(this._debrisBatches.unitWreck, sim?.wreckage, 41.3);
    if (boundAny) gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  _disposeAmbientBatches() {
    const gl = this.gl;
    for (const key of ['hoverCar', 'groundCar', 'civilian']) {
      const batch = this._ambientBatches[key];
      if (!batch) continue;
      if (batch.vbo) gl.deleteBuffer(batch.vbo);
      for (let p = 0; p < batch.parts.length; p++) {
        if (batch.parts[p].vao) gl.deleteVertexArray(batch.parts[p].vao);
      }
      this._ambientBatches[key] = null;
    }
  }

  _setupAmbientBatches() {
    this._disposeAmbientBatches();
    const gl = this.gl;
    const ambientModels = this.modelLibrary?.ambient;
    if (!ambientModels) return;

    const specs = [
      { key: 'hoverCar', maxCount: 900, castShadow: false },
      { key: 'groundCar', maxCount: 850, castShadow: false },
      { key: 'civilian', maxCount: 640, castShadow: false },
    ];

    for (let s = 0; s < specs.length; s++) {
      const { key, maxCount, castShadow } = specs[s];
      const model = ambientModels[key];
      if (!model) continue;
      const rawParts = Array.isArray(model.parts) ? model.parts : [model];
      const validParts = rawParts.filter((part) => part && part.vao && part.indexCount > 0);
      if (validParts.length === 0) continue;

      const instData = new Float32Array(maxCount * 8);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      const parts = [];
      for (let k = 0; k < validParts.length; k++) {
        const vao = this._createInstancedVao(validParts[k], vbo);
        if (vao) parts.push({ mesh: validParts[k], vao });
      }

      if (parts.length > 0) {
        this._ambientBatches[key] = {
          key,
          maxCount,
          count: 0,
          vbo,
          instData,
          parts,
          castShadow,
        };
      } else {
        gl.deleteBuffer(vbo);
      }
    }
  }

  _computeAmbientCullBounds(camera) {
    if (camera && typeof camera.getFrustumGroundQuad === 'function') {
      const quad = camera.getFrustumGroundQuad(0);
      if (quad && quad.length >= 4) {
        let minX = Infinity,
          maxX = -Infinity,
          minZ = Infinity,
          maxZ = -Infinity;
        for (let i = 0; i < quad.length; i++) {
          const qx = quad[i][0];
          const qz = quad[i][1];
          if (qx < minX) minX = qx;
          if (qx > maxX) maxX = qx;
          if (qz < minZ) minZ = qz;
          if (qz > maxZ) maxZ = qz;
        }
        const pad = 18.0;
        return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
      }
    }
    const cx = camera?.targetX ?? this.mapWorldSize * 0.5;
    const cz = camera?.targetZ ?? this.mapWorldSize * 0.5;
    const span = Math.max(48.0, (camera?.height || 42.0) * 1.55);
    return { minX: cx - span, maxX: cx + span, minZ: cz - span, maxZ: cz + span };
  }

  _updateAmbientBatches(sim, camera) {
    const gl = this.gl;
    const bounds = this._computeAmbientCullBounds(camera);
    this._ambientCullBounds = bounds;
    const { minX, maxX, minZ, maxZ } = bounds;

    const packBatch = (batch, list, kind) => {
      if (!batch) return;
      if (!Array.isArray(list) || list.length === 0) {
        batch.count = 0;
        return;
      }
      const data = batch.instData;
      const max = batch.maxCount;
      let count = 0;

      for (let i = 0; i < list.length && count < max; i++) {
        const item = list[i];
        if (!item) continue;
        if (kind === 'groundCar' && item.alive === false) continue;

        const wx = item.x ?? 0;
        const wz = item.z ?? 0;
        if (wx < minX || wx > maxX || wz < minZ || wz > maxZ) continue;

        const scale = item.scale ?? 1.0;
        let wy = item.y !== undefined ? item.y : this.sampleTerrainHeight(wx, wz);
        if (kind === 'civilian') {
          wy += Math.abs(Math.sin(item.bobPhase || 0)) * 0.024 * scale;
        }
        const yaw = item.yaw ?? 0;
        const seed = (i * 1.6180339 + (kind === 'civilian' ? 37.1 : kind === 'groundCar' ? 19.3 : 7.7)) % 100;
        const styleIdx = Number.isFinite(item.colorStyle) ? item.colorStyle : i % 10;

        const o = count * 8;
        data[o] = wx;
        data[o + 1] = wy;
        data[o + 2] = wz;
        data[o + 3] = scale;
        data[o + 4] = yaw;
        data[o + 5] = seed;
        data[o + 6] = styleIdx;
        data[o + 7] = encodeObjectId(210 + (count % 40));
        count++;
      }

      batch.count = count;
      if (count > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.vbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, count * 8));
      }
    };

    packBatch(this._ambientBatches.hoverCar, sim?.hoverTraffic, 'hoverCar');
    packBatch(this._ambientBatches.groundCar, sim?.groundTraffic, 'groundCar');
    packBatch(this._ambientBatches.civilian, sim?.civilians, 'civilian');
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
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
      }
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
    if (this.rtgi) {
      gl.deleteFramebuffer(this.rtgi.fboA);
      gl.deleteFramebuffer(this.rtgi.fboB);
      gl.deleteTexture(this.rtgi.texA);
      gl.deleteTexture(this.rtgi.texB);
      this.rtgi = null;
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

    const rtTexA = createTexture2D(gl, bw, bh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    const rtTexB = createTexture2D(gl, bw, bh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, {
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    const rtFboA = createFramebuffer(gl, { colorAttachments: [rtTexA] });
    const rtFboB = createFramebuffer(gl, { colorAttachments: [rtTexB] });
    this.rtgi = { fboA: rtFboA, fboB: rtFboB, texA: rtTexA, texB: rtTexB, width: bw, height: bh };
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
      if (this.roadTex) gl.deleteTexture(this.roadTex);
      gl.deleteTexture(this.influenceTex);
      this.rootTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this.fogTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this.biomeTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this.roadTex = createMapDataTexture(gl, size * 2, size * 2, gl.LINEAR);
      this.influenceTex = createMapDataTexture(gl, size, size, gl.LINEAR);
      this._rootPixels = new Uint8Array(size * size * 4);
      this._fogPixels = new Uint8Array(size * size * 4);
      this._biomePixels = new Uint8Array(size * size * 4);
      this._roadPixels = new Uint8Array(size * 2 * size * 2 * 4);
      this._influencePixels = new Uint8Array(size * size * 4);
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
          let rS = 0,
            gS = 0,
            bS = 0,
            aS = 0,
            wS = 0;
          for (let dz = -1; dz <= 1; dz++) {
            const nz = clamp(z + dz, 0, size - 1);
            for (let dx = -1; dx <= 1; dx++) {
              const nx = clamp(x + dx, 0, size - 1);
              const w = dx === 0 && dz === 0 ? 4 : dx === 0 || dz === 0 ? 2 : 1;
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
      this._buildAndUploadRoadTex(biomes, size);
    } else if (bPix) {
      bPix.fill(0);
      this._uploadMapTex(this.biomeTex, bPix, size, size);
      if (this._roadPixels && this.roadTex) {
        this._roadPixels.fill(0);
        this._uploadMapTex(this.roadTex, this._roadPixels, size * 2, size * 2);
      }
    }

    this._lastFogVersion = -1;
    this._lastRootVersion = -1;
    this._lastCrystalVersion = -1;
    this._lastPropsVersion = -1;
    this._lastTerrainVersion = -1;
    this._lastCraterTexVersion = -1;
    this._lastSnowTrackVersion = -1;
    this._lastInfluenceSim = null;
    this._lastCraterHeatRefresh = -10;
    this._lastFogRef = null;
    this._lastRootRef = null;
    this._lastCrystalRef = null;
    this._terrainVerts = null;
    this._particles.length = 0;
    this._particleCursor = 0;
    this._seenFxIds.clear();
    this._ruinSmokeAccum = 0;
    if (this._influencePixels) {
      this._influencePixels.fill(0);
      this._uploadMapTex(this.influenceTex, this._influencePixels, size, size);
    }

    if (map?.terrainMesh) {
      if (map.terrainMesh.vao) {
        this.terrainMesh = map.terrainMesh;
        this._terrainVerts = map.terrainMesh.vertices || null;
        this._ownsTerrainMesh = false;
      } else {
        const verts =
          map.terrainMesh.vertices instanceof Float32Array
            ? map.terrainMesh.vertices
            : new Float32Array(map.terrainMesh.vertices);
        this._terrainVerts = verts;
        this.terrainMesh = uploadMesh(gl, { vertices: verts, indices: map.terrainMesh.indices }, { dynamic: true });
        this._ownsTerrainMesh = true;
      }
    } else if (map?.cornerHeights && map?.biomes && size === MAP_SIZE) {
      const built = buildTerrainMesh(map);
      this._terrainVerts = built.vertices;
      this.terrainMesh = uploadMesh(gl, built, { dynamic: true });
      this._ownsTerrainMesh = true;
    } else {
      const built = this._buildTerrainMesh(map, size);
      this._terrainVerts = built.vertices;
      this.terrainMesh = uploadMesh(gl, built, { dynamic: true });
      this._ownsTerrainMesh = true;
    }

    // Cache static map props & build per-prop-type hardware instance VBOs
    this.staticProps = Array.isArray(map?.props) ? map.props : [];
    this._rebuildPropBatches();
    this._buildAndUploadCityGlowTex(map);
  }

  uploadMap(map) {
    return this.initMap(map);
  }

  setMap(map) {
    return this.initMap(map);
  }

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
  }

  _buildAndUploadRoadTex(biomes, size) {
    if (!this.roadTex || !this._roadPixels || !biomes) return;
    const W = size * 2;
    const N = W * W;
    const rawMask = new Uint8Array(N);
    for (let tz = 0; tz < size; tz++) {
      const bRow = tz * size;
      const sz0 = tz * 2;
      for (let tx = 0; tx < size; tx++) {
        if (biomes[bRow + tx] === 2) {
          const sx0 = tx * 2;
          rawMask[sz0 * W + sx0] = 1;
          rawMask[sz0 * W + sx0 + 1] = 1;
          rawMask[(sz0 + 1) * W + sx0] = 1;
          rawMask[(sz0 + 1) * W + sx0 + 1] = 1;
        }
      }
    }

    // Gentle 1-subcell diagonal & inside-corner bevel so 45-deg roads & turns have smooth curbs
    const mask = new Uint8Array(rawMask);
    for (let z = 1; z < W - 1; z++) {
      const row = z * W;
      for (let x = 1; x < W - 1; x++) {
        const i = row + x;
        if (rawMask[i]) continue;
        const n = rawMask[i - W];
        const s = rawMask[i + W];
        const w = rawMask[i - 1];
        const e = rawMask[i + 1];
        const cCount = n + s + w + e;
        if (
          cCount >= 3 ||
          (n && w && !rawMask[i - W - 1]) ||
          (n && e && !rawMask[i - W + 1]) ||
          (s && w && !rawMask[i + W - 1]) ||
          (s && e && !rawMask[i + W + 1])
        ) {
          mask[i] = 1;
        }
      }
    }

    // Two-pass 2D Chamfer Euclidean distance transform (in world units, 1 subcell = 1.0 world unit)
    const INF = 1e6;
    const SQ2 = Math.SQRT2;
    const distIn = new Float32Array(N);
    const distOut = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (mask[i]) {
        distIn[i] = INF;
        distOut[i] = 0;
      } else {
        distIn[i] = 0;
        distOut[i] = INF;
      }
    }
    const runChamfer = (arr) => {
      for (let z = 1; z < W - 1; z++) {
        const row = z * W;
        for (let x = 1; x < W - 1; x++) {
          const i = row + x;
          let v = arr[i];
          if (v === 0) continue;
          const a = arr[i - 1] + 1;
          const b = arr[i - W] + 1;
          const c = arr[i - W - 1] + SQ2;
          const d = arr[i - W + 1] + SQ2;
          if (a < v) v = a;
          if (b < v) v = b;
          if (c < v) v = c;
          if (d < v) v = d;
          arr[i] = v;
        }
      }
      for (let z = W - 2; z >= 1; z--) {
        const row = z * W;
        for (let x = W - 2; x >= 1; x--) {
          const i = row + x;
          let v = arr[i];
          if (v === 0) continue;
          const a = arr[i + 1] + 1;
          const b = arr[i + W] + 1;
          const c = arr[i + W + 1] + SQ2;
          const d = arr[i + W - 1] + SQ2;
          if (a < v) v = a;
          if (b < v) v = b;
          if (c < v) v = c;
          if (d < v) v = d;
          arr[i] = v;
        }
      }
    };
    runChamfer(distIn);
    runChamfer(distOut);

    // Measure corridor orientation & signed lateral offset along 4 principal road axes
    const axisArr = new Int8Array(N);
    axisArr.fill(-1);
    const spanArr = new Float32Array(N);
    const offsetArr = new Float32Array(N);
    const pureCorridor = new Uint8Array(N);

    const marchDist = (x0, z0, dx, dz, stepLen) => {
      let s = 1;
      while (s <= 10) {
        const nx = x0 + dx * s;
        const nz = z0 + dz * s;
        if (nx < 0 || nx >= W || nz < 0 || nz >= W || !mask[nz * W + nx]) {
          return (s - 0.5) * stepLen;
        }
        s++;
      }
      return 10.5 * stepLen;
    };

    for (let z = 0; z < W; z++) {
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        if (!mask[i]) continue;
        // Axis 0: N/S road (lateral E/W)
        const dE = marchDist(x, z, 1, 0, 1.0);
        const dW = marchDist(x, z, -1, 0, 1.0);
        const sp0 = dE + dW;
        // Axis 1: E/W road (lateral N/S)
        const dS = marchDist(x, z, 0, 1, 1.0);
        const dN = marchDist(x, z, 0, -1, 1.0);
        const sp1 = dN + dS;
        // Axis 2: NW-SE road (lateral NE-SW)
        const dNE = marchDist(x, z, 1, -1, SQ2);
        const dSW = marchDist(x, z, -1, 1, SQ2);
        const sp2 = dNE + dSW;
        // Axis 3: NE-SW road (lateral NW-SE)
        const dSE = marchDist(x, z, 1, 1, SQ2);
        const dNW = marchDist(x, z, -1, -1, SQ2);
        const sp3 = dSE + dNW;

        const spans = [sp0, sp1, sp2, sp3];
        const offs = [(dW - dE) * 0.5, (dN - dS) * 0.5, (dSW - dNE) * 0.5, (dNW - dSE) * 0.5];

        let best = 0;
        let second = Infinity;
        for (let k = 1; k < 4; k++) {
          if (spans[k] < spans[best]) best = k;
        }
        for (let k = 0; k < 4; k++) {
          if (k !== best && spans[k] < second) second = spans[k];
        }
        const minSpan = spans[best];
        axisArr[i] = best;
        spanArr[i] = minSpan;
        offsetArr[i] = offs[best];
        if (minSpan >= 2.2 && minSpan <= 7.2 && second >= minSpan * 1.45) {
          pureCorridor[i] = 1;
        }
      }
    }

    // Corridor valid ONLY when nearby asphalt subcells share the same axis (zero intersection smear)
    const corridorMask = new Float32Array(N);
    for (let z = 0; z < W; z++) {
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        if (!pureCorridor[i]) continue;
        const myAxis = axisArr[i];
        let consistent = true;
        for (let dz = -2; dz <= 2 && consistent; dz++) {
          const nz = z + dz;
          if (nz < 0 || nz >= W) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= W) continue;
            const ni = nz * W + nx;
            if (mask[ni] && (!pureCorridor[ni] || axisArr[ni] !== myAxis)) {
              consistent = false;
              break;
            }
          }
        }
        if (consistent) corridorMask[i] = 1.0;
      }
    }

    // Light 1-step smooth on corridor intensity so centerlines taper before junctions
    const corridorBlur = new Float32Array(N);
    for (let z = 0; z < W; z++) {
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        if (!mask[i]) continue;
        const myAxis = axisArr[i];
        let sum = 0;
        let cnt = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const nz = z + dz;
          if (nz < 0 || nz >= W) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= W) continue;
            const ni = nz * W + nx;
            if (mask[ni] && axisArr[ni] === myAxis) {
              sum += corridorMask[ni];
              cnt++;
            }
          }
        }
        corridorBlur[i] = cnt > 0 ? sum / cnt : 0;
      }
    }

    const out = this._roadPixels;
    for (let i = 0; i < N; i++) {
      const sdf = mask[i] ? distIn[i] - 0.5 : -(distOut[i] - 0.5);
      const r = clamp(Math.round((sdf / 12.0 + 0.5) * 255), 0, 255);
      const g = mask[i] ? clamp(Math.round((offsetArr[i] / 8.0 + 0.5) * 255), 0, 255) : 128;
      const b = Math.round(clamp(corridorBlur[i], 0, 1) * 255);
      const a = axisArr[i] >= 0 ? Math.round((axisArr[i] / 3.0) * 255) : 0;
      const o = i * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = a;
    }

    this._uploadMapTex(this.roadTex, out, W, W);
  }

  _syncDynamicTerrain(sim) {
    if (!sim || !this.map || !this._terrainVerts || !this.terrainMesh?.vbo) return;
    const fullDirty = Boolean(sim.terrainFullDirty);
    if (!fullDirty && (sim.terrainVersion === undefined || sim.terrainVersion === this._lastTerrainVersion)) return;

    const bounds = fullDirty
      ? { minTx: 0, maxTx: this.mapSize - 1, minTz: 0, maxTz: this.mapSize - 1 }
      : sim.terrainDirtyBounds;
    if (bounds) {
      const res = deformTerrainVertices(
        this.map,
        this._terrainVerts,
        bounds.minTx,
        bounds.maxTx,
        bounds.minTz,
        bounds.maxTz
      );
      if (res && res.maxTileIdx >= res.minTileIdx) {
        const floatsPerTile = 4 * VERTEX_STRIDE_FLOATS; // 56 floats per tile
        const startFloat = Math.max(0, res.minTileIdx * floatsPerTile);
        const endFloat = Math.min(this._terrainVerts.length, (res.maxTileIdx + 1) * floatsPerTile);
        if (endFloat > startFloat) {
          const gl = this.gl;
          gl.bindBuffer(gl.ARRAY_BUFFER, this.terrainMesh.vbo);
          gl.bufferSubData(gl.ARRAY_BUFFER, startFloat * 4, this._terrainVerts.subarray(startFloat, endFloat));
          gl.bindBuffer(gl.ARRAY_BUFFER, null);
        }
      }
      sim.terrainDirtyBounds = null;
      if (fullDirty) sim.terrainFullDirty = false;
    }
    if (sim.terrainVersion !== undefined) {
      this._lastTerrainVersion = sim.terrainVersion;
    }
    this._lastCraterTexVersion = -1;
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
        let fnx = 0,
          fny = 1,
          fnz = 0;
        if (isCliff) {
          const ax = TILE_SIZE,
            ay = h10 - h00,
            az = 0;
          const bx = 0,
            by = h01 - h00,
            bz = TILE_SIZE;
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
            const t = clamp(0.32 + macro * 0.28 + 0.1 * Math.sin((wtx + wtz) * 0.14), 0, 1);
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

  _updateInfluenceAndCraterTex(sim) {
    if (!sim || !this._influencePixels) return;
    const size = this.mapSize;
    const total = size * size;
    const simTime = sim.time ?? 0;
    const craters = sim.craters || [];
    const hasFreshCraters = craters.length > 0 && simTime - (craters[craters.length - 1]?.bornAt ?? -99) < 24.0;
    const heatTick = hasFreshCraters && simTime - this._lastCraterHeatRefresh >= 1.5;

    const infDirty = Boolean(sim.influenceDirty) || sim !== this._lastInfluenceSim;
    const craterDirty = sim.terrainVersion !== undefined && sim.terrainVersion !== this._lastCraterTexVersion;

    if (!infDirty && !craterDirty && !heatTick) return;

    const pix = this._influencePixels;
    const infField = sim.influenceField;
    const craterDepth = this.map?.craterDepth || sim.map?.craterDepth;

    for (let i = 0; i < total; i++) {
      const o = i * 4;
      pix[o] = infField && i < infField.length ? infField[i] : 0;
      const cd = craterDepth && i < craterDepth.length ? craterDepth[i] : 0;
      pix[o + 1] = cd > 0 ? clamp(Math.round(cd * 255), 0, 255) : 0;
      pix[o + 2] = 0;
      pix[o + 3] = 255;
    }

    // Stamp glowing fresh impact heat into B channel for recent deep craters
    if (craters.length > 0) {
      for (let i = 0; i < craters.length; i++) {
        const c = craters[i];
        if (!c || (c.depth ?? 0) < 0.45) continue;
        const age = Math.max(0, simTime - (c.bornAt ?? simTime));
        if (age >= 24.0) continue;
        const heat = clamp(1.0 - age / 24.0, 0, 1);
        const cx = Math.floor((c.x ?? 0) / TILE_SIZE);
        const cz = Math.floor((c.z ?? 0) / TILE_SIZE);
        const rTiles = Math.max(1, Math.ceil(((c.radius ?? 2.5) * 0.72) / TILE_SIZE));
        const r2 = rTiles * rTiles + 0.5;
        for (let dz = -rTiles; dz <= rTiles; dz++) {
          const tz = cz + dz;
          if (tz < 0 || tz >= size) continue;
          for (let dx = -rTiles; dx <= rTiles; dx++) {
            const tx = cx + dx;
            if (tx < 0 || tx >= size) continue;
            const d2 = dx * dx + dz * dz;
            if (d2 > r2) continue;
            const falloff = 1.0 - Math.sqrt(d2) / (rTiles + 0.5);
            const hByte = clamp(Math.round(heat * falloff * 255), 0, 255);
            const pIdx = (tz * size + tx) * 4 + 2;
            if (hByte > pix[pIdx]) pix[pIdx] = hByte;
          }
        }
      }
    }

    this._uploadMapTex(this.influenceTex, pix, size, size);
    if (infDirty) {
      sim.influenceDirty = false;
      sim._influenceVersion = (sim._influenceVersion || 0) + 1;
    }
    this._lastInfluenceSim = sim;
    if (sim.terrainVersion !== undefined) {
      this._lastCraterTexVersion = sim.terrainVersion;
    }
    if (heatTick || craterDirty) {
      this._lastCraterHeatRefresh = simTime;
    }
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
  }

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
  }

  _gatherCrystalInstances(sim, time) {
    const cSys = sim?.crystalSim || sim?.crystals || sim?.crystalGrid || this.map?.crystals || null;
    const crystalVersion = cSys?.renderVersion !== undefined ? cSys.renderVersion : cSys?.version;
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
        const rawV = src[s + 6];
        const typeFloat = rawV >= 2.5 ? 2.0 : rawV >= 1.5 ? 1.0 : 0.0;
        pushCrystal(src[s], src[s + 1], src[s + 2], src[s + 3], src[s + 4], src[s + 5], typeFloat, 180 + i);
      }
    } else if (Array.isArray(cSys)) {
      for (let i = 0; i < cSys.length; i++) {
        const c = cSys[i];
        if (!c || (c.amount !== undefined && c.amount <= 0)) continue;
        const wx = c.x ?? (c.tx + 0.5) * TILE_SIZE;
        const wz = c.z ?? (c.tz + 0.5) * TILE_SIZE;
        const wy = c.y ?? this.sampleTerrainHeight(wx, wz);
        const amtNorm = c.amount !== undefined ? clamp(c.amount / 100, 0.15, 1.0) : 0.8;
        const sprout = c.sproutScale ?? 1.0;
        const scale = (c.scale ?? 0.42 + amtNorm * 0.78) * sprout;
        const yaw = c.yaw ?? (i * 2.39996) % (Math.PI * 2);
        const phase = c.phase ?? i * 0.73;
        const typeFloat = c.type === 'voltaic' || c.type === 2 ? 1.0 : 0.0;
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
          const isVoltaic = tVal === 3 || tVal === 'starfire' ? 2.0 : tVal === 2 || tVal === 'voltaic' ? 1.0 : 0.0;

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

  _isFriendlyTeam(sim, teamId) {
    const playerTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    if (teamId === playerTeam) return true;
    if (typeof sim?.isEnemyTeam === 'function') {
      return !sim.isEnemyTeam(playerTeam, teamId);
    }
    const pAll = sim?.teams?.[playerTeam]?.allianceTeam;
    const oAll = sim?.teams?.[teamId]?.allianceTeam;
    if (pAll !== undefined && oAll !== undefined) {
      return pAll === oAll;
    }
    return false;
  }

  _getEntityTeamColors(sim, entity) {
    const teamId = entity?.team ?? 0;
    const teams = Array.isArray(sim?.teams) ? sim.teams : [];
    const teamObj = teams[teamId] || null;
    const defaultFaction = teamId === 1 ? 'glassbone' : teamId === 2 ? 'chitin' : 'ironbloom';
    const faction = entity?.faction || teamObj?.faction || defaultFaction;

    const isTwoPlayerDistinct =
      teams.length <= 2 &&
      (teams.length < 2 || (teams[0]?.faction || 'ironbloom') !== (teams[1]?.faction || 'glassbone'));

    if (isTwoPlayerDistinct && teamId <= 1) {
      return getFactionColors(faction);
    }

    const tc = getTeamColor(teamObj?.colorIndex ?? teamId);
    return {
      primary: tc.primary,
      secondary: tc.secondary,
      accent: tc.accent,
      glow: tc.glow || tc.secondary,
    };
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
      pushLight(l.x, l.y ?? 1.2, l.z, l.radius ?? 9.0, l.r ?? 0.5, l.g ?? 1.0, l.b ?? 0.6, (l.intensity ?? 2.0) * fade);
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
          kind === 'capture' ||
          fx.blastProfile === 'crystal_vitrix' ||
          fx.blastProfile === 'emp_plasma';
        const c = isVoltaic ? PALETTE.vitrix.voltaicGlow : PALETTE.fx.explosionOrange;
        const isCatalyst = kind === 'catalyst_beam';
        const isThermo = fx.blastProfile === 'fuel_thermobaric';
        pushLight(
          fx.x,
          (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + (isCatalyst ? 3.5 : 1.2),
          fx.z,
          isCatalyst ? (fx.radius ?? 14.0) * 1.4 : (fx.radius ?? (fx.big ? 11.0 : 7.0)),
          c[0],
          c[1],
          c[2],
          fade * (isCatalyst ? 3.2 : isThermo ? 2.6 : fx.big ? 2.2 : 1.4)
        );
      }
    }

    const cx = camera.targetX;
    const cz = camera.targetZ;
    const nightBoost = 1.0 + (this._envUniforms?.night || 0) * 0.72 + (this._envUniforms?.wetness || 0) * 0.25;

    // Priority 2: Illuminated player buildings near camera
    const bldgs = sim?.buildings || [];
    const bldgLights = [];
    for (let i = 0; i < bldgs.length; i++) {
      const b = bldgs[i];
      if (!b || b.hp <= 0 || b.poweredOff) continue;
      if (!this._isWorldVisible(sim, b.x, b.z)) continue;
      const d2 = (b.x - cx) * (b.x - cx) + (b.z - cz) * (b.z - cz);
      if (d2 > 54 * 54) continue;
      let spec = null;
      if (b.type === 'yard') spec = { r: 1.0, g: 0.78, b: 0.34, rad: 15.0, y: 4.5, int: 0.85 };
      else if (b.type === 'power' || b.type === 'reactor' || b.type === 'geotap')
        spec = { r: 0.28, g: 0.96, b: 1.0, rad: 12.5, y: 3.4, int: 0.85 };
      else if (b.type === 'refinery') spec = { r: 0.36, g: 1.0, b: 0.56, rad: 12.0, y: 3.2, int: 0.72 };
      else if (b.type === 'obelisk' || b.type === 'emptower' || b.type === 'aegis_dome')
        spec = { r: 0.55, g: 0.72, b: 1.0, rad: 13.0, y: 4.2, int: 0.9 };
      else if (b.type === 'wonder' || b.type === 'superweapon')
        spec = { r: 1.0, g: 0.54, b: 0.22, rad: 18.0, y: 6.0, int: 1.15 };
      if (spec) bldgLights.push({ ...spec, x: b.x, y: (b.y ?? 0) + spec.y, z: b.z, d2 });
    }
    bldgLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < bldgLights.length && count < 11; i++) {
      const bl = bldgLights[i];
      pushLight(bl.x, bl.y, bl.z, bl.rad, bl.r, bl.g, bl.b, bl.int * nightBoost);
    }

    // Priority 2b: Leviathan bioluminescent illumination field point lights
    const leviUnits = sim?.units || [];
    const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
    const leviInt = (1.18 + 0.12 * Math.sin((sim?.time ?? 0) * 2.1)) * nightBoost;
    for (let i = 0; i < leviUnits.length && count < MAX_POINT_LIGHTS; i++) {
      const u = leviUnits[i];
      if (!u || u.hp <= 0 || (u.type !== 'leviathan' && !u.isLeviathan)) continue;
      if (!this._isWorldVisible(sim, u.x, u.z)) continue;
      const d2 = (u.x - cx) * (u.x - cx) + (u.z - cz) * (u.z - cz);
      if (d2 > 58 * 58) continue;
      const isEnemy = Boolean(sim?.isEnemyTeam?.(localTeam, u.team) ?? u.team !== localTeam);
      const lr = isEnemy ? 0.52 : 0.14;
      const lg = isEnemy ? 0.4 : 0.92;
      const lb = 1.0;
      pushLight(u.x, (u.y ?? 0) + 2.6, u.z, 15.5, lr, lg, lb, leviInt);
    }

    // Priority 3: Active map objectives & hazards near camera
    const objLights = [];
    for (const r of sim?.relics?.relics || []) {
      if (!r || r.socketBuildingId) continue;
      if (!this._isWorldVisible(sim, r.x, r.z)) continue;
      const d2 = (r.x - cx) ** 2 + (r.z - cz) ** 2;
      if (d2 < 56 * 56)
        objLights.push({ x: r.x, y: (r.y ?? 0) + 1.8, z: r.z, rad: 12.5, r: 0.3, g: 0.96, b: 1.0, int: 1.0, d2 });
    }
    for (const s of sim?.worldMechanics?.sacredSites || []) {
      if (!s || !this._isWorldVisible(sim, s.x, s.z)) continue;
      const d2 = (s.x - cx) ** 2 + (s.z - cz) ** 2;
      if (d2 < 56 * 56)
        objLights.push({ x: s.x, y: (s.y ?? 0) + 2.4, z: s.z, rad: 13.5, r: 1.0, g: 0.78, b: 0.28, int: 0.95, d2 });
    }
    for (const gv of sim?.hazards?.geoVents || []) {
      if (!gv || !this._isWorldVisible(sim, gv.x, gv.z)) continue;
      const d2 = (gv.x - cx) ** 2 + (gv.z - cz) ** 2;
      if (d2 < 48 * 48)
        objLights.push({ x: gv.x, y: (gv.y ?? 0) + 1.2, z: gv.z, rad: 11.0, r: 1.0, g: 0.44, b: 0.14, int: 0.85, d2 });
    }
    for (const cl of sim?.hazards?.cryoLeaks || []) {
      if (!cl || !this._isWorldVisible(sim, cl.x, cl.z)) continue;
      const d2 = (cl.x - cx) ** 2 + (cl.z - cz) ** 2;
      if (d2 < 48 * 48)
        objLights.push({ x: cl.x, y: (cl.y ?? 0) + 1.0, z: cl.z, rad: 10.0, r: 0.34, g: 0.88, b: 1.0, int: 0.78, d2 });
    }
    for (const st of sim?.hazards?.streetTransformers || []) {
      if (!st || st.destroyed || !this._isWorldVisible(sim, st.x, st.z)) continue;
      const d2 = (st.x - cx) ** 2 + (st.z - cz) ** 2;
      if (d2 < 48 * 48)
        objLights.push({ x: st.x, y: (st.y ?? 0) + 1.8, z: st.z, rad: 10.5, r: 0.35, g: 0.82, b: 1.0, int: 0.82, d2 });
    }
    objLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < objLights.length && count < 15; i++) {
      const ol = objLights[i];
      pushLight(ol.x, ol.y, ol.z, ol.rad, ol.r, ol.g, ol.b, ol.int * nightBoost);
    }

    // Priority 4: Glowing city architecture, street lamps & neon bazaars
    const cityPropLights = [];
    const sProps = this.staticProps || [];
    const CITY_LIGHT_SPECS = {
      ...WAVE5_LIGHT_EMITTERS,
      streetLamp: { r: 1.0, g: 0.78, b: 0.38, rad: 10.5, y: 2.3, intensity: 0.82 },
      holoBillboard: { r: 0.3, g: 0.94, b: 1.0, rad: 10.5, y: 2.2, intensity: 0.78 },
      neonBillboardStack: { r: 1.0, g: 0.42, b: 0.78, rad: 12.0, y: 3.0, intensity: 0.85 },
      holoMall: { r: 0.34, g: 0.88, b: 1.0, rad: 13.0, y: 3.0, intensity: 0.75 },
      vertSignTower: { r: 1.0, g: 0.56, b: 0.24, rad: 12.5, y: 3.6, intensity: 0.76 },
      nightMarketBazaar: { r: 1.0, g: 0.72, b: 0.26, rad: 11.5, y: 1.6, intensity: 0.88 },
      holoMonument: { r: 0.32, g: 0.94, b: 1.0, rad: 11.5, y: 2.5, intensity: 0.8 },
      ramenArcade: { r: 1.0, g: 0.62, b: 0.25, rad: 11.0, y: 1.8, intensity: 0.8 },
      transitArcade: { r: 0.35, g: 0.88, b: 1.0, rad: 11.5, y: 2.0, intensity: 0.76 },
    };
    const pStride = Math.max(1, Math.floor(sProps.length / 420));
    for (let i = 0; i < sProps.length && cityPropLights.length < 40; i += pStride) {
      const p = sProps[i];
      if (!p || p.state === 'destroyed') continue;
      const spec = CITY_LIGHT_SPECS[p.type];
      if (!spec) continue;
      const d2 = (p.x - cx) * (p.x - cx) + (p.z - cz) * (p.z - cz);
      if (d2 > 46 * 46) continue;
      if (!this._isWorldVisible(sim, p.x, p.z)) continue;
      cityPropLights.push({ ...spec, x: p.x, y: (p.y ?? 0) + spec.y, z: p.z, d2 });
    }
    cityPropLights.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < cityPropLights.length && count < MAX_POINT_LIGHTS - 4; i++) {
      const cl = cityPropLights[i];
      pushLight(cl.x, cl.y, cl.z, cl.rad, cl.r, cl.g, cl.b, cl.intensity * nightBoost);
    }

    // Priority 5: Brightest crystal clusters closest to camera target
    const addCrystalLights = (buf, bufCount) => {
      if (bufCount <= 0 || count >= MAX_POINT_LIGHTS) return;
      const candidates = [];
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
        pushLight(k.wx, k.wy + 1.0, k.wz, 6.2 + k.scale * 2.2, c[0], c[1], c[2], 0.42 * k.scale * nightBoost);
      }
    };
    addCrystalLights(this._voltaicInstData, this.voltaicInstCount);
    addCrystalLights(this.crystalInstData, this.viridianInstCount);

    this._pointLightCount = count;
  }

  _getShadowHalfSpan(camera) {
    const camH = camera?.height ?? 48.0;
    return clamp(camH * 1.25, 48.0, 128.0);
  }

  _updateLightMatrix(camera) {
    const halfSpan = this._getShadowHalfSpan(camera);
    const texelWorld = (halfSpan * 2.0) / SHADOW_RES;

    // Snap target to shadow map texel grid to prevent shimmering when panning
    const cx = camera?.targetX ?? this.mapWorldSize * 0.5;
    const cz = camera?.targetZ ?? this.mapWorldSize * 0.5;
    const tx = Math.round(cx / texelWorld) * texelWorld;
    const tz = Math.round(cz / texelWorld) * texelWorld;

    this._lightTarget[0] = tx;
    this._lightTarget[1] = 0;
    this._lightTarget[2] = tz;

    const dist = Math.max(96.0, halfSpan * 1.75);
    this._lightEye[0] = tx + this.sunDir[0] * dist;
    this._lightEye[1] = this.sunDir[1] * dist;
    this._lightEye[2] = tz + this.sunDir[2] * dist;

    Mat4.lookAt(this._lightView, this._lightEye, this._lightTarget, this._lightUp);
    Mat4.ortho(this._lightProj, -halfSpan, halfSpan, -halfSpan, halfSpan, 5.0, Math.max(180.0, dist * 2.4));
    Mat4.multiply(this._lightViewProj, this._lightProj, this._lightView);
  }

  _updateEnvironmentLighting(sim) {
    const dn = sim?.dayNight;
    const t = dn && dn.enabled !== false ? (dn.timeOfDay ?? 0.28) : 0.28;
    const w = sim?.weather;
    const wEnabled = w && w.enabled !== false;

    const elev = Math.cos((t - 0.35) * Math.PI * 2);
    // Night blend: 0 during bright day (t ~ 0.28), smooth ramp to 1 at dusk/midnight/predawn (e.g. t=0.04 -> 1.0)
    const night = clamp((-elev + 0.16) / 0.52, 0, 1);
    const nightSmooth = night * night * (3 - 2 * night);
    // Dawn/Dusk twilight warmth around solar horizon crossing (elev ~ 0)
    const twilight = clamp(1 - Math.abs(elev) / 0.42, 0, 1) * (1 - nightSmooth * 0.45);

    // Sun sweeps East -> Overhead -> West during day; moonlight holds high directional key at night
    const sunAz = (t - 0.35) * Math.PI * 2;
    const dayX = 0.65 * Math.cos(sunAz * 0.65) + 0.22 * Math.sin(sunAz);
    const dayY = Math.max(0.32, 0.36 + 0.46 * Math.max(0, elev));
    const dayZ = 0.34;
    const nightX = -0.45;
    const nightY = 0.72;
    const nightZ = 0.52;
    this.sunDir[0] = lerp(dayX, nightX, nightSmooth);
    this.sunDir[1] = lerp(dayY, nightY, nightSmooth);
    this.sunDir[2] = lerp(dayZ, nightZ, nightSmooth);
    Vec3.normalize(this.sunDir, this.sunDir);

    const overcast = wEnabled
      ? clamp((w.precipIntensity || 0) * 0.45 + (w.type === 'windstorm' ? 0.22 : 0), 0, 0.62)
      : 0;
    const baseSun = PALETTE.sunLight;
    const baseAmb = PALETTE.skyAmbient;
    const baseShad = PALETTE.shadowTint;
    const baseHaze = PALETTE.haze;

    // Warm dawn/dusk sun -> balanced nocturnal moonlight (non-icy)
    let sr = lerp(baseSun[0], 0.35, nightSmooth) + twilight * 0.24;
    let sg = lerp(baseSun[1], 0.4, nightSmooth) - twilight * 0.04;
    let sb = lerp(baseSun[2], 0.52, nightSmooth) - twilight * 0.22;
    const sunDim = 1.0 - overcast * 0.48;
    this.sunColor[0] = clamp(sr * sunDim, 0.12, 1.35);
    this.sunColor[1] = clamp(sg * sunDim, 0.14, 1.35);
    this.sunColor[2] = clamp(sb * lerp(sunDim, 1.0, 0.25), 0.18, 1.35);

    this.skyAmbient[0] = clamp(lerp(baseAmb[0], 0.22, nightSmooth) * (1.0 - overcast * 0.25) + twilight * 0.1, 0, 1);
    this.skyAmbient[1] = clamp(lerp(baseAmb[1], 0.25, nightSmooth) * (1.0 - overcast * 0.2) + twilight * 0.03, 0, 1);
    this.skyAmbient[2] = clamp(lerp(baseAmb[2], 0.33, nightSmooth) - twilight * 0.04, 0, 1);

    this.shadowTint[0] = lerp(baseShad[0], 0.17, nightSmooth);
    this.shadowTint[1] = lerp(baseShad[1], 0.19, nightSmooth);
    this.shadowTint[2] = lerp(baseShad[2], 0.26, nightSmooth);

    const snowHazeBoost = (wEnabled ? w.snowDepth || 0 : 0) * 0.18 * (1 - nightSmooth * 0.7);
    this.hazeColor[0] = clamp(lerp(baseHaze[0], 0.07, nightSmooth) + twilight * 0.14 + snowHazeBoost, 0, 1);
    this.hazeColor[1] = clamp(lerp(baseHaze[1], 0.09, nightSmooth) + twilight * 0.05 + snowHazeBoost, 0, 1);
    this.hazeColor[2] = clamp(lerp(baseHaze[2], 0.14, nightSmooth) + twilight * 0.01 + snowHazeBoost * 1.15, 0, 1);

    this._envUniforms.snow = wEnabled ? w.snowDepth || 0 : w?.snowDepth || 0;
    this._envUniforms.wetness = wEnabled ? w.wetness || 0 : w?.wetness || 0;
    this._envUniforms.night = nightSmooth;
    this._envUniforms.lightning = wEnabled ? w.lightningFlash || 0 : 0;
    const expEnv = this.expansionRenderer?.getEnvironmentOverrides?.(sim);
    this._envUniforms.disasterReentry = expEnv?.disasterReentry || 0;
    this._envUniforms.ionStorm = expEnv?.ionStorm || 0;
    this._envUniforms.acidLevelOffset = expEnv?.acidLevelOffset || 0;
  }

  _shouldSkipPart(part, entity, isBuilding) {
    if (!part || !part.vao || !part.indexCount) return true;
    const role = part.role || 'body';
    if (!isBuilding) {
      if (role === 'cargo' && (entity?.cargo || 0) <= 0) return true;
      return false;
    }
    const mask = entity?.wallMask || 0;
    const tier = entity?.wallTier || 1;
    if (role === 'connN' && !(mask & 1)) return true;
    if (role === 'connE' && !(mask & 2)) return true;
    if (role === 'connS' && !(mask & 4)) return true;
    if (role === 'connW' && !(mask & 8)) return true;
    if (role === 'tier2' && tier < 2) return true;
    if (role === 'tier3' && tier < 3) return true;
    return false;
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
    if (u.uWeatherSnow) gl.uniform1f(u.uWeatherSnow, this._envUniforms.snow);
    if (u.uWeatherWetness) gl.uniform1f(u.uWeatherWetness, this._envUniforms.wetness);
    if (u.uWeatherNight) gl.uniform1f(u.uWeatherNight, this._envUniforms.night);
    if (u.uWeatherLightning) gl.uniform1f(u.uWeatherLightning, this._envUniforms.lightning);
    if (u.uDisasterReentry) gl.uniform1f(u.uDisasterReentry, this._envUniforms.disasterReentry || 0);
    if (u.uIonStorm) gl.uniform1f(u.uIonStorm, this._envUniforms.ionStorm || 0);
    if (u.uAcidLevelOffset) gl.uniform1f(u.uAcidLevelOffset, this._envUniforms.acidLevelOffset || 0);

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

    if (this.cityGlowTex) {
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, this.cityGlowTex);
      if (u.uCityGlowTex) gl.uniform1i(u.uCityGlowTex, 10);
    }
  }

  _computeNormalMat3(m) {
    // Upper-left 3x3 inverse transpose for uniform/non-uniform scaling
    const a00 = m[0],
      a01 = m[1],
      a02 = m[2];
    const a10 = m[4],
      a11 = m[5],
      a12 = m[6];
    const a20 = m[8],
      a21 = m[9],
      a22 = m[10];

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
    let rx = 0,
      ry = 0,
      rz = 0;
    let tx = 0,
      ty = 0,
      tz = 0;
    let sx = 1,
      sy = 1,
      sz = 1;

    if (isBuilding) {
      const teamState = sim?.teams?.[entity.team];
      const constructing = entity.buildProgress !== undefined && entity.buildProgress < 1.0;
      const poweredOff = Boolean(entity.poweredOff) || constructing;
      const lowPower = entity.lowPower || teamState?.lowPower || sim?.lowPower?.[entity.faction];
      const powerMult = poweredOff ? 0.0 : lowPower ? 0.35 : 1.0;

      if (role === 'radar' || role === 'dish') {
        ry = poweredOff ? 0 : time * 0.8 * powerMult;
      } else if (role === 'crane') {
        const active =
          !poweredOff &&
          (entity.active || teamState?.queues?.building?.length > 0 || teamState?.queues?.vehicle?.length > 0);
        ry = active ? Math.sin(time * 1.4) * 0.35 : 0;
      } else if (role === 'turbine') {
        ry = time * 3.8 * powerMult;
      } else if (role === 'ring' || role === 'holo') {
        ry = poweredOff ? 0 : -time * 1.6 * powerMult;
        ty = poweredOff ? 0 : Math.sin(time * 2.0) * 0.15;
      } else if (role === 'beacon') {
        const pulse =
          entity.type === 'scrapPile'
            ? 1.0 + 0.14 * Math.sin(time * 3.4 + (entity.id || 0))
            : !poweredOff && entity.unloading
              ? 1.0 + 0.15 * Math.sin(time * 8.0)
              : 1.0;
        sx = pulse;
        sy = pulse;
        sz = pulse;
      } else if (role === 'crusher') {
        ry = poweredOff ? 0 : entity.unloading ? time * 5.2 : time * 0.8;
      } else if (role === 'cargo' && entity.type === 'silo') {
        const cap = Math.max(1, teamState?.storageCap || 1500);
        const fill = clamp((teamState?.credits || 500) / cap, 0.15, 1.0);
        sy = fill;
      } else if (role === 'turret' || role === 'head') {
        ry = constructing ? 0 : (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = constructing ? 0 : (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
        tz = entity.recoil ? -Math.abs(entity.recoil) * 0.7 : 0;
      } else if (role === 'spire' || role === 'crystal') {
        const charge = poweredOff ? 0 : entity.charge || 0;
        ry = poweredOff ? 0 : time * (0.9 + charge * 4.5);
        ty = poweredOff ? 0 : charge * 0.25;
      } else if (role === 'gateDoor') {
        const open = clamp(entity.gateOpen || 0, 0, 1);
        sy = Math.max(0.06, 1.0 - open * 0.94);
        ty = -open * 0.56;
      }
    } else {
      const walkPhase = entity.walkPhase || 0;
      const spd = Math.hypot(entity.vx || 0, entity.vz || 0);
      const moving = entity.moving || spd > 0.2 || (entity.speedNow ?? 0) > 0.2;
      const stateStr = String(entity.state || '').toLowerCase();
      const sm = getUnitSecondaryMotion(entity, time);

      if (role === 'chassis' || role === 'body') {
        if (entity.type === 'harvester' && moving) {
          rx = Math.sin(time * 9.0) * 0.03;
        } else if (entity.type === 'scout') {
          rz = entity.roll ?? clamp((entity.angularVel || 0) * 0.15, -0.18, 0.18);
        } else if (moving && (entity.type === 'droid' || entity.type === 'purge')) {
          ty = Math.abs(Math.sin(walkPhase)) * 0.06;
        }
        rx += sm.chassisPitch;
        rz += sm.chassisRoll;
        ty += sm.chassisBob;
        if (entity.windRoll) rz += entity.windRoll;
      } else if (role === 'jaw' || role === 'scoop') {
        if (stateStr === 'harvesting') {
          rx = -0.05 + Math.sin(time * Math.PI * 2 * 4.5) * 0.2;
        }
      } else if (role === 'cargo') {
        const cargoAmt = entity.cargo || 0;
        if (cargoAmt <= 0) {
          sy = 0;
        } else {
          const defaultCap =
            entity.type === 'salvager' ? UNITS.salvager?.cargoCap || 32 : UNITS.harvester?.cargoCapacity || 35;
          const cap = entity.cargoCapacity || entity.cargoCap || defaultCap;
          const frac = clamp(cargoAmt / cap, 0, 1);
          sy = Math.max(0.05, frac);
        }
      } else if (role === 'crane') {
        const gathering = stateStr.includes('gather') || stateStr.includes('salvage');
        ry = gathering ? Math.sin(time * 2.2) * 0.4 : Math.sin(time * 0.7 + (entity.id || 0)) * 0.06;
        rx = gathering ? Math.sin(time * 4.4) * 0.12 : 0;
      } else if (role === 'turret') {
        ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
      } else if (role === 'barrel') {
        if (!part.parent) ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
        tz = entity.recoil ? -Math.abs(entity.recoil) : sm.barrelOffsetZ;
        rx += sm.barrelPitch;
      } else if (role === 'antenna' || role === 'mast') {
        rx += sm.antennaWhipX;
        rz += sm.antennaWhipZ;
        ty += sm.antennaBob;
      } else if (role === 'torso') {
        ty = moving ? Math.abs(Math.sin(walkPhase)) * 0.12 : 0;
        ry = (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
      } else if (role === 'legL') {
        rx = moving ? Math.sin(walkPhase) * 0.45 : 0;
      } else if (role === 'legR') {
        rx = moving ? -Math.sin(walkPhase) * 0.45 : 0;
      } else if (role === 'rotor') {
        ry = time * 18.0;
      } else if (role === 'ring') {
        ry = -time * 2.6;
        rx = Math.sin(time * 2.0 + (entity.id || 0)) * 0.22;
      } else if (role === 'beacon') {
        ry = time * 4.5;
        const p = 1.0 + 0.12 * Math.sin(time * 6.0);
        sx = p;
        sy = p;
        sz = p;
      } else if (role === 'radar') {
        ry = time * 2.0;
      } else if (role === 'crystal') {
        ry = time * 1.6;
        ty = Math.sin(time * 3.2 + (entity.id || 0)) * 0.05;
      }
    }

    const [px, py, pz] = pivot;
    if (part.parent && allParts) {
      const parentPart = allParts.find((p) => p.role === part.parent);
      if (parentPart) {
        const pPivot = parentPart.pivot || [0, 0, 0];
        const constructing = isBuilding && entity.buildProgress !== undefined && entity.buildProgress < 1.0;
        const pYaw = constructing ? 0 : (entity.turretYaw ?? entity.yaw ?? 0) - (entity.yaw ?? 0);
        const tmpA = this._tmpMatA;
        const tmpB = this._tmpMatB;
        const tmpC = this._tmpMatC;
        Mat4.fromTRS(tmpA, pPivot[0], pPivot[1], pPivot[2], 0, pYaw, 0, 1, 1, 1);
        Mat4.fromTRS(tmpB, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
        Mat4.multiply(tmpC, tmpA, tmpB);
        Mat4.multiply(out, parentMat, tmpC);
        return;
      }
    }

    if (
      px === 0 &&
      py === 0 &&
      pz === 0 &&
      rx === 0 &&
      ry === 0 &&
      rz === 0 &&
      tx === 0 &&
      ty === 0 &&
      tz === 0 &&
      sx === 1 &&
      sy === 1 &&
      sz === 1
    ) {
      out.set(parentMat);
      return;
    }

    // Pivot-local transform: T(pivot + offset) * R * S
    Mat4.fromTRS(this._localPartMat, px + tx, py + ty, pz + tz, rx, ry, rz, sx, sy, sz);
    Mat4.multiply(out, parentMat, this._localPartMat);
  }

  _buildRenderables(sim, time, alpha, camBounds = null, shadowBounds = null) {
    const drawList = [];
    let objCounter = 1;
    const models = this.modelLibrary?.models || {};
    const cMinX = camBounds ? camBounds.minX : -1e9;
    const cMaxX = camBounds ? camBounds.maxX : 1e9;
    const cMinZ = camBounds ? camBounds.minZ : -1e9;
    const cMaxZ = camBounds ? camBounds.maxZ : 1e9;
    const sMinX = shadowBounds ? shadowBounds.minX : -1e9;
    const sMaxX = shadowBounds ? shadowBounds.maxX : 1e9;
    const sMinZ = shadowBounds ? shadowBounds.minZ : -1e9;
    const sMaxZ = shadowBounds ? shadowBounds.maxZ : 1e9;

    // Buildings
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || (b.hp !== undefined && b.hp <= 0)) continue;
      const teamFaction = b.faction || sim?.teams?.[b.team]?.faction || 'ironbloom';
      const model = this._getBuildingModel(b.type, teamFaction);
      if (!model || !model.parts) continue;

      const def = BUILDINGS[b.type] || { w: 2, h: 2 };
      const bw = b.w ?? def.w;
      const bh = b.h ?? def.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bw * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bh * 0.5);
      const wx = b.x ?? (btx + bw * 0.5) * TILE_SIZE;
      const wz = b.z ?? (btz + bh * 0.5) * TILE_SIZE;
      const pad = Math.max(bw, bh) * TILE_SIZE * 0.65 + 4.0;
      const inCamera = wx + pad >= cMinX && wx - pad <= cMaxX && wz + pad >= cMinZ && wz - pad <= cMaxZ;
      const inShadow = wx + pad >= sMinX && wx - pad <= sMaxX && wz + pad >= sMinZ && wz - pad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (!this._isFriendlyTeam(sim, b.team) && !this._isBuildingExplored(sim, btx, btz, bw, bh)) continue;

      const wy = b.y ?? this.sampleTerrainHeight(wx, wz);
      const buildProg = b.buildProgress ?? (b.built === false ? 0.5 : 1.0);
      const baseScaleY = buildProg < 1.0 ? 0.14 + 0.86 * buildProg : 1.0;
      const isWallB = Boolean(def.isWall);
      const yardTier = b.type === 'yard' && buildProg >= 0.99 ? clamp(b.yardTier || 1, 1, 4) : 1;
      const tierXZ = yardTier > 1 ? 1.0 + (yardTier - 1) * 0.04 : 1.0;
      const tierY = yardTier > 1 ? 1.0 + (yardTier - 1) * 0.085 : 1.0;
      const bSx = (isWallB ? 1.0 : 1.2) * tierXZ;
      const bSy = baseScaleY * (isWallB ? 1.25 : 1.32) * tierY;
      const bSz = (isWallB ? 1.0 : 1.2) * tierXZ;

      drawList.push({
        entity: b,
        model,
        isBuilding: true,
        inCamera,
        inShadow,
        wx,
        wy,
        wz,
        yaw: b.yaw || 0,
        sx: bSx,
        sy: bSy,
        sz: bSz,
        objectId: encodeObjectId(objCounter++),
        factionColors: this._getEntityTeamColors(sim, b),
        emissiveBoost:
          buildProg < 1.0
            ? 0.7 + 0.45 * Math.sin(time * 7.0 + i)
            : b.poweredOff
              ? 0.08
              : b.type === 'obelisk'
                ? 1.0 + (b.charge || 0) * 1.5
                : b.type === 'yard'
                  ? 1.0 + (yardTier - 1) * 0.22
                  : 1.0,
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
        if (!sn) continue;
        const inCamera = sn.x + 5 >= cMinX && sn.x - 5 <= cMaxX && sn.z + 5 >= cMinZ && sn.z - 5 <= cMaxZ;
        const inShadow = sn.x + 5 >= sMinX && sn.x - 5 <= sMaxX && sn.z + 5 >= sMinZ && sn.z - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, sn.tx, sn.tz, 1, 1)) continue;
        const factionColors =
          sn.owner >= 0
            ? this._getEntityTeamColors(sim, { team: sn.owner })
            : {
                primary: PALETTE.metal.gunmetal,
                secondary: PALETTE.fx.gold,
                accent: PALETTE.vitrix.voltaicMid,
              };
        drawList.push({
          entity: { id: 90000 + sn.id, yaw: sn.animPhase || 0, animPhase: sn.animPhase || 0, type: 'salvageNode' },
          model: salvageModel,
          isBuilding: true,
          inCamera,
          inShadow,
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

    // World Scrap Yards / Salvage Fields (finite Alloy deposits scaling with remaining amount)
    const scrapFields = sim?.scrapFields || [];
    const scrapModel = this.modelLibrary?.features?.scrapPile || this.modelLibrary?.models?.scrapPile;
    if (scrapModel && scrapModel.parts) {
      for (let i = 0; i < scrapFields.length; i++) {
        const sf = scrapFields[i];
        if (!sf || (sf.amount ?? 0) <= 0) continue;
        const wx = sf.x ?? (sf.tx + 0.5) * TILE_SIZE;
        const wz = sf.z ?? (sf.tz + 0.5) * TILE_SIZE;
        const tx = sf.tx ?? Math.floor(wx / TILE_SIZE);
        const tz = sf.tz ?? Math.floor(wz / TILE_SIZE);
        const inCamera = wx + 5 >= cMinX && wx - 5 <= cMaxX && wz + 5 >= cMinZ && wz - 5 <= cMaxZ;
        const inShadow = wx + 5 >= sMinX && wx - 5 <= sMaxX && wz + 5 >= sMinZ && wz - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const wy = sf.y ?? this.sampleTerrainHeight(wx, wz);
        const maxAmt = Math.max(1, sf.maxAmount || 3200);
        const frac = clamp((sf.amount || 0) / maxAmt, 0, 1);
        const sc = 0.45 + 0.55 * frac;
        const yaw = sf.yaw ?? (i * 1.73) % (Math.PI * 2);
        drawList.push({
          entity: { id: 85000 + (sf.id ?? i), yaw, type: 'scrapPile' },
          model: scrapModel,
          isBuilding: true,
          inCamera,
          inShadow,
          wx,
          wy,
          wz,
          yaw,
          sx: sc,
          sy: sc,
          sz: sc,
          objectId: encodeObjectId(objCounter++),
          factionColors: {
            primary: PALETTE.metal.gunmetal,
            secondary: PALETTE.fx.explosionCore,
            accent: PALETTE.fx.gold,
          },
          emissiveBoost: 0.78 + 0.44 * frac,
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
      const teamFaction = u.faction || sim?.teams?.[u.team]?.faction || 'ironbloom';
      const model = this._getUnitModel(u.type, teamFaction);
      if (!model || !model.parts) continue;

      const wx = lerp(u.prevX ?? u.x, u.x, alpha);
      const wz = lerp(u.prevZ ?? u.z, u.z, alpha);
      const uPad = 4.5;
      const inCamera = wx + uPad >= cMinX && wx - uPad <= cMaxX && wz + uPad >= cMinZ && wz - uPad <= cMaxZ;
      const inShadow = wx + uPad >= sMinX && wx - uPad <= sMaxX && wz + uPad >= sMinZ && wz - uPad <= sMaxZ;
      if (!inCamera && !inShadow) continue;
      if (!this._isFriendlyTeam(sim, u.team) && !this._isWorldVisible(sim, wx, wz)) continue;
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
      const uScale = getUnitVisualScale(u.type);

      drawList.push({
        entity: u,
        model,
        isBuilding: false,
        inCamera,
        inShadow,
        wx,
        wy,
        wz,
        yaw,
        sx: uScale,
        sy: uScale,
        sz: uScale,
        objectId: encodeObjectId(objCounter++),
        factionColors: this._getEntityTeamColors(sim, u),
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
        const wx = s.x ?? (s.tx + 0.5) * TILE_SIZE;
        const wz = s.z ?? (s.tz + 0.5) * TILE_SIZE;
        const tx = s.tx ?? Math.floor(wx / TILE_SIZE);
        const tz = s.tz ?? Math.floor(wz / TILE_SIZE);
        const inCamera = wx + 5 >= cMinX && wx - 5 <= cMaxX && wz + 5 >= cMinZ && wz - 5 <= cMaxZ;
        const inShadow = wx + 5 >= sMinX && wx - 5 <= sMaxX && wz + 5 >= sMinZ && wz - 5 <= sMaxZ;
        if (!inCamera && !inShadow) continue;
        if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
        const wy = s.y ?? this.sampleTerrainHeight(wx, wz);
        drawList.push({
          entity: s,
          model: { parts },
          isBuilding: true,
          inCamera,
          inShadow,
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
          inCamera: true,
          inShadow: true,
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
      if (!item.inShadow) continue;
      Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);
      const parts = item.model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (this._shouldSkipPart(part, item.entity, item.isBuilding)) continue;
        this._computePartMatrix(
          this._worldPartMat,
          this._modelMat,
          part,
          item.entity,
          item.isBuilding,
          time,
          sim,
          parts
        );
        gl.uniformMatrix4fv(prog._uniforms.uModel, false, this._worldPartMat);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
        this._stats.drawCalls++;
        this._stats.triangles += part.indexCount / 3;
      }
    }

    // Instanced static environment props & shadow-casting ambient vehicles
    const hasShadowAmbients = this._ambientBatches.hoverCar?.count > 0 || this._ambientBatches.groundCar?.count > 0;
    if (this._propBatches.length > 0 || hasShadowAmbients) {
      const iProg = this.programs.shadowInstanced;
      gl.useProgram(iProg);
      gl.uniformMatrix4fv(iProg._uniforms.uLightViewProj, false, this._lightViewProj);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        const drawCount = batch.visibleCount ?? batch.count;
        if (!batch.castShadow || drawCount <= 0) continue;
        if (iProg._uniforms.uPropHeightScale) {
          gl.uniform1f(iProg._uniforms.uPropHeightScale, batch.heightScale ?? 1.0);
        }
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, drawCount);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * drawCount;
        }
      }

      if (iProg._uniforms.uPropHeightScale) gl.uniform1f(iProg._uniforms.uPropHeightScale, 1.0);
      for (const key of ['hoverCar', 'groundCar']) {
        const batch = this._ambientBatches[key];
        if (!batch || !batch.castShadow || batch.count <= 0) continue;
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
    this.expansionRenderer?.renderShadow?.(sim, { sim, time, stats: this._stats, lightViewProj: this._lightViewProj });
    this.wave2Renderer?.drawShadow?.(this._lightViewProj, sim, time);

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
    gl.clearBufferfv(gl.COLOR, 2, [0.0, 0.0, 0.0, 0.0]);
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

      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, this.influenceTex);
      if (tProg._uniforms.uInfluenceTex) gl.uniform1i(tProg._uniforms.uInfluenceTex, 7);

      if (this.snowTrackTex) {
        gl.activeTexture(gl.TEXTURE8);
        gl.bindTexture(gl.TEXTURE_2D, this.snowTrackTex);
        if (tProg._uniforms.uSnowTrackTex) gl.uniform1i(tProg._uniforms.uSnowTrackTex, 8);
      }
      if (this.roadTex) {
        gl.activeTexture(gl.TEXTURE9);
        gl.bindTexture(gl.TEXTURE_2D, this.roadTex);
        if (tProg._uniforms.uRoadTex) gl.uniform1i(tProg._uniforms.uRoadTex, 9);
      }

      let showInfluence = 0.0;
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      if (showGrid) {
        showInfluence = 1.0;
      } else if (uiState?.selectedIds && uiState.selectedIds.size > 0 && sim?.buildings) {
        for (let i = 0; i < sim.buildings.length; i++) {
          const b = sim.buildings[i];
          if (!b || b.dead || b.hp <= 0 || b.team !== localTeam) continue;
          if (!uiState.selectedIds.has(b.id)) continue;
          if (b.type === 'yard' || BUILDINGS[b.type]?.trains) {
            showInfluence = 0.28;
            break;
          }
        }
      }
      if (tProg._uniforms.uShowInfluence) {
        gl.uniform1f(tProg._uniforms.uShowInfluence, showInfluence);
      }
      if (tProg._uniforms.uInfluenceColor) {
        const pCol = this._getEntityTeamColors(sim, { team: localTeam }).primary;
        gl.uniform3fv(tProg._uniforms.uInfluenceColor, pCol);
      }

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
        if (!item.inCamera) continue;
        Mat4.fromTRS(this._modelMat, item.wx, item.wy, item.wz, 0, item.yaw, 0, item.sx, item.sy, item.sz);

        gl.uniform1f(u.uObjectId, item.objectId);
        gl.uniform3fv(u.uFactionPrimary, item.factionColors.primary);
        gl.uniform3fv(u.uFactionSecondary, item.factionColors.secondary);
        gl.uniform3fv(u.uFactionAccent, item.factionColors.accent);
        gl.uniform1f(u.uHitFlash, item.hitFlash);
        gl.uniform1f(u.uEmissiveBoost, item.emissiveBoost);
        gl.uniform1f(u.uBuildProgress, item.buildProgress);
        if (!item.isBuilding) {
          const vetStyle = getUnitVeterancyStyle(item.entity);
          if (u.uVetRank) gl.uniform1f(u.uVetRank, vetStyle.vetRank);
          if (u.uVetTrimColor) gl.uniform3fv(u.uVetTrimColor, vetStyle.trimColor || [1, 0.84, 0.25]);
          if (u.uStealthFade) gl.uniform1f(u.uStealthFade, getUnitStealthFade(item.entity, sim));
        } else {
          if (u.uVetRank) gl.uniform1f(u.uVetRank, 0.0);
          if (u.uVetTrimColor) gl.uniform3f(u.uVetTrimColor, 1.0, 0.84, 0.25);
          if (u.uStealthFade) {
            const sleeperStealth = item.entity?.type === 'sleeper' && item.entity?.stealthed ? 0.72 : 0.0;
            gl.uniform1f(u.uStealthFade, sleeperStealth);
          }
        }
        if (u.uEntitySnow) {
          const snowAmt = item.isBuilding
            ? item.buildProgress >= 0.99
              ? (item.entity?.snowCover ?? this._envUniforms.snow * 0.92)
              : 0.0
            : (item.entity?.snowCover ?? (item.entity?.flying ? 0.0 : this._envUniforms.snow * 0.5));
          gl.uniform1f(u.uEntitySnow, clamp(snowAmt, 0, 1));
        }

        const parts = item.model.parts;
        for (let p = 0; p < parts.length; p++) {
          const part = parts[p];
          if (this._shouldSkipPart(part, item.entity, item.isBuilding)) continue;

          this._computePartMatrix(
            this._worldPartMat,
            this._modelMat,
            part,
            item.entity,
            item.isBuilding,
            time,
            sim,
            parts
          );
          gl.uniformMatrix4fv(u.uModel, false, this._worldPartMat);
          gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(this._worldPartMat));

          // Cargo color override on Bulk Harvester rear cargo mesh (Salvager keeps metallic scrap vertex colors)
          if (!item.isBuilding && part.role === 'cargo' && item.entity?.type !== 'salvager') {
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

    // 3. Hardware-Instanced Environment Props + Ambient Traffic/Civilians (3 draws) + Persistent Rubble/Wreckage (2 draws)
    const hasAmbients =
      this._ambientBatches.hoverCar?.count > 0 ||
      this._ambientBatches.groundCar?.count > 0 ||
      this._ambientBatches.civilian?.count > 0;
    const hasDebris = this._debrisBatches.rubbleMound?.count > 0 || this._debrisBatches.unitWreck?.count > 0;
    if (this._propBatches.length > 0 || hasAmbients || hasDebris) {
      const pProg = this.programs.propInstanced;
      gl.useProgram(pProg);
      this._bindCommonLightingUniforms(pProg, camera, time);

      for (let i = 0; i < this._propBatches.length; i++) {
        const batch = this._propBatches[i];
        const drawCount = batch.visibleCount ?? batch.count;
        if (drawCount <= 0) continue;
        if (pProg._uniforms.uPropHeightScale) {
          gl.uniform1f(pProg._uniforms.uPropHeightScale, batch.heightScale ?? 1.0);
        }
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, drawCount);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * drawCount;
        }
      }

      if (pProg._uniforms.uPropHeightScale) gl.uniform1f(pProg._uniforms.uPropHeightScale, 1.0);
      for (const key of ['hoverCar', 'groundCar', 'civilian']) {
        const batch = this._ambientBatches[key];
        if (!batch || batch.count <= 0) continue;
        for (let p = 0; p < batch.parts.length; p++) {
          const part = batch.parts[p];
          gl.bindVertexArray(part.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, part.mesh.indexCount, gl.UNSIGNED_INT, 0, batch.count);
          this._stats.drawCalls++;
          this._stats.triangles += (part.mesh.indexCount / 3) * batch.count;
        }
      }

      for (const key of ['rubbleMound', 'unitWreck']) {
        const batch = this._debrisBatches[key];
        if (!batch || batch.count <= 0) continue;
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
    this.expansionRenderer?.renderGBuffer?.(sim, { sim, camera, time, uiState, stats: this._stats });
    this.wave2Renderer?.drawGBuffer?.(camera.viewProj, sim, time);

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

  _drawRayTracePass(time) {
    const gl = this.gl;
    const rt = this.rtgi;
    if (!rt) return;

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quad.vao);

    // Pass 1: Half-res Screen-Space Ray-Traced Neon GI & Reflections -> rt.fboA
    const giProg = this.programs.rtGi;
    const giU = giProg._uniforms;
    gl.useProgram(giProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fboA);
    gl.viewport(0, 0, rt.width, rt.height);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt0);
    gl.uniform1i(giU.uColorTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
    gl.uniform1i(giU.uNormalDepthIdTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt2);
    gl.uniform1i(giU.uEmissiveTex, 2);

    if (giU.uResolution) gl.uniform2f(giU.uResolution, rt.width, rt.height);
    if (giU.uTime) gl.uniform1f(giU.uTime, time);
    if (giU.uWeatherNight) gl.uniform1f(giU.uWeatherNight, this._envUniforms.night);
    if (giU.uWeatherWetness) gl.uniform1f(giU.uWeatherWetness, this._envUniforms.wetness);
    if (giU.uWeatherSnow) gl.uniform1f(giU.uWeatherSnow, this._envUniforms.snow);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 2 & 3: Separable depth-aware bilateral denoiser (rt.texA -> rt.fboB -> rt.fboA)
    const bProg = this.programs.rtBlur;
    const bU = bProg._uniforms;
    gl.useProgram(bProg);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.gbuffer.rt1);
    gl.uniform1i(bU.uNormalDepthIdTex, 1);
    gl.uniform2f(bU.uTexelSize, 1 / rt.width, 1 / rt.height);

    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fboB);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rt.texA);
    gl.uniform1i(bU.uTex, 0);
    gl.uniform2f(bU.uDirection, 1, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fboA);
    gl.bindTexture(gl.TEXTURE_2D, rt.texB);
    gl.uniform2f(bU.uDirection, 0, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this._stats.drawCalls += 3;
    this._stats.triangles += 6;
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

    if (this.rtgi && u.uRayTraceTex) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.rtgi.texA);
      gl.uniform1i(u.uRayTraceTex, 4);
    }

    gl.uniform2f(u.uResolution, this.width, this.height);
    gl.uniform3fv(u.uInkColor, this.inkColor);
    gl.uniform1f(u.uBloomStrength, this.graphics.bloom ? 0.92 : 0.0);
    if (u.uOutlineStrength) gl.uniform1f(u.uOutlineStrength, this.graphics.outlines ? 1.0 : 0.0);
    if (u.uWeatherLightning) gl.uniform1f(u.uWeatherLightning, this._envUniforms.lightning);
    if (u.uRayTraceStrength) gl.uniform1f(u.uRayTraceStrength, this.graphics.rayTracing ? 1.0 : 0.0);
    if (u.uWeatherNight) gl.uniform1f(u.uWeatherNight, this._envUniforms.night);
    if (u.uDisasterReentry) gl.uniform1f(u.uDisasterReentry, this._envUniforms.disasterReentry || 0);
    if (u.uIonStorm) gl.uniform1f(u.uIonStorm, this._envUniforms.ionStorm || 0);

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

  _pushFxVert(x, y, z, u, v, r, g, b, emissive, alpha, mode, skipDepth = 0, paramY = 1, paramZ = 0) {
    const o = this._fxVertCount * VERTEX_STRIDE_FLOATS;
    const arr = this._fxVerts;
    arr[o] = x;
    arr[o + 1] = y;
    arr[o + 2] = z;
    arr[o + 3] = skipDepth;
    arr[o + 4] = paramY;
    arr[o + 5] = paramZ;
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

  _pushFxQuad(p0, p1, p2, p3, col, emissive, alpha, mode, skipDepth = 0, paramY = 1, paramZ = 0) {
    this._ensureFxCapacity(4, 6);
    const v0 = this._pushFxVert(
      p0[0],
      p0[1],
      p0[2],
      0,
      0,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
    const v1 = this._pushFxVert(
      p1[0],
      p1[1],
      p1[2],
      1,
      0,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
    const v2 = this._pushFxVert(
      p2[0],
      p2[1],
      p2[2],
      1,
      1,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
    const v3 = this._pushFxVert(
      p3[0],
      p3[1],
      p3[2],
      0,
      1,
      col[0],
      col[1],
      col[2],
      emissive,
      alpha,
      mode,
      skipDepth,
      paramY,
      paramZ
    );
    const idx = this._fxIndices;
    idx[this._fxIndexCount++] = v0;
    idx[this._fxIndexCount++] = v1;
    idx[this._fxIndexCount++] = v2;
    idx[this._fxIndexCount++] = v0;
    idx[this._fxIndexCount++] = v2;
    idx[this._fxIndexCount++] = v3;
  }

  _pushRadarDisc(cx, cy, cz, radius, col, emissive, alpha, sweepSpeed = 1.25, sweepPhase = 0.0) {
    this._pushFxQuad(
      [cx - radius, cy, cz - radius],
      [cx + radius, cy, cz - radius],
      [cx + radius, cy, cz + radius],
      [cx - radius, cy, cz + radius],
      col,
      emissive,
      alpha,
      7.0,
      1,
      sweepSpeed,
      sweepPhase
    );
  }

  _pushRadarContactPings(sim, cx, cz, radius, sweepAngle, camera) {
    const r2 = radius * radius;
    const TWO_PI = Math.PI * 2;
    const emitBlip = (ex, ez, isBuilding) => {
      const dx = ex - cx;
      const dz = ez - cz;
      if (dx * dx + dz * dz > r2) return;
      const ang = Math.atan2(dz, dx);
      let delta = (sweepAngle - ang) % TWO_PI;
      if (delta < 0) delta += TWO_PI;
      if (delta > 1.35) return;

      const glow = Math.exp(-delta * 2.2) * (1.0 - clamp((delta - 1.0) / 0.35, 0, 1));
      if (glow < 0.08) return;
      const by = this.sampleTerrainHeight(ex, ez) + (isBuilding ? 1.4 : 0.85);
      const pingR = (isBuilding ? 1.05 : 0.72) * (0.75 + (1.0 - glow) * 0.55);
      // Bright phosphor contact blip + expanding target ring
      this._pushBillboardQuad(
        ex,
        by,
        ez,
        0.42 * (0.6 + 0.5 * glow),
        0.42 * (0.6 + 0.5 * glow),
        camera,
        PALETTE.fx.attackRed,
        2.2,
        glow * 0.95,
        1.0
      );
      this._pushFxQuad(
        [ex - pingR, by - 0.55, ez - pingR],
        [ex + pingR, by - 0.55, ez - pingR],
        [ex + pingR, by - 0.55, ez + pingR],
        [ex - pingR, by - 0.55, ez + pingR],
        PALETTE.fx.attackRed,
        1.8,
        glow * 0.85,
        3.0,
        1
      );
    };

    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || u.dead || u.hp <= 0 || this._isFriendlyTeam(sim, u.team)) continue;
      emitBlip(u.x ?? 0, u.z ?? 0, false);
    }
    const buildings = sim?.buildings || [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.dead || b.hp <= 0 || this._isFriendlyTeam(sim, b.team)) continue;
      emitBlip(b.x ?? 0, b.z ?? 0, true);
    }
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
      skipDepth
    );
  }

  _pushBillboardQuad(cx, cy, cz, halfW, halfH, camera, col, emissive, alpha, mode) {
    // Extract camera right & up vectors from view matrix rows
    const v = camera.view;
    const rx = v[0],
      ry = v[4],
      rz = v[8];
    const ux = v[1],
      uy = v[5],
      uz = v[9];
    this._pushFxQuad(
      [cx - rx * halfW - ux * halfH, cy - ry * halfW - uy * halfH, cz - rz * halfW - uz * halfH],
      [cx + rx * halfW - ux * halfH, cy + ry * halfW - uy * halfH, cz + rz * halfW - uz * halfH],
      [cx + rx * halfW + ux * halfH, cy + ry * halfW + uy * halfH, cz + rz * halfW + uz * halfH],
      [cx - rx * halfW + ux * halfH, cy - ry * halfW + uy * halfH, cz - rz * halfW + uz * halfH],
      col,
      emissive,
      alpha,
      mode,
      0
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
      0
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
        1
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

  // ---- Pooled 900-Particle Battlefield Physics System ----

  _randP() {
    let x = this._particleRng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this._particleRng = x;
    return ((x >>> 0) & 0x7fffffff) / 0x80000000;
  }

  _randRange(min, max) {
    return min + (max - min) * this._randP();
  }

  _pushParticle(p) {
    if (this._particles.length < MAX_PARTICLES) {
      this._particles.push(p);
    } else {
      this._particles[this._particleCursor] = p;
      this._particleCursor = (this._particleCursor + 1) % MAX_PARTICLES;
    }
  }

  _spawnBlastParticles(fx, profile) {
    const cx = fx.x ?? 0;
    const cz = fx.z ?? 0;
    const groundY = this.sampleTerrainHeight(cx, cz);
    const cy = fx.y !== undefined ? Math.max(fx.y, groundY + 0.15) : groundY + 0.45;
    const radScale = clamp((fx.radius || 2.8) / 3.0, 0.65, 2.2);

    const emitRadial = (count, kind, cfg) => {
      for (let i = 0; i < count; i++) {
        const ang = this._randP() * Math.PI * 2;
        const speed = this._randRange(cfg.spdMin, cfg.spdMax) * (cfg.scaleSpd ? radScale : 1.0);
        const vy = this._randRange(cfg.vyMin, cfg.vyMax) * (cfg.scaleSpd ? Math.sqrt(radScale) : 1.0);
        const rOff = this._randP() * (cfg.spread || 0.45) * radScale;
        const col = Array.isArray(cfg.colors[0])
          ? cfg.colors[Math.floor(this._randP() * cfg.colors.length)]
          : cfg.colors;
        const maxLife = this._randRange(cfg.lifeMin, cfg.lifeMax);
        this._pushParticle({
          kind,
          x: cx + Math.cos(ang) * rOff,
          y: cy + this._randRange(cfg.yOffMin ?? 0.0, cfg.yOffMax ?? 0.6),
          z: cz + Math.sin(ang) * rOff,
          vx: Math.cos(ang) * speed,
          vy,
          vz: Math.sin(ang) * speed,
          size: this._randRange(cfg.sizeMin, cfg.sizeMax),
          endSize: this._randRange(cfg.endMin, cfg.endMax),
          life: maxLife,
          maxLife,
          gravity: cfg.gravity ?? 16.0,
          drag: cfg.drag ?? 1.2,
          bounce: cfg.bounce ?? 0.0,
          rot: this._randP() * Math.PI * 2,
          vrot: this._randRange(-11.0, 11.0),
          r: col[0],
          g: col[1],
          b: col[2],
          emissive: cfg.emissive ?? 0.0,
          alpha: cfg.alpha ?? 0.92,
          fxMode: cfg.fxMode ?? 0.0,
        });
      }
    };

    if (profile === 'building_collapse') {
      const hSpan = clamp(fx.height || 4.2, 2.0, 9.0);
      // 24 expanding pale-gray/ochre concrete dust puffs
      emitRadial(24, 'smoke', {
        spdMin: 1.8,
        spdMax: 5.2,
        vyMin: 0.4,
        vyMax: 2.6,
        spread: 1.4,
        yOffMin: 0.0,
        yOffMax: hSpan * 0.45,
        sizeMin: 0.55,
        sizeMax: 0.95,
        endMin: 2.2,
        endMax: 3.6,
        lifeMin: 1.2,
        lifeMax: 2.1,
        gravity: -0.35,
        drag: 1.65,
        colors: [
          [0.72, 0.7, 0.65],
          [0.64, 0.62, 0.58],
          [0.74, 0.62, 0.48],
        ],
        emissive: 0.05,
        alpha: 0.82,
        fxMode: 2.0,
        scaleSpd: true,
      });
      // 22 tumbling concrete/steel debris chunks
      emitRadial(22, 'debris', {
        spdMin: 2.4,
        spdMax: 8.5,
        vyMin: 3.5,
        vyMax: 10.5,
        spread: 1.1,
        yOffMin: 0.2,
        yOffMax: hSpan * 0.75,
        sizeMin: 0.18,
        sizeMax: 0.36,
        endMin: 0.14,
        endMax: 0.28,
        lifeMin: 0.9,
        lifeMax: 1.7,
        gravity: 18.5,
        drag: 0.35,
        bounce: 0.38,
        colors: [
          [0.48, 0.5, 0.54],
          [0.34, 0.37, 0.42],
          [0.24, 0.27, 0.32],
          [0.58, 0.48, 0.38],
        ],
        emissive: 0.0,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 12 dark smoke plumes
      emitRadial(12, 'smoke', {
        spdMin: 0.8,
        spdMax: 2.6,
        vyMin: 2.2,
        vyMax: 4.8,
        spread: 0.9,
        yOffMin: 0.3,
        yOffMax: hSpan * 0.5,
        sizeMin: 0.6,
        sizeMax: 1.0,
        endMin: 2.0,
        endMax: 3.1,
        lifeMin: 1.4,
        lifeMax: 2.3,
        gravity: -0.7,
        drag: 1.1,
        colors: [
          [0.22, 0.24, 0.28],
          [0.16, 0.18, 0.22],
        ],
        emissive: 0.0,
        alpha: 0.78,
        fxMode: 2.0,
      });
      // 10 sparks
      emitRadial(10, 'spark', {
        spdMin: 5.5,
        spdMax: 13.0,
        vyMin: 3.0,
        vyMax: 8.5,
        spread: 0.8,
        yOffMin: 0.3,
        yOffMax: hSpan * 0.6,
        sizeMin: 0.09,
        sizeMax: 0.15,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.35,
        lifeMax: 0.65,
        gravity: 14.0,
        drag: 0.8,
        bounce: 0.3,
        colors: [
          [1.0, 0.86, 0.42],
          [1.0, 0.62, 0.22],
        ],
        emissive: 2.0,
        alpha: 0.96,
        fxMode: 0.0,
      });
    } else if (profile === 'fuel_thermobaric') {
      // 16 orange-red fireballs
      emitRadial(16, 'fire', {
        spdMin: 1.4,
        spdMax: 4.8,
        vyMin: 1.8,
        vyMax: 5.4,
        spread: 0.85,
        sizeMin: 0.65,
        sizeMax: 1.15,
        endMin: 1.8,
        endMax: 2.9,
        lifeMin: 0.45,
        lifeMax: 0.95,
        gravity: -1.4,
        drag: 1.5,
        colors: [
          [1.0, 0.42, 0.12],
          [1.0, 0.68, 0.18],
          [0.96, 0.24, 0.1],
        ],
        emissive: 2.0,
        alpha: 0.92,
        fxMode: 1.0,
        scaleSpd: true,
      });
      // 18 rolling black oil smoke clouds
      emitRadial(18, 'smoke', {
        spdMin: 1.2,
        spdMax: 3.6,
        vyMin: 2.6,
        vyMax: 5.8,
        spread: 0.95,
        sizeMin: 0.65,
        sizeMax: 1.1,
        endMin: 2.2,
        endMax: 3.3,
        lifeMin: 1.5,
        lifeMax: 2.5,
        gravity: -0.9,
        drag: 1.2,
        colors: [
          [0.13, 0.14, 0.17],
          [0.2, 0.21, 0.25],
        ],
        emissive: 0.0,
        alpha: 0.86,
        fxMode: 2.0,
        scaleSpd: true,
      });
      // 20 rising embers
      emitRadial(20, 'ember', {
        spdMin: 1.5,
        spdMax: 6.2,
        vyMin: 3.5,
        vyMax: 8.2,
        spread: 0.75,
        sizeMin: 0.12,
        sizeMax: 0.22,
        endMin: 0.04,
        endMax: 0.09,
        lifeMin: 0.8,
        lifeMax: 1.6,
        gravity: 2.5,
        drag: 0.85,
        colors: [
          [1.0, 0.78, 0.28],
          [1.0, 0.48, 0.12],
        ],
        emissive: 2.2,
        alpha: 0.98,
        fxMode: 1.0,
      });
      // 14 burning debris chunks
      emitRadial(14, 'debris', {
        spdMin: 3.5,
        spdMax: 10.5,
        vyMin: 4.5,
        vyMax: 11.5,
        spread: 0.7,
        sizeMin: 0.16,
        sizeMax: 0.3,
        endMin: 0.12,
        endMax: 0.22,
        lifeMin: 0.9,
        lifeMax: 1.6,
        gravity: 18.0,
        drag: 0.3,
        bounce: 0.42,
        colors: [
          [0.96, 0.38, 0.12],
          [0.24, 0.22, 0.22],
          [0.78, 0.28, 0.12],
        ],
        emissive: 0.95,
        alpha: 0.96,
        fxMode: 0.0,
      });
    } else if (profile === 'crystal_vitrix') {
      // 22 glowing Viridian/Voltaic crystal shards
      emitRadial(22, 'shard', {
        spdMin: 3.5,
        spdMax: 11.5,
        vyMin: 4.0,
        vyMax: 11.0,
        spread: 0.85,
        sizeMin: 0.16,
        sizeMax: 0.3,
        endMin: 0.1,
        endMax: 0.2,
        lifeMin: 0.7,
        lifeMax: 1.4,
        gravity: 16.0,
        drag: 0.3,
        bounce: 0.45,
        colors: [PALETTE.vitrix.viridianCore, PALETTE.vitrix.voltaicCore, PALETTE.vitrix.voltaicMid],
        emissive: 2.0,
        alpha: 0.98,
        fxMode: 0.0,
        scaleSpd: true,
      });
      // 16 toxic green/cyan mist clouds
      emitRadial(16, 'smoke', {
        spdMin: 1.4,
        spdMax: 4.5,
        vyMin: 1.0,
        vyMax: 3.6,
        spread: 1.0,
        sizeMin: 0.55,
        sizeMax: 1.0,
        endMin: 1.9,
        endMax: 3.0,
        lifeMin: 1.1,
        lifeMax: 1.9,
        gravity: -0.5,
        drag: 1.4,
        colors: [PALETTE.vitrix.viridianMid, PALETTE.vitrix.voltaicMid],
        emissive: 0.85,
        alpha: 0.76,
        fxMode: 2.0,
        scaleSpd: true,
      });
      // 16 plasma sparks
      emitRadial(16, 'spark', {
        spdMin: 6.5,
        spdMax: 15.0,
        vyMin: 2.5,
        vyMax: 9.0,
        spread: 0.7,
        sizeMin: 0.1,
        sizeMax: 0.16,
        endMin: 0.04,
        endMax: 0.07,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: 8.0,
        drag: 0.9,
        bounce: 0.25,
        colors: [PALETTE.vitrix.voltaicCore, PALETTE.vitrix.viridianCore],
        emissive: 2.3,
        alpha: 0.98,
        fxMode: 0.0,
      });
    } else if (profile === 'emp_plasma') {
      // 26 electric cyan-violet sparks
      emitRadial(26, 'spark', {
        spdMin: 7.0,
        spdMax: 16.5,
        vyMin: 2.0,
        vyMax: 9.5,
        spread: 0.8,
        sizeMin: 0.09,
        sizeMax: 0.16,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.3,
        lifeMax: 0.65,
        gravity: 5.0,
        drag: 1.2,
        colors: [
          [0.25, 0.95, 1.0],
          [0.65, 0.45, 1.0],
          [0.8, 0.98, 1.0],
        ],
        emissive: 2.4,
        alpha: 0.98,
        fxMode: 0.0,
        scaleSpd: true,
      });
      // 10 plasma arcs
      emitRadial(10, 'arc', {
        spdMin: 5.0,
        spdMax: 12.0,
        vyMin: 1.0,
        vyMax: 5.5,
        spread: 0.65,
        sizeMin: 0.13,
        sizeMax: 0.22,
        endMin: 0.04,
        endMax: 0.08,
        lifeMin: 0.22,
        lifeMax: 0.48,
        gravity: 1.0,
        drag: 1.8,
        colors: [
          [0.78, 0.98, 1.0],
          [0.46, 0.72, 1.0],
        ],
        emissive: 2.5,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 8 shock wisps
      emitRadial(8, 'smoke', {
        spdMin: 2.0,
        spdMax: 5.5,
        vyMin: 0.6,
        vyMax: 2.4,
        spread: 0.7,
        sizeMin: 0.5,
        sizeMax: 0.9,
        endMin: 1.6,
        endMax: 2.5,
        lifeMin: 0.5,
        lifeMax: 1.0,
        gravity: -0.3,
        drag: 1.9,
        colors: [
          [0.22, 0.84, 1.0],
          [0.55, 0.42, 0.98],
        ],
        emissive: 1.4,
        alpha: 0.72,
        fxMode: 1.0,
      });
    } else if (profile === 'heavy_armor') {
      // 14 dark diesel smoke clouds
      emitRadial(14, 'smoke', {
        spdMin: 1.0,
        spdMax: 3.2,
        vyMin: 2.2,
        vyMax: 5.0,
        spread: 0.8,
        sizeMin: 0.55,
        sizeMax: 0.95,
        endMin: 1.9,
        endMax: 2.9,
        lifeMin: 1.3,
        lifeMax: 2.2,
        gravity: -0.75,
        drag: 1.2,
        colors: [
          [0.18, 0.2, 0.24],
          [0.26, 0.28, 0.32],
        ],
        emissive: 0.0,
        alpha: 0.84,
        fxMode: 2.0,
      });
      // 18 tumbling metallic hull/turret chunks
      emitRadial(18, 'debris', {
        spdMin: 3.2,
        spdMax: 10.0,
        vyMin: 4.5,
        vyMax: 11.0,
        spread: 0.65,
        sizeMin: 0.16,
        sizeMax: 0.3,
        endMin: 0.12,
        endMax: 0.24,
        lifeMin: 0.8,
        lifeMax: 1.6,
        gravity: 19.0,
        drag: 0.3,
        bounce: 0.4,
        colors: [
          [0.35, 0.4, 0.46],
          [0.24, 0.28, 0.34],
          [0.68, 0.34, 0.22],
        ],
        emissive: 0.1,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 22 white-orange sparks
      emitRadial(22, 'spark', {
        spdMin: 6.0,
        spdMax: 14.5,
        vyMin: 3.5,
        vyMax: 9.5,
        spread: 0.55,
        sizeMin: 0.09,
        sizeMax: 0.15,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.35,
        lifeMax: 0.75,
        gravity: 14.5,
        drag: 0.7,
        bounce: 0.35,
        colors: [
          [1.0, 0.92, 0.68],
          [1.0, 0.58, 0.2],
        ],
        emissive: 2.2,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 10 embers
      emitRadial(10, 'ember', {
        spdMin: 1.2,
        spdMax: 4.5,
        vyMin: 3.0,
        vyMax: 7.0,
        spread: 0.55,
        sizeMin: 0.11,
        sizeMax: 0.19,
        endMin: 0.04,
        endMax: 0.08,
        lifeMin: 0.7,
        lifeMax: 1.4,
        gravity: 2.8,
        drag: 0.9,
        colors: [
          [1.0, 0.7, 0.24],
          [1.0, 0.46, 0.14],
        ],
        emissive: 2.0,
        alpha: 0.95,
        fxMode: 1.0,
      });
    } else if (profile === 'cyber_droid') {
      // 14 electric blue-gold sparks
      emitRadial(14, 'spark', {
        spdMin: 4.5,
        spdMax: 11.0,
        vyMin: 2.5,
        vyMax: 7.5,
        spread: 0.35,
        sizeMin: 0.08,
        sizeMax: 0.14,
        endMin: 0.03,
        endMax: 0.05,
        lifeMin: 0.3,
        lifeMax: 0.6,
        gravity: 13.0,
        drag: 0.85,
        bounce: 0.3,
        colors: [
          [0.32, 0.88, 1.0],
          [1.0, 0.82, 0.28],
        ],
        emissive: 2.2,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 8 metal shards
      emitRadial(8, 'debris', {
        spdMin: 2.2,
        spdMax: 6.5,
        vyMin: 3.0,
        vyMax: 7.5,
        spread: 0.3,
        sizeMin: 0.11,
        sizeMax: 0.2,
        endMin: 0.08,
        endMax: 0.15,
        lifeMin: 0.6,
        lifeMax: 1.1,
        gravity: 18.0,
        drag: 0.35,
        bounce: 0.38,
        colors: [
          [0.38, 0.44, 0.52],
          [0.24, 0.29, 0.36],
        ],
        emissive: 0.0,
        alpha: 0.96,
        fxMode: 0.0,
      });
      // 6 oil smoke wisps
      emitRadial(6, 'smoke', {
        spdMin: 0.6,
        spdMax: 2.0,
        vyMin: 1.4,
        vyMax: 3.4,
        spread: 0.35,
        sizeMin: 0.32,
        sizeMax: 0.55,
        endMin: 1.0,
        endMax: 1.5,
        lifeMin: 0.8,
        lifeMax: 1.3,
        gravity: -0.6,
        drag: 1.3,
        colors: [[0.22, 0.25, 0.3]],
        emissive: 0.0,
        alpha: 0.72,
        fxMode: 2.0,
      });
      // + 8 green toxic puffs if fx.toxic
      if (fx.toxic) {
        emitRadial(8, 'smoke', {
          spdMin: 1.0,
          spdMax: 3.4,
          vyMin: 1.0,
          vyMax: 3.2,
          spread: 0.45,
          sizeMin: 0.42,
          sizeMax: 0.72,
          endMin: 1.4,
          endMax: 2.1,
          lifeMin: 1.0,
          lifeMax: 1.7,
          gravity: -0.45,
          drag: 1.35,
          colors: [PALETTE.vitrix.viridianMid, PALETTE.vitrix.viridianCore],
          emissive: 0.75,
          alpha: 0.78,
          fxMode: 2.0,
        });
      }
    } else if (profile === 'air_crash') {
      // 16 tumbling fuselage shards
      emitRadial(16, 'debris', {
        spdMin: 4.0,
        spdMax: 12.0,
        vyMin: 2.0,
        vyMax: 9.0,
        spread: 0.9,
        yOffMin: 0.8,
        yOffMax: 2.2,
        sizeMin: 0.16,
        sizeMax: 0.32,
        endMin: 0.12,
        endMax: 0.24,
        lifeMin: 0.9,
        lifeMax: 1.7,
        gravity: 17.0,
        drag: 0.28,
        bounce: 0.42,
        colors: [
          [0.42, 0.46, 0.54],
          [0.88, 0.42, 0.2],
          [0.22, 0.26, 0.32],
        ],
        emissive: 0.25,
        alpha: 0.98,
        fxMode: 0.0,
      });
      // 16 dark smoke plumes
      emitRadial(16, 'smoke', {
        spdMin: 1.4,
        spdMax: 4.5,
        vyMin: 1.6,
        vyMax: 4.8,
        spread: 1.0,
        yOffMin: 0.4,
        yOffMax: 1.8,
        sizeMin: 0.6,
        sizeMax: 1.05,
        endMin: 2.0,
        endMax: 3.0,
        lifeMin: 1.3,
        lifeMax: 2.3,
        gravity: -0.65,
        drag: 1.2,
        colors: [
          [0.18, 0.2, 0.24],
          [0.28, 0.24, 0.22],
        ],
        emissive: 0.0,
        alpha: 0.82,
        fxMode: 2.0,
      });
      // 16 sparks
      emitRadial(16, 'spark', {
        spdMin: 6.0,
        spdMax: 14.0,
        vyMin: 2.0,
        vyMax: 8.5,
        spread: 0.8,
        yOffMin: 0.6,
        yOffMax: 2.0,
        sizeMin: 0.09,
        sizeMax: 0.16,
        endMin: 0.03,
        endMax: 0.06,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: 12.0,
        drag: 0.7,
        bounce: 0.3,
        colors: [
          [1.0, 0.8, 0.36],
          [1.0, 0.48, 0.16],
        ],
        emissive: 2.1,
        alpha: 0.98,
        fxMode: 0.0,
      });
    } else if (profile === 'debris_puff') {
      // 6 small dust & spark chips (3 dust puffs + 3 chips/sparks)
      emitRadial(3, 'smoke', {
        spdMin: 0.8,
        spdMax: 2.6,
        vyMin: 0.8,
        vyMax: 2.4,
        spread: 0.25,
        sizeMin: 0.26,
        sizeMax: 0.45,
        endMin: 0.8,
        endMax: 1.25,
        lifeMin: 0.35,
        lifeMax: 0.7,
        gravity: -0.3,
        drag: 1.6,
        colors: [
          [0.66, 0.63, 0.58],
          [0.54, 0.52, 0.5],
        ],
        emissive: 0.0,
        alpha: 0.68,
        fxMode: 2.0,
      });
      emitRadial(3, 'spark', {
        spdMin: 3.5,
        spdMax: 8.0,
        vyMin: 2.0,
        vyMax: 5.5,
        spread: 0.2,
        sizeMin: 0.07,
        sizeMax: 0.12,
        endMin: 0.03,
        endMax: 0.05,
        lifeMin: 0.25,
        lifeMax: 0.5,
        gravity: 16.0,
        drag: 0.8,
        bounce: 0.35,
        colors: [
          [1.0, 0.82, 0.4],
          [0.55, 0.56, 0.6],
        ],
        emissive: 1.4,
        alpha: 0.92,
        fxMode: 0.0,
      });
    }
  }

  _ingestAndStepParticles(sim, camera, dt) {
    const effects = sim?.effects || sim?.fx || [];

    if (this._seenFxIds.size > 4096) {
      const liveIds = new Set();
      for (let i = 0; i < effects.length; i++) {
        if (effects[i]?.id !== undefined) liveIds.add(effects[i].id);
      }
      this._seenFxIds = liveIds;
    }

    for (let i = 0; i < effects.length; i++) {
      const fx = effects[i];
      if (!fx || fx.id === undefined || fx.id === null) continue;
      if (this._seenFxIds.has(fx.id)) continue;
      this._seenFxIds.add(fx.id);

      const vis = this._isWorldVisible(sim, fx.x ?? 0, fx.z ?? 0);
      if (!vis) continue;

      if (fx.shake > 0 && camera && typeof camera.addShake === 'function') {
        const dist = Math.hypot((fx.x ?? 0) - (camera.targetX ?? 0), (fx.z ?? 0) - (camera.targetZ ?? 0));
        const atten = clamp(1.25 - dist / 75.0, 0.25, 1.0);
        camera.addShake(fx.shake * atten);
      }

      const fxKind = fx.kind || fx.type;
      const profile =
        fx.blastProfile ||
        (fxKind === 'building_collapse' ? 'building_collapse' : fxKind === 'catalyst_beam' ? 'crystal_vitrix' : null);
      if (profile) {
        this._spawnBlastParticles(fx, profile);
      }
    }

    if (dt <= 0) return;

    // Gentle rising dark smoke wisps on fresh building ruins & unit wreckage (sim.time < smokeUntil)
    this._ruinSmokeAccum += dt;
    if (this._ruinSmokeAccum >= 0.3) {
      this._ruinSmokeAccum = 0;
      const simTime = sim?.time ?? 0;
      const bounds = this._ambientCullBounds;
      let emitted = 0;
      const emitWispFrom = (list, yOff, szBase, maxPerPass) => {
        if (!Array.isArray(list) || list.length === 0) return;
        for (let i = 0; i < list.length && emitted < maxPerPass; i++) {
          const item = list[i];
          if (!item || simTime >= (item.smokeUntil ?? 0)) continue;
          const wx = item.x ?? 0;
          const wz = item.z ?? 0;
          if (bounds && (wx < bounds.minX || wx > bounds.maxX || wz < bounds.minZ || wz > bounds.maxZ)) continue;
          if (!this._isWorldVisible(sim, wx, wz)) continue;
          if (this._randP() > 0.38) continue;
          const wy = (item.y !== undefined ? item.y : this.sampleTerrainHeight(wx, wz)) + yOff;
          const maxLife = this._randRange(1.5, 2.3);
          this._pushParticle({
            kind: 'smoke',
            x: wx + this._randRange(-0.35, 0.35),
            y: wy,
            z: wz + this._randRange(-0.35, 0.35),
            vx: this._randRange(-0.35, 0.35),
            vy: this._randRange(0.95, 1.75),
            vz: this._randRange(-0.35, 0.35),
            size: szBase * this._randRange(0.8, 1.2),
            endSize: szBase * this._randRange(2.4, 3.6),
            life: maxLife,
            maxLife,
            gravity: -0.25,
            drag: 0.75,
            bounce: 0.0,
            rot: 0,
            vrot: 0,
            r: 0.2,
            g: 0.22,
            b: 0.26,
            emissive: 0.0,
            alpha: 0.56,
            fxMode: 2.0,
          });
          emitted++;
        }
      };
      emitWispFrom(sim?.rubblePiles, 0.42, 0.34, 4);
      emitWispFrom(sim?.wreckage, 0.26, 0.24, 6);
    }

    if (this._particles.length === 0) return;

    const list = this._particles;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        list[i] = list[list.length - 1];
        list.pop();
        continue;
      }

      p.vy -= p.gravity * dt;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.vrot * dt;

      if (p.bounce > 0) {
        const gy = this.sampleTerrainHeight(p.x, p.z) + 0.06;
        if (p.y < gy) {
          p.y = gy;
          if (p.vy < -0.5) {
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.72;
            p.vz *= 0.72;
            p.vrot *= 0.65;
          } else {
            p.vy = 0;
            p.vx *= 0.55;
            p.vz *= 0.55;
            p.vrot *= 0.3;
          }
        }
      }
    }
    if (this._particleCursor >= list.length) {
      this._particleCursor = 0;
    }
  }

  _renderPooledParticles(sim, camera) {
    const list = this._particles;
    if (list.length === 0) return;

    const v = camera.view;
    const rx = v[0],
      ry = v[4],
      rz = v[8];
    const ux = v[1],
      uy = v[5],
      uz = v[9];
    const fxCam = -v[2],
      fyCam = -v[6],
      fzCam = -v[10];
    const bounds = this._ambientCullBounds;
    const cMinX = bounds ? bounds.minX : -1e9;
    const cMaxX = bounds ? bounds.maxX : 1e9;
    const cMinZ = bounds ? bounds.minZ : -1e9;
    const cMaxZ = bounds ? bounds.maxZ : 1e9;

    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.x < cMinX || p.x > cMaxX || p.z < cMinZ || p.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, p.x, p.z)) continue;

      const prog = clamp(1.0 - p.life / Math.max(0.001, p.maxLife), 0, 1);
      const fade =
        p.kind === 'smoke' || p.kind === 'fire'
          ? clamp((1.0 - prog) * Math.min(1.0, prog * 5.0 + 0.35), 0, 1)
          : clamp(1.0 - prog * prog, 0, 1);
      const alpha = clamp(p.alpha * fade, 0, 1);
      if (alpha < 0.02) continue;

      const sz = lerp(p.size, p.endSize, prog);
      const col = [p.r, p.g, p.b];

      if (p.kind === 'spark' || p.kind === 'arc') {
        const spd = Math.hypot(p.vx, p.vy, p.vz);
        const dirX = spd > 0.05 ? p.vx / spd : 0;
        const dirY = spd > 0.05 ? p.vy / spd : 1;
        const dirZ = spd > 0.05 ? p.vz / spd : 0;
        const streakLen = clamp(spd * (p.kind === 'arc' ? 0.14 : 0.095), sz * 2.2, 2.2);

        // Side vector perpendicular to velocity and camera view direction
        let sx = dirY * fzCam - dirZ * fyCam;
        let sy = dirZ * fxCam - dirX * fzCam;
        let szVec = dirX * fyCam - dirY * fxCam;
        const sLen = Math.hypot(sx, sy, szVec);
        if (sLen > 0.001) {
          sx = (sx / sLen) * sz;
          sy = (sy / sLen) * sz;
          szVec = (szVec / sLen) * sz;
        } else {
          sx = rx * sz;
          sy = ry * sz;
          szVec = rz * sz;
        }

        const tx = p.x - dirX * streakLen;
        const ty = p.y - dirY * streakLen;
        const tz = p.z - dirZ * streakLen;

        this._pushFxQuad(
          [tx - sx, ty - sy, tz - szVec],
          [tx + sx, ty + sy, tz + szVec],
          [p.x + sx, p.y + sy, p.z + szVec],
          [p.x - sx, p.y - sy, p.z - szVec],
          col,
          p.emissive,
          alpha,
          0.0,
          0
        );
      } else if (p.kind === 'debris' || p.kind === 'shard') {
        const c = Math.cos(p.rot);
        const s = Math.sin(p.rot);
        const hw = sz;
        const hh = sz * (p.kind === 'shard' ? 1.75 : 0.78);
        const ax = (rx * c + ux * s) * hw;
        const ay = (ry * c + uy * s) * hw;
        const az = (rz * c + uz * s) * hw;
        const bx = (-rx * s + ux * c) * hh;
        const by = (-ry * s + uy * c) * hh;
        const bz = (-rz * s + uz * c) * hh;

        this._pushFxQuad(
          [p.x - ax - bx, p.y - ay - by, p.z - az - bz],
          [p.x + ax - bx, p.y + ay - by, p.z + az - bz],
          [p.x + ax + bx, p.y + ay + by, p.z + az + bz],
          [p.x - ax + bx, p.y - ay + by, p.z - az + bz],
          col,
          p.emissive,
          alpha,
          0.0,
          0
        );
      } else {
        this._pushBillboardQuad(p.x, p.y, p.z, sz, sz, camera, col, p.emissive, alpha, p.fxMode);
      }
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
      const bx = b.x ?? (b.tx + (b.w ?? def.w) * 0.5) * TILE_SIZE;
      const bz = b.z ?? (b.tz + (b.h ?? def.h) * 0.5) * TILE_SIZE;
      const by = b.y ?? this.sampleTerrainHeight(bx, bz);
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const bCol =
        b.team === localTeam
          ? PALETTE.fx.selectGreen
          : this._isFriendlyTeam(sim, b.team)
            ? PALETTE.fx.harvestCyan
            : PALETTE.fx.attackRed;
      this._pushSelectionBrackets(bx, by, bz, bw, bd, bCol, 0.96);

      // Rally line for Droid Assembly / War Foundry
      if (b.rallyX !== undefined && b.rallyZ !== undefined) {
        const ry = this.sampleTerrainHeight(b.rallyX, b.rallyZ) + 0.1;
        const segments = 10;
        for (let s = 0; s < segments; s += 2) {
          const t0 = s / segments;
          const t1 = (s + 1) / segments;
          this._pushGroundLine(
            lerp(bx, b.rallyX, t0),
            lerp(by + 0.2, ry, t0),
            lerp(bz, b.rallyZ, t0),
            lerp(bx, b.rallyX, t1),
            lerp(by + 0.2, ry, t1),
            lerp(bz, b.rallyZ, t1),
            0.07,
            PALETTE.fx.harvestCyan,
            0.9,
            0.85,
            1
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
          1
        );
      }
    }

    const fxBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);
    const fxMinX = fxBounds.minX;
    const fxMaxX = fxBounds.maxX;
    const fxMinZ = fxBounds.minZ;
    const fxMaxZ = fxBounds.maxZ;

    const units = sim?.units || [];
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || (u.hp !== undefined && u.hp <= 0)) continue;
      const ux = lerp(u.prevX ?? u.x, u.x, alpha);
      const uz = lerp(u.prevZ ?? u.z, u.z, alpha);
      const isSelected = Boolean(u.selected || (selectedSet && selectedSet.has(u.id)));
      if (!isSelected && (ux < fxMinX || ux > fxMaxX || uz < fxMinZ || uz > fxMaxZ)) continue;
      const isFriendly = this._isFriendlyTeam(sim, u.team);
      const visible = isFriendly || this._isWorldVisible(sim, ux, uz);
      if (!visible) continue;

      const groundY = this.sampleTerrainHeight(ux, uz);
      const isFlying = Boolean(u.flying || UNITS[u.type]?.flying);
      const uy = isFlying ? groundY : (u.y ?? groundY);
      const rad = (u.radius ?? UNITS[u.type]?.radius ?? 0.65) * getUnitVisualScale(u.type) + 0.2;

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
          0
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
          0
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
          0
        );
      }

      // EMP disruption arcs around stunned units
      if ((u.empTimer || 0) > 0 && visible) {
        const er = rad * 0.95;
        const ay = uy + (isFlying ? 0.6 : 0.9);
        const ang = time * 14 + i * 1.7;
        this._pushGroundLine(
          ux + Math.cos(ang) * er * 0.4,
          ay + 0.3,
          uz + Math.sin(ang) * er * 0.4,
          ux - Math.cos(ang) * er * 0.5,
          ay - 0.1,
          uz - Math.sin(ang) * er * 0.5,
          0.06,
          PALETTE.vitrix.voltaicCore,
          1.9,
          0.9,
          0
        );
      }

      if (isSelected) {
        const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
        const col =
          u.team === localTeam
            ? u.type === 'harvester'
              ? PALETTE.fx.harvestCyan
              : PALETTE.fx.selectGreen
            : isFriendly
              ? PALETTE.fx.harvestCyan
              : PALETTE.fx.attackRed;
        this._pushSelectionBrackets(ux, uy, uz, rad, rad, col, 0.95);
        if (u.team === localTeam && u.waypoints?.length) {
          this._pushDashedGroundPath(ux, uz, u.waypoints, PALETTE.fx.harvestCyan, false);
        }
        if (u.team === localTeam && u.patrolPoints?.length) {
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
          0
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
      const bulldozeCol = [1.0, 0.78, 0.24];
      const badCol = PALETTE.fx.attackRed;

      if (Array.isArray(placement.lineTiles) && placement.lineTiles.length > 0) {
        for (let lt = 0; lt < placement.lineTiles.length; lt++) {
          const item = placement.lineTiles[lt];
          const x0 = item.tx * TILE_SIZE + 0.06;
          const x1 = (item.tx + 1) * TILE_SIZE - 0.06;
          const z0 = item.tz * TILE_SIZE + 0.06;
          const z1 = (item.tz + 1) * TILE_SIZE - 0.06;
          const y = this.sampleTerrainHeight((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.14;
          const col = !item.valid ? badCol : item.willBulldoze ? bulldozeCol : validCol;
          this._pushFxQuad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col, 0.9, 0.9, 4.0, 1);
        }
      } else {
        for (let dz = 0; dz < ph; dz++) {
          for (let dx = 0; dx < pw; dx++) {
            const tx = placement.tx + dx;
            const tz = placement.tz + dz;
            const x0 = tx * TILE_SIZE + 0.06;
            const x1 = (tx + 1) * TILE_SIZE - 0.06;
            const z0 = tz * TILE_SIZE + 0.06;
            const z1 = (tz + 1) * TILE_SIZE - 0.06;
            const y = this.sampleTerrainHeight((x0 + x1) * 0.5, (z0 + z1) * 0.5) + 0.12;
            const tileValid = placement.tileMask ? Boolean(placement.tileMask[dz * pw + dx]) : Boolean(placement.valid);
            const col = !tileValid ? badCol : placement.willBulldoze ? bulldozeCol : validCol;
            this._pushFxQuad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col, 0.85, 0.88, 4.0, 1);
          }
        }
        const fpX0 = placement.tx * TILE_SIZE + 0.04;
        const fpX1 = (placement.tx + pw) * TILE_SIZE - 0.04;
        const fpZ0 = placement.tz * TILE_SIZE + 0.04;
        const fpZ1 = (placement.tz + ph) * TILE_SIZE - 0.04;
        const fpY00 = this.sampleTerrainHeight(fpX0, fpZ0) + 0.16;
        const fpY10 = this.sampleTerrainHeight(fpX1, fpZ0) + 0.16;
        const fpY11 = this.sampleTerrainHeight(fpX1, fpZ1) + 0.16;
        const fpY01 = this.sampleTerrainHeight(fpX0, fpZ1) + 0.16;
        const fpCol = !placement.valid ? badCol : placement.willBulldoze ? bulldozeCol : validCol;
        this._pushGroundLine(fpX0, fpY00, fpZ0, fpX1, fpY10, fpZ0, 0.09, fpCol, 1.15, 0.92, 1);
        this._pushGroundLine(fpX1, fpY10, fpZ0, fpX1, fpY11, fpZ1, 0.09, fpCol, 1.15, 0.92, 1);
        this._pushGroundLine(fpX1, fpY11, fpZ1, fpX0, fpY01, fpZ1, 0.09, fpCol, 1.15, 0.92, 1);
        this._pushGroundLine(fpX0, fpY01, fpZ1, fpX0, fpY00, fpZ0, 0.09, fpCol, 1.15, 0.92, 1);

        // Draw reserved South Unit Exit / Harvester Dock keep-clear apron for ghost and nearby structures
        const apronCol = [1.0, 0.72, 0.16];
        const pushApronBox = (atx, atz, apw) => {
          if (atz < 0 || atz >= MAP_SIZE) return;
          const ax0 = atx * TILE_SIZE + 0.08;
          const ax1 = (atx + apw) * TILE_SIZE - 0.08;
          const az0 = atz * TILE_SIZE + 0.08;
          const az1 = (atz + 1) * TILE_SIZE - 0.08;
          const y00 = this.sampleTerrainHeight(ax0, az0) + 0.15;
          const y10 = this.sampleTerrainHeight(ax1, az0) + 0.15;
          const y11 = this.sampleTerrainHeight(ax1, az1) + 0.15;
          const y01 = this.sampleTerrainHeight(ax0, az1) + 0.15;
          this._pushGroundLine(ax0, y00, az0, ax1, y10, az0, 0.06, apronCol, 1.0, 0.72, 1);
          this._pushGroundLine(ax1, y10, az0, ax1, y11, az1, 0.06, apronCol, 1.0, 0.72, 1);
          this._pushGroundLine(ax1, y11, az1, ax0, y01, az1, 0.06, apronCol, 1.0, 0.72, 1);
          this._pushGroundLine(ax0, y01, az1, ax0, y00, az0, 0.06, apronCol, 1.0, 0.72, 1);
          for (let dx = 1; dx < apw; dx++) {
            const mx = (atx + dx) * TILE_SIZE;
            const ym0 = this.sampleTerrainHeight(mx, az0) + 0.14;
            const ym1 = this.sampleTerrainHeight(mx, az1) + 0.14;
            this._pushGroundLine(mx, ym0, az0, mx, ym1, az1, 0.04, apronCol, 0.85, 0.48, 1);
          }
        };

        if (sim?.hasExitApron?.(placement.type)) {
          pushApronBox(placement.tx, placement.tz + ph, pw);
        }
        const gcx = placement.tx + pw * 0.5;
        const gcz = placement.tz + ph * 0.5;
        for (let bi = 0; bi < buildings.length; bi++) {
          const b = buildings[bi];
          if (!b || b.hp <= 0 || !sim?.hasExitApron?.(b.type)) continue;
          const bw = b.w ?? BUILDINGS[b.type]?.w ?? 2;
          const bh = b.h ?? BUILDINGS[b.type]?.h ?? 2;
          if (Math.hypot(b.tx + bw * 0.5 - gcx, b.tz + bh * 0.5 - gcz) <= 24) {
            pushApronBox(b.tx, b.tz + bh, bw);
          }
        }
      }

      // Ghost Expansion Preview Ring showing how much NEW territory this structure will add
      const infRadTiles = def.influenceRadius || 0;
      if (infRadTiles > 0) {
        const cx = (placement.tx + pw * 0.5) * TILE_SIZE;
        const cz = (placement.tz + ph * 0.5) * TILE_SIZE;
        const r = infRadTiles * TILE_SIZE;
        const ringCol = placement.valid ? PALETTE.fx.harvestCyan : PALETTE.fx.attackRed;
        const ringAlpha = placement.valid ? 0.72 : 0.42;
        const segs = 36;
        const spinOff = time * 0.22;
        for (let s = 0; s < segs; s++) {
          const a0 = (s / segs) * Math.PI * 2 + spinOff;
          const a1 = ((s + 0.58) / segs) * Math.PI * 2 + spinOff;
          const x0 = cx + Math.cos(a0) * r;
          const z0 = cz + Math.sin(a0) * r;
          const x1 = cx + Math.cos(a1) * r;
          const z1 = cz + Math.sin(a1) * r;
          const y0 = this.sampleTerrainHeight(x0, z0) + 0.16;
          const y1 = this.sampleTerrainHeight(x1, z1) + 0.16;
          this._pushGroundLine(x0, y0, z0, x1, y1, z1, 0.11, ringCol, 1.35, ringAlpha, 1);
        }
      }
    }

    // 2b. Per-Faction On-Ground Building Construction Animation (scaffolding lasers + rising scan plane + sparks)
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0)) continue;
      const buildProg = b.buildProgress ?? (b.built === false ? 0.5 : 1.0);
      if (buildProg >= 1.0) continue;

      const def = BUILDINGS[b.type] || { w: 2, h: 2 };
      const bwTiles = b.w ?? def.w;
      const bhTiles = b.h ?? def.h;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - bwTiles * 0.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - bhTiles * 0.5);
      const wx = b.x ?? (btx + bwTiles * 0.5) * TILE_SIZE;
      const wz = b.z ?? (btz + bhTiles * 0.5) * TILE_SIZE;
      const padMargin = Math.max(bwTiles, bhTiles) * TILE_SIZE + 4.0;
      if (wx + padMargin < fxMinX || wx - padMargin > fxMaxX || wz + padMargin < fxMinZ || wz - padMargin > fxMaxZ)
        continue;
      if (!this._isFriendlyTeam(sim, b.team) && !this._isBuildingExplored(sim, btx, btz, bwTiles, bhTiles)) continue;

      const teamFaction = b.faction || sim?.teams?.[b.team]?.faction || 'ironbloom';
      const fPal = this._getFactionFxPalette(teamFaction);
      const groundY = b.y ?? this.sampleTerrainHeight(wx, wz);
      const hw = bwTiles * TILE_SIZE * 0.5 + 0.18;
      const hh = bhTiles * TILE_SIZE * 0.5 + 0.18;
      const estHeight = Math.max(
        2.6,
        Math.min(
          6.2,
          Math.max(bwTiles, bhTiles) * 1.12 +
            (b.type === 'superweapon' || b.type === 'obelisk' || b.type === 'radar' || b.type === 'tech' ? 1.8 : 0.7)
        )
      );
      const pulse = 0.72 + 0.28 * Math.sin(time * 8.5 + i * 1.7);
      const padY = groundY + 0.1;
      const topY = groundY + estHeight;
      const scanY = groundY + 0.14 + buildProg * estHeight;

      const c0 = [wx - hw, padY, wz - hh];
      const c1 = [wx + hw, padY, wz - hh];
      const c2 = [wx + hw, padY, wz + hh];
      const c3 = [wx - hw, padY, wz + hh];

      // Glowing foundation perimeter pad + crisp outer border lines
      this._pushFxQuad(c0, c1, c2, c3, fPal.primary, 1.15, 0.22 * pulse, 4.0, 1);
      this._pushGroundLine(c0[0], padY, c0[2], c1[0], padY, c1[2], 0.1, fPal.primary, 1.5, 0.85, 1);
      this._pushGroundLine(c1[0], padY, c1[2], c2[0], padY, c2[2], 0.1, fPal.primary, 1.5, 0.85, 1);
      this._pushGroundLine(c2[0], padY, c2[2], c3[0], padY, c3[2], 0.1, fPal.primary, 1.5, 0.85, 1);
      this._pushGroundLine(c3[0], padY, c3[2], c0[0], padY, c0[2], 0.1, fPal.primary, 1.5, 0.85, 1);

      // 4 vertical holographic laser-scaffolding corner beams + top gantry frame
      const corners = [
        [wx - hw, wz - hh],
        [wx + hw, wz - hh],
        [wx + hw, wz + hh],
        [wx - hw, wz + hh],
      ];
      for (let c = 0; c < 4; c++) {
        const [cx, cz] = corners[c];
        this._pushVerticalColumn(cx, padY, cz, estHeight, 0.12, camera, fPal.primary, 1.85, 0.78);
        this._pushBillboardQuad(cx, padY + 0.08, cz, 0.34, 0.34, camera, fPal.core, 2.0, 0.9, 1.0);
        this._pushBillboardQuad(cx, scanY, cz, 0.38 * pulse, 0.38 * pulse, camera, fPal.core, 2.2, 0.95, 1.0);
      }
      // Subtle top gantry frame
      this._pushGroundLine(wx - hw, topY, wz - hh, wx + hw, topY, wz - hh, 0.06, fPal.primary, 1.3, 0.42, 0);
      this._pushGroundLine(wx + hw, topY, wz - hh, wx + hw, topY, wz + hh, 0.06, fPal.primary, 1.3, 0.42, 0);
      this._pushGroundLine(wx + hw, topY, wz + hh, wx - hw, topY, wz + hh, 0.06, fPal.primary, 1.3, 0.42, 0);
      this._pushGroundLine(wx - hw, topY, wz + hh, wx - hw, topY, wz - hh, 0.06, fPal.primary, 1.3, 0.42, 0);

      // Horizontal rising construction laser-weld / nano-print scan plane
      this._pushFxQuad(
        [wx - hw, scanY, wz - hh],
        [wx + hw, scanY, wz - hh],
        [wx + hw, scanY, wz + hh],
        [wx - hw, scanY, wz + hh],
        fPal.core,
        1.55,
        0.22 + 0.1 * pulse,
        0.0,
        0
      );
      this._pushGroundLine(wx - hw, scanY, wz - hh, wx + hw, scanY, wz - hh, 0.09, fPal.core, 2.1, 0.96, 0);
      this._pushGroundLine(wx + hw, scanY, wz - hh, wx + hw, scanY, wz + hh, 0.09, fPal.core, 2.1, 0.96, 0);
      this._pushGroundLine(wx + hw, scanY, wz + hh, wx - hw, scanY, wz + hh, 0.09, fPal.core, 2.1, 0.96, 0);
      this._pushGroundLine(wx - hw, scanY, wz + hh, wx - hw, scanY, wz - hh, 0.09, fPal.core, 2.1, 0.96, 0);

      // Dual sweeping laser welder / nano-printer beams traveling across the rising scan plane
      const sweepU = Math.sin(time * 3.1 + i * 2.3) * (hw * 0.85);
      const sweepV = Math.cos(time * 2.7 + i * 1.9) * (hh * 0.85);
      this._pushGroundLine(
        wx + sweepU,
        scanY + 0.03,
        wz - hh,
        wx + sweepU,
        scanY + 0.03,
        wz + hh,
        0.08,
        fPal.core,
        2.3,
        0.92,
        0
      );
      this._pushGroundLine(
        wx - hw,
        scanY + 0.03,
        wz + sweepV,
        wx + hw,
        scanY + 0.03,
        wz + sweepV,
        0.08,
        fPal.primary,
        2.0,
        0.86,
        0
      );

      // Faction-themed active weld / voxel / bio-tendril sparks at the beam intersection & perimeter
      const ix = wx + sweepU;
      const iz = wz + sweepV;
      this._pushBillboardQuad(ix, scanY + 0.08, iz, 0.56 * pulse, 0.56 * pulse, camera, fPal.core, 2.4, 0.96, 1.0);
      for (let sp = 0; sp < 5; sp++) {
        const ang = time * (9.5 + sp * 2.1) + sp * 1.25 + i;
        const dist = 0.25 + ((sp * 0.31 + time * 1.4) % 0.95);
        const sx = ix + Math.cos(ang) * dist;
        const sz = iz + Math.sin(ang) * dist;
        const sy =
          teamFaction === 'ironbloom'
            ? scanY + 0.28 - dist * 0.55
            : teamFaction === 'glassbone'
              ? scanY + 0.08 + dist * 0.55
              : scanY + Math.sin(ang * 1.6) * 0.35;
        const spCol = sp % 2 === 0 ? fPal.core : fPal.primary;
        this._pushBillboardQuad(sx, Math.max(padY, sy), sz, 0.2, 0.2, camera, spCol, 2.2, 0.9, 1.0);
      }

      // Throttled live physics sparks emitted into particle pool
      if (this._randP() < 0.32) {
        const ang = this._randP() * Math.PI * 2;
        const spd = 1.6 + this._randP() * 2.8;
        const vy =
          teamFaction === 'ironbloom'
            ? 2.2 + this._randP() * 2.4
            : teamFaction === 'glassbone'
              ? 1.5 + this._randP() * 2.2
              : 1.0 + this._randP() * 1.8;
        const gravity = teamFaction === 'ironbloom' ? 9.5 : teamFaction === 'glassbone' ? -0.6 : 1.8;
        const pCol = this._randP() > 0.45 ? fPal.core : fPal.primary;
        const maxLife = 0.34 + this._randP() * 0.28;
        const sz = teamFaction === 'glassbone' ? 0.19 : 0.15;
        this._pushParticle({
          kind: 'spark',
          x: ix,
          y: scanY + 0.08,
          z: iz,
          vx: Math.cos(ang) * spd,
          vy,
          vz: Math.sin(ang) * spd,
          size: sz,
          endSize: sz * 0.35,
          life: maxLife,
          maxLife,
          gravity,
          drag: 1.4,
          bounce: 0.25,
          rot: this._randP() * Math.PI * 2,
          vrot: 6.0,
          r: pCol[0],
          g: pCol[1],
          b: pCol[2],
          emissive: 2.2,
          alpha: 0.95,
          fxMode: 1.0,
        });
      }
    }

    // 2c. Live Returning Drone Swarms (sim.activeSwarms — outbound stream, attacking swirl, returning stream)
    const activeSwarms = sim?.activeSwarms || [];
    if (activeSwarms.length > 0) {
      for (let i = 0; i < activeSwarms.length; i++) {
        const sw = activeSwarms[i];
        if (!sw || (sw.count ?? 0) <= 0) continue;
        const swx = lerp(sw.prevX ?? sw.x ?? 0, sw.x ?? 0, alpha);
        const swz = lerp(sw.prevZ ?? sw.z ?? 0, sw.z ?? 0, alpha);
        const fallbackY = this.sampleTerrainHeight(swx, swz) + 1.4;
        const swy = lerp(sw.prevY ?? sw.y ?? fallbackY, sw.y ?? fallbackY, alpha);
        if (swx + 6 < fxMinX || swx - 6 > fxMaxX || swz + 6 < fxMinZ || swz - 6 > fxMaxZ) continue;
        if (!this._isFriendlyTeam(sim, sw.team) && !this._isWorldVisible(sim, swx, swz)) continue;

        const swFaction = sw.faction || sim?.teams?.[sw.team]?.faction || 'ironbloom';
        const fPal = this._getFactionFxPalette(swFaction);
        const phase = sw.phase || 'outbound';

        // Resolve heading vector for outbound / returning streams
        let dirX = 0,
          dirY = 0,
          dirZ = 1;
        let launcherPos = null;
        if (phase === 'returning') {
          const list = sw.launcherIsBuilding ? buildings : units;
          for (let j = 0; j < list.length; j++) {
            const e = list[j];
            if (e && e.id === sw.launcherId && !e.dead && (e.hp === undefined || e.hp > 0)) {
              launcherPos = [e.x ?? 0, (e.y ?? this.sampleTerrainHeight(e.x ?? 0, e.z ?? 0)) + 1.3, e.z ?? 0];
              break;
            }
          }
          if (launcherPos) {
            const dx = launcherPos[0] - swx;
            const dy = launcherPos[1] - swy;
            const dz = launcherPos[2] - swz;
            const dLen = Math.hypot(dx, dy, dz) || 1;
            dirX = dx / dLen;
            dirY = dy / dLen;
            dirZ = dz / dLen;
            // Subtle docking pulse on parent carrier/hive as surviving drones return home
            if (dLen < 4.5) {
              const dockFade = clamp(1.0 - dLen / 4.5, 0.15, 0.9);
              const rr = 0.7 + 0.4 * Math.sin(time * 12.0 + i);
              this._pushFxQuad(
                [launcherPos[0] - rr, launcherPos[1] - 0.5, launcherPos[2] - rr],
                [launcherPos[0] + rr, launcherPos[1] - 0.5, launcherPos[2] - rr],
                [launcherPos[0] + rr, launcherPos[1] - 0.5, launcherPos[2] + rr],
                [launcherPos[0] - rr, launcherPos[1] - 0.5, launcherPos[2] + rr],
                fPal.core,
                1.7,
                dockFade * 0.65,
                3.0,
                1
              );
            }
          }
        } else {
          const dx = (sw.targetX ?? swx) - swx;
          const dz = (sw.targetZ ?? swz) - swz;
          const dLen = Math.hypot(dx, dz) || 1;
          dirX = dx / dLen;
          dirY = 0;
          dirZ = dz / dLen;
        }

        // Right-hand perpendicular vector for formation spread
        const perpX = -dirZ;
        const perpZ = dirX;
        const droneVisCount = Math.min(36, Math.max(1, Math.round(sw.count)));
        const densityFrac = clamp(sw.count / Math.max(1, sw.maxCount || 24), 0.25, 1.0);

        // Subtle dark swarm cloud halo
        const haloR = (phase === 'attacking' ? 1.35 : 0.95) * (0.65 + 0.45 * densityFrac);
        this._pushBillboardQuad(swx, swy, swz, haloR, haloR, camera, PALETTE.ink, 0.0, 0.24 * densityFrac, 2.0);

        for (let k = 0; k < droneVisCount; k++) {
          const seed = (sw.id || i) * 13.7 + k * 2.39996;
          let ox, oy, oz;
          let trailDx, trailDy, trailDz;

          if (phase === 'attacking') {
            const ang = time * (16.5 + (k % 4) * 2.6) + seed;
            const orbitR = 0.42 + ((k * 0.37) % 1.15);
            ox = swx + Math.cos(ang) * orbitR;
            oy = swy + Math.sin(ang * 1.45 + k) * 0.55;
            oz = swz + Math.sin(ang * 1.12 + k * 0.6) * orbitR;
            // Tangent velocity streak while darting around target
            trailDx = -Math.sin(ang) * 0.42;
            trailDy = Math.cos(ang * 1.45 + k) * 0.16;
            trailDz = Math.cos(ang * 1.12 + k * 0.6) * 0.42;
          } else {
            const along = (k / Math.max(1, droneVisCount - 1) - 0.5) * 1.9;
            const ang = time * (11.0 + (k % 3) * 2.0) + seed;
            const lateral = Math.cos(ang) * (0.28 + (k % 5) * 0.16);
            const vert = Math.sin(ang * 1.3 + k) * (0.24 + (k % 3) * 0.12);
            ox = swx + dirX * along + perpX * lateral;
            oy = swy + dirY * along + vert;
            oz = swz + dirZ * along + perpZ * lateral;
            const trailLen = phase === 'returning' ? 0.52 : 0.46;
            trailDx = dirX * trailLen;
            trailDy = dirY * trailLen;
            trailDz = dirZ * trailLen;
          }

          const trailCol = phase === 'returning' ? fPal.core : fPal.trail;
          const glintCol = k % 3 === 0 ? fPal.core : fPal.primary;
          this._pushGroundLine(
            ox - trailDx,
            oy - trailDy,
            oz - trailDz,
            ox,
            oy,
            oz,
            0.034,
            trailCol,
            1.65,
            phase === 'returning' ? 0.78 : 0.88,
            0
          );
          this._pushBillboardQuad(ox, oy, oz, 0.135, 0.135, camera, PALETTE.ink, 0.0, 0.94, 5.0);
          this._pushBillboardQuad(ox, oy + 0.02, oz, 0.095, 0.095, camera, glintCol, 2.0, 0.94, 1.0);

          // Micro-spark flash pops during attacking attrition
          if (phase === 'attacking' && k % 5 === 0 && Math.sin(time * 28.0 + seed) > 0.78) {
            this._pushBillboardQuad(ox, oy, oz, 0.34, 0.34, camera, PALETTE.fx.explosionCore, 2.4, 0.95, 1.0);
          }
        }
      }
    }

    // 2d. Autonomous Base Repair Depot Drones & Self-Repair Micro-Drones
    const repairDrones = sim?.repairDrones || [];
    for (let i = 0; i < repairDrones.length; i++) {
      const dr = repairDrones[i];
      if (!dr || dr.hp <= 0) continue;
      const dx = lerp(dr.prevX ?? dr.x ?? 0, dr.x ?? 0, alpha);
      const dz = lerp(dr.prevZ ?? dr.z ?? 0, dr.z ?? 0, alpha);
      const fallbackY = this.sampleTerrainHeight(dx, dz) + (dr.hoverHeight || 2.4);
      const dy = lerp(dr.prevY ?? dr.y ?? fallbackY, dr.y ?? fallbackY, alpha);
      if (dx + 6 < fxMinX || dx - 6 > fxMaxX || dz + 6 < fxMinZ || dz - 6 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, dr.team) && !this._isWorldVisible(sim, dx, dz)) continue;

      const fName = sim?.teams?.[dr.team]?.faction || 'ironbloom';
      const fPal = this._getFactionFxPalette(fName);
      const yaw = dr.yaw || 0;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const rightX = fwdZ;
      const rightZ = -fwdX;

      if (dr.phase !== 'repairing') {
        this._pushGroundLine(
          dx - fwdX * 0.65,
          dy,
          dz - fwdZ * 0.65,
          dx,
          dy,
          dz,
          0.05,
          PALETTE.fx.selectGreen,
          1.5,
          0.72,
          0
        );
      }

      // Ink chassis + glowing repair core + twin rotor pods
      this._pushBillboardQuad(dx, dy, dz, 0.38, 0.38, camera, PALETTE.ink, 0.0, 0.96, 5.0);
      this._pushBillboardQuad(
        dx,
        dy + 0.04,
        dz,
        0.24,
        0.24,
        camera,
        fPal.core || PALETTE.fx.selectGreen,
        1.9,
        0.95,
        1.0
      );
      const podOff = 0.24;
      const rotSpin = Math.sin(time * 26.0 + i * 1.7) * 0.06;
      this._pushBillboardQuad(
        dx + rightX * podOff,
        dy + 0.06 + rotSpin,
        dz + rightZ * podOff,
        0.16,
        0.16,
        camera,
        PALETTE.ink,
        0.0,
        0.92,
        5.0
      );
      this._pushBillboardQuad(
        dx - rightX * podOff,
        dy + 0.06 - rotSpin,
        dz - rightZ * podOff,
        0.16,
        0.16,
        camera,
        PALETTE.ink,
        0.0,
        0.92,
        5.0
      );
      this._pushBillboardQuad(
        dx + rightX * podOff,
        dy + 0.08 + rotSpin,
        dz + rightZ * podOff,
        0.1,
        0.1,
        camera,
        PALETTE.fx.selectGreen,
        1.7,
        0.92,
        1.0
      );
      this._pushBillboardQuad(
        dx - rightX * podOff,
        dy + 0.08 - rotSpin,
        dz - rightZ * podOff,
        0.1,
        0.1,
        camera,
        PALETTE.fx.gold,
        1.7,
        0.92,
        1.0
      );

      // Active emerald/gold plasma welding arc when repairing
      if (dr.beamActive && dr.beamX !== undefined && dr.beamZ !== undefined) {
        const bx = dr.beamX;
        const by = dr.beamY ?? this.sampleTerrainHeight(bx, dr.beamZ) + 0.8;
        const bz = dr.beamZ;
        this._pushGroundLine(dx, dy - 0.04, dz, bx, by, bz, 0.085, PALETTE.fx.selectGreen, 1.9, 0.9, 0);
        this._pushGroundLine(dx, dy - 0.04, dz, bx, by, bz, 0.036, PALETTE.fx.gold, 2.3, 0.98, 0);
        const pulse = 0.3 + 0.12 * Math.sin(time * 22.0 + i * 2.1);
        this._pushBillboardQuad(bx, by, bz, pulse, pulse, camera, PALETTE.fx.selectGreen, 2.1, 0.92, 1.0);
      }
    }

    // Orbiting built-in self-repair micro-drones on actively trickle-repairing units & buildings
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u || !u.selfRepairActive || u.hp <= 0) continue;
      const ux = lerp(u.prevX ?? u.x, u.x, alpha);
      const uz = lerp(u.prevZ ?? u.z, u.z, alpha);
      if (ux + 3 < fxMinX || ux - 3 > fxMaxX || uz + 3 < fxMinZ || uz - 3 > fxMaxZ) continue;
      if (!this._isFriendlyTeam(sim, u.team) && !this._isWorldVisible(sim, ux, uz)) continue;
      const uy = (u.y ?? this.sampleTerrainHeight(ux, uz)) + (u.flying ? 0.5 : 0.95);
      const ang = time * 4.4 + (u.id || i) * 1.9;
      const rad = (u.radius || 0.7) + 0.55;
      const mx = ux + Math.cos(ang) * rad;
      const mz = uz + Math.sin(ang) * rad;
      const my = uy + 0.45 + Math.sin(ang * 2.1) * 0.14;
      this._pushBillboardQuad(mx, my, mz, 0.17, 0.17, camera, PALETTE.ink, 0.0, 0.92, 5.0);
      this._pushBillboardQuad(mx, my + 0.02, mz, 0.1, 0.1, camera, PALETTE.fx.selectGreen, 1.9, 0.92, 1.0);
      this._pushGroundLine(mx, my, mz, ux, uy - 0.15, uz, 0.032, PALETTE.fx.gold, 1.6, 0.72, 0);
    }
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || !b.selfRepairActive || b.hp <= 0) continue;
      const bDef = BUILDINGS[b.type] || { w: 2, h: 2 };
      const rx = (b.w ?? bDef.w) * TILE_SIZE * 0.48 + 0.55;
      const rz = (b.h ?? bDef.h) * TILE_SIZE * 0.48 + 0.55;
      const cullPad = Math.max(rx, rz) + 2.0;
      if (b.x + cullPad < fxMinX || b.x - cullPad > fxMaxX || b.z + cullPad < fxMinZ || b.z - cullPad > fxMaxZ)
        continue;
      if (!this._isFriendlyTeam(sim, b.team) && !this._isWorldVisible(sim, b.x, b.z)) continue;
      const by = (b.y ?? this.sampleTerrainHeight(b.x, b.z)) + 1.4;
      const ang = time * 3.2 + (b.id || i) * 2.3;
      const mx = b.x + Math.cos(ang) * rx;
      const mz = b.z + Math.sin(ang) * rz;
      const my = by + 0.8 + Math.sin(ang * 1.9) * 0.2;
      this._pushBillboardQuad(mx, my, mz, 0.19, 0.19, camera, PALETTE.ink, 0.0, 0.92, 5.0);
      this._pushBillboardQuad(mx, my + 0.02, mz, 0.11, 0.11, camera, PALETTE.fx.selectGreen, 1.9, 0.92, 1.0);
      this._pushGroundLine(mx, my, mz, b.x, by, b.z, 0.035, PALETTE.fx.gold, 1.6, 0.72, 0);
    }

    // 2d. 3D Battlefield Tactical Radar Alert Ping Markers (sim.alertPings)
    const alertPings = sim?.alertPings || [];
    for (let i = 0; i < alertPings.length; i++) {
      const p = alertPings[i];
      if (!p) continue;
      const life = p.life ?? 1.0;
      if (life <= 0) continue;
      const px = p.x ?? p.wx ?? 0;
      const pz = p.z ?? p.wz ?? 0;
      if (px + 10 < fxMinX || px - 10 > fxMaxX || pz + 10 < fxMinZ || pz - 10 > fxMaxZ) continue;
      const py = this.sampleTerrainHeight(px, pz) + 0.14;
      const fade = clamp(life < 1.0 ? life : 1.0, 0, 1);
      const kind = p.kind || 'enemy';
      const col =
        kind === 'attack' || kind === 'enemy'
          ? [1.0, 0.23, 0.36]
          : kind === 'unit_attack'
            ? [1.0, 0.68, 0.17]
            : kind === 'superweapon'
              ? [0.78, 0.26, 1.0]
              : [0.17, 0.96, 1.0];
      const colCore = kind === 'superweapon' ? [0.17, 0.96, 1.0] : [1.0, 0.92, 0.85];

      // 2 staggered expanding tactical ground rings
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const phase = (time * 1.45 + i * 0.31 + rIdx * 0.5) % 1;
        const rr = 1.2 + phase * 4.4;
        const ra = (1.0 - phase) * 0.92 * fade;
        this._pushFxQuad(
          [px - rr, py, pz - rr],
          [px + rr, py, pz - rr],
          [px + rr, py, pz + rr],
          [px - rr, py, pz + rr],
          col,
          1.9,
          ra,
          3.0,
          1
        );
      }
      // Pulsing vertical tactical locator beam + diamond reticle overhead
      const pulse = 0.65 + 0.35 * Math.sin(time * 11.0 + i * 1.9);
      this._pushVerticalColumn(px, py, pz, 9.5, 0.22 * pulse, camera, col, 1.9, 0.42 * fade);
      this._pushBillboardQuad(
        px,
        py + 3.2 + Math.sin(time * 5.0 + i) * 0.35,
        pz,
        0.95 * pulse,
        0.95 * pulse,
        camera,
        colCore,
        2.2,
        0.92 * fade,
        1.0
      );
    }

    // 3. Projectiles (camera frustum culled)
    const projectiles = sim?.projectiles || [];
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p) continue;
      const pKind = p.kind || p.type;
      const px = lerp(p.prevX ?? p.x, p.x, alpha);
      const py = lerp(p.prevY ?? p.y ?? 0.8, p.y ?? 0.8, alpha);
      const pz = lerp(p.prevZ ?? p.z, p.z, alpha);
      if (px < fxMinX || px > fxMaxX || pz < fxMinZ || pz > fxMaxZ) continue;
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
        this._pushBillboardQuad(
          px - dirX * 0.3,
          py - dirY * 0.2,
          pz - dirZ * 0.3,
          0.7,
          0.7,
          camera,
          PALETTE.ink,
          0.0,
          0.28,
          2.0
        );

        // 16 furiously orbiting/darting micro-drones per swarm cluster
        for (let k = 0; k < 16; k++) {
          const ang = time * (15.0 + (k % 3) * 2.5) + k * 2.13 + i * 0.91;
          const orbitR = 0.24 + (k % 4) * 0.23;
          const ox = px + Math.cos(ang) * orbitR;
          const oy = py + Math.sin(ang * 1.37 + k) * 0.38;
          const oz = pz + Math.sin(ang * 1.13 + k * 0.7) * orbitR;
          this._pushGroundLine(
            ox - dirX * 0.4,
            oy - dirY * 0.4,
            oz - dirZ * 0.4,
            ox,
            oy,
            oz,
            0.036,
            PALETTE.fx.explosionOrange,
            1.35,
            0.85,
            0
          );
          this._pushBillboardQuad(ox, oy, oz, 0.145, 0.145, camera, PALETTE.ink, 0.0, 0.96, 5.0);
          const sparkCol = k % 3 === 0 ? PALETTE.fx.explosionCore : PALETTE.fx.attackRed;
          this._pushBillboardQuad(ox, oy + 0.02, oz, 0.088, 0.088, camera, sparkCol, 1.8, 0.92, 1.0);
        }
      } else if (pKind === 'emp') {
        this._pushBillboardQuad(px, py, pz, 0.44, 0.44, camera, PALETTE.vitrix.voltaicMid, 1.8, 0.9, 1.0);
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.vitrix.voltaicCore, 2.2, 0.98, 1.0);
      } else if (pKind === 'missile') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : p.x - (p.prevX ?? p.x));
        const vy = p.vy ?? (p.ty !== undefined ? p.ty - py : p.y - (p.prevY ?? py));
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : p.z - (p.prevZ ?? p.z));
        const vLen = Math.hypot(vx, vy, vz) || 1;
        const dx = vx / vLen;
        const dy = vy / vLen;
        const dz = vz / vLen;
        this._pushGroundLine(
          px - dx * 0.95,
          py - dy * 0.95,
          pz - dz * 0.95,
          px,
          py,
          pz,
          0.11,
          PALETTE.fx.explosionOrange,
          1.6,
          0.98,
          0
        );
        this._pushBillboardQuad(px, py, pz, 0.24, 0.24, camera, PALETTE.fx.explosionCore, 1.8, 1.0, 1.0);
        this._pushBillboardQuad(
          px - dx * 0.85,
          py - dy * 0.85,
          pz - dz * 0.85,
          0.3,
          0.3,
          camera,
          PALETTE.fx.smoke,
          0.0,
          0.72,
          2.0
        );
        this._pushBillboardQuad(
          px - dx * 1.55,
          py - dy * 1.55,
          pz - dz * 1.55,
          0.38,
          0.38,
          camera,
          PALETTE.fx.smoke,
          0.0,
          0.45,
          2.0
        );
      } else if (pKind === 'flame') {
        const vx = p.vx ?? (p.tx !== undefined ? p.tx - p.x : 0);
        const vz = p.vz ?? (p.tz !== undefined ? p.tz - p.z : 0);
        const vLen = Math.hypot(vx, vz) || 1;
        const dx = vx / vLen;
        const dz = vz / vLen;
        const wobble = Math.sin(time * 28 + i * 2.1) * 0.14;
        this._pushBillboardQuad(
          px - dx * 0.5,
          py,
          pz - dz * 0.5,
          0.48,
          0.48,
          camera,
          PALETTE.vitrix.viridianCore,
          1.4,
          0.65,
          1.0
        );
        this._pushBillboardQuad(
          px + wobble,
          py + 0.06,
          pz - wobble,
          0.42,
          0.42,
          camera,
          PALETTE.fx.explosionOrange,
          1.7,
          0.92,
          1.0
        );
        this._pushBillboardQuad(
          px + dx * 0.2,
          py + 0.1,
          pz + dz * 0.2,
          0.24,
          0.24,
          camera,
          PALETTE.fx.explosionCore,
          2.0,
          0.95,
          1.0
        );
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
      const ax = bm.x0,
        ay = bm.y0,
        az = bm.z0;
      const bx = bm.x1,
        by = bm.y1,
        bz = bm.z1;
      if (bm.kind === 'rail') {
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.28 * fade, PALETTE.vitrix.voltaicMid, 1.9, 0.75 * fade, 0);
        this._pushGroundLine(ax, ay, az, bx, by, bz, 0.11 * fade, PALETTE.vitrix.voltaicCore, 2.4, 0.98 * fade, 0);
        for (let r = 1; r <= 4; r++) {
          const rt = r / 5;
          const rx = lerp(ax, bx, rt);
          const ry = lerp(ay, by, rt);
          const rz = lerp(az, bz, rt);
          const rr = 0.55 * (1.2 - fade * 0.4);
          this._pushFxQuad(
            [rx - rr, ry, rz - rr],
            [rx + rr, ry, rz - rr],
            [rx + rr, ry, rz + rr],
            [rx - rr, ry, rz + rr],
            PALETTE.vitrix.voltaicCore,
            1.8,
            fade * 0.85,
            3.0,
            0
          );
        }
        continue;
      }
      const segs = 7;
      let prevX = ax,
        prevY = ay,
        prevZ = az;
      for (let s = 1; s <= segs; s++) {
        const frac = s / segs;
        const jitter = s === segs ? 0 : 0.42 * Math.sin(time * 55 + s * 4.7 + i);
        const nx = lerp(ax, bx, frac) + jitter;
        const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : 0.26);
        const nz = lerp(az, bz, frac) - jitter * 0.7;
        this._pushGroundLine(
          prevX,
          prevY,
          prevZ,
          nx,
          ny,
          nz,
          0.22 * fade,
          PALETTE.vitrix.voltaicMid,
          1.8,
          0.78 * fade,
          0
        );
        this._pushGroundLine(
          prevX,
          prevY,
          prevZ,
          nx,
          ny,
          nz,
          0.08 * fade,
          PALETTE.vitrix.voltaicCore,
          2.2,
          0.98 * fade,
          0
        );
        prevX = nx;
        prevY = ny;
        prevZ = nz;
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
        const ay = fx.y1 ?? fx.y0 ?? this.sampleTerrainHeight(ax, az) + 2.2;
        const by = fx.y2 ?? this.sampleTerrainHeight(bx, bz) + 0.8;

        const segs = 7;
        let prevX = ax,
          prevY = ay,
          prevZ = az;
        for (let s = 1; s <= segs; s++) {
          const frac = s / segs;
          const jitter = s === segs ? 0 : 0.45 * Math.sin(time * 55 + s * 4.7 + i);
          const nx = lerp(ax, bx, frac) + jitter;
          const ny = lerp(ay, by, frac) + Math.cos(time * 48 + s * 3.1) * (s === segs ? 0 : 0.28);
          const nz = lerp(az, bz, frac) - jitter * 0.7;
          this._pushGroundLine(
            prevX,
            prevY,
            prevZ,
            nx,
            ny,
            nz,
            0.24 * fade,
            PALETTE.vitrix.voltaicMid,
            1.8,
            0.78 * fade,
            0
          );
          this._pushGroundLine(
            prevX,
            prevY,
            prevZ,
            nx,
            ny,
            nz,
            0.08 * fade,
            PALETTE.vitrix.voltaicCore,
            2.2,
            0.98 * fade,
            0
          );
          prevX = nx;
          prevY = ny;
          prevZ = nz;
        }
      } else if (fxKind === 'harvest' || fxKind === 'harvest_spark') {
        if (!this._isWorldVisible(sim, fx.x, fx.z) && (fx.tx === undefined || !this._isWorldVisible(sim, fx.tx, fx.tz)))
          continue;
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
        const fxPad = (fx.radius || 4.0) + 4.0;
        if (fx.x + fxPad < fxMinX || fx.x - fxPad > fxMaxX || fx.z + fxPad < fxMinZ || fx.z - fxPad > fxMaxZ) continue;
        if (!this._isWorldVisible(sim, fx.x, fx.z)) continue;
        if (fxKind === 'catalyst_beam') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fx.x, fx.z);
          const radius = fx.radius || 7.5;
          const beamFade = clamp(fade * 1.15, 0, 1);
          // Massive orbital cyan/green Vitrix column
          this._pushVerticalColumn(
            fx.x,
            baseY,
            fx.z,
            42.0,
            2.8 * beamFade,
            camera,
            PALETTE.vitrix.viridianMid,
            1.6,
            0.62 * beamFade
          );
          this._pushVerticalColumn(
            fx.x,
            baseY,
            fx.z,
            42.0,
            1.55 * beamFade,
            camera,
            PALETTE.vitrix.voltaicMid,
            2.0,
            0.85 * beamFade
          );
          this._pushVerticalColumn(
            fx.x,
            baseY,
            fx.z,
            42.0,
            0.72 * beamFade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.4,
            0.98 * beamFade
          );
          // Ground impact flash + expanding comic starburst ring
          const ringR = radius * (0.25 + 1.05 * t);
          const innerR = ringR * 0.62;
          const gy = baseY + 0.14;
          this._pushBillboardQuad(
            fx.x,
            baseY + 0.9,
            fx.z,
            3.2 * beamFade,
            3.2 * beamFade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.2,
            beamFade,
            1.0
          );
          this._pushFxQuad(
            [fx.x - ringR, gy, fx.z - ringR],
            [fx.x + ringR, gy, fx.z - ringR],
            [fx.x + ringR, gy, fx.z + ringR],
            [fx.x - ringR, gy, fx.z + ringR],
            PALETTE.vitrix.voltaicCore,
            1.8,
            fade,
            3.0,
            1
          );
          this._pushFxQuad(
            [fx.x - innerR, gy + 0.02, fx.z - innerR],
            [fx.x + innerR, gy + 0.02, fx.z - innerR],
            [fx.x + innerR, gy + 0.02, fx.z + innerR],
            [fx.x - innerR, gy + 0.02, fx.z + innerR],
            PALETTE.vitrix.viridianCore,
            1.5,
            fade * 0.85,
            3.0,
            1
          );
          for (let ray = 0; ray < 8; ray++) {
            const ang = (ray / 8) * Math.PI * 2 + t * 0.4;
            const r0 = ringR * 0.25;
            const r1 = ringR * 1.15;
            this._pushGroundLine(
              fx.x + Math.cos(ang) * r0,
              gy + 0.03,
              fx.z + Math.sin(ang) * r0,
              fx.x + Math.cos(ang) * r1,
              gy + 0.03,
              fx.z + Math.sin(ang) * r1,
              0.18 * fade,
              PALETTE.vitrix.voltaicCore,
              1.8,
              fade * 0.9,
              1
            );
          }
        } else if (fxKind === 'emp_dome') {
          const r = (fx.radius || 10.0) * (0.18 + 0.92 * t);
          const rInner = r * 0.62;
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.18;
          this._pushFxQuad(
            [fx.x - r, y, fx.z - r],
            [fx.x + r, y, fx.z - r],
            [fx.x + r, y, fx.z + r],
            [fx.x - r, y, fx.z + r],
            PALETTE.vitrix.voltaicCore,
            2.0,
            fade * 0.95,
            3.0,
            1
          );
          this._pushFxQuad(
            [fx.x - rInner, y + 0.16, fx.z - rInner],
            [fx.x + rInner, y + 0.16, fx.z - rInner],
            [fx.x + rInner, y + 0.16, fx.z + rInner],
            [fx.x - rInner, y + 0.16, fx.z + rInner],
            PALETTE.vitrix.voltaicMid,
            1.7,
            fade * 0.72,
            3.0,
            1
          );
          this._pushBillboardQuad(
            fx.x,
            y + 0.65,
            fx.z,
            1.4 * fade,
            1.4 * fade,
            camera,
            PALETTE.vitrix.voltaicCore,
            2.0,
            fade,
            1.0
          );
        } else if (fxKind === 'emp_zap') {
          const r = (fx.radius || 1.0) * (0.6 + 0.6 * t);
          this._pushBillboardQuad(fx.x, fx.y ?? 1.5, fx.z, r, r, camera, PALETTE.vitrix.voltaicCore, 2.2, fade, 1.0);
        } else if (fxKind === 'recon_ring') {
          const r = (fx.radius || 24.0) * (0.28 + 0.75 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.16;
          this._pushRadarDisc(fx.x, y, fx.z, r, PALETTE.vitrix.voltaicMid, 1.5, fade * 0.85, 2.2, i * 1.1);
        } else if (fxKind === 'repair_spark') {
          const baseY = fx.y ?? this.sampleTerrainHeight(fx.x, fx.z) + 0.9;
          if (fx.tx !== undefined && fx.tz !== undefined) {
            const ty = fx.ty ?? this.sampleTerrainHeight(fx.tx, fx.tz) + 0.8;
            this._pushGroundLine(fx.x, baseY, fx.z, fx.tx, ty, fx.tz, 0.07 * fade, PALETTE.fx.gold, 1.6, fade * 0.9, 0);
            this._pushBillboardQuad(
              fx.tx,
              ty,
              fx.tz,
              0.45 * fade,
              0.45 * fade,
              camera,
              PALETTE.fx.selectGreen,
              1.8,
              fade,
              1.0
            );
            this._pushBillboardQuad(
              fx.tx + Math.sin(time * 25 + i) * 0.25,
              ty + 0.2,
              fx.tz + Math.cos(time * 22 + i) * 0.25,
              0.28 * fade,
              0.28 * fade,
              camera,
              PALETTE.fx.gold,
              2.0,
              fade,
              1.0
            );
          } else {
            for (let sp = 0; sp < 3; sp++) {
              const ang = time * 8.0 + sp * 2.1 + i;
              const rad = 0.35 + t * 0.75;
              const col = sp % 2 === 0 ? PALETTE.fx.gold : PALETTE.fx.selectGreen;
              this._pushBillboardQuad(
                fx.x + Math.cos(ang) * rad,
                baseY + t * 0.6,
                fx.z + Math.sin(ang) * rad,
                0.26 * fade,
                0.26 * fade,
                camera,
                col,
                1.8,
                fade,
                1.0
              );
            }
          }
        } else if (fxKind === 'capture') {
          const r = (fx.radius || 2.8) * (0.45 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.14;
          const liftY = y + t * 2.4;
          this._pushFxQuad(
            [fx.x - r, y, fx.z - r],
            [fx.x + r, y, fx.z - r],
            [fx.x + r, y, fx.z + r],
            [fx.x - r, y, fx.z + r],
            PALETTE.vitrix.voltaicMid,
            1.7,
            fade,
            3.0,
            1
          );
          this._pushFxQuad(
            [fx.x - r * 0.8, liftY, fx.z - r * 0.8],
            [fx.x + r * 0.8, liftY, fx.z - r * 0.8],
            [fx.x + r * 0.8, liftY, fx.z + r * 0.8],
            [fx.x - r * 0.8, liftY, fx.z + r * 0.8],
            PALETTE.vitrix.voltaicCore,
            2.0,
            fade * 0.9,
            3.0,
            1
          );
        } else if (fxKind === 'ripple' || fxKind === 'ring' || fxKind === 'build_slam') {
          const r = (fx.radius || 1.6) * (0.4 + 0.8 * t);
          const y = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.1;
          const col =
            fx.color ||
            (fx.attack
              ? PALETTE.fx.attackRed
              : fxKind === 'build_slam'
                ? PALETTE.factions.ironbloom.secondary
                : PALETTE.fx.selectGreen);
          this._pushFxQuad(
            [fx.x - r, y, fx.z - r],
            [fx.x + r, y, fx.z - r],
            [fx.x + r, y, fx.z + r],
            [fx.x - r, y, fx.z + r],
            col,
            1.1,
            fade,
            3.0,
            1
          );
        } else if (fxKind === 'building_collapse') {
          const baseY = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.12;
          const maxR = (fx.radius || 4.8) * (0.35 + 1.05 * Math.sqrt(t));
          const innerR = maxR * 0.65;
          const dustCol = [0.74, 0.7, 0.62];
          const darkDust = [0.46, 0.44, 0.42];
          this._pushFxQuad(
            [fx.x - maxR, baseY, fx.z - maxR],
            [fx.x + maxR, baseY, fx.z - maxR],
            [fx.x + maxR, baseY, fx.z + maxR],
            [fx.x - maxR, baseY, fx.z + maxR],
            dustCol,
            0.35,
            fade * 0.88,
            3.0,
            0
          );
          this._pushFxQuad(
            [fx.x - innerR, baseY + 0.04, fx.z - innerR],
            [fx.x + innerR, baseY + 0.04, fx.z - innerR],
            [fx.x + innerR, baseY + 0.04, fx.z + innerR],
            [fx.x - innerR, baseY + 0.04, fx.z + innerR],
            darkDust,
            0.15,
            fade * 0.65,
            3.0,
            0
          );
          this._pushBillboardQuad(
            fx.x,
            baseY + 0.9 + t * 1.4,
            fx.z,
            maxR * 0.55,
            maxR * 0.48,
            camera,
            dustCol,
            0.1,
            fade * 0.55,
            2.0
          );
        } else if (fxKind === 'smoke' || fxKind === 'spore') {
          const col = fxKind === 'spore' ? PALETTE.vitrix.viridianMid : PALETTE.fx.smoke;
          const r = (fx.size || 0.7) * (0.7 + t * 0.9);
          this._pushBillboardQuad(
            fx.x,
            fx.y ?? 1.0,
            fx.z,
            r,
            r,
            camera,
            col,
            fxKind === 'spore' ? 0.5 : 0.0,
            fade * 0.85,
            2.0
          );
        } else if (
          fxKind === 'explosion' ||
          fxKind === 'crystalDetonate' ||
          fxKind === 'voltaic_burst' ||
          fxKind === 'voltaic' ||
          fxKind === 'burst'
        ) {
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
            0
          );
        } else if (fxKind === 'bio_spark') {
          const baseY = (fx.y ?? this.sampleTerrainHeight(fx.x, fx.z)) + 0.45 + t * 1.1;
          const col =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : Array.isArray(fx.color)
                ? fx.color
                : PALETTE.vitrix.viridianCore;
          const r = (fx.size || 0.28) * (0.7 + 0.5 * fade);
          this._pushBillboardQuad(fx.x, baseY, fx.z, r, r, camera, col, 1.8, fade * 0.95, 1.0);
          this._pushBillboardQuad(
            fx.x + Math.sin(time * 12 + i) * 0.25,
            baseY + 0.25,
            fx.z + Math.cos(time * 12 + i) * 0.25,
            r * 0.65,
            r * 0.65,
            camera,
            PALETTE.vitrix.viridianCore,
            2.0,
            fade * 0.85,
            1.0
          );
        } else {
          const col =
            typeof fx.color === 'string'
              ? hexToRgb(fx.color)
              : Array.isArray(fx.color)
                ? fx.color
                : PALETTE.fx.explosionCore;
          const r = fx.size || 0.25;
          this._pushBillboardQuad(fx.x, fx.y ?? 0.6, fx.z, r, r, camera, col, 1.4, fade, 1.0);
        }
      }
    }

    // 4b. Slim Blade-Runner Hover-Car & Ground-Car Light Trails (camera-culled to zero off-screen FX cost)
    const ambBounds = this._ambientCullBounds || this._computeAmbientCullBounds(camera);
    const { minX: cMinX, maxX: cMaxX, minZ: cMinZ, maxZ: cMaxZ } = ambBounds;
    const hoverTraffic = sim?.hoverTraffic || [];
    const TAIL_PALETTE = [
      [1.0, 0.24, 0.22], // neon crimson
      [1.0, 0.22, 0.64], // blade-runner magenta
      [1.0, 0.64, 0.18], // warm amber
    ];
    const HEAD_PALETTE = [
      [0.92, 0.98, 1.0], // crisp white
      [0.24, 0.94, 1.0], // electric cyan
    ];
    for (let i = 0; i < hoverTraffic.length; i++) {
      const car = hoverTraffic[i];
      if (!car) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const tier = car.tier ?? 1;
      const spd = Math.hypot(car.vx || 0, car.vz || 0);
      const fx = spd > 0.01 ? car.vx / spd : Math.sin(car.yaw || 0);
      const fz = spd > 0.01 ? car.vz / spd : Math.cos(car.yaw || 0);
      const rx = -fz;
      const rz = fx;
      const ty = (car.y ?? 4.0) + 0.015 * sc;
      const side = 0.066 * sc;
      const backStart = 0.23 * sc;
      const tailLen = (0.72 + tier * 0.28 + Math.min(spd * 0.055, 0.95)) * sc;
      const frontStart = 0.24 * sc;
      const headLen = (0.42 + tier * 0.1) * sc;
      const tailHalfW = 0.022 * sc;
      const headHalfW = 0.017 * sc;
      const tailCol = TAIL_PALETTE[(((car.colorStyle ?? i) % 3) + 3) % 3];
      const headCol = HEAD_PALETTE[(((car.colorStyle ?? i) % 2) + 2) % 2];

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        // Razor-slim twin taillight ribbons behind miniature thrusters
        this._pushGroundLine(
          car.x + sx - fx * backStart,
          ty,
          car.z + sz - fz * backStart,
          car.x + sx - fx * (backStart + tailLen),
          ty,
          car.z + sz - fz * (backStart + tailLen),
          tailHalfW,
          tailCol,
          2.0,
          0.78,
          0
        );
        // Slim twin forward headlight beams
        this._pushGroundLine(
          car.x + sx * 0.78 + fx * frontStart,
          ty,
          car.z + sz * 0.78 + fz * frontStart,
          car.x + sx * 0.78 + fx * (frontStart + headLen),
          ty,
          car.z + sz * 0.78 + fz * (frontStart + headLen),
          headHalfW,
          headCol,
          1.6,
          0.42,
          0
        );
      }
    }

    // Crisp miniature headlight glint & slim red taillight streaks for visible ground traffic
    const groundTraffic = sim?.groundTraffic || [];
    const G_HEAD_WARM = [1.0, 0.95, 0.8];
    const G_HEAD_CYAN = [0.4, 0.94, 1.0];
    const G_TAIL_RED = [1.0, 0.2, 0.18];
    for (let i = 0; i < groundTraffic.length; i++) {
      const car = groundTraffic[i];
      if (!car || car.alive === false) continue;
      if (car.x < cMinX || car.x > cMaxX || car.z < cMinZ || car.z > cMaxZ) continue;
      if (!this._isWorldVisible(sim, car.x, car.z)) continue;
      const sc = car.scale ?? 1.0;
      const yaw = car.yaw || 0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const rx = -fz;
      const rz = fx;
      const gy = (car.y !== undefined ? car.y : this.sampleTerrainHeight(car.x, car.z)) + 0.068 * sc;
      const side = 0.056 * sc;
      const nose = 0.205 * sc;
      const rear = 0.205 * sc;
      const headLen = 0.28 * sc;
      const tailLen = 0.34 * sc;
      const headCol = ((car.colorStyle ?? i) & 1) === 0 ? G_HEAD_WARM : G_HEAD_CYAN;

      for (let s = -1; s <= 1; s += 2) {
        const sx = rx * side * s;
        const sz = rz * side * s;
        this._pushGroundLine(
          car.x + sx + fx * nose,
          gy,
          car.z + sz + fz * nose,
          car.x + sx + fx * (nose + headLen),
          gy,
          car.z + sz + fz * (nose + headLen),
          0.015 * sc,
          headCol,
          1.75,
          0.54,
          0
        );
        this._pushGroundLine(
          car.x + sx - fx * rear,
          gy,
          car.z + sz - fz * rear,
          car.x + sx - fx * (rear + tailLen),
          gy,
          car.z + sz - fz * (rear + tailLen),
          0.016 * sc,
          G_TAIL_RED,
          2.0,
          0.66,
          0
        );
      }
    }

    // 4c. Pooled Battlefield Physics Particles (sparks, tumbling debris/shards, smoke, dust, embers)
    this._renderPooledParticles(sim, camera);

    // 4d. 3D Volumetric Precipitation & Wind Streaks (rain, downpour, snow, blizzard, windstorm)
    this._drawWeatherParticles(sim, camera, time);

    // 5. Salvage Relay Corner Capture Brackets + Explored Scrap Field Ticks + Tiered Yard Brackets
    const salvageList = sim?.salvageNodes || [];
    for (let i = 0; i < salvageList.length; i++) {
      const sn = salvageList[i];
      if (!sn || !this._isBuildingExplored(sim, sn.tx, sn.tz, 1, 1)) continue;
      const y = (sn.y ?? this.sampleTerrainHeight(sn.x, sn.z)) + 0.08;
      const r = 3.35;
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const col =
        sn.owner >= 0
          ? sn.owner === localTeam
            ? PALETTE.fx.selectGreen
            : this._isFriendlyTeam(sim, sn.owner)
              ? PALETTE.fx.harvestCyan
              : PALETTE.fx.attackRed
          : sn.captureProgress > 0
            ? PALETTE.fx.gold
            : PALETTE.factions.ironbloom.secondary;
      const pulse = sn.captureProgress > 0 ? 0.72 + 0.28 * Math.sin(time * 9) : 0.74;
      const prog = sn.owner >= 0 ? 1.0 : clamp(sn.captureProgress || 0, 0, 1);
      const ownedFlag = sn.owner >= 0 ? 1.0 : 0.0;
      this._pushFxQuad(
        [sn.x - r, y, sn.z - r],
        [sn.x + r, y, sn.z - r],
        [sn.x + r, y, sn.z + r],
        [sn.x - r, y, sn.z + r],
        col,
        1.05,
        pulse,
        8.0,
        1,
        prog,
        ownedFlag
      );

      // 4 slim vertical corner telemetry pins marking the capture perimeter
      const pinOff = 2.48;
      const pinH = sn.captureProgress > 0 && sn.owner < 0 ? 2.1 : 1.25;
      for (let czSign = -1; czSign <= 1; czSign += 2) {
        for (let cxSign = -1; cxSign <= 1; cxSign += 2) {
          this._pushVerticalColumn(
            sn.x + cxSign * pinOff,
            y,
            sn.z + czSign * pinOff,
            pinH,
            0.085,
            camera,
            col,
            1.45,
            0.48
          );
        }
      }
    }

    // Explored Scrap Field industrial caution ticks & Tier 2-4 Construction Yard architectural brackets
    const scrapList = sim?.scrapFields || [];
    for (let i = 0; i < scrapList.length; i++) {
      const sf = scrapList[i];
      if (!sf || (sf.amount ?? 0) <= 0) continue;
      const sx = sf.x ?? (sf.tx + 0.5) * TILE_SIZE;
      const sz = sf.z ?? (sf.tz + 0.5) * TILE_SIZE;
      const tx = sf.tx ?? Math.floor(sx / TILE_SIZE);
      const tz = sf.tz ?? Math.floor(sz / TILE_SIZE);
      if (!this._isBuildingExplored(sim, tx, tz, 1, 1)) continue;
      const sy = (sf.y ?? this.sampleTerrainHeight(sx, sz)) + 0.06;
      const frac = clamp((sf.amount || 0) / Math.max(1, sf.maxAmount || 3200), 0, 1);
      const r = 1.95 * (0.45 + 0.55 * frac);
      this._pushFxQuad(
        [sx - r, sy, sz - r],
        [sx + r, sy, sz - r],
        [sx + r, sy, sz + r],
        [sx - r, sy, sz + r],
        PALETTE.fx.explosionCore,
        0.65,
        0.42,
        14.0,
        1,
        0.0,
        frac
      );
    }

    const yardBldgs = sim?.buildings || [];
    for (let i = 0; i < yardBldgs.length; i++) {
      const b = yardBldgs[i];
      if (!b || b.dead || (b.hp !== undefined && b.hp <= 0) || b.type !== 'yard') continue;
      const tier = b.yardTier || 1;
      if (tier < 2 || (b.buildProgress !== undefined && b.buildProgress < 0.99)) continue;
      const btx = b.tx ?? Math.floor((b.x ?? 0) / TILE_SIZE - 1.5);
      const btz = b.tz ?? Math.floor((b.z ?? 0) / TILE_SIZE - 1.5);
      if (!this._isFriendlyTeam(sim, b.team) && !this._isBuildingExplored(sim, btx, btz, b.w ?? 3, b.h ?? 3)) continue;
      const bx = b.x ?? (btx + 1.5) * TILE_SIZE;
      const bz = b.z ?? (btz + 1.5) * TILE_SIZE;
      const by = (b.y ?? this.sampleTerrainHeight(bx, bz)) + 0.07;
      const r = 3.45 + (tier - 1) * 0.16;
      const tierCol = tier >= 4 ? PALETTE.vitrix.voltaicCore : PALETTE.fx.gold;
      const pulse = 0.42 + 0.08 * tier + 0.06 * Math.sin(time * 2.4 + i);
      this._pushFxQuad(
        [bx - r, by, bz - r],
        [bx + r, by, bz - r],
        [bx + r, by, bz + r],
        [bx - r, by, bz + r],
        tierCol,
        0.85 + (tier - 1) * 0.15,
        pulse,
        14.0,
        1,
        1.0,
        tier / 4.0
      );
    }

    // Active Recon Sweep Tactical Phosphor Radar Discs + Enemy Contact Pings
    const reconZones = sim?.reconZones || [];
    for (let i = 0; i < reconZones.length; i++) {
      const z = reconZones[i];
      if (!z || (z.life != null && z.life <= 0)) continue;
      if (z.team != null && !this._isFriendlyTeam(sim, z.team)) continue;
      const zx = z.x ?? z.wx ?? 0;
      const zz = z.z ?? z.wz ?? 0;
      const zy = this.sampleTerrainHeight(zx, zz) + 0.18;
      const zr = z.radius ?? (z.radiusTiles ?? 13) * TILE_SIZE;
      const fade = z.life != null && z.life < 1.2 ? clamp(z.life / 1.2, 0.1, 1.0) : 1.0;
      const sweepSpeed = 1.95;
      const sweepPhase = i * 1.7;
      this._pushRadarDisc(zx, zy, zz, zr, PALETTE.vitrix.voltaicCore, 1.45, 0.78 * fade, sweepSpeed, sweepPhase);
      this._pushRadarContactPings(sim, zx, zz, zr, time * sweepSpeed + sweepPhase, camera);
    }

    // Orbiting LEO Satellite Tactical Phosphor Radar Sweep + Enemy Contact Pings
    const sat = sim?.orbitalSat;
    if (sat && sat.active) {
      const localTeam = sim?.localTeam ?? sim?.playerTeam ?? 0;
      const sy = this.sampleTerrainHeight(sat.x, sat.z) + 0.16;
      const sr =
        (sim?.teams?.[localTeam]?.research?.has('upg_sat_optics') ? 30 : sat.radiusTiles || 22) * TILE_SIZE * 0.48;
      const sweepSpeed = 1.25;
      this._pushRadarDisc(sat.x, sy, sat.z, sr, PALETTE.vitrix.voltaicMid, 1.35, 0.7, sweepSpeed, 0.0);
      this._pushRadarContactPings(sim, sat.x, sat.z, sr, time * sweepSpeed, camera);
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
        1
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
      const col =
        om.kind === 'attack'
          ? PALETTE.fx.attackRed
          : om.kind === 'harvest'
            ? PALETTE.fx.harvestCyan
            : PALETTE.fx.selectGreen;
      this._pushFxQuad(
        [om.wx - r, y, om.wz - r],
        [om.wx + r, y, om.wz - r],
        [om.wx + r, y, om.wz + r],
        [om.wx - r, y, om.wz + r],
        col,
        1.2,
        fade,
        3.0,
        1
      );
    }
  }

  _drawFxPass(camera, time = 0) {
    if (this._fxIndexCount === 0) return;
    const gl = this.gl;

    this.fxBatch.update(this._fxVerts, this._fxVertCount, this._fxIndices, this._fxIndexCount);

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
    if (u.uTime) gl.uniform1f(u.uTime, time);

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
  _drawWeatherParticles(sim, camera, time) {
    const w = sim?.weather;
    if (!w || w.enabled === false) return;
    const type = w.type || 'clear';
    if (type === 'clear') return;

    const precip = clamp(w.precipIntensity ?? (type === 'windstorm' ? 0.35 : 0.7), 0, 1);
    const windSpeed = w.windSpeed ?? 2.0;
    if (precip < 0.02 && type !== 'windstorm') return;

    const cx = camera.targetX ?? 80;
    const cz = camera.targetZ ?? 80;
    const span = 64.0;
    const halfSpan = span * 0.5;
    const baseY = this.sampleTerrainHeight(cx, cz);

    const isRain = type === 'rain' || type === 'downpour';
    const isSnow = type === 'snow' || type === 'blizzard';
    const isWind = type === 'windstorm';

    const hash01 = (n) => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    const wx = w.windX || 0.25;
    const wz = w.windZ || 0.15;

    if (isRain) {
      const count = type === 'downpour' ? 240 : 115;
      const fallSpd = type === 'downpour' ? 28.0 : 21.0;
      const skyH = 22.0;
      const streakH = type === 'downpour' ? 1.55 : 1.05;
      const col = type === 'downpour' ? [0.72, 0.88, 1.0] : [0.68, 0.84, 0.98];
      const streakAlpha = type === 'downpour' ? 0.62 : 0.44;
      const slantX = wx * 0.085 || 0.14;
      const slantZ = wz * 0.085 || 0.08;

      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 3.1 + 1.0);
        const h2 = hash01(i * 5.7 + 2.0);
        const h3 = hash01(i * 9.3 + 4.0);
        const driftX = h1 * span + wx * 0.55 * time;
        const driftZ = h2 * span + wz * 0.55 * time;
        const px = cx + ((((driftX - cx + halfSpan) % span) + span) % span) - halfSpan;
        const pz = cz + ((((driftZ - cz + halfSpan) % span) + span) % span) - halfSpan;
        const phase = (time * (fallSpd / skyH) + h3) % 1.0;
        const py = baseY + (1.0 - phase) * skyH;

        this._pushGroundLine(
          px,
          py + streakH,
          pz,
          px + slantX,
          py,
          pz + slantZ,
          0.026,
          col,
          0.35,
          streakAlpha * precip,
          0
        );

        // Downpour surface splash rings on a deterministic subset hitting terrain
        if (type === 'downpour' && i < 48 && phase > 0.92) {
          const gy = this.sampleTerrainHeight(px, pz) + 0.06;
          const r = 0.22 + ((phase - 0.92) / 0.08) * 0.35;
          this._pushFxQuad(
            [px - r, gy, pz - r],
            [px + r, gy, pz - r],
            [px + r, gy, pz + r],
            [px - r, gy, pz + r],
            col,
            0.4,
            0.38 * precip,
            3.0,
            0
          );
        }
      }
    } else if (isSnow) {
      const count = type === 'blizzard' ? 260 : 135;
      const fallSpd = type === 'blizzard' ? 6.8 : 2.9;
      const skyH = 19.0;
      const col = [0.92, 0.96, 1.0];
      const windPush = type === 'blizzard' ? 0.95 : 0.42;

      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 2.9 + 7.0);
        const h2 = hash01(i * 4.3 + 11.0);
        const h3 = hash01(i * 7.1 + 19.0);
        const swirl = Math.sin(time * 2.2 + i * 1.7) * (type === 'blizzard' ? 1.4 : 0.7);
        const driftX = h1 * span + wx * windPush * time + swirl;
        const driftZ = h2 * span + wz * windPush * time + Math.cos(time * 1.9 + i) * 0.6;
        const px = cx + ((((driftX - cx + halfSpan) % span) + span) % span) - halfSpan;
        const pz = cz + ((((driftZ - cz + halfSpan) % span) + span) % span) - halfSpan;
        const phase = (time * (fallSpd / skyH) + h3) % 1.0;
        const py = baseY + (1.0 - phase) * skyH;
        const sz = (0.09 + (i % 4) * 0.032) * (type === 'blizzard' ? 1.2 : 1.0);

        this._pushBillboardQuad(
          px,
          py,
          pz,
          sz,
          sz,
          camera,
          col,
          0.35,
          (type === 'blizzard' ? 0.85 : 0.72) * precip,
          1.0
        );
      }
    }

    // Wind shear ribbons for windstorms & blizzards
    if (isWind || type === 'blizzard') {
      const count = isWind ? 90 : 48;
      const col = isWind ? [0.78, 0.72, 0.62] : [0.88, 0.93, 0.98];
      const lenScale = clamp(windSpeed * 0.22, 1.4, 4.2);
      const wLen = Math.hypot(wx, wz) || 1;
      const dirX = (wx / wLen) * lenScale;
      const dirZ = (wz / wLen) * lenScale;

      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 6.1 + 31.0);
        const h2 = hash01(i * 8.3 + 37.0);
        const h3 = hash01(i * 3.7 + 41.0);
        const driftX = h1 * span + wx * 1.35 * time;
        const driftZ = h2 * span + wz * 1.35 * time;
        const px = cx + ((((driftX - cx + halfSpan) % span) + span) % span) - halfSpan;
        const pz = cz + ((((driftZ - cz + halfSpan) % span) + span) % span) - halfSpan;
        const py = this.sampleTerrainHeight(px, pz) + 0.6 + h3 * 7.5;
        this._pushGroundLine(
          px,
          py,
          pz,
          px + dirX,
          py - 0.15,
          pz + dirZ,
          isWind ? 0.045 : 0.038,
          col,
          0.25,
          isWind ? 0.34 : 0.42,
          0
        );
      }
    }
  }

  render(sim, camera, uiState = null, time = 0, alpha = 1) {
    this._stats.drawCalls = 0;
    this._stats.triangles = 0;
    this._stats.fxVertices = 0;

    const dt = this._lastRenderTime !== null ? clamp(time - this._lastRenderTime, 0, 0.05) : 0.016;
    this._lastRenderTime = time;

    camera.setAspect(this.width, this.height);
    this._updateEnvironmentLighting(sim);

    const camBounds = this._computeAmbientCullBounds(camera);
    const sSpan = this._getShadowHalfSpan(camera) + 10.0;
    const shadowBounds = {
      minX: (camera.targetX ?? 0) - sSpan,
      maxX: (camera.targetX ?? 0) + sSpan,
      minZ: (camera.targetZ ?? 0) - sSpan,
      maxZ: (camera.targetZ ?? 0) + sSpan,
    };
    this._ambientCullBounds = camBounds;
    this._shadowCullBounds = shadowBounds;

    this._syncDynamicProps(sim);
    this._prepareVisiblePropBatches(camBounds, shadowBounds);
    this._syncDynamicTerrain(sim);
    this._updateInfluenceAndCraterTex(sim);
    this._updateAmbientBatches(sim, camera);
    this._updateDebrisBatches(sim, camBounds);
    this._ingestAndStepParticles(sim, camera, uiState?.paused ? 0 : dt);

    this._updateMapDataTextures(sim);
    this._gatherCrystalInstances(sim, time);
    this._gatherPointLights(sim, camera);
    this._updateLightMatrix(camera);

    this._stats.crystalInstances = this.crystalInstCount;
    this._stats.pointLights = this._pointLightCount;

    const drawList = this._buildRenderables(sim, time, alpha, camBounds, shadowBounds);
    this.wave2Renderer?.update?.(sim, time, uiState?.paused ? 0 : dt);

    if (this.graphics.shadows) {
      this._drawShadowPass(drawList, sim, time);
    }
    this._drawGBufferPass(drawList, sim, camera, time, uiState);
    if (this.graphics.bloom) {
      this._drawBloomPass();
    }
    if (this.graphics.rayTracing && this.rtgi) {
      this._drawRayTracePass(time);
    }
    this._drawCompositePass();

    this._buildFxBatch(sim, camera, uiState, time, alpha);
    this._drawFxPass(camera, time);
    this.expansionRenderer?.renderFx?.(sim, { sim, camera, uiState, time, alpha, stats: this._stats });
    this.wave2Renderer?.drawComposite?.(camera.viewProj, sim, time);
  }

  getStats() {
    return { ...this._stats };
  }

  /**
   * Live 3D Cel-Shaded Isometric Icon Baker (cached per faction).
   * Renders all 17 buildings + 13 units from the faction's unique 3D models into
   * crisp 96x96 studio thumbnails with auto-framed AABB camera, cel lighting,
   * emissive neon pop, comic edge ink, and dark cyberpunk radial vignette backdrop.
   */
  bakeFactionIcons(faction = 'ironbloom') {
    const fac = faction || 'ironbloom';
    if (this._iconCache[fac]) {
      return this._iconCache[fac];
    }
    const gl = this.gl;
    if (!gl || !this.modelLibrary || typeof document === 'undefined') {
      return {};
    }

    const ICON_SIZE = 96;
    if (!this._iconProgram) {
      this._iconProgram = compileProgram(gl, ICON_STUDIO_VS, ICON_STUDIO_FS);
    }
    if (!this._iconFbo) {
      this._iconColorTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this._iconColorTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ICON_SIZE, ICON_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this._iconDepthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this._iconDepthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, ICON_SIZE, ICON_SIZE);

      this._iconFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._iconFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._iconColorTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this._iconDepthRb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (!this._iconCanvas) {
      this._iconCanvas = document.createElement('canvas');
      this._iconCanvas.width = ICON_SIZE;
      this._iconCanvas.height = ICON_SIZE;
      this._iconPixels = new Uint8Array(ICON_SIZE * ICON_SIZE * 4);
    }

    const ctx2d = this._iconCanvas.getContext('2d');
    if (!ctx2d) return {};

    // Save GL state
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const prevViewport = gl.getParameter(gl.VIEWPORT);
    const prevClear = gl.getParameter(gl.COLOR_CLEAR_VALUE);
    const prevBlend = gl.isEnabled(gl.BLEND);
    const prevDepth = gl.isEnabled(gl.DEPTH_TEST);
    const prevCull = gl.isEnabled(gl.CULL_FACE);

    const facColors = getFactionColors(fac);
    const facPalHex = PALETTE.factions[fac] || PALETTE.factions.ironbloom;
    const prog = this._iconProgram;
    const u = prog._uniforms;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this._iconFbo);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, ICON_SIZE, ICON_SIZE);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.clearColor(0, 0, 0, 0);
    gl.useProgram(prog);
    gl.uniform3fv(u.uFactionPrimary, facColors.primary);
    gl.uniform3fv(u.uFactionSecondary, facColors.secondary);
    gl.uniform3fv(u.uFactionAccent, facColors.accent);

    const view = Mat4.create();
    const proj = Mat4.create();
    const viewProj = Mat4.create();
    const eye = new Float32Array(3);
    const target = new Float32Array(3);
    const up = new Float32Array([0, 1, 0]);
    const baseIdentity = Mat4.create();
    const partWorld = Mat4.create();
    const fovRad = (30 * Math.PI) / 180;
    const tanHalfFov = Math.tan(fovRad * 0.5);
    Mat4.perspective(proj, fovRad, 1.0, 0.2, 120.0);

    const tmpImg = ctx2d.createImageData(ICON_SIZE, ICON_SIZE);
    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = ICON_SIZE;
    tmpCanvas.height = ICON_SIZE;
    const tmpCtx = tmpCanvas.getContext('2d');

    const renderSingleIcon = (id, isBuilding) => {
      const model = isBuilding ? this._getBuildingModel(id, fac) : this._getUnitModel(id, fac);
      if (!model || !Array.isArray(model.parts) || model.parts.length === 0) return null;

      let b = model.bounds;
      if (!b) {
        if (isBuilding) {
          const def = BUILDINGS[id] || { w: 2, h: 2 };
          const hw = def.w * TILE_SIZE * 0.5;
          const hd = def.h * TILE_SIZE * 0.5;
          const r = Math.max(hw, hd);
          b = { minX: -hw, maxX: hw, minY: 0, maxY: Math.max(2.4, r * 1.15), minZ: -hd, maxZ: hd };
        } else {
          const r = (UNITS[id]?.radius || 0.7) * 1.5;
          b = { minX: -r, maxX: r, minY: 0, maxY: Math.max(1.2, r * 1.6), minZ: -r, maxZ: r };
        }
      }

      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;
      const dx = Math.max(0.4, b.maxX - b.minX);
      const dy = Math.max(0.4, b.maxY - b.minY);
      const dz = Math.max(0.4, b.maxZ - b.minZ);
      const radius = Math.max(0.55, Math.hypot(dx, dy, dz) * 0.5);
      const dist = (radius / tanHalfFov) * (isBuilding ? 1.16 : 1.1);

      const azim = isBuilding ? 0.68 : 0.76;
      const elev = isBuilding ? 0.5 : 0.42;
      target[0] = cx;
      target[1] = cy;
      target[2] = cz;
      eye[0] = cx + Math.sin(azim) * Math.cos(elev) * dist;
      eye[1] = cy + Math.sin(elev) * dist;
      eye[2] = cz + Math.cos(azim) * Math.cos(elev) * dist;

      Mat4.lookAt(view, eye, target, up);
      Mat4.multiply(viewProj, proj, view);
      gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
      gl.uniform3fv(u.uCamPos, eye);

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      Mat4.identity(baseIdentity);

      const dummyEntity = {
        id: 1,
        type: id,
        faction: fac,
        yaw: 0,
        turretYaw: isBuilding ? 0.25 : 0.18,
        cargo: 20,
        cargoCapacity: 35,
        built: true,
        buildProgress: 1.0,
        wallMask: id === 'wall' || id === 'wallturret' || id === 'wallgate' ? 2 | 8 : 0,
        wallTier: 1,
      };
      const parts = model.parts;
      for (let p = 0; p < parts.length; p++) {
        const part = parts[p];
        if (this._shouldSkipPart(part, dummyEntity, isBuilding)) continue;
        this._computePartMatrix(partWorld, baseIdentity, part, dummyEntity, isBuilding, 0.35, null, parts);
        gl.uniformMatrix4fv(u.uModel, false, partWorld);
        gl.uniformMatrix3fv(u.uNormalMat, false, this._computeNormalMat3(partWorld));
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_INT, 0);
      }

      gl.readPixels(0, 0, ICON_SIZE, ICON_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, this._iconPixels);

      // Flip Y into tmpImg
      const dst = tmpImg.data;
      const src = this._iconPixels;
      const rowBytes = ICON_SIZE * 4;
      for (let y = 0; y < ICON_SIZE; y++) {
        const srcOff = (ICON_SIZE - 1 - y) * rowBytes;
        dst.set(src.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
      }
      tmpCtx.putImageData(tmpImg, 0, 0);

      // Paint subtle dark cyberpunk radial vignette backdrop + faction rim glow, then composite 3D render
      const grad = ctx2d.createRadialGradient(
        ICON_SIZE * 0.5,
        ICON_SIZE * 0.56,
        6,
        ICON_SIZE * 0.5,
        ICON_SIZE * 0.5,
        ICON_SIZE * 0.64
      );
      grad.addColorStop(0, `${facPalHex.primaryHex || '#e25236'}36`);
      grad.addColorStop(0.52, '#141b26');
      grad.addColorStop(1, '#090d14');
      ctx2d.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(0, 0, ICON_SIZE, ICON_SIZE);

      // Subtle tactical grid crosshairs behind silhouette
      ctx2d.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, ICON_SIZE * 0.5);
      ctx2d.lineTo(ICON_SIZE, ICON_SIZE * 0.5);
      ctx2d.moveTo(ICON_SIZE * 0.5, 0);
      ctx2d.lineTo(ICON_SIZE * 0.5, ICON_SIZE);
      ctx2d.stroke();

      ctx2d.drawImage(tmpCanvas, 0, 0);
      return this._iconCanvas.toDataURL('image/png');
    };

    const result = {};
    for (const id of Object.keys(BUILDINGS)) {
      const url = renderSingleIcon(id, true);
      if (url) result[id] = url;
    }
    for (const id of Object.keys(UNITS)) {
      const url = renderSingleIcon(id, false);
      if (url) result[id] = url;
    }

    // Restore GL state
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    if (prevViewport) gl.viewport(prevViewport[0], prevViewport[1], prevViewport[2], prevViewport[3]);
    if (prevClear) gl.clearColor(prevClear[0], prevClear[1], prevClear[2], prevClear[3]);
    if (prevBlend) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
    if (prevDepth) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
    if (prevCull) gl.enable(gl.CULL_FACE);
    else gl.disable(gl.CULL_FACE);

    this._iconCache[fac] = result;
    return result;
  }

  dispose() {
    const gl = this.gl;
    this._disposePropBatches();
    this._disposeAmbientBatches();
    this._disposeDebrisBatches();
    this._disposeRenderTargets();
    if (this._iconFbo) gl.deleteFramebuffer(this._iconFbo);
    if (this._iconColorTex) gl.deleteTexture(this._iconColorTex);
    if (this._iconDepthRb) gl.deleteRenderbuffer(this._iconDepthRb);
    if (this._iconProgram) gl.deleteProgram(this._iconProgram);
    if (this.shadowFbo) gl.deleteFramebuffer(this.shadowFbo);
    if (this.shadowDepthTex) gl.deleteTexture(this.shadowDepthTex);
    if (this.rootTex) gl.deleteTexture(this.rootTex);
    if (this.fogTex) gl.deleteTexture(this.fogTex);
    if (this.biomeTex) gl.deleteTexture(this.biomeTex);
    if (this.roadTex) gl.deleteTexture(this.roadTex);
    if (this.influenceTex) gl.deleteTexture(this.influenceTex);
    if (this.cityGlowTex) gl.deleteTexture(this.cityGlowTex);
    if (this.snowTrackTex) gl.deleteTexture(this.snowTrackTex);
    if (this._crystalInstVbo) gl.deleteBuffer(this._crystalInstVbo);
    if (this._voltaicInstVbo) gl.deleteBuffer(this._voltaicInstVbo);
    for (const vao of this._crystalVaos.values()) {
      gl.deleteVertexArray(vao);
    }
    this._crystalVaos.clear();
    if (this._ownsTerrainMesh && this.terrainMesh) {
      destroyMesh(gl, this.terrainMesh);
    }
    this.wave2Renderer?.dispose?.();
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

      const isBuilding = Boolean(
        BUILDINGS[key] || modelLibrary?.buildingsByFaction?.[faction]?.[key] || modelLibrary?.buildings?.[key]
      );
      const isUnit = Boolean(
        UNITS[key] || modelLibrary?.unitsByFaction?.[faction]?.[key] || modelLibrary?.units?.[key]
      );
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
          ? [
              {
                id: 1,
                type: key,
                faction,
                x: 16,
                z: 16,
                y: 0,
                yaw: 0,
                built: true,
                buildProgress: 1,
                active: true,
                charge: 0.5,
                poweredOff: Boolean(options.poweredOff),
              },
            ]
          : [],
        units: isUnit
          ? [
              {
                id: 1,
                type: key,
                faction,
                x: 16,
                z: 16,
                y: 0,
                yaw: 0,
                state: options.state || 'idle',
                cargo: 20,
                cargoCap: 35,
                walkPhase: time * 5.0,
                moving: Boolean(options.moving),
                flying: isFlying,
                hoverHeight: isFlying ? 1.6 : 0,
              },
            ]
          : [],
        crystals:
          key === 'viridian' || key === 'voltaic' ? [{ x: 16, z: 16, y: 0, amount: 95, type: key, scale: 1.25 }] : [],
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
