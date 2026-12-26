import { keepTrying } from '../engine/pageLoader.js';
/** Builds the model library away from the main thread. See `buildModelsAhead`. */
import { WORK_STARTED } from '../engine/workAhead.js';
import { loadModelLibrary } from './modelGlb.js';

self.postMessage(WORK_STARTED);
async function load() {
  const models = import.meta.env.PROD
    ? await loadModelLibrary()
    : (await keepTrying(() => import('./models.js'))).buildCpuModels({ campaign: false });
  const buffers = new Set<ArrayBuffer>();
  const collect = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    if (ArrayBuffer.isView(value)) buffers.add(value.buffer as ArrayBuffer);
    else for (const item of Object.values(value)) collect(item);
  };
  collect(models);
  self.postMessage(models, { transfer: [...buffers] });
}
// Ask the page to use its existing builder fallback on a failed or interrupted download.
void load().catch(() => self.postMessage(null));
