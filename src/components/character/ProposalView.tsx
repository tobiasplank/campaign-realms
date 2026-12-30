/**
 * What a proposal says and how its player answered, for DM roles (plan
 * section 7.11). Proposals come from the assistant and from assigned
 * companions; here a DM role reads one and takes it back.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterEdits';
import '../../i18n/parts/characters';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { closeProposal, fetchProposal, markAnswersSeen, openProposalAsDm, saveProposal, type OpenProposal } from '../../lib/characters/proposals';
import type { ProposalStatus } from '../../lib/characters/proposalWire';
import type { Identity } from '../../lib/crypto/identity';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { showToast } from '../../lib/ui/toast';
import type { RulesLabels } from './labels';
import { changeTitle, describeChange, proposalSteps, stepBuilds } from './proposalText';
import { useCreatureNames } from './sheet/useCreatureNames';

export interface ProposalViewProps {
  campaignId: string;
  characterId: string;
  /** Status and revision the page knows */
  status: ProposalStatus;
  revision: number;
  identity: Identity;
  build: CharacterBuild;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  onClosed: () => void;
}

type State = { kind: 'loading' } | { kind: 'unreadable' } | { kind: 'open'; opened: OpenProposal };

export default function ProposalView({ campaignId, characterId, status, revision, identity, build, content, labels, dictionary, lang, onClosed }: ProposalViewProps) {
  const t = dictionary.characterEdits.proposal;
  const ctx = useMemo(() => ({ characterId, campaignId }), [characterId, campaignId]);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([ensureCampaignKeys(campaignId, identity), fetchProposal(campaignId, characterId)])
      .then(([keys, response]) => openProposalAsDm(response, ctx, keys))
      .then((opened) => {
        if (!active) return;
        setState(opened ? { kind: 'open', opened } : { kind: 'unreadable' });
        // Without this mark the answers only go on waiting under "Needs you"
        if (opened?.status === 'answered' && opened.answers) markAnswersSeen(ctx, opened.revision).catch((err) => console.warn('[proposals] Marking the answers as seen failed:', err));
      })
      .catch((err) => {
        console.error('[proposals] Opening the proposal failed:', err);
        if (active) setState({ kind: 'unreadable' });
      });
    return () => {
      active = false;
    };
  }, [campaignId, characterId, ctx, identity, revision]);

  const opened = state.kind === 'open' ? state.opened : null;
  const steps = useMemo(() => (opened ? proposalSteps(build, opened.proposal.items) : []), [opened, build]);
  const creatureName = useCreatureNames(steps.some(({ item }) => item.change.kind === 'companion'), lang);
  // Answers to a former proposal say nothing about this one
  const answeredBefore = opened?.staleAnswers?.answers.some(({ id }) => opened.proposal.items.some((item) => item.id === id)) ?? false;
  const answers = new Map((opened?.answers?.answers ?? []).map((answer) => [answer.id, answer]));

  // Only a draft someone began and left can still be sent as it is
  const send = async () => {
    if (!opened) return;
    setBusy(true);
    try {
      const [keys, response] = await Promise.all([ensureCampaignKeys(campaignId, identity), fetchProposal(campaignId, characterId)]);
      if (response.proposal?.revision !== opened.revision) throw new Error('revision-conflict');
      await saveProposal(response, ctx, keys, identity, opened.proposal, 'sent', opened.key);
      showToast(t.sent);
      onClosed();
    } catch (err) {
      console.error('[proposals] Sending the draft failed:', err);
      showToast(t.withdrawFailed, 'danger');
      setBusy(false);
    }
  };

  const close = async () => {
    setBusy(true);
    try {
      // A sent one only while nobody answered it meanwhile
      await closeProposal(ctx, status === 'sent' ? revision : undefined);
      showToast(status === 'answered' ? t.closed : t.withdrawn);
      onClosed();
    } catch (err) {
      console.error('[proposals] Taking the proposal back failed:', err);
      showToast(t.withdrawFailed, 'danger');
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {state.kind === 'loading' && <Icon name="loader" className="animate-spin text-accent" />}
      {state.kind === 'unreadable' && <Alert tone="warning">{t.unreadable}</Alert>}
      {answeredBefore && <Alert>{t.stale}</Alert>}
      {opened?.proposal.message && <p className="font-serif text-lg leading-snug text-fg italic whitespace-pre-line">{opened.proposal.message}</p>}
      <ol className="realm-surface realm-list-rule px-4">
        {steps.map((step) => {
          const { item } = step;
          const answer = answers.get(item.id);
          return (
            <li key={item.id} className="space-y-1 py-3">
              <p className="text-2xs text-fg-secondary">{item.label || changeTitle(step, content, labels, dictionary)}</p>
              <p className="text-sm text-fg">{describeChange(item.change, stepBuilds(step, content), { dictionary, labels, creatureName, lang })}</p>
              {item.change.kind === 'story' && <p className="text-xs text-fg-secondary whitespace-pre-line">{item.change.text}</p>}
              {item.comment && <p className="font-serif text-base text-fg-secondary italic whitespace-pre-line">{item.comment}</p>}
              {answer && (
                <p className={`flex items-center gap-1.5 text-sm font-semibold ${answer.accepted ? 'text-gold' : 'text-fg-secondary'}`}>
                  <Icon name={answer.accepted ? 'check' : 'close'} />
                  {answer.accepted ? t.accepted : t.declined}
                </p>
              )}
              {answer?.comment && <p className="font-serif text-base text-fg-secondary italic whitespace-pre-line">{answer.comment}</p>}
            </li>
          );
        })}
      </ol>
      {state.kind !== 'loading' && (
        <div className="flex flex-wrap gap-3">
        {opened && status === 'draft' && opened.proposal.items.length > 0 && (
          <Button variant="primary" busy={busy} onClick={() => void send()}>
            {t.send}
          </Button>
        )}
        <ConfirmButton size="md" variant="secondary" tone={status === 'answered' ? undefined : 'danger-hover'} confirmLabel={status === 'answered' ? t.closeConfirm : t.withdrawConfirm} busy={busy} onConfirm={close}>
          {status === 'answered' ? t.close : t.withdraw}
        </ConfirmButton>
        </div>
      )}
    </div>
  );
}
