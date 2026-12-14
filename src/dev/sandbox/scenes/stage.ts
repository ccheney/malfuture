import { buildEchoRig, echoJoints, poseFace, poseLegs } from '../../../assets/characters/echoRig.js';
import type { ComicRenderer } from '../../../engine/renderer.js';
import { uploadMesh } from '../../../engine/gl.js';
import type { ModelMap } from '../../../assets/models.js';
import type { UploadedMeshLike } from '../../../engine/render/programsAndBuffers.js';
import { sceneItem, deformPart } from '../../../engine/render/sceneCast.js';
import { depot } from './depot.js';
import { act, type Actor } from './hall.js';

export function installCast(gl: WebGL2RenderingContext, features: ModelMap<UploadedMeshLike>) {
  const rig = buildEchoRig();
  const set = uploadMesh(gl, depot());
  features.berth = {
    id: 'berth',
    parts: { body: { mesh: set, pivot: [0, 0, 0] as [number, number, number], parent: null } },
    mesh: set,
  };
  const shared = new Map<string, UploadedMeshLike>();
  for (const id of ['driver', 'lookout']) {
    const parts = Object.fromEntries(
      Object.entries(rig.meshes).map(([key, cpu]) => {
        const dynamic = key === 'face' || key === 'legs';
        const mesh = shared.get(key) ?? uploadMesh(gl, cpu, { dynamic });
        if (!dynamic) shared.set(key, mesh);
        return [key, { mesh, pivot: [0, 0, 0] as [number, number, number], parent: null }];
      })
    );
    features[id] = { id, parts, mesh: null };
  }
  return (renderer: ComicRenderer) => {
    const setItem = sceneItem(renderer, 'berth').item;
    const actors = ['driver', 'lookout'].map((key, id) => {
      const { item, pose } = sceneItem(renderer, key);
      const stream = (name: string) =>
        deformPart(
          gl,
          item.model.parts.find((part) => part.role === name)!,
          rig.meshes[name]
        );
      const face = stream('face'),
        legs = stream('legs');
      return {
        item,
        update(t: number) {
          const p = act(t, id as Actor);
          pose(echoJoints(p));
          face((rest, out) => poseFace(rest, out, rig.regions, p));
          legs((rest, out) => poseLegs(rest, out, p));
        },
      };
    });
    const list = [setItem, ...actors.map((a) => a.item)];
    return (t: number) => {
      for (const actor of actors) actor.update(t);
      return list;
    };
  };
}
