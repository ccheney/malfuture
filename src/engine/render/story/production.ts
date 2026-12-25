import { frameVesper } from '../homeworld.js';
import { setStoryWater } from './water.js';
import { setStoryEffects } from './effects.js';
import { stageLaunches } from './launch.js';
import type { ComicRenderer } from '../../renderer.js';
import type { BroadcastRecording } from '../../../game/campaign/broadcasts/recordings.js';
import type { CampaignCommandId } from '../../../game/campaign/types.js';
import { WORLD_SIZE } from '../../math.js';
import { Composition, type StoryShot } from './compose.js';
import { StoryCompany } from './roles.js';
import { StoryCamera } from './camera.js';
import { direct } from './direction.js';
import { storyModels } from './library.js';
import { establishingLens, loadLocation, locationKey, type Location } from './locations.js';

const mid = WORLD_SIZE / 2;

export class Production {
  readonly frame = new Composition();
  private readonly rehearsal = new Composition();
  private readonly camera = new StoryCamera();
  private readonly sets = new Map<string, Location>();
  private readonly company: StoryCompany;
  private readonly renderer: ComicRenderer;
  private last: Location | null = null;
  private previous: ComicRenderer['map'] = null;
  private previousHorizon: ComicRenderer['horizonStateOverride'] = null;
  constructor(renderer: ComicRenderer) {
    this.renderer = renderer;
    renderer.loadCampaignScenery();
    this.company = new StoryCompany(renderer.gl, renderer.modelLibrary!, storyModels());
  }

  materialize(id: string, command: CampaignCommandId) {
    const key = locationKey(id, command);
    let set = this.sets.get(key);
    if (!set) {
      set = loadLocation(key, command);
      if (this.sets.size >= 3) {
        for (const [k, v] of this.sets)
          if (v !== this.last) {
            this.sets.delete(k);
            break;
          }
      }
      this.sets.set(key, set);
    }
    return set;
  }

  // Prepare the next two casts before the cut. No active camera, map
  // bindings, fog textures or scene clocks change while the player fights.
  prime(track: BroadcastRecording, shots: readonly StoryShot[], first: number) {
    const end = Math.min(shots.length, first + 2);
    for (let i = first; i < end; i++) {
      this.rehearsal.sample(track, shots, shots[i].startMs, false, direct);
      if (i === first) this.materialize(track.id, this.rehearsal.command);
      for (const item of this.rehearsal.objects) this.company.resolve(item.model);
    }
  }

  private takeSet(location: Location) {
    const renderer = this.renderer;
    if (this.last === location && renderer.map === location.map) return;
    if (!this.last || renderer.map !== this.last.map) {
      this.previous = renderer.map;
      this.previousHorizon = renderer.horizonStateOverride;
    }
    renderer.horizonStateOverride = null;
    renderer.initMap(location.map);
    this.last = location;
  }
  render(track: BroadcastRecording, shots: readonly StoryShot[], ms: number, reduced: boolean, tractors = 9) {
    const c = this.frame;
    c.tractors = tractors;
    c.sample(track, shots, ms, reduced, direct);
    const set = this.materialize(c.id, c.command);
    const renderer = this.renderer;

    const { city, origin } = set;
    city.time = c.time;
    const orbital = c.rise !== null;
    const horizon = orbital || /^(after-|landing-|lift-|view$|yard-6)/.test(c.id) ? 'fractured' : 'intact';
    // The terrain rim and atmosphere both consult the *map* horizon.
    // This is the production's own city, never a running simulation map.
    set.map.horizonState = horizon;
    this.takeSet(set);
    if (renderer.horizonStateOverride !== horizon) renderer.setHorizonState(horizon);
    renderer.setIntroDayGrade(c.grade);
    if (c.rise !== null) {
      // A view over the torn east edge. The engineer's later ascent
      // shows the entire plate, here the audience stands on it.
      const f = c.rise;
      this.camera.lookAt(
        {
          x: WORLD_SIZE - 11 + 116 * f,
          y: 0,
          z: mid + 48 - 28 * f,
          distance: 48 + 120 * f,
          yaw: 12 + 4 * f,
          pitch: 66 + 15 * f,
          fov: 53,
        },
        0,
        0,
        0,
        true
      );
    } else if (c.landmark) {
      this.camera.lookAt(establishingLens(c, set), ...set.landmark);
    } else {
      this.camera.lookAt(c.lens, ...origin);
      c.put('story_platform', 0, 0, 0);
    }
    const wide = c.landmark || orbital;
    frameVesper(this.camera, wide ? null : c.vesper, origin, horizon === 'fractured');
    this.company.place(city, wide ? [] : c.objects, origin, c.command);
    setStoryWater(renderer, wide ? [] : c.surfaces, origin);
    const effects = wide ? [] : c.effects;
    stageLaunches(city, wide ? [] : c.launches, origin, effects, c.command);
    setStoryEffects(city, effects, origin, c.time);
    renderer.render(city, this.camera, null, c.time, 1);
  }

  release() {
    if (!this.last) return;
    const r = this.renderer;

    setStoryWater(r, [], []);
    r.setIntroDayGrade(0);
    if (r.map === this.last.map) {
      r.horizonStateOverride = this.previousHorizon;
      r.initMap(this.previous);
    }
    this.last = null;
    this.previous = null;
  }
  dispose() {
    this.release();
    this.company.dispose();
  }
}
