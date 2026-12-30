import { describe, expect, it } from 'vitest';
import { translate } from '../../../i18n';
import { parseAuditCursor } from '../auditServer';
import { auditText, type AuditNames } from '../auditText';

const t = (key: string, params?: Record<string, string | number>) => translate('en', key, params);
const names: AuditNames = { srd: (kind, slug) => (kind === 'spell' && slug === 'light' ? 'Light' : null), note: (id) => (id === '20261201-maps' ? 'Draw maps' : null) };
const said = (action: string, metadata: unknown) => auditText({ action, metadata }, names, t, 'en');

describe('text of a log entry', () => {
  it('names the account and the reason', () => {
    expect(said('user_banned', { target_username: 'rurik', reason: 'Spam' })).toEqual({ action: 'Account suspended', target: '@rurik', details: 'Reason: Spam' });
    expect(said('campaign_suspended', { campaign_title: 'Salt', reason: 'Spam' })).toMatchObject({ target: 'Salt', details: 'Reason: Spam' });
  });

  it('names only the settings that changed', () => {
    const { target } = said('update_system_settings', {
      changes: { registration_open: false, auth_enabled: true, maintenance_message: 'Soon' },
      previous: { registration_open: true, auth_enabled: true, maintenance_message: null },
    });
    expect(target).toBe([t('admin.auditSection.setting', { name: t('admin.systemSection.registrationOpenLabel'), value: 'off' }), t('admin.auditSection.setting', { name: t('admin.systemSection.maintenancePage'), value: t('admin.auditSection.messageSet') })].join(', '));
    expect(target).not.toContain('Soon');
  });

  it('shows limits in the units of the form', () => {
    expect(said('update_plan_limits', { changes: { campaign_map_bytes: 100 * 1024 * 1024 } }).target).toContain('100 MB');
  });

  it('names entries and notes, or their code when the name is unknown', () => {
    expect(said('srd.override', { kind: 'spell', slug: 'light', parts: { name: true, description: false, data: false, image: false } })).toMatchObject({ target: 'Light', details: t('admin.auditSection.parts.name') });
    expect(said('srd.reset', { kind: 'spell', slug: 'gone' })).toMatchObject({ target: 'gone', details: null });
    expect(said('release_note.publish', { note: '20261201-maps' }).target).toBe('Draw maps');
    expect(said('release_note.publish', { note: 'other' }).target).toBe('other');
  });

  it('describes a registration link', () => {
    expect(said('registration_invite.create', { expiryDays: 7, maxUses: null, coupled: true }).details?.split(', ')).toHaveLength(3);
  });

  it('stays readable for unknown actions and shapes', () => {
    expect(said('something_new', null)).toEqual({ action: 'Other action (something_new)', target: null, details: null });
    expect(said('user_banned', { target_username: 5 })).toMatchObject({ target: null, details: null });
  });
});

describe('start of a log page', () => {
  const id = '01890000-0000-7000-8000-000000000001';

  it('reads the time and id of the last row', () => {
    expect(parseAuditCursor(`2026-12-30T10:00:00.123456+00:00_${id}`)).toEqual({ at: '2026-12-30T10:00:00.123456+00:00', id });
  });

  it('refuses anything else', () => {
    for (const value of ['', id, `_${id}`, `2026-12-30_${id}`, `2026-12-30T10:00:00Z_x`, `2026-12-30T10:00:00Z",id.gt.0_${id}`, `2026-99-30T10:00:00Z_${id}`]) expect(parseAuditCursor(value)).toBeNull();
  });
});
