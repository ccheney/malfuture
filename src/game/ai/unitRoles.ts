// Each unit owns its assignments in one place. Tactical passes sometimes
// overlap briefly (e.g. retreat from a contested relay), so preempting a
// role must not silently drop another mission or its cleanup payload.
import type { ReserveCheckOptions } from './squadCommander.js';

type Role = keyof ReserveCheckOptions | 'retreat';
export type UnitRoles = Map<number, Map<Role, unknown>>;

// Typed per-mission views keep payloads local to their users. They contain
// no independent assignment state and survive replay graph cloning.
class RoleView<T> {
  readonly assignments: UnitRoles;
  readonly role: Role;
  constructor(assignments: UnitRoles, role: Role) {
    this.assignments = assignments;
    this.role = role;
  }

  get size(): number {
    let n = 0;
    for (const roles of this.assignments.values()) if (roles.has(this.role)) n++;
    return n;
  }
  has(id: number): boolean {
    return this.assignments.get(id)?.has(this.role) ?? false;
  }
  get(id: number): T | undefined {
    return this.assignments.get(id)?.get(this.role) as T | undefined;
  }
  set(id: number, payload: T): this {
    let roles = this.assignments.get(id);
    if (!roles) this.assignments.set(id, (roles = new Map()));
    roles.set(this.role, payload);
    return this;
  }
  delete(id: number): boolean {
    const roles = this.assignments.get(id);
    if (!roles?.delete(this.role)) return false;
    if (!roles.size) this.assignments.delete(id);
    return true;
  }
  clear(): void {
    for (const id of this.keys()) this.delete(id);
  }
  *keys() {
    for (const [id, roles] of this.assignments) if (roles.has(this.role)) yield id;
  }
}
export class RoleSet extends RoleView<true> {
  add(id: number): this {
    return this.set(id, true);
  }
  [Symbol.iterator]() {
    return this.keys();
  }
  values() {
    return this.keys();
  }
}
export class RoleMap<T> extends RoleView<T> {
  *entries(): Generator<[number, T]> {
    for (const [id, roles] of this.assignments) if (roles.has(this.role)) yield [id, roles.get(this.role) as T];
  }
  *values() {
    for (const roles of this.assignments.values()) if (roles.has(this.role)) yield roles.get(this.role) as T;
  }
  [Symbol.iterator]() {
    return this.entries();
  }
}
