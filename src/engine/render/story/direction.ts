import { ironbloom } from './ironbloom.js';
import { glassbone } from './glassbone.js';
import { chitin } from './chitin.js';
import { aurelia } from './aurelia.js';
import { rustborn } from './rustborn.js';
import { prologue } from './prologue.js';
import { broadcast } from './broadcast.js';
import { directWarFilm } from './war/index.js';
import { fracture } from './fracture.js';
import type { StoryStage } from './stage.js';

const voices = { ironbloom, glassbone, chitin, aurelia, rustborn };

export function direct(s: StoryStage) {
  const id = s.id;
  if (id.startsWith('dw/')) directWarFilm(s);
  else if (id.startsWith('of-') || id === 'twelve-days') prologue(s);
  else if (id === 'clinic' || /^b[123]-/.test(id)) broadcast(s);
  else if (
    id.startsWith('yard-') ||
    id === 'last-mile' ||
    id === 'view' ||
    id === 'after-hospital' ||
    id === 'after-pool'
  )
    fracture(s);
  else voices[s.command](s);
}
