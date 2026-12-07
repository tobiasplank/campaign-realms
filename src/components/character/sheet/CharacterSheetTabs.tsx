/**
 * Character sheet of the character page, split into tabs: rolls, actions,
 * spellbook (spellcasters only), inventory, features and persona. The
 * active tab lives in the URL hash (`#actions`), so reloading and going
 * back keep it. Core values and hit points sit above the tabs
 * (PlayPanel with CoreStats).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Tabs, { tabPanelProps, type TabItem } from '../../base/Tabs';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import type { CharacterPlayState, PlayLimits } from '../../../lib/play/state';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
import AbilitiesTab from './AbilitiesTab';
import ActionsTab from './ActionsTab';
import FeaturesTab from './FeaturesTab';
import InventoryTab from './InventoryTab';
import PersonaTab from './PersonaTab';
import SpellbookTab from './SpellbookTab';

export const SHEET_TABS = ['abilities', 'actions', 'spells', 'inventory', 'features', 'persona'] as const;
export type SheetTab = (typeof SHEET_TABS)[number];

const TAB_ICONS = {
  abilities: 'dices',
  actions: 'swords',
  spells: 'book-open',
  inventory: 'backpack',
  features: 'scroll-text',
  persona: 'user',
} as const satisfies Record<SheetTab, TabItem<SheetTab>['icon']>;

const ID_PREFIX = 'sheet';
/** Tabs with d20 rolls, where the advantage switch shows */
const ROLL_TABS: ReadonlySet<SheetTab> = new Set(['abilities', 'actions', 'spells']);

function tabFromHash(available: readonly SheetTab[]): SheetTab | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash.slice(1);
  return (available as readonly string[]).includes(hash) ? (hash as SheetTab) : null;
}

interface CharacterSheetTabsProps {
  sheet: CharacterSheet;
  build: CharacterBuild | null;
  story: CharacterStorySection | null;
  notes: string;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  roller?: Roller;
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: CharacterPlayState) => void };
  /** Shown above the content of tabs with rolls (advantage switch) */
  toolbar?: ReactNode;
}

export default function CharacterSheetTabs(props: CharacterSheetTabsProps) {
  const { sheet, build, story, notes, content, labels, dictionary, lang, userId, roller, play, toolbar } = props;
  const t = dictionary.characters.sheet;
  const available = useMemo(
    () => SHEET_TABS.filter((tab) => tab !== 'spells' || sheet.spellcastingClasses.length > 0),
    [sheet.spellcastingClasses.length],
  );
  const [active, setActive] = useState<SheetTab>('abilities');

  // Follow the hash on load and on back and forward
  useEffect(() => {
    const sync = () => setActive(tabFromHash(available) ?? 'abilities');
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [available]);

  const select = (tab: SheetTab) => {
    setActive(tab);
    // replaceState keeps the history short and doesn't scroll to an element
    window.history.replaceState(window.history.state, '', tab === 'abilities' ? window.location.pathname + window.location.search : `#${tab}`);
  };

  const tabs = available.map((tab): TabItem<SheetTab> => ({ id: tab, label: t.tabs[tab], icon: TAB_ICONS[tab] }));
  const panel = (tab: SheetTab, children: ReactNode) => (
    <div key={tab} {...tabPanelProps(ID_PREFIX, tab, active === tab)} className="pt-5 focus-visible:outline-none">
      {active === tab && children}
    </div>
  );

  return (
    <section className="rounded-xl border border-line bg-surface">
      <div className="px-3 border-b border-line-subtle">
        <Tabs tabs={tabs} value={active} onChange={select} label={t.tabsLabel} compact idPrefix={ID_PREFIX} />
      </div>
      <div className="px-5 pb-5">
        {toolbar && ROLL_TABS.has(active) && <div className="pt-4">{toolbar}</div>}
        {panel('abilities', <AbilitiesTab sheet={sheet} labels={labels} dictionary={dictionary} lang={lang} userId={userId} roller={roller} />)}
        {panel('actions', <ActionsTab sheet={sheet} content={content} labels={labels} dictionary={dictionary} roller={roller} play={play} />)}
        {available.includes('spells') && panel('spells', <SpellbookTab sheet={sheet} content={content} labels={labels} dictionary={dictionary} roller={roller} play={play} />)}
        {panel('inventory', <InventoryTab sheet={sheet} content={content} labels={labels} dictionary={dictionary} />)}
        {panel('features', <FeaturesTab sheet={sheet} content={content} labels={labels} dictionary={dictionary} />)}
        {panel('persona', <PersonaTab build={build} story={story} notes={notes} labels={labels} dictionary={dictionary} />)}
      </div>
    </section>
  );
}
