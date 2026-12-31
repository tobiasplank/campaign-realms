/** Before a stat block takes the place of an NPC's class levels (plan 20261230_plan_redesign_foundation.md): what goes with them */
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';

export default function NpcReplaceLevels({ onReplace, onClose, dictionary }: { onReplace: () => void; onClose: () => void; dictionary: TranslationDictionary }) {
  const t = dictionary.npcs.statBlock;
  return (
    <Dialog open size="sm" title={t.replacesTitle} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-4 pb-3">
        <p className="text-sm">{t.replacesBuild}</p>
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant="primary" className="w-full max-w-80" onClick={onReplace}>
            {t.replacesSave}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t.replacesKeep}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
