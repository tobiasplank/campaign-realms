/**
 * Text typed on this page and not saved (plan
 * 20261221_plan_next_stage/01_versioning.md, section 6), for "Copy text" in
 * the bar for outdated pages. Kept in memory only: a stored draft would put
 * decrypted campaign text on the device in plain form.
 *
 * Fields that left the page count as saved (editors close after saving),
 * until `keepClosed` is called: an outdated page can't save, so text of a
 * dialog closed after that is still unsaved.
 */

/** The parts of a field this module needs, so tests run without a DOM */
export interface TextSource {
  /** Null when the field is gone */
  read(): string | null;
  label: string;
}

interface Typed {
  source: TextSource;
  text: string;
}

export class UnsavedText {
  private readonly fields = new Map<object, Typed>();
  private keeping = false;

  /** A field changed through typing; the newest one goes last */
  typed(key: object, source: TextSource): void {
    this.fields.set(key, { source, text: source.read() ?? '' });
  }

  /** Another field took the place of `before` with its text, as an editor does for the plain field it was loaded behind; without typed text nothing happens */
  replaced(before: object, now: object, source: TextSource): void {
    const field = this.fields.get(before);
    if (!field) return;
    this.fields.delete(before);
    this.fields.set(now, { source, text: source.read() ?? field.text });
  }

  /** From now on the text of fields that leave the page stays */
  keepClosed(): void {
    this.refresh();
    this.keeping = true;
  }

  /** Every text, with the name of its field in front when there are several; empty when nothing was typed */
  collect(): string {
    this.refresh();
    const texts = [...this.fields.values()].map(({ source, text }) => ({ label: source.label.trim(), text: text.trim() })).filter(({ text }) => text);
    return texts.map(({ label, text }) => (texts.length > 1 && label ? `${label}:\n${text}` : text)).join('\n\n');
  }

  private refresh(): void {
    for (const [key, field] of this.fields) {
      const text = field.source.read();
      if (text !== null) field.text = text;
      else if (!this.keeping) this.fields.delete(key);
    }
  }
}

const TEXT_INPUTS = ['text', 'url', 'email'];

/** Fields that hold text worth keeping: no passwords, searches, numbers or read-only fields */
function textField(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  if (target.isContentEditable) return target;
  if (target instanceof HTMLTextAreaElement) return target;
  if (!(target instanceof HTMLInputElement) || !TEXT_INPUTS.includes(target.type)) return null;
  const search = target.getAttribute('role') === 'searchbox' || target.getAttribute('role') === 'combobox' || target.closest('[role="search"]');
  const numeric = target.inputMode === 'numeric' || target.inputMode === 'decimal';
  return search || numeric || target.autocomplete === 'one-time-code' ? null : target;
}

function labelOf(field: HTMLElement): string {
  const own = field.getAttribute('aria-label');
  if (own) return own;
  const id = field.getAttribute('aria-labelledby')?.split(' ')[0];
  const label = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.labels?.[0] : null;
  const text = (id ? document.getElementById(id) : null)?.textContent ?? label?.textContent ?? '';
  // Required fields carry a star behind their name
  return text.replace(/\s*\*\s*$/, '').trim();
}

const sourceOf = (field: HTMLElement): TextSource => ({
  read: () => {
    if (!field.isConnected) return null;
    return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : field.innerText;
  },
  label: labelOf(field),
});

/** What the page watches (OutdatedBar.astro, on every page) */
let watched: UnsavedText | null = null;

/** Text typed into `before` stands in `now` from here on and is still unsaved (MentionField.tsx) */
export const fieldReplaced = (before: HTMLElement, now: HTMLElement): void => watched?.replaced(before, now, sourceOf(now));

/**
 * Loads the page again. With typed text on it the browser asks first, and
 * whoever stays can copy it.
 */
export function reloadPage(): void {
  if (watched && watched.collect() !== '') window.addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
  window.location.reload();
}

/** Watches the page's text fields; `onType` runs after every change */
export function watchUnsavedText(onType: () => void): UnsavedText {
  const unsaved = new UnsavedText();
  watched = unsaved;
  document.addEventListener(
    'input',
    (event) => {
      const field = textField(event.target);
      if (!field) return;
      unsaved.typed(field, sourceOf(field));
      onType();
    },
    { capture: true },
  );
  return unsaved;
}
