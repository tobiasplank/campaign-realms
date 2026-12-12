import { describe, expect, it } from 'vitest';
import { parseRegistrationInviteInput, registrationInvitePath, registrationInviteStatus } from '../registrationInvites';

describe('registrationInvitePath', () => {
  it('formats the code with a dash', () => {
    expect(registrationInvitePath('ABCDE12345')).toBe('/register?invite=ABCDE-12345');
  });
});

describe('registrationInviteStatus', () => {
  const now = new Date('2026-12-13T12:00:00Z');
  const base = { expiresAt: '2026-12-20T00:00:00Z', maxUses: 2, useCount: 0, revokedAt: null };

  it('is active while usable', () => {
    expect(registrationInviteStatus(base, now)).toBe('active');
  });
  it('revoked wins over everything', () => {
    expect(registrationInviteStatus({ ...base, revokedAt: '2026-12-13T00:00:00Z', useCount: 2 }, now)).toBe('revoked');
  });
  it('used up before expired', () => {
    expect(registrationInviteStatus({ ...base, useCount: 2, expiresAt: '2026-12-01T00:00:00Z' }, now)).toBe('used_up');
  });
  it('expired after the expiry time', () => {
    expect(registrationInviteStatus({ ...base, expiresAt: '2026-12-13T12:00:00Z' }, now)).toBe('expired');
  });
  it('unlimited links are never used up', () => {
    expect(registrationInviteStatus({ ...base, maxUses: null, useCount: 999 }, now)).toBe('active');
  });
});

describe('parseRegistrationInviteInput', () => {
  it('accepts a full request and normalizes the campaign code', () => {
    expect(parseRegistrationInviteInput({ note: ' Lena ', expiryDays: 7, maxUses: 1, campaignInvite: 'https://x/join/abcde-12345' })).toEqual({
      note: 'Lena',
      expiryDays: 7,
      maxUses: 1,
      campaignInviteCode: 'ABCDE12345',
    });
  });
  it('treats missing optional fields as empty', () => {
    expect(parseRegistrationInviteInput({ expiryDays: 30 })).toEqual({ note: null, expiryDays: 30, maxUses: null, campaignInviteCode: null });
  });
  it('rejects values outside the choices', () => {
    expect(parseRegistrationInviteInput({ expiryDays: 31 })).toBe('expiryInvalid');
    expect(parseRegistrationInviteInput({ expiryDays: 7, maxUses: 3 })).toBe('maxUsesInvalid');
    expect(parseRegistrationInviteInput({ expiryDays: 7, note: 'x'.repeat(81) })).toBe('noteTooLong');
    expect(parseRegistrationInviteInput({ expiryDays: 7, campaignInvite: 'short' })).toBe('campaignInviteInvalid');
  });
});
