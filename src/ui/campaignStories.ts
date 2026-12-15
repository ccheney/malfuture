import type { CampaignCommandCardView } from './frontCampaign.js';
import type { CampaignBroadcastId } from '../game/campaign/types.js';
import { sceneTrack } from '../game/campaign/broadcasts/recordings.js';
import { storyArt, timedPictures } from './campaignPictures.js';
import { factionOpening, type StoryScene } from './campaignStory.js';
import { twelveDays } from './campaignPrologue.js';

export function createCampaignStories(
  doc: Document,
  watch: (scene: StoryScene | CampaignBroadcastId, origin: HTMLButtonElement) => void
) {
  const root = doc.createElement('section');
  root.className = 'pl fcmp-stories';
  root.id = 'campaign-stories';
  root.hidden = true;
  const title = doc.createElement('h2');
  title.textContent = 'World prologue';
  const description = doc.createElement('p');
  description.textContent = 'The events that bring all five factions to Vesper Harbor.';
  const world = doc.createElement('div');
  world.className = 'fcmp-films';
  const faction = doc.createElement('h2');
  const command = doc.createElement('div');
  command.className = 'fcmp-films';
  const chapters = doc.createElement('div');
  chapters.className = 'fcmp-films';
  const chaptersTitle = doc.createElement('h2');
  chaptersTitle.textContent = 'Chapter stories';
  root.append(faction, command, title, description, world, chaptersTitle, chapters);
  function card(scene: StoryScene | CampaignBroadcastId, label: string, caption: string, art: string) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'fcmp-film';
    button.dataset.story = typeof scene === 'string' ? scene : scene.id;
    const image = doc.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.src = storyArt(art);
    const sub = doc.createElement('span');
    sub.textContent = label;
    const name = doc.createElement('strong');
    name.textContent = caption;
    button.append(image, sub, name);
    button.addEventListener('click', () => watch(scene, button));
    return button;
  }
  function reading(scene: StoryScene, label: string) {
    const first = timedPictures(sceneTrack(scene.id, scene.commandId))[0]?.art ?? scene.art;
    return card(scene, label, scene.title, first);
  }
  world.append(
    card('opening-film', '01', 'The Number Nine', 'nine-platform'),
    card('broadcast-1-missing-note', '02', 'The Missing Note', 'pentad-night'),
    reading(twelveDays, '03')
  );
  const render = (selected: CampaignCommandCardView) => {
    root.style.setProperty('--a', selected.accent);
    faction.textContent = selected.name;
    const id = selected.commandId;
    const featured = reading(factionOpening(id, selected.bookTitle), 'Opening');
    featured.classList.add('fcmp-feature');
    command.replaceChildren(featured);

    const unlocked: HTMLButtonElement[] = [];
    for (let chapter = 1; chapter <= 9; chapter++) {
      const entry = selected.replayEntries.find(
        (item) => item.kind === 'mission' && item.launch.chapterIndex === chapter
      );
      const before = chapter === 5 ? 'broadcast-2-after-four' : chapter === 7 ? 'broadcast-3-public-hearing' : null;
      const broadcast = selected.broadcastEntries.find((b) => b.broadcastId === before);
      if (broadcast)
        unlocked.push(
          card(
            broadcast.broadcastId,
            broadcast.label,
            broadcast.title,
            chapter === 5 ? 'of-06-intact-vesper-two-notes' : 'hearing-menu'
          )
        );
      if (entry) unlocked.push(reading({ id: entry.id, title: entry.title, art: id, commandId: id }, entry.label));
    }
    chaptersTitle.hidden = chapters.hidden = !unlocked.length;
    chapters.replaceChildren(...unlocked);
  };
  return { root, render };
}
