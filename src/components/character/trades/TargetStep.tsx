/** First step of a new offer: who it is for */
import { useState } from 'react';
import HolderFace from '../../campaign/shared/HolderFace';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import PictureRow from '../../base/PictureRow';
import SearchField from '../../base/SearchField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/trades';
import { formatMessage } from '../../../lib/ui/format';
import type { InventoryLedgerView } from '../useInventoryLedger';
import TradeFoot from './TradeFoot';

export type Target = { kind: 'pc' | 'npc'; id: string; name: string; giftOnly?: true } | { kind: 'party'; id: string; name: string };

/** Up to so many names are seen at a glance */
const SEARCH_FROM = 6;

interface TargetStepProps {
  ledger: InventoryLedgerView;
  dictionary: TranslationDictionary;
  onBack: () => void;
  onPick: (target: Target) => void;
}

export default function TargetStep({ ledger, dictionary, onBack, onPick }: TargetStepProps) {
  const t = dictionary.trades;
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const match = ({ name }: { name: string }) => !needle || name.toLocaleLowerCase().includes(needle);
  const groups: { label: string; hint?: string; targets: Target[] }[] = [
    { label: t.targetCharacters, targets: ledger.partners.filter((partner) => partner.kind === 'pc' && match(partner)) },
    { label: t.targetNpcs, targets: ledger.partners.filter((partner) => partner.kind === 'npc' && match(partner)) },
    { label: ledger.parties.length > 1 ? t.targetParties : t.targetParty, hint: t.partyHint, targets: ledger.parties.filter(match).map(({ id, name }) => ({ kind: 'party' as const, id, name })) },
  ];
  /** Class and level of a character, the role of an NPC */
  const detail = ({ kind, id }: Target) => {
    const face = ledger.faces.get(id);
    return [face?.classLabel, kind === 'pc' && face?.level ? formatMessage(dictionary.characters.card.level, { level: face.level }) : null].filter(Boolean).join(', ');
  };
  return (
    <div className="space-y-6">
      {ledger.partners.length + ledger.parties.length >= SEARCH_FROM && <SearchField label={t.searchTarget} hideLabel value={query} onChange={setQuery} placeholder={t.searchTarget} clearLabel={dictionary.ui.clearSearch} />}
      {groups.map(
        ({ label, hint, targets }) =>
          targets.length > 0 && (
            <section key={label} className="space-y-2">
              <h3 className="font-serif text-xl font-semibold text-heading">{label}</h3>
              {hint && <p className="text-xs text-fg-secondary">{hint}</p>}
              <ul className="realm-surface realm-list-rule realm-picture-rows">
                {targets.map((target) => (
                  <PictureRow
                    key={target.id}
                    picture={<HolderFace holder={target.kind === 'party' ? `party:${target.id}` : target.id} picture={ledger.faces.get(target.id)} />}
                    name={target.name}
                    detail={detail(target)}
                    onOpen={() => onPick(target)}
                    end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
      {groups.every((group) => group.targets.length === 0) && <p className="py-4 text-center text-sm text-fg-secondary">{t.noTargets}</p>}
      <TradeFoot>
        <Button variant="ghost" className="mr-auto" onClick={onBack}>
          {t.back}
        </Button>
      </TradeFoot>
    </div>
  );
}
