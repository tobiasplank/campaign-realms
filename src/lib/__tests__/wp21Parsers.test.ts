// Parsers for browser storage and drag data (audit fix plan WP-21, F-A5-13, F-A5-14)
import { describe, expect, it } from 'vitest';
import { parseDraggedLine } from '../play/equipment';
import { parseTrustStore } from '../crypto/keyTrust';
import { hasRecentRecovery } from '../auth/passwordReset';
import { parseSrdEntry } from '../srd/content';

describe('parseDraggedLine', () => {
  it('reads lines from cards, packs and slots', () => {
    expect(parseDraggedLine({ ref: 'srd:item:dagger' })).toEqual({ ref: 'srd:item:dagger' });
    expect(parseDraggedLine({ ref: 'srd:item:dagger', condition: 'worn', from: 'pack-1' })).toEqual({ ref: 'srd:item:dagger', condition: 'worn', from: 'pack-1' });
    expect(parseDraggedLine({ ref: 'srd:item:lantern', fuel: 3, fromSlot: 'mainHand' })).toEqual({ ref: 'srd:item:lantern', fuel: 3, fromSlot: 'mainHand' });
  });

  it('rejects foreign drops', () => {
    expect(parseDraggedLine('text')).toBeNull();
    expect(parseDraggedLine({ ref: '' })).toBeNull();
    expect(parseDraggedLine({ ref: 'x', fromSlot: 'tail' })).toBeNull();
    expect(parseDraggedLine({ ref: 'x', grip: 'one' })).toBeNull();
    expect(parseDraggedLine({ ref: 'x', quantity: 2 })).toBeNull();
  });
});

describe('parseTrustStore', () => {
  const keys = { x25519PublicKey: 'a', mlkemPublicKey: 'b' };
  it('keeps sound pins and drops damaged ones', () => {
    const store = parseTrustStore({ good: { keys, verified: true, firstSeen: '2026-12-15' }, broken: { keys: 'x', verified: true, firstSeen: '' } });
    expect(Object.keys(store)).toEqual(['good']);
    expect(parseTrustStore([])).toEqual({});
  });
});

describe('row parsers', () => {
  it('reads recovery claims from unknown values', () => {
    const now = 1_000_000_000_000;
    expect(hasRecentRecovery([{ method: 'otp', timestamp: now / 1000 }], now)).toBe(true);
    expect(hasRecentRecovery('otp', now)).toBe(false);
    expect(hasRecentRecovery([{ method: 'password', timestamp: now / 1000 }], now)).toBe(false);
  });

  it('parses SRD rows without trusting their shape', () => {
    const row = { id: 'i', ruleset: 'srd-5.2.1', slug: 'dagger', name: { en: 'Dagger' }, description: { en: 'A blade.' }, data: { weight: 1 } };
    expect(parseSrdEntry(row)?.slug).toBe('dagger');
    expect(parseSrdEntry({ ...row, id: 3 })).toBeNull();
    expect(parseSrdEntry({ ...row, data: [] })).toBeNull();
    expect(parseSrdEntry({ ...row, data: { weight: Number.NaN } })).toBeNull();
  });
});

// Response parsers (F-A5-11) and typed content data (F-A5-12)
import { characterRecordWire, sectionMap } from '../characters/wire';
import { parseWire, str } from '../api/wire';
import { Answer } from '../api/client';
import { parseContentData } from '../srd/schema';
import { proposalResponseWire } from '../characters/proposalWire';
import { notificationListWire } from '../notifications/model';

describe('character record parser', () => {
  const record = {
    id: 'c1',
    publicId: 'abcdefghij',
    status: 'draft',
    keyVersion: 1,
    campaignId: null,
    rekeyRequired: false,
    ruleset: 'srd-5.2.1',
    updatedAt: '2026-12-15T10:00:00Z',
    sections: {},
    shares: [{ section: 'state', recipientKind: 'campaign_gm' }],
  };

  it('reads records as the character routes send them', () => {
    expect(parseWire(characterRecordWire, record)).toEqual(record);
    expect(parseWire(characterRecordWire, { ...record, reserveCampaignId: 'x' })).toEqual({ ...record, reserveCampaignId: 'x' });
  });

  it('rejects unknown keys, statuses and sections', () => {
    expect(parseWire(characterRecordWire, { ...record, extra: 1 })).toBeNull();
    expect(parseWire(characterRecordWire, { ...record, status: 'done' })).toBeNull();
    expect(parseWire(characterRecordWire, { ...record, shares: [{ section: 'notes', recipientKind: 'campaign' }] })).toBeNull();
    expect(parseWire(sectionMap(str), { tail: 'x' })).toBeNull();
    expect(parseWire(sectionMap(str), { card: 'x' })).toEqual({ card: 'x' });
  });
});

describe('proposal and notification answers', () => {
  it('accepts the shapes of the routes and rejects broken ones', () => {
    const owner = { id: 'u1', signingKeys: null, publicKeys: null };
    expect(parseWire(proposalResponseWire, { success: true, proposal: null, owner, author: null })).toEqual({ proposal: null, owner, author: null });
    expect(parseWire(proposalResponseWire, { proposal: null, owner: { ...owner, extra: true }, author: null })).toBeNull();
    const item = { id: 'n1', kind: 'xp_awarded', createdAt: 't', read: false, campaignTitle: null, actorName: null, href: null };
    expect(parseWire(notificationListWire, { items: [item], unread: 1 })).toEqual({ items: [item], unread: 1 });
    expect(parseWire(notificationListWire, { items: [{ ...item, kind: 'spam' }], unread: 1 })).toBeNull();
    expect(parseWire(notificationListWire, { items: [{ ...item, logSeverity: 'loud' }], unread: 1 })).toBeNull();
  });
});

describe('Answer', () => {
  it('reads only fields of the expected type', () => {
    const answer = new Answer({ success: true, error: 'code', redirect: '', codes: ['a', 'b'], mixed: ['a', 1], flag: 'true' });
    expect(answer.flag('success')).toBe(true);
    expect(answer.flag('flag')).toBe(false);
    expect(answer.text('error')).toBe('code');
    expect(answer.text('redirect')).toBeUndefined();
    expect(answer.texts('codes')).toEqual(['a', 'b']);
    expect(answer.texts('mixed')).toBeUndefined();
    expect(new Answer(null).text('error')).toBeUndefined();
  });
});

describe('parseContentData', () => {
  it('returns typed data only when it passes the kind checks', () => {
    expect(parseContentData('feat', { category: 'origin', repeatable: false, benefits: [] })).toEqual({ category: 'origin', repeatable: false, benefits: [] });
    expect(parseContentData('feat', { category: 'nonsense', repeatable: false, benefits: [] })).toBeNull();
    expect(parseContentData('feat', { category: 'origin' })).toBeNull();
    expect(parseContentData('monster', 'text')).toBeNull();
  });
});
