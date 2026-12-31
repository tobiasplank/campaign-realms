/**
 * Rules alignment page (plan 20261206_plan_level_up.md, section 6): the
 * character as it is beside the one adjusted to the campaign's rules, with the
 * reasons and the decisions where the rules leave a choice. It stands in the
 * shared wizard as its only step. Saving writes a
 * new revision of sheet and card; the original stays as an older version
 * (and, when joining, optionally as a copy outside the campaign).
 *
 * - Joining: afterwards the character is assigned to the campaign.
 * - Rule change: the character stays in its campaign.
 * When choices are open after the adjustment, the character becomes a draft
 * and continues in the character wizard (which assigns it when complete).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import Toggle from '../../base/Toggle';
import Wizard, { type WizardNotice } from '../../base/wizard/Wizard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { WizardStep } from '../../base/wizard/types';
import IdentityGate from '../../identity/IdentityGate';
import CampaignRulesGate from '../CampaignRulesGate';
import EditGate from '../EditGate';
import EditHold from '../EditHold';
import { useAllowances } from '../useAllowances';
import { withoutAllowed } from '../../../lib/characters/allowances';
import { sheetDifferences } from '../proposalText';
import { settledDifferences } from './settled';
import PortraitImage from '../PortraitImage';
import { ChoiceList, ChoiceRow } from '../wizard/choice';
import { rollDie } from '../wizard/StepContent';
import Comparison from './Comparison';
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
import { resolveBuild, type ResolvedBuild } from '../../../lib/rules/srd521/choices';
import { collectReferences } from '../../../lib/rules/srd521/references';
import { freePlacesAsHints, slotOfPath } from '../../../lib/rules/srd521/problems';
import { isComplete, validateResolved } from '../../../lib/rules/srd521/validate';
import type { CharacterBuild, Issue } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast } from '../../../lib/ui/toast';
import '../../../styles/conform.css';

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

/** A choice goes by its name; what is wrong with it stands below, unless it only waits */
function openLines(issues: readonly Issue[], resolved: ResolvedBuild, labels: RulesLabels): { choice: string | null; text: string | null }[] {
  const lines = issues.map((issue) => {
    const slot = slotOfPath(resolved.slots, issue.path);
    return { choice: slot ? labels.slotTitle(slot) : null, text: slot && issue.severity === 'incomplete' ? null : labels.issue(issue) };
  });
  return [...new Map(lines.map((line) => [`${line.choice}|${line.text}`, line])).values()];
}

interface ReasonProps {
  conflict: Conflict;
  decisions: ConformDecisions;
  onChange: (patch: ConformDecisions) => void;
  /** The classes and levels a decision leads to */
  outcome: (patch: ConformDecisions) => string;
  level: number;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

/** Why something changes, and the decision where the rules leave one */
function Reason({ conflict, decisions, onChange, outcome, level, labels, dictionary }: ReasonProps) {
  const t = dictionary.conform;
  const { methods, methodHints } = dictionary.characterWizard.abilitiesStep;
  const stream = useRollStream();
  const roll = () => {
    const rolls = Array.from({ length: 6 }, () => Array.from({ length: 4 }, () => rollDie(6)));
    stream?.({ occasion: { kind: 'ability-scores' }, formula: '4d6', dice: rolls });
    onChange({ abilityMethod: 'rolled', rolls });
  };

  let title: string;
  let text: string;
  let control: ReactNode = null;
  switch (conflict.kind) {
    case 'homebrew':
      title = t.homebrewTitle;
      text = t.homebrewText;
      break;
    case 'multiclass':
      title = t.multiclassTitle;
      text = formatMessage(t.multiclassText, { level });
      control = (
        <ChoiceList label={title} role="radio">
          {conflict.classes.map((ref) => (
            <ChoiceRow key={ref} role="radio" title={labels.entry('class', ref)} text={formatMessage(dictionary.characters.card.level, { level })} checked={conflict.chosen === ref} onSelect={() => onChange({ keepClass: ref })} />
          ))}
        </ChoiceList>
      );
      break;
    case 'level':
      title = formatMessage(t.levelTitle, { from: conflict.from, to: conflict.to });
      text = formatMessage(t.levelText, { to: conflict.to });
      if (conflict.classes.length > 1) {
        control = (
          <ChoiceList label={title} role="radio">
            {[null, ...conflict.classes].map((ref) => (
              <ChoiceRow
                key={ref ?? ''}
                role="radio"
                title={ref ? formatMessage(t.levelFromClass, { class: labels.entry('class', ref) }) : t.levelLatest}
                text={outcome({ lowerFrom: ref })}
                checked={conflict.chosen === ref}
                onSelect={() => onChange({ lowerFrom: ref })}
              />
            ))}
          </ChoiceList>
        );
      }
      break;
    case 'abilities':
      title = t.abilitiesTitle;
      text = formatMessage(t.abilitiesText, { method: methods[conflict.from] });
      control = (
        <>
          {conflict.methods.length > 1 && (
            <ChoiceList label={title} role="radio">
              {conflict.methods.map((method) => (
                <ChoiceRow key={method} role="radio" title={methods[method]} text={methodHints[method]} checked={conflict.chosen === method} onSelect={() => onChange({ abilityMethod: method })} />
              ))}
            </ChoiceList>
          )}
          {conflict.needsRolls && <p className="text-xs text-fg-secondary">{t.rollsNeeded}</p>}
          {conflict.chosen === 'rolled' && (
            <Button variant="secondary" icon="dices" onClick={roll}>
              {decisions.rolls ? t.rollAgain : t.roll}
            </Button>
          )}
        </>
      );
      break;
  }
  return (
    <section className="space-y-2">
      <h3 className="font-serif text-xl font-medium text-heading">{title}</h3>
      <p className="text-sm text-fg-secondary">{text}</p>
      {control}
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
  const [error, setError] = useState<WizardNotice | null>(null);
  const copied = useRef(false);

  const rules = useMemo(() => toConformRules(campaign.rules, joining), [campaign.rules, joining]);
  const result = useMemo(() => conformBuild(original, references, content, rules, decisions), [original, references, content, rules, decisions]);
  const before = useMemo(() => deriveCharacterSheet(original, content), [original, content]);
  const after = useMemo(() => deriveCharacterSheet(result.build, content), [result.build, content]);
  // Without the rolls the scores are open, and so is whatever follows from them
  const rows = useMemo(
    () => (result.ready ? sheetDifferences(before, after, labels, dictionary) : settledDifferences(result.build, content, (sheet) => sheetDifferences(before, sheet, labels, dictionary))),
    [result, before, after, content, labels, dictionary],
  );
  const options = joining ? toRulesOptions(campaign.rules) : { ...toRulesOptions(campaign.rules), maxLevel: result.build.level };
  const { points: allowed, unknown: allowedUnknown } = useAllowances();
  const resolved = resolveBuild(result.build, content);
  const issues = freePlacesAsHints(withoutAllowed(validateResolved(resolved, content, options), resolved, allowed), resolved, content);
  const complete = isComplete(issues);
  const open = issues.filter((issue) => issue.severity !== 'warning');
  const todos = openLines(open, resolved, labels);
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
      setError({ tone: 'danger', message: err instanceof CharacterApiError && (err.status === 409 || err.status === 413) ? err.message : t.failed });
      setBusy(false);
    }
  };

  const { portrait, art } = opened.card.value;
  const picture = <PortraitImage portrait={portrait ?? null} art={art} alt="" className="realm-art realm-conform-face" />;
  const inCampaign = { name, campaign: campaign.title };
  const lines = { before: classLine(original, content, labels), after: classLine(result.build, content, labels) };
  const description = () => {
    if (!result.ready || rows.length > 0 || lines.before !== lines.after) return formatMessage(joining ? t.joinText : t.changeText, inCampaign);
    // Nothing on the sheet looks different: say what does change
    const method = result.conflicts.find((conflict) => conflict.kind === 'abilities');
    const { methods } = dictionary.characterWizard.abilitiesStep;
    if (method) return formatMessage(t.onlyMethod, { name, from: methods[method.from], to: methods[method.chosen] });
    return formatMessage(result.conflicts.length > 0 ? t.onlyNames : t.fits, inCampaign);
  };
  const outcome = (patch: ConformDecisions) => classLine(conformBuild(original, references, content, rules, { ...decisions, ...patch }).build, content, labels);
  const step: WizardStep<ConformDecisions> = {
    key: 'adapt',
    label: t.pageTitle,
    noSearch: true,
    render: ({ update }) => (
      <div className="space-y-6">
        <WizardStepHeader title={formatMessage(joining ? t.joinTitle : t.changeTitle, inCampaign)} description={description()} />
        <div className="realm-conform">
          <div className="realm-conform__reasons">
            {result.conflicts.map((conflict) => (
              <Reason key={conflict.kind} conflict={conflict} decisions={decisions} onChange={update} outcome={outcome} level={after.level} labels={labels} dictionary={dictionary} />
            ))}
          </div>
          <Comparison
            rows={rows}
            picture={picture}
            before={{ title: t.original, caption: formatMessage(t.originalVersion, { revision: opened.sheet.handle.revision }), line: lines.before }}
            after={{ title: t.adjusted, caption: formatMessage(joining ? t.adjustedJoin : t.adjustedChange, { campaign: campaign.title }), line: lines.after }}
            waiting={!result.ready}
            t={t}
          />
        </div>
        {allowedUnknown && open.some(({ severity }) => severity === 'error') && <Alert tone="warning">{dictionary.characters.fixes.allowedUnknown}</Alert>}
        {!complete && result.ready && (
          <Alert tone="info" title={t.openTitle}>
            <span className="block">{t.openChoices}</span>
            <ul className="mt-1 list-disc pl-5">
              {todos.map(({ choice, text }) => (
                <li key={`${choice}|${text}`}>
                  {choice && <strong className="font-semibold">{choice}</strong>}
                  {text && <span className={choice ? 'block text-xs' : undefined}>{text}</span>}
                </li>
              ))}
            </ul>
          </Alert>
        )}
        {joining && !record.campaignId && (
          <div className="realm-surface px-4 py-3">
            <Toggle checked={keepCopy} onChange={setKeepCopy} label={t.copy} description={t.copyHint} />
          </div>
        )}
        <p className="text-xs text-fg-secondary">{t.checkpoint}</p>
      </div>
    ),
  };

  return (
    <Wizard
      title={t.pageTitle}
      steps={[step]}
      data={decisions}
      onUpdate={(patch) => setDecisions((current) => ({ ...current, ...patch }))}
      labels={dictionary.wizard}
      submitLabel={joining ? t.submitJoin : t.submitChange}
      submittingLabel={t.submitting}
      isSubmitting={busy}
      onSubmit={() => void submit()}
      cancelHref={joining ? `/campaigns/${campaign.publicId}/welcome` : characterPath(record.publicId)}
      isDirty={!busy && (keepCopy || Object.keys(decisions).length > 0)}
      notice={error}
      headPicture={picture}
      stopped={!result.ready}
    />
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
