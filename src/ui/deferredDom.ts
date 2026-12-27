import { applyDomTranslations } from '../i18n/dom.js';

/**
 * Keep inactive views out of style resolution, accessibility and the boot translation pass.
 * Controllers may bind to an inert template once. Move, never clone, those same nodes into
 * the document when the player visits the view, preserving listeners and live settings.
 */
const pending = new WeakMap<Document, Map<string, HTMLTemplateElement>>();

function templates(): Map<string, HTMLTemplateElement> {
  let views = pending.get(document);
  if (views) return views;
  views = new Map();
  if (typeof HTMLTemplateElement !== 'undefined') {
    for (const template of document.querySelectorAll<HTMLTemplateElement>('template[data-ui-template]')) {
      const key = template.dataset.uiTemplate;
      if (key) views.set(key, template);
    }
  }
  pending.set(document, views);
  return views;
}

export function uiById(id: string): HTMLElement | null {
  const active = document.getElementById(id);
  if (active) return active;
  for (const template of templates().values()) {
    const item = template.content.getElementById(id);
    if (item) return item;
  }
  return null;
}

export function uiQuery<T extends Element>(selector: string): T | null {
  const active = document.querySelector<T>(selector);
  if (active) return active;
  for (const template of templates().values()) {
    const item = template.content.querySelector<T>(selector);
    if (item) return item;
  }
  return null;
}

export function uiQueryAll<T extends Element>(selector: string): T[] {
  const result = [...document.querySelectorAll<T>(selector)];
  for (const template of templates().values()) {
    result.push(...template.content.querySelectorAll<T>(selector));
  }
  return result;
}

/** True on the first visit: translating the view has then reset any live text written into it before. */
export function mountView(key: string): boolean {
  if (typeof document === 'undefined') return false;
  const views = templates();
  const template = views.get(key);
  if (!template) return false;
  views.delete(key);
  const view = template.content.firstElementChild;
  template.replaceWith(template.content);
  if (view) applyDomTranslations(view);
  return true;
}
