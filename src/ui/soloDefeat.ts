import { t } from '../i18n/format.js';
import { shouldEnterDefeatedObserver } from '../game/observerGate.js';
import type { Simulation } from '../game/simulation.js';

export type DefeatChoice = 'spectate' | 'restart' | 'exit';

export function offerSoloDefeat(sim: Simulation, online: boolean): boolean {
  return (
    !online &&
    !sim.campaignRuntime &&
    sim.gameMode === 'skirmish' &&
    shouldEnterDefeatedObserver(sim) &&
    !sim.teams.some((team) => team.id !== sim.localTeam && team.isHuman)
  );
}

/** The three buttons are the only transitions out of a paused local loss. */
export class SoloDefeatDialog {
  private dialog: HTMLDialogElement | null = null;
  get open() {
    return !!this.dialog;
  }
  show(choose: (choice: DefeatChoice) => void) {
    if (this.dialog) return;
    const dialog = document.createElement('dialog');
    this.dialog = dialog;
    dialog.id = 'solo-defeat';
    dialog.className = 'comic-dialog pl dialog-plate';
    dialog.setAttribute('aria-labelledby', 'solo-defeat-heading');
    // Browsers let a second Esc past a prevented `cancel`; this attribute stops every one.
    dialog.setAttribute('closedby', 'none');
    const shell = document.createElement('div');
    shell.className = 'dialog-chrome';
    const heading = document.createElement('h1');
    heading.className = 'comic-title sm';
    heading.id = 'solo-defeat-heading';
    heading.textContent = t('uiFront.endgame.title.defeat', undefined, 'DEFEAT');
    shell.append(heading);
    const actions = document.createElement('footer');
    actions.className = 'dialog-actions';
    const options: [DefeatChoice, string][] = [
      ['spectate', t('uiFront.endgame.spectate', undefined, 'SPECTATE')],
      ['restart', t('uiHud.observer.restart', undefined, 'RESTART')],
      ['exit', t('uiHud.observer.exit', undefined, 'EXIT')],
    ];
    for (const [value, label] of options) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.className = value === 'spectate' ? 'bt accent' : 'bt';
      button.onclick = () => {
        if (this.dialog !== dialog) return;
        this.dispose();
        choose(value);
      };
      actions.append(button);
    }
    shell.append(actions);
    dialog.append(shell);
    dialog.oncancel = (event) => event.preventDefault();
    dialog.onkeydown = (event) => event.stopPropagation();
    document.body.append(dialog);
    dialog.showModal();
  }
  dispose() {
    const dialog = this.dialog;
    this.dialog = null;
    dialog?.close();
    dialog?.remove();
  }
}
