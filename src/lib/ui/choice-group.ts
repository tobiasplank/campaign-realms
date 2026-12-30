/**
 * Client behavior for single-choice groups (SegmentedControl, OptionCard).
 *
 * Markup contract:
 *   <div data-choice-group="theme" role="radiogroup">
 *     <button data-choice-value="deep-forest" role="radio" aria-checked="true">…</button>
 *   </div>
 *
 * Clicking an option marks it checked and dispatches a bubbling
 * "choice-change" event with { group, value } on the group element.
 * Styling reacts to aria-checked, so no class toggling is needed.
 */
export interface ChoiceChangeDetail {
  group: string;
  value: string;
}

export function setChoice(groupEl: Element, value: string): void {
  groupEl.querySelectorAll<HTMLElement>('[data-choice-value]').forEach((option) => {
    option.setAttribute('aria-checked', String(option.dataset.choiceValue === value));
  });
}

function onClick(event: Event): void {
  const option = (event.target as Element | null)?.closest<HTMLElement>('[data-choice-value]');
  const group = option?.closest<HTMLElement>('[data-choice-group]');
  if (!option || !group || option.hasAttribute('disabled')) return;

  const value = option.dataset.choiceValue ?? '';
  setChoice(group, value);
  group.dispatchEvent(
    new CustomEvent<ChoiceChangeDetail>('choice-change', {
      bubbles: true,
      detail: { group: group.dataset.choiceGroup ?? '', value },
    })
  );
}

const FORWARD = ['ArrowRight', 'ArrowDown'];
const BACK = ['ArrowLeft', 'ArrowUp'];

/**
 * Arrow keys in a single choice, for `onKeyDown` of its options: they go to the
 * next option that can be chosen, choose it and start over at the end.
 */
export function chooseByArrow(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'preventDefault'> & { target: EventTarget | null }): void {
  const step = FORWARD.includes(event.key) ? 1 : BACK.includes(event.key) ? -1 : 0;
  if (step === 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !(event.target instanceof HTMLElement) || event.target.getAttribute('role') !== 'radio') return;
  const group = event.target.closest('[role="radiogroup"]');
  const options = [...(group?.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)') ?? [])].filter((option) => option.closest('[role="radiogroup"]') === group);
  const next = options[(options.indexOf(event.target) + step + options.length) % options.length];
  if (!next || next === event.target) return;
  event.preventDefault();
  next.focus();
  next.click();
}

let installed = false;

/** Installs the delegated listeners for all choice groups on the page. */
export function installChoiceGroups(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-choice-group]')) chooseByArrow(event);
  });
}
