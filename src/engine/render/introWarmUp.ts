/**
 * Match intro warm-up (#104): compile shader programs and upload the signage and wayfinding atlases and the
 * ground layers behind the intro's black curtain, then draw one frame, so frame 0 has no compile or upload hitch.
 */

import type { ComicRenderer, RenderCameraLike } from '../renderer.js';
import { createRendererPrograms, type RenderSimulationLike, type RenderUiStateLike } from './programsAndBuffers.js';

export function warmUpMatchRenderer(
  renderer: ComicRenderer,
  sim: RenderSimulationLike | null | undefined,
  camera: RenderCameraLike,
  uiState: RenderUiStateLike | null = null
): void {
  const gl = renderer.gl;
  if (renderer._contextLost) return;
  if (!renderer._shadersReady || !renderer.programs?.composite) {
    renderer._compileAbort?.abort();
    renderer._compileAbort = null;
    renderer.programs = createRendererPrograms(gl);
    renderer.expansionRenderer?.init?.(renderer.programs);
    renderer.wave2Renderer?.init?.(renderer.programs);
    renderer._shadersReady = true;
  }
  renderer._updateMapDataTextures(sim);
  renderer._updateGroundLayers?.(sim);
  if (renderer.signageAtlas) {
    renderer.signageAtlas.update(sim, renderer._envUniforms, 0);
  }
  if (renderer.signagePass) {
    renderer.signagePass.warmUpWayfindingAtlas(
      sim?.map || renderer.map,
      renderer.signageAtlas?.canvas ?? null,
      renderer.perfRelief?.level ?? 0
    );
  }
  renderer._shadowDirty = true;
  renderer.render(sim, camera, uiState, 0, 1);
  gl.flush?.();
}
