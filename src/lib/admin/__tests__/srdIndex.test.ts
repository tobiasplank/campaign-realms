import { describe, expect, it } from 'vitest';
import { mergeLocalizedText } from '../../srd/overrides';
import { changedTexts, textsOf } from '../srdIndex';

describe('texts of an SRD entry a platform admin edits', () => {
  const original = { en: 'Noble', de: 'Adeliger' };

  it('stores nothing without a change', () => {
    expect(changedTexts({ en: 'Noble', de: 'Adeliger' }, original)).toBeNull();
    expect(changedTexts({ en: 'Noble', de: ' ' }, original)).toBeNull();
  });

  it('leaves English empty when only the German text changed, so the text of the SRD stays in force', () => {
    expect(changedTexts({ en: 'Noble', de: 'Edle' }, original)).toEqual({ en: '', de: 'Edle' });
    expect(mergeLocalizedText({ en: 'Noble (new)', de: 'Adeliger' }, { en: '', de: 'Edle' })).toEqual({ en: 'Noble (new)', de: 'Edle' });
    expect(textsOf(original, { en: '', de: 'Edle' })).toEqual({ en: 'Noble', de: 'Edle' });
    expect(changedTexts({ en: 'Lord', de: 'Adeliger' }, original)).toEqual({ en: 'Lord' });
  });

  it('shows the stored texts before the original ones', () => {
    expect(textsOf(original, { en: 'Lord' })).toEqual({ en: 'Lord', de: 'Adeliger' });
  });
});
