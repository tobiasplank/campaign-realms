import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { WindowLimiter, collabColorIndex, deriveLiveKey, openLive, parseLivePacket, parseRelayedPacket, sealLive } from '../live';
import { appendBlocks, othersWrote, seedDoc } from '../liveText';
import type { PlanDoc } from '../doc';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const ENTRY = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const OTHER = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';
const SESSION = '0123456789abcdef';
const dmKey = new Uint8Array(32).fill(7);

describe('planning live packets (R)', () => {
  it('seals and opens a packet only in its own context', async () => {
    const key = await deriveLiveKey(dmKey, CAMPAIGN, ENTRY);
    const packet = await sealLive(key, ENTRY, 'update', SESSION, 1, new Uint8Array([1, 2, 3]));
    expect(parseLivePacket(packet)).toEqual(packet);
    expect(await openLive(key, packet)).toEqual(new Uint8Array([1, 2, 3]));
    // Another type, session or entry key doesn't open it
    expect(await openLive(key, { ...packet, type: 'sync' })).toBeNull();
    expect(await openLive(key, { ...packet, session: 'fedcba9876543210' })).toBeNull();
    expect(await openLive(await deriveLiveKey(dmKey, CAMPAIGN, OTHER), packet)).toBeNull();
  });

  it('rejects malformed packets and needs a sender on relayed ones', () => {
    const base = { entry: ENTRY, type: 'update', session: SESSION, v: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'AAAA' };
    expect(parseLivePacket(base)).not.toBeNull();
    expect(parseLivePacket({ ...base, type: 'other' })).toBeNull();
    expect(parseLivePacket({ ...base, session: 'short' })).toBeNull();
    expect(parseLivePacket({ ...base, data: '' })).toBeNull();
    expect(parseLivePacket({ ...base, type: 'bye', iv: '', data: '' })).not.toBeNull();
    expect(parseLivePacket({ ...base, data: 'A'.repeat(600_004) })).toBeNull();
    expect(parseRelayedPacket(base)).toBeNull();
    expect(parseRelayedPacket({ ...base, from: OTHER })?.from).toBe(OTHER);
  });

  it('limits packets per window', () => {
    const limiter = new WindowLimiter(2, 1000);
    expect([limiter.allow('u', 0), limiter.allow('u', 1), limiter.allow('u', 2), limiter.allow('u', 1000)]).toEqual([true, true, false, true]);
  });

  it('limits sizes per window', () => {
    const limiter = new WindowLimiter(100, 1000);
    expect([limiter.allow('u', 0, 60), limiter.allow('u', 1, 40), limiter.allow('u', 2, 1), limiter.allow('u', 1000, 100), limiter.allow('v', 0, 101)]).toEqual([true, true, false, true, false]);
  });

  it('gives every user a stable color slot', () => {
    expect(collabColorIndex(ENTRY)).toBe(collabColorIndex(ENTRY));
    expect(collabColorIndex(ENTRY)).toBeGreaterThanOrEqual(1);
    expect(collabColorIndex(ENTRY)).toBeLessThanOrEqual(6);
  });

  it('merges two seeds of the same text instead of doubling it', () => {
    const initial: PlanDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start text.' }] }] } as PlanDoc;
    const a = new Y.Doc();
    const b = new Y.Doc();
    seedDoc(a, initial);
    seedDoc(b, initial);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(a.getXmlFragment('default').toString()).toBe(b.getXmlFragment('default').toString());
    expect(a.getXmlFragment('default').toString().match(/Start text\./g)).toHaveLength(1);
  });

  it('knows whether somebody else wrote in it, also when nothing of it is left', () => {
    const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
    seedDoc(mine, { type: 'doc', content: [{ type: 'paragraph' }] });
    mine.getText('t').insert(0, 'Mine');
    expect(othersWrote(mine)).toBe(false);
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
    expect(othersWrote(mine)).toBe(false);
    theirs.getText('t').insert(4, ' secret');
    theirs.getText('t').delete(4, 7);
    Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
    expect([mine.getText('t').toString(), othersWrote(mine)]).toEqual(['Mine', true]);
  });

  it('appends the assistant\'s blocks to a shared text, also while an editor types', () => {
    const initial: PlanDoc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Start text.' }] }] } as PlanDoc;
    const editor = new Y.Doc();
    seedDoc(editor, initial);
    const assistant = new Y.Doc();
    Y.applyUpdate(assistant, Y.encodeStateAsUpdate(editor));
    // The editor types while the assistant's update is on its way
    editor.getXmlFragment('default').insert(1, [new Y.XmlElement('paragraph')]);
    const update = appendBlocks(assistant, [
      { type: 'heading', attrs: { level: 2, id: 'abcd1234' }, content: [{ type: 'text', text: 'Mill' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Hanna waits.' }] },
    ] as PlanDoc['content']);
    Y.applyUpdate(editor, update);
    const text = editor.getXmlFragment('default').toString();
    expect(text.indexOf('Start text.')).toBeLessThan(text.indexOf('Mill'));
    expect(text).toContain('Hanna waits.');
    expect(text).toContain('abcd1234');
    expect(editor.getXmlFragment('default').length).toBe(4);
  });
});
