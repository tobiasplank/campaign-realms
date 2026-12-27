/**
 * Codex editor (DM roles): title, type, status, summary, other names, who
 * reads the entry (all members, DM only, or parties and characters), its
 * connections and the text with secret passages (phase P4). Everything is
 * encrypted in the browser before it is stored.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ComboboxField, { type ComboboxOption } from '../base/ComboboxField';
import ConfirmButton from '../base/ConfirmButton';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import type { Locale } from '../../i18n';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { docWikiLinks } from '../../lib/wiki/doc';
import { splitWikiDoc } from '../../lib/wiki/secrets';
import AudiencePicker from './AudiencePicker';
import { audienceKey, parseAudience, type Audience } from '../../lib/wiki/audience';
import type { OpenWikiComment } from '../../lib/wiki/comments';
import { saveWikiEditors } from '../../lib/wiki/editors';
import GalleryEditor from './GalleryEditor';
import SecretScope from './SecretScope';
import { deleteWikiImage } from '../../lib/wiki/images';
import { cleanWikiPayload, ENCYCLOPEDIA_TYPES, newWikiPayload, WIKI_LIMITS, WIKI_RELATIONS, WIKI_STATUSES, WIKI_TYPES, type WikiPayload, type WikiRelationKind, type WikiType } from '../../lib/wiki/entry';
import { wikiCode, type WikiGraph } from '../../lib/wiki/graph';
import { deleteWikiEntry, fetchWikiRecipients, type OpenWikiItem, type WikiVisibility } from '../../lib/wiki/store';
import { replaceOthers, saveWikiForm, WikiChangedError, wikiTry } from '../../lib/wiki/saving';
import ChangedNotice from './ChangedNotice';
import WikiTextEditor from './WikiTextEditor';
import { WikiOriginEditor, takeOverText } from './WikiOrigin';
import { takenOrigin } from '../../lib/wiki/origin';
import SrdNotice from '../content/SrdNotice';
import { typeName, type CodexLabels, type CodexRoute, type SecretView } from './shared';

type Visibility = WikiVisibility;

/** How far an entry reaches: a link to a narrower entry reveals that it exists */
const REACH: Record<Visibility, number> = { party: 2, selected: 1, gm: 0 };

interface CodexEditorProps {
  t: CodexLabels;
  dictionary: TranslationDictionary;
  lang: Locale;
  graph: WikiGraph;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  /** The entry being edited, or null for a new one */
  current: OpenWikiItem | null;
  /** Fragment ids in use (new passages avoid them) */
  reserved: ReadonlySet<string>;
  secretView: SecretView;
  /** Characters and parties with write rights for this entry */
  editors: Audience;
  /** Comments of this entry (deleted with it) */
  comments: OpenWikiComment[];
  navigate: (route: CodexRoute, replace?: boolean) => void;
  onSaved: () => Promise<void>;
}

const reachOf = (item: { visibility: string; payload: WikiPayload }): Visibility => (item.payload.audience ? 'selected' : item.visibility === 'gm' ? 'gm' : 'party');

export default function CodexEditor({ t, dictionary, lang, graph, campaignId, keys, identity, current, reserved, secretView, editors: initialEditors, comments, navigate, onSaved }: CodexEditorProps) {
  const e = t.editor;
  // A new entry gets its id now, so links to itself can be filtered out
  const [id] = useState(() => current?.id ?? uuidV7());
  const [draft, setDraft] = useState<WikiPayload>(() => current?.payload ?? newWikiPayload(id));
  const [aliases, setAliases] = useState(() => (current?.payload.aliases ?? []).join('\n'));
  const [visibility, setVisibility] = useState<Visibility>(current ? reachOf(current) : 'party');
  const [audience, setAudience] = useState(current?.payload.audience ?? 'gm');
  const [editors, setEditors] = useState(() => audienceKey(initialEditors));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Taking an original over replaces the text; the editor starts again with it
  const [docVersion, setDocVersion] = useState(0);
  const origin = useMemo(() => ({ campaignId, keys, identity, lang }), [campaignId, keys, identity, lang]);

  const others = useMemo(() => graph.items.filter((item) => item.id !== id), [graph, id]);
  // Entries with the same title are told apart by their type
  const options: ComboboxOption[] = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of others) counts.set(item.payload.title, (counts.get(item.payload.title) ?? 0) + 1);
    return others.map((item) => ({ value: item.id, label: (counts.get(item.payload.title) ?? 0) > 1 ? `${item.payload.title} (${typeName(item.payload, t)})` : item.payload.title }));
  }, [others, t]);
  const labelOf = (value: string) => graph.byId.get(value)?.payload.title ?? null;
  const update = (patch: Partial<WikiPayload>) => setDraft((value) => ({ ...value, ...patch }));
  const updateLinks = (patch: Partial<WikiPayload['links']>) => setDraft((value) => ({ ...value, links: { ...value.links, ...patch } }));

  const combo = { placeholder: e.searchEntries, clearLabel: dictionary.ui.clearSearch, removeLabel: e.remove, noMatches: e.noMatches };

  // Links outside secret passages to entries with a narrower audience reveal that the entry exists
  const linksHidden = useMemo(() => {
    if (visibility === 'gm') return false;
    const { links } = draft;
    const open = splitWikiDoc(draft.doc, () => crypto.randomUUID()).main;
    const ids = [links.locatedIn, links.partOf?.id, ...(links.memberOf ?? []), ...(links.relations ?? []).filter((relation) => !relation.audience).map((relation) => relation.id), ...docWikiLinks(open)];
    return ids.some((target) => {
      const linked = target ? graph.byId.get(target) : undefined;
      if (!linked) return false;
      const reach = reachOf(linked);
      return REACH[reach] < REACH[visibility] || (reach === 'selected' && visibility === 'selected' && linked.payload.audience !== audience);
    });
  }, [visibility, audience, draft, graph]);

  const typeOptions = [...WIKI_TYPES, 'custom' as const].map((value) => ({ value, label: t.types[value] }));
  const statusOptions: { value: NonNullable<WikiPayload['status']> | ''; label: string }[] = [
    { value: '', label: e.noStatus },
    ...[...WIKI_STATUSES, 'custom' as const].map((value) => ({ value, label: t.statuses[value] })),
  ];
  const relationOptions = WIKI_RELATIONS.map((value) => ({ value, label: t.relations[value] }));
  const relations = draft.links.relations ?? [];

  const setRelation = (index: number, patch: Partial<{ kind: WikiRelationKind; label: string; audience: string | undefined }>) =>
    updateLinks({ relations: relations.map((relation, at) => (at === index ? { ...relation, ...patch } : relation)) });

  // What this form sent so far, and the entry it started from
  const [tries] = useState(() => wikiTry(id, current));
  /** The entry as someone else stored it in the meantime */
  const [changed, setChanged] = useState<{ latest: OpenWikiItem | null } | null>(null);

  const save = async (replace = false) => {
    if (!draft.title.trim()) {
      setError(e.titleMissing);
      return;
    }
    setError(null);
    if (changed && replace) replaceOthers(tries, changed.latest);
    setChanged(null);
    setBusy(true);
    try {
      const payload = cleanWikiPayload({ ...draft, aliases: aliases.split('\n'), audience: visibility === 'selected' ? audience : undefined }, id);
      const recipients = await fetchWikiRecipients(campaignId, identity);
      await saveWikiForm(tries, { campaignId, payload, visibility, reserved }, current, recipients, keys, identity);
      if (editors !== audienceKey(initialEditors)) {
        await saveWikiEditors(campaignId, id, parseAudience(editors)).catch((err: unknown) => {
          console.error('[codex] Saving the write rights failed:', err);
          showToast(t.editors.failed, 'danger');
        });
      }
      await onSaved();
      showToast(e.saved);
      navigate({ page: 'entry', code: wikiCode(id) }, true);
    } catch (err) {
      if (err instanceof WikiChangedError) {
        setChanged({ latest: err.latest });
        return;
      }
      console.error('[codex] Saving the entry failed:', err);
      showToast(e.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!current) return;
    setBusy(true);
    try {
      await deleteWikiEntry(campaignId, current, comments);
      await onSaved();
      showToast(e.deleted);
      navigate({ page: 'home', view: 'list' }, true);
    } catch (err) {
      console.error('[codex] Deleting the entry failed:', err);
      showToast(e.failed, 'danger');
      setBusy(false);
    }
  };

  const cancel = () => {
    // Images uploaded in this session and surely not saved are removed again
    const stored = new Set((current?.payload.gallery ?? []).flatMap((slot) => (slot.kind === 'image' ? [slot.image.path] : [])));
    for (const slot of draft.gallery ?? []) if (!tries.progress.stored && slot.kind === 'image' && !stored.has(slot.image.path)) void deleteWikiImage(slot.image.path);
    navigate(current ? { page: 'entry', code: current.code } : { page: 'home', view: 'list' });
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-2xl font-bold text-heading">{current ? formatMessage(e.editTitle, { title: current.payload.title }) : e.createTitle}</h2>
        <Button type="button" variant="ghost" size="sm" icon="arrow-left" onClick={cancel} disabled={busy}>
          {e.cancel}
        </Button>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <TextField label={e.title} value={draft.title} onChange={(title) => update({ title })} maxLength={WIKI_LIMITS.title} required error={error} className="sm:col-span-2" />
        <SelectField label={e.type} value={draft.type} options={typeOptions} onChange={(type) => update({ type })} />
        {draft.type === 'custom' ? (
          <TextField label={e.typeLabel} value={draft.typeLabel ?? ''} onChange={(typeLabel) => update({ typeLabel })} maxLength={WIKI_LIMITS.label} />
        ) : (
          <TextField label={e.rank} value={draft.rank ?? ''} onChange={(rank) => update({ rank })} maxLength={WIKI_LIMITS.label} hint={e.rankHint} />
        )}
        <SelectField
          label={e.status}
          value={draft.status ?? ''}
          options={statusOptions}
          onChange={(status) => update({ status: status === '' ? undefined : status })}
        />
        {draft.status === 'custom' && <TextField label={e.statusLabel} value={draft.statusLabel ?? ''} onChange={(statusLabel) => update({ statusLabel })} maxLength={WIKI_LIMITS.label} />}
        {draft.type === 'custom' && <TextField label={e.rank} value={draft.rank ?? ''} onChange={(rank) => update({ rank })} maxLength={WIKI_LIMITS.label} hint={e.rankHint} />}
        <TextField label={e.summary} value={draft.summary ?? ''} onChange={(summary) => update({ summary })} rows={2} maxLength={WIKI_LIMITS.summary} hint={e.summaryHint} className="sm:col-span-2" />
        <TextField label={e.aliases} value={aliases} onChange={setAliases} rows={2} hint={e.aliasesHint} className="sm:col-span-2" />
      </section>

      <section className="space-y-2">
        <p className="text-xs font-medium text-fg-secondary">{e.visibility}</p>
        <SegmentedControl<Visibility>
          label={e.visibility}
          value={visibility}
          options={[
            { value: 'party', label: t.visibility.party },
            { value: 'selected', label: t.visibility.selected },
            { value: 'gm', label: t.visibility.gm },
          ]}
          onChange={setVisibility}
        />
        {visibility === 'selected' && (
          <div className="rounded-lg border border-line-subtle bg-surface p-3">
            <p className="mb-2 text-xs font-medium text-fg">{e.audienceTitle}</p>
            <AudiencePicker value={audience} onChange={setAudience} options={secretView.options} t={t.audience} />
          </div>
        )}
        <p className="text-2xs text-fg-muted">{e.visibilityHint}</p>
        {linksHidden && <Alert tone="warning">{e.hiddenLinks}</Alert>}
      </section>

      <section className="space-y-2">
        <h3 className="font-serif text-lg font-semibold text-heading">{t.editors.title}</h3>
        <AudiencePicker value={editors} onChange={setEditors} options={secretView.options} t={t.audience} hint={editors === 'gm' ? t.editors.none : t.editors.hint} />
      </section>

      <section className="space-y-4">
        <h3 className="font-serif text-lg font-semibold text-heading">{e.connections}</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <ComboboxField
            {...combo}
            label={e.locatedIn}
            searchLabel={e.locatedIn}
            options={options}
            value={draft.links.locatedIn ? [draft.links.locatedIn] : []}
            onChange={(value) => updateLinks({ locatedIn: value[0] })}
            labelOf={labelOf}
            max={1}
          />
          <ComboboxField
            {...combo}
            label={e.memberOf}
            searchLabel={e.memberOf}
            options={options}
            value={draft.links.memberOf ?? []}
            onChange={(value) => updateLinks({ memberOf: value })}
            labelOf={labelOf}
          />
          <ComboboxField
            {...combo}
            label={e.partOf}
            searchLabel={e.partOf}
            options={options}
            value={draft.links.partOf ? [draft.links.partOf.id] : []}
            onChange={(value) => updateLinks({ partOf: value[0] ? { id: value[0], rank: draft.links.partOf?.rank } : undefined })}
            labelOf={labelOf}
            max={1}
          />
          {draft.links.partOf && (
            <TextField
              label={e.partRank}
              value={draft.links.partOf.rank ?? ''}
              onChange={(rank) => draft.links.partOf && updateLinks({ partOf: { id: draft.links.partOf.id, rank } })}
              maxLength={WIKI_LIMITS.label}
            />
          )}
        </div>

        <div className="space-y-3">
          <p className="text-xs font-medium text-fg-secondary">{e.relations}</p>
          {relations.length > 0 && (
            <ul className="space-y-2">
              {relations.map((relation, index) => {
                const name = labelOf(relation.id) ?? relation.id;
                return (
                  <li key={`${relation.id}-${index}`} className="grid items-start gap-3 rounded-lg border border-line-subtle bg-surface p-3 sm:grid-cols-[1fr_12rem_1fr_auto]">
                    <p className="pt-8 text-sm font-medium text-fg">{name}</p>
                    <SelectField label={e.relationKind} value={relation.kind} options={relationOptions} onChange={(kind) => setRelation(index, { kind })} />
                    <TextField label={e.relationLabel} value={relation.label ?? ''} onChange={(label) => setRelation(index, { label })} maxLength={WIKI_LIMITS.label} />
                    <div className="sm:col-span-3 sm:col-start-1 sm:row-start-2">
                      <SecretScope label={t.secrets.knownTo} audience={relation.audience} options={secretView.options} t={t} onChange={(audience) => setRelation(index, { audience })} />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      icon="trash"
                      aria-label={formatMessage(e.removeRelation, { name })}
                      onClick={() => updateLinks({ relations: relations.filter((_, at) => at !== index) })}
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <ComboboxField
            {...combo}
            label={e.addRelation}
            searchLabel={e.addRelation}
            options={options}
            value={[]}
            onChange={(value) => value[0] && updateLinks({ relations: [...relations, { id: value[0], kind: 'neutral' }] })}
            max={1}
          />
        </div>
      </section>

      <GalleryEditor
        campaignId={campaignId}
        slots={draft.gallery ?? []}
        onChange={(gallery) => update({ gallery })}
        options={secretView.options}
        newId={() => uuidV7()}
        t={t}
        veilLabel={secretView.veilLabel}
      />

      {draft.source?.taken && <SrdNotice dictionary={dictionary} taken />}
      {ENCYCLOPEDIA_TYPES.includes(draft.type as WikiType) && !draft.source?.taken && (
        <WikiOriginEditor
          value={draft.source}
          onChange={(source) => update({ source })}
          onTakeOver={(text, mode) => {
            update({ doc: takeOverText(draft.doc, text, mode), source: takenOrigin(draft.source) });
            setDocVersion((version) => version + 1);
            showToast(t.encyclopedia.tookOver);
          }}
          context={origin}
          t={t.encyclopedia}
        />
      )}

      <section className="space-y-2">
        <h3 className="font-serif text-lg font-semibold text-heading">{e.text}</h3>
        <WikiTextEditor
          key={docVersion}
          initial={draft.doc}
          onChange={(doc) => update({ doc })}
          entries={others}
          labels={t.toolbar}
          tableLabels={dictionary.ui.tables}
          clearLabel={dictionary.ui.clearSearch}
          placeholder={e.placeholder}
          veilLabel={secretView.veilLabel}
          secrets={{ options: secretView.options, labelOf: secretView.labelOf, newId: () => uuidV7(), t }}
        />
      </section>

      {changed && <ChangedNotice t={t} latest={changed.latest} busy={busy} onReplace={() => void save(true)} />}

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-4">
        <div className="flex flex-wrap gap-2">
          <Button type="submit" icon="save" busy={busy}>
            {e.save}
          </Button>
          <Button type="button" variant="ghost" onClick={cancel} disabled={busy}>
            {e.cancel}
          </Button>
        </div>
        {current && (
          <ConfirmButton variant="danger" icon="trash" confirmLabel={e.deleteConfirm} onConfirm={remove} disabled={busy}>
            {e.delete}
          </ConfirmButton>
        )}
      </footer>
    </form>
  );
}
