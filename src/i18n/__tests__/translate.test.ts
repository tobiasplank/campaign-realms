import { describe, expect, it } from 'vitest';
import { translate, translator } from '../index';

describe('translate (audit WP-06)', () => {
  it('answers in the language it is given and fills placeholders', () => {
    expect(translate('de', 'auth.newPassword.length', { min: 12 })).toBe('Mindestens 12 Zeichen');
    expect(translator('en')('auth.newPassword.length', { min: 12 })).toBe('At least 12 characters');
  });

  it('throws on unknown keys and groups during development and tests', () => {
    expect(() => translate('en', 'api.nothingHere')).toThrow('[i18n] Unknown key: api.nothingHere');
    expect(() => translate('de', 'api.password')).toThrow();
  });
});
