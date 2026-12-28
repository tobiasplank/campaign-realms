import { describe, expect, it } from 'vitest';
import { FOG_BODY_BYTES, FOG_GROUPS_MAX, parseLiftFog, MAPS_AT_ONCE, parseMapIds, parseSealedFogs, parseViewIds, VIEWS_AT_ONCE, type SealedFog } from '../wire';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const base64 = (length: number) => Buffer.alloc(length, 7).toString('base64');
const path = (value: number) => `${id(1)}/${id(value)}.bin`;
const FOG: SealedFog = { view: id(1), group: `p:${id(2)}`, revision: 1, iv: base64(12), ciphertext: base64(1024), seen: null };
const SEEN = { iv: base64(12), ciphertext: base64(4096), files: [path(1), path(2)] };

describe('fog on its way to the server', () => {
  it('reads a first version, later ones and what players get', () => {
    const groups: SealedFog[] = [FOG, { ...FOG, view: id(3), group: `c:${id(4)}`, seen: SEEN }, { ...FOG, view: id(5), group: null, revision: 7, seen: { files: [] } }];
    expect(parseSealedFogs(groups)).toEqual(groups);
  });

  it.each<[string, unknown]>([
    ['nothing', []],
    ['a view twice', [FOG, FOG]],
    ['no group at first', [{ ...FOG, group: null }]],
    ['a new group later', [{ ...FOG, revision: 2 }]],
    ['another kind of group', [{ ...FOG, group: `x:${id(2)}` }]],
    ['no version', [{ ...FOG, revision: 0 }]],
    ['an odd size', [{ ...FOG, ciphertext: base64(1000) }]],
    ['no word about players', [{ ...FOG, seen: undefined }]],
    ['a view without pictures', [{ ...FOG, seen: { ...SEEN, files: [] } }]],
    ['pictures without a view', [{ ...FOG, seen: { files: [path(1)] } }]],
    ['a picture twice', [{ ...FOG, seen: { ...SEEN, files: [path(1), path(1)] } }]],
    ['a path elsewhere', [{ ...FOG, seen: { ...SEEN, files: ['../x.bin'] } }]],
    ['more than there is', [{ ...FOG, map: id(9) }]],
    ['too many groups', Array.from({ length: FOG_GROUPS_MAX + 1 }, (_, index) => ({ ...FOG, view: id(index) }))],
  ])('refuses %s', (_name, value) => expect(parseSealedFogs(value)).toBeNull());

  it('has room for every group at its largest', () => {
    const files = Array.from({ length: 200 }, (_, index) => path(index));
    const groups = Array.from({ length: FOG_GROUPS_MAX }, (_, index) => ({ ...FOG, view: id(index), ciphertext: base64(65536), seen: { ...SEEN, ciphertext: base64(65536), files } }));
    expect(parseSealedFogs(groups)).toHaveLength(FOG_GROUPS_MAX);
    expect(JSON.stringify({ mapId: id(1), groups }).length).toBeLessThan(FOG_BODY_BYTES);
  });

  it('lifts fog only with a new version of a map', () => {
    const content = { kind: 'map', visibility: 'party', envelope: { v: 1, iv: base64(12), ct: base64(1024), sig: base64(3374), keyVersion: 2, revision: 3 }, grants: [] };
    const lift = { action: 'lift', mapId: id(1), content };
    expect(parseLiftFog(lift)).toEqual({ mapId: id(1), content });
    expect(parseLiftFog({ ...lift, dropMoves: false })).toEqual({ mapId: id(1), content, dropMoves: false });
    expect(parseLiftFog({ ...lift, dropMoves: 1 })).toBeNull();
    for (const wrong of [{ ...lift, action: 'drop' }, { ...lift, content: { ...content, kind: 'note' } }, { ...lift, content: { ...content, envelope: { ...content.envelope, revision: 1, keyVersion: 1 } } }, { ...lift, more: 1 }]) expect(parseLiftFog(wrong)).toBeNull();
  });

  it('reads ids of the address', () => {
    expect(parseViewIds(`${id(1)},${id(2)}`)).toEqual([id(1), id(2)]);
    for (const [parse, max] of [[parseViewIds, VIEWS_AT_ONCE], [parseMapIds, MAPS_AT_ONCE]] as const) {
      const many = Array.from({ length: max + 1 }, (_, index) => id(index));
      expect(parse(many.slice(1).join(','))).toEqual(many.slice(1));
      for (const wrong of ['', 'x', `${id(1)},`, many.join(',')]) expect(parse(wrong)).toBeNull();
    }
  });
});
