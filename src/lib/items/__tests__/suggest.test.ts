import { describe, expect, it } from 'vitest';
import { suggestItems, SUGGESTIONS_MAX, type SuggestCandidate } from '../suggest';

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

describe('shared parts of names', () => {
  const potion = (ref: string, de: string) => ({ ref, names: [de], texts: [], unused: false });
  const potions = [potion('clairvoyance', 'Trank des Hellsehens'), potion('climbing', 'Trank des Kletterns'), potion('greater', 'Trank der Großen Heilung'), potion('sling', 'Schleuder')];

  it('ranks rare parts before frequent ones and names them as they are spelled', () => {
    expect(suggestItems({ name: 'Roter Heiltrank' }, potions).map(({ ref, reason }) => [ref, 'word' in reason && reason.word])).toEqual([
      ['greater', 'Heil'],
      ['clairvoyance', 'trank'],
      ['climbing', 'trank'],
    ]);
  });

  it('takes no beginning without a vowel', () => {
    expect(suggestItems({ name: 'Rostiger Schlüssel' }, potions)).toEqual([]);
  });

  it('leaves words out that any item could have', () => {
    expect(suggestItems({ name: 'Alter Brief' }, [potion('case', 'Behälter, Karten')])).toEqual([]);
  });
});
