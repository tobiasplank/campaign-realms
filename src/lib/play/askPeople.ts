/**
 * Whom a DM role can ask for a roll: the finished characters of the other
 * members, and for the choice itself what each would roll with. The values
 * come from the sheets as at the table; a character without a readable sheet
 * or play state can't be asked yet.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { openCharacterCards, type CardSummary } from '../campaign/characterCards';
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignRecords } from '../characters/client';
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord } from '../characters/wire';
import type { Identity } from '../crypto/identity';
import { checkEntries, type CheckEntry } from '../encounters/checks';
import { loadCharacterSheets } from '../encounters/initiative';
import { SKILL_ABILITY } from '../srd/vocabulary';
import { loadWizardSources } from '../srd/wizardSources';
import { compareLabels } from '../ui/collate';

export interface AskPerson {
  id: string;
  name: string;
  card: CardSummary;
  owner: { id: string; name: string };
  record: CampaignCharacterRecord;
}

export interface AskValues {
  /** Key of the play state, which seals the request */
  key: Uint8Array;
  keyVersion: number;
  checks: ReadonlyMap<string, CheckEntry>;
}

export async function loadAskPeople(campaignId: string, identity: Identity, userId: string, locale: string): Promise<AskPerson[]> {
  const records = (await fetchCampaignRecords(campaignId)).filter((record) => record.status === 'complete' && !record.reserve && record.owner.id !== userId);
  const cards = await openCharacterCards(campaignId, records, identity);
  return records
    .flatMap((record): AskPerson[] => {
      const card = cards.get(record.id);
      return card ? [{ id: record.id, name: card.name, card, owner: { id: record.owner.id, name: record.owner.name }, record }] : [];
    })
    .sort((a, b) => compareLabels(a.name, b.name, locale));
}

/** Values by character id; who can't be asked now is left out */
export async function loadAskValues(
  { campaignId, keys, identity }: { campaignId: string; keys: CampaignKeys; identity: Identity },
  people: readonly AskPerson[],
  dictionary: TranslationDictionary,
  locale: string,
): Promise<Map<string, AskValues>> {
  const records = people.map(({ record }) => record);
  const sources = await loadWizardSources();
  const [sheets, states] = await Promise.all([
    loadCharacterSheets({ campaignId, keys, identity, sources, own: [], shared: records }),
    Promise.all(records.map((record) => openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, keys).catch(() => null))),
  ]);
  const values = new Map<string, AskValues>();
  records.forEach((record, index) => {
    const derived = sheets.get(record.id);
    const state = states[index];
    if (!derived || !state?.ok) return;
    values.set(record.id, { key: state.handle.key, keyVersion: state.handle.keyVersion, checks: new Map(checkEntries(derived.sheet, dictionary, SKILL_ABILITY, locale).map((entry) => [entry.key, entry])) });
  });
  return values;
}
