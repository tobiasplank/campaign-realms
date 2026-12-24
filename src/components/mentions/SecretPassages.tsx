/**
 * Secret passages of a text in an editor (phase Q2, also the journal in
 * J3): the state of the passages, the drawer to edit one and the
 * `EditorSecrets` for MentionTextEditor. Storing is the caller's job
 * (`saveFragments` in src/lib/textFragments).
 */
import { useMemo, useState, type ReactElement } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import DetailDrawer from '../base/DetailDrawer';
import TextField from '../base/TextField';
import AudiencePicker, { type AudienceOptions } from '../codex/AudiencePicker';
import MentionField from './MentionField';
import type { EditorSecrets } from './MentionTextEditor';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/codex';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { formatMessage } from '../../lib/ui/format';
import { FRAGMENT_LIMITS, revealPassage, veilToken, type VeilHints } from '../../lib/textFragments/fragment';
import type { FragmentDraft, OpenFragment } from '../../lib/textFragments';

interface Editing {
  id: string;
  /** New passage: where its token goes */
  place?: (id: string) => void;
  audience: string;
  text: string;
  veiled: boolean;
  hint: string;
}

export interface SecretPassagesState {
  drafts: FragmentDraft[];
  hints: VeilHints;
  secrets: EditorSecrets;
  drawer: ReactElement;
}

/**
 * `text` / `setText` are the main text, so revealing or removing a passage
 * can change it. `labelOf` names an audience key.
 */
export function useSecretPassages(options: {
  dictionary: TranslationDictionary;
  initial: readonly OpenFragment[];
  /** Passages that are not stored yet (a copy or a template), instead of `initial` */
  initialDrafts?: readonly FragmentDraft[];
  initialHints: VeilHints | undefined;
  audiences: AudienceOptions;
  labelOf: (audience: string) => string;
  text: string;
  setText: (text: string) => void;
  /** Replaces the intro of the drawer and the hint below the audience (the journal names the author) */
  intro?: string;
  audienceHint?: string;
}): SecretPassagesState {
  const t = options.dictionary.secretPassages;
  const [drafts, setDrafts] = useState<FragmentDraft[]>(() => options.initialDrafts ? [...options.initialDrafts] : options.initial.map((fragment) => ({ id: fragment.id, audience: fragment.payload.audience, text: fragment.payload.text })));
  const [hints, setHints] = useState<VeilHints>(() => ({ ...(options.initialHints ?? {}) }));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState(false);
  const { labelOf } = options;

  const secrets = useMemo<EditorSecrets>(
    () => ({
      buttonLabel: t.button,
      chipLabel: (id) => {
        const draft = drafts.find((entry) => entry.id === id);
        return draft ? formatMessage(t.chip, { audience: labelOf(draft.audience) }) : t.chipUnknown;
      },
      onRequest: (selected, place) => {
        setError(false);
        setEditing({ id: uuidV7(), place, audience: 'gm', text: selected, veiled: false, hint: '' });
      },
      onEdit: (id) => {
        const draft = drafts.find((entry) => entry.id === id);
        if (!draft) return;
        setError(false);
        setEditing({ id, audience: draft.audience, text: draft.text, veiled: id in hints, hint: hints[id] ?? '' });
      },
    }),
    [drafts, hints, labelOf, t],
  );

  const close = () => setEditing(null);
  const apply = () => {
    if (!editing) return;
    if (!editing.text.trim()) {
      setError(true);
      return;
    }
    const draft: FragmentDraft = { id: editing.id, audience: editing.audience, text: editing.text.trim() };
    setDrafts((list) => [...list.filter((entry) => entry.id !== draft.id), draft]);
    setHints((current) => {
      const next = { ...current };
      if (editing.veiled) next[editing.id] = editing.hint.trim().slice(0, FRAGMENT_LIMITS.hint);
      else delete next[editing.id];
      return next;
    });
    editing.place?.(editing.id);
    close();
  };
  const reveal = () => {
    if (!editing) return;
    options.setText(revealPassage(options.text, editing.id, editing.text.trim()));
    forget(editing.id);
  };
  const remove = () => {
    if (!editing) return;
    options.setText(options.text.split(veilToken(editing.id)).join(''));
    forget(editing.id);
  };
  const forget = (id: string) => {
    setDrafts((list) => list.filter((entry) => entry.id !== id));
    setHints((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    close();
  };

  const isNew = Boolean(editing?.place);
  const drawer = (
    <DetailDrawer
      open={editing !== null}
      title={t.title}
      onClose={close}
      closeLabel={t.close}
      footer={
        editing && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" icon="check" onClick={apply}>
              {t.apply}
            </Button>
            {!isNew && (
              <>
                <Button type="button" variant="secondary" icon="eye" onClick={reveal}>
                  {t.reveal}
                </Button>
                <Button type="button" variant="danger" icon="trash" onClick={remove}>
                  {t.remove}
                </Button>
              </>
            )}
            <Button type="button" variant="ghost" onClick={close}>
              {t.cancel}
            </Button>
          </div>
        )
      }
    >
      {editing && (
        <div className="space-y-4">
          <p className="text-2xs text-fg-muted">{options.intro ?? t.intro}</p>
          {error && <Alert tone="danger">{t.empty}</Alert>}
          <MentionField label={t.text} value={editing.text} onChange={(text) => setEditing({ ...editing, text })} maxLength={FRAGMENT_LIMITS.text} compact />
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-fg-secondary">{t.audience}</p>
            <AudiencePicker value={editing.audience} onChange={(audience) => setEditing({ ...editing, audience })} options={options.audiences} t={options.dictionary.codex.audience} hint={options.audienceHint} />
          </div>
          <Checkbox label={t.veil} description={editing.veiled ? undefined : t.veilHint} checked={editing.veiled} onChange={(veiled) => setEditing({ ...editing, veiled })} />
          {editing.veiled && <TextField label={t.hint} value={editing.hint} onChange={(hint) => setEditing({ ...editing, hint })} maxLength={FRAGMENT_LIMITS.hint} hint={t.hintHint} />}
          {!isNew && <p className="text-2xs text-fg-muted">{t.revealHint}</p>}
        </div>
      )}
    </DetailDrawer>
  );

  return { drafts, hints, secrets, drawer };
}
