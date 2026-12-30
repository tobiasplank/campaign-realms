/**
 * Rules alignment page (plan 20261206_plan_level_up.md, section 6): the
 * character as it is on the left, adjusted to the campaign's rules on the
 * right, with the decisions where the rules leave a choice. Saving writes a
 * new revision of sheet and card; the original stays as an older version
 * (and, when joining, optionally as a copy outside the campaign).
 *
 * - Joining: afterwards the character is assigned to the campaign.
 * - Rule change: the character stays in its campaign.
 * When choices are open after the adjustment, the character becomes a draft
 * and continues in the character wizard (which assigns it when complete).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import BackLink from '../../base/BackLink';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import IdentityGate from '../../identity/IdentityGate';
import CampaignRulesGate from '../CampaignRulesGate';
import EditGate from '../EditGate';
import EditHold from '../EditHold';
import { useAllowances } from '../useAllowances';
import { withoutAllowed } from '../../../lib/characters/allowances';
import { sheetDifferences } from '../proposalText';
import { rollDie } from '../wizard/StepContent';
import { createRulesLabels, type RulesLabels } from '../labels';
import { reportSheetSave } from '../logReport';
import { RollStreamProvider, useRollStream } from '../../play/RollStream';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/advancing';
import '../../../i18n/parts/base';
import '../../../i18n/parts/rollStream';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/dashboards';
import '../../../i18n/parts/identity';
import type { TranslationDictionary } from '../../../i18n/en';
import { ABILITIES } from '../../../lib/srd/schema';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { campaignPath } from '../../../lib/campaign/invites';
import { toConformRules, toRulesOptions, type CampaignCharacterRules } from '../../../lib/campaign/rules';
import { characterEditPath, characterPath } from '../../../lib/characters/paths';
import {
  assignSections,
  CharacterApiError,
  duplicateCharacter,
  openOwnSection,
  createCheckpoint,
  saveSection,
  saveSectionWithLog,
  setCharacterStatus,
  type SectionHandle,
  type SectionValues,
} from '../../../lib/characters/client';
import type { CharacterRecord } from '../../../lib/characters/wire';
import type { ContentSource, RulesContent } from '../../../lib/rules/srd521/content';
import { conformBuild, type ConformDecisions, type Conflict } from '../../../lib/rules/srd521/conform';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { collectReferences } from '../../../lib/rules/srd521/references';
import { freePlacesAsHints } from '../../../lib/rules/srd521/problems';
import { isComplete, validateResolved } from '../../../lib/rules/srd521/validate';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';

export interface ConformCampaign {
  id: string;
  publicId: string;
  title: string;
  rules: CampaignCharacterRules;
}

interface RulesConformProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CharacterRecord;
  campaign: ConformCampaign;
  /** True when the character joins the campaign afterwards */
  joining: boolean;
}

interface Opened {
  card: { value: SectionValues['card']; handle: SectionHandle };
  sheet: { value: SectionValues['sheet']; handle: SectionHandle };
}

type ConformLabels = TranslationDictionary['conform'];

const classLine = (build: CharacterBuild, content: RulesContent, labels: RulesLabels) =>
  labels.classes(resolveBuild(build, content).classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level })));

/** Decision controls and explanation of one conflict */
function ConflictBlock({
  conflict,
  decisions,
  onChange,
  before,
  after,
  labels,
  dictionary,
}: {
  conflict: Conflict;
  decisions: ConformDecisions;
  onChange: (decisions: ConformDecisions) => void;
  before: CharacterSheet;
  after: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.conform;
  const methods = dictionary.characterWizard.abilitiesStep.methods;
  const stream = useRollStream();
  const roll = () => {
    const rolls = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => rollDie(6)));
    stream?.({ occasion: { kind: 'ability-scores' }, formula: '4d6', dice: rolls });
    onChange({ ...decisions, abilityMethod: 'rolled', rolls });
  };

  let title: string;
  let text: string;
  let control: React.ReactNode = null;
  switch (conflict.kind) {
    case 'homebrew':
      title = t.homebrewTitle;
      text = t.homebrewText;
      break;
    case 'multiclass':
      title = t.multiclassTitle;
      text = formatMessage(t.multiclassText, { level: after.level });
      control = (
        <SegmentedControl
          label={t.multiclassTitle}
          options={conflict.classes.map((ref) => ({ value: ref, label: labels.entry('class', ref) }))}
          value={conflict.chosen}
          onChange={(keepClass) => onChange({ ...decisions, keepClass })}
        />
      );
      break;
    case 'level':
      title = formatMessage(t.levelTitle, { from: conflict.from, to: conflict.to });
      text = formatMessage(t.levelText, { to: conflict.to });
      if (conflict.classes.length > 1) {
        control = (
          <SegmentedControl<string | null>
            label={title}
            options={[
              { value: null, label: t.levelLatest },
              ...conflict.classes.map((ref) => ({ value: ref, label: formatMessage(t.levelFromClass, { class: labels.entry('class', ref) }) })),
            ]}
            value={conflict.chosen}
            onChange={(lowerFrom) => onChange({ ...decisions, lowerFrom })}
          />
        );
      }
      break;
    case 'abilities':
      title = t.abilitiesTitle;
      text = formatMessage(t.abilitiesText, { method: methods[conflict.from] });
      control = (
        <div className="space-y-3">
          {conflict.methods.length > 1 && (
            <SegmentedControl
              label={t.abilitiesTitle}
              options={conflict.methods.map((method) => ({ value: method, label: methods[method] }))}
              value={conflict.chosen}
              onChange={(abilityMethod) => onChange({ ...decisions, abilityMethod })}
            />
          )}
          {conflict.chosen === 'rolled' && (
            <Button variant="secondary" size="sm" icon="dices" onClick={roll}>
              {decisions.rolls ? t.rollAgain : t.roll}
            </Button>
          )}
          {conflict.needsRolls ? (
            <p className="text-2xs text-fg-muted">{t.rollsNeeded}</p>
          ) : (
            <ul className="grid gap-1 sm:grid-cols-2 text-xs text-fg-secondary">
              {ABILITIES.map((ability) => (
                <li key={ability}>
                  {formatMessage(t.abilityRow, { ability: labels.abilityShort(ability), before: before.abilities[ability].score, after: after.abilities[ability].score })}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
      break;
  }
  return (
    <div className="space-y-2 rounded-lg border border-line-accent bg-surface-sunken/40 p-3">
      <p className="text-sm font-semibold text-fg">{title}</p>
      <p className="text-xs text-fg-muted">{text}</p>
      {control}
    </div>
  );
}

function Column({ title, caption, line, rows, side, empty }: { title: string; caption: string; line: string; rows: { label: string; before: string; after: string }[]; side: 'before' | 'after'; empty: string }) {
  return (
    <section className="p-5 rounded-xl border border-line realm-surface space-y-3 min-w-0" aria-label={title}>
      <div>
        <h2 className="font-serif font-bold text-heading">{title}</h2>
        <p className="text-2xs text-fg-muted">{caption}</p>
        <p className="text-sm text-fg-secondary mt-1">{line}</p>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-fg-muted">{empty}</p>
      ) : (
        <dl className="divide-y divide-line-subtle text-xs">
          {rows.map((row) => (
            <div key={row.label} className="flex justify-between gap-3 py-1.5">
              <dt className="text-fg-muted">{row.label}</dt>
              <dd className={side === 'after' ? 'text-accent font-semibold text-right' : 'text-fg-secondary text-right'}>{side === 'after' ? row.after : row.before}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function Editor({
  record,
  identity,
  content,
  dictionary,
  lang,
  campaign,
  joining,
  opened,
}: Omit<RulesConformProps, 'userId' | 'sources'> & { identity: Identity; content: RulesContent; dictionary: TranslationDictionary; opened: Opened }) {
  const t: ConformLabels = dictionary.conform;
  const original = opened.sheet.value.build;
  const references = opened.sheet.value.references;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  const [decisions, setDecisions] = useState<ConformDecisions>({});
  const [keepCopy, setKeepCopy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copied = useRef(false);

  const rules = useMemo(() => toConformRules(campaign.rules, joining), [campaign.rules, joining]);
  const result = useMemo(() => conformBuild(original, references, content, rules, decisions), [original, references, content, rules, decisions]);
  const before = useMemo(() => deriveCharacterSheet(original, content), [original, content]);
  const after = useMemo(() => deriveCharacterSheet(result.build, content), [result.build, content]);
  const rows = sheetDifferences(before, after, labels, dictionary);
  const options = joining ? toRulesOptions(campaign.rules) : { ...toRulesOptions(campaign.rules), maxLevel: result.build.level };
  const { points: allowed, unknown: allowedUnknown } = useAllowances();
  const resolved = resolveBuild(result.build, content);
  const issues = freePlacesAsHints(withoutAllowed(validateResolved(resolved, content, options), resolved, allowed), resolved, content);
  const complete = isComplete(issues);
  const open = issues.filter((issue) => issue.severity !== 'warning');
  const name = opened.card.value.name || dictionary.characters.card.unnamed;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await createCheckpoint(record.id, 'before_change');
      // Once, also when a later step fails and the player tries again
      if (joining && keepCopy && !record.campaignId && !copied.current) {
        await duplicateCharacter(record, identity, (value) => formatMessage(dictionary.characters.card.copyName, { name: value }));
        copied.current = true;
      }
      const sheet: SectionValues['sheet'] = { ...opened.sheet.value, build: result.build };
      const collected = collectReferences(result.build, content, result.references);
      if (Object.keys(collected).length > 0) sheet.references = collected;
      else delete sheet.references;
      const { handle: sheetHandle, logId } = await saveSectionWithLog(record.id, 'sheet', sheet, opened.sheet.handle, identity);
      // A character already in the campaign: the log shows how it was aligned
      await reportSheetSave({ campaignId: campaign.id, logId, identity, characterName: name, before: opened.sheet.value, after: sheet, content, labels, dictionary, options, conform: rules, allowed });
      const card: SectionValues['card'] = { ...opened.card.value, level: result.build.level, classLabel: classLine(result.build, content, labels) };
      const cardHandle = await saveSection(record.id, 'card', card, opened.card.handle, identity);
      if (!complete) {
        await setCharacterStatus(record.id, 'draft');
        window.location.assign(joining ? `${characterEditPath(record.publicId)}?campaign=${campaign.publicId}` : characterEditPath(record.publicId));
        return;
      }
      if (joining) {
        const keys = await ensureCampaignKeys(campaign.id, identity);
        if (!keys.keys.campaign) throw new CharacterApiError(409, dictionary.characters.campaign.waitingForKey);
        if (!keys.state.dmPublicKeys) throw new CharacterApiError(409, dictionary.characters.errors.campaignKeysMissing);
        await assignSections(record.id, { card: cardHandle, sheet: sheetHandle }, keys);
        queueToast(formatMessage(t.savedJoin, { name, campaign: campaign.title }));
        window.location.assign(campaignPath(campaign.publicId));
      } else {
        queueToast(formatMessage(t.savedChange, { name }));
        window.location.assign(characterPath(record.publicId));
      }
    } catch (err) {
      console.error('[characters] Aligning with the campaign rules failed:', err);
      setError(err instanceof CharacterApiError && (err.status === 409 || err.status === 413) ? err.message : t.failed);
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto w-full space-y-6">
      <BackLink labels={dictionary.ui} fallbackName={dictionary.dashboard.title} />
      <header className="space-y-1">
        <h1 className="font-serif text-2xl font-bold text-heading">{t.title}</h1>
        <p className="text-sm text-fg-muted max-w-3xl">{formatMessage(joining ? t.subtitleJoin : t.subtitleChange, { name, campaign: campaign.title })}</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2 items-start">
        <Column
          title={t.original}
          caption={formatMessage(t.originalVersion, { revision: opened.sheet.handle.revision })}
          line={[name, classLine(original, content, labels), formatMessage(dictionary.characters.card.level, { level: original.level })].filter(Boolean).join(' · ')}
          rows={rows}
          side="before"
          empty={t.noChanges}
        />
        <div className="space-y-4 min-w-0">
          <Column
            title={t.adjusted}
            caption={formatMessage(joining ? t.adjustedJoin : t.adjustedChange, { campaign: campaign.title })}
            line={[name, classLine(result.build, content, labels), formatMessage(dictionary.characters.card.level, { level: result.build.level })].filter(Boolean).join(' · ')}
            rows={rows}
            side="after"
            empty={t.noChanges}
          />
          <section className="space-y-3" aria-label={t.decisions}>
            <h2 className="text-sm font-semibold text-fg">{t.decisions}</h2>
            {result.conflicts.map((conflict) => (
              <ConflictBlock key={conflict.kind} conflict={conflict} decisions={decisions} onChange={setDecisions} before={before} after={after} labels={labels} dictionary={dictionary} />
            ))}
          </section>
        </div>
      </div>

      {allowedUnknown && open.some(({ severity }) => severity === 'error') && <Alert tone="warning">{dictionary.characters.fixes.allowedUnknown}</Alert>}
      {!complete && result.ready && (
        <Alert tone="info">
          <span className="block">{t.openChoices}</span>
          <ul className="mt-1 list-disc pl-5">
            {open.map((issue, index) => (
              <li key={`${issue.code}|${issue.path}|${index}`}>{labels.issue(issue)}</li>
            ))}
          </ul>
        </Alert>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-wrap items-center justify-between gap-4">
        {joining && !record.campaignId ? <Checkbox checked={keepCopy} onChange={setKeepCopy} label={t.keepCopy} /> : <span />}
        <div className="flex gap-2">
          <a className="realm-btn realm-btn--ghost realm-btn--sm" href={joining ? `/campaigns/${campaign.publicId}/welcome` : characterPath(record.publicId)}>
            {dictionary.wizard.cancel}
          </a>
          <Button variant="primary" size="sm" icon="check" busy={busy} disabled={busy || !result.ready} onClick={() => void submit()}>
            {busy ? t.submitting : joining ? t.submitJoin : t.submitChange}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Loader(props: Omit<Parameters<typeof Editor>[0], 'opened'>) {
  const { record, identity, dictionary } = props;
  const [opened, setOpened] = useState<Opened | null | 'failed'>(null);
  useEffect(() => {
    void Promise.all([openOwnSection(record.id, 'card', record.sections.card, identity), openOwnSection(record.id, 'sheet', record.sections.sheet, identity)]).then(([card, sheet]) =>
      setOpened(card.ok && sheet.ok ? { card: { value: card.value, handle: card.handle }, sheet: { value: sheet.value, handle: sheet.handle } } : 'failed'),
    );
  }, [record, identity]);
  if (opened === 'failed') return <Alert tone="danger">{dictionary.conform.loadFailed}</Alert>;
  if (!opened) {
    return (
      <p className="flex items-center justify-center py-16 text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }
  return (
    <RollStreamProvider campaignId={props.campaign.id} identity={identity} characterName={opened.card.value.name} labels={dictionary.rollStream}>
      <Editor {...props} opened={opened} />
    </RollStreamProvider>
  );
}

function RulesConform({ lang, userId, sources, record, campaign, joining }: RulesConformProps) {
  const dictionary = getTranslations(lang);
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <EditGate record={record} identity={identity} lang={lang} hold={EditHold}>
          <CampaignRulesGate sources={sources} campaignId={campaign.id} characterId={joining ? null : record.id} identity={identity} dictionary={dictionary}>
            {(content) => <Loader record={record} identity={identity} content={content} dictionary={dictionary} lang={lang} campaign={campaign} joining={joining} />}
          </CampaignRulesGate>
        </EditGate>
      )}
    </IdentityGate>
  );
}

export default withRules(RulesConform);
