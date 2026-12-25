/**
 * Which graphics chip draws the game, read from the name the browser gives it.
 *
 * On a PC with two chips the browser may draw on the slow one, or without any, and a page cannot
 * change that. The name stays on this computer: it is shown in the settings and never sent, saved
 * or recorded.
 */

/**
 * `software`: the processor draws. `integrated`: a PC chip that is certainly built into the
 * processor. `other`: everything else, including Apple chips, phones and names that say too little.
 */
export type GraphicsChipKind = 'software' | 'integrated' | 'other';

type RendererSource = Pick<WebGL2RenderingContext, 'getExtension' | 'getParameter' | 'RENDERER'>;

const SOFTWARE =
  /swiftshader|llvmpipe|softpipe|lavapipe|swrast|software rasterizer|software renderer|microsoft basic render/i;

/** Every Intel chip except its graphics cards: Arc with a model number, and Iris Xe MAX. */
const INTEL = /\bintel\b/i;
const INTEL_CARD_OR_UNCLEAR = /\barc\b|\bxe max\b/i;
const INTEL_BUILT_IN_ARC = /\barc(?:\(tm\))? (?:graphics|1\d\d[tv]\b)/i;

/** "Radeon Graphics", "Radeon 780M Graphics", "Radeon Vega 8 Graphics", "Radeon R7 Graphics". */
const RADEON_BUILT_IN =
  /\bradeon(?:\(tm\))?(?: rx)?(?: vega \d{1,2}| r[2-9]| \d{3,4}[ms]| hd 3200)? graphics\b(?! card)/i;

/** The browser's name for the chip, or an empty string when it gives none. */
export function readRendererName(gl: RendererSource): string {
  const name = String(gl.getParameter(gl.RENDERER) ?? '');
  // Firefox puts the real name here and warns about the extension; Chrome and Safari a stand-in.
  if (name && !/^webkit webgl$/i.test(name)) return name;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return (info && String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '')) || '';
}

export function graphicsChipKind(renderer: string): GraphicsChipKind {
  if (SOFTWARE.test(renderer)) return 'software';
  if (RADEON_BUILT_IN.test(renderer)) return 'integrated';
  if (!INTEL.test(renderer)) return 'other';
  return !INTEL_CARD_OR_UNCLEAR.test(renderer) || INTEL_BUILT_IN_ARC.test(renderer) ? 'integrated' : 'other';
}

/** The chip's own name without the driver details: "ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x…) …)". */
export function graphicsChipName(renderer: string): string {
  const similar = /, or similar$/.exec(renderer)?.[0] ?? '';
  let name = renderer.slice(0, renderer.length - similar.length);
  if (/swiftshader/i.test(name)) return 'SwiftShader';
  name = /^ANGLE \([^,]*, (.*)\)$/.exec(name)?.[1] ?? name;
  name = name
    .replace(/^ANGLE Metal Renderer: /, '')
    .replace(/^Vulkan [\d.]+ \((.*)\)(?:, .*)?$/, '$1')
    .replace(/ Direct3D\d.*$/, '')
    .replace(/, (?:Unspecified Version|Version |OpenGL|D3D|or similar).*$/, '')
    .replace(/ \(0x[\da-f]+\)/i, '')
    .replace(/^(\w+) \1\b/, '$1');
  return name.trim() + similar;
}
