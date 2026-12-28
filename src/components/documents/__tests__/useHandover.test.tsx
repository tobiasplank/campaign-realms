/** While the list of characters is missing, nobody could tell whom a paper goes to: it can be read, but not passed on */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import type { OpenDocument } from '../../../lib/documents';
import type { DocumentsState } from '../useDocuments';
import GiveDialog from '../GiveDialog';
import PassDialog, { type PassTarget } from '../PassDialog';
import { useHandover, type PaperActions } from '../useHandover';

const MISSING = 'The players could not be loaded.';
const paper = {
  id: 'd',
  payload: { kind: 'letter', textId: 't' },
  record: { creatorId: 'dm', visibility: 'selected', grants: [{ recipientKind: 'user', recipientId: 'mira' }] },
  inside: { state: 'open', row: { payload: { title: 'The old gate' } } },
  seal: null,
  place: null,
  step: null,
  sealedKey: null,
} as unknown as OpenDocument;
const people = {
  characters: [{ characterId: 'a', ownerId: 'mira' }, { characterId: 'b', ownerId: 'tam' }],
  memberships: [{ partyId: 'p', characterId: 'a', status: 'active' }, { partyId: 'p', characterId: 'b', status: 'active' }],
  publicKeys: ['mira', 'tam'].map((userId) => ({ userId, publicKeys: {} })),
};

function actions(state: Partial<DocumentsState>): PaperActions {
  let found: PaperActions = { menu: [] };
  const all = { documents: [paper], names: { parties: new Map([['p', 'Lanterns']]), characters: new Map([['a', 'Mira'], ['b', 'Tam']]) }, ownCharacterIds: ['a'], recipients: people, playersMissing: null, personName: () => '', busy: false, ...state } as unknown as DocumentsState;
  function Probe() {
    found = useHandover({ state: all, dictionary: en, lang: 'en', isDm: false, userId: 'mira', graph: null, onGone: () => undefined }).actionsOf(paper);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return found;
}

describe('passing a paper on', () => {
  it('gives, shares and burns with the list', () => {
    const { main, share, ending, hint } = actions({});
    expect([main?.label, share !== undefined, ending?.id, hint]).toEqual([en.documents.pass.give, true, 'burn', undefined]);
  });

  it('does none of it without the list, and says why', () => {
    expect(actions({ ownCharacterIds: [], names: { parties: new Map([['p', 'Lanterns']]), characters: new Map() }, playersMissing: MISSING })).toEqual({ menu: [], hint: MISSING });
  });

  it('offers nobody whose name can’t be read', () => {
    const characters: PassTarget[] = [{ key: 'c:b', name: 'Unknown', blocked: en.documents.passDialog.unnamed }];
    const html = renderToStaticMarkup(<PassDialog name="x" carrier={null} sealed={false} characters={characters} npcs={[]} dictionary={en} busy={false} onPass={() => undefined} onClose={() => undefined} />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*class="realm-docs-receiver/);
    expect(html).toContain(en.documents.passDialog.unnamed.replace("'", '&#x27;'));
  });

  it('lets a DM choose nobody without the list, not even a party', () => {
    const give = (missing: string | null) =>
      renderToStaticMarkup(<GiveDialog document={paper} dictionary={en} parties={[{ id: 'p', name: 'Lanterns' }]} characters={[]} reachable={() => true} holders="" sendersFor={() => []} busy={false} missing={missing} onGive={() => undefined} onClose={() => undefined} />);
    expect(give(null)).toContain('Lanterns');
    expect(give(MISSING)).toContain(MISSING);
    expect(give(MISSING)).not.toContain('Lanterns');
  });
});
