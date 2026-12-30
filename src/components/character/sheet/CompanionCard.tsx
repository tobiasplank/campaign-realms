/**
 * One companion or summoned creature on the sheet (redesign, stage 6): its
 * picture, hit points, conditions and stat block on the left, attacks,
 * abilities and the player's notes on the right. Hit points, conditions and
 * notes live in the play state (no approval).
 */
import { useCallback, useMemo, useState } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import { useConfirmation } from '../../base/ConfirmBar';
import DetailDrawer from '../../base/DetailDrawer';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import { StatBlockFailed, useStatBlock } from '../../content/useStatBlock';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetInfo';
import '../../../i18n/parts/vocabulary';
import { localDice } from '../../../lib/play/dice';
import { activeConditions } from '../../../lib/play/conditions';
import { abilityModifier, companionHp, creatureAttack, creatureMaxHp, hitEffect, setCompanionCondition, setCompanionNotes, COMPANION_PLAY_LIMITS, type CompanionPlay, type CreatureAttack } from '../../../lib/play/companions';
import { companionPool, type HitPointChange } from '../../../lib/play/hitPointPool';
import { companionPlay, setCompanionPlay, type CharacterPlayState } from '../../../lib/play/state';
import type { Summon } from '../../../lib/play/summons';
import { COMPANION_LIMITS, creatureSlug, type Companion } from '../../../lib/rules/srd521/companions';
import { localize } from '../../../lib/srd/content';
import type { SrdImage } from '../../../lib/srd/overrides';
import { isDefaultPicture } from '../../../lib/srd/pictureKinds';
import { ABILITIES, MONSTER_SECTIONS } from '../../../lib/srd/schema';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { formatMeasure } from '../../../lib/ui/units';
import ConditionsBar from '../../play/ConditionsBar';
import HitPointBar from '../../play/HitPointBar';
import { RollModeSwitch } from '../../play/playParts';
import { useRoller, type Roller } from '../../play/useRoller';
import CreaturePicture from './CreaturePicture';
import { InfoMarker } from './InfoDot';
import RollValue from './RollValue';
import SearchAlias from './SearchAlias';
import { searchId } from './searchContext';
import { useCreatureNames } from './useCreatureNames';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

const HitPointDialog = later(() => import('../../play/HitPointDialog'));
const StatBlock = later(() => import('../../content/StatBlock'), { spinner: true });

const signed = (value: number) => (value >= 0 ? `+${value}` : `\u2212${Math.abs(value)}`);

/** Rename and remove (companions of the sheet) or dismiss (summoned creatures) */
export interface CardManage {
  rename: (name: string) => Promise<void>;
  remove: () => Promise<void>;
  removeLabel: string;
  /** The question before, with `{name}` */
  removeConfirm: string;
}

interface CompanionCardProps {
  companion: Companion | Summon;
  image: SrdImage | null | undefined;
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  play?: { state: CharacterPlayState; onChange: (next: CharacterPlayState) => void };
  manage?: CardManage;
  /** Set for a creature a spell summoned */
  summon?: { spellName: string; canAttack: boolean };
}

interface NamedAttack extends CreatureAttack {
  name: string;
  text: string;
}

export default function CompanionCard({ companion, image, dictionary, lang, userId, play, manage, summon }: CompanionCardProps) {
  const t = dictionary.characters.companions;
  const p = dictionary.characters.play;
  const s = dictionary.characters.sheet;
  const [statOpen, setStatOpen] = useState(false);
  const [change, setChange] = useState<HitPointChange | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(companion.name);
  const [busy, setBusy] = useState(false);
  const closeStat = useCallback(() => setStatOpen(false), []);
  const closeRename = useCallback(() => setRenaming(false), []);
  const removal = useConfirmation(t.keep);
  const wide = useSrdPicture('wide', image?.path);

  const { block, failed, retry } = useStatBlock(creatureSlug(companion.creature));
  // The list of monsters names the creature while its stat block is missing
  const creatureName = useCreatureNames(!block, lang);

  const state = play ? companionPlay(play.state, companion.id) : null;
  const maxHp = block ? creatureMaxHp(block.data) : 0;
  const hp = state ? companionHp(state, maxHp) : maxHp;
  const down = block !== undefined && block !== null && state !== null && hp === 0;
  const conditions = useMemo(() => ({ active: activeConditions(state?.conditions ?? [], 0, down), exhaustion: 0 }), [state?.conditions, down]);
  const roller = useRoller(userId, companion.name, dictionary, conditions);
  const update = (next: CompanionPlay) => play?.onChange(setCompanionPlay(play.state, companion.id, next));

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
  const attacks: NamedAttack[] = block
    ? (['actions', 'bonusActions'] as const).flatMap((section) =>
        (block.data.sections[section]?.entries ?? []).flatMap((entry) => {
          const attack = creatureAttack(entry.text.en ?? '');
          return attack ? [{ name: text(entry.name), text: text(entry.text), ...attack }] : [];
        }),
      )
    : [];
  const hasSections = block ? MONSTER_SECTIONS.some((section) => (block.data.sections[section]?.entries.length ?? 0) > 0) : false;
  const deeds: ActionMenuItem[] = manage
    ? [
        {
          id: 'rename',
          label: t.rename,
          icon: 'pencil',
          onSelect: () => {
            setNewName(companion.name);
            setRenaming(true);
          },
        },
        { id: 'remove', label: manage.removeLabel, icon: 'trash', tone: 'danger', onSelect: () => removal.ask({ key: companion.id, text: formatMessage(manage.removeConfirm, { name: companion.name }), label: manage.removeLabel, run: () => run(manage.remove, () => undefined) }) },
      ]
    : [];

  return (
    <article className="realm-sheet-columns" aria-label={companion.name} data-entry={searchId.companion(companion.id)}>
      <div className="min-w-0 space-y-4">
        {wide && <img src={wide} alt="" decoding="async" className="realm-companion-picture" data-side={image && isDefaultPicture(image.path) ? 'right' : undefined} data-down={down || undefined} />}
        <header>
          <div className="flex items-center gap-3">
            {!wide && <CreaturePicture image={image} />}
            <div className="min-w-0 flex-1">
              <h4 className="font-serif text-2xl leading-tight font-medium text-heading [overflow-wrap:anywhere]">{companion.name}</h4>
              <p className="text-xs text-fg-secondary">{block ? text(block.name) : creatureName(companion.creature)}</p>
              {summon && <p className="text-2xs text-fg-muted">{formatMessage(t.summonedBy, { spell: summon.spellName })}</p>}
              <SearchAlias id={searchId.companion(companion.id)} />
            </div>
            {deeds.length > 0 && <ActionMenu label={formatMessage(t.actionsLabel, { name: companion.name })} items={deeds} busy={busy} />}
          </div>
          {removal.bar(companion.id)}
        </header>

        {block === undefined && (
          <p className="flex items-center gap-2 text-xs text-fg-secondary">
            <Icon name="loader" className="animate-spin" />
            {t.loadingStatBlock}
          </p>
        )}
        {failed && <StatBlockFailed dictionary={dictionary} retry={retry} />}
        {block === null && !failed && <Alert tone="warning">{t.statBlockMissing}</Alert>}

        {block && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {/* Two numbers need the whole line */}
              <div className={`min-w-0 ${state && state.tempHp > 0 ? 'basis-full' : 'flex-[1_1_8rem]'}`}>
                <HitPointBar hp={hp} max={maxHp} temp={state?.tempHp} tempValue={state && state.tempHp > 0 ? `+${state.tempHp}` : undefined}>
                  <span className="sr-only">{p.hitPoints}: </span>
                  {formatMessage(p.hpOf, { value: hp, max: maxHp })}
                </HitPointBar>
              </div>
              <div className="flex">
                <Value value={String(block.data.armorClass)} label={s.armorShort} title={t.armorClass} />
                <Value
                  value={signed(block.data.initiative)}
                  label={t.initiative}
                  onRoll={play && { label: formatMessage(p.roll, { label: p.initiative }), roll: () => roller.d20('initiative', p.initiative, block.data.initiative, 'dex') }}
                />
                <Value value={text(block.data.speedText).split(',')[0]} label={s.speedShort} title={`${t.speed}: ${text(block.data.speedText)}`} />
              </div>
            </div>
            {down && <p className="text-xs text-warning">{summon ? t.downSummon : t.down}</p>}
            {state && (
              <div className="realm-surface realm-list-rule px-3">
                <div className="grid grid-cols-2">
                  <Button icon="minus" className="realm-sheet-deed" aria-haspopup="dialog" onClick={() => setChange('damage')}>
                    {p.damage}
                  </Button>
                  <Button icon="plus" className="realm-sheet-deed" aria-haspopup="dialog" onClick={() => setChange('heal')}>
                    {p.heal}
                  </Button>
                </div>
                <ConditionsBar
                  row
                  set={state.conditions ?? []}
                  onSet={(condition, on) => update(setCompanionCondition(state, condition, on))}
                  active={conditions.active}
                  dictionary={dictionary}
                  lang={lang}
                  title={formatMessage(t.conditionsTitle, { name: companion.name })}
                  hint={t.conditionsHint}
                />
              </div>
            )}
            {hasSections && (
              <button type="button" className="realm-sheet-line font-bold" aria-haspopup="dialog" onClick={() => setStatOpen(true)}>
                <span className="flex-1 text-accent">{t.allValues}</span>
                <Icon name="chevron-right" className="text-fg-muted" />
              </button>
            )}
          </>
        )}
      </div>

      <div className="realm-sheet-column">
        {block && (
          <>
            {play && <RollModeSwitch plain roller={roller} dictionary={dictionary} conditions={conditions} lang={lang} />}
            <section>
              <h5 className="realm-sheet-title">{t.attacks}</h5>
              {summon && !summon.canAttack ? (
                <p className="text-sm text-fg-secondary">{t.cannotAttack}</p>
              ) : attacks.length === 0 ? (
                <p className="text-sm text-fg-secondary">{t.noAttacks}</p>
              ) : (
                <Attacks attacks={attacks} image={image} roller={play ? roller : undefined} dictionary={dictionary} />
              )}
            </section>
            <Abilities abilities={block.data.abilities} roller={play ? roller : undefined} dictionary={dictionary} />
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
      </div>

      {state && change && (
        <HitPointDialog kind={change} pool={companionPool(state, maxHp, update)} title={formatMessage(t.hitPointsOf, { name: companion.name })} onClose={() => setChange(null)} dictionary={dictionary} />
      )}
      {block && hasSections && (
        <DetailDrawer open={statOpen} title={companion.name} subtitle={text(block.name)} onClose={closeStat} closeLabel={dictionary.ui.close}>
          {statOpen && <StatBlock name={block.name} data={block.data} locale={lang} dictionary={dictionary} />}
        </DetailDrawer>
      )}
      {manage && renaming && (
        <Dialog open size="sm" title={t.rename} onClose={closeRename} closeLabel={dictionary.ui.close}>
          <div className="space-y-4">
            <TextField label={t.name} value={newName} onChange={setNewName} maxLength={COMPANION_LIMITS.name} required />
            <Button
              variant="primary"
              className="w-full"
              busy={busy}
              disabled={busy || !newName.trim() || newName.trim() === companion.name}
              onClick={() => void run(() => manage.rename(newName.trim()), () => setRenaming(false))}
            >
              {t.renameSave}
            </Button>
          </div>
        </Dialog>
      )}
    </article>
  );
}

/** Beside the hit points: the value large, its word small */
function Value({ value, label, title, onRoll }: { value: string; label: string; title?: string; onRoll?: { label: string; roll: () => void } }) {
  const inner = (
    <>
      <span className="realm-sheet-stat__value realm-num">{value}</span>
      <span className="realm-sheet-stat__label">{label}</span>
    </>
  );
  return onRoll ? (
    <button type="button" className="realm-sheet-stat realm-sheet-stat--roll realm-companion-value" aria-label={onRoll.label} onClick={onRoll.roll}>
      {inner}
    </button>
  ) : (
    <div className="realm-sheet-stat realm-companion-value" title={title}>
      {inner}
    </div>
  );
}

function Attacks({ attacks, image, roller, dictionary }: { attacks: readonly NamedAttack[]; image: SrdImage | null | undefined; roller?: Roller; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.companions;
  const p = dictionary.characters.play;
  const rolls = dictionary.characters.rolls;
  const [detail, setDetail] = useState<NamedAttack | null>(null);
  const close = useCallback(() => setDetail(null), []);
  // Damage after a natural 20 is critical
  const [critical, setCritical] = useState<string | null>(null);
  const feet = (value: number) => formatMeasure(value, 'foot');
  const facts = ({ reach, range }: CreatureAttack) =>
    [
      reach !== undefined && formatMessage(t.reach, { distance: feet(reach) }),
      range && formatMessage(t.range, { distance: range[0] === range[1] ? feet(range[0]) : `${feet(range[0])}/${feet(range[1])}` }),
    ]
      .filter(Boolean)
      .join(' · ');
  const rollAttack = ({ name, toHit }: NamedAttack) => {
    const entry = roller?.d20('attack', formatMessage(p.attackLabel, { weapon: name }), toHit);
    if (entry) setCritical(entry.natural === 'critical' ? name : null);
  };
  const rollDamage = ({ name, damage }: NamedAttack) => {
    if (!roller || !damage) return;
    const crit = critical === name;
    roller.formula('damage', formatMessage(crit ? p.criticalDamageLabel : p.damageLabel, { weapon: name }), damage, { critical: crit });
    setCritical(null);
  };
  return (
    <>
      <ul className="realm-surface realm-list-rule px-3">
        {attacks.map((attack) => {
          const crit = critical === attack.name;
          const damage = attack.damage && localDice(attack.damage, rolls);
          const effect = hitEffect(attack.text);
          return (
            <li key={attack.name} className="realm-weapon-card realm-cover">
              <div className="flex items-start gap-3">
                <span className="realm-weapon-card__picture">
                  <CreaturePicture image={image} />
                </span>
                <div className="min-w-0 flex-1">
                  <button type="button" className="realm-cover__open" aria-haspopup="dialog" aria-label={formatMessage(dictionary.sheetInfo.details, { name: attack.name })} onClick={() => setDetail(attack)}>
                    <span className="font-serif text-lg leading-tight font-semibold text-heading">{attack.name}</span>
                  </button>
                  <p className="text-2xs text-fg-secondary">{facts(attack)}</p>
                  {effect && <p className="line-clamp-2 text-2xs text-fg-secondary">{effect}</p>}
                </div>
                <InfoMarker className="mt-1" />
              </div>
              <div className="realm-weapon-card__rolls">
                <RollValue term={p.attack} value={signed(attack.toHit)} label={formatMessage(p.rollAttack, { bonus: signed(attack.toHit) })} onRoll={roller && (() => rollAttack(attack))} />
                {damage && <RollValue term={crit ? p.critical : p.damage} value={damage} label={formatMessage(crit ? p.rollCritical : p.rollDamage, { dice: damage })} onRoll={roller && (() => rollDamage(attack))} ready={crit} />}
              </div>
            </li>
          );
        })}
      </ul>
      <DetailDrawer open={detail !== null} title={detail?.name ?? ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && <RulesText text={detail.text} />}
      </DetailDrawer>
    </>
  );
}

function Abilities({ abilities, roller, dictionary }: { abilities: Record<(typeof ABILITIES)[number], { score: number; save: number }>; roller?: Roller; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.companions;
  const p = dictionary.characters.play;
  const [kind, setKind] = useState<'check' | 'save'>('check');
  return (
    <section>
      <h5 className="realm-sheet-title">{t.abilities}</h5>
      <div className="realm-surface @container">
        <div className="realm-ability-row grid grid-cols-3 @md:grid-cols-6">
          {ABILITIES.map((ability) => {
            const { score, save } = abilities[ability];
            const modifier = kind === 'check' ? abilityModifier(score) : save;
            const label = formatMessage(kind === 'check' ? p.checkLabel : p.saveLabel, { ability: dictionary.rules.abilities[ability] });
            const inner = (
              <>
                <span className="text-2xs text-fg-secondary">
                  {dictionary.rules.abilityShort[ability]} <span className="realm-num">{score}</span>
                </span>
                <span className="realm-num text-3xl leading-tight font-semibold">{signed(modifier)}</span>
              </>
            );
            return roller ? (
              <button key={ability} type="button" className="realm-ability realm-rollable" aria-label={formatMessage(p.roll, { label })} onClick={() => roller.d20(kind, label, modifier, ability)}>
                {inner}
              </button>
            ) : (
              <div key={ability} className="realm-ability">
                {inner}
              </div>
            );
          })}
        </div>
      </div>
      <SegmentedControl
        className="mt-2"
        label={t.valuesFor}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'check', label: t.checks },
          { value: 'save', label: t.saves },
        ]}
      />
    </section>
  );
}
