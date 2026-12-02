# MALFUTURE

Zero-dependency WebGL2 cyberpunk real-time strategy game built with vanilla ES modules, procedural 3D cel-shaded assets, and peer-to-peer WebRTC multiplayer.

**[Play Live](https://malfuture.cheney.dev)**

![MALFUTURE gameplay](docs/gameplay.png)

## Highlights

- **Cel-Shaded 3D Engine**: Custom WebGL2 forward+outline comic renderer with destructible megacities, dynamic terrain craters, Base Influence boundaries, and ambient urban traffic.
- **3 Asymmetric Factions**: **Ironbloom Syndicate**, **Glassbone Cartel**, and **Chitin Covenant**, featuring 90 procedural 3D building/unit models (including the Ironbloom Cybertruck) and live-baked 3D HUD icons.
- **Reactive Vitrix Economy**: Spreading Viridian and chain-detonating Voltaic crystal fields, Alloy Salvage Relays, power grid management, and orbital radar satellites.
- **Maps & Modes**: 12 handcrafted maps (2P–6P), a seeded procedural map generator with custom themes and alliances, AI skirmishes, and zero-backend **WebRTC P2P multiplayer**.
- **Adaptive Audio**: 42-track shuffled soundtrack (ambient + combat escalation), faction-specific SFX, and 30 robotic vocoder announcer cues.

## Run Locally

```bash
node tools/serve.mjs
# Open http://127.0.0.1:4173
```

Run the headless simulation verification suite (40 tests):

```bash
node tools/verify-sim.mjs
```

## Controls

| Input | Action |
| --- | --- |
| `WASD` / Arrow keys | Pan camera |
| Scroll wheel | Zoom camera |
| Left click / drag | Select unit, building, or box-select squad |
| Right click | Move, attack, harvest, or capture Salvage Relay |
| `Space` | Pause / unpause |
| `T` / `H` / `B` | Tech Tree / Jump to HQ / Jump to latest alert |
| `1`–`9` (`Ctrl` + `1`–`9`) | Recall (assign) control groups |

## License

MIT — see [LICENSE](LICENSE).
