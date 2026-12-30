/**
 * Companions tab of the character sheet (redesign, stage 6): one creature at
 * a time (CompanionCard.tsx), several are chosen by their picture. Adding,
 * renaming and removing companions changes the sheet, which the DM approves
 * (src/lib/rules/srd521/companions.ts).
 *
 * After them stand the creatures the character's spells summoned (Find
 * Familiar, Animate Dead; src/lib/play/summons.ts). They live in the play
 * state, so summoning, renaming and dismissing need no approval.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import EmptyArt from '../../base/EmptyArt';
import { later } from '../../base/Later';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import { dismissSummon, renameSummoned, summonCreature, type CharacterPlayState } from '../../../lib/play/state';
import { SUMMON_LIMITS, SUMMON_RULES, summonAllows, type Summon, type SummonSpell } from '../../../lib/play/summons';
import { addCompanion, COMPANION_LIMITS, creatureSlug, type Companion } from '../../../lib/rules/srd521/companions';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import CompanionCard, { type CardManage } from './CompanionCard';
import CreaturePicture from './CreaturePicture';
import { searchId, useSearchFilter, useSearching } from './searchContext';
import { useMonsterIndex } from './useCreatureNames';
import '../../../styles/sheet.css';

/** Only who adds or summons a creature needs it */
const CompanionPicker = later(() => import('./CompanionPicker'), { spinner: true });

export interface CompanionEdit {
  /** Stores the new list in the sheet */
  save: (next: Companion[]) => Promise<void>;
  /** The character plays in a campaign: a new companion waits for a DM role */
  needsApproval: boolean;
}

interface CompanionsTabProps {
  companions: readonly Companion[];
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  play?: { state: CharacterPlayState; onChange: (next: CharacterPlayState) => void };
  edit?: CompanionEdit;
  /** Summon spells the character has, with their display names (only with `play`) */
  summonSpells?: readonly { spell: SummonSpell; name: string }[];
  /** A summon spell was just cast: opens its picker once */
  summonRequest?: { spell: SummonSpell; id: number } | null;
  /** Another action below the companions (DM roles: assign a companion) */
  action?: ReactNode;
}

export default function CompanionsTab({ companions, dictionary, lang, userId, play, edit, summonSpells = [], summonRequest = null, action }: CompanionsTabProps) {
  const t = dictionary.characters.companions;
  const visible = useSearchFilter();
  const searching = useSearching();
  const monsters = useMonsterIndex(true);
  const imageOf = (creature: string) => monsters?.find(({ slug }) => slug === creatureSlug(creature))?.image;
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [summoning, setSummoning] = useState<{ spell: SummonSpell; cast: boolean } | null>(null);
  const closeAdd = useCallback(() => setAdding(false), []);
  const closeSummon = useCallback(() => setSummoning(null), []);
  const shown = companions.filter((companion) => visible(searchId.companion(companion.id)));
  const summons = play?.state.summons ?? [];
  const shownSummons = summons.filter((summon) => visible(searchId.companion(summon.id)));
  const spellName = (spell: SummonSpell) => summonSpells.find((entry) => entry.spell === spell)?.name ?? spell;

  // Casting a summon spell in the Spellbook opens its picker here
  const handled = useRef<number | null>(null);
  useEffect(() => {
    if (!summonRequest || handled.current === summonRequest.id || !play) return;
    handled.current = summonRequest.id;
    setSummoning({ spell: summonRequest.spell, cast: true });
  }, [summonRequest, play]);

  const sheetManage = (companion: Companion): CardManage | undefined =>
    edit && {
      rename: (name) => edit.save(companions.map((entry) => (entry.id === companion.id ? { ...entry, name } : entry))),
      remove: () => edit.save(companions.filter((entry) => entry.id !== companion.id)),
      removeLabel: t.remove,
      removeConfirm: t.removeConfirm,
    };
  const summonManage = (summon: Summon): CardManage | undefined =>
    play && {
      rename: async (name) => play.onChange(renameSummoned(play.state, summon.id, name)),
      remove: async () => {
        play.onChange(dismissSummon(play.state, summon.id));
        showToast(formatMessage(t.dismissed, { name: summon.name }));
      },
      removeLabel: t.dismiss,
      removeConfirm: t.dismissConfirm,
    };
  const familiar = summoning && SUMMON_RULES[summoning.spell].single ? summons.find((summon) => summon.spell === summoning.spell) : undefined;
  const canSummon = (spell: SummonSpell) => SUMMON_RULES[spell].single || summons.length < SUMMON_LIMITS.count;

  const all: { creature: Companion | Summon; manage?: CardManage; summon?: { spellName: string; canAttack: boolean } }[] = [
    ...shown.map((companion) => ({ creature: companion, manage: sheetManage(companion) })),
    ...shownSummons.map((summon) => ({ creature: summon, manage: summonManage(summon), summon: { spellName: spellName(summon.spell), canAttack: SUMMON_RULES[summon.spell].canAttack } })),
  ];
  const current = all.find(({ creature }) => creature.id === chosen) ?? all[0];
  const canAdd = edit !== undefined && companions.length < COMPANION_LIMITS.count;
  const none = companions.length === 0 && summons.length === 0;
  const ways: ActionMenuItem[] = [
    ...(canAdd ? [{ id: 'add', label: t.add, icon: 'plus' as const, onSelect: () => setAdding(true) }] : []),
    ...summonSpells.map(({ spell, name }) => ({ id: spell, label: formatMessage(t.summon, { spell: name }), icon: 'wand' as const, disabled: !canSummon(spell), onSelect: () => setSummoning({ spell, cast: false }) })),
  ];

  return (
    <div>
      {none ? (
        <EmptyArt
          size="stage"
          art="empty-companions"
          title={t.emptyTitle}
          titleAs="h3"
          action={ways[0] && <Button variant="primary" onClick={ways[0].onSelect}>{ways[0].label}</Button>}
          more={
            <>
              {ways.slice(1).map((way) => (
                <Button key={way.id} icon={way.icon} onClick={way.onSelect}>
                  {way.label}
                </Button>
              ))}
              {action}
            </>
          }
        >
          {edit ? t.empty : t.emptyReadonly}
        </EmptyArt>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h3 className="realm-sheet-title">{t.heading}</h3>
            <div className="flex flex-wrap items-center">
              {action}
              {ways.length === 1 ? (
                <Button icon={ways[0].icon} disabled={ways[0].disabled} onClick={ways[0].onSelect}>
                  {canAdd ? t.addShort : ways[0].label}
                </Button>
              ) : (
                ways.length > 1 && <ActionMenu label={t.addShort} trigger={{ icon: 'chevron-down', leading: 'plus', text: t.addShort, className: 'realm-btn realm-btn--ghost' }} items={ways} />
              )}
            </div>
          </div>
          {all.length > 1 && !searching && (
            <div className="realm-companion-row" role="group" aria-label={t.pick}>
              {all.map(({ creature }) => (
                <button key={creature.id} type="button" className="realm-companion-row__item" aria-pressed={creature.id === current?.creature.id} onClick={() => setChosen(creature.id)}>
                  <CreaturePicture image={imageOf(creature.creature)} />
                  <span className={creature.id === current?.creature.id ? 'realm-chosen' : undefined}>{creature.name}</span>
                </button>
              ))}
            </div>
          )}
          <div className="space-y-8">
            {(searching ? all : current ? [current] : []).map(({ creature, manage, summon }) => (
              <CompanionCard key={creature.id} companion={creature} image={imageOf(creature.creature)} dictionary={dictionary} lang={lang} userId={userId} play={play} manage={manage} summon={summon} />
            ))}
          </div>
        </>
      )}
      {edit && adding && (
        <Dialog open title={t.addTitle} onClose={closeAdd} closeLabel={dictionary.ui.close}>
          <CompanionPicker
            dictionary={dictionary}
            lang={lang}
            hint={edit.needsApproval ? t.addHintApproval : t.addHint}
            submitLabel={t.save}
            onSubmit={async (creature, name) => {
              const next = addCompanion(companions, creature, name);
              await edit.save(next);
              setChosen(next.at(-1)?.id ?? null);
              setAdding(false);
            }}
          />
        </Dialog>
      )}
      {play && summoning && (
        <Dialog open title={formatMessage(t.summonTitle, { spell: spellName(summoning.spell) })} onClose={closeSummon} closeLabel={dictionary.ui.close}>
          <CompanionPicker
            key={summoning.spell}
            dictionary={dictionary}
            lang={lang}
            hint={[summoning.cast ? t.summonHintCast : t.summonHint, familiar ? formatMessage(t.summonReplace, { name: familiar.name }) : ''].filter(Boolean).join(' ')}
            submitLabel={t.summonSave}
            filter={(entry) => summonAllows(summoning.spell, entry)}
            defaultName={familiar?.name}
            onSubmit={async (creature, name) => {
              const next = summonCreature(play.state, summoning.spell, creature, name);
              play.onChange(next);
              setChosen((next.summons ?? []).find((summon) => !summons.some(({ id }) => id === summon.id))?.id ?? familiar?.id ?? null);
              showToast(formatMessage(t.summoned, { name }));
              setSummoning(null);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
