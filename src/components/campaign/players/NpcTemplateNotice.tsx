/** Under the stat block of an NPC, for DM roles: the creature it was made from has changed (plan 20261229_plan_npc_like_characters.md, phase 4) */
import { useState } from 'react';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/npcPage';
import { formatMessage } from '../../../lib/ui/format';

export default function NpcTemplateNotice({ template, onLeave, onCompare, dictionary }: { template: string; onLeave: () => Promise<void>; onCompare: () => void; dictionary: TranslationDictionary }) {
  const t = dictionary.npcPage;
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    await onLeave();
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-accent bg-surface-sunken px-4 py-3">
      <p className="min-w-0 flex-1 basis-64 text-sm text-fg-secondary">{formatMessage(t.templateChanged, { template })}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" busy={busy} onClick={() => void leave()}>
          {t.templateLeave}
        </Button>
        <Button variant="secondary" size="sm" icon="eye" aria-haspopup="dialog" disabled={busy} onClick={onCompare}>
          {t.templateCompare}
        </Button>
      </div>
    </div>
  );
}
