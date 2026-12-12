/**
 * Deep-mechanics WebMCP action tools (`src/net/webmcp/expansionTools.ts`):
 * - `launchpad_action`: build Starship rocket, load 5 Starshield satellites, and launch orbital passes
 * - `advance_wonder`: advance an owned Wonder toward Wonder Victory
 * - `use_tactical_ability`: drop pod, drop bunker, compound lockdown, bridge hack, factory sabotage
 * - `set_diplomacy`: multiplayer human-vs-human war/ceasefire/ally stance
 * - `post_bounty`: post a Vitrix credit bounty on an enemy team in multiplayer
 * - `pack_or_deploy_yard`: pack Construction Yard into an MCV or deploy an MCV into a Yard
 *
 * Purely wraps validated simulation commands via `runCommand`; zero direct sim mutation.
 */

import type { WebMcpToolDefinitionLike } from '../webmcp.js';
import type { StrategicPlanState } from './strategicContext.js';
import type { WebMcpCommandRunnerContext } from './tacticalTools.js';

export const WEBMCP_EXPANSION_ACTION_TOOL_NAMES = Object.freeze([
  'launchpad_action',
  'advance_wonder',
  'use_tactical_ability',
  'set_diplomacy',
  'post_bounty',
  'pack_or_deploy_yard',
  'cancel_production',
  'set_strategic_plan',
] as const);

export interface ExpansionToolContext extends WebMcpCommandRunnerContext {
  setStrategicPlan?: (focus: string) => StrategicPlanState;
}

export function buildExpansionActionTools(ctx: ExpansionToolContext): WebMcpToolDefinitionLike[] {
  const launchpadAction = ctx.wrapTool(
    {
      name: 'launchpad_action',
      description:
        'Operate an owned Orbital Launchpad: "build_rocket" builds the reusable Starship stack (900cr, 220al), "build_sat" loads 5 Starshield satellites (325cr, 75al), and "launch" launches the rocket to deploy orbital recon/shield passes (0 cost). Check building.rocketStage in get_tactical_snapshot.',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: ['build_rocket', 'build_sat', 'launch'],
            description: 'Launchpad stage command',
          },
          buildingId: {
            type: 'integer',
            description: 'Optional Launchpad building ID (defaults to first ready Launchpad)',
          },
          requestId: { type: 'string' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { action: 'build_rocket' | 'build_sat' | 'launch'; buildingId?: number; requestId?: string }) => {
      const action = input.action;
      if (action !== 'build_rocket' && action !== 'build_sat' && action !== 'launch') {
        return { ok: false, error: `Invalid launchpad action "${String(action)}"` };
      }
      const res = await ctx.runCommand(
        'launchpadAction',
        {
          action,
          ...(typeof input.buildingId === 'number' ? { buildingId: input.buildingId } : {}),
        },
        `Launchpad ${action}`,
        input.requestId ? { requestId: input.requestId } : undefined
      );
      if (!res.ok) return res;
      return { ...res, ok: true, action };
    }
  );

  const advanceWonder = ctx.wrapTool(
    {
      name: 'advance_wonder',
      description:
        'Advance an owned Wonder structure to the next construction stage (Stage 1 -> 2 -> 3 triggers the Wonder Victory countdown).',
      inputSchema: {
        type: 'object',
        properties: {
          buildingId: {
            type: 'integer',
            description: 'Optional Wonder building ID (defaults to your owned Wonder)',
          },
          requestId: { type: 'string' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { buildingId?: number; requestId?: string }) => {
      const { sim, localTeam } = ctx.requireActiveSim();
      let buildingId = input.buildingId;
      if (typeof buildingId !== 'number') {
        const wonder = (sim.buildings || []).find((b) => b && b.team === localTeam && b.hp > 0 && b.type === 'wonder');
        if (!wonder) return { ok: false, error: 'No owned Wonder building found' };
        buildingId = wonder.id;
      }
      const res = await ctx.runCommand(
        'advanceWonder',
        { buildingId },
        `Advance Wonder #${buildingId}`,
        input.requestId ? { requestId: input.requestId } : undefined
      );
      if (!res.ok) return res;
      return { ...res, ok: true, buildingId };
    }
  );

  const useTacticalAbility = ctx.wrapTool(
    {
      name: 'use_tactical_ability',
      description:
        'Tactical abilities include "load_dropship" (board infantry by unitIds and dropshipId), "unload_dropship" (fly to x,z and unload), "drop_pod" (deploy drop pod at x,z), "drop_bunker" (deploy fortified bunker at x,z), "lockdown" (fortify an owned building with +60% armor), "hack_bridge" (send units to restore a destroyed bridge), "sabotage_factory" (send engineer/sapper to sabotage an enemy production structure), "spring_sleeper" (spring an owned camouflaged sleeper ambush), "tow_target" (order Tow Rigs to tow a crippled unit/wreck/hulk), or "attack_prop" (order units to destroy a map prop/choke/barrel by propId).',
      inputSchema: {
        type: 'object',
        properties: {
          ability: {
            type: 'string',
            enum: [
              'load_dropship',
              'unload_dropship',
              'drop_pod',
              'drop_bunker',
              'lockdown',
              'hack_bridge',
              'sabotage_factory',
              'spring_sleeper',
              'tow_target',
              'attack_prop',
            ],
          },
          dropshipId: { type: 'integer', description: 'Own dropship for load_dropship or unload_dropship' },
          x: { type: 'number', description: 'World X coordinate (drop_pod, drop_bunker, unload_dropship)' },
          z: { type: 'number', description: 'World Z coordinate (drop_pod, drop_bunker, unload_dropship)' },
          buildingId: {
            type: 'integer',
            description:
              'Building ID (lockdown: own building; sabotage_factory: enemy building; spring_sleeper: sleeper ID)',
          },
          unitIds: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Owned unit IDs (load_dropship, hack_bridge, sabotage_factory, tow_target, attack_prop)',
          },
          bridgeId: { type: ['string', 'integer'], description: 'Destroyed bridge ID (hack_bridge)' },
          targetId: { type: 'integer', description: 'Target unit/wreck/hulk ID (tow_target) or prop ID (attack_prop)' },
          targetKind: {
            type: 'string',
            enum: ['unit', 'wreck', 'hulk'],
            description: 'Optional target kind for tow_target',
          },
          requestId: { type: 'string' },
        },
        required: ['ability'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: {
      ability:
        | 'load_dropship'
        | 'unload_dropship'
        | 'drop_pod'
        | 'drop_bunker'
        | 'lockdown'
        | 'hack_bridge'
        | 'sabotage_factory'
        | 'spring_sleeper'
        | 'tow_target'
        | 'attack_prop';
      dropshipId?: number;
      x?: number;
      z?: number;
      buildingId?: number;
      unitIds?: number[];
      bridgeId?: string | number;
      targetId?: number;
      targetKind?: 'unit' | 'wreck' | 'hulk';
      requestId?: string;
    }) => {
      const reqOpt = input.requestId ? { requestId: input.requestId } : undefined;
      if (input.ability === 'load_dropship' || input.ability === 'unload_dropship') {
        const { ability, dropshipId, unitIds, x, z } = input;
        const loading = ability === 'load_dropship';
        if (!Number.isInteger(dropshipId)) return { ok: false, error: 'Missing dropshipId' };
        if (loading ? !Array.isArray(unitIds) || !unitIds.length : !Number.isFinite(x) || !Number.isFinite(z)) {
          return { ok: false, error: loading ? 'Missing infantry unitIds' : 'Missing landing coordinates' };
        }
        const res = await ctx.runCommand(
          loading ? 'loadDropship' : 'unloadDropship',
          loading ? { dropshipId, unitIds } : { dropshipId, x, z },
          ability,
          reqOpt
        );
        return res.ok ? { ...res, ability, dropshipId } : res;
      }
      if (input.ability === 'drop_pod' || input.ability === 'drop_bunker') {
        if (!Number.isFinite(input.x) || !Number.isFinite(input.z)) {
          return { ok: false, error: `${input.ability} requires finite x and z coordinates` };
        }
        const cmd = input.ability === 'drop_pod' ? 'triggerDropPod' : 'triggerDropBunker';
        const res = await ctx.runCommand(
          cmd,
          { x: input.x, z: input.z },
          `${input.ability} (${Math.round(input.x!)},${Math.round(input.z!)})`,
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability } : res;
      }
      if (input.ability === 'lockdown') {
        if (typeof input.buildingId !== 'number') {
          return { ok: false, error: 'lockdown requires buildingId' };
        }
        const res = await ctx.runCommand(
          'triggerLockdown',
          { buildingId: input.buildingId },
          `Lockdown #${input.buildingId}`,
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability, buildingId: input.buildingId } : res;
      }
      if (input.ability === 'hack_bridge') {
        if (!Array.isArray(input.unitIds) || input.unitIds.length === 0) {
          return { ok: false, error: 'hack_bridge requires non-empty unitIds' };
        }
        const res = await ctx.runCommand(
          'hackBridge',
          { unitIds: input.unitIds, ...(input.bridgeId !== undefined ? { bridgeId: input.bridgeId } : {}) },
          'Hack bridge',
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability } : res;
      }
      if (input.ability === 'sabotage_factory') {
        if (!Array.isArray(input.unitIds) || input.unitIds.length === 0 || typeof input.buildingId !== 'number') {
          return { ok: false, error: 'sabotage_factory requires unitIds and enemy buildingId' };
        }
        const res = await ctx.runCommand(
          'sabotageFactory',
          { unitIds: input.unitIds, buildingId: input.buildingId },
          `Sabotage #${input.buildingId}`,
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability } : res;
      }
      if (input.ability === 'spring_sleeper') {
        if (typeof input.buildingId !== 'number') {
          return { ok: false, error: 'spring_sleeper requires buildingId' };
        }
        const res = await ctx.runCommand(
          'springSleeper',
          { buildingId: input.buildingId },
          `Spring Sleeper #${input.buildingId}`,
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability, buildingId: input.buildingId } : res;
      }
      if (input.ability === 'tow_target') {
        if (!Array.isArray(input.unitIds) || input.unitIds.length === 0 || typeof input.targetId !== 'number') {
          return { ok: false, error: 'tow_target requires unitIds (Tow Rig IDs) and targetId' };
        }
        const res = await ctx.runCommand(
          'towTarget',
          {
            unitIds: input.unitIds,
            targetId: input.targetId,
            ...(input.targetKind ? { targetKind: input.targetKind } : {}),
          },
          `Tow target #${input.targetId}`,
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability, targetId: input.targetId } : res;
      }
      if (input.ability === 'attack_prop') {
        if (!Array.isArray(input.unitIds) || input.unitIds.length === 0 || typeof input.targetId !== 'number') {
          return { ok: false, error: 'attack_prop requires unitIds and targetId (propId)' };
        }
        const res = await ctx.runCommand(
          'attackProp',
          { unitIds: input.unitIds, propId: input.targetId },
          `Attack prop #${input.targetId}`,
          reqOpt
        );
        return res.ok ? { ...res, ok: true, ability: input.ability, targetId: input.targetId } : res;
      }
      return { ok: false, error: `Unknown ability "${String(input.ability)}"` };
    }
  );

  const setDiplomacy = ctx.wrapTool(
    {
      name: 'set_diplomacy',
      description:
        'Set diplomatic stance ("war", "ceasefire", or "ally") toward another human team in multiplayer when diplomacy is enabled (respects stance cooldown).',
      inputSchema: {
        type: 'object',
        properties: {
          targetTeam: { type: 'integer', minimum: 0, description: 'Target team index' },
          stance: { type: 'string', enum: ['war', 'ceasefire', 'ally'] },
          requestId: { type: 'string' },
        },
        required: ['targetTeam', 'stance'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { targetTeam: number; stance: 'war' | 'ceasefire' | 'ally'; requestId?: string }) => {
      const res = await ctx.runCommand(
        'setDiplomacy',
        { targetTeam: input.targetTeam, stance: input.stance },
        `Diplomacy team ${input.targetTeam} -> ${input.stance}`,
        input.requestId ? { requestId: input.requestId } : undefined
      );
      return res.ok ? { ...res, ok: true, targetTeam: input.targetTeam, stance: input.stance } : res;
    }
  );

  const postBounty = ctx.wrapTool(
    {
      name: 'post_bounty',
      description:
        'Post a Vitrix credit bounty (100-5000 cr) on a rival human team in multiplayer to incentivize other players to attack them.',
      inputSchema: {
        type: 'object',
        properties: {
          targetTeam: { type: 'integer', minimum: 0, description: 'Rival team index' },
          amount: { type: 'integer', minimum: 100, maximum: 5000, description: 'Vitrix credits to post (default 300)' },
          requestId: { type: 'string' },
        },
        required: ['targetTeam'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { targetTeam: number; amount?: number; requestId?: string }) => {
      const amount = Math.max(100, Math.min(5000, Math.round(Number(input.amount) || 300)));
      const res = await ctx.runCommand(
        'postBounty',
        { targetTeam: input.targetTeam, amount },
        `Post ${amount}cr bounty on team ${input.targetTeam}`,
        input.requestId ? { requestId: input.requestId } : undefined
      );
      return res.ok ? { ...res, ok: true, targetTeam: input.targetTeam, amount } : res;
    }
  );

  const packOrDeployYard = ctx.wrapTool(
    {
      name: 'pack_or_deploy_yard',
      description:
        'Pack an owned Construction Yard into a mobile MCV ("pack_yard") or deploy an owned MCV into a Construction Yard ("deploy_mcv") to relocate or expand.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['pack_yard', 'deploy_mcv'] },
          buildingId: { type: 'integer', description: 'Yard building ID (for pack_yard)' },
          unitId: { type: 'integer', description: 'MCV unit ID (for deploy_mcv)' },
          requestId: { type: 'string' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { action: 'pack_yard' | 'deploy_mcv'; buildingId?: number; unitId?: number; requestId?: string }) => {
      const reqOpt = input.requestId ? { requestId: input.requestId } : undefined;
      if (input.action === 'pack_yard') {
        const res = await ctx.runCommand(
          'packYard',
          typeof input.buildingId === 'number' ? { buildingId: input.buildingId } : {},
          'Pack Construction Yard into MCV',
          reqOpt
        );
        return res.ok ? { ...res, ok: true, action: 'pack_yard' } : res;
      }
      const { sim, localTeam } = ctx.requireActiveSim();
      let unitId = input.unitId;
      if (typeof unitId !== 'number') {
        const mcv = (sim.units || []).find((u) => u && u.team === localTeam && u.hp > 0 && u.type === 'mcv');
        if (!mcv) return { ok: false, error: 'No owned MCV unit found to deploy' };
        unitId = mcv.id;
      }
      const res = await ctx.runCommand('deployMcv', { unitIds: [unitId] }, `Deploy MCV #${unitId}`, reqOpt);
      return res.ok ? { ...res, ok: true, action: 'deploy_mcv', unitId } : res;
    }
  );

  const cancelProduction = ctx.wrapTool(
    {
      name: 'cancel_production',
      description:
        'Cancel a queued unit ("droid" or "vehicle"), queued building ("building"), or active research ("research") at queue index (default 0) for a refund.',
      inputSchema: {
        type: 'object',
        properties: {
          queue: { type: 'string', enum: ['droid', 'vehicle', 'building', 'research'] },
          index: { type: 'integer', minimum: 0, description: 'Queue entry index (default 0)' },
          requestId: { type: 'string' },
        },
        required: ['queue'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    async (input: { queue: 'droid' | 'vehicle' | 'building' | 'research'; index?: number; requestId?: string }) => {
      const idx = Math.max(0, Math.floor(Number(input.index) || 0));
      const reqOpt = input.requestId ? { requestId: input.requestId } : undefined;
      if (input.queue === 'building') {
        const res = await ctx.runCommand('cancelBuild', { index: idx }, `Cancel build #${idx}`, reqOpt);
        return res.ok ? { ...res, ok: true, queue: 'building', index: idx } : res;
      }
      if (input.queue === 'research') {
        const res = await ctx.runCommand('research', { cancel: true, index: idx }, `Cancel research #${idx}`, reqOpt);
        return res.ok ? { ...res, ok: true, queue: 'research', index: idx } : res;
      }
      const res = await ctx.runCommand(
        'cancelTrain',
        { category: input.queue, index: idx },
        `Cancel ${input.queue} #${idx}`,
        reqOpt
      );
      return res.ok ? { ...res, ok: true, queue: input.queue, index: idx } : res;
    }
  );

  const setStrategicPlan = ctx.wrapTool(
    {
      name: 'set_strategic_plan',
      description:
        'Record or clear your own session-local strategic focus/goal (e.g. "save_for:factory", "save_for:tech", "posture:economy", "posture:military", "posture:tech", "posture:objectives", or "none") so stateless clients remember their active plan across turns. Does not mutate simulation state.',
      inputSchema: {
        type: 'object',
        properties: {
          focus: {
            type: 'string',
            description: 'Strategic focus identifier (max 48 chars; use "none" to clear)',
          },
        },
        required: ['focus'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
    },
    (input: { focus: string }) => {
      ctx.requireActiveSim();
      const raw =
        String(input?.focus ?? 'none')
          .trim()
          .slice(0, 48) || 'none';
      if (!ctx.setStrategicPlan) {
        return { ok: true, plan: { focus: raw, setAtSec: 0, setAtTick: 0 } };
      }
      const plan = ctx.setStrategicPlan(raw);
      return { ok: true, plan };
    }
  );

  return [
    launchpadAction,
    advanceWonder,
    useTacticalAbility,
    setDiplomacy,
    postBounty,
    packOrDeployYard,
    cancelProduction,
    setStrategicPlan,
  ];
}
