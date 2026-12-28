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

  it('knows which text is all the own', () => {
    const unsaved = new UnsavedText();
    const note = field('A note on the ambush', 'Ask about the tower.');
    const plan = field('Plan', 'The mayor is the traitor. We');
    const chat = field('Chat', 'Hello');
    unsaved.typed(note, note.source, true);
    unsaved.typed(plan, plan.source, false);
    // Emptied once and written again: what stood there first still came from the page
    unsaved.typed(plan, plan.source, true);
    unsaved.typed(chat, chat.source, true);
    expect(unsaved.collect(true)).toBe('Ask about the tower.\n\nHello');
    const editor = field('A note on the ambush', 'Ask about the tower.');
    unsaved.replaced(note, editor, editor.source);
    expect(unsaved.collect(true)).toBe('Hello\n\nAsk about the tower.');
  });

  it('leaves out a text others wrote in as well', () => {
    const unsaved = new UnsavedText();
    let others = false;
    const plan = field('Plan', 'Mine.');
    unsaved.typed(plan, { ...plan.source, shared: () => others }, true);
    expect(unsaved.collect(true)).toBe('Mine.');
    others = true;
    plan.state.value = 'Mine. A secret of another one.';
    expect(unsaved.collect(true)).toBe('');
    // For the member's own copy while nothing was taken away it stays
    expect(unsaved.collect()).toBe('Mine. A secret of another one.');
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
