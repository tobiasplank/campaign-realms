/**
 * "Repair" of a repair spell (Mending, campaign spells with a repair power;
 * plan 20261215_plan_play_streams_and_casting.md, phases P4 and R):
 * - `RepairSpellDialog`: the caster chooses the character. Their own
 *   character goes on to its items (the way to cast a leveled spell the
 *   caster chose is spent on the choice); another character of the campaign
 *   gets the spell as a repair offer with that way, nothing is spent before
 *   its player chose an item;
 * - `RepairOfferDialog`: the owner's side of an offer (`useRepairOffers`);
 * - `RepairItemList`: the items of the own character with a condition
 *   stage. Items the spell can't repair stay in the list, greyed out with
 *   the reason; the caller decides what a choice does.
 */
import { useEffect, useState } from 'react';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import { castAnnouncement } from '../../../lib/campaign/rollAnnounce';
import { openCharacterCards } from '../../../lib/campaign/characterCards';
import { fetchCampaignCharacterLists } from '../../../lib/characters/client';
import type { RepairSpell } from '../../../lib/items/care';
import type { CastWay } from '../../../lib/play/spellbook';
import { stageName } from '../../../lib/items/conditions';
import { formatMessage } from '../../../lib/ui/format';
import { compareLabels } from '../../../lib/ui/collate';
import { showToast } from '../../../lib/ui/toast';
import type { ItemCare } from '../useItemCare';
import type { RulesLabels } from '../labels';
import ItemPicture from '../../campaign/distribution/ItemPicture';
import { offerRepair, useRepairLink, type RepairChoice } from '../useRepairOffers';
import { useRollStream, useStreamCharacterName } from '../../play/RollStream';
import '../../../styles/play.css';

interface ItemListProps {
  care: ItemCare;
  spell: RepairSpell;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** What choosing a repairable item does; resolves when done */
  onChoose: (choice: RepairChoice) => Promise<void>;
}

/** Items of the own character for one repair spell */
export function RepairItemList({ care, spell, labels, dictionary, onChoose }: ItemListProps) {
  const t = dictionary.itemConditions.mending;
  const c = dictionary.itemConditions;
  const [busy, setBusy] = useState<string | null>(null);
  const spellName = labels.entry('spell', spell.ref);

  const rows = care.lines
    .map((line) => {
      const option = care.optionsFor(line.ref, line.condition, spell).find((candidate) => candidate.method === 'spell') ?? null;
      const blocked = care.spellBlocked(line.condition, spell);
      const stage = care.stages.find((entry) => entry.id === line.condition);
      const durability = care.durability(line.ref, line.condition);
      return {
        ...line,
        key: `${line.ref}|${line.condition}`,
        name: labels.entry('item', line.ref),
        stage: stage ? stageName(stage, c.stages) : line.condition,
        durability,
        option,
        broken: blocked?.reason === 'broken',
        reason: option
          ? option.tried
            ? c.repairTried
            : null
          : blocked?.reason === 'broken'
            ? formatMessage(c.repairSpellBroken, { spell: spellName })
            : blocked?.reason === 'off'
              ? c.repairSpellOff
              : t.nothingToMend,
      };
    })
    // Items that can wear or are off their best stage; repairable ones first
    .filter((row) => row.option !== null || row.durability !== null || row.broken)
    .sort((a, b) => Number(b.option !== null) - Number(a.option !== null) || compareLabels(a.name, b.name));

  const choose = async (row: (typeof rows)[number]) => {
    if (!row.option || row.option.tried) return;
    setBusy(row.key);
    try {
      await onChoose({ ref: row.ref, condition: row.condition, name: row.name, option: row.option });
    } catch (err) {
      console.error('[repair] Repair failed:', err);
      showToast(c.repairFailedSave, 'danger');
    } finally {
      setBusy(null);
    }
  };

  if (rows.length === 0) return <p className="text-sm text-fg-muted">{t.noItems}</p>;
  return (
    <ul className="realm-surface realm-list-rule realm-picture-rows">
      {rows.map((row) => {
        const closed = !row.option || row.option.tried;
        const detail = [row.stage, row.durability && formatMessage(dictionary.characters.equipment.durabilityText, { left: row.durability.left, total: row.durability.total })].filter(Boolean).join(' · ');
        return (
          <li key={row.key}>
            <button type="button" disabled={closed || busy !== null} aria-describedby={row.reason ? `${row.key}-why` : undefined} className="realm-picture-rows__link" onClick={() => void choose(row)}>
              <ItemPicture itemRef={row.ref} content={care.content} />
              <span className="min-w-0 flex-1">
                <span className="realm-picture-rows__name">{row.quantity > 1 ? formatMessage(t.quantity, { item: row.name, quantity: row.quantity }) : row.name}</span>
                <span className="realm-picture-rows__detail">{detail}</span>
                {row.reason && (
                  <span id={`${row.key}-why`} className="realm-picture-rows__detail">
                    {row.reason}
                  </span>
                )}
              </span>
              {!closed && <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface Other {
  id: string;
  name: string;
}

interface RepairSpellDialogProps {
  open: boolean;
  onClose: () => void;
  care: ItemCare;
  spell: RepairSpell;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** The way to cast a leveled spell the caster chose (slot level, free cast, item) */
  way?: CastWay;
  /** Spends exactly that way; false when it is used up */
  spend?: () => boolean;
}

export default function RepairSpellDialog({ open, onClose, care, spell, labels, dictionary, way, spend }: RepairSpellDialogProps) {
  const t = dictionary.itemConditions.mending;
  const link = useRepairLink();
  const stream = useRollStream();
  const character = useStreamCharacterName() ?? t.thisCharacter;
  const spellName = labels.entry('spell', spell.ref);
  const castLevel = way?.level ?? spell.level;
  const [chosen, setChosen] = useState(false);
  const [others, setOthers] = useState<Other[] | 'loading' | 'failed'>('loading');
  const [sending, setSending] = useState<string | null>(null);

  // Other complete player characters of the campaign, by their card names
  useEffect(() => {
    if (!open || !link) return;
    let active = true;
    setOthers('loading');
    fetchCampaignCharacterLists(link.campaignId)
      .then(async (lists) => {
        const records = lists.others.filter((record) => record.id !== link.characterId && record.status === 'complete' && !record.reserve && !record.handoverPending);
        const cards = await openCharacterCards(link.campaignId, records, link.identity);
        return records.flatMap((record) => {
          const name = cards.get(record.id)?.name;
          return name ? [{ id: record.id, name }] : [];
        });
      })
      .then((list) => active && setOthers(list.sort((a, b) => compareLabels(a.name, b.name))))
      .catch((err) => {
        console.error('[repair] Loading the other characters failed:', err);
        if (active) setOthers('failed');
      });
    return () => {
      active = false;
    };
  }, [open, link]);

  const close = () => {
    setChosen(false);
    onClose();
  };

  // The own character: the slot is spent on the choice, then the repair is booked
  const repairOwn = async (choice: RepairChoice) => {
    if (spend && !spend()) return;
    await care.repair(choice.ref, choice.condition, choice.option);
    stream?.(castAnnouncement(spellName, castLevel, { character, item: choice.name }));
    close();
  };

  // Another character: nothing is spent until its player chose an item
  const offer = async (other: Other) => {
    if (!link || sending) return;
    setSending(other.id);
    try {
      await offerRepair(link, other, spell.ref, spell.level, character, way);
      showToast(formatMessage(t.offerSent, { spell: spellName, character: other.name }));
      close();
    } catch (err) {
      console.error('[repair] Offering a repair failed:', err);
      showToast(t.offerFailed, 'danger');
    } finally {
      setSending(null);
    }
  };

  return (
    <Dialog open={open} title={formatMessage(t.title, { spell: spellName })} onClose={close} closeLabel={dictionary.ui.close}>
      {!chosen ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">{t.characterStep}</legend>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            <li>
              <button type="button" className="realm-picture-rows__link" onClick={() => setChosen(true)}>
                <span className="realm-picture-rows__name flex-1">{character}</span>
                <Icon name="chevron-right" className="shrink-0 text-fg-secondary" />
              </button>
            </li>
            {link &&
              Array.isArray(others) &&
              others.map((other) => (
                <li key={other.id}>
                  <button type="button" className="realm-picture-rows__link" disabled={sending !== null} onClick={() => void offer(other)}>
                    <span className="realm-picture-rows__name flex-1">{other.name}</span>
                    <Icon name={sending === other.id ? 'loader' : 'send'} className={`shrink-0 text-fg-secondary ${sending === other.id ? 'animate-spin' : ''}`} />
                  </button>
                </li>
              ))}
          </ul>
          {link && others === 'loading' && <p className="text-2xs text-fg-muted">{t.othersLoading}</p>}
          {link && others === 'failed' && <p className="text-2xs text-warning">{t.othersFailed}</p>}
          <p className="text-2xs text-fg-muted">{t.othersHint}</p>
        </fieldset>
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-fg">{formatMessage(t.itemStep, { character })}</legend>
          <RepairItemList care={care} spell={spell} labels={labels} dictionary={dictionary} onChoose={repairOwn} />
          <button type="button" className="realm-details-link" onClick={() => setChosen(false)}>
            {t.back}
          </button>
        </fieldset>
      )}
    </Dialog>
  );
}
