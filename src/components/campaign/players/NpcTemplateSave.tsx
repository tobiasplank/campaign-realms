/**
 * Where changed values of an NPC go when they came from a creature of the
 * campaign (plan 20261229_plan_npc_like_characters.md, phase 4): to the NPC
 * alone, or to the creature as well. Other NPCs made from it never change.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import ChoiceRows from '../../base/ChoiceRows';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/npcs';
import { formatMessage } from '../../../lib/ui/format';

export interface TemplateChoice {
  /** Name of the creature */
  template: string;
  /** It changed since the NPC got its values */
  changed: boolean;
  /** Players can look at the creature in the campaign content */
  open: boolean;
  /** Names of the other NPCs made from it */
  others: string[];
}

export default function NpcTemplateSave({
  name,
  choice: { template, changed, open, others },
  busy,
  onSave,
  onClose,
  lang,
  dictionary,
}: {
  name: string;
  choice: TemplateChoice;
  busy: boolean;
  onSave: (both: boolean) => void;
  onClose: () => void;
  lang: string;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcs.statBlock;
  const [both, setBoth] = useState(false);
  const names = new Intl.ListFormat(lang, { type: 'conjunction' }).format(others);
  const effects = [
    formatMessage(t.scopeBothText, { template, name }),
    open && t.scopeOpen,
    others.length > 0 && formatMessage(others.length === 1 ? t.scopeOther : t.scopeOthers, { names }),
  ].filter(Boolean);
  return (
    <Dialog open size="sm" title={t.scopeTitle} onClose={() => !busy && onClose()} closeLabel={dictionary.ui.close}>
      <div className="space-y-4 pb-3">
        <ChoiceRows
          label={t.scopeTitle}
          hideLabel
          value={both ? 'both' : 'one'}
          onChange={(value) => setBoth(value === 'both')}
          options={[
            { value: 'one', label: formatMessage(t.scopeOne, { name }), detail: formatMessage(t.scopeOneText, { template }), disabled: busy },
            { value: 'both', label: t.scopeBoth, detail: effects.join(' '), disabled: busy },
          ]}
        />
        {changed && <p className="text-sm text-warning">{formatMessage(t.scopeMoved, { name })}</p>}
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant="primary" className="w-full max-w-80" busy={busy} onClick={() => onSave(both)}>
            {dictionary.wizard.save}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {dictionary.npcs.cancel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
