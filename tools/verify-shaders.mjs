import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { formatDiagnostic, stageOf, validate } from '@moreplease/glslang';

const SHADERS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/engine/shaders');
const INCLUDE_RE = /^[ \t]*\/\/[ \t]*@include[ \t]+(\S+)[ \t]*$/gm;

/**
 * Resolve `// @include ./<file>` directives inside a GLSL shader source.
 * @param {string} source
 * @param {string} shadersDir
 * @returns {string}
 */
export function resolveShaderIncludes(source, shadersDir = SHADERS_DIR) {
  let out = source;
  for (let pass = 0; pass < 4; pass++) {
    INCLUDE_RE.lastIndex = 0;
    if (!INCLUDE_RE.test(out)) break;
    INCLUDE_RE.lastIndex = 0;
    out = out.replace(INCLUDE_RE, (match, relPath) => {
      const targetPath = path.resolve(shadersDir, relPath);
      if (!fs.existsSync(targetPath)) {
        throw new Error(`Missing shader include "${relPath}" resolved to "${targetPath}"`);
      }
      return fs.readFileSync(targetPath, 'utf8');
    });
  }
  return out;
}

/**
 * Validate a single GLSL ES 3.00 shader source against WebGL2 rules via glslang.
 * @param {{ name: string, source: string, stage?: 'vertex' | 'fragment' }} shader
 * @returns {Promise<{ ok: boolean, name: string, errors: string[], diagnostics: import('@moreplease/glslang').Diagnostic[] }>}
 */
export async function compileShader({ name, source, stage = stageOf(name) }) {
  if (stage !== 'vertex' && stage !== 'fragment') {
    throw new Error(`Unable to determine shader stage for "${name}"`);
  }
  const result = await validate([{ name, source, stage }], { target: 'webgl2' });
  const errorDiagnostics = result.diagnostics.filter((d) => d.severity === 'error');
  const ok = result.ok && errorDiagnostics.length === 0;
  return {
    ok,
    name,
    diagnostics: result.diagnostics,
    errors: result.diagnostics.map(formatDiagnostic),
  };
}

/**
 * Load and compile every `.vert` and `.frag` shader in `src/engine/shaders/`.
 * @param {string} shadersDir
 * @returns {Promise<{ ok: boolean, count: number, elapsedMs: number, files: string[], errors: { file: string, log: string }[] }>}
 */
export async function compileAllShaders(shadersDir = SHADERS_DIR) {
  if (!fs.existsSync(shadersDir)) {
    throw new Error(`Shader directory does not exist: ${shadersDir}`);
  }

  const files = fs
    .readdirSync(shadersDir)
    .filter((file) => file.endsWith('.vert') || file.endsWith('.frag'))
    .sort();

  if (files.length === 0) {
    throw new Error(`No .vert or .frag shader files found in ${shadersDir}`);
  }

  const startMs = performance.now();
  const errors = [];

  for (const file of files) {
    const rawSource = fs.readFileSync(path.join(shadersDir, file), 'utf8');
    const source = resolveShaderIncludes(rawSource, shadersDir);
    const res = await compileShader({ name: file, source });
    if (!res.ok) {
      errors.push({
        file,
        log: res.errors.join('\n') || 'Unknown glslang validation failure',
      });
    }
  }

  const elapsedMs = performance.now() - startMs;
  return {
    ok: errors.length === 0,
    count: files.length,
    elapsedMs,
    files,
    errors,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  try {
    const result = await compileAllShaders();
    const ms = result.elapsedMs.toFixed(1);
    if (!result.ok) {
      for (const err of result.errors) {
        console.error(`Shader compilation failed in ${err.file}:\n${err.log}`);
      }
      console.error(`Verified ${result.count} shaders with ${result.errors.length} failure(s) in ${ms}ms.`);
      process.exit(1);
    }
    console.log(`Compiled and validated ${result.count} WebGL2 shaders in ${ms}ms.`);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
