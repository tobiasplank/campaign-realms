/**
 * "Ask for a roll" above the cockpit's chat (DM roles): the button and what
 * came back of the last rolls asked for, each with who still waits, the
 * totals and whether they are enough. The rolls themselves stand in the chat.
 */
import { useCallback, useMemo, useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/askRolls';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import type { Identity } from '../../../lib/crypto/identity';
import type { StreamRoll } from '../../../lib/campaign/rollStream';
import { checkEntries } from '../../../lib/encounters/checks';
import type { AskAnswer, AskedCheck, AskedPerson } from '../../../lib/play/askedChecks';
import { SKILL_ABILITY } from '../../../lib/srd/vocabulary';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useAskedChecks } from './useAskedChecks';

const AskRollDialog = later(() => import('./AskRollDialog'));

interface AskRollsProps {
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  userId: string;
  identity: Identity;
  rolls: readonly StreamRoll[];
}

export default function AskRolls({ dictionary, lang, campaignId, userId, identity, rolls }: AskRollsProps) {
  const t = dictionary.askRolls;
  const { play } = dictionary.characters;
  const [choosing, setChoosing] = useState(false);
  const checks = useMemo(() => checkEntries(null, dictionary, SKILL_ABILITY, lang), [dictionary, lang]);
  /** The roll's text as the sheet writes it */
  const labels = useMemo(
    () => new Map(checks.map(({ key, kind, name }) => [key, kind === 'save' ? formatMessage(play.saveLabel, { ability: name }) : kind === 'check' ? formatMessage(play.checkLabel, { ability: name }) : name])),
    [checks, play],
  );
  const labelOf = useCallback((check: string) => labels.get(check) ?? check, [labels]);
  const asking = useAskedChecks({ campaignId, userId, identity, lang, rolls, choosing });

  return (
    <div className="space-y-2">
      <Button size="sm" variant="secondary" icon="dices" fullWidth className="justify-center" onClick={() => setChoosing(true)}>
        {t.open}
      </Button>
      {asking.asked.length > 0 && (
        <ul className="max-h-36 space-y-2 overflow-y-auto" aria-label={t.asked}>
          {asking.asked.map((asked) => (
            <li key={asked.people[0].requestId}>
              <Answers dictionary={dictionary} title={asked.dc === null ? labelOf(asked.check) : formatMessage(t.askedDc, { check: labelOf(asked.check), dc: asked.dc })} asked={asked} asking={asking} />
            </li>
          ))}
        </ul>
      )}
      {choosing && <AskRollDialog dictionary={dictionary} lang={lang} campaignId={campaignId} identity={identity} checks={checks} labelOf={labelOf} asking={asking} onClose={() => setChoosing(false)} />}
    </div>
  );
}

function Answers({ dictionary, title, asked, asking }: { dictionary: TranslationDictionary; title: string; asked: AskedCheck; asking: ReturnType<typeof useAskedChecks> }) {
  const t = dictionary.askRolls;
  const nameOf = (person: AskedPerson) => asking.people?.find(({ id }) => id === person.characterId)?.name ?? t.someone;
  const withdraw = (person: AskedPerson) =>
    asking.withdraw(person).catch((err: unknown) => {
      console.error('[ask-rolls] Withdrawing a roll failed:', err);
      showToast(t.withdrawFailed, 'danger');
    });
  return (
    <section className="rounded-lg border border-line-subtle bg-surface px-2.5 py-2 text-xs" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="min-w-0 break-words font-semibold text-heading">{title}</h4>
        <Button size="sm" variant="ghost" icon="close" aria-label={formatMessage(t.dismiss, { check: title })} onClick={() => asking.dismiss(asked)} />
      </div>
      <ul className="space-y-1" aria-live="polite">
        {asked.people.map((person) => {
          const name = nameOf(person);
          const answer = asking.answers.get(person.requestId) ?? { kind: 'waiting' as const };
          return (
            <li key={person.requestId} className="flex min-h-6 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-fg">{name}</span>
              <Answer answer={answer} dictionary={dictionary} />
              {answer.kind === 'waiting' && <Button size="sm" variant="ghost" icon="close" aria-label={formatMessage(t.withdraw, { name })} onClick={() => void withdraw(person)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Answer({ answer, dictionary }: { answer: AskAnswer; dictionary: TranslationDictionary }) {
  const t = dictionary.askRolls;
  if (answer.kind === 'waiting')
    return (
      <span className="flex items-center gap-1 text-fg-secondary">
        <Icon name="hourglass" />
        {t.waiting}
      </span>
    );
  if (answer.kind === 'none' || answer.kind === 'declined') return <span className="text-fg-secondary">{answer.kind === 'none' ? t.noRoll : t.declined}</span>;
  if (answer.kind === 'fails')
    return (
      <span className="flex min-w-0 items-center gap-1 text-danger">
        <Icon name="close" />
        <span className="min-w-0 break-words">{formatMessage(t.missedBy, { reasons: answer.conditions.map((condition) => dictionary.vocabulary.conditions[condition]).join(', ') })}</span>
      </span>
    );
  return (
    <span className="flex items-center gap-1.5">
      {answer.made !== null && (
        <span className={`flex items-center gap-1 ${answer.made ? 'text-success' : 'text-danger'}`}>
          <Icon name={answer.made ? 'check' : 'close'} />
          {answer.made ? t.made : t.missed}
        </span>
      )}
      <strong className="tabular-nums text-heading">{answer.total}</strong>
    </span>
  );
}
