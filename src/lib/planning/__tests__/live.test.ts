import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { appendBlocks, othersWrote, seedDoc } from '../liveText';
import type { PlanDoc } from '../doc';

describe('text of a planning entry edited together (R)', () => {
  it('merges two seeds of the same text instead of doubling it', () => {
    const initial: PlanDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start text.' }] }] } as PlanDoc;
    const a = new Y.Doc();
    const b = new Y.Doc();
    seedDoc(a, initial);
    seedDoc(b, initial);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(a.getXmlFragment('default').toString()).toBe(b.getXmlFragment('default').toString());
    expect(a.getXmlFragment('default').toString().match(/Start text\./g)).toHaveLength(1);
  });

  it('knows whether somebody else wrote in it, also when nothing of it is left', () => {
    const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
    seedDoc(mine, { type: 'doc', content: [{ type: 'paragraph' }] });
    mine.getText('t').insert(0, 'Mine');
    expect(othersWrote(mine)).toBe(false);
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
    expect(othersWrote(mine)).toBe(false);
    theirs.getText('t').insert(4, ' secret');
    theirs.getText('t').delete(4, 7);
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
    expect([mine.getText('t').toString(), othersWrote(mine)]).toEqual(['Mine', true]);
  });

  it('appends the assistant\'s blocks to a shared text, also while an editor types', () => {
    const initial: PlanDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start text.' }] }] } as PlanDoc;
    const editor = new Y.Doc();
    seedDoc(editor, initial);
    const assistant = new Y.Doc();
    Y.applyUpdate(assistant, Y.encodeStateAsUpdate(editor));
    // The editor types while the assistant's update is on its way
    editor.getXmlFragment('default').insert(1, [new Y.XmlElement('paragraph')]);
    const update = appendBlocks(assistant, [
      { type: 'heading', attrs: { level: 2, id: 'abcd1234' }, content: [{ type: 'text', text: 'Mill' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Hanna waits.' }] },
    ] as PlanDoc['content']);
    Y.applyUpdate(editor, update);
    const text = editor.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('Mill'));
    expect(text).toContain('Hanna waits.');
    expect(text).toContain('abcd1234');
    expect(editor.getXmlFragment('default').length).toBe(4);
  });
});
