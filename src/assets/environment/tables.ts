/**
 * What the page has to know about the scenery without the code that sculpts it, which only the model
 * worker needs. A build writes these values out as plain data: see `writeOutTables` in `vite.config.ts`.
 * They must stay plain objects, arrays, sets, strings and numbers.
 */
export { districtSkins, softScenery, variants, variantSource } from './catalog.js';
export { cropTypes, ruralTypes } from './farmland.js';
export { frontierTypes } from './frontier.js';
export { infrastructureScreens } from './infrastructure.js';
export { landscapeVariants } from './landscape.js';
export { marinas } from './marina.js';
export { apartments, fringe, shops, spHomes } from './neighborhoods.js';
export { relicTypes } from './reclamation.js';
export { roadsideTypes } from './roadside.js';
export { cityScreens, towerNames } from './skyline.js';
export { traceTypes } from './traces.js';
export { understoryTypes, woodlandTypes } from './woodlands.js';
