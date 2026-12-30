/**
 * What a DM role checks before approving a character (redesign, stage 6):
 * what changed since the last approval, what the rules say, and the button
 * that approves it. Opened from the note on the character's page.
 */
import type { ReactNode } from 'react';
import Alert from '../base/Alert';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import type { ContentKind } from '../../lib/srd/content';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/characterWizard';
import { CHARACTER_OPTION_KINDS, type approvalRequiredPicks } from '../../lib/campaignContent/characterContent';
import type { ApprovalNeed } from '../../lib/characters/approvalNeed';
import type { ResolvedBuild } from '../../lib/rules/srd521/choices';
import { refKey, type RulesContent } from '../../lib/rules/srd521/content';
import type { SheetChange } from '../../lib/rules/srd521/diff';
import type { Problem } from '../../lib/rules/srd521/problems';
import type { Issue } from '../../lib/rules/srd521/types';
import type { AlertTone } from '../../lib/ui/alert';
import { formatMessage } from '../../lib/ui/format';
import { approvalText } from './CampaignSharing';
import type { RulesLabels } from './labels';
import RulePoints from './RulePoints';
import { companionLabel, trainingKindLabel, trainingLabel } from './labels';

const SRD_REF = /^srd:([a-z-]+):/;

/** Display text of a changed value: content names, rules vocabulary, or the raw key */
function valueLabel(
  value: string,
  slotId: string | null,
  resolved: ResolvedBuild,
  labels: RulesLabels,
  dictionary: TranslationDictionary,
  content: RulesContent,
): string {
  const slot = slotId ? resolved.slots.find((candidate) => candidate.id === slotId) : undefined;
  if (slot) return labels.pick(slot, value, resolved);
  const kind = SRD_REF.exec(value)?.[1];
  if (kind) return labels.entry(kind as ContentKind, value);
  if (value.startsWith('campaign:')) {
    // Campaign references carry no kind: the entry of whichever kind has this id
    const found = CHARACTER_OPTION_KINDS.find((candidate) => content.get(candidate, value));
    return found ? labels.entry(found, value) : refKey(value);
  }
  const rules = dictionary.rules as unknown as Record<string, Record<string, string>>;
  return rules.skills[value] ?? rules.abilities[value] ?? rules.sizes[value] ?? value;
}

type Change = { before: string; after: string } | { text: string };

function ChangeList({
  changes,
  resolved,
  labels,
  dictionary,
  content,
  creatureName,
}: {
  changes: SheetChange[];
  resolved: ResolvedBuild;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  content: RulesContent;
  creatureName: (creature: string) => string;
}) {
  const t = dictionary.characters.review;
  const fields = t.fields;
  const none = (value: string | number | null) => (value === null || value === '' ? t.none : String(value));
  const entry = (kind: ContentKind, value: string | null) => (value ? labels.entry(kind, value) : t.none);
  const methods = dictionary.characterWizard.abilitiesStep.methods;
  const pair = (before: string | number, after: string | number): Change => ({ before: String(before), after: String(after) });

  const rows = changes.map((change): [string, Change] => {
    switch (change.field) {
      case 'level':
        return [fields.level, pair(change.before, change.after)];
      case 'class':
      case 'background':
      case 'species':
        return [fields[change.field], pair(entry(change.field, change.before), entry(change.field, change.after))];
      case 'multiclass':
        return [formatMessage(fields.multiclass, { class: labels.entry('class', change.class) }), pair(change.before, change.after)];
      case 'abilityMethod':
        return [fields.abilityMethod, pair(change.before ? methods[change.before] : t.none, change.after ? methods[change.after] : t.none)];
      case 'finalScores':
        return [fields.finalScores, pair(change.before ? t.finalScores.on : t.finalScores.off, change.after ? t.finalScores.on : t.finalScores.off)];
      case 'ability':
        return [formatMessage(fields.ability, { ability: labels.ability(change.ability) }), pair(none(change.before), none(change.after))];
      case 'backgroundBonus':
        return [formatMessage(fields.backgroundBonus, { ability: labels.abilityShort(change.ability) }), pair(labels.modifier(change.before), labels.modifier(change.after))];
      case 'choice': {
        const slot = resolved.slots.find((candidate) => candidate.id === change.slot);
        const name = slot ? labels.slotTitle(slot) : change.slot;
        const show = (values: string[]) => values.map((value) => valueLabel(value, change.slot, resolved, labels, dictionary, content)).join(', ');
        const parts = [];
        if (change.added.length) parts.push(formatMessage(t.added, { values: show(change.added) }));
        if (change.removed.length) parts.push(formatMessage(t.removed, { values: show(change.removed) }));
        return [formatMessage(fields.choice, { slot: name }), { text: parts.join('; ') }];
      }
      case 'hitPoints':
        return [fields.hitPoints, pair(change.before.join(', ') || t.none, change.after.join(', ') || t.none)];
      case 'alignment':
        return [
          fields.alignment,
          pair(change.before ? dictionary.rules.alignments[change.before] : t.none, change.after ? dictionary.rules.alignments[change.after] : t.none),
        ];
      case 'training': {
        const show = (refs: string[]) => refs.map((ref) => trainingLabel(change.kind, ref, labels, dictionary)).join(', ');
        const parts = [...(change.added.length ? [formatMessage(t.added, { values: show(change.added) })] : []), ...(change.removed.length ? [formatMessage(t.removed, { values: show(change.removed) })] : [])];
        return [`${dictionary.characters.trainingFromDm}: ${trainingKindLabel(change.kind, dictionary)}`, { text: parts.join('; ') }];
      }
      case 'purchase':
        return [formatMessage(fields.purchase, { item: labels.entry('item', change.item) }), pair(change.before, change.after)];
      case 'notes':
        return [fields.notes, { text: '' }];
      case 'companion': {
        const creature = creatureName(change.creature);
        if (change.before === null) return [fields.companion, { text: formatMessage(t.added, { values: companionLabel(change.after ?? '', creature) }) }];
        if (change.after === null) return [fields.companion, { text: formatMessage(t.removed, { values: companionLabel(change.before, creature) }) }];
        return [`${fields.companion} (${creature})`, pair(change.before, change.after)];
      }
    }
  });

  return (
    <dl className="realm-surface realm-list-rule px-4">
      {rows.map(([label, value], index) => (
        <div key={index} className="flex flex-wrap justify-between items-baseline gap-x-4 py-2.5 text-sm">
          <dt>{label}</dt>
          <dd className="flex min-w-0 items-baseline gap-2 text-fg-secondary">
            {'text' in value ? (
              <span className="text-right">{value.text}</span>
            ) : (
              <>
                {value.before}
                <Icon name="arrow-right" className="self-center" />
                <strong className="font-semibold text-gold">{value.after}</strong>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface ReviewWindowProps {
  /** The approval that waits for a DM role; null when only the rules are looked at */
  approval: ApprovalNeed | null;
  /** Since the last approval; null when they can't be compared */
  changes: SheetChange[] | null;
  resolved: ResolvedBuild | null;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  creatureName: (creature: string) => string;
  /** Picks a DM role wanted to approve themselves */
  needsApproval: ReturnType<typeof approvalRequiredPicks>;
  waits: ApprovalNeed | null;
  hints: readonly string[];
  points: readonly Problem[];
  allowed: readonly Problem[];
  checked: readonly Issue[];
  /** The rules find nothing to do */
  fine: boolean;
  unknown: 'unread' | 'damaged' | null;
  characterName: string;
  playerName: string;
  onChangePoint: (point: Problem, on: boolean) => Promise<void>;
  message: { tone: AlertTone; text: string } | null;
  footer: ReactNode;
  onClose: () => void;
}

export default function ReviewWindow({ approval, changes, resolved, content, labels, dictionary, lang, creatureName, needsApproval, waits, hints, points, allowed, checked, fine, unknown, characterName, playerName, onChangePoint, message, footer, onClose }: ReviewWindowProps) {
  const t = dictionary.characters.review;
  const heading = 'font-serif text-xl font-medium text-heading';
  const about = approval && approvalText(approval, dictionary, lang);
  return (
    <Dialog open size="lg" title={about?.short ?? t.rulesHeading} description={characterName} onClose={onClose} closeLabel={dictionary.ui.close} footer={footer || undefined}>
      <div className="space-y-6">
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {about && <p className="text-sm text-fg-secondary">{about.full}</p>}
        {approval?.state.kind === 'changed' && (
          <section className="space-y-2">
            <h3 className={heading}>{t.diffHeading}</h3>
            {changes === null || changes.length === 0 || resolved === null ? (
              <p className="text-sm text-fg-secondary">{changes === null ? t.diffUnavailable : t.noChanges}</p>
            ) : (
              <ChangeList changes={changes} resolved={resolved} labels={labels} dictionary={dictionary} content={content} creatureName={creatureName} />
            )}
          </section>
        )}
        {resolved && (
          <section className="space-y-3">
            {about && <h3 className={heading}>{t.rulesHeading}</h3>}
            {fine && (
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Icon name="check-circle" className="text-gold" />
                {t.rulesOk}
              </p>
            )}
            {needsApproval.length > 0 && <Alert>{formatMessage(t.needsApproval, { names: needsApproval.map((entry) => labels.text(entry.name)).join(', ') })}</Alert>}
            {waits && waits.companions.length > 0 && (
              <Alert icon="paw-print">
                {formatMessage(t.newCompanions, { names: waits.companions.map((companion) => companionLabel(companion.name, creatureName(companion.creature))).join(', ') })}
              </Alert>
            )}
            {waits?.renew && <Alert tone="warning">{dictionary.characters.approval.renewHint}</Alert>}
            {hints.map((hint) => (
              <Alert key={hint}>{hint}</Alert>
            ))}
            {points.length + allowed.length > 0 && (
              <RulePoints points={points} allowed={allowed} issues={checked} resolved={resolved} unknown={unknown} characterName={characterName} playerName={playerName} labels={labels} dictionary={dictionary} lang={lang} onChange={onChangePoint} />
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}
