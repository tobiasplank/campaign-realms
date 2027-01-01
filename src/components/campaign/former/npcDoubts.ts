/**
 * Names the NPC values of a former member that can't be right (plan
 * documentation/20261225_plan_account_deletion.md, section 9), so a DM who is
 * asked sees at once what it is about. Loaded only where one waits.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/closing';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { fetchNpcs } from '../../../lib/npcs/client';
import { npcDoubts, type NpcDoubts } from '../../../lib/npcs/formerCheck';
import { valuesWait } from '../../../lib/npcs/formerValues';
import type { NpcListResponse } from '../../../lib/npcs/wire';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { slotOfPath } from '../../../lib/rules/srd521/problems';
import type { Issue } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { createRulesLabels } from '../../character/labels';

export interface DoubtText {
  /** "Hit points 900" */
  value: string;
  /** "Hit points 900: 8d8+16 gives 24 to 80." */
  text: string;
}

/** A sheet can break many rules at once; the rest shows on its page */
const SHOWN = 5;

function textsOf(doubts: NpcDoubts, dictionary: TranslationDictionary, lang: string): DoubtText[] {
  const t = dictionary.closing.former.npcDoubts;
  const number = new Intl.NumberFormat(lang);
  const named = (title: string, value: string | null): string => (value ? formatMessage(t.value, { title, value }) : title);
  const full = (value: string, text: string): DoubtText => ({ value, text: formatMessage(t.line, { value, text }) });
  if (doubts.kind === 'statblock') {
    const { hitPoints } = doubts;
    if (!hitPoints) return [];
    const formula = lang === 'de' ? hitPoints.formula.replace('d', 'W') : hitPoints.formula;
    return [full(named(t.hitPoints, number.format(hitPoints.average)), formatMessage(t.hitPointsText, { formula, min: number.format(hitPoints.min), max: number.format(hitPoints.max) }))];
  }
  const { issues, content, sheet } = doubts;
  const { build } = sheet;
  const resolved = resolveBuild(build, content);
  const labels = createRulesLabels(dictionary, lang, content, sheet.references);
  const about = (issue: Issue): string => {
    const path = issue.path ?? '';
    const slot = slotOfPath(resolved.slots, path);
    if (slot) {
      const value = issue.params?.value;
      return named(labels.slotParts(slot).title, typeof value === 'string' ? labels.pick(slot, value, resolved) : null);
    }
    if (path.startsWith('abilities')) return named(t.abilities, build.abilities && Object.values(build.abilities.base).join(', '));
    if (path.startsWith('hitPoints')) return named(t.hitPointRolls, build.hitPoints.method === 'rolled' ? build.hitPoints.rolls.join(', ') : null);
    if (path === 'level') return named(t.level, number.format(build.level));
    if (path.startsWith('purchases')) return t.purchases;
    return t.choice;
  };
  return issues.slice(0, SHOWN).map((issue) => full(about(issue), labels.issue(issue)));
}

/** By NPC id, of those that wait because of a value; `list` as the page has it */
export async function npcDoubtTexts(campaignId: string, npcIds: readonly string[], keys: CampaignKeys, identity: Identity, dictionary: TranslationDictionary, lang: string, list?: NpcListResponse): Promise<Map<string, DoubtText[]>> {
  const known = list ?? (await fetchNpcs(campaignId));
  const doubts = await npcDoubts(campaignId, known.records.filter((record) => npcIds.includes(record.id) && valuesWait(record)), known, keys, identity);
  return new Map([...doubts].map(([id, found]) => [id, textsOf(found, dictionary, lang)]));
}

/** "Grimbart (hit points 900) and Sora", for a notice about several; null when no value is to blame */
export async function namedWithDoubts(campaignId: string, npcs: readonly { id: string; name: string }[], keys: CampaignKeys, identity: Identity, dictionary: TranslationDictionary, lang: string): Promise<string | null> {
  const texts = await npcDoubtTexts(campaignId, npcs.map(({ id }) => id), keys, identity, dictionary, lang).catch((err: unknown) => {
    console.error('[npc] Naming the values of a former member failed:', err instanceof Error ? err.name : 'unknown');
    return new Map<string, DoubtText[]>();
  });
  if (texts.size === 0) return null;
  return new Intl.ListFormat(lang, { type: 'conjunction' }).format(
    npcs.map(({ id, name }) => {
      const found = texts.get(id);
      return found ? formatMessage(dictionary.closing.former.npcDoubts.named, { name, values: found.map(({ value }) => value).join(', ') }) : name;
    }),
  );
}
