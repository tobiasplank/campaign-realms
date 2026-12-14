import { describe, expect, it } from 'vitest';
import { translate, translator } from '../index';

describe('translate (audit WP-06)', () => {
  it('answers in the language it is given and fills placeholders', () => {
    expect(translate('de', 'api.password.tooShort', { min: 12 })).toBe('Das neue Passwort muss mindestens 12 Zeichen haben.');
    expect(translator('en')('api.password.tooShort', { min: 12 })).toBe('The new password must have at least 12 characters.');
  });

  it('throws on unknown keys and groups during development and tests', () => {
    expect(() => translate('en', 'api.nothingHere')).toThrow('[i18n] Unknown key: api.nothingHere');
    expect(() => translate('de', 'api.password')).toThrow();
  });
});
