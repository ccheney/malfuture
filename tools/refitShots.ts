// Used only by the offline renderer and tests that compare the depicted
// formation to the grant in a live campaign simulation.
type Actor = [model: string, scale: number, x: number, back: number, heading: number];
type Shot = [pitch: number, distance: number, panY: number, actors: Actor[]];

const shot = (actors: Actor[], pitch = 0.4): Shot => [pitch, 30, 3.15, actors];
const solo = (type: string, yaw = -0.9, pitch?: number) => shot([[type, 1, 0, 0, yaw]], pitch);
const pair = (type: string, span = 3.85, yaw = -0.77, pitch?: number) =>
  shot([[type, 1, -span, 0, yaw], [type, 0.92, span, 1.8, yaw - 0.04]], pitch);
const squad = (lead: string, flank: string, span = 5.25, back = 3.4) =>
  shot([[flank, 0.76, -span, back, -0.49], [flank, 0.78, span, back, -0.65], [lead, 1, 0, -1.55, -0.63]], 0.34);
const wall = shot([['wall', 0.92, -7.2, -0.9, -0.12], ['wall', 0.92, 0, 0, -0.12], ['wall', 0.92, 7.2, 0.9, -0.12]], 0.44);

// Keys identify the mission and the refit, independently of the battle plan.
export const refitShots: Record<string, Shot> = {
  'ironbloom-2-a': pair('droid', 3.65),
  'ironbloom-2-b': wall,
  'ironbloom-5-a': solo('flamer'),
  'ironbloom-5-b': pair('engineer'),
  'ironbloom-8-a': squad('engineer', 'droid', 6.45),
  'ironbloom-8-b': solo('tank'),
  'glassbone-2-a': solo('scout'),
  'glassbone-2-b': solo('silo', -0.73, 0.32),
  'glassbone-5-a': shot([
    ['engineer', 0.9, 0, 2.6, -0.6],
    ['droid', 0.84, -5.6, -1.4, -0.49],
    ['droid', 0.84, 5.6, -1.4, -0.65],
  ], 0.42),
  'glassbone-5-b': solo('tank'),
  'glassbone-8-a': solo('legend_mirror', -0.45, 0.27),
  'glassbone-8-b': pair('rocket'),
  'chitin-2-a': squad('droid', 'droid', 6.2, 3.6),
  'chitin-2-b': wall,
  'chitin-5-a': pair('purge'),
  'chitin-5-b': solo('viridian', 0, 0.31),
  'chitin-8-a': solo('siege'),
  'chitin-8-b': pair('tank'),
  'aurelia-2-a': pair('power', 4.55, -0.58, 0.31),
  'aurelia-2-b': squad('rocket', 'droid'),
  'aurelia-5-a': solo('power', -0.57, 0.31),
  'aurelia-5-b': solo('power', 0.64, 0.39),
  'aurelia-8-a': solo('dropship', -0.69, 0.52),
  'aurelia-8-b': shot([['gunship', 1, -3.25, 0, -0.76], ['gunship', 0.92, 3.25, 3.4, -0.8]], 0.52),
  'rustborn-2-a': solo('salvager'),
  'rustborn-2-b': solo('salvager', -0.56, 0.32),
  'rustborn-5-a': solo('tank'),
  'rustborn-5-b': solo('factory', -0.61, 0.43),
  'rustborn-8-a': solo('factory', -0.79, 0.33),
  'rustborn-8-b': solo('leviathan', -0.91, 0.38),
};
