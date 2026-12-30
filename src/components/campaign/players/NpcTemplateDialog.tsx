/**
 * An NPC beside the creature its values come from (plan
 * 20261229_plan_npc_like_characters.md, phase 4): only what differs, and
 * taking the creature's values over. DM roles only.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import { blockText, signed, statBlockLines } from '../../content/statBlockLines';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/library';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import '../../../i18n/parts/vocabulary';
import type { CampaignLibrary } from '../../../lib/campaignContent/library';
import { differingLines, type BlockLine } from '../../../lib/npcs/blockDiff';
import type { GivenValues } from '../../../lib/npcs/given';
import type { NpcStatBlockSheet } from '../../../lib/npcs/statBlock';
import { fromTemplate, likeTemplate, loadTemplate, type NpcTemplate } from '../../../lib/npcs/template';
import { ABILITIES, MONSTER_SECTIONS } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';

/** Every printed line of a stat block; the entries by their name within their section */
function linesOf({ name, statBlock: data }: Pick<NpcStatBlockSheet, 'name' | 'statBlock'>, lang: string, dictionary: TranslationDictionary): BlockLine[] {
  const fields = dictionary.contentFields;
  const t = dictionary.statBlock;
  const { vitals, details, challenge } = statBlockLines(data, lang, dictionary);
  const vitalLabels = [fields.armorClass, fields.initiative, fields.hitPoints, fields.speed];
  const line = (label: string, text: string): BlockLine => ({ key: label, label, text });
  return [
    line(dictionary.npcs.statBlock.name, blockText(name, lang)),
    line(fields.typeLine, blockText(data.typeLine, lang)),
    ...vitals.map(([, value], index) => line(vitalLabels[index], value)),
    ...ABILITIES.map((ability) => line(dictionary.rules.abilities[ability], `${data.abilities[ability].score} (${t.save} ${signed(data.abilities[ability].save)})`)),
    ...details.map(([label, value]) => line(label, value)),
    line(fields.challengeRating, challenge),
    ...MONSTER_SECTIONS.flatMap((section) => {
      const { intro, entries = [] } = data.sections[section] ?? {};
      return [
        ...(intro ? [{ key: `${section}/`, label: t.sections[section], text: blockText(intro, lang) }] : []),
        ...entries.map((entry) => ({ key: `${section}/${blockText(entry.name, lang)}`, label: blockText(entry.name, lang), text: blockText(entry.text, lang) })),
      ];
    }),
  ];
}

export default function NpcTemplateDialog({
  name,
  sheet,
  origin,
  library,
  onLeave,
  onTake,
  onClose,
  lang,
  dictionary,
}: {
  name: string;
  sheet: NpcStatBlockSheet;
  /** `NpcBase.ref` */
  origin: string;
  library: CampaignLibrary;
  /** Leaves the NPC as it is and the changed creature unmentioned; null when nothing asks about it */
  onLeave: (() => Promise<void>) | null;
  onTake: (given: GivenValues) => Promise<void>;
  onClose: () => void;
  lang: string;
  dictionary: TranslationDictionary;
}) {
  const t = dictionary.npcPage;
  /** Null when the creature is gone */
  const [template, setTemplate] = useState<NpcTemplate | null | 'loading' | 'failed'>('loading');
  const [busy, setBusy] = useState<'leave' | 'take' | null>(null);
  const waiting = useDelayedFlag(template === 'loading');
  useEffect(() => {
    let active = true;
    loadTemplate(origin, library)
      .then((found) => active && setTemplate(found))
      .catch((err: unknown) => {
        console.error('[npc] Loading the creature failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setTemplate('failed');
      });
    return () => {
      active = false;
    };
  }, [origin, library]);

  const found = typeof template === 'object' ? template : null;
  const rows = useMemo(() => (found ? differingLines(linesOf(sheet, lang, dictionary), linesOf({ name: found.copy.name, statBlock: found.copy.data }, lang, dictionary)) : []), [found, sheet, lang, dictionary]);
  const same = found !== null && likeTemplate(sheet, found);
  const run = async (kind: 'leave' | 'take', work: () => Promise<void>) => {
    setBusy(kind);
    await work();
    setBusy(null);
  };
  return (
    <Dialog
      open
      size="lg"
      title={formatMessage(t.templateTitle, { name })}
      description={rows.length > 0 ? t.templateOnlyDifferent : undefined}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        found && !same ? (
          <>
            {onLeave ? (
              <Button variant="ghost" size="sm" busy={busy === 'leave'} disabled={busy === 'take'} onClick={() => void run('leave', onLeave)}>
                {t.templateLeave}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" disabled={busy !== null} onClick={onClose}>
                {dictionary.npcs.cancel}
              </Button>
            )}
            <Button variant="primary" size="sm" icon="check" busy={busy === 'take'} disabled={busy === 'leave'} onClick={() => void run('take', () => onTake(fromTemplate(sheet, found, crypto.randomUUID())))}>
              {t.templateTake}
            </Button>
          </>
        ) : undefined
      }
    >
      {waiting && (
        <p className="flex items-center gap-2 text-sm text-fg-muted" role="status">
          <Icon name="loader" className="animate-spin text-accent" />
          {t.templateLoading}
        </p>
      )}
      {template === 'failed' && <Alert tone="danger">{t.templateFailed}</Alert>}
      {template === null && <p className="text-sm text-fg-secondary">{formatMessage(t.templateGone, { name })}</p>}
      {same && <p className="text-sm text-fg-secondary">{formatMessage(t.templateSame, { name })}</p>}
      {found && !same && (
        <div className="space-y-4">
          {rows.length === 0 ? (
            <p className="text-sm text-fg-secondary">{t.templateHidden}</p>
          ) : (
            <div role="table" aria-label={formatMessage(t.templateTitle, { name })} className="divide-y divide-line-subtle">
              <div role="row" className={`${COLUMNS} pb-2 text-xs font-semibold text-fg-muted`}>
                <span role="columnheader" className="sr-only sm:not-sr-only">
                  <span className="sr-only">{t.templateValue}</span>
                </span>
                <span role="columnheader">{formatMessage(t.templateNow, { name })}</span>
                <span role="columnheader">{t.template}</span>
              </div>
              {rows.map((row) => (
                <div key={row.id} role="row" className={`${COLUMNS} py-3 text-sm`}>
                  <span role="rowheader" className="col-span-2 text-xs font-semibold text-fg-secondary sm:col-span-1">
                    {row.label}
                  </span>
                  <span role="cell" className="min-w-0 break-words text-fg-secondary">
                    {row.mine ?? <Missing dictionary={dictionary} />}
                  </span>
                  <span role="cell" className="min-w-0 break-words text-fg">
                    {row.theirs ?? <Missing dictionary={dictionary} />}
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-fg-muted">{t.templateKeeps}</p>
        </div>
      )}
    </Dialog>
  );
}

const COLUMNS = 'grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_minmax(0,1fr)]';

const Missing = ({ dictionary }: { dictionary: TranslationDictionary }) => <em className="text-fg-muted">{dictionary.npcPage.templateMissing}</em>;
