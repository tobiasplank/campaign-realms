/**
 * Review of a character by members of its campaign
 * (/campaigns/<id>/characters/<id>, plan section 6.5).
 *
 * The browser opens the sections through the campaign grants, checks the
 * sheet with the rules engine and shows what changed since the last
 * approval. DM roles approve the current revision with their signature.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ConfirmButton from '../base/ConfirmButton';
import Icon from '../base/Icon';
import IdentityGate from '../identity/IdentityGate';
import CharacterSheetView from './CharacterSheetView';
import { ApprovalLine } from './CampaignSharing';
import { PortraitImage } from './wizard/StepDetails';
import { createRulesLabels, type RulesLabels } from './labels';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import type { Identity } from '../../lib/crypto/identity';
import type { ContentKind } from '../../lib/srd/content';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { campaignPath } from '../../lib/campaign/invites';
import { CharacterApiError, releaseCharacter, type OpenResult } from '../../lib/characters/client';
import {
  approvalDiff,
  approvalState,
  approvalTarget,
  approveCharacter,
  openGrantedSection,
  type ApprovalState,
} from '../../lib/characters/sharing';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { refKey, type ContentSource, type RulesContent } from '../../lib/rules/srd521/content';
import CampaignRulesGate from './CampaignRulesGate';
import { CHARACTER_OPTION_KINDS } from '../../lib/campaignContent/characterContent';
import { resolveBuild, type ResolvedBuild } from '../../lib/rules/srd521/choices';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { validateCharacterBuild } from '../../lib/rules/srd521/validate';
import { approvalRequiredPicks } from '../../lib/campaignContent/characterContent';
import { toRulesOptions, type CampaignCharacterRules } from '../../lib/campaign/rules';
import type { SheetChange } from '../../lib/rules/srd521/diff';
import { STORY_FIELDS } from '../../lib/rules/srd521/parse';
import { useRealtime } from '../../lib/realtime/useRealtime';
import DetailDrawer from '../base/DetailDrawer';
import { useCreatureNames } from './sheet/useCreatureNames';
import AssignCompanion from './AssignCompanion';

interface CharacterReviewProps {
  lang: Locale;
  userId: string;
  sources: ContentSource[];
  record: CampaignCharacterRecord;
  campaignPublicId: string;
  isDm: boolean;
  /** Another DM role exists, so the owner may not approve their own character */
  otherDmExists: boolean;
  /** The campaign's rules for characters (plan section 6.5) */
  rules: CampaignCharacterRules;
}

type Section<S extends 'card' | 'sheet' | 'story'> = OpenResult<S, 'missing' | 'damaged' | 'locked'>;

interface Opened {
  card: Section<'card'>;
  sheet: Section<'sheet'>;
  story: Section<'story'>;
  approval: ApprovalState | null;
  /** null: no earlier approval or no comparable snapshot */
  changes: SheetChange[] | null;
}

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
      case 'purchase':
        return [formatMessage(fields.purchase, { item: labels.entry('item', change.item) }), pair(change.before, change.after)];
      case 'notes':
        return [fields.notes, { text: '' }];
      case 'companion': {
        const creature = creatureName(change.creature);
        if (change.before === null) return [fields.companion, { text: formatMessage(t.added, { values: `${change.after} (${creature})` }) }];
        if (change.after === null) return [fields.companion, { text: formatMessage(t.removed, { values: `${change.before} (${creature})` }) }];
        return [`${fields.companion} (${creature})`, pair(change.before, change.after)];
      }
    }
  });

  return (
    <dl className="divide-y divide-line-subtle">
      {rows.map(([label, value], index) => (
        <div key={index} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
          <dt className="text-xs font-semibold text-fg-secondary">{label}</dt>
          <dd className="flex items-center gap-1.5 text-xs text-fg-muted">
            {'text' in value ? (
              value.text
            ) : (
              <>
                {value.before}
                <Icon name="arrow-right" />
                {value.after}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Review({
  record,
  identity,
  content,
  dictionary,
  lang,
  campaignPublicId,
  isDm,
  otherDmExists,
  rules,
}: Omit<CharacterReviewProps, 'userId' | 'sources'> & { identity: Identity; content: RulesContent; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.review;
  const target = useMemo(() => approvalTarget(record), [record]);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const keys = await ensureCampaignKeys(record.campaignId, identity);
        const ownerKeys = record.owner.signingKeys;
        const [card, sheet, story] = await Promise.all([
          openGrantedSection(record.id, 'card', record.sections.card, ownerKeys, keys),
          openGrantedSection(record.id, 'sheet', record.sections.sheet, ownerKeys, keys),
          openGrantedSection(record.id, 'story', record.sections.story, ownerKeys, keys),
        ]);
        let approval: ApprovalState | null = null;
        let changes: SheetChange[] | null = null;
        if (sheet.ok) {
          approval = await approvalState(target, sheet.plaintext);
          if (approval.kind === 'changed') changes = await approvalDiff(target, approval.approval, sheet.handle, sheet.value);
        }
        if (active) setOpened({ card, sheet, story, approval, changes });
      } catch (err) {
        console.error('[characters] Opening the character failed:', err);
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [record, identity, target]);

  const sheetValue = opened?.sheet.ok ? opened.sheet.value : null;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, sheetValue?.references), [dictionary, lang, content, sheetValue]);
  const derived = useMemo(() => (sheetValue ? deriveCharacterSheet(sheetValue.build, content) : null), [sheetValue, content]);
  const resolved = useMemo(() => (sheetValue ? resolveBuild(sheetValue.build, content) : null), [sheetValue, content]);
  const checked = useMemo(() => (sheetValue ? validateCharacterBuild(sheetValue.build, content, toRulesOptions(rules)) : []), [sheetValue, content, rules]);
  const issues = checked.filter((issue) => issue.severity === 'error');
  const needsApproval = useMemo(() => (sheetValue ? approvalRequiredPicks(sheetValue.build, content) : []), [sheetValue, content]);
  const companions = sheetValue?.companions ?? [];
  const creatureName = useCreatureNames(companions.length > 0 || (opened?.changes ?? []).some((change) => change.field === 'companion') || isDm, lang);
  const [assigning, setAssigning] = useState(false);
  const closeAssign = useCallback(() => setAssigning(false), []);

  if (failed) return <Alert tone="danger">{t.locked}</Alert>;
  if (!opened) {
    return (
      <p className="flex items-center justify-center py-16 text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
      </p>
    );
  }

  const card = opened.card.ok ? opened.card.value : null;
  const name = card?.name ?? dictionary.characters.card.unnamed;
  const story = opened.story.ok ? opened.story.value : null;
  const ownCharacter = record.owner.id === identity.userId;
  const selfBlocked = ownCharacter && otherDmExists;
  const approved = opened.approval?.kind === 'approved';
  const canApprove = isDm && record.status === 'complete' && opened.sheet.ok && !approved && !selfBlocked;

  const approve = async () => {
    if (!opened.sheet.ok) return;
    setBusy(true);
    setMessage(null);
    try {
      await approveCharacter(target, { handle: opened.sheet.handle, plaintext: opened.sheet.plaintext }, identity);
      window.location.reload();
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.approveFailed });
      setBusy(false);
    }
  };

  const release = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await releaseCharacter(record.id);
      window.location.assign(campaignPath(campaignPublicId));
    } catch (err) {
      setMessage({ tone: 'danger', text: err instanceof CharacterApiError && err.status !== 500 ? err.message : t.releaseFailed });
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <a href={campaignPath(campaignPublicId)} className="inline-flex items-center gap-1.5 text-xs text-fg-muted hover:text-fg">
        <Icon name="arrow-left" />
        {t.back}
      </a>

      <header className="flex flex-col sm:flex-row sm:items-center gap-5 p-5 rounded-xl border border-line bg-surface">
        <PortraitImage portrait={card?.portrait ?? null} alt={formatMessage(dictionary.characterWizard.detailsStep.portraitAlt, { name })} className="w-24 h-24 shrink-0" />
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="font-serif text-2xl font-bold text-heading truncate">{name}</h1>
          {card && (
            <p className="text-sm text-fg-muted">
              {[card.speciesLabel, card.classLabel, formatMessage(dictionary.characters.card.level, { level: card.level })].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="text-xs text-fg-muted">{formatMessage(t.playedBy, { name: record.owner.name })}</p>
        </div>
        {isDm && (
          <div className="flex flex-col items-start sm:items-end gap-2">
            <Button
              variant={issues.length > 0 ? 'secondary' : 'primary'}
              size="sm"
              icon="shield-check"
              busy={busy}
              disabled={!canApprove || busy}
              onClick={() => void approve()}
            >
              {busy ? t.approving : issues.length > 0 ? t.approveWithIssues : t.approve}
            </Button>
            {!ownCharacter && (
              <ConfirmButton variant="ghost" size="sm" icon="log-out" confirmLabel={t.releaseConfirm} busy={busy} disabled={busy} onConfirm={release}>
                {t.release}
              </ConfirmButton>
            )}
            {selfBlocked && <span className="text-2xs text-fg-muted">{t.selfApprovalBlocked}</span>}
            {record.status !== 'complete' && <span className="text-2xs text-fg-muted">{t.notComplete}</span>}
          </div>
        )}
      </header>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {(opened.card.ok ? opened.card.rollback : false) || (opened.sheet.ok && opened.sheet.rollback) ? (
        <Alert tone="warning">{dictionary.characters.card.rollback}</Alert>
      ) : null}
      {[opened.card, opened.sheet, opened.story].some((section) => !section.ok && section.reason === 'damaged') && (
        <Alert tone="danger">{dictionary.characters.card.damaged}</Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="p-5 rounded-xl border border-line bg-surface">
          {derived ? (
            <CharacterSheetView sheet={derived} content={content} labels={labels} dictionary={dictionary} />
          ) : (
            <p className="text-sm text-fg-muted">{t.sheetLocked}</p>
          )}
        </section>
        <aside className="space-y-6">
          {opened.approval && (
            <section className="p-5 rounded-xl border border-line bg-surface space-y-3">
              <h2 className="font-serif font-bold text-heading">{dictionary.characters.approval.heading}</h2>
              <ApprovalLine state={opened.approval} dictionary={dictionary} lang={lang} />
              {opened.approval.kind === 'changed' && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-fg-muted">{t.diffHeading}</h3>
                  {opened.changes === null ? (
                    <p className="text-xs text-fg-muted">{t.diffUnavailable}</p>
                  ) : opened.changes.length === 0 || (resolved === null) ? (
                    <p className="text-xs text-fg-muted">{t.noChanges}</p>
                  ) : (
                    <ChangeList changes={opened.changes} resolved={resolved} labels={labels} dictionary={dictionary} content={content} creatureName={creatureName} />
                  )}
                </div>
              )}
            </section>
          )}

          {sheetValue && (
            <section className="p-5 rounded-xl border border-line bg-surface space-y-3">
              <h2 className="font-serif font-bold text-heading">{t.rulesHeading}</h2>
              {needsApproval.length > 0 && (
                <Alert tone="info">{formatMessage(t.needsApproval, { names: needsApproval.map((entry) => labels.text(entry.name)).join(', ') })}</Alert>
              )}
              {issues.length === 0 ? (
                <Alert tone="success">{t.rulesOk}</Alert>
              ) : (
                <ul className="space-y-2">
                  {issues.map((issue, index) => (
                    <li key={index} className="flex gap-2 text-xs text-danger">
                      <Icon name="alert-circle" className="shrink-0 mt-0.5" />
                      {labels.issue(issue)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {(companions.length > 0 || (isDm && !ownCharacter && record.status === 'complete')) && (
            <section className="p-5 rounded-xl border border-line bg-surface space-y-3">
              <h2 className="font-serif font-bold text-heading">{dictionary.characters.companions.heading}</h2>
              {companions.length === 0 ? (
                <p className="text-xs text-fg-muted">{dictionary.characters.companions.emptyReadonly}</p>
              ) : (
                <ul className="space-y-1">
                  {companions.map((companion) => (
                    <li key={companion.id} className="text-sm text-fg">
                      {companion.name} <span className="text-xs text-fg-muted">({creatureName(companion.creature)})</span>
                    </li>
                  ))}
                </ul>
              )}
              {isDm && !ownCharacter && record.status === 'complete' && (
                <>
                  <Button variant="secondary" size="sm" icon="paw-print" onClick={() => setAssigning(true)}>
                    {dictionary.characters.companions.assign}
                  </Button>
                  <DetailDrawer open={assigning} title={formatMessage(dictionary.characters.companions.assignTitle, { name })} onClose={closeAssign} closeLabel={dictionary.ui.close}>
                    {assigning && <AssignCompanion record={record} identity={identity} dictionary={dictionary} lang={lang} onDone={closeAssign} />}
                  </DetailDrawer>
                </>
              )}
            </section>
          )}

          {story && STORY_FIELDS.some((field) => story.fields[field].trim()) && (
            <section className="p-5 rounded-xl border border-line bg-surface space-y-3">
              <h2 className="font-serif font-bold text-heading">{dictionary.characters.view.storyHeading}</h2>
              <dl className="space-y-3">
                {STORY_FIELDS.filter((field) => story.fields[field].trim()).map((field) => (
                  <div key={field}>
                    <dt className="text-2xs font-semibold text-fg-muted">{dictionary.characterWizard.detailsStep.fields[field]}</dt>
                    <dd className="text-sm text-fg-secondary whitespace-pre-line">{story.fields[field]}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {sheetValue?.notes.trim() && (
            <section className="p-5 rounded-xl border border-line bg-surface space-y-2">
              <h2 className="font-serif font-bold text-heading">{dictionary.characters.view.notesHeading}</h2>
              <p className="text-sm text-fg-secondary whitespace-pre-line">{sheetValue.notes}</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

const REVIEW_TABLES = ['characters', 'character_approvals', 'character_key_grants'] as const;

export default function CharacterReview({ lang, userId, sources, ...initialProps }: CharacterReviewProps) {
  const dictionary = getTranslations(lang);
  const [record, setRecord] = useState(initialProps.record);
  const props = { ...initialProps, record };

  // The player edits, shares or the character gets approved (phase F3).
  useRealtime(record.campaignId, REVIEW_TABLES, () => {
    if (!record.campaignId) return;
    fetch(`/api/campaigns/${record.campaignId}/characters?character=${encodeURIComponent(record.publicId)}`)
      .then((response) => (response.ok ? (response.json() as Promise<{ success: boolean; record: CampaignCharacterRecord }>) : null))
      .then((body) => body?.success && setRecord(body.record))
      .catch((err) => console.error('[characters] Reloading the character failed:', err));
  }, { throttleMs: 1500 });
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => (
        <CampaignRulesGate sources={sources} campaignId={props.record.campaignId} characterId={props.record.id} identity={identity} dictionary={dictionary}>
          {(content) => <Review {...props} lang={lang} identity={identity} content={content} dictionary={dictionary} />}
        </CampaignRulesGate>
      )}
    </IdentityGate>
  );
}
