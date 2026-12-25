/**
 * Reaction prompt (plan 20261215_plan_encounter_gui.md, G5): asks a player
 * whether its attacked character reacts, with the reactions the sheet offers
 * and the time left. Choosing opens the action panel with the choice; no
 * answer in time means no reaction.
 */
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { Say } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import type { ReactionTrigger } from '../../lib/encounters/reactions';
import '../../styles/fight.css';

interface ReactionPromptProps {
  dictionary: TranslationDictionary;
  trigger: ReactionTrigger;
  say: Say;
  /** Names of the reaction spells the character can cast */
  spells: readonly string[];
  /** Class features the character can use as its Reaction (attacks only) */
  features: readonly { key: string; name: string }[];
  secondsLeft: number;
  onChoose: (choice?: { spell: string } | { feature: string }) => void;
  onDismiss: () => void;
}

export default function ReactionPrompt({ dictionary, trigger, say, spells, features, secondsLeft, onChoose, onDismiss }: ReactionPromptProps) {
  const t = dictionary.encounters.run.reactPrompt;
  const what = say(trigger.kind === 'save' ? t.saving : t.attacked, { target: trigger.target, actor: trigger.actor }, { action: trigger.name });
  return (
    <section className="realm-reaction-prompt" aria-labelledby={`reaction-${trigger.key}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p id={`reaction-${trigger.key}`} role="alert" className="flex min-w-0 items-start gap-2 text-sm font-semibold text-heading">
          <Icon name="zap" className="mt-0.5 shrink-0 text-gold" />
          <span className="min-w-0 break-words">
            {what} {t.question}
          </span>
        </p>
        <span className="realm-reaction-prompt__time">{formatMessage(t.left, { count: secondsLeft })}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {spells.map((name) => (
          <Button key={name} size="sm" icon="wand" onClick={() => onChoose({ spell: name })}>
            {formatMessage(t.cast, { name })}
          </Button>
        ))}
        {features.map((feature) => (
          <Button key={feature.key} size="sm" icon="shield" onClick={() => onChoose({ feature: feature.key })}>
            {formatMessage(t.use, { name: feature.name })}
          </Button>
        ))}
        <Button size="sm" variant={spells.length + features.length > 0 ? 'secondary' : 'primary'} icon="zap" onClick={() => onChoose()}>
          {t.other}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          {t.none}
        </Button>
      </div>
    </section>
  );
}
