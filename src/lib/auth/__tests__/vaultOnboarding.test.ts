import { describe, expect, it } from 'vitest';
import { afterLoginPath, needsVaultOnboarding } from '../vaultOnboarding';

describe('needsVaultOnboarding', () => {
  const noVault = { hasIdentity: false };

  it('sends users without a vault from app areas to the onboarding', () => {
    expect(needsVaultOnboarding('/dashboard', noVault)).toBe(true);
    expect(needsVaultOnboarding('/campaigns/abc/players', noVault)).toBe(true);
    expect(needsVaultOnboarding('/join/ABCDE-12345', noVault)).toBe(true);
  });
  it('leaves auth, onboarding, legal and unknown paths alone', () => {
    for (const path of ['/', '/login', '/login/unlock', '/onboarding/vault', '/register', '/privacy', '/dashboards']) {
      expect(needsVaultOnboarding(path, noVault)).toBe(false);
    }
  });
  it('never redirects anonymous users, admins or users with a vault', () => {
    expect(needsVaultOnboarding('/dashboard', null)).toBe(false);
    expect(needsVaultOnboarding('/dashboard', { hasIdentity: false, isAdmin: true })).toBe(false);
    expect(needsVaultOnboarding('/dashboard', { hasIdentity: true })).toBe(false);
    // Unknown (profile not readable): do not trap the user
    expect(needsVaultOnboarding('/dashboard', {})).toBe(false);
  });
});

describe('afterLoginPath', () => {
  it('passes the target through the unlock step', () => {
    expect(afterLoginPath('/join/ABCDE-12345?x=1')).toBe('/login/unlock?redirect=%2Fjoin%2FABCDE-12345%3Fx%3D1');
  });
});
