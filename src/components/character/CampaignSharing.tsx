/**
 * Sharing toggles of a character in its campaign (plan section 6.3), a step
 * of the edit wizard, and its approval status (section 6.5) on the
 * character page.
 *
 * Switching a share on wraps the section key for the campaign; switching it
 * off re-encrypts the whole character with new keys, so the members who
 * lose access can't read later revisions.
 */
import { useEffect, useState } from 'react';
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
import { approvalState, reshareCharacter, shareSection, type ApprovalState } from '../../lib/characters/sharing';
import { OPTIONAL_SHARES, type ApprovalRecord, type CharacterRecord, type CharacterShare } from '../../lib/characters/wire';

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

interface CampaignApprovalProps {
  record: CharacterRecord;
  identity: Identity;
  campaign: { id: string };
  approvals: ApprovalRecord[];
  /** Unpadded sheet plaintext, null when the sheet couldn't be opened */
  sheetPlaintext: Uint8Array | null;
  /** The owner is a DM role in the campaign: their characters need no approval */
  noApprovalNeeded?: boolean;
  dictionary: TranslationDictionary;
  lang: string;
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
  if (state.kind === 'pending') return { icon: 'clock', tone: 'text-warning', short: labels.pendingShort, full: labels.pending };
  const values = {
    name: state.approval.approver.name || labels.unknownApprover,
    date: new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(state.approval.approvedAt)),
  };
  if (state.kind === 'changed') return { icon: 'alert-circle', tone: 'text-warning', short: labels.changedShort, full: formatMessage(labels.changed, values) };
  return { icon: 'check-circle', tone: 'text-success', short: labels.approvedShort, full: state.selfApproved ? labels.selfApproved : formatMessage(labels.approved, values) };
}

/** One quiet status line: the short text, the full sentence in the tooltip and for screen readers */
function ApprovalStatus({ summary, heading }: { summary: ApprovalSummary; heading: string }) {
  return (
    <p className="flex items-center gap-1.5 text-2xs text-fg-muted" title={summary.full}>
      <Icon name={summary.icon} className={summary.tone} />
      <span aria-hidden="true">{summary.short}</span>
      <span className="sr-only">
        {heading}: {summary.full}
      </span>
    </p>
  );
}

/** The approval state of a character in the review */
export function ApprovalLine({ state, dictionary, lang }: { state: ApprovalState; dictionary: TranslationDictionary; lang: string }) {
  const labels = dictionary.characters.approval;
  if (state.kind === 'unread') return null;
  return <ApprovalStatus summary={approvalSummary(state, labels, lang)} heading={labels.heading} />;
}

/** Characters of DM roles: a quiet line instead of an approval status */
export function NoApprovalNeeded({ dictionary }: { dictionary: TranslationDictionary }) {
  return (
    <p className="flex items-center gap-1.5 text-2xs text-fg-muted">
      <Icon name="check-circle" className="text-success" />
      {dictionary.characters.approval.notNeeded}
    </p>
  );
}

/** The DM approval of the character's current sheet: one quiet line in the character page header */
export function CampaignApproval({ record, identity, campaign, approvals, sheetPlaintext, noApprovalNeeded = false, dictionary, lang }: CampaignApprovalProps) {
  const labels = dictionary.characters.approval;
  const [approval, setApproval] = useState<ApprovalState | null>(null);

  useEffect(() => {
    if (!sheetPlaintext || noApprovalNeeded) return;
    let active = true;
    void approvalState({ characterId: record.id, campaignId: campaign.id, ruleset: record.ruleset, ownerId: identity.userId, approvals }, sheetPlaintext).then(
      (state) => active && setApproval(state),
    );
    return () => {
      active = false;
    };
  }, [record, campaign.id, approvals, sheetPlaintext, identity.userId, noApprovalNeeded]);

  if (noApprovalNeeded) return <NoApprovalNeeded dictionary={dictionary} />;
  if (!approval || approval.kind === 'unread') return null;
  return <ApprovalStatus summary={approvalSummary(approval, labels, lang)} heading={labels.heading} />;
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
    <section className="p-5 rounded-xl border border-line realm-surface space-y-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 font-serif font-bold text-heading">
          <Icon name="users" className="text-accent" />
          {formatMessage(labels.heading, { campaign: campaign.title })}
        </h2>
        <p className="text-xs text-fg-muted">{labels.text}</p>
      </div>
      {toggles.map(({ share, ...text }) => {
        const key = shareKey(share);
        const missing = !record.sections[share.section];
        return (
          <Toggle
            key={key}
            checked={isShared(share)}
            disabled={busy !== null || missing}
            label={text.label}
            description={busy === key ? labels.saving : missing ? labels.noStory : text.hint}
            onChange={(on) => void change(share, on)}
          />
        );
      })}
      {error && <Alert tone="danger">{error}</Alert>}
    </section>
  );
}
