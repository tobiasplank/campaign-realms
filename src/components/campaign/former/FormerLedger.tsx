/**
 * The ledger of Experience Points and levels when a former member wrote it
 * last and no DM confirmed it in time: what it says about each character, so
 * a DM knows what they confirm. Without that nobody is given anything.
 */
import FormerNote from './FormerNote';
import { getTranslations } from '../../../i18n';
import '../../../i18n/parts/closing';
import { pageLocale } from '../../../i18n/load';
import type { OpenLedger } from '../../../lib/campaign/advancementStore';
import { formatMessage } from '../../../lib/ui/format';

export default function FormerLedger({ ledger, nameOf }: { ledger: OpenLedger; nameOf: (characterId: string) => string }) {
  const t = getTranslations(pageLocale()).closing.former;
  return (
    <FormerNote
      rows={[ledger.handle]}
      isDm
      ledger={
        <span className="my-1 block space-y-0.5">
          <span className="block">{t.advancements}</span>
          {Object.entries(ledger.ledger.characters).map(([id, { xp, level }]) => (
            <span key={id} className="block">
              {formatMessage(level === null ? t.standing : t.standingLevel, { name: nameOf(id), xp: xp.toLocaleString(pageLocale()), level: level ?? 0 })}
            </span>
          ))}
        </span>
      }
    />
  );
}
