/**
 * DM roles: what is rarely done with a shop (redesign, "Mehr zu diesem
 * Laden"): the merchant joins a fight, the shop is plundered, opened, closed
 * or deleted.
 */
import { useState } from 'react';
import Button from '../base/Button';
import ConfirmDialog from '../base/ConfirmDialog';
import Dialog from '../base/Dialog';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/shops';
import type { OpenShop } from '../../lib/shops';
import { formatMessage } from '../../lib/ui/format';
import SignWords from './SignWords';
import '../../styles/shops.css';

interface ShopMoreProps {
  shop: OpenShop;
  /** In a sentence */
  merchant: string;
  dictionary: TranslationDictionary;
  /** Null without the encounters; `href` is null while the merchant has nothing to fight with */
  fight: { href: string | null; onLeave: () => void } | null;
  /** Null where nothing can be handed out */
  onPlunder: (() => void) | null;
  onToggle: (open: boolean) => Promise<void>;
  onDelete: () => Promise<void>;
  busy: boolean;
  onClose: () => void;
}

export default function ShopMore({ shop, merchant, dictionary, fight, onPlunder, onToggle, onDelete, busy, onClose }: ShopMoreProps) {
  const t = dictionary.shops;
  const [asking, setAsking] = useState(false);
  const { name, open } = shop.payload;
  if (asking) {
    return (
      <ConfirmDialog open title={t.deleteTitle} keepLabel={t.keep} label={t.deleteDo} closeLabel={dictionary.ui.close} busy={busy} onConfirm={() => void onDelete()} onClose={() => setAsking(false)}>
        {formatMessage(t.deleteText, { name })}
      </ConfirmDialog>
    );
  }
  const fightTitle = formatMessage(t.fight, { merchant });
  return (
    <Dialog open size="sm" title={t.moreAbout} description={name} onClose={onClose} closeLabel={dictionary.ui.close}>
      <ul className="realm-surface realm-list-rule realm-shop-more">
        {fight && (
          <li>
            {fight.href ? (
              <a href={fight.href} onClick={fight.onLeave}>
                <SignWords icon="swords" title={fightTitle} text={t.fightHint} leads />
              </a>
            ) : (
              <span><SignWords icon="swords" title={fightTitle} text={t.fightMissing} /></span>
            )}
          </li>
        )}
        {onPlunder && (
          <li>
            <button type="button" onClick={onPlunder}>
              <SignWords icon="package" title={t.plunder} text={t.plunderHint} leads />
            </button>
          </li>
        )}
        <li>
          <span>
            <SignWords icon="store" title={t.form.open} text={t.form.openHint} />
            <Toggle checked={open} disabled={busy} ariaLabel={t.form.open} onChange={(next) => void onToggle(next)} />
          </span>
        </li>
      </ul>
      <div className="pt-4 text-center">
        <Button variant="danger" onClick={() => setAsking(true)} disabled={busy}>
          {t.deleteDo}
        </Button>
      </div>
    </Dialog>
  );
}
