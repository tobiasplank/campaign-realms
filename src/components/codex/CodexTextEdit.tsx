/**
 * Text editing for players with write rights (phase P4c): summary and text
 * of one entry. They edit the stored text, which holds no secret passages;
 * veiled passages show as veils. Everything else stays as DM roles set it.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { WIKI_LIMITS } from '../../lib/wiki/entry';
import type { WikiGraph } from '../../lib/wiki/graph';
import { replaceOthers, saveWikiTextForm, WikiChangedError, wikiTry } from '../../lib/wiki/saving';
import type { OpenWikiItem } from '../../lib/wiki/store';
import ChangedNotice from './ChangedNotice';
import WikiTextEditor from './WikiTextEditor';
import type { CodexLabels, CodexRoute } from './shared';

interface CodexTextEditProps {
  t: CodexLabels;
  dictionary: TranslationDictionary;
  graph: WikiGraph;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  item: OpenWikiItem;
  navigate: (route: CodexRoute, replace?: boolean) => void;
  onSaved: () => Promise<void>;
}

export default function CodexTextEdit({ t, dictionary, graph, campaignId, keys, identity, item, navigate, onSaved }: CodexTextEditProps) {
  const e = t.editor;
  const [summary, setSummary] = useState(item.stored.summary ?? '');
  const [doc, setDoc] = useState(item.stored.doc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries] = useState(() => wikiTry(item.id, item));
  const [changed, setChanged] = useState<{ latest: OpenWikiItem | null } | null>(null);
  const back = () => navigate({ page: 'entry', code: item.code });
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
      back();
    } catch (err) {
      if (err instanceof WikiChangedError) {
        setChanged({ latest: err.latest });
        return;
      }
      console.error('[codex] Saving the text failed:', err);
      setError(t.editors.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="font-serif text-2xl font-bold text-heading">{formatMessage(t.editors.heading, { title: item.payload.title })}</h2>
      {hasSecrets && <Alert tone="info">{t.editors.secretsHint}</Alert>}
      <TextField label={e.summary} value={summary} onChange={setSummary} rows={2} maxLength={WIKI_LIMITS.summary} hint={e.summaryHint} />
      <section className="space-y-2">
        <h3 className="font-serif text-lg font-semibold text-heading">{e.text}</h3>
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
      </section>
      {error && <Alert tone="danger">{error}</Alert>}
      {changed && <ChangedNotice t={t} latest={changed.latest} busy={busy} onReplace={() => void save(true)} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={back} disabled={busy}>
          {e.cancel}
        </Button>
        <Button variant="primary" icon="save" onClick={() => void save()} busy={busy}>
          {e.save}
        </Button>
      </div>
    </div>
  );
}
