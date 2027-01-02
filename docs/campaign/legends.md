# Campaign Legends

## Learning to command a Legend

Each faction’s Legend joins your force in [the fourth mission of Dead Weight](dead-weight/README.md#when-the-legends-join) and deploys with you for the rest of that campaign. Press **0** or click the portrait to select the Legend and center the camera. The dashed circle shows the reach of their passive bonus. You can also choose an ability on the command card. If it needs a target, click a location or visible opponent. Escape cancels targeting.

Legends carry a light sidearm and follow group attack orders against ground and air targets. Their passive bonuses travel with them and affect your other units within 24 tiles. EMP and disruption interrupt these bonuses.

| Legend | Base HP | Passive bonus |
| --- | ---: | --- |
| Forty-Seven | 2,200 | Your troops take 15% less damage from enemies. |
| Pell | 1,850 | Weapons recharge 10% faster. |
| Tik | 1,850 | Units recover 5 HP each second. |
| June | 1,850 | Units recover 6 shield points each second. |
| Aunt Coil | 2,050 | Units move 10% faster. |

When an incoming hit threatens a unit at or below 75% health, Forty-Seven automatically activates **Hold the Line** if ready. Protection rises to 30% for 12 seconds. At or below half health, an incoming shot can also trigger **The Great Gate** if unlocked and ready. Forty-Seven can move at full speed through both effects. Calling either defense early uses the same cooldown.

The briefing suggests a tactic for each battle. Here’s how those early moves pay off later.

| Legend | Early practice | Later in the campaign |
| --- | --- | --- |
| Forty-Seven | Brace beside the copying crew while they recover the firing record. | Use the Great Gate to screen a bridge crossing, then protect the Core carrier at Pentad. |
| Pell | Leave a mirror at the switch to spot approaching Spiders. | Put the mirror on high ground and recall troops before the flood reaches them. |
| Tik | Keep the Mites alive with a heart beside the west fan. | Grow a heart on one bank so you can move Tik to the other breach. |
| June | Take a photograph before your tanks lose their shields. | Time a gunship run so the pilots return to the frame just as the shields reset. |
| Aunt Coil | Bring both Tow-Rigs close enough to repair with one part. | Follow the armor into battle, then protect Coil as she rebuilds a tank from its wreck. |

In the campaign, the signature ability is available from the moment the Legend arrives. Every fallen Legend leaves a Singularity Core that either side can recover after three seconds. At Pentad, only the original Core marked on the map counts toward your mission. Checkpoints preserve the Legend’s condition, active orders, cooldowns and dropped Cores. In a district without a Yard, keep a Sapper alive for field recovery.

## Earning a Legend for Skirmish

Win the ninth mission for that faction with either battle plan. Your first victory determines the memento. Replaying the other ending or resetting the command leaves that first reward intact. Both mementos give you the same abilities.

Start a standard Skirmish as that faction. The Legend deploys at the Yard alongside the regular starting units and uses no population. Press **0** or click the Legend portrait to select and center the camera. A targeted order takes a point on the battlefield. Escape cancels targeting.

| Legend | Field role | Awakened ability |
| --- | --- | --- |
| Forty-Seven | Brace for 12 seconds to reduce incoming damage. Stay near a failing structure to save it from one lethal hit per minute. | Aim the Great Gate toward incoming fire. It absorbs up to 600 damage over 15 seconds while Forty-Seven advances. |
| Pell | Stand still to extend vision. Leave a mirror to watch a route. Send up to six fragile vehicle echoes ahead. | Return to Sender recalls up to five nearby ground units to the mirror after three seconds. Destroying the mirror interrupts the recall. |
| Tik | Moving allies leave healing trails. A listening shell senses movement. Sever the Chorus disrupts enemy support. | Living District grows a destructible heart for 40 seconds. Nearby losses feed a burst of healing. |
| June | Divert power in a shortage, redistribute shields, or record a sighting of a visible opponent. | The 05:17 Photograph restores missing shields after six seconds for surviving units still inside the frame. |
| Aunt Coil | Recover parts from vehicle losses. Unfold a repair workshop or help a badly damaged vehicle get away. | Good as New rebuilds a nearby friendly wreck in 12 seconds with 40% hull for half its Alloy cost. Salvaging the pile interrupts the work. |

## The Core wager

In Skirmish, you start with the ordinary abilities. To unlock the signature ability, bring your Legend close to a completed, powered Yard or Resonance Lab with a socketed Singularity Core. Confirm **Awaken**. Movement, damage, disruption, or losing access to the socket interrupts the 20-second process. Until it completes the Core stays in the vault.

The bound Core leaves the vault count and stops contributing to Ascendance. The Legend gains 20% maximum health and its signature ability. The Core gives off no beacon while bound. Enemies need normal vision to see the Legend.

With Cores enabled, every Legend drops one Core when killed. An awakened Legend drops the same Core it bound. An ordinary Legend leaves a new one. The dropped Core lights up on the map and either side can claim it after three seconds. Recovery always returns the Legend in ordinary form.

Bring a friendly Sapper close to the recovery marker for eight seconds or rebuild at the Yard after 90 seconds for 450 VTX. Cooldowns survive recovery.

## Multiplayer and replay

A multiplayer host can opt in with **Campaign Legends** in standard Skirmish. The option defaults off. The host associates the peer’s reported mementos with that peer’s resolved faction and seat. Local campaign progress is trusted, as there is no server-side progression authority. A client cannot request a different seat’s Legend through the ability command.

Replays use the recorded match configuration. Saves, keyframes, and deltas carry live Legend state including pending channels, Core identity and recovery. Run `bun run test tests/legends.test.ts` for the targeted simulation and transport checks.

## English radio and ability sounds

[Compare the campaign and Skirmish performances](audio-auditions/campaign-and-legends.mp3). Each pair starts with the campaign voice. Tik’s two Skirmish readings use the same take so you can compare the normal and awakened chorus.

[Listen to the 31-second cast reel](audio-auditions/legends.mp3). Forty-Seven opens, followed by Pell at 0:06, Tik at 0:11, June at 0:17, and Aunt Coil at 0:23. The shared Core chime closes the reel.

The bank in `assets/sfx/legends/` uses the campaign cast. Selection alternates between two short lines per character, with an 18-second cooldown. Finishing Awakening and activating the signature ability each have their own line. A shared Core chime marks the transfer. Each faction also has a distinct ability sound.

| Legend | ElevenLabs voice | Vocal treatment | Ability sound |
| --- | --- | --- | --- |
| Forty-Seven | Brian | 91 Hz gate voice, 27% machine return | Gate stops and pneumatic release |
| Pell | Matilda | 147 Hz courier voice, 20.5% machine return | Split prism ping |
| Tik | Jessica | 60% of the insect layers, rising to the full Chitin chorus while awakened | Wing flutter and shell clicks |
| June | Sarah | 163 Hz faceplate voice, 20.3% machine return | Lens iris and bell |
| Aunt Coil | Allison | 115 Hz cab radio, 24.4% machine return under the Southern drawl | Garage ratchet and ignition |

Four voices use the carrier and mix levels in the [campaign dialogue records](../../assets/sfx/voices/en/campaign/provenance.json). Tik keeps Jessica’s performance under the [Chitin narration treatment](voice-casting.md#chitin-covenant-narration). Both selection lines have two mixes of the same takes. Awakening and Living District use the full chorus. Losing the Core restores the lighter mix when Tik returns.

The mix keeps each performance at its original speed. The voice and effects buses use separate masters around −17.5 and −24 LUFS respectively. Announcements take precedence over Legend speech. The bank is preloaded for the local player only and uses the existing volume and voice controls.

The recording IDs, prompts and trims are in `tools/voice-scripts/legends.json`. To render the mixes from the original ElevenLabs files, name each file after its generation ID with the .mp3 extension and run `python3 tools/master-legend-audio.py /path/to/originals`. The tool applies the five character vocoders and checks encoded loudness and true peak. No service connection is used during gameplay.
