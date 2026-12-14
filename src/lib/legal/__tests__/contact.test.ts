import { describe, expect, it } from 'vitest';
import { parseLegalContact, phoneHref } from '../contact';

describe('legal contact', () => {
  it('needs a name and an email address', () => {
    expect(parseLegalContact({})).toBeNull();
    expect(parseLegalContact({ LEGAL_NAME: 'Jo Doe' })).toBeNull();
    expect(parseLegalContact({ LEGAL_EMAIL: 'jo@example.test' })).toBeNull();
  });

  it('trims values and skips empty address lines', () => {
    expect(parseLegalContact({ LEGAL_NAME: ' Jo Doe ', LEGAL_EMAIL: 'jo@example.test', LEGAL_STREET: 'Main St 1', LEGAL_CITY: ' ', LEGAL_COUNTRY: 'Germany' })).toEqual({
      name: 'Jo Doe',
      addressLines: ['Main St 1', 'Germany'],
      email: 'jo@example.test',
      phone: '',
    });
  });

  it('builds a dialable phone link', () => {
    expect(phoneHref('+49 (0) 123 / 45-67')).toBe('tel:+4901234567');
  });
});
