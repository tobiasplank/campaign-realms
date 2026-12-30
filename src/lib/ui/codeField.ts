/**
 * The field for codes (CodeField.astro, CodeField.tsx): one real input over
 * drawn places. The input takes everything typed, pasted or filled in by the
 * phone and is what screen readers meet; the places only show it. Its value
 * holds the code without the dash.
 */
import { cleanCode, codeLength, isCodeShape, isOtherText, wholeCode, type CodeShape } from './codeShapes';
import { setFieldError } from './fieldError';

const shapeOf = (root: HTMLElement): CodeShape => (isCodeShape(root.dataset.shape) ? root.dataset.shape : 'app');
const inputOf = (root: HTMLElement): HTMLInputElement | null => root.querySelector('[data-code-input]');
const rootOf = (id: string): HTMLElement | null => document.getElementById(id)?.closest<HTMLElement>('[data-code-field]') ?? null;

/** Draws the value into the places and marks the one that is typed next */
function draw(root: HTMLElement, input: HTMLInputElement): void {
  const code = cleanCode(shapeOf(root), input.value);
  const focused = document.activeElement === input;
  const from = Math.min(input.selectionStart ?? code.length, codeLength(shapeOf(root)) - 1);
  const to = Math.max(input.selectionEnd ?? 0, from + 1);
  root.querySelectorAll<HTMLElement>(`[data-code-places="${shapeOf(root)}"] [data-code-place]`).forEach((place, index) => {
    place.textContent = code[index] ?? '';
    place.toggleAttribute('data-filled', index < code.length);
    place.toggleAttribute('data-active', focused && index >= from && index < to);
  });
}

function write(root: HTMLElement, input: HTMLInputElement, value: string, caret: number): void {
  if (input.value !== value) input.value = value;
  if (document.activeElement === input) input.setSelectionRange(caret, caret);
  draw(root, input);
}

/** Leaves only the code in the input, with the caret where it was */
function settle(root: HTMLElement, input: HTMLInputElement): void {
  const shape = shapeOf(root);
  const caret = cleanCode(shape, input.value.slice(0, input.selectionStart ?? undefined)).length;
  write(root, input, cleanCode(shape, input.value), caret);
}

/** A whole code takes the place of what stands there, a part goes where the caret is */
function insert(root: HTMLElement, input: HTMLInputElement, text: string): void {
  const shape = shapeOf(root);
  // Nothing of a wrong link looks like the start of a code
  if (isOtherText(shape, text)) return setFieldError(input.id, root.dataset.pasteEmpty ?? '');
  const whole = wholeCode(shape, text);
  const before = input.value.slice(0, input.selectionStart ?? 0) + cleanCode(shape, text);
  const value = whole ?? cleanCode(shape, before + input.value.slice(input.selectionEnd ?? 0));
  write(root, input, value, Math.min(whole?.length ?? before.length, value.length));
  // Whoever listens to the input hears of it as of typing
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function switchTo(root: HTMLElement, input: HTMLInputElement, shape: CodeShape): void {
  if (shapeOf(root) === shape) return;
  root.dataset.shape = shape;
  input.value = '';
  input.inputMode = shape === 'app' ? 'numeric' : 'text';
  setFieldError(input.id, null);
  for (const part of root.querySelectorAll<HTMLElement>('[data-code-for]')) part.hidden = !part.dataset.codeFor?.split(' ').includes(shape);
  draw(root, input);
}

/** Wires one field; the answer takes the listeners away again */
export function wireCodeField(root: HTMLElement): () => void {
  const input = inputOf(root);
  if (!input) return () => {};
  const over = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, run: (event: HTMLElementEventMap[K]) => void) => target.addEventListener(type, run, { signal: over.signal });

  // Keyboards of phones put a word together before they hand it over; writing into it then would double letters
  let composing = false;
  on(input, 'compositionstart', () => void (composing = true));
  on(input, 'compositionend', () => {
    composing = false;
    settle(root, input);
  });
  on(input, 'beforeinput', (event) => {
    // Typing on a filled place replaces it, as in single boxes
    const at = input.selectionStart ?? 0;
    if (event.inputType === 'insertText' && event.data?.length === 1 && cleanCode(shapeOf(root), event.data) && at === input.selectionEnd && at < input.value.length) input.setSelectionRange(at, at + 1);
  });
  on(input, 'input', (event) => {
    setFieldError(input.id, null);
    if (composing) return draw(root, input);
    // A keyboard's own clipboard writes the whole code at the caret
    const whole = event instanceof InputEvent && event.data && event.data.length > 1 ? wholeCode(shapeOf(root), event.data) : null;
    if (whole) write(root, input, whole, whole.length);
    else settle(root, input);
  });
  on(input, 'paste', (event) => {
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    insert(root, input, text);
  });
  on(input, 'click', (event) => {
    // The input's own letters lie elsewhere than the places
    if (input.selectionStart !== input.selectionEnd) return;
    const places = [...root.querySelectorAll<HTMLElement>(`[data-code-places="${shapeOf(root)}"] [data-code-place]`)];
    const after = places.findIndex((place) => event.clientX < place.getBoundingClientRect().right);
    const at = Math.min(after < 0 ? places.length : after, input.value.length);
    input.setSelectionRange(at, at);
    draw(root, input);
  });
  on(input, 'focus', () => draw(root, input));
  on(input, 'blur', () => settle(root, input));
  document.addEventListener('selectionchange', () => document.activeElement === input && !composing && draw(root, input), { signal: over.signal });
  input.form?.addEventListener('reset', () => setTimeout(() => draw(root, input)), { signal: over.signal });

  const pasteButton = root.querySelector<HTMLButtonElement>('[data-code-paste]');
  if (pasteButton && typeof navigator.clipboard?.readText === 'function') {
    pasteButton.hidden = false;
    on(pasteButton, 'click', async () => {
      // Safari and Firefox ask once more; whoever says no pastes by hand
      const text = await navigator.clipboard.readText().catch(() => null);
      input.focus();
      const whole = text === null ? null : wholeCode(shapeOf(root), text);
      if (whole) insert(root, input, whole);
      else setFieldError(input.id, (text === null ? root.dataset.pasteFailed : root.dataset.pasteEmpty) ?? '');
    });
  }
  const other = root.querySelector<HTMLButtonElement>('[data-code-switch]');
  if (other) {
    on(other, 'click', () => {
      switchTo(root, input, shapeOf(root) === 'app' ? 'recovery' : 'app');
      root.dispatchEvent(new CustomEvent('realm:code-shape', { bubbles: true }));
      input.focus();
    });
  }
  // Browsers bring back what was typed before the page was left
  settle(root, input);
  return () => over.abort();
}

/** Asks for another kind of code in the field whose input has this id */
export function setCodeShape(id: string, shape: CodeShape): void {
  const root = rootOf(id);
  const input = root && inputOf(root);
  if (root && input) switchTo(root, input, shape);
}

/** What stands in the field: kind and code without the dash */
export function readCodeField(id: string): { shape: CodeShape; code: string } {
  const root = rootOf(id);
  const shape = root ? shapeOf(root) : 'app';
  return { shape, code: cleanCode(shape, (root && inputOf(root)?.value) ?? '') };
}

/** Marks the code as wrong until it is changed, with the reason below unless the page says it elsewhere */
export function refuseCode(id: string, message = ''): void {
  setFieldError(id, message);
}
