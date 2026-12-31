/**
 * Text editing for players with write rights (phase P4c): summary and text
 * of one entry. They edit the stored text, which holds no secret passages;
 * veiled passages show as veils. Everything else stays as DM roles set it.
 */
import { useState } from 'react';
import FormPage from '../base/FormPage';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { showToast } from '../../lib/ui/toast';
import { holdsVeils } from '../../lib/wiki/doc';
import { WIKI_LIMITS } from '../../lib/wiki/entry';
import type { WikiGraph } from '../../lib/wiki/graph';
import { replaceOthers, saveWikiTextForm, WikiChangedError, wikiTry } from '../../lib/wiki/saving';
import type { OpenWikiItem } from '../../lib/wiki/store';
import ChangedNotice from './ChangedNotice';
import WikiTextEditor from './WikiTextEditor';
import type { CodexLabels, CodexRoute } from './shared';
import { useEditorLeave, type EditorGuard } from './useEditorLeave';

interface CodexTextEditProps {
  t: CodexLabels;
  dictionary: TranslationDictionary;
  graph: WikiGraph;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  item: OpenWikiItem;
  navigate: (route: CodexRoute, replace?: boolean) => void;
  /** Back to where the editor was opened from */
  onLeave: () => void;
  guard: EditorGuard;
  onSaved: () => Promise<void>;
}

export default function CodexTextEdit({ t, dictionary, graph, campaignId, keys, identity, item, navigate, onLeave, guard, onSaved }: CodexTextEditProps) {
  const e = t.editor;
  const [summary, setSummary] = useState(item.stored.summary ?? '');
  const [doc, setDoc] = useState(item.stored.doc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries] = useState(() => wikiTry(item.id, item));
  const [changed, setChanged] = useState<WikiChangedError | null>(null);
  const unsaved = useEditorLeave(guard, onLeave, dictionary.ui.close);
  const hasSecrets = item.fragments.length > 0;

  const save = async (replace = false) => {
    if (changed && replace) replaceOthers(tries, changed.latest);
    setChanged(null);
    setBusy(true);
    setError(null);
    try {
      await saveWikiTextForm(tries, campaignId, { summary, doc }, item, keys, identity);
      showToast(t.editors.saved);
      await onSaved();
      navigate({ page: 'entry', code: item.code }, true);
    } catch (err) {
      if (err instanceof WikiChangedError) {
        setChanged(err);
        return;
      }
      console.error('[codex] Saving the text failed:', err);
      setError(t.editors.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div {...unsaved.watch}>
      <FormPage
        title={t.editors.editText}
        about={item.payload.title}
        cancel={e.cancel}
        save={changed?.replaceable ? t.changed.replace : e.save}
        busy={busy}
        error={error}
        onCancel={unsaved.leave}
        onSubmit={() => void save(changed?.replaceable)}
      >
        {changed && <ChangedNotice t={t} latest={changed.latest} replaceable={changed.replaceable} />}
        <TextField label={e.summary} value={summary} onChange={setSummary} rows={2} maxLength={WIKI_LIMITS.summary} />
        <div className="space-y-1.5">
          <p className="realm-field-label">{e.text}</p>
          <WikiTextEditor
            initial={item.stored.doc}
            onChange={setDoc}
            entries={graph.items.filter((other) => other.id !== item.id)}
            labels={t.toolbar}
            tableLabels={dictionary.ui.tables}
            clearLabel={dictionary.ui.clearSearch}
            placeholder={e.placeholder}
            veilLabel={t.secrets.veilLabel}
          />
          {(hasSecrets || holdsVeils(item.stored.doc)) && <p className="text-2xs text-fg-secondary">{hasSecrets ? t.editors.secretsHint : t.editors.veilsHint}</p>}
        </div>
      </FormPage>
      {unsaved.question}
    </div>
  );
}
