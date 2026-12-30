import { blastCue, collectBattleActivity } from '../engine/acoustics/battle.js';
import { shouldVoiceAnnounceEvent, VOICE_CUES } from '../engine/audio.js';
import {
  newestViewerAlertSince,
  isViewerTeam,
  shouldCombatCueHeatMusic,
  shouldPlaySimStrategyAudio,
  type CombatCueTeams,
  type CombatMusicContext,
} from '../game/visibilityHelpers.js';
import { contactNotice } from '../game/campaign/deadWeight/survey.js';
import { isCampaignMap } from '../game/map/campaign/loader.js';
import { LEGACY_BUS_CUES } from '../game/sim/economy.js';
import type { HudSimLike } from '../ui/hud.js';
import { alertToastOptions, unannouncedCoreCue, type AlertToastOptions } from '../ui/alertStack.js';
import { formatAudioAnnounceLabel } from '../i18n/simFormat.js';
import { getTransmissionMetaForCue, HoloCommsController } from '../ui/holoComms.js';
import { isPositionalCueVisible, visibleBeamImpact } from '../game/observerGate.js';
import { type GameBindings } from './mount.js';

export function dispatchAudioCues(bindings: GameBindings): void {
  const {
    announceToastText,
    audio,
    camera,
    doomsdayCueTracker,
    getLocalTeam,
    getRenderSim,
    holoComms,
    isWorldPosInViewport,
    live,
    movementAudio,
    music,
    siegeCueTracker,
    triggerAiBanter,
    volley,
  } = bindings;

  if (!live.sim) return;
  const cueView = getRenderSim() || live.sim;
  const localTeam = cueView.localTeam ?? getLocalTeam();
  const localFaction = live.sim.teams?.[localTeam]?.faction || 'ironbloom';
  let handledBuildComplete = false;
  let handledAlert = false;
  // Fog is read from the view the renderer draws: the local team, or the replay POV team.
  const cueIgnoreFog = Boolean(live.renderer?.ignoreFog);
  const cueVisible = (x: number | undefined, z: number | undefined): boolean =>
    isPositionalCueVisible(cueView, cueIgnoreFog, x, z);
  movementAudio.update(cueView, cueIgnoreFog, cueVisible, camera.targetX, camera.targetZ, audio);
  // Battle music follows fights the viewer's team or an ally is in; a cue that names no team must be in sight.
  const musicView: CombatMusicContext = {
    localTeam,
    ignoreFog: cueIgnoreFog,
    isAllyTeam: (a, b) => Boolean(live.sim?.isAllyTeam?.(a, b)),
    isPosVisible: cueVisible,
  };
  const heatCombat = (weight: number, urgent: boolean, cue: CombatCueTeams): void => {
    if (shouldCombatCueHeatMusic(cue, musicView)) music.notifyCombat(weight, urgent);
  };
  /** The shooter and victim teams a sim combat cue (weapon, explosion, drone launch, collapse) carries. */
  const combatCue = (ev: { team?: unknown; victimTeam?: unknown }, x?: number, z?: number): CombatCueTeams => ({
    team: typeof ev.team === 'number' ? ev.team : undefined,
    victimTeam: typeof ev.victimTeam === 'number' ? ev.victimTeam : undefined,
    wx: x,
    wz: z,
  });

  // 1. Drain structured faction-tagged audio & announcer event bus (sim.drainAudioEvents)
  const drained = typeof live.sim.drainAudioEvents === 'function' ? live.sim.drainAudioEvents() : null;
  if (Array.isArray(drained) && drained.length > 0) {
    audio.observeBattle(
      collectBattleActivity(drained, audio.listener, cueVisible, (x, z) => cueView.fog.isWorldExplored(x, z))
    );
    for (let i = 0; i < drained.length; i++) {
      const ev = drained[i];
      if (!ev) continue;
      const evTeamIdx = typeof ev.team === 'number' ? ev.team : null;
      const fac = ev.faction || (evTeamIdx != null ? live.sim.teams?.[evTeamIdx]?.faction : undefined) || localFaction;
      const wx = ev.wx ?? ev.x;
      const wz = ev.wz ?? ev.z;
      switch (ev.kind) {
        case 'announce': {
          if (
            live.sim.gameMode === 'superweapon_race' &&
            (ev.cue === 'doomsday_built' ||
              ev.cue === 'superweapon_ready' ||
              ev.cue === 'wonder_stage' ||
              ev.cue === 'catalyst_launch')
          ) {
            break;
          }
          if (ev.cue === 'path_blocked') {
            audio.playAlert?.(fac);
          } else if (
            ev.cue &&
            shouldVoiceAnnounceEvent(
              { cue: ev.cue, voiced: ev.voiced, voiceForTeam: ev.voiceForTeam, wx, wz },
              {
                gameOver: Boolean(live.sim.gameOver),
                isOwnOrAlly: (team) => team === localTeam || Boolean(live.sim?.isAllyTeam?.(localTeam, team)),
                inViewport: isWorldPosInViewport,
              }
            )
          ) {
            audio.playAnnouncement?.(ev.cue, fac);
          }
          if (ev.pingKind) {
            audio.playRadarPing?.(ev.pingKind, fac);
            handledAlert = true;
          }
          const toastMsg =
            announceToastText(ev.cue, fac) ||
            formatAudioAnnounceLabel(ev) ||
            (ev.cue && VOICE_CUES.includes(ev.cue) ? getTransmissionMetaForCue(ev.cue, fac).title : null);
          if (toastMsg) {
            // The alert stack merges same-family chips near each other (presentation only).
            const alert = alertToastOptions(ev.cue, ev.pingKind, wx, wz);
            const text =
              alert.family === 'combat' && live.sim.campaignRuntime && isCampaignMap(live.sim.map)
                ? contactNotice(live.sim.map, toastMsg, alert.x, alert.z, cueVisible)
                : toastMsg;
            live.hud.showToast?.(text, ev.pingKind ? 4200 : 2800, alert);
          }
          if (ev.cue === 'under_attack' || ev.cue === 'unit_under_attack') {
            // The sim raises these only for the local team's own units and buildings.
            heatCombat(3.5, true, { victimTeam: localTeam, wx, wz });
            handledAlert = true;
          } else if (ev.cue === 'construction_complete') {
            handledBuildComplete = true;
          } else if (
            ev.cue === 'relic_picked_up' ||
            ev.cue === 'relic_secured' ||
            ev.cue === 'enemy_relic' ||
            ev.cue === 'enemy_relic_socketed'
          ) {
            triggerAiBanter(fac, 'relic');
          } else if (ev.cue === 'orbital_warning' || ev.cue === 'ion_storm' || ev.cue === 'acid_surge') {
            triggerAiBanter(fac, 'disaster', {
              eventName:
                ev.cue === 'ion_storm' ? 'Ion Storm' : ev.cue === 'acid_surge' ? 'Acid Seep Surge' : 'Orbital Re-entry',
            });
          }
          break;
        }
        case 'weapon':
          heatCombat(ev.weaponType === 'rail' ? 1.2 : 0.45, false, combatCue(ev, wx, wz));
          if (ev.tx != null && !cueVisible(wx, wz)) {
            const impact = visibleBeamImpact(ev, cueVisible);
            if (impact) audio.playWeapon?.(ev.weaponType, impact.x, impact.z, localFaction);
            break;
          }
          if (!cueVisible(wx, wz)) break;
          if (wx != null && wz != null) volley.add('weapon', ev.weaponType || ev.projectile || 'tracer', wx, wz, fac);
          else audio.playWeapon(ev.weaponType || ev.projectile || 'tracer', wx, wz, fac);
          break;
        case 'explosion': {
          if (!cueVisible(wx, wz)) break;
          const big = Boolean(
            ev.big ||
            ev.size === 'large' ||
            ev.size === 'massive' ||
            ev.blastKind === 'heavy_armor' ||
            ev.blastKind === 'fuel_thermobaric'
          );
          const cue = blastCue(ev);
          if (wx != null && wz != null) volley.add('explosion', cue, wx, wz, fac);
          else audio.playExplosion(cue, wx, wz, fac);
          heatCombat(big ? 3.2 : 1.4, big, combatCue(ev, wx, wz));
          break;
        }
        case 'build_start':
          if (!cueVisible(wx, wz) && evTeamIdx !== localTeam) break;
          audio.playBuildStart?.(fac, wx, wz);
          break;
        case 'build_complete':
          if (evTeamIdx != null && evTeamIdx !== localTeam) break;
          audio.playBuildComplete?.(fac, wx, wz);
          handledBuildComplete = true;
          break;
        case 'unit_ready':
          if (evTeamIdx !== localTeam) break;
          audio.playUnitReady?.(fac, wx, wz);
          break;
        case 'research_complete':
          if (evTeamIdx !== localTeam) break;
          audio.playResearchComplete?.(fac);
          break;
        case 'drone_launch':
          if (!cueVisible(wx, wz)) break;
          audio.playWeapon('swarm', wx, wz, fac);
          audio.playDroneLaunch?.(fac, wx, wz);
          heatCombat(0.7, false, combatCue(ev, wx, wz));
          break;
        case 'drone_return':
          if (!cueVisible(wx, wz)) break;
          audio.playDroneReturn?.(fac, wx, wz);
          break;
        case 'building_collapse':
          if (!cueVisible(wx, wz)) break;
          audio.playBuildingCollapse?.(wx, wz, fac);
          heatCombat(3.6, true, combatCue(ev, wx, wz));
          break;
        case 'crater_impact':
          if (!cueVisible(wx, wz)) break;
          // No music heat: a shell's crater comes with its explosion cue, and an orbital strike with its own.
          audio.playCraterImpact?.(wx, wz, typeof ev.size === 'number' ? ev.size : Number(ev.size) || 1.0, fac);
          break;
        case 'power':
          audio.playPower?.(ev.cue || ev.powerId || '', wx, wz, fac);
          heatCombat(3.5, true, { wx, wz });
          triggerAiBanter(fac, 'superweapon', { powerId: ev.powerId || ev.cue });
          break;
        case 'radar_ping':
          audio.playRadarPing?.(ev.pingKind || 'enemy', fac);
          handledAlert = true;
          break;
        case 'relic_stolen':
          audio.playExpansionSfx?.(ev.kind, { wx, wz, faction: fac });
          // The thief's team and the robbed socket's team: a theft from the viewer counts in the fog too.
          heatCombat(2.2, true, combatCue(ev, wx, wz));
          triggerAiBanter(fac, 'relic');
          break;
        case 'recon_sweep':
          if (evTeamIdx === localTeam) audio.playReconSweep(fac);
          break;
        case 'harvest_spark':
          if (evTeamIdx === localTeam) audio.playHarvestCrunch(wx, wz, fac);
          break;
        case 'unload':
          if (evTeamIdx === localTeam) audio.playUnload(wx, wz, fac);
          break;
        case 'promote':
          if (evTeamIdx === localTeam) audio.playPromote(fac);
          break;
        case 'emp_shockwave':
        case 'emp_pulse':
          if (!cueVisible(wx, wz)) break;
          audio.playEmpShockwave(Boolean(ev.big), wx, wz, fac);
          heatCombat(ev.big ? 3.5 : 1.5, Boolean(ev.big), combatCue(ev, wx, wz));
          break;
        case 'crystal_detonate':
        case 'voltaic_burst':
        case 'catalyst_strike':
          if (!cueVisible(wx, wz)) break;
          audio.playCrystalDetonate(wx, wz, fac);
          heatCombat(4.5, true, combatCue(ev, wx, wz));
          break;
        case 'crystal_bloom':
        case 'relic_detected':
          if (cueVisible(wx, wz)) audio.playExpansionSfx('relic_detected', { wx, wz, faction: fac, gain: 0.72 });
          break;
        case 'droid_break':
        case 'slag_breach':
          if (cueVisible(wx, wz)) audio.playExplosion(ev.kind === 'slag_breach', wx, wz, fac);
          break;
        case 'chem_splash':
        case 'flame_burst':
          if (cueVisible(wx, wz))
            audio.playExpansionSfx(ev.kind === 'chem_splash' ? 'acid_surge' : 'shot_flame', {
              wx,
              wz,
              faction: fac,
              gain: 0.42,
            });
          break;
        case 'garrison_enter':
        case 'garrison_exit':
          if (cueVisible(wx, wz))
            audio.playExpansionSfx(ev.kind === 'garrison_enter' ? 'siege_anchor' : 'unload', {
              wx,
              wz,
              faction: fac,
              gain: 0.75,
            });
          break;
        case 'capture':
        case 'tech_captured':
        case 'relic_secured':
          if (evTeamIdx === localTeam || cueVisible(wx, wz))
            audio.playExpansionSfx(ev.kind === 'capture' ? 'relay_capture' : ev.kind, { wx, wz, faction: fac });
          break;
        case 'cache_recovered':
          // Ordinary pickups already emit cache_pickup. Vaults only emit cache_recovered.
          if (ev.vaultId != null && cueVisible(wx, wz))
            audio.playExpansionSfx('cache_pickup', { wx, wz, faction: fac });
          break;
        case 'catalyst_launch':
        case 'orbital_warning':
        case 'ion_storm':
          if (cueVisible(wx, wz))
            audio.playExpansionSfx(ev.kind === 'catalyst_launch' ? 'orbital_warning' : ev.kind, {
              wx,
              wz,
              faction: fac,
            });
          break;
        case 'acid_surge':
          audio.playExpansionSfx('acid_surge', { faction: fac });
          triggerAiBanter(fac, 'disaster', { eventName: 'Acid Seep Surge' });
          heatCombat(1.8, false, { wx, wz });
          break;
        case 'rocket_launch':
          if (!cueVisible(wx, wz)) break;
          audio.playRocketLaunch?.(wx, wz, fac);
          heatCombat(2.2, true, { wx, wz });
          break;
        case 'stage_sep':
          audio.playStageSep?.(wx, wz, fac);
          break;
        case 'sonic_boom':
          audio.playSonicBoom?.(wx, wz, fac);
          break;
        case 'sat_deploy':
          audio.playSatDeploy?.(wx, wz, fac);
          break;
        case 'mechazilla_catch':
          if (!cueVisible(wx, wz)) break;
          audio.playMechazillaCatch?.(wx, wz, fac);
          break;
        case 'sat_burnup':
          audio.playSatBurnup?.(wx, wz, fac);
          break;
        case 'orbital_reentry':
        case 'orbital_impact':
        case 'orbital_aftershock':
        case 'relic_pickup':
        case 'relic_alert':
        case 'relic_dropped':
        case 'ion_thunder':
          if (ev.kind === 'relic_pickup' || ev.kind === 'relic_dropped') {
            const friendly =
              evTeamIdx != null && (evTeamIdx === localTeam || live.sim.isAllyTeam(localTeam, evTeamIdx));
            const cue = unannouncedCoreCue(ev.kind, drained[i + 1], cueVisible(wx, wz), friendly);
            const notice = cue && announceToastText(cue, localFaction);
            if (notice) live.hud.showToast(notice, 4200, alertToastOptions(cue, 'relic', wx, wz));
          }
          audio.playExpansionSfx?.(ev.kind, {
            wx,
            wz,
            faction: fac,
            gain: ev.kind === 'orbital_impact' || ev.kind === 'orbital_aftershock' ? 1.0 : undefined,
          });
          if (
            ev.kind === 'orbital_impact' ||
            ev.kind === 'orbital_aftershock' ||
            ev.kind === 'ion_thunder' ||
            ev.kind === 'relic_alert'
          ) {
            heatCombat(3.5, true, { wx, wz });
          }
          break;
        case 'wreckage_fire':
        case 'maglev_horn':
        case 'bridge_collapse':
        case 'bridge_holo':
        case 'sacred_pulse':
        case 'wall_upgrade':
        case 'scrap_sift':
        case 'repair_weld':
        case 'logistics_lock':
        case 'logistics_down':
        case 'shield_break':
        case 'relay_capture':
        case 'cache_pickup':
        case 'crate_alarm':
        case 'impact_metal':
        case 'pounce':
        case 'airlift':
        case 'siege_anchor':
        case 'prism_refract':
        case 'cocoon_morph':
        case 'aegis_pulse':
        case 'scrap_bolt':
          if (cueVisible(wx, wz)) audio.playExpansionSfx(ev.kind, { wx, wz, faction: fac });
          break;
        case 'sleeper_spring':
        case 'sleeper_sprung':
        case 'aegis_shield':
        case 'market_trade':
        case 'edict_activate':
        case 'wonder_stage':
        case 'tow_harpoon':
        case 'tow_hook':
        case 'facility_upgrade_complete':
        case 'launchpad_payload_lock':
        case 'factory_bay_rollout':
        case 'refinery_cracker_pulse':
        case 'smelter_arc_pour':
        case 'directive_activated':
        case 'doctrine_chosen':
        case 'building_lockdown': {
          const stratOk = shouldPlaySimStrategyAudio(ev.kind, {
            evTeam: evTeamIdx,
            localTeam,
            ignoreFog: cueIgnoreFog,
            wx,
            wz,
            isPosVisible: cueVisible,
            isAllyTeam: (a, b) => Boolean(live.sim?.isAllyTeam?.(a, b)),
          });
          if (!stratOk) break;
          const sfxName =
            ev.kind === 'tow_harpoon'
              ? 'tow_hook'
              : ev.kind === 'sleeper_sprung'
                ? 'sleeper_spring'
                : ev.kind === 'directive_activated' || ev.kind === 'doctrine_chosen'
                  ? 'edict_activate'
                  : ev.kind === 'building_lockdown'
                    ? 'aegis_shield'
                    : ev.kind;
          audio.playExpansionSfx?.(sfxName, { wx, wz, faction: fac });
          break;
        }
        case 'geotap_vent':
        case 'cryo_hiss':
          audio.playExpansionSfx?.(ev.kind, { wx, wz, faction: fac });
          break;
        case 'geovent_eruption':
          if (!cueVisible(wx, wz)) break;
          audio.playExpansionSfx?.('geotap_vent', { wx, wz, faction: fac });
          heatCombat(1.5, false, { wx, wz });
          break;
        case 'cryo_boil':
        case 'cryo_flash_boil':
        case 'cryo_sealed':
          if (!cueVisible(wx, wz)) break;
          audio.playExpansionSfx?.('cryo_hiss', { wx, wz, faction: fac });
          break;
        case 'cache_drop':
          audio.playExpansionSfx?.('crate_alarm', { wx, wz, faction: fac });
          break;
        case 'salvage_scrapped':
          if (evTeamIdx !== localTeam && !cueVisible(wx, wz)) break;
          audio.playExpansionSfx?.('market_trade', { wx, wz, faction: fac });
          break;
        case 'transformer_emp':
          if (!cueVisible(wx, wz)) break;
          audio.playEmpShockwave?.(true, wx, wz, fac);
          heatCombat(2.2, true, { wx, wz });
          break;
        case 'factory_sabotaged': {
          const stratOk = shouldPlaySimStrategyAudio(ev.kind, {
            evTeam: evTeamIdx,
            victimTeam: typeof ev.victimTeam === 'number' ? ev.victimTeam : null,
            localTeam,
            ignoreFog: cueIgnoreFog,
            wx,
            wz,
            isPosVisible: cueVisible,
            isAllyTeam: (a, b) => Boolean(live.sim?.isAllyTeam?.(a, b)),
          });
          if (!stratOk) break;
          audio.playAlert?.(fac);
          break;
        }
        case 'diplomacy_changed':
          audio.playAlert?.(fac);
          triggerAiBanter(fac, 'setDiplomacy', {
            target: `Team ${(ev.targetTeam ?? 0) + 1}`,
            targetFaction: ev.targetFaction,
            stance: ev.stance || 'hostile',
          });
          break;
        case 'bounty_posted':
          audio.playAlert?.(fac);
          triggerAiBanter(fac, 'postBounty', {
            target: `Team ${(ev.targetTeam ?? 0) + 1}`,
            targetFaction: ev.targetFaction,
            amount: ev.amount || 500,
          });
          break;
        case 'bounty_claimed':
          audio.playAlert?.(fac);
          break;
        default:
          break;
      }
    }
  }

  for (const group of volley.drain(audio.getEffectiveMaxGlobalVoices())) {
    const { cue, x, z, faction, count } = group;
    if (group.kind === 'weapon') audio.playWeapon(String(cue), x, z, faction, count);
    else audio.playExplosion(cue, x, z, faction, count);
  }

  // 2. Legacy sim.audioEvents stream (skipped for weapon/explosion/build if already drained above)
  const hasEventBus = typeof live.sim.drainAudioEvents === 'function';
  if (Array.isArray(live.sim.audioEvents)) {
    for (let i = 0; i < live.sim.audioEvents.length; i++) {
      const ev = live.sim.audioEvents[i];
      if (!ev) continue;
      const seq = ev.seq ?? i + 1;
      if (seq <= live.lastAudioSeq) continue;
      live.lastAudioSeq = seq;
      if (
        hasEventBus &&
        (LEGACY_BUS_CUES.has(ev.type) ||
          ev.type === 'capture' ||
          ev.type === 'swarm' ||
          ev.type === 'emp_pulse' ||
          ev.type === 'explosion' ||
          ev.type === 'shot' ||
          ev.type === 'muzzle' ||
          ev.type === 'prism' ||
          ev.type === 'rail' ||
          ev.type === 'build_complete' ||
          ev.type === 'buildComplete' ||
          ev.type === 'buildStart' ||
          ev.type === 'research_complete')
      ) {
        continue;
      }

      const evX = typeof ev.x === 'number' ? ev.x : undefined;
      const evZ = typeof ev.z === 'number' ? ev.z : undefined;
      const evTeam = typeof ev.team === 'number' ? ev.team : null;
      const evFaction = typeof ev.faction === 'string' && ev.faction ? ev.faction : localFaction;
      switch (ev.type) {
        case 'explosion': {
          if (!cueVisible(evX, evZ)) break;
          const big = Boolean(ev.big || (typeof ev.radius === 'number' ? ev.radius : 0) >= 2.5);
          audio.playExplosion(big, evX, evZ, evFaction);
          heatCombat(big ? 3.2 : 1.4, big, combatCue(ev, evX, evZ));
          break;
        }
        case 'voltaic':
        case 'voltaic_burst':
        case 'crystalDetonate':
        case 'catalyst':
        case 'catalyst_strike':
          if (!cueVisible(evX, evZ)) break;
          audio.playCrystalDetonate(evX, evZ);
          heatCombat(4.5, true, combatCue(ev, evX, evZ));
          break;
        case 'shot':
        case 'muzzle': {
          if (!cueVisible(evX, evZ)) break;
          const proj =
            typeof ev.projectile === 'string' && ev.projectile
              ? ev.projectile
              : typeof ev.kind === 'string' && ev.kind
                ? ev.kind
                : 'tracer';
          audio.playShot(proj, evX, evZ);
          heatCombat(0.45, false, combatCue(ev, evX, evZ));
          break;
        }
        case 'prism':
        case 'beam':
          if (!cueVisible(evX, evZ)) break;
          audio.playShot('prism', evX, evZ);
          heatCombat(0.45, false, combatCue(ev, evX, evZ));
          break;
        case 'rail':
          if (!cueVisible(evX, evZ)) break;
          audio.playShot('rail', evX, evZ);
          heatCombat(1.2, false, combatCue(ev, evX, evZ));
          break;
        case 'swarm':
          if (!cueVisible(evX, evZ)) break;
          audio.playShot('swarm', evX, evZ);
          heatCombat(0.7, false, combatCue(ev, evX, evZ));
          break;
        case 'emp_shockwave':
        case 'emp_pulse':
          if (!cueVisible(evX, evZ)) break;
          audio.playEmpShockwave(Boolean(ev.big), evX, evZ);
          heatCombat(ev.big ? 3.5 : 1.5, Boolean(ev.big), combatCue(ev, evX, evZ));
          break;
        case 'harvest':
        case 'harvest_spark':
          if (evTeam == null || evTeam === localTeam) audio.playHarvestCrunch(evX, evZ);
          break;
        case 'unload':
          if (evTeam == null || evTeam === localTeam) audio.playUnload(evX, evZ);
          break;
        case 'build_complete':
        case 'buildComplete':
          if (evTeam == null || evTeam === localTeam) {
            audio.playBuildComplete(localFaction);
            handledBuildComplete = true;
          }
          break;
        case 'research_complete':
          if (evTeam == null || evTeam === localTeam) {
            audio.playResearchComplete(localFaction);
          }
          break;
        case 'capture':
        case 'promote':
          if (evTeam == null || evTeam === localTeam) {
            audio.playPromote();
          }
          break;
        case 'recon':
        case 'recon_sweep':
          if (evTeam == null || evTeam === localTeam) audio.playReconSweep();
          break;
        case 'buildStart':
          if (evTeam == null || evTeam === localTeam) audio.playBuildStart(localFaction);
          break;
        case 'attack_alert':
        case 'alert':
          if (evTeam == null || evTeam === localTeam) {
            audio.playAlert();
            heatCombat(3.5, true, { victimTeam: localTeam });
            handledAlert = true;
          }
          break;
        case 'crystal_bloom':
          if (cueVisible(evX, evZ)) {
            audio.playExpansionSfx?.('relic_detected', { wx: evX, wz: evZ, faction: evFaction, gain: 0.72 });
          }
          break;
        case 'click':
          audio.playClick();
          break;
        default:
          break;
      }
    }
  }

  const team = live.sim.teams[localTeam];
  if (!handledBuildComplete && team && team.readyBuilding && team.readyBuilding !== live.lastReadyBuilding) {
    audio.playBuildComplete();
  }
  live.lastReadyBuilding = team ? team.readyBuilding : null;

  if (!handledAlert && live.sim.alerts && live.sim.alerts.length > 0) {
    // Only the viewer's own alerts beep: another team's relic pickup or capture stays quiet, and every new
    // alert is marked heard so none beeps twice.
    const { alert: latest, newestTime } = newestViewerAlertSince(live.sim.alerts, live.lastAlertTime, musicView);
    live.lastAlertTime = newestTime;
    if (latest) {
      audio.playAlert();
      if (latest.type === 'attack' || latest.kind === 'attack') {
        heatCombat(3.5, true, { victimTeam: latest.team ?? localTeam, wx: latest.x, wz: latest.z });
      }
    }
  }

  // Shells in flight keep the music up while the viewer's side fires them or an enemy aims them at it.
  let viewerShells = 0;
  for (const p of live.sim.projectiles ?? []) {
    if (!p) continue;
    const inFight =
      isViewerTeam(p.team, musicView) ||
      (typeof p.targetId === 'number' && isViewerTeam(live.sim.findEntityById(p.targetId)?.team, musicView));
    if (inFight && ++viewerShells >= 4) break;
  }
  if (viewerShells >= 4) heatCombat(0.35, false, { team: localTeam });

  const sharedCueCallbacks = {
    onToast: (title: string, detail: string, tone: string, durationMs: number, opts?: AlertToastOptions) => {
      live.hud.hudV2?.pushToast?.(title, detail, tone, durationMs, opts);
    },
    onHoloComms: (opts: Parameters<HoloCommsController['showTransmission']>[0]) => {
      holoComms.showTransmission(opts);
    },
    onRadarPing: (kind: string, fac?: string) => {
      audio.playRadarPing?.(kind, fac);
    },
    onAlert: (fac?: string) => {
      audio.playAlert?.(fac);
    },
    onExpansionSfx: (kind: string, opts?: { wx?: number; wz?: number; faction?: string; gain?: number }) => {
      audio.playExpansionSfx?.(kind, opts);
    },
    onCombatMusic: (heat: number, urgent?: boolean) => {
      // Siege waves, doomsday launches and stage-3 wonders threaten every player, the viewer included.
      heatCombat(heat, Boolean(urgent), { victimTeam: localTeam });
    },
  };

  siegeCueTracker.update(
    cueView as unknown as HudSimLike,
    { localFaction, captionsEnabled: live.settings.captionsEnabled },
    {
      ...sharedCueCallbacks,
      onPromote: (fac) => {
        audio.playPromote?.(fac);
      },
    }
  );

  doomsdayCueTracker.update(
    cueView as unknown as HudSimLike,
    {
      localFaction,
      captionsEnabled: live.settings.captionsEnabled,
      ignoreFog: cueIgnoreFog,
      keybinds: live.settings.keybinds,
    },
    {
      ...sharedCueCallbacks,
      onAnnouncement: (cue, fac) => {
        audio.playAnnouncement?.(cue, fac);
      },
    }
  );
}
