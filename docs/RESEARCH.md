# POSTFLESH — Technical & Design Research

## 1. Classic RTS UX & Battlefield Readability

Studying *Command & Conquer: Tiberian Sun*, *StarCraft*, *Dune II*, and *Age of Empires II* reveals several load-bearing design rules for angled isometric RTS games:

1. **Camera Angle & Projection**:
   - A ~45°–50° downward pitch with a 45° diagonal yaw (`FOV ~34°`) balances 3D depth cues (cliff walls, tall tech towers, crystal spires) with readable tile footprints and easy click-targeting.
   - Steep orthographic-like FOV (`30°–36°`) reduces perspective distortion near screen edges so unit sizes and build grids stay consistent across the viewport.
   - Keep yaw fixed by default (with subtle optional ±20° nudge and instant reset) so players build muscle memory for cardinal directions and minimap alignment.

2. **Selection, Control Groups & Smart Commands**:
   - **Left-click** selects single unit/building; **double-click** selects all visible friendly units of that type; **Shift+click** toggles membership; **Left-drag** draws a screen-space marquee box (prioritizing combat units over buildings when mixed, and never selecting crystals/props).
   - **Right-click** is context-sensitive: ground → Move (green ripple); enemy → Attack (red reticle); Vitrix crystal (if Harvester selected) → Harvest; friendly Refinery (if Harvester selected) → Return & Unload; ground (if Barracks/Factory selected) → Set Rally Point.
   - **Control groups** (`Ctrl+1..5` assign, `1..5` recall, double-tap `1..5` centers camera).

3. **Right-Hand Command Sidebar (C&C Pattern)**:
   - Anchoring the **Minimap + Credits/Storage + Power Meter + Tabbed Production Grid** on a `260px` right-hand sidebar leaves the left/center battlefield uncluttered, lets players build structures and train units simultaneously via separate queues, and makes placement seamless (click finished building → move left onto map → click to place).
   - **Build Radius**: Structures can only be placed within a clear radius of existing friendly structures on flat, unobstructed, buildable terrain. Showing a glowing tile footprint ghost (green valid / red invalid) eliminates guesswork.

4. **Fog of War & Minimap**:
   - Three-state tile visibility: `Unexplored` (near-black ink shroud), `Explored` (dimmed memory of terrain/crystals, enemy units hidden), `Visible` (full color & real-time enemy updates).
   - The Minimap mirrors terrain biomes, glowing crystal concentrations, Fog of War, colored unit/building dots, animated combat ping rings, and the live white camera frustum trapezoid.

---

## 2. Hazardous, Self-Replicating Crystal Mechanics (Vitrix)

To capture the *Tiberian Sun* Tiberium loop while deepening tactical risk/reward:

1. **Dual-Layer Spread (Underground Roots + Surface Spires)**:
   - Tracking both `roots[idx]` (`0..1`) and surface `amount[idx]` (`0..100`) creates believable creeping expansion. Roots spread invisibly/semi-visibly under soil first (rendered as glowing hairline veins in the terrain shader), and once root density crosses a threshold, surface crystal spires sprout and mature through 4 visual growth stages.
2. **Environmental Accelerants & Regrowth**:
   - **Moisture**: Tiles adjacent to toxic marsh (`marsh`) or glowing `seep` channels multiply spread and growth speed by `2.2×`, naturally turning river valleys (like Ref #2) into high-value contested harvest zones.
   - **Seep Mother Nodes**: Permanent fissure vents embedded in major fields emit periodic spore pulses that slowly re-seed cleared fields, preventing permanent economic soft-locks while rewarding map control.
   - **Combat Feedback Loop**: Destroying a loaded Harvester, Refinery, or Silo releases stored crystal energy—damaging nearby units and scattering fresh Vitrix sprouts onto surrounding dirt.
3. **Viridian vs. Voltaic Variants**:
   - **Viridian Vitrix** (chartreuse/emerald): Standard high-yield ore (`$14/unit`), moderate toxicity to unshielded infantry.
   - **Voltaic Vitrix** (electric cyan): Rare, high-energy crystal (`$26/unit`) that spawns near seep vents and central craters. Harvests fast for huge payouts, deals heavier radiation, and **chain-detonates** when struck by explosive splash damage or heavy fire—turning crystal fields into tactical minefields!
4. **Harvester Economy Vulnerability**:
   - Harvesters are expensive, bulky, lightly armed, and spend time exposed away from base defenses. Protecting harvest lanes and raiding enemy harvesters is the defining strategic tug-of-war.

---

## 3. WebGL2 Comic-Book / Borderlands Rendering Pipeline

Achieving crisp Borderlands / Moebius comic visuals in zero-dependency WebGL2 at 60 FPS:

1. **MRT G-Buffer (Multiple Render Targets)**:
   - Render 3D geometry once into 3 render targets:
     - `RT0 (RGBA8)`: Stepped cel-shaded lit albedo + shadow map + dynamic crystal lights + Fog of War.
     - `RT1 (RGBA16F or RGBA8 fallback)`: Packed view-space normal `(nx, ny)`, linear depth, and `objectId`.
     - `RT2 (RGBA8)`: Selective emissive buffer (crystal spires, neon signage, glowing visors, muzzle flashes).
2. **Screen-Space Sobel Ink Outlines**:
   - In the fullscreen composite pass, run a 3×3 Sobel edge detector over `RT1` (depth, normal, and `objectId` discontinuities).
   - **Terrain Noise Suppression**: Assigning `objectId = 0.0` to continuous terrain and attenuating the normal-edge weight on gentle slopes keeps flat dirt clean while still sharply inking steep cliffs, buildings, units, and crystal shards in `#111318`.
3. **Stepped Cel Shading & Procedural Comic Cross-Hatching**:
   - Quantize `dot(N, L)` into 3 crisp bands (sunlit highlight, midtone, cool slate shadow `#1c2436`) with tiny anti-aliased transitions (`fwidth` or tight `smoothstep`) so edges don't shimmer.
   - Sample a procedural tileable 256×256 diagonal ink cross-hatch + halftone texture inside the shadow band for authentic graphic-novel print texture.
4. **Hardware Instancing & Dynamic Lights**:
   - Up to `4096` crystal clusters render in **1 instanced draw call** per variant (`drawElementsInstanced`) using per-instance `[wx, wy, wz, scale, yaw, phase, type]`.
   - Pass the 8 brightest nearby crystal clusters / explosions as uniform point lights so glowing fields physically cast green/cyan rim light onto nearby harvesters, concrete walls, and dirt.
5. **Selective Emissive Bloom**:
   - Downsample `RT2` to half-resolution ping-pong FBOs, run separable 5-tap Gaussian blur, and additively composite over the inked cel scene so crystals and neon pop without washing out the dark ink outlines.
