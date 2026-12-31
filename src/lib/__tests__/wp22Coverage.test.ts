/**
 * Security-relevant helpers that had no tests before the audit (audit fix plan
 * WP-22, F-A10-3): redirects, sealed section lists, recovery codes, audiences,
 * text fragments, module and role narrowing, error mappers, the report limit
 * and the injected randomness of the id generators (F-A10-14).
 */
import { describe, expect, it, vi } from 'vitest';
import { safeRedirectPath } from '../http';
import { parseSealedSections } from '../characters/wire';
import { sealSection } from '../crypto/characterSections';
import { generateRawAesKey } from '../crypto/aes';
import { generateSigningKeypair, serializeSigningPrivateKeys } from '../crypto/signing';
import { generateRecoveryCodes, generateSingleRecoveryCode, hashRecoveryCode } from '../mfa/recoveryCodes';
import { audienceKey, parseAudience } from '../wiki/audience';
import { parseTextFragment, parseVeilHints } from '../textFragments/fragment';
import { DEFAULT_CAMPAIGN_MODULES, parseCampaignModules } from '../campaign/modules';
import { toCampaignRole, toInviteRole } from '../campaign/roles';
import { contentWriteError } from '../campaignContent/server';
import { characterWriteError } from '../characters/server';
import { limitErrorResponse } from '../storage/media';
import { allowReport } from '../feedback/rateLimit';
import { isCompanionId, newCompanionId } from '../rules/srd521/companions';
import { newItemId } from '../rules/srd521/proposals';

const CHARACTER = '0190f5f4-1c2b-7cde-8f00-0123456789ab';
const ENTRY = '0190f5f4-1c2b-7cde-8f00-0000000000e1';
const PARTY = '0190f5f4-1c2b-7cde-8f00-0000000000a1';

describe('safeRedirectPath', () => {
  it('keeps same-origin paths with query and hash', () => {
    expect(safeRedirectPath('/campaigns/abc?tab=1#top')).toBe('/campaigns/abc?tab=1#top');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', 'dashboard', '', null, undefined])('falls back for %s', (target) => {
    expect(safeRedirectPath(target)).toBe('/dashboard');
    expect(safeRedirectPath(target, '/login')).toBe('/login');
  });
});

describe('parseSealedSections', () => {
  const signer = serializeSigningPrivateKeys(generateSigningKeypair());
  const seal = (section: 'sheet' | 'story', keyVersion = 2) =>
    sealSection(generateRawAesKey(), { characterId: CHARACTER, section, keyVersion, revision: 1 }, { a: 1 }, signer).then((envelope) => JSON.parse(JSON.stringify(envelope)));

  it('accepts distinct sections of one key version', async () => {
    const parsed = parseSealedSections([{ section: 'sheet', envelope: await seal('sheet') }, { section: 'story', envelope: await seal('story') }]);
    expect(parsed?.map((item) => [item.section, item.keyVersion])).toEqual([['sheet', 2], ['story', 2]]);
  });

  it('rejects duplicates, mixed key versions, unknown keys and broken input', async () => {
    const sheet = await seal('sheet');
    expect(parseSealedSections([{ section: 'sheet', envelope: sheet }, { section: 'sheet', envelope: sheet }])).toBeNull();
    expect(parseSealedSections([{ section: 'sheet', envelope: sheet }, { section: 'story', envelope: await seal('story', 3) }])).toBeNull();
    expect(parseSealedSections([{ section: 'sheet', envelope: sheet, owner: 'x' }])).toBeNull();
    expect(parseSealedSections([{ section: 'diary', envelope: sheet }])).toBeNull();
    expect(parseSealedSections([{ section: 'sheet', envelope: { ...sheet, v: 2 } }])).toBeNull();
    expect(parseSealedSections([null])).toBeNull();
    expect(parseSealedSections([])).toBeNull();
    expect(parseSealedSections({ section: 'sheet' })).toBeNull();
  });
});

describe('recovery codes', () => {
  it('use the unambiguous alphabet in two groups of four', () => {
    for (let i = 0; i < 50; i++) expect(generateSingleRecoveryCode()).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  });

  it('come as a set of unique codes', () => {
    const codes = generateRecoveryCodes(10);
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
  });

  it('hash case- and space-insensitively to SHA-256 hex', async () => {
    const hash = await hashRecoveryCode('abcd-efgh');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashRecoveryCode('  ABCD-EFGH ')).toBe(hash);
    expect(await hashRecoveryCode('abcdefgh')).toBe(hash);
    expect(await hashRecoveryCode('ABCD – EFGH')).toBe(hash);
    expect(await hashRecoveryCode('ABCD-EFGJ')).not.toBe(hash);
  });
});

describe('wiki audiences', () => {
  it('build a canonical key and read it back', () => {
    const key = audienceKey({ parties: [PARTY.toUpperCase(), PARTY], characters: [CHARACTER] });
    expect(key).toBe(`c:${CHARACTER} p:${PARTY}`);
    expect(parseAudience(key)).toEqual({ parties: [PARTY], characters: [CHARACTER] });
  });

  it('mean DM only when empty or malformed', () => {
    expect(audienceKey({ parties: [], characters: [] })).toBe('gm');
    expect(parseAudience('gm')).toEqual({ parties: [], characters: [] });
    expect(parseAudience('x:nope')).toEqual({ parties: [], characters: [] });
  });
});

describe('text fragments', () => {
  const fragment = { v: 1, entryId: ENTRY, audience: 'gm', text: 'Hidden' };

  it('accept the known shape and lower-case ids', () => {
    expect(parseTextFragment({ ...fragment, entryId: ENTRY.toUpperCase(), held: true, also: [CHARACTER.toUpperCase()] })).toEqual({ ...fragment, held: true, also: [CHARACTER] });
  });

  it.each([
    ['unknown key', { ...fragment, extra: 1 }],
    ['version 2', { ...fragment, v: 2 }],
    ['held false', { ...fragment, held: false }],
    ['bad also id', { ...fragment, also: ['x'] }],
    ['too many also', { ...fragment, also: Array.from({ length: 9 }, () => CHARACTER) }],
    ['bad audience', { ...fragment, audience: 'everyone' }],
    ['long text', { ...fragment, text: 'x'.repeat(20001) }],
  ])('rejects %s', (_, value) => {
    expect(parseTextFragment(value)).toBeNull();
  });

  it('read veil hints only with valid ids and lengths', () => {
    expect(parseVeilHints({ [ENTRY.toUpperCase()]: ' a hint ' })).toEqual({ [ENTRY]: 'a hint' });
    expect(parseVeilHints({ nope: '' })).toBeUndefined();
    expect(parseVeilHints({ [ENTRY]: 'x'.repeat(161) })).toBeUndefined();
    expect(parseVeilHints([])).toBeUndefined();
  });
});

describe('module and role narrowing', () => {
  it('reads module flags and ignores anything else', () => {
    expect(parseCampaignModules(null)).toEqual(DEFAULT_CAMPAIGN_MODULES);
    expect(parseCampaignModules([])).toEqual(DEFAULT_CAMPAIGN_MODULES);
    const modules = parseCampaignModules({ shops: false, quests: 'no', hacked: true });
    expect(modules.shops).toBe(false);
    expect(modules.quests).toBe(true);
    expect(Object.keys(modules)).not.toContain('hacked');
  });

  it('narrows roles', () => {
    expect(toCampaignRole('dm')).toBe('dm');
    expect(toCampaignRole('co_owner')).toBeNull();
    expect(toCampaignRole('admin')).toBeNull();
    expect(toCampaignRole(null)).toBeNull();
    expect(toInviteRole('dm')).toBe('dm');
    expect(toInviteRole('owner')).toBe('player');
    expect(toInviteRole(undefined)).toBe('player');
  });
});

describe('database error mappers', () => {
  const status = (response: Response | null) => response?.status;

  it('map quota and rate limits first', () => {
    expect(status(limitErrorResponse({ code: 'PT413', details: 'campaign_text' }, 'en'))).toBe(413);
    expect(status(limitErrorResponse({ code: 'PT429' }, 'en'))).toBe(429);
    expect(limitErrorResponse({ code: '23505' }, 'en')).toBeNull();
    expect(limitErrorResponse(null, 'en')).toBeNull();
    expect(status(contentWriteError({ code: 'PT429' }, 'en'))).toBe(429);
    expect(status(characterWriteError({ code: 'PT413' }, 'de'))).toBe(413);
  });

  it('map conflicts, rights and invalid values', () => {
    for (const mapper of [contentWriteError, characterWriteError]) {
      expect(status(mapper({ code: '40001' }, 'en'))).toBe(409);
      expect(status(mapper({ code: '23505' }, 'en'))).toBe(409);
      expect(status(mapper({ code: '42501' }, 'en'))).toBe(403);
      expect(status(mapper({ code: '23514' }, 'en'))).toBe(400);
      expect(status(mapper({ code: 'P0001', details: 'campaign_inactive' }, 'en'))).toBe(409);
    }
  });

  it('tell a taken id from the other conflicts of campaign content', async () => {
    expect(await contentWriteError({ code: '23505' }, 'en').json()).toMatchObject({ code: 'content_taken' });
    expect(await contentWriteError({ code: '40001' }, 'en').json()).not.toHaveProperty('code');
    expect(await contentWriteError({ code: '23514', details: 'campaign_inactive' }, 'en').json()).not.toHaveProperty('code');
  });

  it('answer 500 with a translated text and log only the code', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = contentWriteError({ code: 'XX000', message: 'secret row text' }, 'de');
    expect(response.status).toBe(500);
    const body: unknown = await response.json();
    expect(body).toMatchObject({ success: false });
    expect(JSON.stringify(body)).not.toContain('secret row text');
    characterWriteError({ code: 'XX000', message: 'secret row text' }, 'en');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret row text');
    log.mockRestore();
  });
});

describe('allowReport', () => {
  it('allows `limit` reports per hour and key', () => {
    const key = 'wp22-report-test';
    const start = 1_000_000;
    expect([1, 2, 3].map((i) => allowReport(key, 3, start + i))).toEqual([true, true, true]);
    expect(allowReport(key, 3, start + 10)).toBe(false);
    expect(allowReport(`${key}-other`, 3, start + 10)).toBe(true);
    expect(allowReport(key, 3, start + 60 * 60 * 1000 + 2)).toBe(true);
  });
});

describe('id generators', () => {
  it('take their randomness from the caller', () => {
    expect(newCompanionId(() => 0.5)).toBe('i');
    expect(isCompanionId(newCompanionId(() => 0.123456789))).toBe(true);
    expect(newCompanionId(() => 0)).toBe('companion');
    expect(newItemId(() => 0.75)).toBe('r');
    expect(newItemId(() => 0)).toBe('item');
  });
});
