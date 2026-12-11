/**
 * Commoners with class levels (plan section 7.2): the build steps of the
 * character wizard inside the commoner wizard. The SRD rules content is loaded
 * only once a commoner has class levels; campaign content counts as unlocked,
 * because commoners are DM content.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import type { TranslationDictionary } from '../../../i18n/en';
import { formatMessage } from '../../../lib/ui/format';
import CharacterSheetView, { AbilityGrid, CombatStats } from '../../character/CharacterSheetView';
import { createRulesLabels } from '../../character/labels';
import { BuildIssues, embedSteps, stepLabelsOf, useBuildSteps } from '../../character/wizard/buildSteps';
import type { CharacterDraft } from '../../character/wizard/types';
import { commonerContentSources } from '../../../lib/campaignContent/characterContent';
import type { CampaignLibrary } from '../../../lib/campaignContent/library';
import { createRulesContent, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import { createEmptyBuild } from '../../../lib/rules/srd521/index';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { STORY_FIELDS, type StoryField } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { ContentDraft } from './draft';

type SourcesState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; sources: ContentSource[] } | { kind: 'failed' };

/** Loaded once per page; the SRD only changes with a new seed */
let cachedSources: Promise<ContentSource[]> | null = null;

function loadSources(): Promise<ContentSource[]> {
  cachedSources ??= fetch('/api/srd/wizard', { headers: { Accept: 'application/json' } })
    .then(async (response) => {
      const body = (await response.json().catch(() => ({}))) as { sources?: ContentSource[] };
      if (!response.ok || !Array.isArray(body.sources)) throw new Error(`HTTP ${response.status}`);
      return body.sources;
    })
    .catch((err: unknown) => {
      cachedSources = null;
      throw err;
    });
  return cachedSources;
}

const EMPTY_CONTENT = createRulesContent([]);
const emptyStory = () => Object.fromEntries(STORY_FIELDS.map((field) => [field, ''])) as Record<StoryField, string>;

export interface CommonerBuild {
  /** Steps below the combat step; empty without class levels */
  steps: WizardStep<ContentDraft>[];
  /** Loading notice or failure for the combat step */
  status: React.ReactNode;
  /** Preview column while the commoner has class levels */
  aside: React.ReactNode;
}

export function useCommonerBuild({
  data,
  setBuild,
  library,
  lang,
  dictionary,
}: {
  data: ContentDraft;
  setBuild: (build: CharacterBuild) => void;
  library: CampaignLibrary;
  lang: string;
  dictionary: TranslationDictionary;
}): CommonerBuild {
  const t = dictionary.contentWizard.commoner;
  const build = data.commoner.build;
  const [state, setState] = useState<SourcesState>({ kind: 'idle' });

  useEffect(() => {
    if (!build || state.kind !== 'idle') return;
    setState({ kind: 'loading' });
    loadSources()
      .then((sources) => setState({ kind: 'ready', sources }))
      .catch((err) => {
        console.error('[content] Loading the rules content failed:', err);
        setState({ kind: 'failed' });
      });
  }, [build, state.kind]);

  const content: RulesContent = useMemo(() => {
    if (state.kind !== 'ready') return EMPTY_CONTENT;
    const revisions = new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]));
    return createRulesContent(commonerContentSources(state.sources, library.ruleset.manifest, library.entries, revisions));
  }, [state, library]);
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content), [dictionary, lang, content]);

  const story = useMemo(emptyStory, []);
  const view = (draft: ContentDraft): CharacterDraft => ({
    build: draft.commoner.build ?? createEmptyBuild(),
    notes: '',
    name: draft.name,
    portrait: null,
    story,
    references: {},
  });
  const current = view(data);
  const update = (patch: Partial<CharacterDraft>) => {
    if (patch.build) setBuild(patch.build);
  };
  const steps = useBuildSteps({ data: current, update, content, labels, dictionary, rulesOptions: {}, keyPrefix: 'commoner-' });

  const ready = Boolean(build) && state.kind === 'ready';
  const inner: WizardStep<CharacterDraft>[] = ready ? [steps.classStep, steps.originStep, steps.abilitiesStep, steps.alignmentStep] : [];
  const sheetStep: WizardStep<CharacterDraft> = {
    key: 'commoner-sheet',
    label: t.sheetStep,
    hideAside: true,
    render: ({ goTo }) => (
      <div className="space-y-6">
        <WizardStepHeader title={t.sheetStep} description={t.sheetText} />
        <BuildIssues
          issues={steps.issues}
          labels={labels}
          t={dictionary.characterWizard.summaryStep}
          issueTarget={steps.issueTarget}
          stepLabels={stepLabelsOf(inner)}
          goTo={goTo}
        />
        <CharacterSheetView sheet={steps.sheet} content={content} labels={labels} dictionary={dictionary} />
      </div>
    ),
  };

  const status = !build ? null : state.kind === 'failed' ? (
    <Alert tone="danger">{t.rulesFailed}</Alert>
  ) : state.kind !== 'ready' ? (
    <p className="flex items-center gap-2 text-sm text-fg-muted" aria-live="polite">
      <Icon name="loader" className="animate-spin text-accent" />
      {t.rulesLoading}
    </p>
  ) : null;

  const aside =
    ready && steps.resolved.classEntry ? (
      <div className="space-y-4">
        <span className="block text-2xs text-fg-muted">
          {[labels.text(steps.resolved.species?.name), labels.classes(steps.resolved.classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))), formatMessage(dictionary.characterWizard.preview.level, { level: current.build.level })]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <AbilityGrid sheet={steps.sheet} labels={labels} />
        <CombatStats sheet={steps.sheet} labels={labels} dictionary={dictionary} />
      </div>
    ) : null;

  // Open points don't block saving: the DM may finish a commoner later
  const optional = (list: WizardStep<ContentDraft>[]): WizardStep<ContentDraft>[] =>
    list.map((step) => ({ ...step, validate: undefined, children: step.children ? optional(step.children) : undefined }));
  return { steps: ready ? optional(embedSteps([...inner, sheetStep], view, update)) : [], status, aside };
}

/** The sheet of a commoner with class levels, for the content area */
export function CommonerSheet({ build, library, lang, dictionary }: { build: CharacterBuild; library: CampaignLibrary; lang: string; dictionary: TranslationDictionary }) {
  const t = dictionary.contentWizard.commoner;
  const [state, setState] = useState<SourcesState>({ kind: 'loading' });
  useEffect(() => {
    let active = true;
    loadSources()
      .then((sources) => active && setState({ kind: 'ready', sources }))
      .catch((err) => {
        console.error('[content] Loading the rules content failed:', err);
        if (active) setState({ kind: 'failed' });
      });
    return () => {
      active = false;
    };
  }, []);
  const content = useMemo(() => {
    if (state.kind !== 'ready') return null;
    const revisions = new Map(library.entries.map((entry) => [entry.id, entry.handle.revision]));
    return createRulesContent(commonerContentSources(state.sources, library.ruleset.manifest, library.entries, revisions));
  }, [state, library]);
  const labels = useMemo(() => (content ? createRulesLabels(dictionary, lang, content) : null), [dictionary, lang, content]);
  const sheet = useMemo(() => (content ? deriveCharacterSheet(build, content) : null), [build, content]);
  if (state.kind === 'failed') return <Alert tone="danger">{t.rulesFailed}</Alert>;
  if (!content || !labels || !sheet) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted" aria-live="polite">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.rulesLoading}
      </p>
    );
  }
  const resolved = resolveBuild(build, content);
  const summary = [labels.text(resolved.species?.name), labels.text(resolved.classEntry?.name), formatMessage(dictionary.characterWizard.preview.level, { level: build.level })];
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold text-fg">{summary.filter(Boolean).join(' · ')}</p>
      <CharacterSheetView sheet={sheet} content={content} labels={labels} dictionary={dictionary} />
    </div>
  );
}
