/**
 * Reaction prompt (plan 20261215_plan_encounter_gui.md, G5): asks a player
 * whether its attacked character reacts, with the reactions the sheet offers
 * and the time left. Choosing opens the action panel with the choice; no
 * answer in time means no reaction.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { Say } from '../../lib/ui/address';
import { formatMessage } from '../../lib/ui/format';
import type { ReactionTrigger } from '../../lib/encounters/reactions';
import { isInField } from '../../lib/ui/occupied';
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
  const place = useRef<HTMLElement>(null);
  // Time is short: the keyboard goes on from here, unless somebody is writing or choosing
  useEffect(() => {
    if (!isInField()) place.current?.focus();
  }, []);
  const [whole] = useState(secondsLeft);
  const named = spells.length + features.length > 0;
  return (
    <section ref={place} tabIndex={-1} className="realm-reaction-prompt" aria-labelledby={`reaction-${trigger.key}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={`reaction-${trigger.key}`} className="realm-fight-heading realm-fight-heading--action">
          {t.question}
        </h3>
        <span className="shrink-0 text-2xs text-fg-secondary">{formatMessage(t.left, { count: secondsLeft })}</span>
      </div>
      <span className="realm-reaction-prompt__time" style={{ '--realm-time-share': whole > 0 ? secondsLeft / whole : 0 } as CSSProperties} aria-hidden="true" />
      <p role="alert" className="break-words text-sm">
        {what}
      </p>
      <div className="realm-reaction-prompt__ways mx-auto flex w-full max-w-md flex-col items-stretch gap-1">
        {spells.map((name, index) => (
          <Button key={name} variant={index === 0 ? 'primary' : undefined} fullWidth className="realm-btn--wraps" icon="wand" onClick={() => onChoose({ spell: name })}>
            {formatMessage(t.cast, { name })}
          </Button>
        ))}
        {features.map((feature, index) => (
          <Button key={feature.key} variant={spells.length === 0 && index === 0 ? 'primary' : undefined} fullWidth className="realm-btn--wraps" icon="shield" onClick={() => onChoose({ feature: feature.key })}>
            {formatMessage(t.use, { name: feature.name })}
          </Button>
        ))}
        <Button variant={named ? undefined : 'primary'} fullWidth icon="zap" onClick={() => onChoose()}>
          {named ? t.other : t.react}
        </Button>
        <Button fullWidth onClick={onDismiss}>
          {t.none}
        </Button>
      </div>
    </section>
  );
}
