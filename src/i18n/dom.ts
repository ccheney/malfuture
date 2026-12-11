/**
 * Declarative DOM i18n hydrator (`src/i18n/dom.ts`).
 * Hydrates `data-i18n*` attributes on static HTML elements without touching simulation state.
 */

import { getContentLocale, t } from './format.js';

const ATTR_BINDINGS: ReadonlyArray<readonly [dataAttr: string, targetAttr: string]> = [
  ['data-i18n-tip', 'data-tip'],
  ['data-i18n-tip-detail', 'data-tip-detail'],
  ['data-i18n-title', 'title'],
  ['data-i18n-aria', 'aria-label'],
  ['data-i18n-placeholder', 'placeholder'],
  ['data-i18n-alt', 'alt'],
  ['data-i18n-or', 'data-or'],
];

const TEXT_NODE = 3;
const SLOT_TOKEN_RE = /(\{[a-zA-Z0-9_]+\})/g;

function collectMatchingElements(root: Document | Element, selector: string, attrName: string): Element[] {
  const found = Array.from(root.querySelectorAll(selector));
  if ('hasAttribute' in root && typeof root.hasAttribute === 'function' && root.hasAttribute(attrName)) {
    found.unshift(root);
  }
  return found;
}

function applySlottedTranslation(el: Element, key: string, slotMap: Map<string, Element>): void {
  const translated = t(key, undefined, '');
  if (!translated || translated === key) return;
  const doc = el.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const parts = translated.split(SLOT_TOKEN_RE);
  const nodes: Node[] = [];
  const usedSlots = new Set<string>();

  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('{') && part.endsWith('}')) {
      const slotName = part.slice(1, -1);
      const slotEl = slotMap.get(slotName);
      if (slotEl) {
        nodes.push(slotEl);
        usedSlots.add(slotName);
        continue;
      }
    }
    if (doc && typeof doc.createTextNode === 'function') {
      nodes.push(doc.createTextNode(part));
    }
  }

  for (const [slotName, slotEl] of slotMap) {
    if (!usedSlots.has(slotName)) {
      nodes.push(slotEl);
    }
  }

  if (typeof el.replaceChildren === 'function') {
    el.replaceChildren(...nodes);
  } else {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
    for (const node of nodes) {
      el.appendChild(node);
    }
  }
}

function applyTextTranslation(el: Element, key: string): void {
  const childElements = el.children ? Array.from(el.children) : [];

  if (childElements.length > 0) {
    const slotMap = new Map<string, Element>();
    for (const child of childElements) {
      const slot = child.getAttribute('data-i18n-slot');
      if (slot) slotMap.set(slot, child);
    }
    if (slotMap.size > 0) {
      applySlottedTranslation(el, key, slotMap);
      return;
    }

    // Preserve child elements (SVGs, keycaps, badges) by updating only the first non-empty direct text node.
    const childNodes = el.childNodes ? Array.from(el.childNodes) : [];
    const targetTextNode = childNodes.find((n) => n.nodeType === TEXT_NODE && (n.nodeValue ?? '').trim().length > 0);
    if (!targetTextNode) return;

    const rawVal = targetTextNode.nodeValue ?? '';
    const lead = /^\s*/.exec(rawVal)?.[0] ?? '';
    const trail = /\s*$/.exec(rawVal)?.[0] ?? '';
    const fallback = rawVal.trim();
    const translated = t(key, undefined, fallback);
    const nextVal = `${lead}${translated}${trail}`;
    if (targetTextNode.nodeValue !== nextVal) {
      targetTextNode.nodeValue = nextVal;
    }
    return;
  }

  const fallback = (el.textContent ?? '').trim();
  const translated = t(key, undefined, fallback);
  if (el.tagName === 'OPTION') {
    if (el.textContent !== translated) {
      el.textContent = translated;
    }
    if (el.hasAttribute('label') && el.getAttribute('label') !== translated) {
      el.setAttribute('label', translated);
    }
    return;
  }

  if (el.textContent !== translated) {
    el.textContent = translated;
  }
}

/**
 * Hydrate all declarative `data-i18n*` attributes within `root` (defaults to `document`)
 * and synchronize `<html lang>`, `<title>`, and `<meta name="description">`.
 */
export function applyDomTranslations(
  root: Document | Element | null = typeof document !== 'undefined' ? document : null
): number {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  let updated = 0;

  if ('documentElement' in root && root.documentElement) {
    root.documentElement.lang = getContentLocale();
    const titleKey = 'meta.title';
    const localizedTitle = t(titleKey, undefined, '');
    if (localizedTitle && localizedTitle !== titleKey) {
      root.title = localizedTitle;
    }
    const descMeta = root.querySelector?.('meta[name="description"]');
    const descKey = 'meta.description';
    const localizedDesc = t(descKey, undefined, '');
    if (descMeta && localizedDesc && localizedDesc !== descKey) {
      descMeta.setAttribute('content', localizedDesc);
    }
  }

  for (const el of collectMatchingElements(root, '[data-i18n]', 'data-i18n')) {
    const key = el.getAttribute('data-i18n');
    if (!key) continue;
    applyTextTranslation(el, key);
    updated++;
  }

  for (const [dataAttr, targetAttr] of ATTR_BINDINGS) {
    for (const el of collectMatchingElements(root, `[${dataAttr}]`, dataAttr)) {
      const key = el.getAttribute(dataAttr);
      if (!key) continue;
      const fallback = el.getAttribute(targetAttr) ?? '';
      const translated = t(key, undefined, fallback);
      if (el.getAttribute(targetAttr) !== translated) {
        el.setAttribute(targetAttr, translated);
      }
      updated++;
    }
  }

  return updated;
}
