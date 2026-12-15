# Campaign Legends in Skirmish

Finish all nine missions and complete The Last Lift with a faction to unlock its Legend on that profile. Either passenger choice counts. Existing completed profiles qualify. Resetting a command keeps its first memento. A memento changes the model and the name on the command card. Both versions have identical abilities.

Start a standard Skirmish as that faction. The Legend deploys at the Yard alongside the regular starting units and uses no population. Press **0** or click the Legend portrait to select and center the camera. A targeted order takes a point on the battlefield. Escape cancels targeting.

| Legend | Field role | Awakened ability |
| --- | --- | --- |
| Forty-Seven | Brace for 12 seconds to reduce incoming damage. Stay near a failing structure to save it from one lethal hit per minute. | Aim the Great Gate toward incoming fire. It absorbs up to 600 damage over 15 seconds while Forty-Seven advances at half speed. |
| Pell | Stand still to extend vision. Leave a mirror to watch a route. Send up to six fragile vehicle echoes ahead. | Return to Sender recalls up to five nearby ground units to the mirror after three seconds. Destroying the mirror interrupts the recall. |
| Tik | Moving allies leave healing trails. A listening shell senses movement. Sever the Chorus disrupts enemy support. | Living District grows a destructible heart for 40 seconds. Nearby losses feed a burst of healing. |
| June | Divert power in a shortage, redistribute shields, or record a sighting of a visible opponent. | The 05:17 Photograph restores missing shields after six seconds for surviving units still inside the frame. |
| Aunt Coil | Recover parts from vehicle losses. Unfold a repair workshop or help a badly damaged vehicle get away. | Good as New rebuilds a nearby friendly wreck in 12 seconds with 40% hull for half its Alloy cost. Salvaging the pile interrupts the work. |

## The Core wager

Bring your Legend close to a completed, powered Yard or Resonance Lab with a socketed Singularity Core. Confirm **Awaken**. Movement, damage, disruption, or losing access to the socket interrupts the 20-second process. Until it completes the Core stays in the vault.

The bound Core leaves the vault count and stops contributing to Ascendance. The Legend gains 20% maximum health and its signature ability. If the Legend falls, the same Core lands near the fall site and becomes available to either side after three seconds. Recovery always returns the Legend in ordinary form.

Bring a friendly Sapper close to the recovery marker for eight seconds or rebuild at the Yard after 90 seconds for 450 VTX. Cooldowns survive recovery.

## Multiplayer and replay

A multiplayer host can opt in with **Campaign Legends** in standard Skirmish. The option defaults off. The host associates the peer’s reported mementos with that peer’s resolved faction and seat. Local campaign progress is trusted, as there is no server-side progression authority. A client cannot request a different seat’s Legend through the ability command.

Replays use the recorded match configuration. Saves, keyframes, and deltas carry live Legend state including pending channels, Core identity and recovery. Run `bun run test tests/legends.test.ts` for the targeted simulation and transport checks.
