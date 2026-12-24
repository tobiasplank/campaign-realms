/**
 * The repair offer a caster made for an item of this character (plan
 * 20261215_plan_play_streams_and_casting.md). A file of its own, so a sheet loads
 * it only when an offer waits.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { ItemCare } from '../useItemCare';
import type { RulesLabels } from '../labels';
import type { RepairOffers } from '../useRepairOffers';
import { useStreamCharacterName } from '../../play/RollStream';
import { RepairItemList } from './RepairSpellDialog';

/** The owner's side of the first waiting repair offer; closing puts it aside until the page loads again (the caster can withdraw it) */
export default function RepairOfferDialog({ offers, care, labels, dictionary }: { offers: RepairOffers; care: ItemCare; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const t = dictionary.itemConditions.mending;
  const character = useStreamCharacterName() ?? t.thisCharacter;
  const [aside, setAside] = useState<ReadonlySet<string>>(new Set());
  const offer = offers.incoming.find((entry) => !aside.has(entry.id));
  if (!offer) return null;
  const later = () => setAside((current) => new Set([...current, offer.id]));
  const decline = () =>
    void offers.answer(offer, null).catch((err) => {
      console.error('[repair] Declining a repair offer failed:', err);
      showToast(t.answerFailed, 'danger');
    });
  return (
    <Dialog open title={formatMessage(t.offerTitle, { caster: offer.caster, spell: labels.entry('spell', offer.spell.ref), character })} onClose={later} closeLabel={dictionary.ui.close}>
      <div className="space-y-3">
        <p className="text-sm text-fg-secondary">{offer.spell.level > 0 ? formatMessage(t.offerIntroLeveled, { caster: offer.caster }) : t.offerIntro}</p>
        <RepairItemList care={care} spell={offer.spell} labels={labels} dictionary={dictionary} onChoose={(choice) => offers.answer(offer, choice)} />
        <Button size="sm" variant="ghost" onClick={decline}>
          {t.decline}
        </Button>
      </div>
    </Dialog>
  );
}
