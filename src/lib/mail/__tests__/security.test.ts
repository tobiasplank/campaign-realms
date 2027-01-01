// Security mails of an account (plan documentation/20261221_plan_next_stage/03_roles.md)
import { describe, expect, it } from 'vitest';
import { mailLook } from '../colors';
import { SECURITY_MAIL_KINDS, securityMail } from '../security';

const data = { to: 'jonas@example.test', locale: 'de' as const, look: mailLook({}), origin: 'https://realm.example.test', at: new Date('2026-12-22T17:05:00Z'), device: 'Firefox, Windows', oldEmail: 'alt@example.test', newEmail: 'neu@example.test', until: new Date('2026-12-25T17:05:00Z') };

describe('securityMail', () => {
  it.each(SECURITY_MAIL_KINDS)('writes %s completely in both languages', (kind) => {
    for (const locale of ['de', 'en'] as const) {
      const mail = securityMail(kind, { ...data, locale });
      expect(mail.subject.length).toBeGreaterThan(5);
      expect(`${mail.subject}${mail.text}`).not.toMatch(/[{}]|mails\./);
      expect(mail.html).toContain(`<html lang="${locale}">`);
      expect(mail.html).toContain('href="https://realm.example.test/');
    }
  });

  it('names device and time, and both addresses of a change', () => {
    const device = securityMail('newDevice', data).text;
    expect(device).toContain('Firefox, Windows');
    expect(device).toMatch(/22\. Dezember 2026.*18:05 MEZ/);
    expect(securityMail('newDevice', { ...data, device: null }).text).toContain('ein unbekannter Browser');
    const change = securityMail('emailChanged', data);
    expect(change.text).toContain('neu@example.test statt alt@example.test');
    expect(change.html).toContain('/imprint"');
  });

  it('says until when signing in keeps an account, and where', () => {
    const mail = securityMail('accountClosing', data);
    expect(mail.text).toMatch(/25\. Dezember 2026.*18:05 MEZ/);
    expect(mail.text).toContain('Anmelden: https://realm.example.test/login');
  });

  it('never uses one key twice', () => {
    expect(securityMail('mfaOn', data).idempotencyKey).not.toBe(securityMail('mfaOn', data).idempotencyKey);
  });
});
