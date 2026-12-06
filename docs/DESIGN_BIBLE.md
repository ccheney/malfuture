# MALFUTURE — Game Design Bible

## 1. World & Lore

Fifty years after the Orbital Silo Fracture, industrial megacities along the Rustbasin Belt began leaking **Vitrix**—a self-assembling crystalline mineral that digests concrete, heavy metals, and living circuits into luminescent geometric spires. Flesh failed; only hardened robotics ("Droids") and armored vehicles endure the Vitrix zones.

- **Ironbloom Syndicate**: Heavy-industrial unionists and refinery barons who encase their rigs in safety-vermilion blast plate and harvest Vitrix at scale. *Playstyle: +15% unit & building HP, +5% firepower.*
- **Glassbone Collective**: Rogue bio-cyberneticists and grid-runners in electric cobalt rigs who weaponize Vitrix resonance directly. *Playstyle: +15% unit speed, +20% harvest rate.*

---

## 2. Vitrix Crystal System

| Property | Viridian Vitrix (Standard) | Voltaic Vitrix (Volatile) |
|---|---|---|
| Colors | `#a8ff4a` / `#3ce86e` / `#0f8c54` | `#c6ffff` / `#2cf6ff` / `#0c7da6` |
| Value per Unit | `$14` | `$26` |
| Spread Speed | `1.0×` (`2.2×` on moist tiles) | `0.65×` (`2.2×` on moist tiles) |
| Vitrix Corrosion DPS (unshielded droids) | `4.0 HP/s` | `7.5 HP/s` |
| Explosive Chain Reaction | No (seeds 1 sprout on heavy blast) | **Yes**: `48` AoE damage (`r = 5.2`) + chain triggers adjacent Voltaic |

- **Root Veins & Seep Nodes**: Underground roots creep before surface crystals erupt; Seep Mother Nodes pulse every `18s` to replenish depleted fields.

---

## 3. 3-Tier Tech Tree — 14 Structures

| Tier | Key | Name | Footprint | Cost | Build (s) | HP | Power | Prereq | Role |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `yard` | Construction Yard | `3×3` | `—` | `—` | `1800` | `+40` | `—` | Core hub; `14`-tile build radius |
| 1 | `power` | Turbine Plant | `2×2` | `300` | `6` | `650` | `+100` | `yard` | Grid power (`-50%` speed on low power) |
| 1 | `refinery` | Vitrix Refinery | `3×2` | `900` | `11` | `1100` | `-35` | `yard` | +`1500` storage + 1 free Bulk Harvester |
| 1 | `silo` | Crystal Silo | `2×2` | `250` | `5` | `500` | `-10` | `refinery` | +`1500` storage; explodes on death |
| 1 | `droidbay` | Droid Assembly | `2×2` | `450` | `8` | `800` | `-20` | `power` | Fabricates Droids |
| 1 | `turret` | Flak Bunker | `1×1` | `400` | `6` | `550` | `-15` | `droidbay` | Twin autocannon (`22` dmg, ground & air) |
| 2 | `factory` | War Foundry | `3×2` | `1000` | `12` | `1250` | `-40` | `refinery` | Produces Harvesters & ground vehicles |
| 2 | `radar` | Radar Uplink | `2×2` | `650` | `9` | `750` | `-25` | `droidbay` | Sight `15`; unlocks Recon Sweep, Sapper, SAM & Tech |
| 2 | `repairbay` | Repair Depot | `2×2` | `700` | `9` | `850` | `-20` | `factory` | Auto-heals friendly units (`24 HP/s`, `r=4.8`) |
| 2 | `sam` | Missile Battery | `1×1` | `650` | `8` | `620` | `-25` | `radar` | Homing quad-missiles (`48` dmg, bonus vs Air/Veh) |
| 3 | `tech` | Resonance Lab | `2×2` | `1100` | `13` | `900` | `-50` | `factory + radar` | Unlocks Tier-3 units, structures & research |
| 3 | `helipad` | Drone Helipad | `2×2` | `950` | `11` | `850` | `-35` | `tech` | Fabricates flying Wasp Gunships |
| 3 | `obelisk` | Prism Obelisk | `1×1` | `950` | `11` | `750` | `-60` | `tech` | Heavy Vitrix beam (`125` dmg; offline low power) |
| 3 | `superweapon` | Catalyst Cannon | `3×3` | `2200` | `22` | `1500` | `-80` | `tech` | Unlocks 90s Catalyst Strike orbital power |

---

## 4. Units (10 Classes — Droids, Vehicles & VTOL Air)

| Key | Name | Category | Prereq | Cost | HP | Speed | Role | Rad Resist |
|---|---|---|---|---|---|---|---|---|
| `droid` | Enforcer Droid | Droid | `droidbay` | `150` | `145` | `4.5` | Pulse-carbine infantry droid; corrodes in Vitrix | `0%` |
| `rocket` | Arc-Rocket Droid | Droid | `droidbay` | `260` | `165` | `3.9` | Anti-armor & anti-air missile droid | `15%` |
| `engineer` | Sapper Droid | Droid | `droidbay + radar` | `400` | `180` | `4.6` | Repairs friendly buildings / **captures** enemy buildings | `75%` |
| `purge` | Purge Droid | Droid | `droidbay + tech` | `320` | `240` | `4.2` | Sealed chem-sprayer; suppresses crystals | `100%` |
| `harvester` | Bulk Harvester | Vehicle | `factory` | `750` | `880` | `4.6` | Carries `35` units (`+15` upgraded); explodes if loaded | `100%` |
| `scout` | Recon Buggy | Vehicle | `factory` | `350` | `265` | `8.2` | Fast flanker, scout & light AA | `70%` |
| `flamer` | Thermite Crawler | Vehicle | `factory` | `580` | `470` | `5.6` | Incendiary splash crawler vs droids & bases | `95%` |
| `tank` | Scrapper Tank | Vehicle | `factory` | `680` | `600` | `5.0` | Heavy armor; shells trigger Voltaic blasts | `85%` |
| `siege` | Siege Strider | Vehicle | `factory + tech` | `1150` | `780` | `3.6` | Long-range mortar artillery (`r=17.5`) | `90%` |
| `gunship` | Wasp Gunship | VTOL Air | `helipad` | `900` | `350` | `9.2` | Hovering gunship; flies over cliffs & acid rivers | `100%` |

---

## 5. Research Upgrades, Commander Powers & Veterancy

- **Research (`RESEARCH` tab, 6 Upgrades)**:
  1. `upg_rad_shield` (`$500`, `droidbay`): `+75%` Vitrix corrosion resist for droids.
  2. `upg_sensors` (`$450`, `radar`): `+3` sight range & `-35%` Recon Sweep cooldown.
  3. `upg_harv_boost` (`$600`, `refinery + radar`): `+35%` harvest speed & `+15` cargo cap.
  4. `upg_armor_hp` (`$650`, `factory + radar`): `+20%` max HP on combat units.
  5. `upg_voltaic_ammo` (`$750`, `tech`): `+25%` weapon damage across units & defenses.
  6. `upg_power_grid` (`$550`, `tech`): `+30%` Yard/Turbine power & `+20%` Obelisk rate.
- **Commander Powers**: `Recon Sweep [V]` (reveals 13-tile radius for 12s) & `Catalyst Strike [C]` (420 AoE orbital beam + Voltaic seeding).
- **Veterancy**: Rank 1 (`2` kills, `+15%` HP/dmg) and Rank 2 (`5` kills, `+30%` HP/dmg + `3 HP/s` regen).
- **Tactical Controls**: Combat stances (`AGG`/`GRD`/`HLD`), Patrol, Shift+Right-Click waypoints, Shift+Click 5× queueing, Building Power On/Off toggle, `HARV [I]`, `ARMY [F2]`, `TECH [T]`.
