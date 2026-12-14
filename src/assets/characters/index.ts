import type { MeshBuilder } from '../../engine/meshBuilder.js';
import type { ModelDef } from '../models.js';
import { buildEcho } from './echo.js';
import { buildRelay } from './relay.js';

export interface CharacterModel extends ModelDef {
  kind: 'character';
  name: string;
  role: string;
}

function character(
  id: string,
  name: string,
  role: string,
  geometry: Record<string, MeshBuilder> & { body: MeshBuilder }
): CharacterModel {
  const parts: ModelDef['parts'] = {};
  for (const [key, builder] of Object.entries(geometry)) {
    const mesh = builder.build();
    parts[key] = { mesh, pivot: [0, 0, 0], parent: null };
  }
  return { kind: 'character', id, name, role, parts, mesh: parts.body.mesh };
}

export function buildCharacters(): CharacterModel[] {
  return [
    character('echo', 'Echo', 'Street runner', buildEcho()),
    character('relay', 'Relay', 'Signal courier', buildRelay()),
  ];
}
