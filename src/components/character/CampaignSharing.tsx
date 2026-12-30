/**
 * Sharing toggles of a character in its campaign (plan section 6.3), a step
 * of the edit wizard, and its approval status (section 6.5) on the
 * character page.
 *
 * Switching a share on wraps the section key for the campaign; switching it
 * off re-encrypts the whole character with new keys, so the members who
 * lose access can't read later revisions.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import type { IconName } from '../../lib/icons/registry.generated';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { CharacterApiError, fetchOwnCharacter } from '../../lib/characters/client';
import type { ApprovalNeed } from '../../lib/characters/approvalNeed';
import { reshareCharacter, shareSection, type ApprovalState } from '../../lib/characters/sharing';
import { OPTIONAL_SHARES, type CharacterRecord, type CharacterShare } from '../../lib/characters/wire';

interface CampaignSharingProps {
  record: CharacterRecord;
  identity: Identity;
  campaign: { id: string; title: string };
  /**
   * Runs before a share changes, e.g. saving open edits: switching a share
   * off re-encrypts the stored sections, and the page reloads afterwards
   */
  beforeChange?: () => Promise<void>;
  dictionary: TranslationDictionary;
}

const shareKey = (share: CharacterShare) => `${share.section}:${share.recipientKind}`;

/** Pages of one sheet do not open without its approvals */
type KnownApproval = Exclude<ApprovalState, { kind: 'unread' }>;

interface ApprovalSummary {
  icon: IconName;
  tone: string;
  /** The short line (plan 20261220_plan_session_and_sheet_polish.md, 3.2) */
  short: string;
  /** The full sentence with approver and date: tooltip and screen readers */
  full: string;
}

function approvalSummary(state: KnownApproval, labels: TranslationDictionary['characters']['approval'], lang: string): ApprovalSummary {
  if (state.kind === 'pending') return { icon: 'clock', tone: 'text-gold', short: labels.pendingShort, full: labels.pending };
  const values = {
    name: state.approval.approver.name || labels.unknownApprover,
    date: new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(state.approval.approvedAt)),
  };
  if (state.kind === 'changed') return { icon: 'alert-circle', tone: 'text-gold', short: labels.changedShort, full: formatMessage(labels.changed, values) };
  return { icon: 'check-circle', tone: 'text-gold', short: labels.approvedShort, full: state.selfApproved ? labels.selfApproved : formatMessage(labels.approved, values) };
}

/** One quiet status line: the short text, the full sentence in the tooltip and for screen readers */
function ApprovalStatus({ summary, heading, also }: { summary: ApprovalSummary; heading: string; also?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-2xs text-fg-secondary" title={summary.full}>
      <Icon name={summary.icon} className={summary.tone} />
      <span aria-hidden="true">{also ? `${summary.short}, ${also}` : summary.short}</span>
      <span className="sr-only">
        {heading}: {summary.full} {also}
      </span>
    </p>
  );
}

/** Null while the approvals are not loaded */
function summaryOf({ state, settled, excused, renew }: Pick<ApprovalNeed, 'state' | 'settled' | 'excused' | 'renew'>, labels: TranslationDictionary['characters']['approval'], lang: string): ApprovalSummary | null {
  if (settled && state.kind !== 'approved') return { icon: 'check-circle', tone: 'text-gold', ...(excused ? { short: labels.excusedShort, full: labels.excused } : { short: labels.withinRulesShort, full: labels.withinRules }) };
  if (state.kind === 'unread') return null;
  if (renew) return { icon: 'alert-circle', tone: 'text-gold', short: labels.renewShort, full: labels.renew };
  return approvalSummary(state, labels, lang);
}

/** The same in words, for the note on the page and its window */
export const approvalText = (need: ApprovalNeed, dictionary: TranslationDictionary, lang: string): { short: string; full: string } =>
  summaryOf(need.renew ? { ...need, settled: false } : need, dictionary.characters.approval, lang) ?? { short: dictionary.characters.approval.heading, full: dictionary.characters.approval.pending };

/** The approval state of a character; one that breaks no rule waits for nobody */
export function ApprovalLine({ need: { state, settled, excused, renew }, also, dictionary, lang }: { need: Pick<ApprovalNeed, 'state' | 'settled' | 'excused' | 'renew'>; /** A second thing that is well, in the same line */ also?: string; dictionary: TranslationDictionary; lang: string }) {
  const labels = dictionary.characters.approval;
  const summary = summaryOf({ state, settled, excused, renew }, labels, lang);
  return summary && <ApprovalStatus summary={summary} heading={labels.heading} also={also} />;
}

/** Characters of DM roles: a quiet line instead of an approval status */
export function NoApprovalNeeded({ dictionary }: { dictionary: TranslationDictionary }) {
  return (
    <p className="flex items-center gap-1.5 text-2xs text-fg-secondary">
      <Icon name="check-circle" className="text-gold" />
      {dictionary.characters.approval.notNeeded}
    </p>
  );
}

/** Whether the character's current sheet waits for a DM role: one quiet line in the character page header */
export function CampaignApproval({ need, ownerIsDm, dictionary, lang }: { need: ApprovalNeed | null; ownerIsDm: boolean; dictionary: TranslationDictionary; lang: string }) {
  if (ownerIsDm) return <NoApprovalNeeded dictionary={dictionary} />;
  return need && <ApprovalLine need={need} dictionary={dictionary} lang={lang} />;
}

export default function CampaignSharing({ record, identity, campaign, beforeChange, dictionary }: CampaignSharingProps) {
  const labels = dictionary.characters.sharing;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isShared = (share: CharacterShare) => record.shares.some((candidate) => shareKey(candidate) === shareKey(share));

  const change = async (share: CharacterShare, on: boolean) => {
    setBusy(shareKey(share));
    setError(null);
    try {
      await beforeChange?.();
      // Sections may have new revisions since the page loaded (autosave)
      const current = (await fetchOwnCharacter(record.id)) ?? record;
      const keys = await ensureCampaignKeys(campaign.id, identity);
      if (on) await shareSection(current, share, keys, identity);
      else await reshareCharacter(current, current.shares.filter((candidate) => shareKey(candidate) !== shareKey(share)), keys, identity);
      window.location.reload();
    } catch (err) {
      console.error('[characters] Changing a share failed:', err);
      setError(err instanceof CharacterApiError && err.status !== 500 && err.status !== 422 ? err.message : labels.failed);
      setBusy(null);
    }
  };

  const toggles = [
    { share: OPTIONAL_SHARES[0], label: labels.sheetForPlayers, hint: labels.sheetForPlayersHint },
    { share: OPTIONAL_SHARES[1], label: labels.storyForDm, hint: labels.storyForDmHint },
  ];

  return (
    <section className="space-y-3" aria-label={formatMessage(labels.heading, { campaign: campaign.title })}>
      <ul className="realm-surface realm-list-rule px-4">
        {toggles.map(({ share, ...text }) => {
          const key = shareKey(share);
          const missing = !record.sections[share.section];
          return (
            <li key={key} className="py-3">
              <Toggle
                checked={isShared(share)}
                disabled={busy !== null || missing}
                label={text.label}
                description={busy === key ? labels.saving : missing ? labels.noStory : text.hint}
                onChange={(on) => void change(share, on)}
              />
            </li>
          );
        })}
        {[
          { label: labels.sheetForDm, hint: labels.sheetForDmHint },
          { label: labels.card, hint: labels.cardHint },
        ].map(({ label, hint }) => (
          <li key={label} className="flex items-center justify-between gap-4 py-3">
            <span className="min-w-0 space-y-0.5">
              <span className="block text-sm font-semibold text-fg">{label}</span>
              <span className="block text-xs text-fg-secondary">{hint}</span>
            </span>
            <Icon name="lock" className="mr-3 shrink-0 text-fg-secondary" />
          </li>
        ))}
      </ul>
      {error && <Alert tone="danger">{error}</Alert>}
    </section>
  );
}
