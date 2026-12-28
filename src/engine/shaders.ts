/**
 * GLSL ES 3.00 shader sources for MALFUTURE's Moebius / Ligne-Claire MRT pipeline:
 *  - Shadow depth (static/dynamic + instanced props)
 *  - Terrain cel shader with subterranean Vitrix root veins, animated acid river & Fog of War
 *  - Mesh cel shader with triplanar panel-ink seams, faction masking, cross-hatching & hit flash
 *  - Instanced environment prop shader (trees, bushes, megacity towers, neon signs, pipes, rocks)
 *  - Instanced crystal spire shader with faceted cel highlights & selective RT2 bloom
 *  - Bloom chain, ambient occlusion, reflections and lit haze, each at a fraction of the screen's size
 *  - Responsive Sobel ink + light over warm comic paper composite, through the ACES 2.0 tone scale
 *  - Transparent FX overlay (projectiles, orbital catalyst beam, hover shadows, waypoints, placement)
 */

import commonUbo from './shaders/commonUbo.glsl?raw';
import commonLighting from './shaders/commonLighting.glsl?raw';
import shadowDepthVs from './shaders/shadowDepth.vert?raw';
import shadowDepthFs from './shaders/shadowDepth.frag?raw';
import shadowInstancedVs from './shaders/shadowInstanced.vert?raw';
import shadowMatrixInstancedVs from './shaders/shadowMatrixInstanced.vert?raw';
import terrainCelVs from './shaders/terrainCel.vert?raw';
import worldRim from './shaders/worldRim.glsl?raw';
import terrainMaterial from './shaders/terrainMaterial.glsl?raw';
import terrainCelFs from './shaders/terrainCel.frag?raw';
import worldRimFs from './shaders/worldRim.frag?raw';
import meshCelBody from './shaders/meshCelBody.glsl?raw';
import meshCelVs from './shaders/meshCel.vert?raw';
import meshCelFs from './shaders/meshCel.frag?raw';
import meshCelInstancedVs from './shaders/meshCelInstanced.vert?raw';
import meshCelInstancedFs from './shaders/meshCelInstanced.frag?raw';
import propInstancedVs from './shaders/propInstanced.vert?raw';
import propInstancedFs from './shaders/propInstanced.frag?raw';
import crystalInstancedVs from './shaders/crystalInstanced.vert?raw';
import crystalInstancedFs from './shaders/crystalInstanced.frag?raw';
import fullscreenVs from './shaders/fullscreen.vert?raw';
import bloomDownFs from './shaders/bloomDown.frag?raw';
import bloomUpFs from './shaders/bloomUp.frag?raw';
import caustics from './shaders/caustics.glsl?raw';
import displayLight from './shaders/displayLight.glsl?raw';
import screenSpace from './shaders/screenSpace.glsl?raw';
import ambientOcclusionFs from './shaders/ambientOcclusion.frag?raw';
import reflectionsFs from './shaders/reflections.frag?raw';
import atmosphere from './shaders/atmosphere.glsl?raw';
import atmosphereFs from './shaders/atmosphere.frag?raw';
import edgeSmoothingFs from './shaders/edgeSmoothing.frag?raw';
import rtGiFs from './shaders/rtGi.frag?raw';
import rtBlurFs from './shaders/rtBlur.frag?raw';
import compositeFs from './shaders/composite.frag?raw';
import smokeMarch from './shaders/smokeMarch.glsl?raw';
import smokeVolumeFs from './shaders/smokeVolume.frag?raw';
import lens from './shaders/lens.glsl?raw';
import spaceSky from './shaders/spaceSky.glsl?raw';
import fxOverlayVs from './shaders/fxOverlay.vert?raw';
import groundMarkers from './shaders/groundMarkers.glsl?raw';
import combat from './shaders/combat.glsl?raw';
import unitStatus from './shaders/unitStatus.glsl?raw';
import satScan from './shaders/satScan.glsl?raw';
import lampCadence from './shaders/lampCadence.glsl?raw';
import overlayLight from './shaders/overlayLight.glsl?raw';
import paintedEdges from './shaders/paintedEdges.glsl?raw';
import surfaceDetail from './shaders/surfaceDetail.glsl?raw';
import storyLight from './shaders/storyLight.glsl?raw';
import unitFinish from './shaders/unitFinish.glsl?raw';
import buildingLight from './shaders/buildingLight.glsl?raw';
import fracture from './shaders/fracture.glsl?raw';
import celEffects from './shaders/celEffects.glsl?raw';
import cataclysm from './shaders/cataclysm.glsl?raw';
import singularity from './shaders/singularity.glsl?raw';
import liquid from './shaders/liquid.glsl?raw';
import blast from './shaders/blast.glsl?raw';
import fxOverlayFs from './shaders/fxOverlay.frag?raw';
import ionStormFs from './shaders/ionStorm.frag?raw';
import unitOutlineScreen from './shaders/unitOutlineScreen.frag?raw';
import unitOutlineVs from './shaders/unitOutline.vert?raw';
import unitOutlineFs from './shaders/unitOutline.frag?raw';
import unitOutlineInstancedVs from './shaders/unitOutlineInstanced.vert?raw';
import unitOutlineInstancedFs from './shaders/unitOutlineInstanced.frag?raw';
import wave2WaterVs from './shaders/wave2Water.vert?raw';
import wave2WaterFs from './shaders/wave2Water.frag?raw';
import wave2HexDomeVs from './shaders/wave2HexDome.vert?raw';
import wave2HexDomeFs from './shaders/wave2HexDome.frag?raw';
import wave2FxFs from './shaders/wave2Fx.frag?raw';
import signageVs from './shaders/signage.vert?raw';
import signageFs from './shaders/signage.frag?raw';

const resolvedCommonLighting = commonLighting.replace('// @include ./commonUbo.glsl', `\n${commonUbo}`);

function withCommonLighting(src: string): string {
  return src
    .replace('// @include ./meshCelBody.glsl', meshCelBody)
    .replace('// @include ./lampCadence.glsl', lampCadence)
    .replace('// @include ./buildingLight.glsl', buildingLight)
    .replace('// @include ./surfaceDetail.glsl', surfaceDetail)
    .replace('// @include ./unitFinish.glsl', unitFinish)
    .replace('// @include ./storyLight.glsl', storyLight)
    .replace('// @include ./caustics.glsl', caustics)
    .replace('// @include ./paintedEdges.glsl', paintedEdges)
    .replace('// @include ./screenSpace.glsl', screenSpace)
    .replace('// @include ./displayLight.glsl', displayLight)
    .replace('// @include ./overlayLight.glsl', overlayLight)
    .replace('// @include ./atmosphere.glsl', atmosphere)
    .replace('// @include ./commonLighting.glsl', `\n${resolvedCommonLighting}`)
    .replace('// @include ./commonUbo.glsl', `\n${commonUbo}`);
}

export const SHADOW_DEPTH_VS: string = shadowDepthVs;
export const SHADOW_DEPTH_FS: string = shadowDepthFs;
export const SHADOW_INSTANCED_VS: string = shadowInstancedVs;
export const SHADOW_MATRIX_INSTANCED_VS: string = shadowMatrixInstancedVs;
export const TERRAIN_CEL_VS: string = withCommonLighting(terrainCelVs);
export const TERRAIN_CEL_FS: string = withCommonLighting(terrainCelFs).replace(
  '// @include ./terrainMaterial.glsl',
  terrainMaterial
);
export const WORLD_RIM_FS: string = withCommonLighting(worldRimFs)
  .replace('// @include ./terrainMaterial.glsl', terrainMaterial)
  .replace('// @include ./worldRim.glsl', worldRim);
export const MESH_CEL_VS: string = withCommonLighting(meshCelVs);
export const MESH_CEL_FS: string = withCommonLighting(meshCelFs).replace('// @include ./fracture.glsl', fracture);
export const MESH_CEL_INSTANCED_VS: string = withCommonLighting(meshCelInstancedVs);
export const MESH_CEL_INSTANCED_FS: string = withCommonLighting(meshCelInstancedFs).replace(
  '// @include ./fracture.glsl',
  fracture
);
export const PROP_INSTANCED_VS: string = withCommonLighting(propInstancedVs);
export const PROP_INSTANCED_FS: string = withCommonLighting(propInstancedFs);
export const CRYSTAL_INSTANCED_VS: string = withCommonLighting(crystalInstancedVs);
export const CRYSTAL_INSTANCED_FS: string = withCommonLighting(crystalInstancedFs);
export const FULLSCREEN_VS: string = fullscreenVs;
export const BLOOM_DOWN_FS: string = withCommonLighting(bloomDownFs);
export const BLOOM_UP_FS: string = bloomUpFs;
export const AMBIENT_OCCLUSION_FS: string = withCommonLighting(ambientOcclusionFs);
export const REFLECTIONS_FS: string = withCommonLighting(reflectionsFs);
export const ATMOSPHERE_FS: string = withCommonLighting(atmosphereFs);
export const EDGE_SMOOTHING_FS: string = edgeSmoothingFs;
export const RT_GI_FS: string = withCommonLighting(rtGiFs);
export const RT_BLUR_FS: string = rtBlurFs;
export const SMOKE_VOLUME_FS: string = withCommonLighting(smokeVolumeFs).replace(
  '// @include ./smokeMarch.glsl',
  smokeMarch
);
export const COMPOSITE_FS: string = withCommonLighting(compositeFs)
  .replace('// @include ./lens.glsl', lens)
  .replace('// @include ./spaceSky.glsl', spaceSky)
  .replace('// @include ./smokeMarch.glsl', smokeMarch);
export const FX_OVERLAY_VS: string = withCommonLighting(fxOverlayVs);
export const FX_OVERLAY_FS: string = withCommonLighting(fxOverlayFs)
  .replace('// @include ./groundMarkers.glsl', groundMarkers)
  .replace('// @include ./celEffects.glsl', celEffects)
  .replace('// @include ./blast.glsl', blast)
  .replace('// @include ./cataclysm.glsl', cataclysm)
  .replace('// @include ./singularity.glsl', singularity)
  .replace('// @include ./liquid.glsl', liquid)
  .replace('// @include ./satScan.glsl', satScan)
  .replace('// @include ./unitStatus.glsl', unitStatus)
  .replace('// @include ./combat.glsl', combat);
export const ION_STORM_FS: string = withCommonLighting(ionStormFs);
export const UNIT_OUTLINE_SCREEN_FS = withCommonLighting(unitOutlineScreen).replace('// @include ./lens.glsl', lens);
export const UNIT_OUTLINE_VS: string = withCommonLighting(unitOutlineVs);
export const UNIT_OUTLINE_FS: string = withCommonLighting(unitOutlineFs);
export const UNIT_OUTLINE_INSTANCED_VS: string = withCommonLighting(unitOutlineInstancedVs);
export const UNIT_OUTLINE_INSTANCED_FS: string = withCommonLighting(unitOutlineInstancedFs);

// ============================================================================
// Wave 2 Overhaul Shaders: Moebius Water/Ford, Aegis Hex Domes, Extended FX
// ============================================================================

export const WAVE2_WATER_VS: string = withCommonLighting(wave2WaterVs);
export const WAVE2_WATER_FS: string = withCommonLighting(wave2WaterFs);
export const WAVE2_HEX_DOME_VS: string = withCommonLighting(wave2HexDomeVs);
export const WAVE2_HEX_DOME_FS: string = withCommonLighting(wave2HexDomeFs);
export const WAVE2_FX_VS: string = FX_OVERLAY_VS;
export const WAVE2_FX_FS: string = withCommonLighting(wave2FxFs)
  .replace('// @include ./groundMarkers.glsl', groundMarkers)
  .replace('// @include ./celEffects.glsl', celEffects);
export const SIGNAGE_VS: string = withCommonLighting(signageVs);
export const SIGNAGE_FS: string = withCommonLighting(signageFs);
