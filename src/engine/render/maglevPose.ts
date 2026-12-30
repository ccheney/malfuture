import { projectMaglevPath, sampleClosedPath, type FilletedClosedPath } from '../../game/map/maglevPath.js';
import { guestTrainInterval } from '../../game/sim/netMaglev.js';
import type { MaglevTrain, MaglevTrainCar } from '../../game/worldMechanics.js';
import { clamp, lerp } from '../math.js';

type Train = Pick<MaglevTrain, 'x' | 'z' | 'prevX' | 'prevZ' | 'yaw' | 'arcDist' | 'cars'>;

function point() {
  return { x: 0, z: 0, yaw: 0 };
}

/** Render-only scratch. The engine, both coaches and their lights share one interpolated distance. */
export class MaglevPose {
  readonly lead = point();
  readonly cars = [point(), point()];
  private readonly front = point();
  private readonly back = point();

  private place(path: FilletedClosedPath, distance: number, target: MaglevTrainCar) {
    sampleClosedPath(path, distance, target);
    // Face along the span between the bogies. A single segment's tangent snaps at each bend.
    sampleClosedPath(path, distance + 1.45, this.front);
    sampleClosedPath(path, distance - 1.45, this.back);
    target.yaw = Math.atan2(this.front.x - this.back.x, this.front.z - this.back.z);
  }

  sample(train: Train, path: FilletedClosedPath | undefined, alpha: number) {
    const t = clamp(alpha, 0, 1);
    const px = train.prevX ?? train.x;
    const pz = train.prevZ ?? train.z;
    if (path?.points.length && path.totalLen > 0 && train.arcDist != null && Number.isFinite(train.arcDist)) {
      const interval = guestTrainInterval(train);
      let distance = train.arcDist;
      let previous = distance;
      if (interval) {
        distance = projectMaglevPath(path, interval.to[0], interval.to[2]).arcDist;
        previous = projectMaglevPath(path, interval.from[0], interval.from[2]).arcDist;
      } else if (t < 1 && (px !== train.x || pz !== train.z)) {
        previous = projectMaglevPath(path, px, pz).arcDist;
      }
      // Take the short way across the seam of the closed track.
      const delta = distance - previous;
      distance -= (1 - (interval?.fraction ?? t)) * (delta - Math.round(delta / path.totalLen) * path.totalLen);
      this.place(path, distance, this.lead);
      this.place(path, distance - 4.8, this.cars[0]);
      this.place(path, distance - 9.6, this.cars[1]);
    } else {
      // Preview actors and legacy snapshots can supply explicit poses without a track distance.
      this.lead.x = lerp(px, train.x, t);
      this.lead.z = lerp(pz, train.z, t);
      this.lead.yaw = train.yaw ?? 0;
      for (let i = 0; i < this.cars.length; i++) {
        const car = train.cars?.[i];
        const spacing = (i + 1) * 4.8;
        this.cars[i].x = this.lead.x + (car ? car.x - train.x : -Math.sin(this.lead.yaw) * spacing);
        this.cars[i].z = this.lead.z + (car ? car.z - train.z : -Math.cos(this.lead.yaw) * spacing);
        this.cars[i].yaw = car?.yaw ?? this.lead.yaw;
      }
    }
    return this;
  }
}
