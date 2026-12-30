/**
 * Sheet with class levels for an NPC (plan 20261211_plan_phaseP2e_npcs,
 * phase P2e-4): the build steps of the character wizard (class, origin,
 * abilities, alignment) and a summary. DM roles only. Name, story and
 * portrait stay on the NPC profile; the sheet is stored when the DM
 * finishes, sealed for the DM key (and the assigned member with play
 * permission).
 */
import { useEffect, useMemo, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import CharacterSheetView, { AbilityGrid, CombatStats } from '../../character/CharacterSheetView';
import { createRulesLabels } from '../../character/labels';
import type { CharacterDraft } from '../../character/wizard/types';
import { BuildIssues, stepLabelsOf, useBuildSteps } from '../../character/wizard/buildSteps';
import { RollStreamProvider } from '../../play/RollStream';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaign';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/npcs';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import { commonerContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { collectReferences } from '../../../lib/rules/srd521/references';
import { createEmptyBuild } from '../../../lib/rules/srd521/index';
import { isComplete } from '../../../lib/rules/srd521/validate';
import { SECTION_VERSION, STORY_FIELDS, type CharacterCardSection, type CharacterSheetSection, type StoryField } from '../../../lib/rules/srd521/parse';
import type { SectionHandle } from '../../../lib/characters/client';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../lib/npcs/client';
import { saveNpcSheet } from '../../../lib/npcs/saving';
import { parseNpcStatBlockSheet } from '../../../lib/npcs/statBlock';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';

export interface NpcSheetWizardProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  npcPublicId: string;
  sources: ContentSource[];
}

interface Loaded {
  record: NpcRecord;
  list: NpcListResponse;
  keys: CampaignKeys;
  content: RulesContent;
  card: { value: CharacterCardSection; handle: SectionHandle } | null;
  sheet: { value: CharacterSheetSection; handle: SectionHandle } | null;
  /** The sheet section holds a stat block, which the class levels replace */
  replacesStatBlock: boolean;
}

const emptyStory = () => Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as Record<StoryField, string>;

function NpcSheetWizard(props: NpcSheetWizardProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Loader {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function Loader(props: NpcSheetWizardProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const { campaignId, identity, dictionary } = props;
  const t = dictionary.npcs;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded> => {
      const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const record = list.records.find((entry) => entry.publicId === props.npcPublicId);
      if (!record || !keys.dmKeypair) throw new Error('npc not found');
      const [card, sheet, context] = await Promise.all([
        openNpcSection(record, 'card', list, keys, identity),
        openNpcSection(record, 'sheet', list, keys, identity),
        loadCampaignContext(campaignId, keys, identity),
      ]);
      // A stat block in the sheet section is replaced by the class levels
      const statBlock = !sheet.ok && sheet.reason === 'damaged' ? await openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity) : null;
      if (!sheet.ok && sheet.reason !== 'missing' && !statBlock?.ok) throw new Error(`sheet ${sheet.reason}`);
      const content = createRulesContent(
        // NPCs are DM content: every campaign option counts as unlocked, as for commoners
        commonerContentSources(props.sources, context.library.ruleset.manifest, context.library.entries, context.revisions),
      );
      return {
        record,
        list,
        keys,
        content,
        card: card.ok ? { value: card.value, handle: card.handle } : null,
        sheet: sheet.ok ? { value: sheet.value, handle: sheet.handle } : null,
        replacesStatBlock: Boolean(statBlock?.ok),
      };
    })()
      .then((next) => active && setLoaded(next))
      .catch((err) => {
        console.error('[npc sheet] Loading failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, props.npcPublicId, props.sources]);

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

function Editor(props: NpcSheetWizardProps & { identity: Identity; dictionary: TranslationDictionary; loaded: Loaded }) {
  const { lang, identity, dictionary, loaded, campaignId } = props;
  const { content, record } = loaded;
  const t = dictionary.characterWizard;
  const n = dictionary.npcs;
  const npcHref = `${campaignPlayersPath(props.campaignPublicId)}/npcs/${record.publicId}?tab=sheet`;
  const name = loaded.card?.value.name || n.unnamed;

  const initial = useMemo<CharacterDraft>(
    () => ({
      build: loaded.sheet?.value.build ?? createEmptyBuild(),
      notes: loaded.sheet?.value.notes ?? '',
      name,
      portrait: null,
      story: emptyStory(),
      references: loaded.sheet?.value.references ?? {},
      ...(loaded.sheet?.value.companions ? { companions: loaded.sheet.value.companions } : {}),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the draft starts once from what was loaded
    [],
  );
  const [data, setData] = useState<CharacterDraft>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, data.references), [dictionary, lang, content, data.references]);
  const update = (patch: Partial<CharacterDraft>) => {
    setNotice(null);
    setData((previous) => ({ ...previous, ...patch }));
  };
  // DM roles build NPCs freely: no campaign limits on level or ability methods
  const rulesOptions = useMemo(() => ({}), []);
  const build = useBuildSteps({ data, update, content, labels, dictionary, rulesOptions });
  const { resolved, sheet, issues } = build;
  const dirty = JSON.stringify(data) !== JSON.stringify(initial);

  const steps: WizardStep<CharacterDraft>[] = [
    build.classStep,
    build.originStep,
    build.abilitiesStep,
    build.alignmentStep,
    {
      key: 'summary',
      label: t.steps.summary,
      hideAside: true,
      validate: () => (isComplete(issues) ? null : t.validation.incomplete),
      render: ({ goTo }) => (
        <div className="space-y-6">
          <WizardStepHeader title={t.summaryStep.title} description={n.sheetSummary} />
          {loaded.replacesStatBlock && <Alert tone="warning">{n.sheetReplacesStatBlock}</Alert>}
          <BuildIssues issues={issues} labels={labels} t={t.summaryStep} issueTarget={build.issueTarget} stepLabels={stepLabelsOf(steps)} goTo={goTo} />
          <h3 className="font-serif text-xl font-bold text-heading">{name}</h3>
          <CharacterSheetView sheet={sheet} content={content} labels={labels} dictionary={dictionary} />
        </div>
      ),
    },
  ];

  const submit = async () => {
    setSubmitting(true);
    setNotice(null);
    try {
      const value: CharacterSheetSection = { version: SECTION_VERSION, build: data.build, notes: data.notes };
      const references = collectReferences(data.build, content, data.references);
      if (Object.keys(references).length > 0) value.references = references;
      if (data.companions && data.companions.length > 0) value.companions = data.companions;
      await saveNpcSheet(record, value, loaded.sheet, loaded.card, loaded.list, loaded.keys, identity);
      queueToast(n.sheetSaved);
      window.location.assign(npcHref);
    } catch (err) {
      console.error('[npc sheet] Saving failed:', err);
      setNotice({ tone: 'danger', message: n.failedAction });
      setSubmitting(false);
    }
  };

  const aside = resolved.classEntry ? (
    <div className="space-y-4">
      <div>
        <span className="block font-serif font-bold text-heading truncate">{name}</span>
        <span className="block text-2xs text-fg-muted">
          {[labels.text(resolved.species?.name), labels.classes(resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))), formatMessage(t.preview.level, { level: data.build.level })]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <AbilityGrid sheet={sheet} labels={labels} />
      <CombatStats sheet={sheet} labels={labels} dictionary={dictionary} />
    </div>
  ) : (
    <p className="text-xs text-fg-muted">{t.preview.empty}</p>
  );

  return (
    <RollStreamProvider campaignId={campaignId} identity={identity} characterName={name} labels={dictionary.rollStream}>
      <Wizard
        title={formatMessage(loaded.sheet ? n.sheetEditTitle : n.sheetCreateTitle, { name })}
        subtitle={n.sheetSubtitle}
        icon="swords"
        steps={steps}
        data={data}
        onUpdate={update}
        labels={dictionary.wizard}
        submitLabel={n.sheetSubmit}
        submittingLabel={t.submitting}
        isSubmitting={submitting}
        onSubmit={() => void submit()}
        cancelHref={npcHref}
        isDirty={dirty && !submitting}
        notice={notice}
        aside={aside}
      />
    </RollStreamProvider>
  );
}

export default withRules(NpcSheetWizard);
