/**
 * Writing in the journal (redesign, plan 20261230_plan_redesign_foundation.md):
 * an entry of the party, a private one or the report of a session, as a page
 * of its own. DM roles hide passages of what the party reads and say whom an
 * entry is meant for.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { AudienceOptions } from '../codex/AudiencePicker';
import MentionField from '../mentions/MentionField';
import { useSecretPassages } from '../mentions/SecretPassages';
import WorldPicker from '../world/WorldPicker';
import type { Editing, JournalMember } from './JournalApp';
import '../../i18n/parts/codex';
import '../../i18n/parts/journal';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { ContentRequestError } from '../../lib/campaignContent/client';
import { playersUnread } from '../../lib/campaign/playersUnread';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { JOURNAL_LIMITS, authorChoices, authorKey, type JournalAuthor, type JournalAuthorMode, type JournalEntryPayload, type JournalPrivatePayload } from '../../lib/journal/entry';
import { keptHints, veilIdsOf, type FragmentDraft, type OpenFragment, type VeilHints } from '../../lib/textFragments';
import type { WorldGraph } from '../../lib/world';
import '../../styles/campaign.css';

const NONE = '';

export type SaveResult = { kind: 'party'; payload: JournalEntryPayload; fragments: FragmentDraft[] } | { kind: 'private'; payload: JournalPrivatePayload };

/** Secret passages in the editor: DM roles hide parts of party entries and session reports (phase J3) */
interface EntrySecrets {
  initial: readonly OpenFragment[];
  audiences: AudienceOptions;
  /** The entry's author (not this DM) reads every passage too */
  withAuthor: boolean;
  labelOf: (audience: string, withAuthor: boolean) => string;
}

/** Veil hints of the passages the text still holds */
function hintsFor(text: string, hints: VeilHints): { veils?: VeilHints } {
  const veils = keptHints(text, hints);
  return veils ? { veils } : {};
}

export default function JournalForm(props: {
  t: TranslationDictionary['journal'];
  editing: Editing;
  isDm: boolean;
  mode: JournalAuthorMode;
  ownCharacterIds: string[];
  names: ReadonlyMap<string, string>;
  members: JournalMember[];
  records: CampaignCharacterRecord[];
  sessionOptions: { value: string; label: string }[];
  defaultSessionId: string | null;
  world: WorldGraph | null;
  worldLabels: TranslationDictionary['world'];
  typeLabels: TranslationDictionary['codex']['types'];
  /** Current in-game date of the campaign calendar, if there is one */
  currentDate: string | null;
  /** Below the title: which journal it goes into, or the session of a report */
  subtitle: string;
  worldCreate?: Parameters<typeof WorldPicker>[0]['create'];
  secrets?: EntrySecrets;
  dictionary: TranslationDictionary;
  onCancel: () => void;
  onSave: (result: SaveResult) => Promise<void>;
}) {
  const { t, editing } = props;
  const partyEntry = editing.kind !== 'private' ? editing.entry : null;
  const privateEntry = editing.kind === 'private' ? editing.entry : null;
  const choices = authorChoices(props.mode, props.ownCharacterIds);
  const existingAuthor = partyEntry?.payload.author;
  const [title, setTitle] = useState(partyEntry?.payload.title ?? privateEntry?.payload.title ?? '');
  const [text, setText] = useState(partyEntry?.payload.text ?? privateEntry?.payload.text ?? '');
  const [author, setAuthor] = useState(existingAuthor ? authorKey(existingAuthor) : authorKey(choices[0]));
  const [sessionId, setSessionId] = useState(
    editing.kind === 'report' ? editing.sessionId : (partyEntry?.payload.sessionId ?? privateEntry?.payload.sessionId ?? (editing.entry ? null : props.defaultSessionId)) ?? NONE,
  );
  // New party entries start on the calendar's current date
  const [inGameDate, setInGameDate] = useState(partyEntry?.payload.inGameDate ?? (editing.kind !== 'private' && !editing.entry ? (props.currentDate ?? '') : ''));
  const [assignedUserId, setAssignedUserId] = useState(partyEntry?.payload.assignedUserId ?? NONE);
  const [assignedCharacterId, setAssignedCharacterId] = useState(partyEntry?.payload.assignedCharacterId ?? NONE);
  const [placeId, setPlaceId] = useState<string | null>(partyEntry?.payload.placeId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page begins anew with the form
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    top.current?.closest('form')?.scrollIntoView({ block: 'start' });
    top.current?.focus({ preventScroll: true });
  }, []);
  const secretConfig = props.secrets;
  const passageLabel = useMemo(() => (key: string) => secretConfig?.labelOf(key, secretConfig.withAuthor) ?? key, [secretConfig]);
  const passages = useSecretPassages({
    dictionary: props.dictionary,
    initial: secretConfig?.initial ?? [],
    initialHints: partyEntry?.payload.veils,
    audiences: secretConfig?.audiences ?? { parties: [], characters: [] },
    labelOf: passageLabel,
    text,
    setText,
    ...(secretConfig?.withAuthor ? { intro: t.secrets.intro, audienceHint: t.secrets.audienceHint } : {}),
  });
  // The author sees the DM's hidden passages of their own entry
  const hasHidden = !props.isDm && !!partyEntry && veilIdsOf(partyEntry.payload.text).length > 0;

  const authorOptions = (existingAuthor && !choices.some((choice) => authorKey(choice) === authorKey(existingAuthor)) ? [existingAuthor, ...choices] : choices).map((choice: JournalAuthor) => ({
    value: authorKey(choice),
    label: choice.kind === 'player' ? t.form.asPlayer : (props.names.get(choice.characterId) ?? t.unknownCharacter),
  }));
  const sessionOptions = [{ value: NONE, label: t.form.noSession }, ...props.sessionOptions];

  const submit = async () => {
    setError(null);
    const cleanTitle = title.trim();
    const cleanText = text.trim();
    if (editing.kind !== 'report' && !cleanTitle && !cleanText) return setError(t.form.empty);
    if (editing.kind === 'party' && !cleanTitle) return setError(t.form.empty);
    if (cleanText.length > JOURNAL_LIMITS.text || cleanTitle.length > JOURNAL_LIMITS.title) return setError(t.form.tooLong);
    const chosen = authorOptions.find((option) => option.value === author)?.value ?? 'player';
    const authorValue: JournalAuthor = chosen.startsWith('character:') ? { kind: 'character', characterId: chosen.slice('character:'.length) } : { kind: 'player' };
    setBusy(true);
    try {
      if (editing.kind === 'private') {
        await props.onSave({ kind: 'private', payload: { v: 1, title: cleanTitle, text: cleanText, sessionId: sessionId || null } });
      } else {
        await props.onSave({
          kind: 'party',
          payload: {
            v: 1,
            type: editing.kind === 'report' ? 'session' : 'entry',
            title: cleanTitle,
            text: cleanText,
            author: editing.kind === 'report' ? (partyEntry?.payload.author ?? { kind: 'player' }) : authorValue,
            sessionId: sessionId || null,
            inGameDate: inGameDate.trim(),
            assignedUserId: props.isDm ? assignedUserId || null : (partyEntry?.payload.assignedUserId ?? null),
            assignedCharacterId: props.isDm ? assignedCharacterId || null : (partyEntry?.payload.assignedCharacterId ?? null),
            ...(placeId ? { placeId } : {}),
            ...(secretConfig ? hintsFor(cleanText, passages.hints) : {}),
          },
          fragments: secretConfig ? passages.drafts : [],
        });
      }
    } catch (err) {
      setError(err instanceof ContentRequestError && err.status === 429 ? t.comments.rateLimited : t.saveFailed);
      setBusy(false);
    }
  };

  const fresh = editing.entry === null;
  const heading = editing.kind === 'report' ? (fresh ? t.sessions.writeReport : t.sessions.changeReport) : editing.kind === 'private' ? (fresh ? t.form.createPrivate : t.form.editPrivate) : fresh ? t.form.createTitle : t.form.editTitle;

  return (
    <form
      className="scroll-mt-24 space-y-8"
      data-own-head
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header className="realm-on-picture space-y-1">
        <Button type="button" variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={props.onCancel} disabled={busy}>
          {t.form.cancel}
        </Button>
        <h1 ref={top} tabIndex={-1} className="realm-module-header__title">{heading}</h1>
        <p>{props.subtitle}</p>
      </header>
      <div className="max-w-3xl space-y-6">
        {error && <Alert tone="danger">{error}</Alert>}
        {editing.kind !== 'report' && <TextField label={t.form.title} value={title} onChange={setTitle} maxLength={JOURNAL_LIMITS.title} required={editing.kind === 'party'} />}
        {hasHidden && <Alert tone="info">{t.secrets.authorNotice}</Alert>}
        <MentionField label={editing.kind === 'report' ? t.sessions.reportText : t.form.text} value={text} onChange={setText} maxLength={JOURNAL_LIMITS.text} secrets={secretConfig ? passages.secrets : undefined} />
        {secretConfig && passages.drawer}
        {editing.kind === 'party' && authorOptions.length > 1 && (
          authorOptions.length <= 3 ? (
            <div className="space-y-1">
              <p className="realm-field-label" aria-hidden="true">{t.form.author}</p>
              <SegmentedControl label={t.form.author} value={author} options={authorOptions} onChange={setAuthor} />
            </div>
          ) : (
            <SelectField label={t.form.author} value={author} options={authorOptions} onChange={setAuthor} />
          )
        )}
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {editing.kind !== 'report' && <SelectField label={t.form.session} value={sessionId} options={sessionOptions} onChange={setSessionId} />}
          {editing.kind === 'party' && <WorldPicker label={t.form.place} graph={props.world} value={placeId} onChange={setPlaceId} kind="place" labels={props.worldLabels} types={props.typeLabels} create={props.worldCreate} />}
          {editing.kind !== 'private' && (
            <div>
              <TextField label={t.form.inGameDate} value={inGameDate} onChange={setInGameDate} maxLength={JOURNAL_LIMITS.inGameDate} hint={t.form.inGameHint} />
              {props.currentDate && inGameDate !== props.currentDate && (
                <Button type="button" size="sm" variant="ghost" icon="calendar" className="-ml-2" onClick={() => setInGameDate(props.currentDate!.slice(0, JOURNAL_LIMITS.inGameDate))}>
                  {t.form.today}
                </Button>
              )}
            </div>
          )}
        </div>
        {editing.kind === 'party' && props.isDm && (
          <section className="space-y-4">
            <div>
              <h2 className="realm-section-title">{t.form.forDms}</h2>
              <p className="text-fg-secondary">{t.form.forDmsHint}</p>
            </div>
            <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
              <SelectField
                label={t.form.assignUser}
                value={assignedUserId}
                options={[{ value: NONE, label: t.form.nobody }, ...props.members.map((member) => ({ value: member.id, label: member.name })), ...(assignedUserId !== NONE && !props.members.some((member) => member.id === assignedUserId) ? [{ value: assignedUserId, label: t.unknownAuthor }] : [])]}
                onChange={setAssignedUserId}
                hint={playersUnread() ?? undefined}
              />
              <SelectField
                label={t.form.assignCharacter}
                value={assignedCharacterId}
                options={[{ value: NONE, label: t.form.nobody }, ...props.records.map((record) => ({ value: record.id, label: props.names.get(record.id) ?? t.unknownCharacter })), ...(assignedCharacterId !== NONE && !props.records.some((record) => record.id === assignedCharacterId) ? [{ value: assignedCharacterId, label: t.unknownCharacter }] : [])]}
                onChange={setAssignedCharacterId}
                hint={playersUnread() ?? undefined}
              />
            </div>
          </section>
        )}
        <Button type="submit" variant="primary" busy={busy} className="max-sm:w-full">
          {t.form.save}
        </Button>
      </div>
    </form>
  );
}
