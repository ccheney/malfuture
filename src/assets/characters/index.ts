import type { ModelDef } from '../models.js';

export interface CharacterModel extends ModelDef {
  kind: 'character';
  name: string;
  role: string;
}
