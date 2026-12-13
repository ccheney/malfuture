# Battlefield audio

## Listen and measure

Run `node tools/measure-audio.mjs /tmp/distance.wav` with Chrome installed. The tool renders one impact at three positions in the game's spatial mixer. Each four-second segment starts at the instant of the simulated event. Listen for a close crack on the right, a softer report on the left and a late, broad roll on the right. Leave the playback volume fixed.

The test captures the direct and reflected stereo pairs separately, before faction coloration and mastering. It reports the ratio of their summed squared samples in dB, the first audible sample on each path, combined energy, peak and a brightness proxy derived from successive sample differences. The dedicated distant recording has slight pitch variation. Expect small differences between runs.

| Example Chrome render at camera height 30 | First sound | First reflection | Direct / reflected | RMS level |
| --- | ---: | ---: | ---: | ---: |
| Near | 24 ms | 36 ms | +14.1 dB | −25.7 dBFS |
| Middle | 148 ms | 166 ms | +2.5 dB | −31.0 dBFS |
| Far | 414 ms | 432 ms | −5.2 dB | −32.5 dBFS |

The far event loses about 7 dB in overall level while the balance shifts by about 19 dB toward reflections. These are signal measurements for one sample and path. Perceived distance also depends on the listener and playback equipment. [Kolarik et al. review the contributions of level, spectrum and reverberation to distance perception.](https://link.springer.com/article/10.3758/s13414-015-1015-1)

## Tune the scene

- **Distance.** In `src/engine/acoustics/propagation.ts`, direct pressure approaches inverse distance beyond the source radius. The diffuse send falls more slowly. The cutoff darkens both paths with distance, and obstruction darkens the direct path further. A five-unit near zone and a 480 ms delay ceiling keep feedback playable at RTS scale. The conversion of 1.35 metres per unit is an artistic choice. Interface sounds, orders and speech stay immediate.
- **Direction.** The camera target is the listener. Yaw rotates the right and front axes, and zoom changes effective altitude and focus. Up to four nearby objects use the browser's HRTF. Other objects use stereo pan. The HRTF supplies timing, level and ear-shape cues with a generic listener profile. Individual elevation and front/back judgments can vary. See the [Web Audio spatialization model](https://www.w3.org/TR/webaudio-1.1/#Spatialization) and [review of spatial hearing](https://pmc.ncbi.nlm.nih.gov/articles/PMC7081609/).
- **Terrain.** `field.ts` checks visible terrain heights, structures and props along the path. Two side probes estimate whether sound can get around an obstruction. Hard surfaces favor a brighter, longer response. A hidden tile contributes no geometry. A change of map or viewer releases positional voices. Unexplored districts share a low, centered ambience per bed type with no directional one-shots.
- **Reflections.** `mixer.ts` blends two shared stereo convolution responses. The open response has a 38 ms initial gap and a 0.76 s decay target. The hard-surface response starts at 18 ms and decays over 1.62 s. Each response includes staggered early arrivals, a second return and a diffuse tail. These are synthetic approximations for outdoor maps. Full multi-bounce tracing, indoor room and portal graphs, baked probe volumes and Ambisonics would require additional geometry or playback infrastructure. See [Steam Audio's simulation guide](https://valvesoftware.github.io/steam-audio/doc/unity/guide.html) and [Wwise rooms and portals](https://documentation.help/Wwise-Unity/pg__rooms__portals__tut.html).
- **Motion.** `movementAudio.ts` tracks visible units at roughly eight updates per simulation second. Radial speed shifts pitch, and a rearward bias makes departing engines sound different from approaching ones. A camera jump contributes no Doppler. Check a moving formation from both sides, then pause or change replay team. [Relative motion determines the Doppler shift](https://openstax.org/books/physics/pages/14-3-doppler-effect-and-sonic-booms), while [motion parallax provides distance cues](https://pmc.ncbi.nlm.nih.gov/articles/PMC5910811/).
- **Clarity.** The announcer triggers an extra 4 dB cut centered at 2.7 kHz on the effects bus alongside the existing level duck. Volleys preserve separate directions and get a bounded level increase. Compare a spoken alert over sustained combat with the same alert alone. See [spatial and temporal cues in auditory scene analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3602423/) and [frequency-selective gain control](https://www.fabfilter.com/help/pro-q/using/dynamic-eq).

## Load and visibility checks

`getAudioTelemetry().spatial` reports live objects, HRTF usage, path queries this frame and active distant layers. Objects include short fades and secondary tails, so this count can exceed the number of primary voices. The existing exceptions for critical alerts and input feedback remain in effect.

| Playback load | Normal | First reduction | Second reduction |
| --- | ---: | ---: | ---: |
| Default primary voice budget | 12 | 8 | 6 |
| Moving groups within that budget | 3 | 1 | 0 |
| New path queries per frame | 8 | 3 | 0 |
| New world reflection sends per object | 2 | 1 | 0 |
| New HRTF voices allowed | Up to 4 live | 0 | 0 |

The mixer caches short-lived paths, staggers updates, shares impulse responses and recycles gain and stereo-pan nodes. Each new playback uses a fresh source and reuses the decoded buffer. Movement loops resume from a clock-derived phase. See [Web Audio source lifetime](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode), [perceptual culling and clustering](https://www-sop.inria.fr/reves/Basilic/2008/Tsi08/habilitation_ntsingos.pdf#page=128) and [voice concurrency controls](https://dev.epicgames.com/documentation/unreal-engine/sound-concurrency-reference-guide).

Run `bun run test tests/acoustics.test.ts tests/audioVoice.test.ts tests/gameplayAudio.test.ts` for distance, occlusion, visibility, clustering, movement, arbitration and cleanup checks. The new assets in `assets/sfx` are original ElevenLabs sound effects. `horizon.mp3` adds the distant roll to major impacts. `convoy.mp3` and `turbine.mp3` are continuous ground and air motion loops. The existing faction samples and synthesis remain the source of the initial transients.
