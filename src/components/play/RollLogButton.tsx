/**
 * Hexagonal button at the bottom left that opens the latest rolls of the
 * signed-in user, plus a dice tray for free rolls: clicked dice stack into
 * an editable formula that is rolled with "Roll". The list lives on
 * this device only (src/lib/play/rollLog.ts), so it works with and without
 * a campaign. On the fight page (S3) free rolls also go to `onRoll`, which
 * sends them to the fight; DM roles may roll hidden. On campaign pages it
 * sits beside the navigation (`.realm-workspace` rules in global.css).
 */
import { useEffect, useId, useRef, useState } from 'react';
import FloatingActionButton from '../base/FloatingActionButton';
import { later } from '../base/Later';
import { whenIdle } from '../../lib/ui/whenIdle';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/characters';
import type { TranslationDictionary } from '../../i18n/en';
import type { RollEntry } from '../../lib/play/rollLog';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/play.css';
import '../../styles/campaign.css';

const RollLogPanel = later(() => import('./RollLogPanel'));

interface RollLogButtonProps {
  userId: string;
  lang: Locale;
  /** Passed by islands that already hold it; Astro pages pass only `lang` */
  dictionary?: TranslationDictionary;
  /** The fight page: free rolls also go to the fight (S3) */
  onRoll?: (entry: RollEntry, hidden: boolean) => void;
  /** DM roles in the fight: offer a hidden roll */
  hiddenRolls?: boolean;
}

export default function RollLogButton({ userId, lang, dictionary: given, onRoll, hiddenRolls = false }: RollLogButtonProps) {
  const dictionary = given ?? getTranslations(lang);
  const t = dictionary.characters.rolls;
  const [open, setOpen] = useState(false);
  const [formula, setFormula] = useState('');
  const [hidden, setHidden] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  // The panel is there before the first click
  useEffect(() => whenIdle(RollLogPanel.preload), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="realm-roll-log-anchor fixed left-5 z-40 flex flex-col items-start gap-3 print:hidden">
      {open && (
        <RollLogPanel
          id={panelId}
          userId={userId}
          lang={lang}
          dictionary={dictionary}
          formula={formula}
          onFormula={setFormula}
          hidden={hidden}
          onHidden={setHidden}
          onClose={() => setOpen(false)}
          onRoll={onRoll}
          hiddenRolls={hiddenRolls}
        />
      )}
      <FloatingActionButton
        ref={buttonRef}
        shape="hexagon"
        icon={open ? 'close' : 'dices'}
        label={open ? t.close : formatMessage(t.open, {})}
        title={t.open}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      />
    </div>
  );
}
