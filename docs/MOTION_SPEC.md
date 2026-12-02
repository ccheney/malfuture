# POSTFLESH — Animation & VFX Motion Specification

All unit, building, and crystal animations are procedural and driven deterministically from simulation state + render frame interpolation so motion reads clearly from the 45° RTS camera.

## 1. Harvester Scoop & Cargo Cycle
- **Approach**: Tracks roll with subtle chassis pitch bounce (`sin(t * 9.0) * 0.03`).
- **Scooping (`HARVESTING` state)**:
  - Front hydraulic ripper jaw oscillates downward/upward (`-0.25..+0.15 rad` at `4.5 Hz`) with crunch bursts every `0.6s`.
  - Emits bright green/cyan spark & shard particles flying from crystal tile toward the front hopper.
  - Rear open crystal cargo mesh smoothly scales on Y from `0.05` (hidden) to `1.0` proportional to `cargo / cargoCapacity`, tinted Viridian (`#a8ff4a`) or Voltaic (`#2cf6ff`) by dominant cargo!
- **Unloading (`UNLOADING` state at Refinery)**:
  - Harvester backs/docks into the Refinery bay; cargo mesh drains smoothly over `1.8s` while Refinery crusher spins, beacon pulses bright amber, and floating `+$520` comic credit text rises from the pad.

## 2. Combat Units & Defenses
- **Scrapper Tank**: Independent turret yaw smoothly slews toward target (`turnRate * 1.8`); on shot fired, cannon barrel recoils `-0.35` world units along local Z and recovers via spring ease (`exp(-dt * 12)`), plus comic muzzle burst cone.
- **Recon Buggy**: Roof turret tracks target; chassis tilts slightly into turns (`roll = clamp(angularVel * 0.15, -0.18, 0.18)`).
- **Siege Strider**: Alternating bipedal leg stride (`sin(walkPhase) * 0.45 rad`) with heavy torso vertical stomp bob (`abs(sin(walkPhase)) * 0.12`).
- **Enforcer Droid & Purge Droid**: Crisp alternating mechanical leg piston swing + slight torso bob while marching; braced arm-carbine / dual-sprayer aim pose when firing; green Vitrix corrosion ring pulses beneath unshielded Enforcer Droids taking crystal damage.
- **Autocannon Turret**: Smooth 360° head tracking + alternating barrel kickback.
- **Prism Obelisk**: Top crystal spire rises/spins faster as `charge` approaches `1.0`, flaring bright cyan (`loc 2` emissive `> 1.5`) before snapping an instant jagged electric arc to the target!

## 3. Base Buildings & Vitrix Crystals
- **Construction Yard**: Top radar dish rotates continuously (`0.8 rad/s`); crane arm gently sways when a building is in the build queue.
- **Power Plant**: Core turbine ring spins proportionally to power load (slows visibly during low power).
- **Tech Spire**: Floating Vitrix holo-ring counter-rotates and bobs (`sin(t * 2.0) * 0.15`).
- **Crystal Clusters**: Subtle breathing emissive pulse (`0.82 + 0.18 * sin(t * 2.4 + phase)`); newly sprouted crystals ease up from `scale 0.1 → targetScale` over `1.2s` with elastic overshoot.
- **Voltaic Detonation**: Expanding inked comic starburst ring + jagged cyan crystal shrapnel + lingering spore cloud puffs + 80ms bright point-light flash.
