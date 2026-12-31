/**
 * Puts the app's select field in front of the native select of a page without
 * React (SelectField.astro). The select stays in its form and keeps the value;
 * a choice reaches the page as its `change` event.
 */
import { selectList } from './selectList';

function dress(box: HTMLElement): void {
  const select = box.querySelector('select');
  if (!select) return;
  const label = select.labels[0];
  const button = document.createElement('button');
  button.type = 'button';
  button.id = `${select.id}-field`;
  button.className = select.className;
  button.role = 'combobox';
  button.ariaHasPopup = 'listbox';
  button.ariaExpanded = 'false';
  button.setAttribute('aria-controls', `${button.id}-list`);
  if (label) {
    label.htmlFor = button.id;
    button.setAttribute('aria-labelledby', label.id);
  }
  const text = document.createElement('span');
  button.append(text);
  const show = () => {
    text.textContent = select.selectedOptions[0]?.label ?? '';
  };
  show();
  select.hidden = true;
  select.after(button);
  selectList(
    button,
    () => ({
      label: label?.textContent ?? '',
      options: [...select.options].map((option) => ({ value: option.value, label: option.label })),
      value: select.value,
      words: { search: box.dataset.search ?? '', none: box.dataset.none ?? '', close: box.dataset.close ?? '' },
    }),
    (value) => {
      select.value = value;
      show();
      select.dispatchEvent(new Event('change', { bubbles: true }));
    },
  );
}

export function dressSelects(): void {
  for (const box of document.querySelectorAll<HTMLElement>('[data-select-field]')) dress(box);
}
