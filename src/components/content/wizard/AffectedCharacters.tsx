/**
 * While a DM role changes the abilities a background of the campaign can
 * increase: the characters whose increase would no longer fit. They keep it
 * and get the choice on their sheet, so nobody is surprised afterwards.
 */
import { useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/players';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { fetchCampaignPlayers } from '../../../lib/characters/client';
import { openGrantedSection } from '../../../lib/characters/sharing';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { ABILITIES, type Ability } from '../../../lib/srd/vocabulary';
import { formatMessage } from '../../../lib/ui/format';

interface AffectedCharactersProps {
  campaignId: string;
  keys: CampaignKeys;
  /** Id of the background's content */
  contentId: string;
  allowed: readonly Ability[];
  dictionary: TranslationDictionary;
  lang: string;
}

interface Holder {
  id: string;
  name: string;
  player: string;
  increases: CharacterBuild['backgroundBonus'];
}

/** The characters with this background and its increases; sheets that can't be opened are left out */
async function loadHolders(campaignId: string, keys: CampaignKeys, contentId: string, unnamed: string, unnamedMember: string): Promise<Holder[]> {
  const { records } = await fetchCampaignPlayers(campaignId);
  const holders = await Promise.all(
    records.map(async (record): Promise<Holder[]> => {
      const [card, sheet] = await Promise.all([
        openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys),
        openGrantedSection(record.id, 'sheet', record.sections.sheet, record.owner.signingKeys, keys),
      ]);
      if (!sheet.ok || !sheet.value.build.background?.startsWith(`campaign:${contentId}@`) || sheet.value.build.abilities?.final) return [];
      return [{ id: record.id, name: (card.ok && card.value.name) || unnamed, player: record.owner.name || unnamedMember, increases: sheet.value.build.backgroundBonus }];
    }),
  );
  return holders.flat();
}

export default function AffectedCharacters({ campaignId, keys, contentId, allowed, dictionary, lang }: AffectedCharactersProps) {
  const t = dictionary.contentWizard.background;
  const [holders, setHolders] = useState<Holder[] | null>(null);
  const unnamed = dictionary.characters.card.unnamed;
  const { unnamedMember } = dictionary.players;
  useEffect(() => {
    let active = true;
    loadHolders(campaignId, keys, contentId, unnamed, unnamedMember)
      .then((next) => active && setHolders(next))
      .catch((err) => console.warn('[content] Loading the characters with this background failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, keys, contentId, unnamed, unnamedMember]);

  const misfit = (holder: Holder) => ABILITIES.filter((ability) => holder.increases[ability] && !allowed.includes(ability));
  const affected = (holders ?? []).filter((holder) => misfit(holder).length > 0);
  if (affected.length === 0) return null;
  const increases = (holder: Holder) =>
    new Intl.ListFormat(lang).format(misfit(holder).map((ability) => formatMessage(dictionary.characters.increases.byPoints, { ability: dictionary.rules.abilities[ability], points: holder.increases[ability] ?? 0 })));
  const [first, second] = affected;
  if (!second) {
    return (
      <Alert tone="warning">
        <strong className="block">{formatMessage(t.affectedOne, { name: first.name })}</strong>
        {formatMessage(misfit(first).length > 1 ? t.affectedOneTextSeveral : t.affectedOneText, { increases: increases(first), player: first.player })}
      </Alert>
    );
  }
  return (
    <Alert tone="warning">
      <strong className="block">{formatMessage(t.affectedSeveral, { count: affected.length })}</strong>
      {t.affectedSeveralText}
      <ul className="mt-2 list-disc pl-5">
        {affected.map((holder) => (
          <li key={holder.id}>{formatMessage(t.affectedCharacter, { name: holder.name, increases: increases(holder) })}</li>
        ))}
      </ul>
    </Alert>
  );
}
