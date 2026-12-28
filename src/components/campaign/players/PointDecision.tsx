/**
 * The only open point of a sheet for a DM role: the card the player sees
 * too, with a proposal to send or the sheet to allow as it is, and what
 * became of it. Several points go through the wizard (CharacterTakeover.tsx).
 */
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import PointCard from '../../character/PointCard';
import type { BuildChange } from '../../../lib/rules/srd521/proposals';
import { formatMessage } from '../../../lib/ui/format';
import { ProblemChoice, useProposedIncreases, type ProblemChoiceProps } from './ProblemStep';
import type { ProblemText } from './problemText';

export type PointAction = 'send' | 'allow' | 'withdraw';

interface PointDecisionProps extends Omit<ProblemChoiceProps, 'question'> {
  about: ProblemText;
  player: string;
  /** What the player has in front of them; null while nothing is sent */
  sent: string | null;
  /** The player's answer to the last proposal, with what they wrote */
  declined: { comment: string } | null;
  busy: PointAction | null;
  error: string | null;
  onSend: (change: BuildChange, comment: string) => void;
  onAllow: () => void;
  onWithdraw: () => void;
}

export default function PointDecision({ about, player, sent, declined, busy, error, onSend, onAllow, onWithdraw, ...choice }: PointDecisionProps) {
  const { target, item, session, labels, dictionary, lang } = choice;
  const t = dictionary.takeover.card;
  const question = useProposedIncreases(session, item);
  const failure = error && <Alert tone="danger">{error}</Alert>;

  if (sent !== null) {
    return (
      <PointCard settled title={formatMessage(t.sent, { player })} text={formatMessage(item?.change.kind === 'note' ? t.sentAsk : t.sentText, { player })}>
        <p className="text-sm font-semibold text-fg">{sent}</p>
        {failure}
        <Button variant="secondary" icon="close" busy={busy === 'withdraw'} disabled={busy !== null} onClick={onWithdraw}>
          {t.withdraw}
        </Button>
      </PointCard>
    );
  }

  // Where no score has room, the player changes the sheet first
  const ask = question.stuck ? dictionary.takeover.points.ask.change : about.ask;
  const asks = target.kind === 'note' || (target.kind === 'increases' && question.stuck !== null);
  // One way left needs no pick of its own
  const change: BuildChange | null = asks ? { kind: 'note' } : target.kind === 'increases' ? question.value && { kind: 'background-bonus', bonus: question.value } : item && item.change.kind !== 'note' ? item.change : null;
  const misfits = new Intl.ListFormat(lang).format(question.repair.misfits.map(({ ability }) => labels.ability(ability)));

  return (
    <>
      {declined && (
        <Alert tone="info">
          {[formatMessage(t.declined, { player }), declined.comment].filter(Boolean).join(': ')}
        </Alert>
      )}
      <PointCard title={about.headline} text={[about.text, about.meaning].filter(Boolean).join(' ')}>
        <ProblemChoice {...choice} question={question} />
        {failure}
        <div className="space-y-2">
          <Button variant="primary" icon="send" busy={busy === 'send'} disabled={!change || busy !== null} onClick={() => change && onSend(change, asks ? ask : (item?.comment ?? ''))}>
            {change ? formatMessage(asks ? t.askPlayer : t.propose, { player }) : target.kind === 'increases' ? dictionary.characters.increases.pickFirst : t.chooseFirst}
          </Button>
          <p className="text-xs text-fg-muted">{formatMessage(asks ? t.askHint : t.proposeHint, { player })}</p>
        </div>
        {about.keepable && (
          <div className="space-y-2 border-t border-line-subtle pt-4">
            <Button variant="secondary" icon="check" busy={busy === 'allow'} disabled={busy !== null} onClick={onAllow}>
              {target.kind === 'increases' && misfits ? formatMessage(t.allowIncreases, { abilities: misfits }) : t.allow}
            </Button>
            <p className="text-xs text-fg-muted">{t.allowHint}</p>
          </div>
        )}
      </PointCard>
    </>
  );
}
