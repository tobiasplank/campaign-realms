/**
 * "Inventory" tab: equipment with quantities, the armor and shield that
 * count toward Armor Class marked as equipped, and coins. Item texts open
 * in the detail drawer.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter } from './searchContext';

interface InventoryTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function InventoryTab({ sheet, content, labels, dictionary }: InventoryTabProps) {
  const t = dictionary.characters.sheet;
  const view = dictionary.characters.view;
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const close = useCallback(() => setDetailRef(null), []);
  const item = detailRef ? content.get('item', detailRef) : null;
  const equipped = new Set([sheet.armorClass.armor, sheet.armorClass.shield].filter((ref): ref is string => ref !== null));
  const { items, coins } = sheet.equipment;
  const visible = useSearchFilter();

  return (
    <section>
      <h3 className="font-serif font-bold text-heading mb-2">{t.equipment}</h3>
      {items.length === 0 && coins === 0 ? (
        <p className="text-xs text-fg-muted">{t.noEquipment}</p>
      ) : (
        <ul className="divide-y divide-line-subtle text-xs">
          {items.map((entry, index) => {
            if (!visible(searchId.item(index))) return null;
            const description = labels.text(content.get('item', entry.item)?.description);
            return (
              <li key={`${entry.item}:${index}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="flex items-center gap-2 min-w-0">
                  {entry.quantity > 1 && <span className="font-mono text-fg-muted">{entry.quantity}</span>}
                  <span className="text-fg">
                    {labels.entry('item', entry.item)}
                    <SearchAlias id={searchId.item(index)} />
                  </span>
                  {equipped.has(entry.item) && (
                    <span className="flex items-center gap-1 text-2xs text-accent">
                      <Icon name="shield-check" />
                      {t.equipped}
                    </span>
                  )}
                </span>
                {description && (
                  <button type="button" className="realm-details-link" aria-haspopup="dialog" onClick={() => setDetailRef(entry.item)}>
                    <Icon name="info" />
                    {dictionary.ui.details}
                  </button>
                )}
              </li>
            );
          })}
          {coins > 0 && visible(searchId.coins) && (
            <li className="flex items-center gap-2 py-1.5 text-gold">
              <Icon name="coins" />
              {formatMessage(view.coins, { gp: coins / 100 })}
            </li>
          )}
        </ul>
      )}
      <DetailDrawer open={item !== null} title={item ? labels.text(item.name) : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {item && <RulesText text={labels.text(item.description)} />}
      </DetailDrawer>
    </section>
  );
}
