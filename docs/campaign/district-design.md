# Building the Last District

The skyline belongs to the command. The street belongs to the mission. An Ironbloom shift bus leaves twin tread marks on the sand fan. The damaged bus leaves one. On a return to the Time Office, the same foundry town has a line outside a sealed window and later a band cart on the road.

## Scale

Each live [home visit](../../src/game/campaign/content/homeMaps.ts) keeps its 25 named addresses and the transit links between them. Wider roads and a larger footprint give the command room for working neighborhoods behind the first courtyard. The table counts buildings from the new skyline collection inside the playable boundary. It excludes existing buildings, other local landmarks and the scenery beyond the map. Ranges cover all three visits or all nine chapters at their default seeds.

| Command | Earlier home, tiles | Expanded home, tiles | At home | Per chapter | What to look for |
| --- | ---: | ---: | ---: | ---: | --- |
| Ironbloom | 48 × 44 | 150 × 141 | 160–166 | 29–231 | Flywheel halls, hoists and lunch arcades along the shift road |
| Glassbone | 40 × 65 | 148 × 176 | 188–190 | 47–244 | Twin spires, garment terraces, mail chutes and a street projector |
| Chitin | 55 × 55 | 174 × 174 | 219–221 | 39–279 | Shell vaults, dew collectors, brood chambers and luminous reed beds |
| Aurelia | 60 × 45 | 180 × 150 | 230–240 | 51–244 | Brass crowns above white colonnades, sun collectors and hotel terraces |
| Rustborn | 65 × 45 | 180 × 163 | 229–239 | 38–262 | Salvage hoists, roadside markets, toll booths and a traveling school |

The [model library](../../src/assets/campaign/districtLibrary.ts) registers 123 home pieces, 209 chapter pieces, 35 skyline buildings and 126 variations of street furniture and ground details. These are procedural meshes built with the existing game materials. At full scale the tallest building in each set rises about 28 world units. A tile measures two world units across.

## Laying out a block

- **Start at the address.** The [chapter plans](../../src/game/map/campaign/chapters) identify a focal installation, supporting objects, street furniture and route markings. [Home plans](../../src/game/map/campaign/homes) add visit-specific installations before filling the surrounding streets. A local name resolves to a command model. An `@` prefix selects an existing city prop. This follows the approach in [The Level Design Book](https://book.leveldesignbook.com/process/env-art) of preserving the level’s function while giving the environment a specific history.
- **Keep the curb separate from the route.** Lamps, low rails and service equipment follow road edges. Shallow terrace houses face major streets. A clear passage runs past the storefronts. The distinction between the frontage, through path and furniture zone comes from [NACTO’s sidewalk zones](https://nacto.org/publication/urban-street-design-guide/street-design-elements/sidewalks/sidewalk-zones/).
- **Check the view from play height.** Taller corners sit behind the approach. The near side steps down to markets and arcades. Ground finishes are quieter than unit colors. [Blizzard’s RTS mapmaking guidance](https://news.blizzard.com/en-gb/article/20097658/mapmaking-best-practices-in-art-and-performance) informed the emphasis on clear routes, contrast and unobstructed play. [Camera cutaways](../../src/engine/render/campaignCutaways.ts) fade obstructing architecture using visible actors. They test the outer bounds of the building, so an arch can fade even when the opening is clear.
- **Give convoys room to turn.** [Plot checks](../../src/game/map/campaign/plotting.ts) keep new foundations off the road and reserve space around bridges, resources, starter yards and arrival points. Compact blocks can use smaller versions of a model, move a kiosk to the edge of a deployment area or omit optional props. The last Rustborn chapter reserves two extra turning bays on the road to the lookout. The tow rigs stalled there in a live movement test even though a route existed.

## Rechecking a change

Run `bun run test tests/campaignDistricts.test.ts tests/campaignCutaways.test.ts tests/campaignFullEndToEnd.test.ts` for geometry, placements, sightlines and live progression. Then run `bun tools/probe-campaign-routes.mjs` for the standard rival-AI sweep. Counts in the [mission ledger](integration-review.md#mission-ledger) use the authored seed. The probe uses the command desk’s standard seed.

The expansion audit loaded each chapter and visit at its default seed and the three difficulty seeds. All 240 loads passed map validation. Every chapter’s principal model was present at its designated address, and every requested custom site model appeared somewhere in its mission. Supporting props are conditional. At the default seeds 24 of the 1,125 chapter addresses had no room for a member of their local group. Those addresses retain the underlying street plan. The tenfold target counts placed scenery, including ground pieces, and does not measure frame rate or play duration.
