/** Which values an NPC gets: a stat block, class levels or none (plan 20261229_plan_npc_like_characters.md, phase 2) */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import OptionCard from '../../base/OptionCard';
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
    { id: 'statblock', icon: 'scroll-text', title: t.valuesBlock, text: t.valuesBlockText },
    { id: 'build', icon: 'swords', title: t.valuesBuild, text: t.valuesBuildText },
    { id: 'none', icon: 'user', title: t.valuesNone, text: t.valuesNoneText },
  ] as const;
  const title = formatMessage(t.valuesTitle, { name });
  return (
    <Dialog
      open
      size="lg"
      title={title}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {hasValues ? dictionary.npcs.cancel : t.later}
          </Button>
          <Button variant="primary" size="sm" icon="arrow-right" busy={busy} onClick={() => void go()}>
            {t.next}
          </Button>
        </>
      }
    >
      <div className="space-y-3" role="radiogroup" aria-label={title}>
        {options.map((option) => (
          <OptionCard key={option.id} title={option.title} icon={option.icon} description={option.text} checked={choice === option.id} onSelect={() => setChoice(option.id)} />
        ))}
      </div>
      {hasValues && choice !== 'none' && (unread || choice !== current) && <p className="mt-3 text-xs text-warning">{t.valuesReplace}</p>}
    </Dialog>
  );
}
