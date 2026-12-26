# Graphics plan: natural surfaces, real light and HDR

This is the plan behind the v1.9.8 picture and a map of the code that draws it. Read it before you change a shader, a render pass or the HDR output.

The game looks like a printed comic: flat bands of colour, ink outlines, warm paper. The plan adds what paint alone cannot show, such as worn metal, soft shade, light in haze and wet streets, without giving up that look.

## Rules

1. **Paint stays paint.** Light is added on top of finished paint in linear light. Where no light falls, a pixel keeps its exact painted colour, on every screen.
2. **The ground never competes with roofs and hulls.** Relief on the ground is weaker than on units and buildings.
3. **Everything is made by code.** There are no image files. Relief comes from the same strokes as the ink, so a crack in the drawing is also a groove in the light.
4. **Nothing unexplored shows.** The screen passes read only what the scene pass drew under the player's own fog of war. The haze pass checks the fog map at every step.
5. **Rendering never changes the match.** No pass writes to the simulation.
6. **Every effect can be left out.** A pass that cannot run returns nothing, and the picture is complete without it.

## The twelve techniques

| Technique | What it does in the game | Where |
| --- | --- | --- |
| Procedural noise | Paints dents, scratches, grime, pinholes, cracks and rain streaks into four tiling 1024 × 1024 layers. | `render/surfaceRelief.ts` |
| Normal mapping | The slopes in those layers lean the surface normal. Tangents come from screen derivatives, so models carry no extra data. | `surfaceDetail.glsl`, `terrainMaterial.glsl`, `terrainCel.frag` |
| Roughness | Bare steel gets a tight hot spot, plaster stays matt, rain polishes streets, glass mirrors the horizon. | `gRough` in `commonLighting.glsl` |
| Ambient occlusion | Darkens corners, seams and the foot of walls. Twelve reads at half size, blurred along surfaces. | `ambientOcclusion.frag` |
| Soft shadows | Crisp where a shadow meets its caster, softer as the drop grows. One 5 × 5 read gives both edges. | `sampleShadowPCF` in `commonLighting.glsl` |
| Subsurface scattering | Leaves and snow glow on the side turned away from the sun, and crystals glow from within. | `gThin` in `commonLighting.glsl`, `crystalInstanced.frag` |
| Planar reflections | Water, puddles and rain-wet paving mirror what stands behind them. The rays walk through the drawn picture. | `reflections.frag` |
| Water caustics | Threads of sunlight drift over shallow beds, and over people and walls in underwater film scenes. | `caustics.glsl`, `wave2Water.frag`, `storyLight.glsl` |
| Fresnel rim light | Edges catch the sky by day and the colour of nearby signs at night. | `computeComicLighting` in `commonLighting.glsl` |
| Volumetric fog | Drifting haze with sunbeams between towers and halos around lamps. Thicker at night, in snow and in rain. | `atmosphere.frag`, `hazeDensity` in `render/screenLight.ts` |
| Emissive bloom | Up to eight halved pictures, blended back from small to large, so a lamp has a tight glow and a wide halo. | `render/bloomChain.ts`, `bloomDown.frag`, `bloomUp.frag` |
| Filmic tone mapping | The ACES 2.0 tone scale, fitted to the range of the screen. Bright light rolls off instead of clipping. | `render/filmCurve.ts`, `displayLight.glsl` |

Shader files are in `src/engine/shaders/`, and `render/` is `src/engine/render/`.

Two of these differ from the textbook version:

- **Reflections** trace the drawn picture instead of rendering the scene again from below. They cost far less and cannot show anything hidden, but something outside the picture cannot be mirrored. There the sky tone takes over.
- **Tone mapping** covers light only. Running the whole picture through the curve would grey the paint and break rule 1.

## Order of a frame

1. Shadow map.
2. Scene: normals and distance, paint, and glow, in three targets. Paint has 10 bits a channel and glow is floating point.
3. Signs, sparks and smoke that should bloom.
4. Bloom chain, then traced light from signs.
5. Screen light: occlusion, reflections and haze.
6. Composite: ink, haze, fog of war, paint finish, light over paint, tone scale.
7. Outlines and effects, straight onto the finished picture (`overlayLight.glsl`).
8. HDR hand-over (`presentFrame`).

## HDR

An HDR screen can show light brighter than paper white. The game uses that room for things that shine: lamps, neon, fire, beams, crystals, glints and bloom. Paint, the HUD, health bars and outlines stay at the brightness they have on a normal screen.

A browser may give the game that range in two ways, and `render/screenOutput.ts` tries them in order:

1. **The WebGL canvas asks for it** through [`drawingBufferToneMapping`](https://chromestatus.com/feature/5424242161221632). The Chrome used for testing did not have it, so the call is made only where the function exists.
2. **A WebGPU canvas shows the finished frame.** WebGPU has had [extended tone mapping](https://developer.chrome.com/blog/new-in-webgpu-129) since Chrome 129. `hdrPresenter.ts` lays such a canvas over the game canvas and copies each frame into it. It ignores the pointer, and if anything fails it is removed and the same picture is still there underneath.

Without either, the canvas is cut off at paper white. The tone scale is then fitted to paper white, so highlights keep their detail.

| Screen and browser | Result |
| --- | --- |
| HDR screen, browser with WebGPU extended tone mapping | Light above paper white, Display P3 colours |
| Wide-gamut screen without HDR | Display P3 colours for light, up to paper white |
| Normal screen | sRGB |

The settings screen reports HDR as active only when the browser has granted light above paper white. A refusal is remembered until the player turns HDR off and on again. A browser whose WebGL canvas cannot hold floating-point colour (`drawingBufferStorage`) gets the normal picture.

HDR was tested only in Chrome on a Mac. The Mac desktop app runs on Apple's web engine, so do not assume it shows HDR because Chrome does.

Shaders read one signed number, the screen range: 0 for a normal canvas, otherwise how many times brighter than paper white the screen can go, negative for sRGB primaries. See `screenRange` in `render/filmCurve.ts`.

## Cost

Measured with `tools/compare-render.mjs` against v1.9.7 on an Apple M5 Max at 1920 × 1080, two page loads, high quality, governor off. Wall time per frame:

| Scene | v1.9.7 | v1.9.8 | Change |
| --- | ---: | ---: | ---: |
| `base` | 2.80 ms | 3.63 ms | +0.83 ms |
| `battle`, 491 units | 5.59 ms | 5.93 ms | +0.33 ms |
| `reveal`, fog of war | 2.67 ms | 3.23 ms | +0.57 ms |

The battle difference is within the noise of the test. CPU time did not change measurably. Other graphics cards were not measured, and a slower one pays more.

- **Shadows were the one expensive part.** The filter was first written as a loop and added 1.4 ms to the battle frame. The same filter written out costs no more than the old one. Relief, roughness and glints were too cheap to measure.
- **HDR** adds the copy of the finished frame: 0.42 ms at 1080p and 0.95 ms at 4K.
- **Start-up on a Mac** is unchanged: 1.55 s to the start button at 20 Mbps. A worker carves the relief after the ink is done, and it reaches the graphics card about 0.3 s later, behind the splash.
- **Start-up on Windows** is longer, because Direct3D compiles eight more shaders. On a GitHub test machine without a graphics card, the first start took 34 to 38 s to the start button instead of 31 to 34 s, and later starts about 8 s instead of 7 s. That machine is far slower than a player's computer. A real Windows graphics card was not measured.
- **Memory** grows by about 21 MB on the graphics card for the relief layers and 16 MB in the page.

### What gives way under load

`perfGovernor.ts` lowers the picture in steps when frames come too slowly.

| Effect | Off at relief level | Also off when |
| --- | ---: | --- |
| Occlusion | 2 | Shadows are off, or quality is low |
| Reflections | 2 | Ray tracing is off, or quality is low |
| Haze | 3 | Quality is low |
| Relief, roughness, rim light | never | |

## Checking a change

```bash
bun run verify:shaders                                   # all 39 shaders compile
node tools/compare-render.mjs <old checkout>             # speed and pixels against another version
node tools/compare-render.mjs <old checkout> --holdout   # night, rain, campaign maps, lost context
node tools/measure-render.mjs rustbasin --warmup --signage   # nothing compiles for the first time in play
node tools/capture-model-lineup.mjs --out /tmp/x --sheet # every unit and building
```

Compare pictures as well as numbers. Look at a base, a battle, a city at night, rain, snow, water and a campaign film, and check units against the ground at the distance people play from.

`tests/displayLight.test.ts` covers the tone scale, the screen range, the HDR hand-over, bloom sizes, haze and relief.

HDR brightness was checked by reading the finished frames, which peak at 2.6 to 4.5 times paper white. It has not been judged by eye on an HDR screen. Do that before tuning it further.

## Left out on purpose

- **A second render of the scene for mirrors.** It would double the geometry work for a few puddles.
- **Temporal smoothing.** Ink lines ghost when frames are blended, and the passes are calm enough with a spatial blur.
- **HDR for the HUD.** Text brighter than paper white is tiring to read.
