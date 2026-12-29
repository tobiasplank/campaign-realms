/**
 * The story of an NPC in the persona tab, one tile per field, each changed in
 * place (plan 20261229_plan_npc_like_characters.md, phase 2). DM roles see
 * every field, others only what is written. What somebody is typing is held by
 * the page (`StoryEdits`), so it stays while they look at another tab.
 */
import type { Dispatch, SetStateAction } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import { searchId, useSearchFilter, useSearchModule } from '../../character/sheet/searchContext';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import { CharacterApiError } from '../../../lib/characters/client';
import { NpcProfileChanged } from '../../../lib/npcs/profileStore';
import { NPC_SECRET_MAX } from '../../../lib/npcs/secret';
import { STORY_FIELDS, type CharacterStorySection, type StoryField } from '../../../lib/rules/srd521/parse';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/play.css';

const FIELD_MAX = 4000;
/** Long texts take the full width */
const WIDE = 160;

export interface StoryEdit {
  /** The text when the field was opened: only that one is written over */
  shown: string;
  text: string;
  busy?: boolean;
  /** Someone else saved another text meanwhile */
  changed?: boolean;
}
export type StoryEdits = Partial<Record<StoryField, StoryEdit>>;

export interface NpcStoryProps {
  story: CharacterStorySection | null;
  /** What only DM roles read; null while it can't be opened, and for everyone else */
  secret: string | null;
  /** Null: nobody writes here */
  onSave: ((field: StoryField, edit: { shown: string; text: string }) => Promise<void>) | null;
  edits: StoryEdits;
  setEdits: Dispatch<SetStateAction<StoryEdits>>;
  dictionary: TranslationDictionary;
}

export default function NpcStory({ story, secret, onSave, edits, setEdits, dictionary }: NpcStoryProps) {
  const t = dictionary.npcs;
  const visible = useSearchFilter();
  const shows = useSearchModule();
  const textOf = (field: StoryField) => (field === 'secrets' ? (secret ?? '') : (story?.fields[field] ?? ''));
  const fields = STORY_FIELDS.filter((field) => {
    if (edits[field]) return true;
    if (!visible(searchId.story(field))) return false;
    return onSave !== null || (field !== 'secrets' && textOf(field).trim() !== '');
  });

  const patch = (field: StoryField, change: Partial<StoryEdit>) => setEdits((all) => ({ ...all, [field]: { ...(all[field] ?? { shown: '', text: '' }), ...change } }));
  const close = (field: StoryField) => setEdits(({ [field]: _closed, ...rest }) => rest);
  const save = async (field: StoryField, { shown, text }: StoryEdit) => {
    if (!onSave) return;
    patch(field, { busy: true, changed: false });
    try {
      await onSave(field, { shown, text });
      close(field);
      showToast(dictionary.npcPage.saved);
    } catch (err) {
      console.error('[npc] Saving a field failed:', err instanceof Error ? err.name : 'unknown');
      const changed = err instanceof NpcProfileChanged || (err instanceof Error && err.name === 'NpcSecretChanged') || (err instanceof CharacterApiError && err.status === 409);
      patch(field, { busy: false, changed });
      if (!changed) showToast(t.failedAction, 'danger');
    }
  };

  if (fields.length === 0) return shows('story') ? <p className="text-sm text-fg-muted">{t.noStory}</p> : null;
  return (
    <section aria-label={dictionary.characters.view.storyHeading}>
      <ul className="grid gap-3 sm:grid-cols-2">
        {fields.map((field) => {
          const edit = edits[field];
          const text = textOf(field);
          const label = t[field];
          const locked = field === 'secrets' && secret === null;
          return (
            <li key={field} className={`realm-tile min-w-0 space-y-2 p-4${edit || text.length > WIDE ? ' sm:col-span-2' : ''}`}>
              {edit ? (
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void save(field, edit);
                  }}
                >
                  <TextField label={label} hint={field === 'secrets' ? dictionary.npcPage.secretsHint : undefined} value={edit.text} onChange={(next) => patch(field, { text: next })} rows={field === 'backstory' || field === 'secrets' ? 8 : 4} maxLength={field === 'secrets' ? NPC_SECRET_MAX : FIELD_MAX} />
                  {edit.changed && <Alert tone="warning">{dictionary.npcPage.fieldChanged}</Alert>}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" size="sm" icon="check" busy={edit.busy}>
                      {dictionary.npcPage.save}
                    </Button>
                    <Button variant="ghost" size="sm" disabled={edit.busy} onClick={() => close(field)}>
                      {t.cancel}
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h3 className="min-w-0 font-serif font-bold text-heading">{label}</h3>
                      {field === 'secrets' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-line-gold px-2 py-0.5 text-2xs text-gold" title={dictionary.npcPage.secretsHint}>
                          <Icon name="eye-off" />
                          {dictionary.npcPage.dmOnly}
                        </span>
                      )}
                    </div>
                    {onSave && !locked && (
                      <button
                        type="button"
                        className="grid size-7 shrink-0 place-items-center rounded text-fg-muted hover:text-accent"
                        aria-label={formatMessage(dictionary.npcPage.writeField, { field: label })}
                        title={formatMessage(dictionary.npcPage.writeField, { field: label })}
                        onClick={() => patch(field, { shown: text, text })}
                      >
                        <Icon name="pencil" />
                      </button>
                    )}
                  </div>
                  {text.trim() ? <p className="whitespace-pre-line break-words text-sm text-fg-secondary">{text}</p> : <p className="text-sm text-fg-faint">{locked ? t.locked : dictionary.npcPage.empty}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
