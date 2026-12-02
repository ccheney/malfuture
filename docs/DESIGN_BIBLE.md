# POSTFLESH — Game Design Bible

## 1. World & Lore

Fifty years after the Orbital Silo Fracture, industrial megacities along the Rustbasin Belt began leaking **Vitrix**—a self-assembling crystalline mineral that digests concrete, heavy metals, and living tissue into luminescent geometric spires. Humanity didn't defeat it; humanity monetized it.

- **Ironbloom Syndicate**: Heavy-industrial unionists and refinery barons who encase themselves in safety-vermilion blast plate and harvest Vitrix at scale with armored scrapper rigs. *Playstyle: higher unit/building armor (+15% HP), heavy ballistic punch.*
- **Glassbone Collective**: Rogue bio-cyberneticists and grid-runners in electric cobalt rigs who weaponize Vitrix resonance directly through prism emitters and hyper-mobile chassis. *Playstyle: +15% unit speed, faster harvesting & crystal synergy.*

---

## 2. Vitrix Crystal System

| Property | Viridian Vitrix (Standard) | Voltaic Vitrix (Volatile) |
|---|---|---|
| Colors | `#a8ff4a` / `#3ce86e` / `#0f8c54` | `#c6ffff` / `#2cf6ff` / `#0c7da6` |
| Value per Unit | `$14` | `$26` |
| Max Tile Amount | `100` | `100` |
| Spread Speed | `1.0×` (`2.2×` on moist tiles) | `0.65×` (`2.2×` on moist tiles) |
| Radiation DPS (unshielded infantry) | `3.5 HP/s` | `6.5 HP/s` |
| Explosive Chain Reaction | No (seeds 1 sprout on heavy blast) | **Yes**: `45` AoE damage (`r = 4.5`) + chain triggers adjacent Voltaic |

- **Growth Stages**: `Stage 1` (`1..24`), `Stage 2` (`25..49`), `Stage 3` (`50..74`), `Stage 4` (`75..100`).
- **Root Veins**: Spread underground before surface crystals appear; rendered as faint glowing veins in the soil so players can anticipate expansion.
- **Seep Mother Nodes**: Unkillable crystal fissures emitting a spore pulse every `18s` to replenish nearby tiles and slowly regrow cleared fields.

---

## 3. Economy, Power & Buildings (9 Structures)

Starting Resources: `$2,400` credits, `1 × Construction Yard`, `1 × Refinery`, `1 × Bulk Harvester` (auto-harvesting).

| Key | Name | Footprint | Cost | Build (s) | HP | Power | Sight | Prereq | Role / Notes |
|---|---|---|---|---|---|---|---|---|---|
| `yard` | Construction Yard | `3×3` | `—` | `—` | `1800` | `+40` | `10` | `—` | Core hub; provides `14`-tile build radius |
| `power` | Turbine Plant | `2×2` | `300` | `6` | `650` | `+100` | `7` | `yard` | Supplies grid power; low power slows production/defenses 50% |
| `refinery` | Vitrix Refinery | `3×2` | `900` | `11` | `1100` | `-35` | `9` | `yard` | Processes Vitrix into credits (+`1500` storage); includes 1 free Harvester on build! |
| `silo` | Containment Silo | `2×2` | `250` | `5` | `500` | `-10` | `6` | `refinery` | Adds `+1500` credit storage; explodes into crystals if destroyed |
| `droidbay` | Droid Assembly | `2×2` | `450` | `8` | `800` | `-20` | `8` | `power` | Fabricates `droid` (Enforcer Droid) and `purge` (Purge Droid) |
| `factory` | War Foundry | `3×2` | `1000` | `12` | `1200` | `-40` | `9` | `refinery` | Produces `harvester`, `scout`, `tank`, `siege` |
| `tech` | Resonance Spire | `2×2` | `1100` | `13` | `900` | `-50` | `11` | `factory` | Unlocks `purge`, `siege`, and `obelisk`; boosts radar clarity |
| `turret` | Flak Bunker | `1×1` | `400` | `6` | `550` | `-15` | `10` | `droidbay` | Twin autocannon defense (`22` dmg, range `11`, `0.7s` cd) |
| `obelisk` | Prism Obelisk | `1×1` | `950` | `11` | `750` | `-60` | `12` | `tech` | Heavy defense beam (`115` dmg, range `14`, `2.6s` cd; offline when low power) |

---

## 4. Units (6 Classes — Droids & Combat Vehicles)

| Key | Name | Prereq | Cost | Build (s) | HP | Speed | Range | Damage / Role | Rad Resist |
|---|---|---|---|---|---|---|---|---|---|
| `harvester` | Bulk Harvester | `factory` | `750` | `9` | `850` | `4.6` | `—` | Carries `35` crystal units (`$490–$910`/load); self-repairs slowly; explodes if full | `100%` |
| `droid` | Enforcer Droid | `droidbay` | `150` | `3.5` | `140` | `4.4` | `7.5` | `14` dmg (`0.65s` cd), agile pulse-carbine robot; exposed servos corrode in Vitrix | `0%` |
| `purge` | Purge Droid | `tech` | `320` | `5.5` | `230` | `4.2` | `7.0` | `24` chemical splash dmg (`0.85s` cd), **100% Vitrix immune** sealed decon robot | `100%` |
| `scout` | Recon Buggy | `factory` | `350` | `5.5` | `260` | `8.2` | `8.5` | `18` dmg (`0.55s` cd), fast flanker & harvester raider | `70%` |
| `tank` | Scrapper Tank | `factory` | `680` | `8.5` | `580` | `5.0` | `9.5` | `58` shell dmg (`1.45s` cd, splash `1.2`), backbone armor; can trigger Voltaic blasts | `85%` |
| `siege` | Siege Strider | `tech` | `1150` | `12.5` | `760` | `3.6` | `15.5` | `95` mortar splash (`2.5s` cd, splash `2.8`), long-range base & field breaker | `90%` |

---

## 5. Skirmish Maps (80 × 80 Tiles)

1. **`rustbasin` — Rustbasin Gulch** *(inspired by Ref #2)*: Player SW concrete plateau, AI NE plateau, wide central toxic marsh & glowing acid-seep river lined with dense Viridian & central Voltaic Vitrix fields. Two bridgeable ford crossings + flank ridges.
2. **`bridgehead` — Acid Bridgehead** *(inspired by Ref #3)*: Twin industrial highway causeways spanning a glowing chartreuse chasm with central Voltaic mother crater and narrow chokepoints.
3. **`caldera` — Twin Seep Caldera**: Open bowl map with a massive central Voltaic caldera flanked by 4 satellite Viridian blooms—fast expansion and constant harvester clashes.
