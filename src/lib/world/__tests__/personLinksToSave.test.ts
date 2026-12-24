/** Saving a person of the register never deletes links the form didn't know (secret.ts) */
import { describe, expect, it } from 'vitest';
import { NO_PERSON_LINKS, personLinksToSave, type PersonLinkValue } from '../secret';

const stored: PersonLinkValue = { npcId: null, statBlock: { source: 'srd', ref: 'wolf' } };
const picked: PersonLinkValue = { npcId: null, statBlock: { source: 'srd', ref: 'goblin-boss' } };

describe('personLinksToSave', () => {
  it('writes nothing while the links are not loaded, whatever the form shows', () => {
    expect(personLinksToSave(undefined, null, true)).toBeNull();
    expect(personLinksToSave(undefined, NO_PERSON_LINKS, true)).toBeNull();
    expect(personLinksToSave(undefined, null, false)).toBeNull();
  });

  it('leaves stored links alone until someone picks', () => {
    expect(personLinksToSave(stored, null, true)).toBeNull();
    expect(personLinksToSave(stored, picked, true)).toEqual(picked);
    expect(personLinksToSave(stored, NO_PERSON_LINKS, true)).toEqual(NO_PERSON_LINKS);
    expect(personLinksToSave(null, picked, true)).toEqual(picked);
  });

  it('drops the links of a person that becomes a place, and writes nothing where there are none', () => {
    expect(personLinksToSave(stored, null, false)).toEqual(NO_PERSON_LINKS);
    expect(personLinksToSave(NO_PERSON_LINKS, picked, false)).toBeNull();
    expect(personLinksToSave(null, null, false)).toBeNull();
  });
});
