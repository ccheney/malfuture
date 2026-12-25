/** Builds the model library away from the main thread. See `buildModelsAhead`. */
import { WORK_STARTED } from '../engine/workAhead.js';
import { buildCpuModels } from './models.js';

self.postMessage(WORK_STARTED);
const models = buildCpuModels({ campaign: false });
const buffers = new Set<ArrayBuffer>();
const collect = (value: unknown): void => {
  if (!value || typeof value !== 'object') return;
  if (ArrayBuffer.isView(value)) buffers.add(value.buffer as ArrayBuffer);
  else for (const item of Object.values(value)) collect(item);
};
collect(models);
self.postMessage(models, { transfer: [...buffers] });
