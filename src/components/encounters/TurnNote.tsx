/**
 * Notes for the next turn (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
 * H, phase M8): outside their turn players write down what they plan for
 * their character; the note shows when the turn starts and is cleared there.
 * It lives in the owner's play state (`turnNote`), never in encounter
 * events, so only the owner and the DM roles the play state is shared with
 * read it.
 */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { setTurnNote, TURN_NOTE_MAX } from '../../lib/play/state';
import { showToast } from '../../lib/ui/toast';
import type { OwnPlay } from './CharacterLink';

interface TurnNoteProps {
  dictionary: TranslationDictionary;
  play: OwnPlay;
}

/** Writing the note outside the turn */
export function TurnNoteEditor({ dictionary, play }: TurnNoteProps) {
  const t = dictionary.encounters.run.turnNote;
  const stored = play.state.turnNote ?? '';
  const [draft, setDraft] = useState(stored);
  // A note saved or cleared elsewhere (another tab, the turn view) replaces the draft
  useEffect(() => setDraft(stored), [stored]);
  const changed = draft.trim() !== stored;
  const save = (text: string) => {
    play.update(setTurnNote(play.state, text));
    if (text.trim()) showToast(t.saved);
  };
  return (
    <div className="mt-2 space-y-1.5">
      <TextField label={t.label} value={draft} onChange={setDraft} rows={2} maxLength={TURN_NOTE_MAX} hint={t.hint} />
      {(changed || stored) && (
        <div className="flex flex-wrap gap-2">
          {changed && (
            <Button size="sm" variant="secondary" icon="notebook" onClick={() => save(draft)}>
              {t.save}
            </Button>
          )}
          {stored && (
            <Button size="sm" variant="ghost" onClick={() => save('')}>
              {t.clear}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** The note when the turn starts, with a button that clears it */
export function TurnNoteReminder({ dictionary, play }: TurnNoteProps) {
  const t = dictionary.encounters.run.turnNote;
  const note = play.state.turnNote;
  if (!note) return null;
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-lg border border-line-gold bg-surface-sunken px-3 py-2">
      <Icon name="notebook" className="mt-0.5 text-gold" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-fg">{t.heading}</p>
        <p className="whitespace-pre-wrap break-words text-sm text-fg-secondary">{note}</p>
      </div>
      <Button size="sm" variant="ghost" icon="check" onClick={() => play.update(setTurnNote(play.state, ''))}>
        {t.done}
      </Button>
    </div>
  );
}
