import { describe, expect, it } from 'vitest';
import { certainSuggestion, suggestItems, SUGGESTIONS_MAX, type SuggestCandidate } from '../suggest';

const item = (ref: string, names: string[], text = '', unused = false): SuggestCandidate => ({ ref, names, texts: text ? [text] : [], unused });
const filler = Array.from({ length: 60 }, (_, nr) => item(`filler${nr}`, [`Zz${nr}`], 'Something ordinary made of wood.'));
const CANDIDATES = [
  item('healing', ['Potion of Healing', 'Heiltrank'], 'A red liquid that glimmers when shaken.'),
  item('greater', ['Potion of Greater Healing', 'Trank der Mächtigen Heilung']),
  item('torch', ['Torch', 'Fackel'], 'Burns for an hour and glows brightly.'),
  item('dagger', ['Dagger', 'Dolch']),
  item('own', ['Kirschlikör der Zwerge'], '', true),
  ...filler,
];
const refs = (list: ReturnType<typeof suggestItems>) => list.map(({ ref }) => ref);

describe('suggestItems', () => {
  it('finds an item in both languages, whatever the case and accents', () => {
    expect(suggestItems({ name: 'HEILTRANK' }, CANDIDATES)[0]).toEqual({ ref: 'healing', reason: { kind: 'same' } });
    expect(suggestItems({ name: 'potion of healing' }, CANDIDATES)[0]).toEqual({ ref: 'healing', reason: { kind: 'same' } });
  });

  it('ranks a similar name before a shared word, and says which word', () => {
    const list = suggestItems({ name: 'Roter Heiltrank' }, CANDIDATES);
    expect(list.slice(0, 2)).toEqual([
      { ref: 'healing', reason: { kind: 'similar' } },
      { ref: 'greater', reason: { kind: 'matches', word: 'trank' } },
    ]);
  });

  it('puts what the item became before on top', () => {
    expect(suggestItems({ name: 'Heiltrank' }, CANDIDATES, ['dagger'])[0]).toEqual({ ref: 'dagger', reason: { kind: 'before' } });
  });

  it('reads the description, but not words many items share', () => {
    expect(suggestItems({ name: 'Stick', text: 'It glows a little, ordinary otherwise.' }, CANDIDATES).filter(({ reason }) => reason.kind !== 'unused')).toEqual([{ ref: 'torch', reason: { kind: 'matches', word: 'glows' } }]);
  });

  it('offers own items nobody carries last, and nothing when nothing fits', () => {
    expect(refs(suggestItems({ name: 'Xy' }, CANDIDATES))).toEqual(['own']);
    expect(suggestItems({ name: 'Xy' }, filler)).toEqual([]);
    const many = Array.from({ length: 9 }, (_, nr) => item(`k${nr}`, [`Key ${nr} rusty`]));
    expect(suggestItems({ name: 'Rusty thing' }, many)).toHaveLength(SUGGESTIONS_MAX);
  });
});

describe('equally good matches', () => {
  const potion = (ref: string, name: string, rarity: number, cost?: number): SuggestCandidate => ({ ref, names: [name], texts: [], unused: false, rarity, ...(cost !== undefined && { cost }) });
  const potions = [potion('love', 'Liebestrank', 2, 20000), potion('priceless', 'Trank des Nebels', 1), potion('climbing', 'Trank des Kletterns', 1, 5000), potion('healing', 'Heiltrank', 1, 5000), potion('water', 'Wassertrank', 0, 100), potion('flying', 'Trank des Fliegens', 4, 1)];

  it('come ordinary and cheap first, without a price last', () => {
    expect(refs(suggestItems({ name: 'Roter Trank' }, potions))).toEqual(['water', 'healing', 'climbing', 'priceless', 'love']);
  });

  it('never beat a better match', () => {
    expect(refs(suggestItems({ name: 'Liebestrank' }, potions))[0]).toBe('love');
  });

  it('are never chosen in advance; exactly one item of the same name is', () => {
    expect(certainSuggestion(suggestItems({ name: 'Roter Trank' }, potions))).toBeNull();
    expect(certainSuggestion(suggestItems({ name: 'Roter Heiltrank' }, potions))).toBeNull();
    expect(certainSuggestion(suggestItems({ name: 'heiltrank' }, potions))).toBe('healing');
    expect(certainSuggestion(suggestItems({ name: 'Heiltrank' }, [...potions, potion('own', 'Heiltrank', 0)]))).toBeNull();
    expect(certainSuggestion(suggestItems({ name: 'Heiltrank' }, potions, ['love']))).toBeNull();
    expect(certainSuggestion([])).toBeNull();
  });
});

describe('shared parts of names', () => {
  const potion = (ref: string, de: string) => ({ ref, names: [de], texts: [], unused: false });
  const potions = [potion('clairvoyance', 'Trank des Hellsehens'), potion('climbing', 'Trank des Kletterns'), potion('greater', 'Trank der Großen Heilung'), potion('sling', 'Schleuder')];

  it('ranks rare parts before frequent ones and names them as they are spelled', () => {
    expect(suggestItems({ name: 'Roter Heiltrank' }, potions).map(({ ref, reason }) => [ref, 'word' in reason && reason.word])).toEqual([
      ['greater', 'Heil'],
      ['climbing', 'trank'],
      ['clairvoyance', 'trank'],
    ]);
  });

  it('takes no beginning without a vowel', () => {
    expect(suggestItems({ name: 'Rostiger Schlüssel' }, potions)).toEqual([]);
  });

  it('leaves words out that any item could have', () => {
    expect(suggestItems({ name: 'Alter Brief' }, [potion('case', 'Behälter, Karten')])).toEqual([]);
  });
});
