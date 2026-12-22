// Single-speaker radio adaptations of the opening exchanges in docs/campaign/operations.
// Keep the transcript shared with the offline recording catalog.
export const FIELD_DISPATCHES: Readonly<
  Record<string, { readonly speakerId: string; readonly text: string; readonly voiceCueId: string }>
> = Object.freeze({
  'ironbloom-02': {
    speakerId: 'venn',
    text: "There. Stop the film. Between her feet, when she swings back. See the split in the mold? We've got the other half.",
    voiceCueId: 'voice:venn:dispatch-ironbloom-02',
  },
  'ironbloom-03': {
    speakerId: 'tack',
    text: "I know the clerk. Don't tell her I'm here. She owes us a mold. I owe her a piano.",
    voiceCueId: 'voice:tack:dispatch-ironbloom-03',
  },
  'ironbloom-04': {
    speakerId: 'venn',
    text: "Last free train for the coast. We've got a load of official records. I want the platforms clear of runners.",
    voiceCueId: 'voice:venn:dispatch-ironbloom-04',
  },
  'ironbloom-05': {
    speakerId: 'tack',
    text: "They punched a hole in your card so you can speak. I asked about voting. You should've seen him look for somewhere to put another hole.",
    voiceCueId: 'voice:tack:dispatch-ironbloom-05',
  },
  'ironbloom-06': {
    speakerId: 'tack',
    text: "I asked the foreman what the colony said about moving off the south buoy. He says they've written to them. Twice.",
    voiceCueId: 'voice:tack:dispatch-ironbloom-06',
  },
  'glassbone-02': {
    speakerId: 'pell',
    text: "I called all three. Same little cough in the middle of the speech. That's how I'll know the fellow who wrote it.",
    voiceCueId: 'voice:pell:dispatch-glassbone-02',
  },
  'glassbone-03': {
    speakerId: 'pell',
    text: 'Index says the families are relieved. I asked if I could speak to one. He offered to play me a recording.',
    voiceCueId: 'voice:pell:dispatch-glassbone-03',
  },
  'glassbone-04': {
    speakerId: 'pell',
    text: "You know how you can see the sun through a train if you get exactly level with the windows? I'll go through the little bit of day. You do the rest.",
    voiceCueId: 'voice:pell:dispatch-glassbone-04',
  },
  'glassbone-06': {
    speakerId: 'pell',
    text: "The driver wants to pull in between two boats. I can't see a thing. His father used to run boats here.",
    voiceCueId: 'voice:pell:dispatch-glassbone-06',
  },
  'glassbone-07': {
    speakerId: 'pell',
    text: "Dispatch needs a runner at Milk and Higher. I'm standing on the corner. Would you ask them what used to be on either side?",
    voiceCueId: 'voice:pell:dispatch-glassbone-07',
  },
  'chitin-03': {
    speakerId: 'tik',
    text: 'They put flags in us. I mean, they put them in while we were sleeping.',
    voiceCueId: 'voice:tik:dispatch-chitin-03',
  },
  'chitin-04': {
    speakerId: 'long-mother',
    text: 'The paymaster said he could hear just one miner speaking. We spent the winter learning to interrupt one another.',
    voiceCueId: 'voice:long-mother:dispatch-chitin-04',
  },
  'chitin-05': {
    speakerId: 'long-mother',
    text: 'When your mother was small, I could hold her in the hollow of one leg. I kept the leg when I grew out of it. You live there.',
    voiceCueId: 'voice:long-mother:dispatch-chitin-05',
  },
  'chitin-06': {
    speakerId: 'tik',
    text: "The keeper says if we turn it far enough, we'll see who's standing on the other end. I want a turn.",
    voiceCueId: 'voice:tik:dispatch-chitin-06',
  },
  'chitin-07': {
    speakerId: 'long-mother',
    text: "I asked for the nursery to be first. Who will you tell, if we're last?",
    voiceCueId: 'voice:long-mother:dispatch-chitin-07',
  },
  'chitin-08': {
    speakerId: 'long-mother',
    text: "I've brought as many of us as I dared.",
    voiceCueId: 'voice:long-mother:dispatch-chitin-08',
  },
  'aurelia-02': {
    speakerId: 'june',
    text: 'The gardener keeps putting their fingers back in the pots. Nine days till they can stand the sun. Can we give them nine days?',
    voiceCueId: 'voice:june:dispatch-aurelia-02',
  },
  'aurelia-03': {
    speakerId: 'june',
    text: "Six cells for the nursery. There's a picture of a cow on the invoice. Director, how many legs did they have?",
    voiceCueId: 'voice:june:dispatch-aurelia-03',
  },
  'aurelia-04': {
    speakerId: 'orris',
    text: "We bought sole use. Tell the inhabitants to clear the road. What do you mean, that's the road leaving now?",
    voiceCueId: 'voice:orris:dispatch-aurelia-04',
  },
  'aurelia-05': {
    speakerId: 'june',
    text: "There are people hanging off the side of the blue platform. Yes, sir, I can see the bike racks. They're hanging on to them.",
    voiceCueId: 'voice:june:dispatch-aurelia-05',
  },
  'aurelia-06': {
    speakerId: 'june',
    text: "The claims office sent us their survey. You can see right through the clouds. They've offered to have the artist put them back.",
    voiceCueId: 'voice:june:dispatch-aurelia-06',
  },
  'aurelia-07': {
    speakerId: 'june',
    text: "You'll have to mix them up a bit better than that. All the expensive ones are at the top. Here. Let me.",
    voiceCueId: 'voice:june:dispatch-aurelia-07',
  },
  'rustborn-02': {
    speakerId: 'sunday',
    text: "They've sent for the bolt that holds me to the road. I've sent them a drawing of it. It's a very nice blank sheet of paper.",
    voiceCueId: 'voice:sunday:dispatch-rustborn-02',
  },
  'rustborn-03': {
    speakerId: 'aunt-coil',
    text: "The word he used was vacant. Tack, you don't count. You could fit in the little drawer where he keeps his pens.",
    voiceCueId: 'voice:aunt-coil:dispatch-rustborn-03',
  },
  'rustborn-05': {
    speakerId: 'sunday',
    text: "Dear, I'd appreciate being in the room when you sell me.",
    voiceCueId: 'voice:sunday:dispatch-rustborn-05',
  },
  'rustborn-06': {
    speakerId: 'sunday',
    text: 'You can see his foot. The man in the garden. He had to take his foot out of the way. There was a space to put it in.',
    voiceCueId: 'voice:sunday:dispatch-rustborn-06',
  },
  'rustborn-07': {
    speakerId: 'sunday',
    text: 'Eighty-three years at my present address. Reason for leaving? My present address does about thirty on the flat.',
    voiceCueId: 'voice:sunday:dispatch-rustborn-07',
  },
  'rustborn-08': {
    speakerId: 'sunday',
    text: "She's got the bell rope tied to her wrist? Oh, honey. You'd better get out in front of her.",
    voiceCueId: 'voice:sunday:dispatch-rustborn-08',
  },
  'glassbone-05': {
    speakerId: 'pell',
    text: 'Index wants to know why none of the six of us looked in the mirror. I keep trying to remember where I was standing.',
    voiceCueId: 'voice:pell:dispatch-glassbone-05',
  },
  'glassbone-09': {
    speakerId: 'pell',
    text: 'I want the duplicate. Give him the receipt. The one who turns away in the photograph.',
    voiceCueId: 'voice:pell:dispatch-glassbone-09',
  },
  'rustborn-09': {
    speakerId: 'sunday',
    text: "The child goes in the back. You go on the floor. Yes, I know it's a singularity. You go on the floor.",
    voiceCueId: 'voice:sunday:dispatch-rustborn-09',
  },
  'aurelia-01': {
    speakerId: 'june',
    text: "I think your mouth's gone in the river. I can see it from here. They're making a nest in the part you speak into.",
    voiceCueId: 'voice:june:dispatch-aurelia-01',
  },
  'aurelia-09': {
    speakerId: 'june',
    text: "Harbor Control, stay on the line. Can you see the truck with a chair on it? That's the one. You might be able to see us from there.",
    voiceCueId: 'voice:june:dispatch-aurelia-09',
  },
  'ironbloom-08': {
    speakerId: 'venn',
    text: "I can guarantee a seat each for the old shops. And for you, if you can forgive the way it's worded. You're on there as my luggage.",
    voiceCueId: 'voice:venn:dispatch-ironbloom-08',
  },
  'ironbloom-09': {
    speakerId: 'tack',
    text: 'Brought the spare with me. Will you let me in?',
    voiceCueId: 'voice:tack:dispatch-ironbloom-09',
  },
});
