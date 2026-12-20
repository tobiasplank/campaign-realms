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

export function ApprovalLine({ state, dictionary, lang }: { state: ApprovalState; dictionary: TranslationDictionary; lang: string }) {
  const labels = dictionary.characters.approval;
  if (state.kind === 'pending') return <Alert tone="info">{labels.pending}</Alert>;
  const values = {
    name: state.approval.approver.name || labels.unknownApprover,
    date: new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(state.approval.approvedAt)),
  };
  if (state.kind === 'changed') return <Alert tone="warning">{formatMessage(labels.changed, values)}</Alert>;
  // Approved needs no action: a quiet line instead of a status banner.
  return (
    <p className="flex items-center gap-1.5 text-2xs text-fg-muted">
      <Icon name="check-circle" className="text-success" />
      {state.selfApproved ? labels.selfApproved : formatMessage(labels.approved, values)}
    </p>
  );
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

  let line: { icon: IconName; tone: string; text: string } | null = null;
  if (noApprovalNeeded) line = { icon: 'check-circle', tone: 'text-success', text: labels.notNeeded };
  else if (approval?.kind === 'pending') line = { icon: 'clock', tone: 'text-warning', text: labels.pending };
  else if (approval) {
    const values = {
      name: approval.approval.approver.name || labels.unknownApprover,
      date: new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(approval.approval.approvedAt)),
    };
    line =
      approval.kind === 'changed'
        ? { icon: 'alert-circle', tone: 'text-warning', text: formatMessage(labels.changed, values) }
        : { icon: 'check-circle', tone: 'text-success', text: approval.selfApproved ? labels.selfApproved : formatMessage(labels.approved, values) };
  }
  if (!line) return null;
  return (
    <p className="flex items-center gap-1.5 text-2xs text-fg-muted" title={labels.heading}>
      <Icon name={line.icon} className={line.tone} />
      <span>
        <span className="sr-only">{labels.heading}: </span>
        {line.text}
      </span>
    </p>
  );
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
