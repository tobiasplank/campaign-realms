/**
 * What an entry of the admin log says in words (redesign, stage 11: F11.8,
 * E99): the action, whom or what it met and the details, from the metadata the
 * routes write (src/lib/audit.ts). Unknown actions and shapes stay readable:
 * they show their code and leave out what does not fit.
 */
import type { Translator } from '../../i18n';
import { PLAN_LIMIT_FIELDS, toFormValue } from '../storage/planLimits';
import { isObject, isOneOf, type PlainObject } from '../validate';

export const AUDIT_FILTERS = ['all', 'user', 'campaign', 'system'] as const;
export type AuditFilter = (typeof AUDIT_FILTERS)[number];

export interface AuditSource {
  action: string;
  metadata: unknown;
}

/** Names the metadata only points to */
export interface AuditNames {
  /** An SRD entry in the reader's language */
  srd: (kind: string, slug: string) => string | null;
  /** The title of a release note */
  note: (id: string) => string | null;
}

export interface AuditText {
  action: string;
  target: string | null;
  details: string | null;
}

const SETTINGS = {
  maintenance_mode: 'maintenanceModeLabel',
  registration_open: 'registrationOpenLabel',
  auth_enabled: 'authEnabledLabel',
  password_auth_allowed: 'passwordAuthLabel',
  mfa_enforced_globally: 'mfaEnforcedLabel',
} as const;

const ACTIONS = [
  'user_banned', 'user_unbanned', 'admin_promoted', 'admin_demoted', 'campaign_suspended', 'campaign_unsuspended', 'update_system_settings', 'update_plan_limits',
  'registration_invite.create', 'registration_invite.revoke', 'release_note.publish', 'release_note.draft', 'release_note.image_upload', 'release_note.remove',
  'srd.override', 'srd.reset', 'srd.image_upload', 'feedback.completed', 'bug_report.completed',
  'mail_code_pause_started', 'mail_code_pause_ended', 'mail_code_pause_expired',
] as const;

const SRD_PARTS = ['name', 'description', 'data', 'image'] as const;

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
const part = (value: unknown): PlainObject => (isObject(value) ? value : {});
const joined = (values: readonly string[]): string | null => (values.length > 0 ? values.join(', ') : null);

/** The switches that changed; the routes store every one that was sent, beside what it was before */
function settingChanges(metadata: PlainObject, t: Translator): string | null {
  const [changes, previous] = [part(metadata.changes), part(metadata.previous)];
  const name = (key: string) => t(`admin.systemSection.${key}`);
  const said = (label: string, value: string) => t('admin.auditSection.setting', { name: label, value: t(`admin.auditSection.${value}`) });
  const switches = Object.entries(SETTINGS).flatMap(([key, label]) => (typeof changes[key] === 'boolean' && changes[key] !== previous[key] ? [said(name(label), changes[key] ? 'on' : 'off')] : []));
  const message = 'maintenance_message' in changes && text(changes.maintenance_message) !== text(previous.maintenance_message) ? [said(name('maintenancePage'), text(changes.maintenance_message) ? 'messageSet' : 'messageCleared')] : [];
  return joined([...switches, ...message]);
}

function limitChanges(metadata: PlainObject, t: Translator, number: Intl.NumberFormat): string | null {
  const changes = part(metadata.changes);
  return joined(
    PLAN_LIMIT_FIELDS.flatMap(({ key, unit }) => {
      const value = changes[key];
      if (typeof value !== 'number') return [];
      const shown = number.format(toFormValue(key, value));
      return [t('admin.auditSection.setting', { name: t(`admin.limitsSection.fields.${key}`), value: unit === 'mb' ? t('admin.auditSection.megabytes', { value: shown }) : shown })];
    }),
  );
}

function inviteDetails({ expiryDays, maxUses, coupled }: PlainObject, t: Translator): string | null {
  const said = (key: string, count?: number) => t(`admin.auditSection.${key}`, count === undefined ? undefined : { count });
  return joined([
    ...(typeof expiryDays === 'number' ? [expiryDays === 1 ? said('validDay') : said('validDays', expiryDays)] : []),
    ...(maxUses === null ? [said('usesUnlimited')] : typeof maxUses === 'number' ? [maxUses === 1 ? said('use') : said('uses', maxUses)] : []),
    ...(coupled === true ? [said('coupled')] : []),
  ]);
}

export function auditText({ action, metadata: stored }: AuditSource, names: AuditNames, t: Translator, locale: string): AuditText {
  const metadata = part(stored);
  const label = isOneOf(ACTIONS, action) ? t(`admin.auditSection.actions.${action.replace('.', '_')}`) : t('admin.auditSection.other', { code: action });
  const username = text(metadata.target_username);
  const reason = text(metadata.reason);
  const details = reason ? t('admin.auditSection.reason', { reason }) : null;
  const note = text(metadata.note);
  const [kind, slug] = [text(metadata.kind), text(metadata.slug)];

  if (action === 'update_system_settings') return { action: label, target: settingChanges(metadata, t), details: null };
  if (action === 'update_plan_limits') return { action: label, target: limitChanges(metadata, t, new Intl.NumberFormat(locale)), details: null };
  if (action === 'registration_invite.create') return { action: label, target: null, details: inviteDetails(metadata, t) };
  if (username) return { action: label, target: `@${username}`, details };
  if (note) return { action: label, target: names.note(note) ?? note, details: null };
  if (kind && slug) {
    const parts = part(metadata.parts);
    return { action: label, target: names.srd(kind, slug) ?? slug, details: action === 'srd.override' ? joined(SRD_PARTS.filter((key) => parts[key] === true).map((key) => t(`admin.auditSection.parts.${key}`))) : null };
  }
  return { action: label, target: text(metadata.campaign_title), details };
}
