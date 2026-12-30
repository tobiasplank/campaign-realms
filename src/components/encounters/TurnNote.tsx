/**
 * Notes for the next turn (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
 * H, phase M8; redesign, stage 7): players write down what they plan for their
 * character and read it when the turn starts. It lives in the owner's play
 * state (`turnNote`), never in encounter events, so only the owner and the DM
 * roles the play state is shared with read it.
 */
import { useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import { setTurnNote, TURN_NOTE_MAX } from '../../lib/play/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import type { OwnPlay } from './CharacterLink';
import '../../styles/fight.css';

interface TurnNoteProps {
  dictionary: TranslationDictionary;
  play: OwnPlay;
  /** Set where several characters of the reader fight */
  name: string | null;
  /** Beside the turn, with a heading; otherwise one short line */
  wide: boolean;
  /** Its turn runs: the plan can be crossed off */
  active: boolean;
}

export default function TurnNote({ dictionary, play, name, wide, active }: TurnNoteProps) {
  const t = dictionary.encounters.run;
  const texts = t.turnNote;
  const stored = play.state.turnNote ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const heading = name === null ? dictionary.fightField.own.plan : formatMessage(dictionary.fightField.own.planOf, { name });
  // A plan crossed off or saved elsewhere (another tab, the sheet) ends the writing here
  useEffect(() => setDraft(null), [stored]);
  const writing = draft !== null;
  // The pencil that was pressed makes room for the field
  useEffect(() => {
    if (writing) place.current?.querySelector('textarea')?.focus();
  }, [writing]);
  const save = (text: string) => {
    play.update(setTurnNote(play.state, text));
    if (text.trim()) showToast(texts.saved);
    setDraft(null);
  };
  const pencil = (
    <Button className="realm-btn--icon" icon="pencil" aria-label={`${heading}: ${dictionary.fightField.own.editPlan}`} title={dictionary.fightField.own.editPlan} onClick={() => setDraft(stored)} />
  );
  if (draft !== null)
    return (
      <div ref={place} className="space-y-1.5" data-planned>
        <TextField label={name === null ? texts.label : heading} value={draft} onChange={setDraft} rows={2} maxLength={TURN_NOTE_MAX} hint={texts.hint} />
        <div className="flex flex-wrap gap-x-5">
          <Button size="sm" icon="check" onClick={() => save(draft)}>
            {texts.save}
          </Button>
          {stored && (
            <Button size="sm" onClick={() => save('')}>
              {texts.clear}
            </Button>
          )}
          <Button size="sm" onClick={() => setDraft(null)}>
            {dictionary.ui.cancel}
          </Button>
        </div>
      </div>
    );
  const done =
    active &&
    stored &&
    (wide ? (
      <Button size="sm" icon="check" onClick={() => save('')}>
        {texts.done}
      </Button>
    ) : (
      <Button className="realm-btn--icon" icon="check" aria-label={`${heading}: ${texts.done}`} title={texts.done} onClick={() => save('')} />
    ));
  if (!wide && !stored) return <Button className="realm-btn--icon" icon="notebook" aria-label={`${heading}: ${dictionary.fightField.own.editPlan}`} title={heading} onClick={() => setDraft('')} />;
  return wide ? (
    <section aria-label={heading}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="realm-fight-heading">{heading}</h3>
        {pencil}
      </div>
      <p className={stored ? 'whitespace-pre-wrap break-words text-sm text-fg' : 'text-sm text-fg-secondary'}>{stored || dictionary.fightField.own.noPlan}</p>
      {done}
    </section>
  ) : (
    <div className="flex items-center gap-2" role="group" aria-label={heading} data-planned>
      <Icon name="notebook" className="shrink-0 text-gold" />
      <p className="min-w-0 flex-1 break-words text-sm">{stored}</p>
      {done}
      {pencil}
    </div>
  );
}
