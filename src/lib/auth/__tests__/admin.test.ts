import { describe, expect, it } from 'vitest';
import { adminDenial, type AdminCheckInput } from '../admin';

const admin: AdminCheckInput = {
  userId: 'u1',
  hasServiceClient: true,
  flags: { isAdmin: true, isBanned: false, mfaEnabled: true, mayBeKept: false },
  assurance: { current: 'aal2', next: 'aal2', confirmed: null },
};

describe('adminDenial', () => {
  it('admits an admin with an aal2 session', () => {
    expect(adminDenial(admin)).toBeNull();
  });

  it('needs a session', () => {
    expect(adminDenial({ ...admin, userId: null })).toBe('unauthenticated');
  });

  it('never falls back to the user client', () => {
    expect(adminDenial({ ...admin, hasServiceClient: false })).toBe('unavailable');
  });

  it('refuses accounts that are not admins, banned or without a readable profile', () => {
    expect(adminDenial({ ...admin, flags: { isAdmin: false, isBanned: false, mfaEnabled: true, mayBeKept: false } })).toBe('forbidden');
    expect(adminDenial({ ...admin, flags: { isAdmin: true, isBanned: true, mfaEnabled: true, mayBeKept: false } })).toBe('forbidden');
    expect(adminDenial({ ...admin, flags: null })).toBe('forbidden');
  });

  it('needs a set-up second factor', () => {
    expect(adminDenial({ ...admin, assurance: { current: 'aal1', next: 'aal1', confirmed: null } })).toBe('mfaSetupRequired');
    expect(adminDenial({ ...admin, assurance: null })).toBe('mfaSetupRequired');
  });

  it('needs the second factor confirmed in this session', () => {
    expect(adminDenial({ ...admin, assurance: { current: 'aal1', next: 'aal2', confirmed: null } })).toBe('mfaRequired');
  });
});
