/**
 * Companions tab of the character sheet: one card per creature the
 * character owns, with its stat block (SRD), hit points, conditions, rolls
 * and the player's notes. Hit points, conditions and notes live in the play
 * state (no approval); adding, renaming and removing companions changes the
 * sheet, which the DM approves (src/lib/rules/srd521/companions.ts).
 *
 * Below them stand the creatures the character's spells summoned (Find
 * Familiar, Animate Dead; src/lib/play/summons.ts). They live in the play
 * state, so summoning, renaming and dismissing need no approval.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import StatBlock, { formatChallengeRating } from '../../content/StatBlock';
import type { TranslationDictionary } from '../../../i18n/en';
import { loadMonsterIndex, loadStatBlock, type CreatureStatBlock, type MonsterIndexEntry } from '../../../lib/companions/creatures';
import { activeConditions } from '../../../lib/play/conditions';
import {
  abilityModifier,
  companionHp,
  creatureAttack,
  creatureMaxHp,
  damageCompanion,
  healCompanion,
  setCompanionCondition,
  setCompanionNotes,
  setCompanionTempHp,
  COMPANION_PLAY_LIMITS,
} from '../../../lib/play/companions';
import { companionPlay, dismissSummon, renameSummoned, setCompanionPlay, summonCreature, type CharacterPlayState } from '../../../lib/play/state';
import { SUMMON_LIMITS, SUMMON_RULES, summonAllows, type Summon, type SummonSpell } from '../../../lib/play/summons';
import { addCompanion, COMPANION_LIMITS, creatureSlug, srdMonsterRef, type Companion } from '../../../lib/rules/srd521/companions';
import { localize } from '../../../lib/srd/content';
import { ABILITIES, MONSTER_SECTIONS } from '../../../lib/srd/schema';
import { searchWords, wordMatches } from '../../../lib/sheetSearch/search';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import ConditionsBar from '../../play/ConditionsBar';
import { AmountField, HitPointPill, RollModeSwitch, TempHitPointPill } from '../../play/PlayPanel';
import { useRoller } from '../../play/useRoller';
import { searchId, useSearchFilter } from './searchContext';
import SearchAlias from './SearchAlias';
import EmptyArt from '../../base/EmptyArt';

const signed = (value: number) => (value >= 0 ? `+${value}` : `-${Math.abs(value)}`);
/** Most creatures listed in the picker at once */
const PICKER_LIMIT = 40;

export interface CompanionEdit {
  /** Stores the new list in the sheet */
  save: (next: Companion[]) => Promise<void>;
  /** The character plays in a campaign: the DM approves the change */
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

/** Card actions: rename and remove (sheet companions) or dismiss (summons) */
interface CardManage {
  rename: (name: string) => Promise<void>;
  remove: () => Promise<void>;
  removeLabel: string;
  removeConfirm: string;
}

export default function CompanionsTab({ companions, dictionary, lang, userId, play, edit, summonSpells = [], summonRequest = null, action }: CompanionsTabProps) {
  const t = dictionary.characters.companions;
  const visible = useSearchFilter();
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

  return (
    <div className="space-y-5">
      {companions.length === 0 && summons.length === 0 && <EmptyArt art="empty-companions">{edit ? t.empty : t.emptyReadonly}</EmptyArt>}
      {shown.map((companion) => (
        <CompanionCard key={companion.id} companion={companion} dictionary={dictionary} lang={lang} userId={userId} play={play} manage={sheetManage(companion)} />
      ))}
      {edit && companions.length < COMPANION_LIMITS.count && (
        <Button variant="secondary" size="sm" icon="plus" onClick={() => setAdding(true)}>
          {t.add}
        </Button>
      )}
      {action}
      {play && (summons.length > 0 || summonSpells.length > 0) && (
        <section className="space-y-4 pt-2">
          <div>
            <h3 className="font-serif font-bold text-heading">{t.summonedHeading}</h3>
            <p className="text-xs text-fg-muted">{t.summonedHint}</p>
          </div>
          {shownSummons.map((summon) => (
            <CompanionCard
              key={summon.id}
              companion={summon}
              dictionary={dictionary}
              lang={lang}
              userId={userId}
              play={play}
              manage={summonManage(summon)}
              summon={{ spellName: spellName(summon.spell), canAttack: SUMMON_RULES[summon.spell].canAttack }}
            />
          ))}
          {summonSpells.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {summonSpells.map(({ spell, name }) => (
                <Button key={spell} variant="secondary" size="sm" icon="wand" disabled={!canSummon(spell)} onClick={() => setSummoning({ spell, cast: false })}>
                  {formatMessage(t.summon, { spell: name })}
                </Button>
              ))}
            </div>
          )}
        </section>
      )}
      {edit && (
        <DetailDrawer open={adding} title={t.addTitle} onClose={closeAdd} closeLabel={dictionary.ui.close}>
          {adding && <CompanionPicker dictionary={dictionary} lang={lang} hint={edit.needsApproval ? t.addHintApproval : t.addHint} submitLabel={t.save} onSubmit={async (creature, name) => {
            await edit.save(addCompanion(companions, creature, name));
            setAdding(false);
          }} />}
        </DetailDrawer>
      )}
      {play && (
        <DetailDrawer open={summoning !== null} title={summoning ? formatMessage(t.summonTitle, { spell: spellName(summoning.spell) }) : ''} onClose={closeSummon} closeLabel={dictionary.ui.close}>
          {summoning && (
            <CompanionPicker
              key={summoning.spell}
              dictionary={dictionary}
              lang={lang}
              hint={[summoning.cast ? t.summonHintCast : t.summonHint, familiar ? formatMessage(t.summonReplace, { name: familiar.name }) : ''].filter(Boolean).join(' ')}
              submitLabel={t.summonSave}
              filter={(entry) => summonAllows(summoning.spell, entry)}
              defaultName={familiar?.name}
              onSubmit={async (creature, name) => {
                play.onChange(summonCreature(play.state, summoning.spell, creature, name));
                showToast(formatMessage(t.summoned, { name }));
                setSummoning(null);
              }}
            />
          )}
        </DetailDrawer>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Picking a stat block
// ---------------------------------------------------------------------------

/** Search over the SRD monsters (names in every language) and a name for the companion */
export function CompanionPicker({
  dictionary,
  lang,
  hint,
  submitLabel,
  onSubmit,
  extra,
  failedText,
  filter,
  defaultName,
}: {
  dictionary: TranslationDictionary;
  lang: string;
  hint: string;
  submitLabel: string;
  /** Stores the companion; throws when it fails */
  onSubmit: (creature: string, name: string) => Promise<void>;
  /** More fields under the name (the DM's comment) */
  extra?: ReactNode;
  /** Message when `onSubmit` fails */
  failedText?: string;
  /** Only creatures this accepts are listed (summon spells) */
  filter?: (entry: MonsterIndexEntry) => boolean;
  /** Name to keep instead of the creature's name (a familiar taking a new form) */
  defaultName?: string;
}) {
  const t = dictionary.characters.companions;
  const [index, setIndex] = useState<MonsterIndexEntry[] | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<MonsterIndexEntry | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const creatureTypes = dictionary.contentWizard.vocabulary.creatureTypes as Record<string, string>;

  useEffect(() => {
    let active = true;
    void loadMonsterIndex().then((list) => active && setIndex(list));
    return () => {
      active = false;
    };
  }, []);

  const words = useMemo(() => new Map((index ?? []).map((entry) => [entry.slug, Object.values(entry.name).flatMap((text) => searchWords(text))])), [index]);
  const tokens = searchWords(query);
  const nameOf = (entry: MonsterIndexEntry) => localize(entry.name, lang, ['en']);
  const matches = (index ?? [])
    .filter((entry) => !filter || filter(entry))
    .filter((entry) => tokens.every((token) => (words.get(entry.slug) ?? []).some((word) => wordMatches(token, word))))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b), lang));

  const choose = (entry: MonsterIndexEntry) => {
    setChosen(entry);
    setName(defaultName ?? nameOf(entry));
  };

  const submit = async () => {
    if (!chosen || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(srdMonsterRef(chosen.slug), name.trim());
    } catch (err) {
      console.error('[companions] Saving failed:', err);
      setError(failedText ?? t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const facts = (entry: MonsterIndexEntry) =>
    [formatMessage(t.challenge, { cr: formatChallengeRating(entry.challengeRating) }), entry.creatureType ? creatureTypes[entry.creatureType] : null].filter(Boolean).join(' · ');

  if (chosen) {
    return (
      <div className="space-y-4">
        <p className="text-xs text-fg-muted">{hint}</p>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-accent bg-surface-sunken/60 px-3 py-2">
          <div className="min-w-0">
            <p className="text-2xs text-fg-muted">{t.chosen}</p>
            <p className="text-sm font-semibold text-fg">{nameOf(chosen)}</p>
            <p className="text-2xs text-fg-muted">{facts(chosen)}</p>
          </div>
          <Button variant="ghost" size="sm" icon="arrow-left" onClick={() => setChosen(null)}>
            {t.change}
          </Button>
        </div>
        <TextField label={t.name} value={name} onChange={setName} maxLength={COMPANION_LIMITS.name} required />
        {extra}
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex justify-end">
          <Button variant="primary" icon="check" busy={busy} disabled={busy || !name.trim()} onClick={() => void submit()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-fg-muted">{hint}</p>
      <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
      {index === null ? (
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <Icon name="loader" className="animate-spin" />
          {t.loading}
        </p>
      ) : index.length === 0 ? (
        <Alert tone="danger">{t.loadFailed}</Alert>
      ) : matches.length === 0 ? (
        <p className="text-xs text-fg-muted">{t.noMatch}</p>
      ) : (
        <>
          <ul className="space-y-1">
            {matches.slice(0, PICKER_LIMIT).map((entry) => (
              <li key={entry.slug}>
                <button
                  type="button"
                  className="realm-rollable w-full text-left flex items-center justify-between gap-3 rounded-lg border border-line-subtle px-3 py-2"
                  aria-label={formatMessage(t.choose, { name: nameOf(entry) })}
                  onClick={() => choose(entry)}
                >
                  <span className="text-sm text-fg">{nameOf(entry)}</span>
                  <span className="text-2xs text-fg-muted whitespace-nowrap">{facts(entry)}</span>
                </button>
              </li>
            ))}
          </ul>
          {matches.length > PICKER_LIMIT && <p className="text-2xs text-fg-muted">{formatMessage(t.more, { count: matches.length - PICKER_LIMIT })}</p>}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// One companion
// ---------------------------------------------------------------------------

function CompanionCard({
  companion,
  dictionary,
  lang,
  userId,
  play,
  manage,
  summon,
}: {
  companion: Companion | Summon;
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  play?: CompanionsTabProps['play'];
  manage?: CardManage;
  /** Set for a creature a spell summoned */
  summon?: { spellName: string; canAttack: boolean };
}) {
  const t = dictionary.characters.companions;
  const p = dictionary.characters.play;
  const abilityShort = dictionary.rules.abilityShort;
  const abilityNames = dictionary.rules.abilities;
  const [block, setBlock] = useState<CreatureStatBlock | null | undefined>(undefined);
  const [statOpen, setStatOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(companion.name);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState('');
  const amountRef = useRef<HTMLInputElement>(null);
  const closeStat = useCallback(() => setStatOpen(false), []);
  const closeRename = useCallback(() => setRenaming(false), []);
  const slug = creatureSlug(companion.creature);

  useEffect(() => {
    let active = true;
    if (!slug) {
      setBlock(null);
      return;
    }
    void loadStatBlock(slug).then((loaded) => active && setBlock(loaded));
    return () => {
      active = false;
    };
  }, [slug]);

  const state = play ? companionPlay(play.state, companion.id) : null;
  const maxHp = block ? creatureMaxHp(block.data) : 0;
  const hp = state ? companionHp(state, maxHp) : maxHp;
  const down = block !== undefined && block !== null && state !== null && hp === 0;
  const conditions = useMemo(() => ({ active: activeConditions(state?.conditions ?? [], 0, down), exhaustion: 0 }), [state?.conditions, down]);
  const roller = useRoller(userId, companion.name, dictionary, conditions);
  const update = (next: NonNullable<typeof state>) => play?.onChange(setCompanionPlay(play.state, companion.id, next));
  const value = Number.parseInt(amount, 10);
  const validAmount = Number.isInteger(value) && value > 0;

  const applyAmount = (kind: 'damage' | 'heal') => {
    if (!state || !validAmount) return;
    update(kind === 'damage' ? damageCompanion(state, maxHp, value) : healCompanion(state, value));
    setAmount('');
  };

  const run = async (action: () => Promise<void>, after: () => void) => {
    setBusy(true);
    try {
      await action();
      after();
    } catch (err) {
      console.error('[companions] Saving failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const text = (value: Parameters<typeof localize>[0]) => localize(value, lang, ['en']);
  const attacks = block
    ? (['actions', 'bonusActions'] as const).flatMap((section) =>
        (block.data.sections[section]?.entries ?? []).flatMap((entry) => {
          const attack = creatureAttack(entry.text.en ?? '');
          return attack ? [{ name: text(entry.name), ...attack }] : [];
        }),
      )
    : [];
  const hasSections = block ? MONSTER_SECTIONS.some((section) => (block.data.sections[section]?.entries.length ?? 0) > 0) : false;

  return (
    <article className="rounded-xl border border-line bg-surface-sunken/40 p-4 space-y-4" aria-label={companion.name}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-serif text-lg font-bold text-heading">{companion.name}</h3>
          <p className="text-xs text-fg-muted">{block ? [text(block.name), text(block.data.typeLine)].join(' · ') : companion.creature}</p>
          {summon && <p className="text-2xs text-fg-faint">{formatMessage(t.summonedBy, { spell: summon.spellName })}</p>}
          <SearchAlias id={searchId.companion(companion.id)} />
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={formatMessage(t.actionsLabel, { name: companion.name })}>
          <Button variant="ghost" size="sm" icon="scroll-text" disabled={!block} onClick={() => setStatOpen(true)}>
            {t.statBlock}
          </Button>
          {manage && (
            <>
              <Button
                variant="ghost"
                size="sm"
                icon="pencil"
                disabled={busy}
                onClick={() => {
                  setNewName(companion.name);
                  setRenaming(true);
                }}
              >
                {t.rename}
              </Button>
              <ConfirmButton
                variant="ghost"
                size="sm"
                icon="trash"
                confirmLabel={manage.removeConfirm}
                busy={busy}
                disabled={busy}
                onConfirm={() => run(manage.remove, () => undefined)}
              >
                {manage.removeLabel}
              </ConfirmButton>
            </>
          )}
        </div>
      </header>

      {block === undefined && (
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <Icon name="loader" className="animate-spin" />
          {t.loadingStatBlock}
        </p>
      )}
      {block === null && <Alert tone="warning">{t.statBlockMissing}</Alert>}

      {block && (
        <>
          <div className="flex flex-wrap items-stretch gap-3">
            {state ? (
              <>
                <HitPointPill label={p.current} loss={1 - hp / maxHp} shade={1 - hp / maxHp} value={hp} max={maxHp} />
                <TempHitPointPill label={p.tempHp} value={state.tempHp} max={state.tempMax} onChange={(next, base) => update(setCompanionTempHp(state, next, base))} disabled={false} t={p} />
                <div className="inline-grid grid-cols-2 gap-2">
                  <AmountField value={amount} onChange={setAmount} onEnter={() => applyAmount('damage')} inputRef={amountRef} t={p} />
                  <Button variant="danger" size="sm" icon="swords" disabled={!validAmount} onClick={() => applyAmount('damage')}>
                    {p.damage}
                  </Button>
                  <Button variant="primary" size="sm" icon="heart" disabled={!validAmount} onClick={() => applyAmount('heal')}>
                    {p.heal}
                  </Button>
                </div>
              </>
            ) : (
              <div className="realm-stat-tile">
                <span className="block text-2xs text-fg-muted">{p.hitPoints}</span>
                <span className="block font-mono text-2xl font-bold leading-tight text-fg">{maxHp}</span>
              </div>
            )}
            <div className="realm-stat-tile">
              <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.armorClass}</span>
              <span className="block font-mono text-2xl font-bold leading-tight text-heading">{block.data.armorClass}</span>
            </div>
            {play ? (
              <button
                type="button"
                className="realm-stat-tile realm-stat-tile--action"
                aria-label={formatMessage(p.roll, { label: p.initiative })}
                onClick={() => roller.d20('initiative', p.initiative, block.data.initiative, 'dex')}
              >
                <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.initiative}</span>
                <span className="block font-mono text-2xl font-bold leading-tight text-heading">{signed(block.data.initiative)}</span>
              </button>
            ) : (
              <div className="realm-stat-tile">
                <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.initiative}</span>
                <span className="block font-mono text-2xl font-bold leading-tight text-fg">{signed(block.data.initiative)}</span>
              </div>
            )}
            <div className="realm-stat-tile">
              <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.speed}</span>
              <span className="block text-sm font-semibold leading-tight text-fg">{text(block.data.speedText)}</span>
            </div>
          </div>

          {down && <p className="text-xs text-warning">{summon ? t.downSummon : t.down}</p>}

          {state && (
            <ConditionsBar
              set={state.conditions ?? []}
              onSet={(condition, on) => update(setCompanionCondition(state, condition, on))}
              active={conditions.active}
              dictionary={dictionary}
              title={formatMessage(t.conditionsTitle, { name: companion.name })}
              hint={t.conditionsHint}
            />
          )}

          {play && <RollModeSwitch roller={roller} dictionary={dictionary} />}

          {(['check', 'save'] as const).map((kind) => (
            <div key={kind} className="space-y-2">
              <h4 className="text-xs font-semibold text-fg-muted">{kind === 'check' ? t.checks : t.saves}</h4>
              <ul className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {ABILITIES.map((ability) => {
                  const score = block.data.abilities[ability];
                  const modifier = kind === 'check' ? abilityModifier(score.score) : score.save;
                  const label = formatMessage(kind === 'check' ? p.checkLabel : p.saveLabel, { ability: abilityNames[ability] });
                  return (
                    <li key={ability} className="rounded-lg border border-line-subtle bg-surface px-2 py-1.5 text-center">
                      <span className="block text-2xs font-bold tracking-wider text-fg-muted">{abilityShort[ability]}</span>
                      <RollButton enabled={Boolean(play)} label={label} rollLabel={p.roll} onRoll={() => roller.d20(kind, label, modifier, ability)}>
                        {signed(modifier)}
                      </RollButton>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-fg-muted">{t.attacks}</h4>
            {summon && !summon.canAttack ? (
              <p className="text-xs text-fg-muted">{t.cannotAttack}</p>
            ) : attacks.length === 0 ? (
              <p className="text-xs text-fg-muted">{t.noAttacks}</p>
            ) : (
              <ul className="space-y-1.5">
                {attacks.map((attack) => (
                  <li key={attack.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-1.5">
                    <span className="text-sm text-fg">{attack.name}</span>
                    <span className="flex items-center gap-2">
                      <RollButton
                        enabled={Boolean(play)}
                        label={formatMessage(p.attackLabel, { weapon: attack.name })}
                        rollLabel={p.roll}
                        onRoll={() => roller.d20('attack', formatMessage(p.attackLabel, { weapon: attack.name }), attack.toHit)}
                      >
                        {signed(attack.toHit)}
                      </RollButton>
                      {attack.damage && (
                        <RollButton
                          enabled={Boolean(play)}
                          label={formatMessage(p.damageLabel, { weapon: attack.name })}
                          rollLabel={p.roll}
                          onRoll={() => roller.formula('damage', formatMessage(p.damageLabel, { weapon: attack.name }), attack.damage ?? '')}
                          muted
                        >
                          {attack.damage.replace(/d/g, dictionary.characters.rolls.dieSymbol)}
                        </RollButton>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      {state && (
        <TextField
          label={t.notes}
          hint={t.notesHint}
          value={state.notes ?? ''}
          onChange={(notes) => update(setCompanionNotes(state, notes))}
          placeholder={t.notesPlaceholder}
          rows={3}
          maxLength={COMPANION_PLAY_LIMITS.notes}
        />
      )}

      {block && hasSections && (
        <DetailDrawer open={statOpen} title={companion.name} subtitle={text(block.name)} onClose={closeStat} closeLabel={dictionary.ui.close}>
          <StatBlock name={block.name} data={block.data} locale={lang} dictionary={dictionary} />
        </DetailDrawer>
      )}
      {manage && (
        <DetailDrawer open={renaming} title={formatMessage(t.renameTitle, { name: companion.name })} onClose={closeRename} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <TextField label={t.name} value={newName} onChange={setNewName} maxLength={COMPANION_LIMITS.name} required />
            <div className="flex justify-end">
              <Button
                variant="primary"
                icon="check"
                busy={busy}
                disabled={busy || !newName.trim() || newName.trim() === companion.name}
                onClick={() => void run(() => manage.rename(newName.trim()), () => setRenaming(false))}
              >
                {t.renameSave}
              </Button>
            </div>
          </div>
        </DetailDrawer>
      )}
    </article>
  );
}

/** A value that rolls when the character is playable, plain text otherwise */
export function RollButton({
  enabled,
  label,
  rollLabel,
  onRoll,
  muted = false,
  children,
}: {
  enabled: boolean;
  label: string;
  rollLabel: string;
  onRoll: () => void;
  muted?: boolean;
  children: ReactNode;
}) {
  const className = `font-mono text-sm font-semibold px-1.5 rounded ${muted ? 'text-fg-secondary' : 'text-fg'}`;
  if (!enabled) return <span className={className} title={label}>{children}</span>;
  return (
    <button type="button" className={`realm-rollable ${className}`} title={label} aria-label={formatMessage(rollLabel, { label })} onClick={onRoll}>
      {children}
    </button>
  );
}

/** Names of a companion and its creature in every language, for the sheet search */
export function companionSearchNames(companion: Companion, index: readonly MonsterIndexEntry[] | null): string[] {
  const slug = creatureSlug(companion.creature);
  const entry = index?.find((candidate) => candidate.slug === slug);
  return [companion.name, ...(entry ? Object.values(entry.name) : [])];
}
