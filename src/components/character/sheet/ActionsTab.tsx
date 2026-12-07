/**
 * "Actions" tab: weapon attacks, limited class uses (pips) and the standard
 * actions of SRD 5.2.1 every character can take, with their rules summary
 * in the detail drawer.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import type { CharacterPlayState, PlayLimits } from '../../../lib/play/state';
import { ClassResources } from '../../play/PlayPanel';
import type { Roller } from '../../play/useRoller';
import { AttacksSection } from '../CharacterSheetView';
import type { RulesLabels } from '../labels';

/** Standard actions of SRD 5.2.1 (Rules Glossary, "Actions") in the order of the table */
export const STANDARD_ACTIONS = ['attack', 'dash', 'disengage', 'dodge', 'help', 'hide', 'influence', 'magic', 'ready', 'search', 'study', 'utilize'] as const;
export type StandardAction = (typeof STANDARD_ACTIONS)[number];

interface ActionsTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  /** Play state for class uses (complete characters only) */
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: CharacterPlayState) => void };
}

const heading = 'font-serif font-bold text-heading mb-2';

export default function ActionsTab({ sheet, content, labels, dictionary, roller, play }: ActionsTabProps) {
  const t = dictionary.characters.sheet;
  const [detail, setDetail] = useState<StandardAction | null>(null);
  const close = useCallback(() => setDetail(null), []);
  return (
    <div className="space-y-6">
      <AttacksSection sheet={sheet} content={content} labels={labels} dictionary={dictionary} roller={roller} heading={heading} />

      {play && play.limits.uses.length > 0 && (
        <section>
          <h3 className={heading}>{t.uses}</h3>
          <ClassResources state={play.state} limits={play.limits} onChange={play.onChange} dictionary={dictionary} labels={labels} />
        </section>
      )}

      <section>
        <h3 className="font-serif font-bold text-heading">{t.standardActions}</h3>
        <p className="text-2xs text-fg-muted mb-2">{t.standardActionsHint}</p>
        <ul className="grid gap-x-6 sm:grid-cols-2 divide-y divide-line-subtle sm:divide-y-0 text-xs">
          {STANDARD_ACTIONS.map((action) => (
            <li key={action} className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-fg font-semibold">{t.actions[action].name}</span>
              <button type="button" className="realm-details-link" aria-haspopup="dialog" onClick={() => setDetail(action)}>
                <Icon name="info" />
                {dictionary.ui.details}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <DetailDrawer open={detail !== null} title={detail ? t.actions[detail].name : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && <p className="text-sm text-fg-secondary">{t.actions[detail].summary}</p>}
      </DetailDrawer>
    </div>
  );
}
