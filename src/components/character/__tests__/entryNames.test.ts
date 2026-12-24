/** Names of rules content, also of content that is gone (entryNames.ts) */
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { createRulesContent, type ContentSource } from '../../../lib/rules/srd521/content';
import type { CharacterReferences } from '../../../lib/rules/srd521/references';
import { formatMessage } from '../../../lib/ui/format';
import { createEntryNames } from '../entryNames';

const CONTENT_ID = '01890000-0000-7000-8000-000000000001';
const gone = `campaign:${CONTENT_ID}@1`;
const none: ContentSource[] = [];

describe('names of rules content', () => {
  const choices = en.characterWizard.choices;

  it('names nothing without a reference', () => {
    expect(createEntryNames(en, 'en', createRulesContent(none)).entry('item', null)).toBe('');
  });

  it('falls back to the key of the SRD and never shows the id of campaign content', () => {
    const { entry } = createEntryNames(en, 'en', createRulesContent(none));
    expect(entry('item', 'srd:item:rope')).toBe('rope');
    expect(entry('item', gone)).toBe(choices.unavailableContent);
  });

  it('uses the name the sheet remembers', () => {
    const references: CharacterReferences = { lineage: { kind: 'item', contentId: CONTENT_ID, name: { en: 'Lantern of Dawn' } } };
    expect(createEntryNames(en, 'en', createRulesContent(none), references).entry('item', gone)).toBe(formatMessage(choices.unavailableNamed, { name: 'Lantern of Dawn' }));
  });
});
