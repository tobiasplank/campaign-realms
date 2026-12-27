import { getSchema } from '@tiptap/core';
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { ensureHeadingIds, parsePlanDoc } from '../../../src/lib/planning/doc';
import { LIVE_FIELD, planExtensions, seedDoc } from '../../../src/lib/planning/liveText';
import { markdownToDoc } from '../../../src/lib/textImport/markdown';
import { countBlocks } from '../tools/planning';

it('recognizes an addition that went through an open editor', () => {
  const added = ensureHeadingIds(parsePlanDoc(markdownToDoc('## Mill\n\nSome **bold** text and a [link](https://example.org).\n\n- one\n- two\n\n1. a\n2. b\n\n> Quote\n\n| a | b |\n|---|---|\n| 1 | 2 |'))!);
  const shared = new Y.Doc();
  seedDoc(shared, added);
  const edited = getSchema(planExtensions('', true)).nodeFromJSON(yXmlFragmentToProsemirrorJSON(shared.getXmlFragment(LIVE_FIELD))).toJSON() as unknown;
  // As the editor stores it: attributes without a value are left out
  const stored = parsePlanDoc(JSON.parse(JSON.stringify(edited, (_key, value: unknown) => (value === null ? undefined : value))))!;
  expect(countBlocks(stored, added.content)).toBe(1);
  expect(countBlocks({ ...stored, content: [...stored.content, ...added.content] }, added.content)).toBe(2);
  expect(countBlocks({ ...stored, content: stored.content.slice(1) }, added.content)).toBe(0);
});
