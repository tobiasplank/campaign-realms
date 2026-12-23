/**
 * A DM role assigns a companion to a player's character (plan sheet tabs,
 * section 8.2). The sheet is encrypted and signed by the player, so the DM
 * can't write it: the companion goes out as a proposal item the player
 * accepts or declines (ProposalPanel). An open takeover draft gets the item
 * added and stays a draft; otherwise the proposal is sent right away.
 */
import { useState } from 'react';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import type { Identity } from '../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { fetchProposal, openProposalAsDm, saveProposal } from '../../lib/characters/proposals';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { newItemId, PROPOSAL_LIMITS, PROPOSAL_VERSION, type DmProposal, type ProposalItem } from '../../lib/rules/srd521/proposals';
import { showToast } from '../../lib/ui/toast';
import { CompanionPicker } from './sheet/CompanionsTab';

interface AssignCompanionProps {
  record: CampaignCharacterRecord;
  identity: Identity;
  dictionary: TranslationDictionary;
  lang: string;
  onDone: () => void;
}

export default function AssignCompanion({ record, identity, dictionary, lang, onDone }: AssignCompanionProps) {
  const t = dictionary.characters.companions;
  const [comment, setComment] = useState('');

  const assign = async (creature: string, name: string) => {
    const campaignId = record.campaignId;
    const ctx = { characterId: record.id, campaignId };
    const keys = await ensureCampaignKeys(campaignId, identity);
    const response = await fetchProposal(campaignId, record.id);
    const opened = await openProposalAsDm(response, ctx, keys);
    const item: ProposalItem = { id: newItemId(), label: t.assignLabel.slice(0, PROPOSAL_LIMITS.label), change: { kind: 'companion', creature, name }, comment: comment.trim() };
    // Points the player hasn't answered yet stay; an answered proposal is replaced
    const open = opened && (opened.status === 'draft' || opened.status === 'sent') && opened.proposal.items.length < PROPOSAL_LIMITS.items;
    const proposal: DmProposal = open
      ? { ...opened.proposal, items: [...opened.proposal.items, item] }
      : { version: PROPOSAL_VERSION, items: [item], message: '' };
    const status = open && opened.status === 'draft' ? 'draft' : 'sent';
    await saveProposal(response, ctx, keys, identity, proposal, status, opened?.key ?? null);
    showToast(status === 'draft' ? t.assignedDraft : t.assigned);
    onDone();
  };

  return (
    <CompanionPicker
      dictionary={dictionary}
      lang={lang}
      hint={t.assignHint}
      submitLabel={t.assignSend}
      onSubmit={assign}
      failedText={t.assignFailed}
      extra={<TextField label={t.assignComment} value={comment} onChange={setComment} rows={2} maxLength={PROPOSAL_LIMITS.comment} />}
    />
  );
}
