/** The page's side of the model library: its worker builds the models, and this uploads them. */
import { earlyWorker, workAhead } from '../engine/workAhead.js';
import type { CpuMesh, FactionModelMap, ModelDef, ModelLibrary, ModelMap, ModelPart } from './models.js';

export type UploadMesh<TGpuMesh, TGl> = ((mesh: CpuMesh) => TGpuMesh) | ((gl: TGl, mesh: CpuMesh) => TGpuMesh);

/** Upload models, giving parts that share a mesh the same upload. */
export function modelUploader<TGpuMesh, TGl>(gl: TGl, uploadMeshFn: UploadMesh<TGpuMesh, TGl>) {
  const uploads = new Map<CpuMesh, TGpuMesh>();

  const uploadPart = (part: ModelPart<CpuMesh>): ModelPart<TGpuMesh> => {
    const existing = uploads.get(part.mesh);
    if (existing !== undefined) return { ...part, mesh: existing };
    const uploaded =
      uploadMeshFn.length === 1
        ? (uploadMeshFn as (mesh: CpuMesh) => TGpuMesh)(part.mesh)
        : (uploadMeshFn as (gl: TGl, mesh: CpuMesh) => TGpuMesh)(gl, part.mesh);
    uploads.set(part.mesh, uploaded);
    return { ...part, mesh: uploaded };
  };

  const uploadModel = (model: ModelDef<CpuMesh>): ModelDef<TGpuMesh> => {
    const parts: Record<string, ModelPart<TGpuMesh>> = {};
    for (const [partName, part] of Object.entries(model.parts)) {
      parts[partName] = uploadPart(part);
    }
    return {
      ...model,
      parts,
      mesh: parts.body ? parts.body.mesh : null,
    };
  };

  const uploadCategory = (group: ModelMap<CpuMesh>): ModelMap<TGpuMesh> => {
    const out: ModelMap<TGpuMesh> = {};
    for (const [id, model] of Object.entries(group)) {
      out[id] = uploadModel(model);
    }
    return out;
  };

  return { uploadModel, uploadCategory };
}

/**
 * Build the base models in a worker, for `uploadModelLibrary`. Its script is worth a long wait: building
 * them on the page means downloading the same code a second time.
 */
export function buildModelsAhead(): () => Promise<ModelLibrary<CpuMesh> | null> {
  return workAhead(
    () => earlyWorker('modelWorker') ?? new Worker(new URL('./modelWorker.ts', import.meta.url), { type: 'module' }),
    import.meta.env.PROD ? 30_000 : undefined,
    30_000
  );
}

export function uploadModelLibrary<TGpuMesh = unknown, TGl = WebGL2RenderingContext>(
  gl: TGl,
  uploadMeshFn: UploadMesh<TGpuMesh, TGl>,
  cpu: ModelLibrary<CpuMesh>
): ModelLibrary<TGpuMesh> {
  const { uploadModel, uploadCategory } = modelUploader(gl, uploadMeshFn);

  const uploadByFaction = (byFaction: FactionModelMap<CpuMesh>): FactionModelMap<TGpuMesh> => {
    const out: FactionModelMap<TGpuMesh> = {};
    for (const [fac, group] of Object.entries(byFaction)) {
      out[fac] = uploadCategory(group);
    }
    return out;
  };

  const buildingsByFaction = uploadByFaction(cpu.buildingsByFaction);
  const unitsByFaction = uploadByFaction(cpu.unitsByFaction);
  const salvageNode = uploadModel(cpu.buildings.salvageNode);

  return {
    buildings: {
      ...buildingsByFaction.ironbloom,
      salvageNode,
    },
    units: unitsByFaction.ironbloom,
    buildingsByFaction,
    unitsByFaction,
    crystals: uploadCategory(cpu.crystals),
    props: uploadCategory({ ...cpu.props, ...cpu.scenery }),
    ambient: uploadCategory(cpu.ambient),
    debris: uploadCategory(cpu.debris),
    expansion: uploadCategory(cpu.expansion),
    features: uploadCategory(cpu.features || {}),
    wave2: uploadCategory(cpu.wave2 || {}),
  };
}
