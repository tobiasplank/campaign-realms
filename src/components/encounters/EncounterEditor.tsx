/**
 * Editor of a prepared encounter (phase P5c): name, notes and the
 * participants with their count and side. Saved as DM-only campaign content.
 */
import { useMemo, useState, type ReactNode } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import NumberStepper from '../base/NumberStepper';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import {
  buildEncounterPayload,
  defaultSide,
  ENCOUNTER_NAME_MAX,
  ENCOUNTER_NOTES_MAX,
  ENCOUNTER_PARTICIPANTS_MAX,
  ENCOUNTER_SIDES,
  isCountable,
  PARTICIPANT_COUNT_MAX,
  participantKey,
  type EncounterPayload,
  type EncounterSide,
  type ParticipantSource,
  type PreparedParticipant,
} from '../../lib/encounters/prepared';
import { sourceKey, type SourceOption } from '../../lib/encounters/sources';
import ParticipantPicker from './ParticipantPicker';

interface EncounterEditorProps {
  dictionary: TranslationDictionary;
  initial: EncounterPayload | null;
  options: Record<ParticipantSource, SourceOption[]>;
  nameOf: (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => string;
  busy: boolean;
  onSave: (payload: EncounterPayload) => void;
  onCancel: () => void;
  /** Quick encounters start instead of saving */
  saveLabel?: string;
  /** Shown above the buttons (start options of quick encounters) */
  extra?: ReactNode;
}

export default function EncounterEditor({ dictionary, initial, options, nameOf, busy, onSave, onCancel, saveLabel, extra }: EncounterEditorProps) {
  const t = dictionary.encounters;
  const [name, setName] = useState(initial?.name ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [participants, setParticipants] = useState<PreparedParticipant[]>(initial?.participants ?? []);
  const [showErrors, setShowErrors] = useState(false);

  const taken = useMemo(() => new Set(participants.filter((item) => !isCountable(item.source)).map((item) => sourceKey(item.source, item.ref))), [participants]);
  const sideOptions = ENCOUNTER_SIDES.map((side) => ({ value: side, label: t.sides[side] }));
  const full = participants.length >= ENCOUNTER_PARTICIPANTS_MAX;

  const add = (option: SourceOption) => {
    if (full) return;
    setParticipants((current) => {
      // A second pick of the same monster raises its count
      const same = isCountable(option.source) ? current.find((item) => item.source === option.source && item.ref === option.ref && !item.label) : undefined;
      if (same) return current.map((item) => (item === same ? { ...item, count: Math.min(PARTICIPANT_COUNT_MAX, item.count + 1) } : item));
      return [...current, { key: participantKey(), source: option.source, ref: option.ref, count: 1, side: defaultSide(option.source) }];
    });
  };
  const update = (key: string, change: Partial<PreparedParticipant>) => setParticipants((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));
  const remove = (key: string) => setParticipants((current) => current.filter((item) => item.key !== key));

  const save = () => {
    const payload = buildEncounterPayload({ name, notes, participants });
    if (!payload) {
      setShowErrors(true);
      return;
    }
    onSave(payload);
  };

  return (
    <div className="space-y-5">
      <TextField
        label={t.name}
        value={name}
        onChange={setName}
        maxLength={ENCOUNTER_NAME_MAX}
        required
        placeholder={t.namePlaceholder}
        error={showErrors && !name.trim() ? t.nameRequired : undefined}
      />
      <TextField label={t.notes} value={notes} onChange={setNotes} rows={3} maxLength={ENCOUNTER_NOTES_MAX} placeholder={t.notesPlaceholder} hint={t.notesHint} />

      <section className="space-y-3" aria-labelledby="encounter-participants">
        <h2 id="encounter-participants" className="font-serif text-lg font-semibold text-heading">
          {t.participants}
        </h2>
        {participants.length === 0 ? (
          <p className="text-sm text-fg-muted">{t.noParticipants}</p>
        ) : (
          <ul className="space-y-2">
            {participants.map((item) => (
              <li key={item.key} className="flex flex-wrap items-end gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2">
                <div className="min-w-40 flex-1">
                  <p className="text-sm font-semibold text-fg">{nameOf(item)}</p>
                  <p className="text-2xs text-fg-muted">{t.sourceNames[item.source]}</p>
                </div>
                {isCountable(item.source) && (
                  <NumberStepper
                    value={item.count}
                    min={1}
                    max={PARTICIPANT_COUNT_MAX}
                    onChange={(count) => update(item.key, { count })}
                    label={t.count}
                    decreaseLabel={t.countLess}
                    increaseLabel={t.countMore}
                    format={(value) => `× ${value}`}
                  />
                )}
                <SelectField<EncounterSide> label={t.side} value={item.side} options={sideOptions} onChange={(side) => update(item.key, { side })} className="w-40" />
                <Button size="sm" variant="ghost" icon="trash" onClick={() => remove(item.key)} aria-label={t.remove}>
                  {t.remove}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {full ? (
          <Alert tone="info">{t.participantsFull}</Alert>
        ) : (
          <ParticipantPicker t={t} ui={dictionary.ui} options={options} taken={taken} onAdd={add} />
        )}
      </section>

      {extra}

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" icon={saveLabel ? 'swords' : 'save'} busy={busy} onClick={save}>
          {saveLabel ?? t.save}
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
