import { describe, expect, it } from 'vitest';
import { messagesAttribute, parseMessages } from '../pageMessages';

describe('parseMessages', () => {
  it('reads back flat texts', () => {
    expect(parseMessages(messagesAttribute({ unknownError: 'Unbekannter Fehler', sent: 'Gesendet' }))).toEqual({ unknownError: 'Unbekannter Fehler', sent: 'Gesendet' });
  });

  it('rejects anything but a flat object of strings', () => {
    expect(parseMessages(null)).toBeNull();
    expect(parseMessages('not json')).toBeNull();
    expect(parseMessages('["a"]')).toBeNull();
    expect(parseMessages('{"a":{"b":"c"}}')).toBeNull();
    expect(parseMessages('{"a":1}')).toBeNull();
    expect(parseMessages(JSON.stringify({ a: 'x'.repeat(2001) }))).toBeNull();
  });
});
