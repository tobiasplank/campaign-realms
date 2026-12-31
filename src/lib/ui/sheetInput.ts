/**
 * What somebody entered in a sheet and has not saved yet, so that swiping it
 * away (sheetSwipe.ts) asks first. Every field is remembered as it was just
 * before it is first touched, whatever it is built from, so no dialog has to
 * say anything about its form. What was typed in a field that then went
 * away (its row was folded, a step is over) still counts in a dialog; choices
 * that went away don't, they mostly led to what is there now.
 *
 * What no field shows the window says itself: `data-unsaved` on the sheet
 * (`unsaved` of Dialog.tsx) or on any part of it. "true" asks; "false" says
 * that fields which went away have been stored, those in sight still count.
 * Where a control has no field of its own, `data-choice` holds its value; it
 * may be drawn or moved by keys, which sends no `input`. Buttons that only
 * change what is shown stand in `data-switches-view` and count for nothing.
 * Dialogs that keep what was entered when they close carry `data-keeps-input`
 * (`keepsInput` of Dialog.tsx).
 */
import { openModal } from './modal';

const TYPED = 'input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="search"], [type="file"], [type="hidden"], [type="range"]), textarea, [contenteditable="true"]';
const CHOSEN = 'select, input[type="checkbox"], input[type="radio"], input[type="range"], button[role="combobox"], [role="radio"], [role="checkbox"], [aria-pressed], [role="group"] > output, [data-choice]';
/** Choices count where something is submitted: beside a field, or with a main action. What only filters or switches a view has neither. */
const SUBMITS = '.realm-btn--primary, [type="submit"]';
/** What only changes the view is no choice */
const VIEW = '[data-switches-view]';
/** A window over this one watches its own fields */
const LAYER = 'dialog, [popover]';

/** The parts of an element this needs, so tests run without a DOM */
type Field = Pick<Element, 'matches' | 'getAttribute' | 'closest' | 'textContent' | 'isConnected'> & { value?: unknown; checked?: unknown };

export function stateOf(field: Field): string {
  if (field.matches('[data-choice]')) return field.getAttribute('data-choice') ?? '';
  if (field.matches('input[type="checkbox"], input[type="radio"]')) return String(field.checked);
  if (typeof field.value === 'string' && !field.matches('button')) return field.value;
  return field.getAttribute('aria-checked') ?? field.getAttribute('aria-pressed') ?? field.textContent ?? '';
}

export interface SheetGuard {
  /** Something was entered that closing would lose */
  isChanged: () => boolean;
  /** Something is typed here: pulling in the middle then is a try to scroll */
  isForm: () => boolean;
  /** Asks whether what was entered may go, and closes the sheet then */
  ask: () => void;
  stop: () => void;
}

/** The page's one question before entered things are lost (DiscardQuestion.astro); without it nothing is lost, the sheet stays */
function askDiscard(discard: () => void): void {
  const question = document.querySelector<HTMLDialogElement>('dialog[data-discard-question]');
  if (!question || question.open) return;
  question.onclick = (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target !== question && !target?.closest('[data-keep], [data-discard]')) return;
    question.close();
    if (target?.closest('[data-discard]')) discard();
  };
  openModal(question);
}

/** `choices`: also what is chosen counts; in panels beside a page every choice takes effect at once */
export function sheetInput(sheet: HTMLElement, choices: boolean, close: () => void): SheetGuard {
  /** Fields as they were before anybody touched them */
  const before = new Map<Field, string>();
  let used = false;
  const isOwn = (field: Field) => field.closest(LAYER) === sheet.closest(LAYER);
  const look = () => {
    for (const field of sheet.querySelectorAll(choices ? `${TYPED}, ${CHOSEN}` : TYPED)) if (!before.has(field) && isOwn(field) && !field.closest(VIEW)) before.set(field, stateOf(field));
  };
  const says = (unsaved: boolean) => sheet.matches(`[data-unsaved="${unsaved}"]`) || [...sheet.querySelectorAll(`[data-unsaved="${unsaved}"]`)].some(isOwn);
  const use = () => {
    used = true;
  };
  /** Drawing in a control without a field, or a key in it */
  const handle = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('[data-choice]')) used = true;
  };
  /** Its contents are gone; a dialog that stays in the page keeps them */
  const forget = (event: Event) => {
    if (event.target !== sheet) return;
    before.clear();
    used = false;
  };
  for (const type of ['pointerdown', 'keydown', 'beforeinput', 'focusin']) sheet.addEventListener(type, look, true);
  for (const type of ['input', 'change', 'click']) sheet.addEventListener(type, use, true);
  for (const type of ['pointermove', 'keydown']) sheet.addEventListener(type, handle, true);
  sheet.addEventListener('close', forget);
  return {
    isChanged: () => {
      if (sheet.matches('[data-keeps-input]')) return false;
      if (says(true)) return true;
      if (!used) return false;
      // In panels beside a page a field goes away when what it held was stored
      const remembers = choices && !says(false);
      const changed = [...before].filter(([field, state]) => (field.isConnected || (remembers && field.matches(TYPED))) && stateOf(field) !== state).map(([field]) => field);
      return changed.some((field) => field.matches(TYPED)) || (changed.length > 0 && sheet.querySelector(`${TYPED}, ${SUBMITS}`) !== null);
    },
    isForm: () => sheet.querySelector(TYPED) !== null,
    ask: () => askDiscard(close),
    stop: () => {
      for (const type of ['pointerdown', 'keydown', 'beforeinput', 'focusin']) sheet.removeEventListener(type, look, true);
      for (const type of ['input', 'change', 'click']) sheet.removeEventListener(type, use, true);
      for (const type of ['pointermove', 'keydown']) sheet.removeEventListener(type, handle, true);
      sheet.removeEventListener('close', forget);
    },
  };
}
