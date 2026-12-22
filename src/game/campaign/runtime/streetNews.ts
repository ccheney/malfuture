// The next briefing carries one dispatch from the street the player just left.
// Older profiles with no recorded outcome shouldn't be assigned a history.
const reports = {
  'ironbloom-01': [
    'Downhill crew',
    'We ate on the way up. Look for our light at the laundry gate.',
    'Shift’s over. We had to lock up the laundry before supper came.',
  ],
  'ironbloom-02': [
    'Bath attendant',
    'Those two you put on the beds came back covered in sand. I’d just washed the floor.',
    'The water’s below the lockers now. Took the whole shift.',
  ],
  'ironbloom-03': [
    'Bast',
    'You got me my pay back. I’m buying the next round.',
    'They docked me again. I’ve never even sat at a piano.',
  ],
  'ironbloom-04': [
    'Proofreader',
    'We left the model running. The children have taken over the freight office.',
    'The model’s still on the siding. Nobody signed off on the route.',
  ],
  'ironbloom-05': [
    'Union teller',
    'I read every night worker’s name into the minutes this morning.',
    'The night shift found the ballot box sealed. They want another count.',
  ],
  'ironbloom-06': [
    'Barge pilot',
    'I followed that sounding you got us. We made port with an inch to spare.',
    'Still waiting for a sounding. We’re tied up till the tide turns.',
  ],
  'ironbloom-07': [
    'Band leader',
    'The little ones beat time on their lunch tins all the way home.',
    'Found our drums under the bench. We missed the whole count.',
  ],
  'ironbloom-08': [
    'Driving instructor',
    'We painted your route to the cab on the classroom wall.',
    'We stayed by the track until the last of the lights went out.',
  ],
  'glassbone-01': [
    'Night clerk',
    'They’ve asked for that record three nights running.',
    'Another quiet night at the hotel. Even the lift stopped singing.',
  ],
  'glassbone-02': [
    'Blue Dose',
    'We’ve closed Rill’s account. He can speak for himself now.',
    'Rill’s name is still on the shelf behind the counter.',
  ],
  'glassbone-03': [
    'Pawnbroker',
    'Your receipt cleared. I put the copyist’s tools back on her bench.',
    'The copyist is still waiting at my counter.',
  ],
  'glassbone-04': [
    'Projectionist',
    'I ran the strip again at midnight. Half the audience works on that line.',
    'We had to cancel the midnight show.',
  ],
  'glassbone-05': [
    'Night operator',
    'I called the capsule rooms back. Three people answered at once.',
    'The tapping stopped before I could trace it.',
  ],
  'glassbone-06': [
    'Corner shop diver',
    'One of your prints shows my shop. The front door’s still open.',
    'I went back down for the plates. The current got there first.',
  ],
  'glassbone-07': [
    'Former tenant',
    'I can see the train through my own curtains again.',
    'I keep walking past the lot where I lived.',
  ],
  'glassbone-08': [
    'Locker attendant',
    'I took the mirror down. The freight office is private again.',
    'I’m leaving the ticket here in case anyone comes back.',
  ],
  'chitin-01': [
    'Tik',
    'I know the way to the spring now. I took the little ones this morning.',
    'I went back after the rain. Even the moss smells clean.',
  ],
  'chitin-02': [
    'Nursery keeper',
    'Those two came home humming. Now the entire brood knows the tune.',
    'The hatchlings slept through the turnstile again.',
  ],
  'chitin-03': [
    'Taxonomist',
    'The milk carts came back empty. Every little one found a bed.',
    'I’m still counting. They keep crawling back into the wrong basket.',
  ],
  'chitin-04': [
    'Usher',
    'We’re taking the young ones down in the lift again.',
    'We’re keeping the gallery shut until the air clears.',
  ],
  'chitin-05': [
    'Salt keeper',
    'A handful of moths stayed with us. They sleep in the folds of the salt bags.',
    'We have to wait for the next train to bring the moths back.',
  ],
  'chitin-06': [
    'Fish porter',
    'Bought the barrow back with my share of the scrap.',
    'They sold my barrow with the fish.',
  ],
  'chitin-07': [
    'West bank keeper',
    'Both pumps flowered this morning.',
    'Only the west pump flowered. We’ll try again next season.',
  ],
  'chitin-08': [
    'Cave keeper',
    'The fox has a litter. I counted four on the trail you found.',
    'We saw the fox once at dusk. By then the trail was under tar.',
  ],
  'aurelia-01': [
    'Soma',
    'They’ve hung the photograph where everyone on the dock can see it.',
    'There’s still a hook waiting for that photograph.',
  ],
  'aurelia-02': [
    'Fen',
    'I took the shade off at dawn. Every seedling stood up.',
    'Three trips by hand. The seedlings are finally indoors.',
  ],
  'aurelia-03': [
    'Dock forewoman',
    'Your serials matched. I can start paying the salvage crews.',
    'The divers won’t go down again without a deposit.',
  ],
  'aurelia-04': [
    'Cold store clerk',
    'The printer came looking for the crate. I gave him your receipt.',
    'Whoever bought that crate knows where the printer lives.',
  ],
  'aurelia-05': [
    'Demonstrator',
    'I took twelve orders before the gates closed. The rack paid for itself.',
    'They moved my demonstration to next year.',
  ],
  'aurelia-06': [
    'Weather artist',
    'Your print went up on the wall in Survey this morning.',
    'The west ditch is still a blank on my contact sheet.',
  ],
  'aurelia-07': [
    'Wheel maker',
    'I kept one of the copper birds for the apprentices to copy.',
    'The birds are waiting in the workshop. We can try again tomorrow.',
  ],
  'aurelia-08': [
    'Flight instructor',
    'June’s pass got my whole class upstairs to see the fleet.',
    'They turned the class away at the foot of the stairs.',
  ],
  'rustborn-01': [
    'Sunday',
    'Toll crew wants to know who made those sandwiches.',
    'Had to eat the last one myself. Couldn’t let it go to waste.',
  ],
  'rustborn-02': [
    'Photographer',
    'We sold the last postcard before the dust settled.',
    'Nobody sat for a picture. I took one of the empty road.',
  ],
  'rustborn-03': [
    'Bast',
    'They’re weighing every truck empty now. Should’ve seen the line this morning.',
    'They’re still charging us for the weight of our own trucks.',
  ],
  'rustborn-04': [
    'Printer',
    'Got the page back just in time. The bridge crew took the first copy.',
    'We went to press with a page missing.',
  ],
  'rustborn-05': [
    'Second shift cook',
    'The drivers keep bringing me scrap. I’m running out of places to put it.',
    'I split the spare lunches between the night crews.',
  ],
  'rustborn-06': [
    'Sunday',
    'The surveyors came back for seconds.',
    'By the time the surveyors came in, breakfast was over.',
  ],
  'rustborn-07': [
    'Registry clerk',
    'We put up the new street sign. First letter got through this morning.',
    'I’m still sorting the mail by road number.',
  ],
  'rustborn-08': [
    'School driver',
    'I read the names off that roll twice. Everyone answered both times.',
    'We took attendance by asking who was missing. Took a while.',
  ],
} as const;

export function streetNews(previousId: string, flags: Readonly<Record<string, unknown>>) {
  const helped = flags['street.' + previousId];
  if (typeof helped !== 'boolean' || !Object.hasOwn(reports, previousId)) return;
  const [speaker, delivered, missed] = reports[previousId as keyof typeof reports];
  if (previousId === 'glassbone-02' && helped && flags['glassbone.m2.rill_released'] === false)
    return { speaker, text: 'We’ve sent the payment. Rill came by this morning and wrote his order on a napkin.' };
  return { speaker, text: helped ? delivered : missed };
}
