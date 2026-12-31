/** Which values an NPC gets: a stat block, class levels or none (plan 20261229_plan_npc_like_characters.md, phase 2) */
import { useState } from 'react';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import type { NpcCombat } from '../../../lib/npcs/wire';
import { formatMessage } from '../../../lib/ui/format';

export default function NpcValuesDialog({
  name,
  current,
  hasValues,
  unread,
  hrefs,
  onNone,
  onClose,
  dictionary,
}: {
  name: string;
  current: NpcCombat;
  /** Choosing another kind replaces something */
  hasValues: boolean;
  /** The values can't be read here, so also the same kind starts anew */
  unread: boolean;
  hrefs: Record<Exclude<NpcCombat, 'none'>, string>;
  onNone: () => Promise<void>;
  onClose: () => void;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcPage;
  const [choice, setChoice] = useState<NpcCombat>(current === 'none' ? 'statblock' : current);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    if (choice === 'none') {
      if (hasValues) await onNone();
      onClose();
    } else window.location.assign(hrefs[choice]);
  };
  const options = [
    { value: 'none', label: t.valuesNone, detail: t.valuesNoneText },
    { value: 'statblock', label: t.valuesBlock, detail: t.valuesBlockText },
    { value: 'build', label: t.valuesBuild, detail: t.valuesBuildText },
  ] as const;
  const replaces = hasValues && choice !== 'none' && (unread || choice !== current);
  const title = formatMessage(t.valuesTitle, { name });
  return (
    <Dialog open size="sm" title={title} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-4 pb-3">
        <ChoiceRows label={title} hideLabel value={choice} onChange={setChoice} options={options} />
        {replaces && <p className="text-sm text-warning">{t.valuesReplace}</p>}
        <p className="text-sm text-fg-secondary">{t.valuesNote}</p>
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant={choice === 'none' && hasValues ? 'danger' : 'primary'} className="w-full max-w-80" busy={busy} onClick={() => void go()}>
            {choice === 'none' ? (hasValues ? t.valuesRemove : t.valuesWithout) : choice === 'build' ? t.valuesBuildGo : t.valuesBlockGo}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {hasValues ? dictionary.npcs.cancel : t.later}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
