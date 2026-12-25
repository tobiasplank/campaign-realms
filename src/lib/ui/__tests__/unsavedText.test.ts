/** Text an outdated page offers to copy (plan 01, section 6) */
import { describe, expect, it } from 'vitest';
import { UnsavedText } from '../unsavedText';

/** A field on the page; `value = null` means it is gone */
const field = (label: string, value: string | null) => {
  const state = { value };
  return { state, source: { label, read: () => state.value } };
};

describe('unsaved text', () => {
  it('is empty until something is typed and again when the text is deleted', () => {
    const unsaved = new UnsavedText();
    expect(unsaved.collect()).toBe('');
    const text = field('Text', 'We reached the tower.');
    unsaved.typed(text, text.source);
    expect(unsaved.collect()).toBe('We reached the tower.');
    text.state.value = '  ';
    expect(unsaved.collect()).toBe('');
  });

  it('names the fields when there are several and reads their newest text', () => {
    const unsaved = new UnsavedText();
    const title = field('Title', 'Tower');
    const text = field('Text', 'We');
    unsaved.typed(title, title.source);
    unsaved.typed(text, text.source);
    text.state.value = 'We reached it.';
    expect(unsaved.collect()).toBe('Title:\nTower\n\nText:\nWe reached it.');
  });

  it('stays unsaved when an editor takes the place of the field, and only then', () => {
    const unsaved = new UnsavedText();
    const plain = field('Text', 'We reached');
    unsaved.typed(plain, plain.source);
    const editor = field('Text', 'We reached');
    plain.state.value = null;
    unsaved.replaced(plain, editor, editor.source);
    editor.state.value = 'We reached the tower.';
    expect(unsaved.collect()).toBe('We reached the tower.');
    const untouched = field('Other', 'Stored text');
    unsaved.replaced(field('Other', null), untouched, untouched.source);
    expect(unsaved.collect()).toBe('We reached the tower.');
  });

  it('takes a closed field for saved, but keeps it once the page is outdated', () => {
    const unsaved = new UnsavedText();
    const saved = field('Text', 'Saved');
    unsaved.typed(saved, saved.source);
    saved.state.value = null;
    unsaved.keepClosed();
    const dialog = field('Note', 'Typed in a dialog');
    unsaved.typed(dialog, dialog.source);
    dialog.state.value = null;
    expect(unsaved.collect()).toBe('Typed in a dialog');
  });
});
