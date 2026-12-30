/**
 * After the owner saved a character's sheet in a campaign, their client adds
 * details to the log entry the save wrote (src/lib/campaign/logs.ts): what
 * changed in the build, as the owner sees it, and the rule violations and
 * conflicts with the campaign's character rules it finds. Those raise the
 * entry to an error. The details are encrypted with the campaign key.
 *
 * Reporting never blocks or fails a save: when it doesn't work, the entry
 * stays a warning without details, and the DM's review checks the build anyway.
 */
import type { RulesLabels } from './labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/logs';
import type { Identity } from '../../lib/crypto/identity';
import { buildChanges, enrichLog, type LogDetails, type LogSlotChange } from '../../lib/campaign/logs';
import { resolveBuild, type ResolvedBuild } from '../../lib/rules/srd521/choices';
import { hasRuleConflicts, type ConformRules } from '../../lib/rules/srd521/conform';
import { withoutAllowed, type Allowance } from '../../lib/characters/allowances';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheetSection } from '../../lib/rules/srd521/parse';
import { validateResolved, type RulesOptions } from '../../lib/rules/srd521/validate';

export interface SheetReport {
  campaignId: string;
  /** The entry the save wrote; null outside a campaign or when the server named none */
  logId: string | null;
  identity: Identity;
  characterName: string | null;
  /** The sheet before the save; null when it had none */
  before: CharacterSheetSection | null;
  after: CharacterSheetSection;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Options the build is validated with (the campaign's limits as the saving view knows them) */
  options: RulesOptions;
  /** The campaign's character rules; null when the saving view enforced them itself */
  conform: ConformRules | null;
  /** What a DM role allows on the sheet is no violation */
  allowed: readonly Allowance[];
}

const FIELD_KINDS = { class: 'class', species: 'species', background: 'background', multiclass: 'class' } as const;
type Field = keyof typeof FIELD_KINDS;
const isField = (id: string): id is Field => id in FIELD_KINDS;

/** Display names of a slot's values in a resolved build; the raw value when the slot isn't there */
function slotNames(id: string, values: string[], resolved: ResolvedBuild | null, labels: RulesLabels): string[] {
  if (isField(id)) return values.map((value) => labels.entry(FIELD_KINDS[id], value));
  const slot = resolved?.slots.find((candidate) => candidate.id === id);
  return values.map((value) => (slot && resolved ? labels.pick(slot, value, resolved) : value));
}

function slotTitle(id: string, resolved: ResolvedBuild[], labels: RulesLabels, dictionary: TranslationDictionary): string {
  if (isField(id)) return dictionary.campaignLogs.fields[id];
  for (const build of resolved) {
    const slot = build.slots.find((candidate) => candidate.id === id);
    if (slot) return labels.slotTitle(slot);
  }
  return id;
}

/** Details and severity of a saved sheet */
export function sheetReport(report: Omit<SheetReport, 'campaignId' | 'logId' | 'identity'>): { severity: 'error' | 'warning'; details: LogDetails } {
  const { before, after, content, labels, dictionary, options, conform, allowed } = report;
  const resolvedAfter = resolveBuild(after.build, content);
  const resolvedBefore = before ? resolveBuild(before.build, content) : null;
  const raw = buildChanges(before?.build ?? null, after.build);
  const changes: LogSlotChange[] = raw.slots.map((change) => ({
    slot: slotTitle(change.id, resolvedBefore ? [resolvedAfter, resolvedBefore] : [resolvedAfter], labels, dictionary),
    added: slotNames(change.id, change.added, resolvedAfter, labels),
    removed: slotNames(change.id, change.removed, resolvedBefore, labels),
  }));

  const issues = withoutAllowed(validateResolved(resolvedAfter, content, options), resolvedAfter, allowed)
    .filter((issue) => issue.severity === 'error')
    .map((issue) => labels.issue(issue));
  if (conform && hasRuleConflicts(after.build, conform)) issues.unshift(dictionary.campaignLogs.issues.ruleConflict);

  const companionsBefore = before?.companions?.length ?? 0;
  const companionsAfter = after.companions?.length ?? 0;
  const details: LogDetails = {
    v: 1,
    ...(report.characterName ? { character: report.characterName } : {}),
    ...(raw.level ? { level: raw.level } : {}),
    ...(changes.length > 0 ? { changes } : {}),
    ...(companionsBefore !== companionsAfter ? { companions: { from: companionsBefore, to: companionsAfter } } : {}),
    ...(issues.length > 0 ? { issues: [...new Set(issues)] } : {}),
  };
  return { severity: issues.length > 0 ? 'error' : 'warning', details };
}

/** Adds the details to the entry; logs and swallows every failure */
export async function reportSheetSave(report: SheetReport): Promise<void> {
  if (!report.logId) return;
  try {
    const { severity, details } = sheetReport(report);
    await enrichLog(report.campaignId, report.logId, report.identity, severity, details);
  } catch (err) {
    console.warn('[logs] Adding details to the log entry failed:', err);
  }
}
