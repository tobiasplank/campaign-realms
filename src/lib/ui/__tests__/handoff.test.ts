import { describe, expect, it } from 'vitest';
import { contentNameTarget, fightLabelTarget, storeContentDetails, storeHandoff, takeContentDetails, takeHandoff, takePageHandoff, contentTemplateTarget, type HandoffStorage } from '../handoff';

function memoryStore(): HandoffStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const now = 1_800_000_000_000;

describe('handoff', () => {
  it('hands a value to its target once', () => {
    const store = memoryStore();
    storeHandoff(fightLabelTarget('srd:goblin'), '  Grimble  ', 80, now, store);
    expect(takeHandoff(fightLabelTarget('srd:goblin'), 80, now + 1000, store)).toBe('Grimble');
    expect(takeHandoff(fightLabelTarget('srd:goblin'), 80, now + 1000, store)).toBeNull();
  });

  it('keeps a value with its page for a reload, and with no other page', () => {
    const store = memoryStore();
    const target = contentTemplateTarget('c1', 'item');
    const page = (state: unknown = null) => ({ state, replaceState(next: unknown) { this.state = next; } });
    const opened = page({ wizardStep: 'basics' });
    storeHandoff(target, 'rope', 80, now, store);
    expect(takePageHandoff(target, 80, opened, now, store)).toBe('rope');
    expect(opened.state).toMatchObject({ wizardStep: 'basics' });
    expect(takePageHandoff(target, 80, opened, now + 3_600_000, store)).toBe('rope');
    expect(takePageHandoff(contentTemplateTarget('c1', 'spell'), 80, opened, now, store)).toBeNull();
    expect(takePageHandoff(target, 80, page(), now, store)).toBeNull();
    expect(takePageHandoff(target, 80, page({ handoff: { target, value: 7 } }), now, store)).toBeNull();
  });

  it('never gives the value to another target', () => {
    const store = memoryStore();
    storeHandoff(fightLabelTarget('srd:goblin'), 'Grimble', 80, now, store);
    expect(takeHandoff(fightLabelTarget('srd:orc'), 80, now, store)).toBeNull();
    expect(takeHandoff(contentNameTarget('c1', 'item'), 80, now, store)).toBeNull();
  });

  it('cuts the value to the maximum length', () => {
    const store = memoryStore();
    storeHandoff(contentNameTarget('c1', 'item'), 'x'.repeat(500), 200, now, store);
    expect(takeHandoff(contentNameTarget('c1', 'item'), 200, now, store)).toHaveLength(200);
  });

  it('drops expired values and values from the future', () => {
    const store = memoryStore();
    storeHandoff('a', 'Old', 80, now, store);
    expect(takeHandoff('a', 80, now + 10 * 60 * 1000 + 1, store)).toBeNull();
    storeHandoff('b', 'Later', 80, now + 5000, store);
    expect(takeHandoff('b', 80, now, store)).toBeNull();
  });

  it('rejects malformed entries and unknown keys', () => {
    const store = memoryStore();
    for (const raw of ['not json', '[]', '{"v":2,"value":"x","at":1}', `{"v":1,"value":5,"at":${now}}`, `{"v":1,"value":"x","at":${now},"extra":1}`]) {
      store.setItem('realm-handoff:t', raw);
      expect(takeHandoff('t', 80, now, store)).toBeNull();
    }
  });

  it('stores nothing for empty values and works without storage', () => {
    const store = memoryStore();
    storeHandoff('t', '   ', 80, now, store);
    expect(store.data.size).toBe(0);
    expect(() => storeHandoff('t', 'x', 80, now, null)).not.toThrow();
    expect(takeHandoff('t', 80, now, null)).toBeNull();
  });
});

describe('what new content starts with', () => {
  it('is read back once and only in its own shape', () => {
    const store = memoryStore();
    storeContentDetails('c1', 'item', { description: 'Line one\nLine "two"', secret: true }, 1000, store);
    expect(takeContentDetails('c1', 'item', 1001, store)).toEqual({ description: 'Line one\nLine "two"', secret: true });
    expect(takeContentDetails('c1', 'item', 1001, store)).toEqual({});
    storeHandoff('content-details:c1:item', '{"other":1}', 100, 1000, store);
    expect(takeContentDetails('c1', 'item', 1001, store)).toEqual({});
  });
});
