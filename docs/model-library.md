# Model library and rendering checks

The editable source is in `src/assets`. Production builds run `bun build-tools/bake-models.ts dist/assets` to create one shared library and five faction galleries. Each file is a gzip-compressed glTF 2.0 binary. Decompress a copy with `gzip -dc dist/assets/models-ironbloom.glb.gz > ironbloom.glb` and open it in a viewer that supports KHR_mesh_quantization. Each rig has a gallery node with a translated mesh per part. The scene extras retain the original pivots, parents, material metadata and shared mesh references.

Each 32-byte model vertex has float32 position at byte 0, normalized signed-byte normal at 12, normalized RGBA8 color at 16, and two custom attributes. The two unsigned shorts at 20 in `_MALFUTURE_PIVOT` store binary16 pivot coordinates. The four at 24 in `_MALFUTURE_SURFACE` hold binary16 values for emissive plus ten times the blink code, specular hatch plus ten times the spin code, faction mask and padding. `_MALFUTURE_EDGE_DISTANCES` is a separate normalized four-short stream. Index 65535 is reserved for primitive restart, so 65535 vertices fit the short format. Terrain and other editable buffers retain their original float layout for partial updates.

## Measurements

The campaign-inclusive library at c6cd3ee9 had 3,778,926 vertices and 1,291,961 triangles. After welding the same 3,133 unique meshes have 2,454,556 vertices and the same triangle count, or 1.900 vertices per triangle. The packed model streams, including ink distances and indices, occupy 105,934,006 bytes before compression. The initial packs contain the skirmish models. The first campaign map or film loads the additional scenery on demand. A distant cut at camera height above 46 omits detached, unlit details below 0.15 world units on 210 meshes. It can remove 12,785 triangles from the complete skirmish library while keeping each connected surface intact.

Run `node tools/bench/model-pack.mjs` after a build. With Chrome 159 on Apple M5 Max, a local run loaded 2,555 skirmish meshes, 1,802,827 vertices and 946,646 triangles. Worker and download time was 187 ms. Creating the model handles on the page took 5.9 ms. Actual GPU transfers are spread across subsequent frames. Network and driver times will vary.

For paired screenshots, use `node tools/compare-render.mjs /path/to/c6cd3ee9 --scenes base,battle,wide,rustClose,restored --check --check-frames 12 --screenshots .review-screenshots/compare --json`. The comparison retains its strict exit code 2 for any pixel change. Hardware shadow filtering, quantization and silhouette sampling change pixels. The 1920×1080 comparison on that device showed the following final-frame errors in RGB levels out of 255. The last column counts pixels with at least one channel differing by more than 16.

| Scene | Mean channel error | Pixels over 16 |
|---|---:|---:|
| Base | 0.30 | 0.73% |
| Battle | 1.00 | 2.26% |
| Wide | 0.68 | 1.30% |
| Rain close-up | 0.47 | 0.93% |
| Restored context | 0.64 | 1.14% |

The battle render dropped from 786 to 657 draws and from 3,708,530 to 1,593,268 submitted triangles. Both builds completed the paired scenes without WebGL errors. These comparisons exercise the development builders and the shared packed upload path. The production worker benchmark exercises the binary packs separately.
