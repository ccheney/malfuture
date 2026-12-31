import { listenerOptions } from './lifetime.js';

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}
export function action(
  scope: object,
  label: string,
  perform: () => void,
  className = 'dwd-action',
  id?: string
): HTMLButtonElement {
  const button = node('button', className, label);
  button.type = 'button';
  if (id) button.id = id;
  button.addEventListener('click', perform, listenerOptions(scope));
  return button;
}
export const tag = (text: string) => node('span', 'dwd-label', text);
export const num = (value: number) => String(value).padStart(2, '0');
