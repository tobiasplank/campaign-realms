/**
 * The sheet of a commoner with class levels (plan section 7.2) in the content
 * area; loads the SRD rules content for it.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import CharacterSheetView from '../character/CharacterSheetView';
import { createRulesLabels } from '../character/labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterWizard';
import '../../i18n/parts/content';
import { commonerContentSources } from '../../lib/campaignContent/characterContent';
import type { CampaignLibrary } from '../../lib/campaignContent/library';
import { createRulesContent, type ContentSource } from '../../lib/rules/srd521/content';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import type { CharacterBuild } from '../../lib/rules/srd521/types';
import { loadWizardSources } from '../../lib/srd/wizardSources';
import { formatMessage } from '../../lib/ui/format';
import styles from '../../styles/sheet.late.css?url';

export { styles };

type SourcesState = { kind: 'loading' } | { kind: 'ready'; sources: ContentSource[] } | { kind: 'failed' };

/** The sheet of a commoner with class levels, for the content area */
export default function CommonerSheet({ build, library, lang, dictionary }: { build: CharacterBuild; library: CampaignLibrary; lang: string; dictionary: TranslationDictionary }) {
  const t = dictionary.contentWizard.commoner;
  const [state, setState] = useState<SourcesState>({ kind: 'loading' });
  useEffect(() => {
    let active = true;
    loadWizardSources()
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
