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

let installed = false;

/** Installs one delegated click listener for all choice groups on the page. */
export function installChoiceGroups(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('click', onClick);
}
