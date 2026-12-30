/**
 * The story of an NPC in the features tab, one text per field, each changed in
 * place (plan 20261229_plan_npc_like_characters.md, phase 2). DM roles see
 * what is written and add the rest from one menu, others only read. What somebody is typing is held by
 * the page (`StoryEdits`), so it stays while they look at another tab.
 */
import type { Dispatch, SetStateAction } from 'react';
import ActionMenu from '../../base/ActionMenu';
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
import '../../../styles/sheet.css';

const FIELD_MAX = 4000;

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

  // Fields without a text wait in one menu instead of a line each
  const isOpenField = (field: StoryField) => onSave !== null && !edits[field] && textOf(field).trim() === '' && !(field === 'secrets' && secret === null);
  const missing = fields.filter(isOpenField);
  const shown = fields.filter((field) => !isOpenField(field));

  if (fields.length === 0) return shows('story') ? <p className="text-sm text-fg-muted">{t.noStory}</p> : null;
  return (
    <section>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <h3 className="realm-sheet-title">{dictionary.characters.view.storyHeading}</h3>
        {missing.length > 0 && (
          <ActionMenu
            label={dictionary.npcPage.addField}
            trigger={{ icon: 'chevron-down', leading: 'plus', className: 'realm-btn realm-btn--ghost realm-btn--sm', text: dictionary.npcPage.addField }}
            items={missing.map((field) => ({ id: field, label: t[field], hint: field === 'secrets' ? dictionary.npcPage.secretsHint : undefined, onSelect: () => patch(field, { shown: '', text: '' }) }))}
          />
        )}
      </div>
      {shown.length === 0 && <p className="text-xs text-fg-muted">{dictionary.npcPage.empty}</p>}
      <ul className="space-y-2">
        {shown.map((field) => {
          const edit = edits[field];
          const text = textOf(field);
          const label = t[field];
          const locked = field === 'secrets' && secret === null;
          return (
            <li key={field} className="min-w-0">
              {edit ? (
                <form
                  className="space-y-3 py-2"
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
                  <div className="flex items-center gap-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                      <h4 className="min-w-0 text-xs font-semibold text-fg">{label}</h4>
                      {field === 'secrets' && (
                        <span className="inline-flex items-center gap-1.5 text-2xs text-fg-muted" title={dictionary.npcPage.secretsHint}>
                          <Icon name="eye-off" />
                          {dictionary.npcPage.dmOnly}
                        </span>
                      )}
                    </div>
                    {onSave && !locked && (
                      <button
                        type="button"
                        className="realm-btn realm-btn--icon -my-1 shrink-0"
                        aria-label={formatMessage(dictionary.npcPage.writeField, { field: label })}
                        title={formatMessage(dictionary.npcPage.writeField, { field: label })}
                        onClick={() => patch(field, { shown: text, text })}
                      >
                        <Icon name="pencil" />
                      </button>
                    )}
                  </div>
                  {text.trim() ? <p className="whitespace-pre-line break-words font-serif text-base leading-relaxed text-fg-secondary">{text}</p> : <p className="text-xs text-fg-muted">{locked ? t.locked : dictionary.npcPage.empty}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
