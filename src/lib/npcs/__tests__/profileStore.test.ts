import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import { CharacterApiError, type SectionHandle } from '../../characters/client';
import type { Identity } from '../../crypto/identity';
import type { CharacterCardSection, CharacterStorySection } from '../../rules/srd521/parse';
import type { NpcRecord } from '../wire';

const store = vi.hoisted(() => ({ revision: 1, value: null as unknown, saves: 0 }));
vi.mock('../client', () => ({
  fetchNpcs: async () => ({ records: [{ id: 'npc' }] }),
  openNpcSection: async () => ({ ok: true, value: store.value, handle: { revision: store.revision } }),
}));
vi.mock('../saving', () => ({
  saveNpcSection: async (_campaign: string, _npc: string, _section: string, value: unknown, handle: SectionHandle) => {
    store.saves += 1;
    if (handle.revision !== store.revision) throw new CharacterApiError(409, 'conflict');
    store.revision += 1;
    store.value = value;
    return { ...handle, revision: store.revision };
  },
}));

const { changeNpcCard, NpcProfileChanged, renamed, saveNpcStoryField, typedOver } = await import('../profileStore');

const record = { id: 'npc', campaignId: 'campaign' } as NpcRecord;
const [keys, identity] = [{} as CampaignKeys, {} as Identity];
const handle = (revision: number) => ({ key: new Uint8Array(32), keyVersion: 1, revision });
const story = (fields: Partial<CharacterStorySection['fields']> = {}): CharacterStorySection => ({
  version: 1,
  fields: { appearance: '', personality: '', ideals: '', bonds: '', flaws: '', backstory: '', secrets: '', ...fields },
});
const card: CharacterCardSection = { version: 1, name: 'Garrick', portrait: null, classLabel: 'Wirt', speciesLabel: '', level: 1 };

beforeEach(() => {
  store.revision = 1;
  store.saves = 0;
});

describe('saveNpcStoryField', () => {
  it('goes onto the story another DM role stored meanwhile', async () => {
    store.value = story({ flaws: 'Wettet gern.' });
    store.revision = 5;
    const saved = await saveNpcStoryField(record, { value: story(), handle: handle(1) }, 'ideals', { shown: '', text: ' Ein Wort gilt. ' }, keys, identity);
    expect(saved.value.fields).toMatchObject({ ideals: 'Ein Wort gilt.', flaws: 'Wettet gern.' });
    expect(saved.handle.revision).toBe(6);
  });

  it('writes nothing over the same field changed by somebody else', async () => {
    store.value = story({ ideals: 'Gold zuerst.' });
    store.revision = 2;
    await expect(saveNpcStoryField(record, { value: story(), handle: handle(1) }, 'ideals', { shown: '', text: 'Ein Wort gilt.' }, keys, identity)).rejects.toBeInstanceOf(NpcProfileChanged);
    expect(store.value).toEqual(story({ ideals: 'Gold zuerst.' }));
  });

  it('saves nothing when nothing changed', async () => {
    const opened = { value: story({ ideals: 'Ein Wort gilt.' }), handle: handle(1) };
    expect(await saveNpcStoryField(record, opened, 'ideals', { shown: 'Ein Wort gilt.', text: 'Ein Wort gilt. ' }, keys, identity)).toBe(opened);
    expect(store.saves).toBe(0);
  });
});

describe('changeNpcCard', () => {
  it('keeps a picture another DM role uploaded while the name was typed', async () => {
    store.value = { ...card, art: 'species-human-2' };
    store.revision = 2;
    const saved = await changeNpcCard(record, { value: card, handle: handle(1) }, (stored) => renamed(stored, { name: 'Garrick', role: 'Wirt' }, { name: 'Garrick Rotmantel', role: 'Wirt' }), keys, identity);
    expect(saved.value).toEqual({ ...card, name: 'Garrick Rotmantel', art: 'species-human-2' });
  });

  it('takes the name of one DM role and the role of another', async () => {
    store.value = { ...card, classLabel: 'Hehler' };
    store.revision = 2;
    const saved = await changeNpcCard(record, { value: card, handle: handle(1) }, (stored) => renamed(stored, { name: 'Garrick', role: 'Wirt' }, { name: 'Garrick Rotmantel', role: 'Wirt' }), keys, identity);
    expect(saved.value).toEqual({ ...card, name: 'Garrick Rotmantel', classLabel: 'Hehler' });
  });

  it('gives up when it is overtaken again and again', async () => {
    store.value = card;
    const late = { value: card, handle: handle(9) };
    const change = (stored: CharacterCardSection) => {
      store.revision += 1;
      return { ...stored, name: 'Neu' };
    };
    await expect(changeNpcCard(record, late, change, keys, identity)).rejects.toMatchObject({ status: 409 });
    expect(store.saves).toBe(3);
  });
});

it('typedOver takes a text both typed alike', () => {
  expect(typedOver('Neu', 'Alt', 'Neu ')).toBe('Neu');
  expect(typedOver('Alt', 'Alt', 'Neu')).toBe('Neu');
  expect(typedOver('Anders', 'Alt', 'Alt ')).toBe('Anders');
  expect(() => typedOver('Anders', 'Alt', 'Neu')).toThrow(NpcProfileChanged);
});
