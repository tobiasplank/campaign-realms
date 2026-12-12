import { describe, expect, it } from 'vitest';
import { CHAT_TEXT_MAX, cleanChatText, parseChatPayload } from '../chat';

describe('chat payload', () => {
  it('accepts trimmed text of this version', () => {
    expect(parseChatPayload({ v: 1, text: 'Hello table' })).toEqual({ v: 1, text: 'Hello table' });
  });

  it('rejects empty, untrimmed, too long and foreign content', () => {
    expect(parseChatPayload({ v: 1, text: '   ' })).toBeNull();
    expect(parseChatPayload({ v: 1, text: ' padded ' })).toBeNull();
    expect(parseChatPayload({ v: 1, text: 'x'.repeat(CHAT_TEXT_MAX + 1) })).toBeNull();
    expect(parseChatPayload({ v: 2, text: 'later version' })).toBeNull();
    expect(parseChatPayload('text')).toBeNull();
  });

  it('cleans text before sending', () => {
    expect(cleanChatText('  hi  ')).toBe('hi');
    expect(cleanChatText('')).toBeNull();
  });
});
