// Presentation for an entity the caller can already see or inspect. The same
// flags survive a checkpoint and identify its pieces during a collapse.
type Story = { readonly scenarioId: string; getFlag?: (key: string) => unknown } | null | undefined;
type FieldEntity = { readonly type?: string; readonly id?: number; readonly team?: number };
interface Appearance {
  readonly name?: string;
  readonly model?: string;
  readonly faction?: string;
  readonly description: string;
}

const crawler = {
  model: 'campaign_dw_crawler',
  description: 'Aurelia targeting crawler. Its dish directs the landing battery.',
};
const blackCar = {
  model: 'campaign_dw_car',
  description: 'Armored recording carriage. Listen for the wheel and watch the rails.',
};
const twin = { ...blackCar, model: 'campaign_dw_twin' };

const loader = { model: 'campaign_quarry_loader', description: 'An overhead quarry loader blocking the spillway.' };
const west = { ...loader, name: 'West loader' };
const east = { ...loader, name: 'East loader' };
const wagon = {
  name: 'Cutter wagon',
  description: 'One working wagon and an escort at North scale can separate the readings.',
};
const cutter = {
  name: 'Cutter Cart',
  description: 'Cuts a lock rod after twelve uninterrupted seconds parked at a cleared mark.',
};
const receiver = {
  faction: 'chitin',
  description: 'The Chitin courier sent to take the Singularity Core at the filter plate.',
};
const mantis = { faction: 'chitin', description: 'A Mantis Stalker from the mine.' };
const skimmer = { faction: 'aurelia', description: 'A Valkyrie Skimmer from the coast.' };
const house = {
  name: 'House lot',
  model: 'campaign_road_house',
  description: 'A house on wheels crossing the free span.',
};
const sunday = { name: 'Sunday', model: 'campaign_road_sunday', description: 'The last kitchen across the free span.' };
const school = {
  name: 'School',
  model: 'campaign_road_school',
  description: 'The school on its way down to the mine.',
};

const surveyKitchen = { ...sunday, description: 'Sunday traces the motion of the launch square under her wheels.' };
const surveySchool = {
  ...school,
  description: 'The school weighs in at the valley scale while Sunday tests the square.',
};
const uphillSchool = { ...school, description: 'The lead tractor is pulling the school up to the mine.' };

// Share these records across draw calls. Never change the underlying team,
// stats or orders to give a visiting actor its original silhouette.
export function campaignFieldIdentity(story: Story, entity: FieldEntity): Appearance | undefined {
  if (!story || !entity.id) return;
  if (entity.type === 'logistics') {
    if (story.scenarioId === 'ironbloom-01') {
      if (entity.id === story.getFlag?.('dw:site:lead') || entity.id === story.getFlag?.('dw:site:rear'))
        return crawler;
    } else if (story.scenarioId === 'ironbloom-04' || story.scenarioId === 'glassbone-04') {
      if (entity.id === story.getFlag?.('dw:site:car')) return blackCar;
      if (entity.id === story.getFlag?.('dw:site:twin')) return twin;
    }
  }
  if (story.scenarioId === 'ironbloom-06' && entity.type === 'power') {
    if (entity.id === story.getFlag?.('ib06:west-loader')) return west;
    if (entity.id === story.getFlag?.('ib06:east-loader')) return east;
  }
  if (entity.team !== 0) return;
  switch (story.scenarioId) {
    case 'ironbloom-06':
      if (entity.type === 'towrig' && [0, 1].some((i) => entity.id === story.getFlag?.('ib06:cutter:' + i)))
        return wagon;
      break;
    case 'ironbloom-03':
      if (entity.type === 'alloysilo' && entity.id === story.getFlag?.('ib03:office'))
        return { name: 'Weigh office', description: 'Clerk Bast keeps the old pay ledgers here.' };
      break;
    case 'ironbloom-08':
      if (entity.type === 'scout' && story.getFlag?.('ib08:cutter:' + entity.id) === true) return cutter;
      break;
    case 'glassbone-09':
      if (entity.type === 'droid' && entity.id === story.getFlag?.('gb09:mantis')) return receiver;
      break;
    case 'rustborn-04':
      if (entity.type !== 'towrig') return;
      if (entity.id === story.getFlag?.('rb04:lot:2')) return sunday;
      if (entity.id === story.getFlag?.('rb04:lot:0') || entity.id === story.getFlag?.('rb04:lot:1')) return house;
      break;
    case 'rustborn-06':
      if (entity.type !== 'towrig') return;
      if (entity.id === story.getFlag?.('rb06:school')) return surveySchool;
      if (entity.id === story.getFlag?.('rb06:sunday')) return surveyKitchen;
      break;
    case 'rustborn-08':
      if (entity.type === 'towrig' && entity.id === story.getFlag?.('rb08:lead')) return uphillSchool;
      break;
    case 'rustborn-09':
      if (entity.type === 'towrig' && entity.id === story.getFlag?.('rb09:school')) return school;
      if (entity.type === 'droid' && entity.id === story.getFlag?.('rb09:mantis')) return mantis;
      if (entity.type === 'skimmer' && entity.id === story.getFlag?.('rb09:valkyrie')) return skimmer;
      break;
  }
}
