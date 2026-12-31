/**
 * Stat block of an NPC in the steps of the creature editor (plan
 * 20261229_plan_npc_like_characters.md, phase 3). DM roles only. For new
 * values they start empty or copy a stat block they find through the search: SRD
 * monsters the campaign keeps, its own creatures, the stat blocks of its
 * commoners and of other NPCs. The copy is independent. A copy that stays unchanged keeps every
 * language of the original.
 */
import { useEffect, useMemo, useState } from 'react';
import type { NpcEditorProps } from './NpcClassEditor';
import { withSrdNames } from '../../base/withRules';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import TextField from '../../base/TextField';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import PortraitImage from '../../character/PortraitImage';
import IdentityGate from '../../identity/IdentityGate';
import StatBlock from '../../content/StatBlock';
import { formatChallengeRating } from '../../content/statBlockLines';
import { CreatureAbilityFields, creatureProblem, CreatureSectionFields, CreatureTypeFields, CreatureVitalsFields } from '../../content/wizard/CreatureFields';
import { offeredChoices, statBlockChoices } from '../../content/wizard/statBlockRefs';
import { getTranslations } from '../../../i18n';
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
import { npcPath } from '../../../lib/campaign/paths';
import { loadCampaignLibrary, type CampaignLibrary } from '../../../lib/campaignContent/library';
import { blankCreature, creatureFromMonster, creatureToMonster, syncCreature, type CreatureForm } from '../../../lib/campaignContent/drafts';
import type { SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import type { CharacterCardSection } from '../../../lib/rules/srd521/parse';
import { loadMonsterIndex } from '../../../lib/companions/creatures';
import type { SectionHandle } from '../../../lib/characters/client';
import { localize, type LocalizedText } from '../../../lib/srd/content';
import type { SrdName } from '../../../lib/srd/load';
import type { MonsterData } from '../../../lib/srd/schema';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../lib/npcs/client';
import { saveNpcStatBlock } from '../../../lib/npcs/saving';
import { givenValues, ownValues, valuesPrint, type BaseOrigin } from '../../../lib/npcs/given';
import { giveNpcValues } from '../../../lib/npcs/giveStore';
import { campaignCandidates, srdCandidates, type Candidate } from '../../../lib/npcs/statBlockSources';
import { npcStatBlockSheet, parseNpcStatBlockSheet, type NpcStatBlockSheet, type StatBlockSource } from '../../../lib/npcs/statBlock';
import type { NpcBase } from '../../../lib/npcs/secret';
import { loadNpcBase, saveTemplatePrint } from '../../../lib/npcs/secretStore';
import { baseOf, campaignTemplate, templateChanged } from '../../../lib/npcs/template';
import { npcsLike, saveTemplate, TemplateMoved } from '../../../lib/npcs/templateStore';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import type { TemplateChoice } from './NpcTemplateSave';

// Loaded when they are shown: they belong to one step or one question
const NpcBasePicker = later(() => import('./NpcBasePicker'), { spinner: true });
const NpcTemplateSave = later(() => import('./NpcTemplateSave'));
const NpcReplaceLevels = later(() => import('./NpcReplaceLevels'));

interface NpcBlockEditorProps extends NpcEditorProps {
  /** Other values are wanted: the first step offers stat blocks to copy, also when there is one */
  anew: boolean;
  /** SRD items of the gear line */
  srd: SrdIndexEntry[];
  srdLanguages: SrdName[];
}

interface Loaded {
  record: NpcRecord;
  list: NpcListResponse;
  keys: CampaignKeys;
  library: CampaignLibrary;
  card: CharacterCardSection | null;
  sheet: { value: NpcStatBlockSheet; handle: SectionHandle } | null;
  /** The creature its values were copied from; null when nobody knows it */
  base: NpcBase | null;
  /** The sheet holds class levels, which the stat block replaces */
  replacesBuild: boolean;
  /** Only for new values */
  candidates: Candidate[];
}

interface Draft {
  name: string;
  source: StatBlockSource;
  /** Kept while the same stat block is edited; another one gets a new id when it is stored */
  assigned?: string;
  /** What a stat block picked now was copied from */
  origin: BaseOrigin | null;
  /** Its attacks could not all be read and linked */
  unread?: true;
  /** Label of the copied stat block */
  basedOn: string | null;
  form: CreatureForm | null;
  /** The copied stat block and its form as copied: kept when the form stays unchanged */
  original: { name: LocalizedText; data: MonsterData; form: string } | null;
}

function NpcBlockEditor(props: NpcBlockEditorProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function Loader(props: NpcBlockEditorProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const { campaignId, identity, dictionary, lang, anew } = props;
  const t = dictionary.npcs;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded> => {
      const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const record = list.records.find((entry) => entry.publicId === props.npcPublicId);
      if (!record || !keys.dmKeypair) throw new Error('npc not found');
      const [card, sheet, library] = await Promise.all([
        openNpcSection(record, 'card', list, keys, identity),
        openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity),
        loadCampaignLibrary(campaignId, keys, identity),
      ]);
      // A sheet of the other kind (class levels) is replaced; anything else unreadable stops here
      const build = !sheet.ok && sheet.reason === 'damaged' ? await openNpcSection(record, 'sheet', list, keys, identity) : null;
      if (!sheet.ok && sheet.reason !== 'missing' && !build?.ok) throw new Error(`sheet ${sheet.reason}`);
      const pick = async () => {
        const [index, own] = await Promise.all([loadMonsterIndex(), campaignCandidates(record, list, library, keys, identity, lang)]);
        return [...own, ...srdCandidates(index, library, lang)];
      };
      // Without it the values are changed for the NPC alone
      const base =
        sheet.ok && !anew
          ? await loadNpcBase(campaignId, record.id, keys, identity).catch((err: unknown) => {
              console.error('[npc stat block] Reading the creature failed:', err instanceof Error ? err.name : 'unknown');
              return null;
            })
          : null;
      return {
        record,
        list,
        keys,
        library,
        base: sheet.ok ? baseOf(sheet.value, base) : null,
        card: card.ok ? card.value : null,
        sheet: sheet.ok ? { value: sheet.value, handle: sheet.handle } : null,
        replacesBuild: Boolean(build?.ok),
        candidates: anew || !sheet.ok ? await pick() : [],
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
  }, [campaignId, identity, props.npcPublicId, lang, anew]);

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

function Editor(props: NpcBlockEditorProps & { identity: Identity; dictionary: TranslationDictionary; loaded: Loaded }) {
  const { lang, identity, dictionary, loaded } = props;
  const { record } = loaded;
  const n = dictionary.npcs;
  const s = dictionary.npcs.statBlock;
  const steps_ = dictionary.contentWizard.steps;
  const npcHref = npcPath(props.campaignPublicId, record.publicId);
  const npcName = loaded.card?.name || n.unnamed;
  /** The stat block it has is changed; otherwise the first step picks one */
  const editing = loaded.sheet !== null && !props.anew;
  const refs = useMemo(() => statBlockChoices(props.srd, props.srdLanguages, offeredChoices(loaded.library, JSON.stringify(loaded.sheet?.value ?? null)), lang), [props.srd, props.srdLanguages, loaded.library, loaded.sheet, lang]);

  const initial = useMemo<Draft>(() => {
    const sheet = loaded.sheet?.value;
    if (!sheet) return { name: '', source: 'new', origin: null, basedOn: null, form: null, original: null };
    const form = creatureFromMonster(sheet.statBlock, lang, refs.names);
    return { name: localize(sheet.name, lang), source: sheet.source, ...(sheet.assigned ? { assigned: sheet.assigned } : {}), origin: null, basedOn: null, form, original: { name: sheet.name, data: sheet.statBlock, form: JSON.stringify(form) } };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draft starts once from what was loaded
  }, []);
  const [data, setData] = useState<Draft>(initial);
  const [submitting, setSubmitting] = useState(false);
  /** The question where the change applies, with the state of the creature it shows */
  const [scope, setScope] = useState<(TemplateChoice & { print: string }) | null>(null);
  /** The question whether the class levels go */
  const [replacing, setReplacing] = useState(false);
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

  const nameField = data.form && <TextField label={s.name} hint={s.nameHint} value={data.name} onChange={(name) => update({ name })} required maxLength={120} />;
  const nameProblem = (draft: Draft) => (draft.name.trim() ? null : formatMessage(dictionary.contentWizard.required, { field: s.name }));
  const steps: WizardStep<Draft>[] = [];
  if (!editing) {
    steps.push({
      key: 'base',
      label: s.baseStep,
      validate: (draft) => (draft.form ? nameProblem(draft) : s.pickFirst),
      render: () => (
        <div className="space-y-5">
          {header(s.baseStep)}
          <NpcBasePicker
            candidates={loaded.candidates}
            chosen={data.form && { source: data.source, label: data.basedOn }}
            lang={lang}
            dictionary={dictionary}
            onPick={(candidate, block) => {
              const form = creatureFromMonster(block.data, lang, refs.names);
              update({ name: localize(block.name, lang), source: candidate.source, assigned: undefined, origin: block.origin, unread: block.unread, basedOn: candidate.label, form, original: { name: block.name, data: block.data, form: JSON.stringify(form) } });
            }}
            onEmpty={() => update({ source: 'new', assigned: undefined, origin: null, unread: undefined, basedOn: null, form: syncCreature(blankCreature(lang), lang, refs.names), original: null })}
          />
          {nameField}
        </div>
      ),
    });
  }
  if (data.form) {
    const fields = { form: data.form, onChange: setForm, lang, dictionary, refs };
    steps.push(
      step(
        'type',
        steps_.basics,
        <>
          {editing && nameField}
          <CreatureTypeFields {...fields} />
        </>,
        (draft) => (editing ? nameProblem(draft) : null) ?? check('type')(draft),
      ),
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
        {rebased(data) && <Alert tone="info">{s.resetsPlay}</Alert>}
        {preview && <StatBlock name={preview.name} data={preview.data} locale={lang} dictionary={dictionary} />}
      </div>
    ),
  });

  /** Null when nobody has to choose: the values stay, or come from no creature of the campaign */
  const askScope = async (values: MonsterData): Promise<(TemplateChoice & { print: string }) | null> => {
    const { base, sheet, list, keys } = loaded;
    if (!editing || !base || values === sheet?.value.statBlock) return null;
    const found = campaignTemplate(base.ref, await loadCampaignLibrary(props.campaignId, keys, identity));
    if (!found) return null;
    const print = await valuesPrint(found.data);
    const others = await npcsLike(props.campaignId, base.ref, record.id, list, keys, identity).catch((err: unknown) => {
      console.error('[npc stat block] Looking for other NPCs failed:', err instanceof Error ? err.name : 'unknown');
      return [];
    });
    return { template: localize(found.name, lang), changed: templateChanged(base, { print }), open: found.visibility !== 'gm', others, print };
  };

  /** `both`: the answer of the question */
  const submit = async (both?: boolean) => {
    const block = result(data);
    if (!block) return;
    setSubmitting(true);
    setNotice(null);
    try {
      const asked = both === undefined ? await askScope(block.data) : null;
      if (asked) {
        setScope(asked);
        setSubmitting(false);
        return;
      }
      // The creature first: when the NPC can't be saved then, its page tells about the creature
      const { base } = loaded;
      const print = both && base && scope ? await saveTemplate(props.campaignId, base.ref, block.data, scope.print, loaded.keys, identity) : null;
      if (data.assigned) await saveNpcStatBlock(record, npcStatBlockSheet(block.name, block.data, data.source, data.assigned), loaded.sheet, rebased(data), loaded.list, loaded.keys, identity);
      else {
        const assigned = crypto.randomUUID();
        // A picked stat block came with its attacks linked
        const given = data.basedOn !== null ? givenValues({ ...block, origin: data.origin, unread: data.unread }, data.source, assigned) : await ownValues(block.name, block.data, data.source, assigned);
        await giveNpcValues(record, given, loaded.sheet, rebased(data), loaded.list, loaded.keys, identity);
      }
      if (base && print) {
        await saveTemplatePrint(props.campaignId, record.id, base, print, loaded.keys, identity).catch((err: unknown) =>
          console.error('[npc stat block] Noting the creature failed:', err instanceof Error ? err.name : 'unknown'),
        );
      }
      queueToast(s.saved);
      window.location.assign(npcHref);
    } catch (err) {
      console.error('[npc stat block] Saving failed:', err);
      setScope(null);
      setNotice({ tone: 'danger', message: err instanceof TemplateMoved ? s.scopeStale : n.failedAction });
      setSubmitting(false);
    }
  };

  const aside = preview ? (
    <div className="space-y-2">
      {loaded.card && <PortraitImage portrait={loaded.card.portrait} art={loaded.card.art} alt="" className="realm-picture-rows__picture realm-picture-rows__picture--large" />}
      <span className="block font-serif font-bold text-heading truncate">{npcName}</span>
      <span className="block text-2xs text-fg-muted">{[localize(preview.name, lang), localize(preview.data.typeLine, lang)].filter(Boolean).join(' · ')}</span>
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          [dictionary.statBlock.armorClass, String(preview.data.armorClass)],
          [dictionary.statBlock.hitPoints, String(preview.data.hitPoints.average)],
          [dictionary.statBlock.challenge, formatChallengeRating(preview.data.challengeRating)],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-2xs text-fg-muted">{label}</dt>
            <dd className="font-serif text-2xl text-heading">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  ) : (
    <p className="text-xs text-fg-muted">{s.previewEmpty}</p>
  );

  return (
    <>
      <Wizard
        title={formatMessage(loaded.sheet ? s.editTitle : s.createTitle, { name: npcName })}
        subtitle={editing ? s.editSubtitle : s.subtitle}
        steps={steps}
        data={data}
        onUpdate={update}
        labels={dictionary.wizard}
        submitLabel={editing ? dictionary.wizard.save : s.submit}
        saveAnytime={editing}
        submittingLabel={dictionary.characterWizard.submitting}
        isSubmitting={submitting}
        onSubmit={() => (loaded.replacesBuild ? setReplacing(true) : void submit())}
        cancelHref={npcHref}
        isDirty={dirty && !submitting}
        notice={notice}
        aside={aside}
      />
      {replacing && (
        <NpcReplaceLevels
          onReplace={() => {
            setReplacing(false);
            void submit();
          }}
          onClose={() => setReplacing(false)}
          dictionary={dictionary}
        />
      )}
      {scope && <NpcTemplateSave name={npcName} choice={scope} busy={submitting} onSave={(both) => void submit(both)} onClose={() => setScope(null)} lang={lang} dictionary={dictionary} />}
    </>
  );
}

export default withSrdNames(NpcBlockEditor);
