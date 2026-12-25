# Battlefield audio

## What reaches the listener

The listener sits at the camera target. Yaw rotates the front and right axes. Zoom controls effective altitude, stereo width and how much local machinery comes forward. Each player, replay team and spectator uses the same fog view as the renderer.

| What the viewer knows | What plays | Range in world units |
| --- | --- | --- |
| In sight or full spectator vision | Individual, positioned events with faction sound, moving sources and terrain reflections | Depends on the cue |
| Explored, currently out of sight | Muffled battle texture with broad left, center or right placement | Under 92 |
| Unexplored black terrain | A diffuse low rumble centered equally in both channels | Under 56 |

Two primary combat events within 1.25 seconds can open the shroud layer. A three-hertz time grid, gradual onset and independent sample phase separate the roll from shot timing. The layer carries no source coordinates, facing, unit identity, faction or per-shot volume. Moving the camera can still tell the player that a battle is within hearing range. This is intentional.

The background mix reads the existing event stream. It cannot trigger pings, alerts, captions, battle music or vision. A visible beam endpoint has its own cue, so it does not also advertise the hidden origin. Ordinary hidden movement, gathering and repairs stay silent. Only visible tiles contribute terrain and building information. A viewer change, seek, pause, mute or long camera jump clears the battle bed.

## Announcements

Voices play by default. **Settings → Game & Audio → Audio Mixer → Disable Voices** stops the current line, clears pending lines and remembers the choice. Notices still appear at the lower left even with subtitles off. Music, sound effects and local voice commands have independent controls.

- Routine speech starts at most twice per 15 seconds, with a separate 16-second gap between production callouts. Combat, core and critical warnings have their own priorities.
- Core pickups and drops share a 20-second quiet period. Swapping the core again during that period extends it. Securing a core has a separate callout. The pickup and drop effects share a five-second gap.
- The latest handoff updates the existing notice near that fight. When a repeat map ping is suppressed, the HUD can still show a visible handoff or a friendly recovery. It never adds a new global ping for that fallback.

## Mix priorities

- **Orders** play immediately. Speech ducks effects and music, including cuts around 2.7 kHz and 2.35 kHz respectively. The local 64-event queue sheds routine work and secondary hits before announcements. See the [research on auditory scene analysis](https://pmc.ncbi.nlm.nih.gov/articles/PMC3602423/) and [frequency-selective gain control](https://www.fabfilter.com/help/pro-q/using/dynamic-eq).
- **Routine work** stays near the base. Salvage crawlers and harvesters never trigger the vehicle start sound. Their engine loops have a 28-unit range, a slower fade-in and a lower level. Gathering uses two metal-shuffle takes, distinct from repair welding. Many sparks can share one audible pickup.
- **Combat** keeps a short armor hit distinct from a full destruction. At decode time, `transients.ts` measures the loudest 100 ms of each combat take using frequency-weighted energy, bounds gain against the peak and removes excess leading and trailing silence. During dense firing, the mixer reduces secondary accents and reserves more of the available level for large events. It preserves the faction EQ and chooses a different take on each rotation.
- **Ambient beds** retain map and weather character. Unexplored districts share a centered, low-pass bed by type. Local one-shots and directional placement require exploration. A high-pass filter keeps subsonic wind out of the compressor.

| Repeated action | Minimum interval | Local range |
| --- | ---: | ---: |
| Scrap gathering | 6 s | 24 |
| Crystal gathering | 4.5 s | 24 |
| Unloading | 3.25 s | 28 |
| Welding | One active recording, then a 3.5 s gap | 28 |
| Non-worker ground vehicle starting | 6.5 s | 36 |
| Aircraft starting | 7 s | 44 |
| Brief air rush | 2.7 s | Visible pass within 6.5 |

### Listening checks

Keep the output level fixed. Start with the music off. Center the camera over a working smelter and refinery, listen through several deliveries, and zoom out. With music on, compare the intelligibility of one faction transmission alone and during a dense fight. Switch replay teams while the battle is active and check for any stale sounds.

The following are integrated loudness measurements from ten-second Chrome renders, using the same event sequences and camera height 32 with isolated effects. The starting point was commit `c1448ca1`. Expect different levels with other unit compositions, listening positions and camera heights.

| Test scene | Earlier mix | Revised mix |
| --- | ---: | ---: |
| One working crawler | −24.5 LUFS | −43.9 LUFS |
| Nine workers plus processing facilities | −20.8 LUFS | −41.5 LUFS |
| 80-unit skirmish | −12.3 LUFS | −16.8 LUFS |

## Spatial processing

**Distance.** In `src/engine/acoustics/propagation.ts`, direct pressure approaches inverse distance beyond a finite source radius. The diffuse send falls more slowly. Air absorption darkens both paths. The direct sound loses additional high frequencies behind an obstruction. The scale is 1.35 acoustic metres per world unit with a five-unit near zone and a 480 ms delay ceiling. Heavy events can add a midrange canyon return and a far, lower rumble. [Kolarik et al. review the contributions of level, spectrum and reverberation to distance perception.](https://link.springer.com/article/10.3758/s13414-015-1015-1)

**Direction and motion.** The browser's generic head-related transfer function (HRTF) provides timing, level and ear-shape cues for up to four nearby objects. Other sources use stereo pan. Group size increases apparent width. Movement uses interpolated positions, bounded listener-relative Doppler and a modest rearward engine bias. Large camera jumps produce no Doppler. A flyby needs two visible observations and uses neither the launch point nor the target. See [Web Audio spatialization](https://www.w3.org/TR/webaudio-1.1/#Spatialization), [spatial hearing](https://pmc.ncbi.nlm.nih.gov/articles/PMC7081609/), [Doppler shift](https://openstax.org/books/physics/pages/14-3-doppler-effect-and-sonic-booms) and [auditory motion parallax](https://pmc.ncbi.nlm.nih.gov/articles/PMC5910811/).

**Terrain.** `field.ts` traces visible height and occupancy grids. Ridges, structures and props have different transmission losses. Two side probes estimate edge diffraction. A visible opening can pull the residual image toward that side. Wetness increases reflection strength. Snow damps the return, and the wind component along the path shifts arrival slightly. These are artistic approximations.

**Reflections.** `reflections.ts` scans four directions from the listener on demand, up to 12 tiles each. For a major nearby event, it mirrors the source across candidate surfaces and rechecks the bounce points. A street can produce two directional returns and one longer path between opposite walls. Fixed delay lines at 12 ms intervals avoid pitch jumps. Two shared stereo convolvers blend the late field. Open terrain uses a 38 ms initial gap and a 0.76 s decay target. Hard surfaces use 18 ms and 1.62 s.

This outdoor model uses axis-aligned surfaces, short-lived local probes and stereo output. It does not solve arbitrary multi-bounce paths, indoor rooms and portals or a full Ambisonic field. Front/back and elevation judgments can vary with the listener. Related reading includes [Steam Audio's simulation guide](https://valvesoftware.github.io/steam-audio/doc/unity/guide.html), [Wwise rooms and portals](https://documentation.help/Wwise-Unity/pg__rooms__portals__tut.html) and [Begault on spatial hearing and early reflections](https://human-factors.arc.nasa.gov/publications/Begault_2000_3d_Sound_Multimedia.pdf#page=102).

## Reproduce the distance check

Run `node tools/measure-audio.mjs /tmp/distance.wav` with Chrome installed. Each four-second segment starts at the simulated event. Listen for a close crack on the right, a softer report on the left and a late, broad roll to the right.

The tool measures separate direct and reflected stereo pairs in the spatial graph before faction EQ and mastering. It reports the ratio of summed squared samples in dB, the first audible sample on each path, total energy, peak and a brightness proxy derived from successive sample differences. The additional recordings have slight pitch variation.

| Example render at camera height 30 | First sound | First reflection | Direct / reflected | RMS level |
| --- | ---: | ---: | ---: | ---: |
| Near | 24 ms | 36 ms | +14.0 dB | −25.7 dBFS |
| Middle | 148 ms | 166 ms | +2.4 dB | −30.9 dBFS |
| Far | 414 ms | 432 ms | −5.3 dB | −32.2 dBFS |

## Loading

Nothing loads for a channel the player has turned off, by mute, by its own volume or by master volume. Effects, voices and ambience are one channel and music is the other. Turning a channel on loads it then, with synthesized effects standing in until the recordings arrive. One take of every sound loads before the variations, and a sound the game wanted to play and did not have goes to the front. Muted captions take their timing from `src/engine/voiceClipLengths.json`. Run `node tools/measure-voice-clips.mjs` after changing a recording.

A lost connection or a server error is retried, first after 1.2 s and at most 15 s apart, and at once when the browser reports that it is back online. A request that has sent nothing for 30 s is given up and asked for again. A file the server does not have is not asked for again. Music that should be playing but has neither moved nor loaded for 20 s is started again. In a hidden tab with both channels off, the audio context and the music stop until the tab returns or a channel is turned on.

`tests/audioLoading.test.ts` runs random mixes of mutes, sliders, outages, hidden tabs, maps, factions and languages, then checks that every channel plays. `AUDIO_ROUNDS=4000` runs more of them, and `AUDIO_FIRST` picks the first round, so a failing round can be repeated.

## Load checks

Run `node tools/measure-battle-audio.mjs` for a live Chrome stress test. It moves 400 additional units through a camera pan, offers 50 simultaneous volleys to the mixer, records the cost of selection and scheduling, and checks that the voices and spatial routes drain. Counts are measured before critical UI feedback, which has its own exceptions. An unsupported underrun counter is reported as null.

| Playback load | Normal | First reduction | Second reduction |
| --- | ---: | ---: | ---: |
| Default primary voice budget | 12 | 8 | 6 |
| Moving groups within that budget | 3 | 1 | 0 |
| New direct path queries per frame | 8 | 3 | 0 |
| New discrete reflection sends | Up to 8 live | 0 | 0 |
| New HRTF voices | Up to 4 live | 0 | 0 |
| World convolution sends per new object | 2 | 1 | 0 |
| Background battle loops | 2 | 2 | 1 |

`getAudioTelemetry().spatial` includes live objects, HRTF usage, direct queries, early returns and distance layers. Objects include short fades and secondary tails, so this count can exceed the primary voice budget. Gain and stereo pan nodes are recycled. Started sources are single-use. Decoded buffers and convolution responses are shared. Effects up to 2.6 seconds and the loops stay decoded. Longer effects and all voice lines keep only their first 0.75 seconds decoded; that part starts at once and the rest is decoded while it plays (`src/engine/packedClips.ts`). Motor loops resume from a clock-derived phase and fade automatically if frame delivery stops. See [Web Audio source lifetime](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode), [perceptual culling and clustering](https://www-sop.inria.fr/reves/Basilic/2008/Tsi08/habilitation_ntsingos.pdf#page=128) and [voice concurrency controls](https://dev.epicgames.com/documentation/unreal-engine/sound-concurrency-reference-guide).

The new motion, battle and pickup recordings in `assets/sfx` use original ElevenLabs material, edited and layered with existing game recordings. Playback uses the packaged files and Web Audio.
