# MALFUTURE concept prompts

[Combat logistics and fleet command proposal](combat-logistics.md)

Each block is a complete Midjourney prompt. Start with a rig and a drone from the same faction, then use the two designs you like as visual references for its repair and crash scenes. For the Leviathan, choose a hull before generating the wide field view. The standalone views share a camera angle so you can compare silhouettes side by side. For a stronger cyberpunk backdrop, keep a few rain-blurred neon towers at the edges and a clear patch of street under the subject.

- [Ironbloom Syndicate](#1-ironbloom-syndicate) · Slagjaw / Hammerhead / Ironclad Juggernaut
- [Glassbone Collective](#2-glassbone-collective) · Shardspine / Splinter / Monolith Apex-Arc
- [Chitin Covenant](#3-chitin-covenant) · Goreweaver / Marrow Tick / Sovereign Hive-Titan
- [Aurelia Directorate](#4-aurelia-directorate) · Praetor / Lictor / Sovereign Dreadnought
- [Rustborn Nomads](#5-rustborn-nomads) · Pit Boss / Chain Dog / Rust-Crown War-Rig

## Art direction

Keep the machines readable from the roof down at normal play zoom. Use the [gameplay frame](gameplay.png) for camera and street lighting, the [faction palette](../src/assets/palette.ts#L218) for material colors and the [unit models](../src/assets/units) for proportions. The city outlived its people. Every machine should look capable of operating on its own.

For the field views, check that the whole circumference fits the frame, with at least one allied unit outside it. For repair scenes, follow each link visually. It must terminate on a machine or drone. A destroyed rig leaves no active repair links.

## 1. Ironbloom Syndicate

### Slagjaw combat logistics rig

```text
Ironbloom Syndicate. Slagjaw, an unmanned frontline repair rig built from a union rolling mill. Low brutal rectangular mass, medium blast plating on two broad crawler tracks. Three open stamping presses set crosswise on the deck, empty dark recesses glowing from below. Twin square flues at the rear, short armored cab at the front, chipped edges, enormous black hinge pins. Each of the three bays must be easy to count from above. Blast red steel, ochre enamel, chalk-white hazard stripes, deep charcoal steel, furnace-orange seams. One complete vehicle, full silhouette in frame, high three-quarter orthographic view looking down at the roof, nose toward the upper right. Plain slate maintenance pad, clean silhouette, room at every edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, launch tubes
```

### Hammerhead heavy repair drone

```text
Ironbloom Syndicate. One Hammerhead heavy repair drone floating clear of its shadow. An airborne hydraulic press with two blunt rectangular slabs of thick red blast plate, a narrow black slot between them, stout pistons pulling the slabs apart on a transverse steel crosshead. Recessed white-hot dies face downward. Small armored lift vents underneath. Heavy and compact enough to drop into a single press bay. Blast red steel, ochre enamel, chalk-white hazard stripes, deep charcoal steel, furnace-orange seams. Close high three-quarter orthographic view, a single fully visible unarmed flying machine, neutral slate ground. Show armor thickness and the repair mechanism at thumbnail scale. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 4:3 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, quadcopters
```

### Repairs under fire

```text
Ironbloom Syndicate. Three Hammerhead drones, each a pair of red armored press jaws, deployed from a low tracked Slagjaw with three empty presses. Two brace opposite shoulders of one damaged allied crawler. The third seals a retreating scout. Twin orange-white rails carry molten rivets toward each hull. Show hot stitches closing a crack, a finished row of dark rivet heads behind the glow and sparks falling onto wet concrete. Blast red steel, ochre enamel, chalk-white hazard stripes, deep charcoal steel, furnace-orange seams. High three-quarter RTS battle view, rain-slick megacity street, hard neon reflections framing readable silhouettes. The repair links connect only to allied machines. Show the split in the armor closing at each point of contact. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, damage numbers
```

### Rig destroyed

```text
Ironbloom Syndicate. The tracked Slagjaw lies broken at a foundry intersection. Three powerless red Hammerhead press drones at separate heights. One tips forward trailing black smoke, one falls edge first, the last hits the street in a short fan of molten slag and heavy square plates. Their dark center slots are cold. An intact allied vehicle drives clear through amber reflections. Blast red steel, ochre enamel, chalk-white hazard stripes, deep charcoal steel, furnace-orange seams. High three-quarter RTS view, rain-streaked neon megacity, single frozen instant of abrupt power loss. All repair links extinguished. Small grounded impacts, clear space between the falling drones. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, repair beams, lasers
```

### Ironclad Juggernaut command hull

```text
Ironbloom Syndicate. Ironclad Juggernaut, a colossal unarmed fleet command crawler. Four independent red track blocks under a fortress bridge, four square furnace flues framing the roof. Three huge upright flywheels in armored saddles turn around a white Singularity Core floating inside crossed gyroscope rings. Riveted buttresses carry power up from the treads. The command bridge and flywheel cutouts dominate its silhouette. Blast red steel, ochre enamel, chalk-white hazard stripes, deep charcoal steel, furnace-orange seams. Single mobile fleet flagship, full chassis in frame. High three-quarter orthographic view with the nose toward the upper right, neutral slate staging plaza, strong roof silhouette, clear ground contact or hover shadow. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, defense dome, gun barrels
```

### Command field at battle zoom

```text
Ironbloom Syndicate. Ironclad Juggernaut command crawler at the center of a foundry plaza, four tracks, high bridge, three upright flywheels and a luminous captive Core. A vast circular line lies flush against the pavement. Segmented iron gear teeth light in order, white-hot leading edge cooling to burnt orange. Cover several lanes of allied crawlers. A tiny double rivet mark glows beneath each covered unit. Blast red steel, ochre enamel, chalk-white hazard stripes, deep charcoal steel, furnace-orange seams. Wide overhead isometric RTS view of a neon megacity street at night. The entire circular command field fits with margin, flat on the ground, open air above it. Show a wide formation inside and one unmarked allied vehicle beyond the edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, shield dome, filled disk
```

## 2. Glassbone Collective

### Shardspine combat logistics rig

```text
Glassbone Collective. Shardspine, an unmanned optical repair skimmer. A long negative space divides two swept, translucent blue runners hovering a handspan above the street. A row of three empty diamond sockets floats down the middle without touching either runner. A tall vertical sliver of obsidian balances the rear. The prow ends in two impossibly thin opposing facets. Light passes through cut glass onto the floor. Black carbon, cobalt optical glass, glacier-blue edge light, precisely placed yellow-gold contacts. One complete vehicle, full silhouette in frame, high three-quarter orthographic view looking down at the roof, nose toward the upper right. Plain slate maintenance pad, clean silhouette, room at every edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, launch tubes
```

### Splinter heavy repair drone

```text
Glassbone Collective. One Splinter heavy repair drone, a floating black diamond encased in overlapping sapphire armor. Two thick triangular mirror blades hover completely detached on opposite sides, thin gaps of daylight clearly visible. A single bright lens points down through the lower vertex. Broad hard facets, a dense obsidian center and sharp asymmetric reflections. The entire craft casts a fractured triangular shadow. Black carbon, cobalt optical glass, glacier-blue edge light, precisely placed yellow-gold contacts. Close high three-quarter orthographic view, a single fully visible unarmed flying machine, neutral slate ground. Show armor thickness and the repair mechanism at thumbnail scale. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 4:3 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, quadcopters
```

### Repairs under fire

```text
Glassbone Collective. At a broken fiber-optic interchange, one Splinter drone repairs another drone in midair while the second continues restoring an allied hover vehicle below. Each drone is a dense obsidian diamond flanked by detached blue mirror blades. A fine cold ray splits at a floating prism into a fan of five triangular planes. Transparent tessellated panels slide into a missing patch and become solid blue glass. Keep both links separate. Black carbon, cobalt optical glass, glacier-blue edge light, precisely placed yellow-gold contacts. High three-quarter RTS battle view, rain-slick megacity street, hard neon reflections framing readable silhouettes. The repair links connect only to allied machines. Show the split in the armor closing at each point of contact. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, damage numbers
```

### Rig destroyed

```text
Glassbone Collective. The two runners of a Shardspine skimmer have split apart on the street. Three heavy black diamond drones lose suspension above it. Detached blue armor facets tumble at different angles, then a tight blue-white impact flash throws a low spray of triangular glass across rain-dark pavement. Dark empty lenses. The reflected neon breaks into tiny polygons under the falling mass. Black carbon, cobalt optical glass, glacier-blue edge light, precisely placed yellow-gold contacts. High three-quarter RTS view, rain-streaked neon megacity, single frozen instant of abrupt power loss. All repair links extinguished. Small grounded impacts, clear space between the falling drones. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, repair beams, lasers
```

### Monolith Apex-Arc command hull

```text
Glassbone Collective. Monolith Apex-Arc, a vast unarmed command platform hovering low above a reflective avenue. Two enormous black crescent hulls face each other across a deep open void. Three tall mirrored obelisks float vertically around a single white Singularity Core in crossed gyroscope rings. A thin cyan horizon cuts through the obelisks. The massive dark base and weightless vertical geometry read instantly from above. Black carbon, cobalt optical glass, glacier-blue edge light, precisely placed yellow-gold contacts. Single mobile fleet flagship, full chassis in frame. High three-quarter orthographic view with the nose toward the upper right, neutral slate staging plaza, strong roof silhouette, clear ground contact or hover shadow. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, defense dome, gun barrels
```

### Command field at battle zoom

```text
Glassbone Collective. Monolith Apex-Arc, twin obsidian crescents and three levitating obelisks around a suspended Core. A razor-thin blue circle on the road encloses a dispersed allied hover column. A traveling point of light opens a fringe of folded triangular mirrors along one short arc, casting angular cyan caustics inward. Tiny diamond glints beneath the covered vehicles. Wet arcology paving remains visible through the center. Black carbon, cobalt optical glass, glacier-blue edge light, precisely placed yellow-gold contacts. Wide overhead isometric RTS view of a neon megacity street at night. The entire circular command field fits with margin, flat on the ground, open air above it. Show a wide formation inside and one unmarked allied vehicle beyond the edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, shield dome, filled disk
```

## 3. Chitin Covenant

### Goreweaver combat logistics rig

```text
Chitin Covenant. Goreweaver, a low six-legged biosynthetic repair organism grown around a crystallized transit conduit. Three muscular oval brood sockets lie exposed along its curved spine, each separated by heavy swept ribs. Interlocking carapace covers a blunt armored head. Long stilt legs end in pale hooked feet. Bioluminescent sacs show through the gaps in the shell. Its legs brace under the weight of the armored spine. Deep plum exoskeleton, electric violet shell ridges, acid-green Vitrix resin, bone-white joint tips. One complete vehicle, full silhouette in frame, high three-quarter orthographic view looking down at the roof, nose toward the upper right. Plain slate maintenance pad, clean silhouette, room at every edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, launch tubes
```

### Marrow Tick heavy repair drone

```text
Chitin Covenant. One Marrow Tick, an airborne mechanical scarab with a dense ridged purple shell, six hooked stabilizer limbs folded around a bright lime abdomen, paired ivory resin combs beneath the head. Layered living armor overlaps like the plates of a deep-sea crustacean. Green fluid trapped in translucent channels. Suspended just above a compact insect-shaped shadow, its legs reaching toward a repair surface. Deep plum exoskeleton, electric violet shell ridges, acid-green Vitrix resin, bone-white joint tips. Close high three-quarter orthographic view, a single fully visible unarmed flying machine, neutral slate ground. Show armor thickness and the repair mechanism at thumbnail scale. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 4:3 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, quadcopters
```

### Repairs under fire

```text
Chitin Covenant. A six-legged Goreweaver braces beside a wounded allied walking machine on a street split open by luminous green crystals. Three heavily plated violet Marrow Ticks hang in the air. One feeds a damaged sibling that is still working. Living green strands contract around traveling beads of resin. At contact, glowing veins knit a missing section of carapace into a hard, overlapping purple shell. Clearly separate the airborne bodies. Deep plum exoskeleton, electric violet shell ridges, acid-green Vitrix resin, bone-white joint tips. High three-quarter RTS battle view, rain-slick megacity street, hard neon reflections framing readable silhouettes. The repair links connect only to allied machines. Show the split in the armor closing at each point of contact. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, damage numbers
```

### Rig destroyed

```text
Chitin Covenant. A collapsed six-legged Goreweaver on a cracked avenue beneath a purple acid sky. Three armored scarab drones fall out of the air with claws folded inward and dark abdomens. The nearest strikes concrete in a small bright burst of green resin droplets, broken violet plates and luminous spores. The others tumble above their tightening shadows. The resin fades on the ground around an untouched allied walker. Deep plum exoskeleton, electric violet shell ridges, acid-green Vitrix resin, bone-white joint tips. High three-quarter RTS view, rain-streaked neon megacity, single frozen instant of abrupt power loss. All repair links extinguished. Small grounded impacts, clear space between the falling drones. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, repair beams, lasers
```

### Sovereign Hive-Titan command hull

```text
Chitin Covenant. Sovereign Hive-Titan, a massive eight-legged command organism carrying a living cathedral of chitin. Three branching sensory fans rise from a mountain of overlapping purple back plates. A translucent sac between them cradles a single white Singularity Core in crossed gyroscope rings. Bioluminescent nerves run down every leg. A low sealed head and colossal load-bearing limbs make the silhouette feel ancient and mobile. Deep plum exoskeleton, electric violet shell ridges, acid-green Vitrix resin, bone-white joint tips. Single mobile fleet flagship, full chassis in frame. High three-quarter orthographic view with the nose toward the upper right, neutral slate staging plaza, strong roof silhouette, clear ground contact or hover shadow. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, defense dome, gun barrels
```

### Command field at battle zoom

```text
Chitin Covenant. Sovereign Hive-Titan, an enormous eight-legged machine organism with three branching sensory fans and a gyroscopic Core. One huge violet vascular loop traces a precise circle across a cracked city plaza. A single bright pulse runs around its rim. Luminous green rootlets reach inward toward allied striders and briefly branch beneath their feet. Keep the street visible between fine root projections. Deep plum exoskeleton, electric violet shell ridges, acid-green Vitrix resin, bone-white joint tips. Wide overhead isometric RTS view of a neon megacity street at night. The entire circular command field fits with margin, flat on the ground, open air above it. Show a wide formation inside and one unmarked allied vehicle beyond the edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, shield dome, filled disk
```

## 4. Aurelia Directorate

### Praetor combat logistics rig

```text
Aurelia Directorate. Praetor, an unmanned precision repair vehicle descended from an orbital asset recovery platform. An open annular hover deck, three separate ivory arcs with gold edges, three evenly spaced circular drone seats. A tight central cluster of three porcelain spires rises to different heights. Fine gold struts suspend the hub above a dark void. Severe corporate geometry, immaculate surfaces, a crisp elliptical shadow separated from the chassis. Porcelain-white ceramic armor, midnight navy recesses, machined gold bevels, restrained cyan navigation lights. One complete vehicle, full silhouette in frame, high three-quarter orthographic view looking down at the roof, nose toward the upper right. Plain slate maintenance pad, clean silhouette, room at every edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, launch tubes
```

### Lictor heavy repair drone

```text
Aurelia Directorate. One Lictor heavy repair drone hovering upright. Three thick curved plates of white ceramic armor rotate around an open gold bearing. Each plate is separated by a clean black gap. A small seal of navy and gold floats in the center with a brilliant downward-facing lens. A short cyan slit on the inner edge of each arc. Readable as a broken imperial seal in silhouette. Porcelain-white ceramic armor, midnight navy recesses, machined gold bevels, restrained cyan navigation lights. Close high three-quarter orthographic view, a single fully visible unarmed flying machine, neutral slate ground. Show armor thickness and the repair mechanism at thumbnail scale. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 4:3 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, quadcopters
```

### Repairs under fire

```text
Aurelia Directorate. A ring-shaped Praetor hovers over a rain-slick executive plaza. Three white and gold Lictor drones float beside damaged allied skimmers. A hair-thin gold ray from each drone bends at a small bright point directly over its ally. Concentric gold hoops descend vertically in diminishing steps, pressing fractured porcelain armor back into place. One finished plate carries a tiny gold seal. Preserve the open spaces between hoops. Porcelain-white ceramic armor, midnight navy recesses, machined gold bevels, restrained cyan navigation lights. High three-quarter RTS battle view, rain-slick megacity street, hard neon reflections framing readable silhouettes. The repair links connect only to allied machines. Show the split in the armor closing at each point of contact. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, damage numbers
```

### Rig destroyed

```text
Aurelia Directorate. The Praetor hover deck lies broken in three on a corporate boulevard. Three powerless Lictor drones fall with their gold bearings locked at odd angles. The nearest strikes polished stone and bursts into white ceramic crescents, a brief gold flash and a scattering of cyan pinlights. The spires lie dark. Show a crisp reflection of the falling arcs and an undamaged allied skimmer beyond. Porcelain-white ceramic armor, midnight navy recesses, machined gold bevels, restrained cyan navigation lights. High three-quarter RTS view, rain-streaked neon megacity, single frozen instant of abrupt power loss. All repair links extinguished. Small grounded impacts, clear space between the falling drones. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, repair beams, lasers
```

### Sovereign Dreadnought command hull

```text
Aurelia Directorate. Sovereign Dreadnought, a colossal unarmed orbital command citadel hovering barely above the boulevard. A broad, swept ivory keel, deep navy undersides and a terraced bridge crowned by a floating imperial diadem. Three gilded arches frame a single white Singularity Core inside crossed gyroscope rings. The negative spaces between arches are visible from overhead. Monolithic, immaculate, authoritarian, almost silent. Porcelain-white ceramic armor, midnight navy recesses, machined gold bevels, restrained cyan navigation lights. Single mobile fleet flagship, full chassis in frame. High three-quarter orthographic view with the nose toward the upper right, neutral slate staging plaza, strong roof silhouette, clear ground contact or hover shadow. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, defense dome, gun barrels
```

### Command field at battle zoom

```text
Aurelia Directorate. Sovereign Dreadnought with a floating gold crown and three gilded arches over its glowing Core. A vast hairline gold dial surrounds the allied hover fleet at street level. Two offset cyan meridian arcs rotate just inside its precise outer edge. Groups of evenly spaced gold ticks form a clockwork cadence. Small gold seals appear beneath allies in range. An open ceremonial avenue is visible inside the dial. Porcelain-white ceramic armor, midnight navy recesses, machined gold bevels, restrained cyan navigation lights. Wide overhead isometric RTS view of a neon megacity street at night. The entire circular command field fits with margin, flat on the ground, open air above it. Show a wide formation inside and one unmarked allied vehicle beyond the edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, shield dome, filled disk
```

## 5. Rustborn Nomads

### Pit Boss combat logistics rig

```text
Rustborn Nomads. Pit Boss, an unmanned six-wheel convoy repair workshop built from the remains of an autonomous freight tractor. Giant exposed rear tires, offset armored cab with a single working headlight, bent yellow hoist, two crooked exhaust stacks and three differently shaped empty steel cradles chained to the open flatbed. Crude weld beads beside sophisticated induction coils. Aggressive forward rake and a badly repaired fender. Oxidized orange paint, amber work lamps, blackened iron, mismatched zinc panels, brown diesel grime. One complete vehicle, full silhouette in frame, high three-quarter orthographic view looking down at the roof, nose toward the upper right. Plain slate maintenance pad, clean silhouette, room at every edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, launch tubes
```

### Chain Dog heavy repair drone

```text
Rustborn Nomads. One Chain Dog, a brutal flying salvage winch hanging from two unequal armored ducted lift fans. A scarred orange gearbox forms its body. A short steel chain passes around an exposed flywheel to a heavy magnetic shoe below. One side wears a thick zinc plate salvaged from a truck door. Greasy bearings, a trembling amber inspection lamp, compact squat silhouette, pronounced off-center weight. Oxidized orange paint, amber work lamps, blackened iron, mismatched zinc panels, brown diesel grime. Close high three-quarter orthographic view, a single fully visible unarmed flying machine, neutral slate ground. Show armor thickness and the repair mechanism at thumbnail scale. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 4:3 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, quadcopters
```

### Repairs under fire

```text
Rustborn Nomads. A Pit Boss flatbed with an offset cab works under a ruined expressway. Three orange armored flying winches with mismatched ducted fans hover alongside damaged convoy vehicles. A visibly sagging chain carries a striped scrap plate down to a split in an allied hull. A magnetic shoe holds it in place while a blue-white weld spits orange sparks. Show one chain already reeling back up beside a finished patch. Oxidized orange paint, amber work lamps, blackened iron, mismatched zinc panels, brown diesel grime. High three-quarter RTS battle view, rain-slick megacity street, hard neon reflections framing readable silhouettes. The repair links connect only to allied machines. Show the split in the armor closing at each point of contact. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, swarm, damage numbers
```

### Rig destroyed

```text
Rustborn Nomads. The Pit Boss cab is blackened, its three cradles empty on a buckled flatbed. Three Chain Dogs plunge with stalled fans, chain tails curling behind them. One gearbox bursts on the wet asphalt in a tight orange flash of hot bolts, loose fan blades and a rolling sprocket. The remaining trucks drive on beside small separate impacts. Heavy gravity and oily smoke. Oxidized orange paint, amber work lamps, blackened iron, mismatched zinc panels, brown diesel grime. High three-quarter RTS view, rain-streaked neon megacity, single frozen instant of abrupt power loss. All repair links extinguished. Small grounded impacts, clear space between the falling drones. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, repair beams, lasers
```

### Rust-Crown War-Rig command hull

```text
Rustborn Nomads. Rust-Crown War-Rig, a colossal unarmed six-wheel convoy command fortress. Huge ribbed tires, a blunt salvaged roadway plow, a raised armored cab, three unequal lattice radio masts roped together with sagging antenna wires. A single white Singularity Core spins in crossed gyroscope rings inside a welded cage above the diesel engine. A ring of amber lamps forms a crooked crown. Every scrap panel has a different history. Oxidized orange paint, amber work lamps, blackened iron, mismatched zinc panels, brown diesel grime. Single mobile fleet flagship, full chassis in frame. High three-quarter orthographic view with the nose toward the upper right, neutral slate staging plaza, strong roof silhouette, clear ground contact or hover shadow. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 3:2 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, defense dome, gun barrels
```

### Command field at battle zoom

```text
Rustborn Nomads. Rust-Crown War-Rig, giant six-wheel land fortress with crooked radio masts and a caged Core dynamo. A vast circle of projected steel chain links lies flat across the road around a scattered allied convoy. Amber bulbs chase one another along the links, a jagged stripe of pale radio static skips across a short section. Paired work lights flicker under the covered trucks. Broken concrete remains visible inside the ring. Oxidized orange paint, amber work lamps, blackened iron, mismatched zinc panels, brown diesel grime. Wide overhead isometric RTS view of a neon megacity street at night. The entire circular command field fits with margin, flat on the ground, open air above it. Show a wide formation inside and one unmarked allied vehicle beyond the edge. MALFUTURE, far-future cyberpunk RTS, hard cel-shaded 3D game art, strong dark ink contours, two-tone shadows, crisp bevels, selective neon highlights. --ar 16:9 --no guns, turrets, weapons, humans, text, HUD, watermarks, photorealism, shield dome, filled disk
```
