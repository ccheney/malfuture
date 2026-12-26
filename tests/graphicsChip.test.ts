import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vite-plus/test';
import {
  graphicsChipKind,
  graphicsChipName,
  readRendererName,
  type GraphicsChipKind,
} from '../src/engine/graphicsChip.js';
import { graphicsChipLabel } from '../src/ui/graphicsChipLabel.js';

/** What browsers report as the renderer, the kind of chip it is, and the name the settings show. */
const RENDERERS: Array<[renderer: string, kind: GraphicsChipKind, name: string]> = [
  // Chrome, Edge and WebView2 on Windows
  [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'other',
    'NVIDIA GeForce RTX 5080',
  ],
  [
    'ANGLE (AMD, AMD Radeon RX 7900 XTX (0x0000744C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'other',
    'AMD Radeon RX 7900 XTX',
  ],
  [
    'ANGLE (AMD, AMD Radeon RX 7600M XT (0x00007480) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'other',
    'AMD Radeon RX 7600M XT',
  ],
  ['ANGLE (AMD, Radeon RX Vega (0x0000687F) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'other', 'Radeon RX Vega'],
  [
    'ANGLE (AMD, AMD Radeon(TM) Graphics (0x0000164E) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'AMD Radeon(TM) Graphics',
  ],
  [
    'ANGLE (AMD, AMD Radeon 780M Graphics (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'AMD Radeon 780M Graphics',
  ],
  [
    'ANGLE (AMD, AMD Radeon(TM) RX Vega 10 Graphics (0x000015D8) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'AMD Radeon(TM) RX Vega 10 Graphics',
  ],
  [
    'ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'Intel(R) UHD Graphics 770',
  ],
  [
    'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'Intel(R) Iris(R) Xe Graphics',
  ],
  [
    'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'Intel(R) Arc(TM) Graphics',
  ],
  [
    'ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'integrated',
    'Intel(R) Arc(TM) 140V GPU (16GB)',
  ],
  [
    'ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics (0x0000E20B) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'other',
    'Intel(R) Arc(TM) B580 Graphics',
  ],
  [
    'ANGLE (Intel, Intel(R) Iris(R) Xe MAX Graphics (0x00004905) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'other',
    'Intel(R) Iris(R) Xe MAX Graphics',
  ],
  [
    'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'software',
    'Microsoft Basic Render Driver',
  ],
  // Software in Chrome
  [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'software',
    'SwiftShader',
  ],
  ['Google SwiftShader', 'software', 'SwiftShader'],
  // Firefox: one name for a whole family
  [
    'ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar',
    'other',
    'NVIDIA GeForce GTX 980, or similar',
  ],
  [
    'ANGLE (AMD, Radeon R9 200 Series Direct3D11 vs_5_0 ps_5_0), or similar',
    'other',
    'Radeon R9 200 Series, or similar',
  ],
  [
    'ANGLE (AMD, Radeon HD 3200 Graphics Direct3D11 vs_5_0 ps_5_0), or similar',
    'integrated',
    'Radeon HD 3200 Graphics, or similar',
  ],
  [
    'ANGLE (Intel, Intel(R) HD Graphics Direct3D11 vs_5_0 ps_5_0), or similar',
    'integrated',
    'Intel(R) HD Graphics, or similar',
  ],
  [
    'ANGLE (Intel, Intel(R) HD Graphics 400 Direct3D11 vs_5_0 ps_5_0), or similar',
    'integrated',
    'Intel(R) HD Graphics 400, or similar',
  ],
  [
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0), or similar',
    'software',
    'Microsoft Basic Render Driver, or similar',
  ],
  ['llvmpipe, or similar', 'software', 'llvmpipe, or similar'],
  ['Apple M1, or similar', 'other', 'Apple M1, or similar'],
  ['Generic Renderer', 'other', 'Generic Renderer'],
  // Macs and phones
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)', 'other', 'Apple M3 Max'],
  ['ANGLE (AMD, ANGLE Metal Renderer: AMD Radeon Pro 5500M, Unspecified Version)', 'other', 'AMD Radeon Pro 5500M'],
  ['Apple GPU', 'other', 'Apple GPU'],
  ['Adreno (TM) 740', 'other', 'Adreno (TM) 740'],
  // Linux
  [
    'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)',
    'integrated',
    'Mesa Intel(R) UHD Graphics 620 (KBL GT2)',
  ],
  [
    'ANGLE (AMD, AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 17.0.6, DRM 3.57), OpenGL 4.6)',
    'other',
    'AMD Radeon RX 6800 XT (radeonsi, navi21, LLVM 17.0.6, DRM 3.57)',
  ],
  [
    'ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 4070 (0x00002786)), NVIDIA)',
    'other',
    'NVIDIA GeForce RTX 4070',
  ],
  ['ANGLE (Mesa, llvmpipe (LLVM 17.0.6, 256 bits), OpenGL 4.5)', 'software', 'llvmpipe (LLVM 17.0.6, 256 bits)'],
  // Hidden by the browser or an extension
  ['WebKit WebGL', 'other', 'WebKit WebGL'],
  ['', 'other', ''],
];

const RENDERER = 0x1f01;
const UNMASKED = 0x9246;

function fakeGl(renderer: string | null, unmasked?: string | null) {
  let extensionReads = 0;
  const gl = {
    RENDERER,
    getExtension: () => {
      extensionReads++;
      return unmasked === undefined ? null : { UNMASKED_RENDERER_WEBGL: UNMASKED };
    },
    getParameter: (name: number) => (name === RENDERER ? renderer : unmasked),
  };
  return {
    gl: gl as unknown as Parameters<typeof readRendererName>[0],
    extensionReads: () => extensionReads,
  };
}

describe('graphics chip in the settings', () => {
  test('is the name alone when a chip draws', () => {
    expect(graphicsChipLabel(RENDERERS[0][0])).toBe('NVIDIA GeForce RTX 5080');
    expect(graphicsChipLabel('')).toBe('');
  });

  test('says so when the processor draws', () => {
    for (const [renderer, kind, name] of RENDERERS) {
      if (kind === 'software') expect(graphicsChipLabel(renderer)).toBe(`None: drawn in software (${name})`);
    }
  });
});

describe('graphics chip name', () => {
  test.each(RENDERERS)('%s', (renderer, kind, name) => {
    expect(graphicsChipKind(renderer)).toBe(kind);
    expect(graphicsChipName(renderer)).toBe(name);
  });

  test('is read from the extension only where the plain name says nothing', () => {
    const firefox = fakeGl('llvmpipe, or similar', 'never read');
    expect(readRendererName(firefox.gl)).toBe('llvmpipe, or similar');
    expect(firefox.extensionReads()).toBe(0);
    expect(readRendererName(fakeGl('WebKit WebGL', 'Apple GPU').gl)).toBe('Apple GPU');
  });

  test('is empty when the browser hides it or the context is lost', () => {
    expect(readRendererName(fakeGl('WebKit WebGL').gl)).toBe('');
    expect(readRendererName(fakeGl(null, null).gl)).toBe('');
  });
});

test('the chip name does not reach the game state or the network', () => {
  for (const dir of ['src/net', 'src/game', 'api']) {
    for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts')) continue;
      expect(readFileSync(`${dir}/${file}`, 'utf8'), `${dir}/${file}`).not.toMatch(/graphicsChip/);
    }
  }
});
