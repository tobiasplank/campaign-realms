/**
 * Stat block of an NPC (plan 20261211_plan_phaseP2e_npcs, phase P2f). DM
 * roles start empty or copy a stat block they find through the search: SRD
 * monsters the campaign keeps, its own creatures, the stat blocks of its
 * commoners and of other NPCs. The copy is independent and edited with the
 * steps of the creature editor. A copy that stays unchanged keeps every
 * language of the original.
 */
import { useEffect, useMemo, useState } from 'react';
import { withSrdNames } from '../../base/withRules';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import StatBlock, { formatChallengeRating } from '../../content/StatBlock';
import { searchable } from '../../content/workspace';
import { CreatureAbilityFields, creatureProblem, CreatureSectionFields, CreatureTypeFields, CreatureVitalsFields } from '../../content/wizard/CreatureFields';
import { statBlockChoices } from '../../content/wizard/statBlockRefs';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/content';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/vocabulary';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { loadCampaignLibrary, type CampaignLibrary } from '../../../lib/campaignContent/library';
import { blankCreature, creatureFromMonster, creatureToMonster, syncCreature, type CreatureForm } from '../../../lib/campaignContent/drafts';
import { srdKey, type SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import { loadMonsterIndex, loadStatBlock, type MonsterIndexEntry } from '../../../lib/companions/creatures';
import type { SectionHandle } from '../../../lib/characters/client';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import type { SrdName } from '../../../lib/srd/load';
import { validateContentData, type CommonerGmData, type MonsterData } from '../../../lib/srd/schema';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../lib/npcs/client';
import { saveNpcStatBlock } from '../../../lib/npcs/saving';
import { npcStatBlockSheet, parseNpcStatBlockSheet, type NpcStatBlockSheet, type StatBlockSource } from '../../../lib/npcs/statBlock';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';

export interface NpcStatBlockEditorProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  npcPublicId: string;
  /** SRD items of the gear line */
  srd: SrdIndexEntry[];
  srdLanguages: SrdName[];
}

/** A stat block the search offers */
interface Candidate {
  key: string;
  source: Exclude<StatBlockSource, 'new'>;
  label: string;
  /** Every name the search matches */
  names: string[];
  challengeRating: number | null;
  load: () => Promise<{ name: LocalizedText; data: MonsterData } | null>;
}

interface Loaded {
  record: NpcRecord;
  list: NpcListResponse;
  keys: CampaignKeys;
  library: CampaignLibrary;
  npcName: string;
  sheet: { value: NpcStatBlockSheet; handle: SectionHandle } | null;
  /** The sheet holds class levels, which the stat block replaces */
  replacesBuild: boolean;
  candidates: Candidate[];
}

interface Draft {
  name: string;
  source: StatBlockSource;
  /** Kept while the same stat block is edited; another one brings its own */
  assigned?: string;
  /** Label of the copied stat block */
  basedOn: string | null;
  form: CreatureForm | null;
  /** The copied stat block and its form as copied: kept when the form stays unchanged */
  original: { name: LocalizedText; data: MonsterData; form: string } | null;
}

const RESULT_LIMIT = 30;
const SOURCE_ORDER: Record<Candidate['source'], number> = { npc: 0, creature: 1, commoner: 2, srd: 3 };

const validMonster = (data: unknown): data is MonsterData => validateContentData('monster', data, []).length === 0;

function NpcStatBlockEditor(props: NpcStatBlockEditorProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

/** Stat blocks of the campaign: own creatures, commoner stat blocks and other NPCs */
async function campaignCandidates(record: NpcRecord, list: NpcListResponse, library: CampaignLibrary, keys: CampaignKeys, identity: Identity, lang: string): Promise<Candidate[]> {
  const candidates: Candidate[] = [];
  const byId = new Map(library.entries.map((entry) => [entry.id, entry]));
  for (const entry of library.entries) {
    if (entry.kind === 'creature' && validMonster(entry.payload.data)) {
      const data = entry.payload.data;
      candidates.push({
        key: `creature:${entry.id}`,
        source: 'creature',
        label: localize(entry.payload.name, lang),
        names: Object.values(entry.payload.name),
        challengeRating: data.challengeRating,
        load: async () => ({ name: entry.payload.name, data }),
      });
    }
    if (entry.kind === 'commoner' && entry.payload.data.part === 'gm') {
      const data = entry.payload.data as unknown as CommonerGmData;
      const statBlock = data.statBlock;
      if (!statBlock || !validMonster(statBlock)) continue;
      const name = byId.get(data.profile)?.payload.name ?? entry.payload.name;
      candidates.push({
        key: `commoner:${entry.id}`,
        source: 'commoner',
        label: localize(name, lang),
        names: Object.values(name),
        challengeRating: statBlock.challengeRating,
        load: async () => ({ name, data: statBlock }),
      });
    }
  }
  const others = list.records.filter((other) => other.id !== record.id && other.settings.combat === 'statblock' && other.sections.sheet);
  const opened = await Promise.all(
    others.map(async (other) => {
      const [card, sheet] = await Promise.all([
        openNpcSection(other, 'card', list, keys, identity).catch(() => null),
        openNpcSectionWith(other, 'sheet', parseNpcStatBlockSheet, list, keys, identity).catch(() => null),
      ]);
      return sheet?.ok ? { id: other.id, npc: card?.ok ? card.value.name : '', sheet: sheet.value } : null;
    }),
  );
  for (const entry of opened) {
    if (!entry) continue;
    const { sheet } = entry;
    const blockName = localize(sheet.name, lang);
    candidates.push({
      key: `npc:${entry.id}`,
      source: 'npc',
      label: entry.npc ? `${entry.npc} (${blockName})` : blockName,
      names: [entry.npc, ...Object.values(sheet.name)].filter(Boolean),
      challengeRating: sheet.statBlock.challengeRating,
      load: async () => ({ name: sheet.name, data: sheet.statBlock }),
    });
  }
  return candidates;
}

function srdCandidates(index: MonsterIndexEntry[], library: CampaignLibrary, lang: string): Candidate[] {
  const excluded = new Set(library.ruleset.manifest.excluded);
  return index
    .filter((entry) => !excluded.has(srdKey('monster', entry.slug)))
    .map((entry) => ({
      key: `srd:${entry.slug}`,
      source: 'srd' as const,
      label: localize(entry.name, lang),
      names: Object.values(entry.name),
      challengeRating: entry.challengeRating,
      load: async () => {
        const block = await loadStatBlock(entry.slug);
        return block ? { name: block.name, data: block.data } : null;
      },
    }));
}

function Loader(props: NpcStatBlockEditorProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const { campaignId, identity, dictionary, lang } = props;
  const t = dictionary.npcs;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded> => {
      const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const record = list.records.find((entry) => entry.publicId === props.npcPublicId);
      if (!record || !keys.dmKeypair) throw new Error('npc not found');
      const [card, sheet, library, index] = await Promise.all([
        openNpcSection(record, 'card', list, keys, identity),
        openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
        loadCampaignLibrary(campaignId, keys, identity),
        loadMonsterIndex(),
      ]);
      // A sheet of the other kind (class levels) is replaced; anything else unreadable stops here
      const build = !sheet.ok && sheet.reason === 'damaged' ? await openNpcSection(record, 'sheet', list, keys, identity) : null;
      if (!sheet.ok && sheet.reason !== 'missing' && !build?.ok) throw new Error(`sheet ${sheet.reason}`);
      const candidates = [...(await campaignCandidates(record, list, library, keys, identity, lang)), ...srdCandidates(index, library, lang)];
      return {
        record,
        list,
        keys,
        library,
        npcName: card.ok ? card.value.name : '',
        sheet: sheet.ok ? { value: sheet.value, handle: sheet.handle } : null,
        replacesBuild: Boolean(build?.ok),
        candidates,
      };
    })()
      .then((next) => active && setLoaded(next))
      .catch((err) => {
        console.error('[npc stat block] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, props.npcPublicId, lang]);

  if (failed) return <Alert tone="danger">{t.failed}</Alert>;
  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }
  return <Editor {...props} loaded={loaded} />;
}

function Editor(props: NpcStatBlockEditorProps & { identity: Identity; dictionary: TranslationDictionary; loaded: Loaded }) {
  const { lang, identity, dictionary, loaded } = props;
  const { record } = loaded;
  const n = dictionary.npcs;
  const s = dictionary.npcs.statBlock;
  const steps_ = dictionary.contentWizard.steps;
  const npcHref = `${campaignPlayersPath(props.campaignPublicId)}/npcs/${record.publicId}?tab=sheet`;
  const npcName = loaded.npcName || n.unnamed;
  const refs = useMemo(() => statBlockChoices(props.srd, props.srdLanguages, loaded.library, lang), [props.srd, props.srdLanguages, loaded.library, lang]);

  const initial = useMemo<Draft>(() => {
    const sheet = loaded.sheet?.value;
    if (!sheet) return { name: '', source: 'new', basedOn: null, form: null, original: null };
    const form = creatureFromMonster(sheet.statBlock, lang, refs.names);
    return { name: localize(sheet.name, lang), source: sheet.source, ...(sheet.assigned ? { assigned: sheet.assigned } : {}), basedOn: null, form, original: { name: sheet.name, data: sheet.statBlock, form: JSON.stringify(form) } };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draft starts once from what was loaded
  }, []);
  const [data, setData] = useState<Draft>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const update = (patch: Partial<Draft>) => {
    setNotice(null);
    setData((previous) => ({ ...previous, ...patch }));
  };
  const setForm = (patch: Partial<CreatureForm>) => {
    setNotice(null);
    setData((previous) => (previous.form ? { ...previous, form: { ...previous.form, ...patch } } : previous));
  };
  const dirty = JSON.stringify(data) !== JSON.stringify(initial);

  /** The stat block as it will be stored */
  const result = (draft: Draft): { name: LocalizedText; data: MonsterData } | null => {
    if (!draft.form) return null;
    const original = draft.original;
    const unchanged = original !== null && JSON.stringify(draft.form) === original.form;
    const name = original && draft.name.trim() === localize(original.name, lang) ? original.name : { [lang]: draft.name.trim() };
    return { name, data: unchanged ? original.data : creatureToMonster(draft.form, lang) };
  };

  /** A new base (another stat block or an empty one) starts with full hit points and unused counters */
  const rebased = (draft: Draft) => loaded.sheet !== null && (draft.basedOn !== null || (draft.source === 'new' && draft.original === null));
  const header = (title: string, description?: string) => <WizardStepHeader title={title} description={description} />;
  const check = (part: 'type' | 'vitals' | 'sections') => (draft: Draft) => (draft.form ? creatureProblem(draft.form, part, dictionary) : s.pickFirst);
  const step = (key: string, label: string, body: React.ReactNode, validate?: (draft: Draft) => string | null): WizardStep<Draft> => ({
    key,
    label,
    ...(validate ? { validate } : {}),
    render: () => (
      <div className="space-y-5">
        {header(label)}
        {body}
      </div>
    ),
  });

  const steps: WizardStep<Draft>[] = [
    {
      key: 'base',
      label: s.baseStep,
      validate: (draft) => (!draft.form ? s.pickFirst : !draft.name.trim() ? formatMessage(dictionary.contentWizard.required, { field: s.name }) : null),
      render: () => (
        <div className="space-y-5">
          {header(s.baseStep, s.baseIntro)}
          <BasePicker
            candidates={loaded.candidates}
            draft={data}
            lang={lang}
            dictionary={dictionary}
            onPick={(candidate, block) => {
              const form = creatureFromMonster(block.data, lang, refs.names);
              update({ name: localize(block.name, lang), source: candidate.source, assigned: undefined, basedOn: candidate.label, form, original: { name: block.name, data: block.data, form: JSON.stringify(form) } });
            }}
            onEmpty={() => update({ source: 'new', assigned: undefined, basedOn: null, form: syncCreature(blankCreature(lang), lang, refs.names), original: null })}
          />
          {data.form && <TextField label={s.name} hint={s.nameHint} value={data.name} onChange={(name) => update({ name })} required maxLength={120} />}
        </div>
      ),
    },
  ];
  if (data.form) {
    const fields = { form: data.form, onChange: setForm, lang, dictionary, refs };
    steps.push(
      step('type', steps_.basics, <CreatureTypeFields {...fields} />, check('type')),
      step('statistics', steps_.statistics, <CreatureVitalsFields {...fields} />, check('vitals')),
      step('abilities', steps_.abilities, <CreatureAbilityFields {...fields} />),
      step('actions', steps_.actions, <CreatureSectionFields {...fields} />, check('sections')),
    );
  }
  const preview = result(data);
  steps.push({
    key: 'summary',
    label: s.summaryStep,
    hideAside: true,
    validate: (draft) => (draft.form ? null : s.pickFirst),
    render: () => (
      <div className="space-y-5">
        {header(s.summaryStep, s.summaryIntro)}
        {loaded.replacesBuild && <Alert tone="warning">{s.replacesBuild}</Alert>}
        {rebased(data) && <Alert tone="info">{s.resetsPlay}</Alert>}
        {preview && <StatBlock name={preview.name} data={preview.data} locale={lang} dictionary={dictionary} />}
      </div>
    ),
  });

  const submit = async () => {
    const block = result(data);
    if (!block) return;
    setSubmitting(true);
    setNotice(null);
    try {
      await saveNpcStatBlock(record, npcStatBlockSheet(block.name, block.data, data.source, data.assigned), loaded.sheet, rebased(data), loaded.list, loaded.keys, identity);
      queueToast(s.saved);
      window.location.assign(npcHref);
    } catch (err) {
      console.error('[npc stat block] Saving failed:', err);
      setNotice({ tone: 'danger', message: n.failedAction });
      setSubmitting(false);
    }
  };

  const aside = preview ? (
    <div className="space-y-2">
      <span className="block font-serif font-bold text-heading truncate">{npcName}</span>
      <span className="block text-2xs text-fg-muted">{[localize(preview.name, lang), localize(preview.data.typeLine, lang)].filter(Boolean).join(' · ')}</span>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          [dictionary.statBlock.armorClass, String(preview.data.armorClass)],
          [dictionary.statBlock.hitPoints, String(preview.data.hitPoints.average)],
          [dictionary.statBlock.challenge, formatChallengeRating(preview.data.challengeRating)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-line-subtle bg-surface px-2 py-1.5">
            <dt className="text-2xs text-fg-muted">{label}</dt>
            <dd className="font-mono text-lg font-bold text-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  ) : (
    <p className="text-xs text-fg-muted">{s.previewEmpty}</p>
  );

  return (
    <Wizard
      title={formatMessage(loaded.sheet ? s.editTitle : s.createTitle, { name: npcName })}
      subtitle={s.subtitle}
      icon="scroll-text"
      steps={steps}
      data={data}
      onUpdate={update}
      labels={dictionary.wizard}
      submitLabel={s.submit}
      submittingLabel={dictionary.characterWizard.submitting}
      isSubmitting={submitting}
      onSubmit={() => void submit()}
      cancelHref={npcHref}
      isDirty={dirty && !submitting}
      notice={notice}
      aside={aside}
    />
  );
}

/** Search over the stat blocks to copy, or an empty start */
function BasePicker({
  candidates,
  draft,
  lang,
  dictionary,
  onPick,
  onEmpty,
}: {
  candidates: Candidate[];
  draft: Draft;
  lang: string;
  dictionary: TranslationDictionary;
  onPick: (candidate: Candidate, block: { name: LocalizedText; data: MonsterData }) => void;
  onEmpty: () => void;
}) {
  const s = dictionary.npcs.statBlock;
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const collator = useMemo(() => new Intl.Collator(lang), [lang]);

  const results = useMemo(() => {
    const needle = searchable(query.trim());
    return candidates
      .filter((candidate) => !needle || candidate.names.some((name) => searchable(name).includes(needle)))
      .sort((a, b) => SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] || collator.compare(a.label, b.label))
      .slice(0, RESULT_LIMIT);
  }, [candidates, query, collator]);

  const pick = async (candidate: Candidate) => {
    setLoading(candidate.key);
    setFailed(false);
    try {
      const block = await candidate.load();
      if (!block) throw new Error('stat block missing');
      onPick(candidate, block);
    } catch (err) {
      console.error('[npc stat block] Loading the stat block failed:', err);
      setFailed(true);
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface-sunken px-4 py-3">
        <p className="text-sm text-fg-secondary">
          {draft.form ? formatMessage(s.current, { name: draft.basedOn ?? (draft.source === 'new' ? s.sources.new : draft.name) }) : s.nothingYet}
        </p>
        <Button type="button" size="sm" variant="secondary" icon="plus" onClick={onEmpty}>
          {s.startEmpty}
        </Button>
      </div>
      <SearchField label={s.search} value={query} onChange={setQuery} placeholder={s.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
      {failed && <Alert tone="danger">{s.loadFailed}</Alert>}
      {results.length === 0 ? (
        <p className="text-xs text-fg-muted">{s.noResults}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2" aria-label={s.results}>
          {results.map((candidate) => (
            <li key={candidate.key}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface px-3 py-2 text-left text-sm text-fg-secondary hover:bg-surface-hover"
                disabled={loading !== null}
                onClick={() => void pick(candidate)}
              >
                <span className="min-w-0 truncate text-fg">{candidate.label}</span>
                <span className="flex shrink-0 items-center gap-2 text-2xs text-fg-muted">
                  {loading === candidate.key && <Icon name="loader" className="animate-spin text-accent" />}
                  <span>{s.sources[candidate.source]}</span>
                  {candidate.challengeRating !== null && <span>{formatMessage(s.cr, { cr: formatChallengeRating(candidate.challengeRating) })}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default withSrdNames(NpcStatBlockEditor);
