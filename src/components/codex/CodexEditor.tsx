/**
 * Codex editor (DM roles) in three steps: the entry (title, type, status,
 * other names, connections), its text with secret passages, original and
 * pictures (phase P4), and who reads and writes it. Everything is encrypted
 * in the browser before it is stored.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import SelectField from '../base/SelectField';
import Tabs, { tabPanelProps } from '../base/Tabs';
import TextField from '../base/TextField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/worldPairs';
import type { Locale } from '../../i18n';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { showToast } from '../../lib/ui/toast';
import { docWikiLinks } from '../../lib/wiki/doc';
import { splitWikiDoc } from '../../lib/wiki/secrets';
import AudiencePicker from './AudiencePicker';
import { audienceKey, parseAudience, type Audience } from '../../lib/wiki/audience';
import { saveWikiEditors } from '../../lib/wiki/editors';
import ConnectionsEditor from './ConnectionsEditor';
import EntryPlace, { linksChanged, linksShown, standIn, usePlaceForm } from './EntryPlace';
import GalleryEditor from './GalleryEditor';
import WriteRights from './WriteRights';
import EditorHead from '../base/FormHead';
import { useEditorLeave, type EditorGuard } from './useEditorLeave';
import { deleteWikiImage } from '../../lib/wiki/images';
import { cleanWikiPayload, ENCYCLOPEDIA_TYPES, newWikiPayload, WIKI_LIMITS, WIKI_STATUSES, WIKI_TYPES, type WikiPayload, type WikiType } from '../../lib/wiki/entry';
import { wikiCode, type WikiGraph } from '../../lib/wiki/graph';
import { fetchWikiRecipients, type OpenWikiItem, type WikiVisibility } from '../../lib/wiki/store';
import { replaceOthers, saveWikiForm, WikiChangedError, wikiTry } from '../../lib/wiki/saving';
import ChangedNotice from './ChangedNotice';
import WikiTextEditor from './WikiTextEditor';
import type { WorldGraph } from '../../lib/world';
import type { WikiArticle } from '../../lib/world/hints';
import { ChangedMeanwhileError } from '../../lib/world/formBase';
import { keepsWords, saveArticleEntry, wordsOfArticle } from '../../lib/world/pairs';
import { linksToStore } from '../../lib/world/stored';
import { articleOf } from '../../lib/world/together';
import { WikiOriginEditor, takeOverText } from './WikiOrigin';
import { takenOrigin } from '../../lib/wiki/origin';
import SrdNotice from '../content/SrdNotice';
import type { CodexLabels, CodexRoute, SecretView } from './shared';
import '../../styles/campaign.css';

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
  /** The world, whose entries say where places, organizations and persons belong */
  world: { graph: WorldGraph | null; failed: boolean };
  /** Its entry was deleted on purpose */
  left: boolean;
  /** Characters and parties with write rights for this entry */
  editors: Audience;
  navigate: (route: CodexRoute, replace?: boolean) => void;
  /** Back to where the editor was opened from */
  onLeave: () => void;
  guard: EditorGuard;
  onSaved: () => Promise<void>;
}

const STEPS = ['entry', 'text', 'who'] as const;
type Step = (typeof STEPS)[number];

const reachOf = (item: { visibility: string; payload: WikiPayload }): Visibility => (item.payload.audience ? 'selected' : item.visibility === 'gm' ? 'gm' : 'party');

export default function CodexEditor({ t, dictionary, lang, graph, campaignId, keys, identity, current, reserved, secretView, world, left, editors: initialEditors, navigate, onLeave, guard, onSaved }: CodexEditorProps) {
  const e = t.editor;
  // A new entry gets its id now, so links to itself can be filtered out
  const [id] = useState(() => current?.id ?? uuidV7());
  const [draft, setDraft] = useState<WikiPayload>(() => current?.payload ?? newWikiPayload(id));
  const [aliases, setAliases] = useState(() => (current?.payload.aliases ?? []).join('\n'));
  const [visibility, setVisibility] = useState<Visibility>(current ? reachOf(current) : 'party');
  const [audience, setAudience] = useState(current?.payload.audience ?? 'gm');
  const [editors, setEditors] = useState(() => audienceKey(initialEditors));
  const [step, setStep] = useState<Step>('entry');
  const top = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  // The next step starts at its beginning, for the eye and for screen readers
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    top.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    top.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, [step]);
  const go = (to: Step) => {
    moved.current = to !== step;
    setStep(to);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The article is stored, its entry not */
  const [entryFailed, setEntryFailed] = useState<string | null>(null);
  // Taking an original over replaces the text; the editor starts again with it
  const [docVersion, setDocVersion] = useState(0);
  const origin = useMemo(() => ({ campaignId, keys, identity, lang }), [campaignId, keys, identity, lang]);

  const others = useMemo(() => graph.items.filter((item) => item.id !== id), [graph, id]);
  const update = (patch: Partial<WikiPayload>) => setDraft((value) => ({ ...value, ...patch }));

  const article: WikiArticle = { id, visibility, payload: draft };
  const placing = usePlaceForm(article, world.graph, left, lang, dictionary);
  /** The links that stay in the article itself */
  const linksOf = ({ visibility: readers, payload }: WikiArticle) => {
    if (placing.place) return linksToStore({ id, visibility: readers, payload }, standIn(placing.place, payload.type), placing.place.graph, (target) => { const item = graph.byId.get(target); return item && reachOf(item); }, t.entry);
    return payload.links;
  };
  const ownLinks = linksOf(article);

  // Links outside secret passages to entries with a narrower audience reveal that the entry exists
  const textLinks = useMemo(() => docWikiLinks(splitWikiDoc(draft.doc, () => crypto.randomUUID()).main), [draft.doc]);
  const linksHidden =
    visibility !== 'gm' &&
    [ownLinks.locatedIn, ownLinks.partOf?.id, ...(ownLinks.memberOf ?? []), ...(ownLinks.relations ?? []).filter((relation) => !relation.audience).map((relation) => relation.id), ...textLinks].some((target) => {
      const linked = target ? graph.byId.get(target) : undefined;
      if (!linked) return false;
      const reach = reachOf(linked);
      return REACH[reach] < REACH[visibility] || (reach === 'selected' && visibility === 'selected' && linked.payload.audience !== audience);
    });

  const typeOptions = [...WIKI_TYPES, 'custom' as const].map((value) => ({ value, label: t.types[value] }));
  const statusOptions: { value: NonNullable<WikiPayload['status']> | ''; label: string }[] = [
    { value: '', label: e.noStatus },
    ...[...WIKI_STATUSES, 'custom' as const].map((value) => ({ value, label: t.statuses[value] })),
  ];

  // What this form sent so far, and the entry it started from
  const [tries] = useState(() => wikiTry(id, current));
  /** The entry as someone else stored it in the meantime */
  const [changed, setChanged] = useState<WikiChangedError | null>(null);

  const save = async (replace = false) => {
    if (!draft.title.trim()) {
      setError(e.titleMissing);
      go('entry');
      return;
    }
    if (placing.place?.problem || placing.place?.outdated) return go('entry');
    setError(null);
    if (changed && replace) replaceOthers(tries, changed.latest);
    setChanged(null);
    setEntryFailed(null);
    setBusy(true);
    try {
      const payload = cleanWikiPayload({ ...draft, links: ownLinks, aliases: aliases.split('\n'), audience: visibility === 'selected' ? audience : undefined }, id);
      const recipients = await fetchWikiRecipients(campaignId, identity);
      await saveWikiForm(tries, { campaignId, payload, visibility, reserved }, current, recipients, keys, identity);
      if (editors !== audienceKey(initialEditors)) {
        await saveWikiEditors(campaignId, id, parseAudience(editors)).catch((err: unknown) => {
          console.error('[codex] Saving the write rights failed:', err);
          showToast(t.editors.failed, 'danger');
        });
      }
      let isApart = false;
      if (placing.place) {
        const { place } = placing;
        const [article, before] = [{ id, visibility, payload }, current && articleOf(current)];
        try {
          await saveArticleEntry({ campaignId, article, before, node: place.node, graph: place.graph, parentId: place.parentId, ties: place.ties, opened: place.opened }, keys, identity);
          isApart = place.node !== null && keepsWords(place.node, before && wordsOfArticle(before), wordsOfArticle(article));
        } catch (err) {
          console.error('[codex] Saving the entry of an article failed:', err);
          setEntryFailed(err instanceof ChangedMeanwhileError ? dictionary.worldPairs.form.entryMoved : dictionary.worldPairs.form.entryFailed);
          top.current?.scrollIntoView({ block: 'start' });
          return;
        }
      }
      await onSaved();
      showToast(e.saved);
      if (isApart) showToast(dictionary.worldPairs.form.entryApart, 'warning');
      navigate({ page: 'entry', code: wikiCode(id) }, true);
    } catch (err) {
      if (err instanceof WikiChangedError) {
        setChanged(err);
        top.current?.scrollIntoView({ block: 'start' });
        return;
      }
      console.error('[codex] Saving the entry failed:', err);
      showToast(e.failed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  // Images uploaded in this session and surely not saved are removed again
  const dropImages = () => {
    const stored = new Set((current?.payload.gallery ?? []).flatMap((slot) => (slot.kind === 'image' ? [slot.image.path] : [])));
    for (const slot of draft.gallery ?? []) if (!tries.progress.stored && slot.kind === 'image' && !stored.has(slot.image.path)) void deleteWikiImage(slot.image.path);
  };
  const unsaved = useEditorLeave(guard, onLeave, dictionary.ui.close, dropImages);

  const index = STEPS.indexOf(step);
  const following = STEPS[index + 1];
  const next = following === 'entry' ? undefined : following;
  // A new entry is led through its steps; an existing one can be saved on each
  const forward = () => {
    if (current || !next) return void save(changed?.replaceable);
    if (!draft.title.trim()) return setError(e.titleMissing);
    setError(null);
    go(next);
  };

  return (
    <div {...unsaved.watch}>
      <div ref={top} className="max-w-5xl space-y-6" data-own-head>
        <EditorHead title={current ? e.editTitle : e.createTitle} about={draft.title.trim() || e.whoOrWhat} cancel={e.cancel} save={current ? (changed?.replaceable ? t.changed.replace : e.save) : undefined} onSave={forward} busy={busy} onCancel={unsaved.leave} />
        <Tabs tabs={STEPS.map((id) => ({ id, label: e.steps[id] }))} value={step} onChange={setStep} label={e.stepsLabel} idPrefix="codex-step" className="realm-tabs--fill" />
        {entryFailed && <Alert tone="danger">{entryFailed}</Alert>}
        {changed && <ChangedNotice t={t} latest={changed.latest} replaceable={changed.replaceable} />}

        <div {...tabPanelProps('codex-step', 'entry', step === 'entry')} className="space-y-10">
          <div className="space-y-5">
            <TextField label={e.title} value={draft.title} onChange={(title) => update({ title })} maxLength={WIKI_LIMITS.title} required error={error} />
            <div className="grid grid-cols-2 gap-4 max-[22rem]:grid-cols-1">
              <SelectField label={e.type} value={draft.type} options={typeOptions} onChange={(type) => update({ type })} />
              <SelectField label={e.status} value={draft.status ?? ''} options={statusOptions} onChange={(status) => update({ status: status === '' ? undefined : status })} />
            </div>
            {draft.type === 'custom' && <TextField label={e.typeLabel} value={draft.typeLabel ?? ''} onChange={(typeLabel) => update({ typeLabel })} maxLength={WIKI_LIMITS.label} />}
            {draft.status === 'custom' && <TextField label={e.statusLabel} value={draft.statusLabel ?? ''} onChange={(statusLabel) => update({ statusLabel })} maxLength={WIKI_LIMITS.label} />}
            <TextField label={e.rank} value={draft.rank ?? ''} onChange={(rank) => update({ rank })} maxLength={WIKI_LIMITS.label} />
            <TextField label={e.summary} value={draft.summary ?? ''} onChange={(summary) => update({ summary })} rows={2} maxLength={WIKI_LIMITS.summary} />
            <TextField label={e.aliases} value={aliases} onChange={setAliases} rows={2} hint={e.aliasesHint} />
          </div>
          <EntryPlace form={placing} type={draft.type} failed={world.failed} hidden={visibility !== 'party'} lang={lang} dictionary={dictionary} />
          <ConnectionsEditor
            t={t}
            dictionary={dictionary}
            relationsOnly={placing.applies}
            links={linksShown(placing, draft.type, draft.links)}
            onChange={(links) => update({ links: linksChanged(placing, draft.type, draft.links, links) })}
            graph={graph} others={others} options={secretView.options} />
        </div>

        <div {...tabPanelProps('codex-step', 'text', step === 'text')} className="space-y-10">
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
          <GalleryEditor campaignId={campaignId} slots={draft.gallery ?? []} onChange={(gallery) => update({ gallery })} secretView={secretView} newId={() => uuidV7()} t={t} closeLabel={dictionary.ui.close} />
        </div>

        <div {...tabPanelProps('codex-step', 'who', step === 'who')} className="space-y-10">
          <div className="space-y-4">
            <ChoiceRows<Visibility>
              label={e.visibility}
              value={visibility}
              onChange={setVisibility}
              options={(['party', 'selected', 'gm'] as const).map((value) => ({ value, label: t.visibility[value] }))}
              hint={visibility === 'selected' ? undefined : e.visibilityHint}
            />
            {visibility === 'selected' && <AudiencePicker value={audience} onChange={setAudience} options={secretView.options} t={t.audience} />}
          </div>
          <WriteRights t={t} value={editors} onChange={setEditors} secretView={secretView} closeLabel={dictionary.ui.close} />
        </div>

        {/* Links are made in the first two steps, and each can save */}
        {linksHidden && <Alert tone="warning">{e.hiddenLinks}</Alert>}
        <Button type="button" variant="primary" className="max-sm:w-full" busy={busy} onClick={forward}>
          {!current && next ? e.next[next] : changed?.replaceable ? t.changed.replace : e.save}
        </Button>
      </div>
      {unsaved.question}
    </div>
  );
}
