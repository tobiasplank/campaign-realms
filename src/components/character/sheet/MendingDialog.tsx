/**
 * Mending's "Repair" (plan 20261215_plan_play_streams_and_casting.md,
 * phase P4): choose the character, then one of its items with a condition
 * stage. Items Mending can't mend (broken, or nothing worn off) stay in the
 * list, greyed out with the reason. The repair itself runs through the
 * sheet's item care (`useItemCare`, the same path as the repair drawer);
 * the cast with the mended item goes to the dice stream.
 */
import { useState } from 'react';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import { castAnnouncement } from '../../../lib/campaign/rollStream';
import { stageName } from '../../../lib/items/conditions';
import { formatMessage } from '../../../lib/ui/format';
import { compareLabels } from '../../../lib/ui/collate';
import type { ItemCare } from '../useItemCare';
import type { RulesLabels } from '../labels';
import { useRollStream, useStreamCharacterName } from '../../play/RollStream';

interface MendingDialogProps {
  open: boolean;
  onClose: () => void;
  care: ItemCare;
  /** Localized name of the cantrip */
  spell: string;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function MendingDialog({ open, onClose, care, spell, labels, dictionary }: MendingDialogProps) {
  const t = dictionary.itemConditions.mending;
  const c = dictionary.itemConditions;
  const stream = useRollStream();
  const character = useStreamCharacterName() ?? t.thisCharacter;
  const [chosen, setChosen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const close = () => {
    setChosen(false);
    onClose();
  };

  const rows = care.lines
    .map((line) => {
      const option = care.optionsFor(line.ref, line.condition).find((candidate) => candidate.method === 'spell') ?? null;
      const blocked = care.mendingBlocked(line.condition);
      const stage = care.stages.find((entry) => entry.id === line.condition);
      const durability = care.durability(line.ref, line.condition);
      return {
        ...line,
        key: `${line.ref}|${line.condition}`,
        name: labels.entry('item', line.ref),
        stage: stage ? stageName(stage, c.stages) : line.condition,
        durability,
        option,
        reason: option ? null : blocked?.reason === 'broken' ? c.repairSpellBroken : blocked?.reason === 'off' ? c.repairSpellOff : blocked?.reason === 'unknown' ? c.repairSpellUnknown : t.nothingToMend,
      };
    })
    // Items that can wear or are off their best stage; repairable ones first
    .filter((row) => row.option !== null || row.durability !== null || care.mendingBlocked(row.condition)?.reason === 'broken')
    .sort((a, b) => Number(b.option !== null) - Number(a.option !== null) || compareLabels(a.name, b.name));

  const mend = async (row: (typeof rows)[number]) => {
    if (!row.option) return;
    setBusy(row.key);
    try {
      await care.repair(row.ref, row.condition, row.option);
      stream?.(castAnnouncement(spell, 0, { character, item: row.name }));
      close();
    } catch (err) {
      console.error('[mending] Repair failed:', err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} title={formatMessage(t.title, { spell })} onClose={close} closeLabel={dictionary.ui.close}>
      {!chosen ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">{t.characterStep}</legend>
          <button type="button" className="realm-tile flex w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-left text-sm text-fg hover:border-line-strong" onClick={() => setChosen(true)}>
            <Icon name="user" className="text-accent" />
            <span className="flex-1 font-semibold">{character}</span>
            <Icon name="chevron-right" className="text-fg-muted" />
          </button>
          <p className="text-2xs text-fg-muted">{t.othersHint}</p>
        </fieldset>
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">{formatMessage(t.itemStep, { character })}</legend>
          {rows.length === 0 ? (
            <p className="text-sm text-fg-muted">{t.noItems}</p>
          ) : (
            <ul className="space-y-1.5">
              {rows.map((row) => (
                <li key={row.key}>
                  <button
                    type="button"
                    disabled={!row.option || busy !== null}
                    aria-describedby={row.reason ? `${row.key}-why` : undefined}
                    className="realm-tile flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg border border-line px-3 py-2 text-left text-sm hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line"
                    onClick={() => void mend(row)}
                  >
                    <span className="font-semibold text-fg">
                      {row.quantity > 1 ? formatMessage(t.quantity, { item: row.name, quantity: row.quantity }) : row.name}
                    </span>
                    <span className="text-2xs text-fg-muted">
                      {row.stage}
                      {row.durability && ` · ${formatMessage(dictionary.characters.equipment.durabilityText, { left: row.durability.left, total: row.durability.total })}`}
                    </span>
                    {row.reason && (
                      <span id={`${row.key}-why`} className="w-full text-2xs text-fg-muted">
                        {row.reason}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="realm-details-link" onClick={() => setChosen(false)}>
            {t.back}
          </button>
        </fieldset>
      )}
    </Dialog>
  );
}
