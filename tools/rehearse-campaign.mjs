#!/usr/bin/env bun
/**
 * Isolated CLI rehearsal runner for MALFUTURE · The Last District mission teams (#335).
 *
 * Examples:
 *   bun tools/rehearse-campaign.mjs --all
 *   bun tools/rehearse-campaign.mjs --sample sample-clean-win
 *   bun tools/rehearse-campaign.mjs --sample sample-blocked-path --json
 *   bun tools/rehearse-campaign.mjs --mission ironbloom-06 --difficulty hard --force minimum_surviving --seed 42 --flag weigh_office_intact=true
 *   bun tools/rehearse-campaign.mjs --visit ironbloom-visit-1
 *   bun tools/rehearse-campaign.mjs --ending --command glassbone
 */

import {
  CAMPAIGN_CATALOG,
  CAMPAIGN_ENDING_ID,
  getCampaignHomeVisit,
  getCampaignMission,
} from '../src/game/campaign/index.js';
import {
  CAMPAIGN_REHEARSAL_SAMPLE_ORDER,
  CAMPAIGN_REHEARSAL_SAMPLES,
  buildCompactRehearsalJsonSummary,
  formatRehearsalReportText,
  isCampaignRehearsalSampleId,
  runAllCampaignRehearsalSamples,
  runCampaignRehearsal,
  runCampaignRehearsalSample,
} from '../src/game/campaign/rehearsal/index.js';

function printUsage() {
  console.log(`MALFUTURE Campaign Rehearsal Runner (#335)
Usage:
  bun tools/rehearse-campaign.mjs --all [--json]
  bun tools/rehearse-campaign.mjs --sample <sample-id> [--json]
  bun tools/rehearse-campaign.mjs --list
  bun tools/rehearse-campaign.mjs --mission <missionId> [--difficulty gentle|standard|hard] [--force standard|minimum_surviving] [--seed <n>] [--map <mapId>] [--flag key=value]... [--prior-mission <id>]... [--paid-reward <id>]... [--ticks <n>] [--json]
  bun tools/rehearse-campaign.mjs --visit <homeVisitId> [--difficulty ...] [--seed <n>] [--json]
  bun tools/rehearse-campaign.mjs --ending --command <commandId> [--difficulty ...] [--seed <n>] [--json]

Named samples: ${CAMPAIGN_REHEARSAL_SAMPLE_ORDER.join(', ')}`);
}

function parseFlagValue(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  return raw;
}

function parseArgs(argv) {
  const opts = {
    all: false,
    list: false,
    help: false,
    json: false,
    sample: null,
    mission: null,
    visit: null,
    ending: false,
    command: null,
    map: null,
    difficulty: 'standard',
    force: 'standard',
    seed: 33500,
    ticks: undefined,
    flags: {},
    priorMissions: [],
    paidRewards: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for option "${arg}"`);
      i += 1;
      return argv[i];
    };
    if (arg === '--all') opts.all = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--ending') opts.ending = true;
    else if (arg === '--sample') opts.sample = next();
    else if (arg === '--mission') opts.mission = next();
    else if (arg === '--visit') opts.visit = next();
    else if (arg === '--command') opts.command = next();
    else if (arg === '--map') opts.map = next();
    else if (arg === '--difficulty') opts.difficulty = next();
    else if (arg === '--force') opts.force = next();
    else if (arg === '--seed') opts.seed = Number(next());
    else if (arg === '--ticks') opts.ticks = Number(next());
    else if (arg === '--prior-mission') opts.priorMissions.push(next());
    else if (arg === '--paid-reward') opts.paidRewards.push(next());
    else if (arg === '--flag') {
      const pair = next();
      const eq = pair.indexOf('=');
      if (eq <= 0) throw new Error(`Invalid --flag "${pair}" (expected key=value)`);
      opts.flags[pair.slice(0, eq)] = parseFlagValue(pair.slice(eq + 1));
    } else {
      throw new Error(`Unknown CLI option "${arg}"`);
    }
  }
  return opts;
}

function emitVerificationOutput(verifications, jsonOnly) {
  const summaries = verifications.map((v) => ({
    sampleId: v.sampleId,
    passed: v.passed,
    failures: v.failures,
    summary: buildCompactRehearsalJsonSummary(v.report),
  }));

  if (jsonOnly) {
    console.log(JSON.stringify(verifications.length === 1 ? summaries[0] : { samples: summaries }, null, 2));
    return;
  }

  for (const v of verifications) {
    console.log(formatRehearsalReportText(v.report));
    console.log(`Verification: ${v.passed ? 'PASS' : `FAIL (${v.failures.join('; ')})`}\n`);
  }
  console.log('--- JSON Summary ---');
  console.log(JSON.stringify(verifications.length === 1 ? summaries[0] : { samples: summaries }, null, 2));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || (!opts.all && !opts.list && !opts.sample && !opts.mission && !opts.visit && !opts.ending)) {
    printUsage();
    process.exit(opts.help ? 0 : 1);
  }

  if (opts.list) {
    const payload = {
      samples: CAMPAIGN_REHEARSAL_SAMPLE_ORDER.map((id) => ({
        id,
        title: CAMPAIGN_REHEARSAL_SAMPLES[id].title,
        expectedOutcome: CAMPAIGN_REHEARSAL_SAMPLES[id].expectations.expectedOutcome,
        expectErrors: CAMPAIGN_REHEARSAL_SAMPLES[id].expectations.expectErrors,
      })),
      commands: CAMPAIGN_CATALOG.commandOrder,
      missionCount: CAMPAIGN_CATALOG.commandOrder.reduce((acc, c) => acc + CAMPAIGN_CATALOG.commands[c].missions.length, 0),
      homeVisitCount: CAMPAIGN_CATALOG.commandOrder.reduce(
        (acc, c) => acc + CAMPAIGN_CATALOG.commands[c].home.visits.length,
        0
      ),
      endingId: CAMPAIGN_ENDING_ID,
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (opts.all) {
    const results = runAllCampaignRehearsalSamples();
    emitVerificationOutput(results, opts.json);
    const failed = results.filter((r) => !r.passed);
    if (failed.length > 0) process.exit(1);
    return;
  }

  if (opts.sample) {
    if (!isCampaignRehearsalSampleId(opts.sample)) {
      throw new Error(
        `Unknown sample "${opts.sample}". Available samples: ${CAMPAIGN_REHEARSAL_SAMPLE_ORDER.join(', ')}`
      );
    }
    const result = runCampaignRehearsalSample(opts.sample);
    emitVerificationOutput([result], opts.json);
    if (!result.passed) process.exit(1);
    return;
  }

  let commandId = opts.command;
  if (opts.mission) {
    const mission = getCampaignMission(opts.mission);
    if (!mission) throw new Error(`Unknown mission "${opts.mission}".`);
    commandId = commandId ?? mission.commandId;
  } else if (opts.visit) {
    const visit = getCampaignHomeVisit(opts.visit);
    if (!visit) throw new Error(`Unknown home visit "${opts.visit}".`);
    commandId = commandId ?? visit.commandId;
  } else if (opts.ending) {
    commandId = commandId ?? 'ironbloom';
  }

  const report = runCampaignRehearsal({
    commandId,
    ...(opts.mission ? { missionId: opts.mission } : {}),
    ...(opts.visit ? { homeVisitId: opts.visit } : {}),
    ...(opts.ending ? { endingId: CAMPAIGN_ENDING_ID } : {}),
    ...(opts.map ? { mapId: opts.map } : {}),
    seed: opts.seed,
    difficulty: opts.difficulty,
    forcePreset: opts.force,
    ...(Object.keys(opts.flags).length > 0 ? { historyFlags: opts.flags } : {}),
    ...(opts.priorMissions.length > 0 || opts.paidRewards.length > 0
      ? {
          priorOutcomes: {
            ...(opts.priorMissions.length > 0 ? { completedMissionIds: opts.priorMissions } : {}),
            ...(opts.paidRewards.length > 0 ? { paidRewardIds: opts.paidRewards } : {}),
          },
        }
      : {}),
    ...(opts.ticks !== undefined ? { totalTicks: opts.ticks } : {}),
  });

  const summary = buildCompactRehearsalJsonSummary(report);
  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(formatRehearsalReportText(report));
    console.log('\n--- JSON Summary ---');
    console.log(JSON.stringify(summary, null, 2));
  }
  if (report.diagnostics.hasErrors) process.exit(1);
}

main();
