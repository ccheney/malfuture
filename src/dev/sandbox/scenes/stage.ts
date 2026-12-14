import type { ComicRenderer } from '../../../engine/renderer.js';
import type { CharacterModel } from '../../../assets/characters/index.js';
import { uploadMesh } from '../../../engine/gl.js';
import type { ModelMap, Vec3Tuple } from '../../../assets/models.js';
import type { UploadedMeshLike } from '../../../engine/render/programsAndBuffers.js';
import { sceneItem, deformPart } from '../../../engine/render/sceneCast.js';
import { depot } from './depot.js';
import { act, type Actor } from './hall.js';
import { poseGenesis } from './performer.js';

export function installCast(
  gl: WebGL2RenderingContext,
  features: ModelMap<UploadedMeshLike>,
  characters: CharacterModel[]
) {
  const cast = characters.filter((c) => c.id === 'genesis9' || c.id === 'genesis9-pixie');
  if (!cast.length) return () => () => [];
  const set = uploadMesh(gl, depot());
  features.berth = { id: 'berth', parts: { body: { mesh: set, pivot: [0, 0, 0], parent: null } }, mesh: set };
  for (const c of cast) {
    const id = 'cast:' + c.id;
    const parts = Object.fromEntries(
      Object.entries(c.parts).map(([role, p]) => [
        role,
        { mesh: uploadMesh(gl, p.mesh, { dynamic: true }), pivot: [0, 0, 0] as Vec3Tuple, parent: null },
      ])
    );
    features[id] = { id, parts, mesh: null };
  }
  return (renderer: ComicRenderer) => {
    const actors = cast.map((c, id) => {
      const item = sceneItem(renderer, 'cast:' + c.id);
      const streams = item.model.parts.map((part) => ({
        role: part.role!,
        write: deformPart(gl, part, c.parts[part.role!].mesh),
      }));
      return {
        item,
        update(t: number) {
          const p = act(t, id as Actor);
          for (const s of streams) s.write((rest, out) => poseGenesis(rest, out, s.role, p));
        },
      };
    });
    const list = [sceneItem(renderer, 'berth'), ...actors.map((a) => a.item)];
    return (t: number) => {
      for (const actor of actors) actor.update(t);
      return list;
    };
  };
}
