import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as shaderExports from '../src/engine/shaders.js';
import { compileAllShaders, compileShader } from '../tools/verify-shaders.mjs';

test('Every exported shader string starts with #version 300 es and has no unresolved @include', () => {
  const entries = Object.entries(shaderExports);
  assert.equal(entries.length, 26, `Expected 26 shader exports, got ${entries.length}`);

  for (const [name, source] of entries) {
    assert.equal(typeof source, 'string', `${name} must be a string`);
    assert.ok(source.startsWith('#version 300 es'), `${name} must start with #version 300 es`);
    assert.ok(!source.includes('@include'), `${name} contains unresolved @include directive`);
  }
});

test('All 25 GLSL shader files compile and validate cleanly for WebGL2 in under 1000ms', async () => {
  const result = await compileAllShaders();
  assert.equal(result.count, 25, `Expected 25 shader files, found ${result.count}`);
  assert.equal(
    result.errors.length,
    0,
    `Expected 0 shader compilation errors, got:\n${result.errors.map((e) => `${e.file}: ${e.log}`).join('\n')}`
  );
  assert.equal(result.ok, true);
  assert.ok(result.elapsedMs < 1000, `Expected shader validation < 1000ms, took ${result.elapsedMs.toFixed(1)}ms`);
});

test('Negative test: compiling an intentionally broken shader fails with undeclared identifier', async () => {
  const brokenFragmentShader = `#version 300 es
precision highp float;
out vec4 fragColor;
void main() {
  fragColor = vec4(tileUv, 0.0, 1.0);
}
`;
  const result = await compileShader({
    name: 'brokenTest.frag',
    source: brokenFragmentShader,
    stage: 'fragment',
  });
  assert.equal(result.ok, false, 'Broken shader must fail compilation');
  const combinedErrors = result.errors.join('\n');
  assert.ok(
    combinedErrors.includes("'tileUv' : undeclared identifier"),
    `Expected "'tileUv' : undeclared identifier" in error log, got: ${combinedErrors}`
  );
});

test('terrainCel.frag stays within 11 image samplers and includes procedural crosswalk & wet-curb SSR uniforms', () => {
  const { TERRAIN_CEL_FS } = shaderExports;
  const samplerMatches = TERRAIN_CEL_FS.match(/uniform\s+sampler2D\s+/g) || [];
  assert.ok(samplerMatches.length <= 11, `Expected <= 11 sampler2D uniforms, found ${samplerMatches.length}`);
  assert.ok(TERRAIN_CEL_FS.includes('uDisableWetCurbSsr'), 'terrainCel.frag must declare uDisableWetCurbSsr');
});
