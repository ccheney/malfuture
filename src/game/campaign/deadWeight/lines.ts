import type { CampaignCommandId } from '../types.js';

/** A recorded transmission keeps the faction of its source, including hostile
 * intercepts and imitations. Localized captions never determine voice routing. */
export interface FieldLine {
  readonly id: string;
  readonly faction: CampaignCommandId;
  readonly speaker: string;
  readonly text: string;
}
function call(id: string, faction: CampaignCommandId, speaker: string, text: string): FieldLine {
  return { id, faction, speaker, text };
}

// Keep fresh IDs for the new recordings. Saved dispatches from the previous
// campaign must never resolve to a different performance.
export const LINES = {
  I1Arrival: call(
    'dw-command-I1-arrival',
    'ironbloom',
    'Captain Venn',
    'Commander, this is Captain Venn. Two targeting crawlers in the yard.'
  ),
  I1Bunker: call(
    'dw-command-I1-bunker',
    'ironbloom',
    'Venn',
    'They’re marking the bunker! I’ve still got people in there!'
  ),
  I1Rockets: call(
    'dw-command-I1-rockets',
    'ironbloom',
    'Sergeant Tack',
    'One crawler down. Both rocket teams are clear.'
  ),
  I2: call(
    'dw-command-I2',
    'ironbloom',
    'Tack',
    'They’ve hooked one of our tanks! Hit that tow rig before it gets to the garage.'
  ),
  I3: call('dw-command-I3', 'ironbloom', 'Tack', 'Driver, put it in reverse. That magnet’s dragging you in!'),
  I4: call('dw-command-I4', 'ironbloom', 'Venn', 'Check the track under each car. The loaded one bends the rail.'),
  I5: call(
    'dw-command-I5',
    'ironbloom',
    'May, mill forewoman',
    'Command, this is May at the mill. My crew’s in the shelter under that bridge.'
  ),
  I6: call('dw-command-I6', 'ironbloom', 'Tack', 'Watch that hole we put in its side. It’s closing up. Cut the belts!'),
  I7: call(
    'dw-command-I7',
    'ironbloom',
    'Venn',
    'The swarm’s all over their infantry. We’ve got a clear shot at the barge.'
  ),
  I8Cab: call(
    'dw-command-I8-cab',
    'ironbloom',
    'Venn',
    'Command, Venn here. I’m pinned down in the cab. Don’t wait for me.'
  ),
  I8West: call('dw-command-I8-west', 'ironbloom', 'May', 'Captain, it’s May. We took out the west spotter. Sit tight.'),
  I9: call('dw-command-I9', 'ironbloom', 'Venn', 'Venn to Command. My guns are in position. Give me a target.'),
  G1: call(
    'dw-command-G1',
    'glassbone',
    'Lieutenant Pell',
    'That scout’s headed for the switch. Kill him or we lose the stairs.'
  ),
  G2: call(
    'dw-command-G2',
    'glassbone',
    'Pell',
    'One turret down. I’m pulling the guards off the ward to cover the gap.'
  ),
  G3: call('dw-command-G3', 'glassbone', 'Pell', 'Payment went through. They just spent it on a tank.'),
  G4: call('dw-command-G4', 'glassbone', 'Pell', 'West gun took the bait. You’ve got time to move the black car.'),
  G5: call(
    'dw-command-G5',
    'glassbone',
    'Pell',
    'The reel’s in the wreckage. Their cleanup team’s coming in with torches.'
  ),
  G6: call(
    'dw-command-G6',
    'glassbone',
    'Pell',
    'The swarm’s on their pier. Now would be a good time to cut the signal.'
  ),
  G7: call('dw-command-G7', 'glassbone', 'Pell', 'I’m on the air. Keep them off the mast for fourteen seconds.'),
  G8: call('dw-command-G8', 'glassbone', 'Pell', 'The mirror’s gone. Get to the drain. I’ll talk you out from there.'),
  G9: call(
    'dw-command-G9',
    'glassbone',
    'Index duty officer',
    'We’ve got a lock on the Ironbloom rail gun. Ready to fire on your order.'
  ),
  C1: call(
    'dw-command-C1',
    'ironbloom',
    'Ironbloom foreman',
    'Mine rescue, this is Twin Seep. We’ve got six men trapped below the lift.'
  ),
  C2: call('dw-command-C2', 'chitin', 'Tik', 'Leave that truck. It’s carrying our eggs.'),
  C3: call('dw-command-C3', 'aurelia', 'Aurelia pilot', 'Hold fire! One spark and that whole tank goes up!'),
  C4: call(
    'dw-command-C4',
    'glassbone',
    'Glassbone guard',
    'Shut the fan off! They’re coming through the vents behind us!'
  ),
  C5: call('dw-command-C5', 'rustborn', 'Rustborn driver', 'Got the gun. Somebody get down to the ford and cover me!'),
  C6: call(
    'dw-command-C6',
    'ironbloom',
    'Ironbloom spotter',
    'Shift fire to the channel! They’re crossing on each other’s backs!'
  ),
  C7: call('dw-command-C7', 'chitin', 'Long Mother', 'Send the young through the pipe. I’ll breed more here.'),
  C8: call(
    'dw-command-C8',
    'chitin',
    'Tik, using the foreman’s voice',
    'Rescue, I can hear your drill! Keep coming. We’re right under you!'
  ),
  C9: call('dw-command-C9', 'ironbloom', 'Ironbloom spotter', 'West battery, shift to Charlie Three. Fire for effect!'),
  A1: call(
    'dw-command-A1',
    'aurelia',
    'Lieutenant June',
    'Berth Six to Command. We’ve got men in the water. Where’s our covering fire?'
  ),
  A2: call(
    'dw-command-A2',
    'aurelia',
    'Admiral Orris',
    'Run the guns or run the factory. I need one collector for the tugs.'
  ),
  A3: call('dw-command-A3', 'aurelia', 'June', 'Roots are clear of the rock. Burn crews, you’re up.'),
  A4: call('dw-command-A4', 'aurelia', 'Orris', 'Marines, take the shop. I need the machinists alive.'),
  A5: call('dw-command-A5', 'aurelia', 'June', 'Shields are down. Glassbone’s crossing behind the train.'),
  A6: call('dw-command-A6', 'aurelia', 'June', 'They went for the decoy. I’ve got both batteries on the scope.'),
  A7: call('dw-command-A7', 'aurelia', 'June', 'Incoming! Get everyone clear of the Spire!'),
  A8: call('dw-command-A8', 'aurelia', 'June', 'They’ve put the recorder on the shunter. Stop that train!'),
  A9: call('dw-command-A9', 'aurelia', 'June', 'Couplers open. I’m holding her on the brake, Commander. Your call.'),
  R1: call('dw-command-R1', 'rustborn', 'Coil', 'Keep him looking at you. Give me a clean shot at that back axle.'),
  R2: call(
    'dw-command-R2',
    'rustborn',
    'Sunday',
    'Save me enough plate for the kitchen. I’m carrying the kids from the last truck.'
  ),
  R3: call('dw-command-R3', 'rustborn', 'Coil', 'Leave it. The dredge can get it from the south bank.'),
  R4: call('dw-command-R4', 'rustborn', 'Sunday', 'They’ve got the shop. Coil, I’m still in it!'),
  R5: call('dw-command-R5', 'rustborn', 'Sunday', 'They’ve turned. Kill the headlights and bring the trucks through.'),
  R6: call('dw-command-R6', 'rustborn', 'Coil', 'Now, high gun! Put one through the pad.'),
  R7: call(
    'dw-command-R7',
    'rustborn',
    'Sunday',
    'They’re taking the cradle! Shoot the truck. We need the frame in one piece.'
  ),
  R8: call('dw-command-R8', 'rustborn', 'Coil', 'The ram’s still good. Get a tractor in here!'),
  R9: call('dw-command-R9', 'rustborn', 'Coil', 'Cable’s tight. Sunday, hold those buses back till I give the word.'),
} as const;

// Initial contact is only played for a fresh deployment. Other transmissions
// are attached to their battlefield events and survive checkpoint restores.
export const deploymentCalls: Readonly<Partial<Record<string, FieldLine>>> = {
  I1: LINES.I1Arrival,
  I4: LINES.I4,
  I5: LINES.I5,
  I8: LINES.I8Cab,
  C1: LINES.C1,
};

export const FIELD_LINES: readonly FieldLine[] = Object.values(LINES);
const byId = new Map(FIELD_LINES.map((line) => [line.id, line]));
export function fieldLine(id: string) {
  return byId.get(id);
}
