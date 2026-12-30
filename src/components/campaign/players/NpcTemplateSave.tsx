/**
 * Where changed values of an NPC go when they came from a creature of the
 * campaign (plan 20261229_plan_npc_like_characters.md, phase 4): to the NPC
 * alone, or to the creature as well. Other NPCs made from it never change.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import OptionCard from '../../base/OptionCard';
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
    <Dialog
      open
      size="lg"
      title={t.scopeTitle}
      onClose={() => !busy && onClose()}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {dictionary.npcs.cancel}
          </Button>
          <Button variant="primary" size="sm" icon="check" busy={busy} onClick={() => onSave(both)}>
            {dictionary.wizard.save}
          </Button>
        </>
      }
    >
      <div className="space-y-3" role="radiogroup" aria-label={t.scopeTitle}>
        <OptionCard title={formatMessage(t.scopeOne, { name })} icon="user" description={formatMessage(t.scopeOneText, { template })} checked={!both} disabled={busy} onSelect={() => setBoth(false)} />
        <OptionCard title={t.scopeBoth} icon="scroll-text" description={effects.join(' ')} checked={both} disabled={busy} onSelect={() => setBoth(true)} hint={changed ? formatMessage(t.scopeMoved, { name }) : undefined} hintTone="warning" />
      </div>
    </Dialog>
  );
}
