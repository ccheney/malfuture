# Building the Last District

The skyline belongs to the command. The street belongs to the mission. An Ironbloom shift bus leaves twin tread marks on the sand fan. The damaged bus leaves one. On a return to the Time Office, the same foundry town has a line outside a sealed window and later a band cart on the road.

## Scale

Each live [home visit](../../src/game/campaign/content/homeMaps.ts) keeps its 25 named addresses and the transit links between them. Wider roads and a larger footprint give the command room for working neighborhoods behind the first courtyard. The counts cover the faction skyline models inside the playable boundary. They exclude skirmish buildings, local landmarks and the scenery beyond the map. Heights use world units and include the scale applied by the renderer. Ranges cover all three visits or all nine chapters at their default seeds.

| Command | Earlier home, tiles | Expanded home, tiles | Headquarters height | Faction buildings at home | Per chapter |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ironbloom | 48 × 44 | 150 × 141 | 78.6 | 114–119 | 24–185 |
| Glassbone | 40 × 65 | 148 × 176 | 91.9 | 141–143 | 37–195 |
| Chitin | 55 × 55 | 174 × 174 | 71.7 | 162–164 | 31–223 |
| Aurelia | 60 × 45 | 180 × 150 | 76.8 | 173–181 | 41–195 |
| Rustborn | 65 × 45 | 180 × 163 | 67.4 | 170–178 | 30–209 |

The [model library](../../src/assets/campaign/districtLibrary.ts) registers 123 home pieces, 209 chapter pieces, 85 skyline buildings and 126 variations of street furniture and ground details. These are procedural meshes built with the existing game materials. One tile measures two world units across.

## The headquarters approach

Each hall spans roughly twice its previous width and depth. [Upper stories](../../src/assets/campaign/homeCrowns.ts) bring the roofs to between four and five times their former heights. A pair of roof fans flanks the Time Office clock. Glassbone’s two mail towers meet at an envelope-shaped bridge. Chitin’s lantern hangs in a second set of ribs. The solar hotel has a suspended sun and Rustborn’s lattice derricks support a turning hoist above the boxcar.

The [arrival view](../../src/game/campaign/runtime/homeView.ts) frames the arrival court and the top of the building at once. The Glassbone approach looks along the landing so the camera can see the first courier beside the mail towers. Peaceful home visits give the visiting team sight of the public square within 65 tiles of the entrance. The rest of the neighborhood still requires exploration. Ordinary missions retain their usual sight and zoom settings.

## Working displays

The [sign mount list](../../src/assets/campaign/liveSigns.ts) sets the position of each physical casing and its screen. The five command halls and 40 of the surrounding building designs use the existing [HTML-in-Canvas atlas](../../src/engine/htmlSignageAtlas.ts). During a home visit, the public display carries the localized name of the home, the short faction name and its slogan. Market prices, transit updates, fuel stops and hotel signs use the existing live tiles. The renderer keeps its Canvas2D fallback. With live signage disabled the frame and inset slats remain.

The large clock on the Time Office uses the player's local hour and minute. A [renderer clock](../../src/engine/render/timeOfficeClock.ts) samples the device time once per second as frames are drawn. The hour hand advances between hours and the minute hand tracks seconds. The visible mesh and its shadow share the angles. The simulation, save data and replays never receive the player's time. The separate shift clock at Gate 47 keeps the story time of six minutes past.

## Laying out a block

- **Separate repeated silhouettes.** The [skyline pass](../../src/game/map/campaign/skyline.ts) considers the distance to the nearest copy of a design, including across block boundaries. Every fourth eligible home lot and every fifth chapter lot takes a compatible shop, tower or sign from the existing skirmish sets. The near side of a road can take a narrow sign mast. A larger corner can host a hotel, market or tower. Mounted signs disappear along with their building during a camera cutaway.
- **Start at the address.** The [chapter plans](../../src/game/map/campaign/chapters) identify a focal installation, supporting objects, street furniture and route markings. [Home plans](../../src/game/map/campaign/homes) add visit-specific installations before filling the surrounding streets. A local name resolves to a command model. An `@` prefix selects an existing city prop. This follows the approach in [The Level Design Book](https://book.leveldesignbook.com/process/env-art) of preserving the level’s function while giving the environment a specific history.
- **Keep the curb separate from the route.** Lamps, low rails and service equipment follow road edges. Shallow terrace houses face major streets. A clear passage runs past the storefronts. The distinction between the frontage, through path and furniture zone comes from [NACTO’s sidewalk zones](https://nacto.org/publication/urban-street-design-guide/street-design-elements/sidewalks/sidewalk-zones/).
- **Check the view from play height.** Taller corners sit behind the approach. The near side steps down to markets and arcades. Ground finishes are quieter than unit colors. [Blizzard’s RTS mapmaking guidance](https://news.blizzard.com/en-gb/article/20097658/mapmaking-best-practices-in-art-and-performance) informed the emphasis on clear routes, contrast and unobstructed play. [Camera cutaways](../../src/engine/render/campaignCutaways.ts) fade obstructing architecture using visible actors. They test the outer bounds of the building, so an arch can fade even when the opening is clear.
- **Give convoys room to turn.** [Plot checks](../../src/game/map/campaign/plotting.ts) keep new foundations off the road and reserve space around bridges, resources, starter yards and arrival points. Compact blocks can use smaller versions of a model, move a kiosk to the edge of a deployment area or omit optional props. The last Rustborn chapter reserves two extra turning bays on the road to the lookout. The tow rigs stalled there in a live movement test even though a route existed.

## Rechecking a change

Run `bun run test tests/campaignDistricts.test.ts tests/campaignCutaways.test.ts tests/campaignSignage.test.ts tests/campaignTimeOffice.test.ts tests/campaignFullEndToEnd.test.ts` for geometry, placements, sightlines and live progression. Then run `bun tools/probe-campaign-routes.mjs` for the standard rival-AI sweep. Counts in the [mission ledger](integration-review.md#mission-ledger) use the authored seed. The probe uses the command desk’s standard seed.

The expansion audit loaded each chapter and visit at its default seed and the three difficulty seeds. All 240 loads passed map validation. Every chapter’s principal model was present at its designated address, and every requested custom site model appeared somewhere in its mission. Supporting props are conditional. At the default seeds 24 of the 1,125 chapter addresses had no room for a member of their local group. Those addresses retain the underlying street plan. The tenfold target counts placed scenery, including ground pieces, and does not measure frame rate or play duration.
