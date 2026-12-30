/**
 * "Actions" tab: weapons, actions of features and extra damage; beside them
 * limited uses with hit dice (dots; the "i" opens the rules of the feature or
 * spell) and the standard actions of SRD 5.2.1 every character can take, from
 * A to Z like the skills, with their rules summary in the detail drawer.
 */
import { useCallback, useState, type CSSProperties } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import { formatMessage } from '../../../lib/ui/format';
import { InfoMarker } from './InfoDot';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import '../../../i18n/parts/sheetInfo';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { setEquipped, spentUses, type CharacterPlayState, type PlayLimits, type PlayResource } from '../../../lib/play/state';
import { assumedEquipped, wornFromLines } from '../../../lib/play/equipment';
import { ClassResources, rechargeLabel } from '../../play/playParts';
import { localDice } from '../../../lib/play/dice';
import type { Roller } from '../../play/useRoller';
import type { InventoryLedgerView } from '../useInventoryLedger';
import WeaponCards from './WeaponCards';
import { featureDescription, type RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import TraitActions from './TraitActions';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import { sneakOf } from '../../../lib/play/sneakAttack';
import { STANDARD_ACTIONS, type StandardAction } from '../../../lib/play/standardActions';
import { compareLabels } from '../../../lib/ui/collate';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

interface ActionsTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  /** Play state for class uses (complete characters only) */
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: CharacterPlayState) => void };
  /** False in an encounter's turn view (G2, S2): the encounter's panel attacks and takes the standard actions there, the rest of the tab stays the sheet's */
  attacks?: boolean;
  /** The campaign's inventory: shots take their ammunition from it */
  inventory?: InventoryLedgerView | null;
}

const heading = 'realm-sheet-title';

export default function ActionsTab({ sheet, content, labels, dictionary, roller, play, attacks = true, inventory }: ActionsTabProps) {
  const t = dictionary.characters.sheet;
  const info = dictionary.sheetInfo;
  const [detail, setDetail] = useState<{ kind: 'action'; action: StandardAction } | { kind: 'use'; use: PlayResource } | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const visible = useSearchFilter();
  const shows = useSearchModule();
  // A to Z in the reader's language; columns read top to bottom like the skills
  const actions = STANDARD_ACTIONS.filter((action) => visible(searchId.action(action))).sort((a, b) => compareLabels(t.actions[a].name, t.actions[b].name));
  // Rules of a use: the spell of a free cast, otherwise the class feature the counter belongs to
  const resourceText = (use: PlayResource): string => {
    const cast = sheet.freeCasts?.find((entry) => entry.key === use.key);
    if (cast) return labels.text(content.get('spell', cast.spell)?.description);
    const name = labels.text(use.name);
    // Uses of a feature's own grant (`grant:<entry>.<key>`), some split in two (`natural-recovery-cast`)
    const own = use.key.startsWith('grant:') ? use.key.slice(use.key.lastIndexOf('.') + 1) : use.key;
    const feature = sheet.features.find((entry) => entry.key === own) ?? sheet.features.find((entry) => own.startsWith(`${entry.key}-`)) ?? sheet.features.find((entry) => `${entry.key}s` === use.key) ?? sheet.features.find((entry) => labels.text(content.get(entry.source, entry.ref)?.name) === name);
    return feature ? featureDescription(feature, content, labels) : '';
  };
  // Sneak Attack takes the weapon's damage type, so no grant holds it
  const sneak = sneakOf(sheet, content);
  const extraDamage = [
    ...(sneak ? [{ name: labels.text(sneak.name), dice: sneak.dice, type: t.weaponDamage, when: t.sneakWhen, once: true }] : []),
    ...(sheet.traits?.extraDamage ?? []).map((damage) => ({ name: labels.text(damage.name), dice: damage.dice, type: dictionary.vocabulary.damageTypes[damage.damageType], when: damage.when ? labels.text(damage.when) : null, once: damage.oncePerTurn === true })),
  ];
  return (
    <>
    <div className="realm-sheet-columns">
      <div className="realm-sheet-column empty:hidden">
      {attacks && shows('attacks') && <WeaponCards
          sheet={sheet}
          content={content}
          labels={labels}
          dictionary={dictionary}
          roller={roller}
          heading={heading}
          ledger={inventory}
          wield={play ? { equipped: play.state.equipped ? wornFromLines(play.state.equipped, sheet.carried ?? sheet.equipment.items, (sheet.itemConditions?.stages.length ?? 0) > 0) : assumedEquipped(sheet), onChange: (equipped) => play.onChange(setEquipped(play.state, equipped)) } : undefined}
        />}

      {attacks && shows('attacks') && <TraitActions actions={sheet.traits?.actions ?? []} limits={play?.limits} state={play?.state} dictionary={dictionary} labels={labels} roller={roller} heading={heading} onChange={play?.onChange} />}

      {extraDamage.length > 0 && shows('attacks') && (
        <section>
          <h3 className={heading}>{t.extraDamage}</h3>
          <ul className="realm-surface realm-list-rule px-4">
            {extraDamage.map(({ name, dice, type, when, once }, index) => {
              return (
                <li key={`${name}.${index}`} className="flex flex-wrap items-center gap-3 py-2">
                  <div className="min-w-48 flex-1">
                    <p className="text-sm text-fg">{name}</p>
                    <p className="text-xs text-fg-secondary">{formatMessage(t.extraDamageDice, { dice: localDice(dice, dictionary.characters.rolls), type })}</p>
                    {when && <p className="text-2xs text-fg-muted">{when}</p>}
                    {once && <p className="text-2xs text-fg-muted">{t.extraDamageOnce}</p>}
                  </div>
                  {roller && (
                    <Button type="button" size="sm" variant="secondary" icon="dices" onClick={() => roller.formula('damage', formatMessage(dictionary.characters.play.damageLabel, { weapon: name }), dice)}>
                      {t.extraDamageRoll}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      </div>

      <div className="realm-sheet-column">
      {play && (play.limits.uses.length > 0 || play.limits.hitDice.length > 0) && shows('uses') && (
        <section>
          <h3 className={heading}>{t.uses}</h3>
          <ClassResources
            hitDice
            state={play.state}
            limits={play.limits}
            onChange={play.onChange}
            dictionary={dictionary}
            labels={labels}
            visible={(key) => visible(searchId.use(key))}
            note={(key) => <SearchAlias id={searchId.use(key)} />}
            onDetails={(use) => setDetail({ kind: 'use', use })}
          />
        </section>
      )}

      {attacks && actions.length > 0 && (
      <section>
        <h3 className={heading}>{t.standardActions}</h3>
        <p className="text-2xs text-fg-muted mb-2">{t.standardActionsHint}</p>
        <ul className="realm-surface realm-sheet-values realm-sheet-values--rows" style={{ '--rows': Math.ceil(actions.length / 2) } as CSSProperties}>
          {actions.map((action, index) => (
            <li key={action} data-end={index === actions.length - 1 || index === Math.ceil(actions.length / 2) - 1 || undefined}>
              {/* The whole row opens the details: the marker lights up on hover of the row */}
              <button type="button" className="realm-sheet-value realm-action-row" aria-haspopup="dialog" onClick={() => setDetail({ kind: 'action', action })}>
                <InfoMarker className="realm-info-dot--inline" />
                <span className="min-w-0 flex-1 hyphens-auto">
                  {t.actions[action].name}
                  <SearchAlias id={searchId.action(action)} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      )}

      </div>
    </div>

      <DetailDrawer
        open={detail !== null}
        title={detail ? (detail.kind === 'action' ? t.actions[detail.action].name : labels.text(detail.use.name) || detail.use.key) : ''}
        onClose={close}
        closeLabel={dictionary.ui.close}
      >
        {detail?.kind === 'action' && <p className="text-sm text-fg-secondary">{t.actions[detail.action].summary}</p>}
        {detail?.kind === 'use' && play && (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              <dt className="text-fg-muted">{info.use.left}</dt>
              <dd className="font-mono font-semibold text-fg">{formatMessage(info.use.leftValue, { left: Math.max(0, detail.use.max - spentUses(play.state, detail.use.key)), max: detail.use.max })}</dd>
              <dt className="text-fg-muted">{info.use.recharge}</dt>
              <dd className="text-fg">{rechargeLabel(detail.use.recharge, dictionary.characters.play)}</dd>
            </dl>
            {resourceText(detail.use) ? <RulesText text={resourceText(detail.use)} /> : <p className="text-xs text-fg-muted">{info.use.noText}</p>}
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
