/**
 * Copying a found spell into the spellbook (src/lib/rules/srd521/spellbook.ts).
 * A button per class with a spellbook opens a drawer: pick a Wizard spell of
 * a level with spell slots, see the time and gold it takes, write it into
 * the book. The copy changes the build; in a campaign the DM approves the
 * new revision.
 */
import { useMemo, useState } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import SpellPicker from '../wizard/SpellPicker';
import type { RulesLabels } from '../labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { copyCost, copySpell, spellbookClasses, type SpellbookClass } from '../../../lib/rules/srd521/spellbook';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';

export interface SpellbookEdit {
  /** The approved build: copies go into it, not into the rest choices of the play state */
  build: CharacterBuild;
  /** Stores the new build in the sheet; `message` is shown once it is stored, null when the caller says it itself */
  save: (next: CharacterBuild, message: string | null) => Promise<void>;
  /** The character plays in a campaign: the DM approves the copy */
  needsApproval: boolean;
}

interface CopySpellProps {
  edit: SpellbookEdit;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function CopySpell({ edit, content, labels, dictionary }: CopySpellProps) {
  const t = dictionary.characters.sheet.copySpell;
  const resolved = useMemo(() => resolveBuild(edit.build, content), [edit.build, content]);
  const classes = useMemo(() => spellbookClasses(resolved), [resolved]);
  const [open, setOpen] = useState<SpellbookClass | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (classes.length === 0) return null;

  const level = pick ? (content.get('spell', pick)?.data.level ?? 0) : 0;
  const cost = copyCost(level);
  const close = () => {
    setOpen(null);
    setPick(null);
  };
  const save = async () => {
    if (!open || !pick) return;
    const next = copySpell(edit.build, content, open.prefix, pick);
    if (!next) return;
    setSaving(true);
    try {
      const name = labels.entry('spell', pick);
      await edit.save(next, formatMessage(edit.needsApproval ? t.doneApproval : t.done, { spell: name }));
    } catch (err) {
      console.error('[characters] Copying the spell failed:', err);
      showToast(t.failed, 'danger');
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {classes.map((entry) => (
        <Button key={entry.prefix} variant="secondary" size="sm" icon="scroll-text" disabled={entry.full || entry.candidates.length === 0} onClick={() => setOpen(entry)}>
          {classes.length > 1 ? formatMessage(t.openFor, { class: labels.entry('class', entry.class) }) : t.open}
        </Button>
      ))}
      {open && (
        <DetailDrawer
          open
          title={t.title}
          subtitle={labels.entry('class', open.class)}
          onClose={close}
          closeLabel={dictionary.ui.close}
          footer={
            <Button variant="primary" icon="check" disabled={!pick} busy={saving} onClick={() => void save()}>
              {t.confirm}
            </Button>
          }
        >
          <div className="space-y-4">
            <p className="text-xs text-fg-muted">{t.text}</p>
            <p className="text-xs text-fg-muted">{edit.needsApproval ? t.approval : t.noApproval}</p>
            {pick && <p className="text-sm text-gold">{formatMessage(t.cost, { hours: cost.hours, gp: cost.gp })}</p>}
            <SpellPicker
              slot={{ id: `${open.prefix}.spellbook.copied`, kind: 'spell', count: 1, options: open.candidates, source: 'class' }}
              picks={pick ? [pick] : []}
              onChange={(next) => setPick(next[0] ?? null)}
              content={content}
              labels={labels}
              dictionary={dictionary}
            />
          </div>
        </DetailDrawer>
      )}
    </div>
  );
}
