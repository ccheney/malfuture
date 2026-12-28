# Simulation compatibility in v1.9.11

A player who wants an exact replay should keep the build that recorded it. Replay simulation version `2.19.0` marks changes to navigation, targeting, AI scheduling, combat randomness and clock handling. Version `2.20.0` marks the gravity vortex that pulls units in and tears structures down. A readable replay from a different simulation version carries a notice and can diverge. Unsupported file and map versions are refused. Save version 2 requires the new simulation state. Loading an older snapshot fails before it can replace a live match.

## Reproducing the cross-runtime check

Run `bun tools/verify-replay-parity.mjs --chrome` with Node, Bun and Chrome installed. The tool records a normal skirmish and a six-player battle with 504 initial units under Node and Bun. It passes the same files to the other runtime and Chrome. It checks sequential playback and seeks at 25 samples through tick 600, including unit IDs, hit points, positions and the simulation hash. The harness also corrupts a checkpoint at tick 300 and checks that playback reports the divergence there.

The first observed difference in the original dense battle was a tiny position change at tick 3. In `_followPath`, evaluating the length of a waypoint delta with `Math.hypot` could produce a different last bit between engines. Repeated separation amplified those differences. The first observed HP difference occurred at tick 253, ahead of the mismatch reported at the tick 300 checkpoint.

Movement now evaluates the squared components and square root in a fixed order, then rounds the next position to eight decimal places before another unit uses it. Damage rounds remaining HP to nine decimal places. Swarm sparks use the effects generator so changing presentation cannot consume combat rolls. These checks apply to a single game version.

## Additional checks

- Run `node tools/verify-session.mjs` to exercise guarded browser draws, all three solo defeat choices, lost and surrendered matches, lifecycle cleanup and lazy agent loading. `bun run verify:session` runs the same session on the production bundle in `dist`, without the development render guard. Always run it there too: shipped builds replace some modules, so a match can end well in development and freeze in production.
- Run `bun tools/bench/ai-commands.mjs --check` and `bun tools/bench/path-requests.mjs --check` separately on an idle machine to check the AI and movement budgets.
- See [multiplayer trust boundaries](multiplayer-trust.md) and [weapon selection measurements](selection-performance.md) for networking limits and tested hardware.
