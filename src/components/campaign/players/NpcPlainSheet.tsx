/** An NPC without values, or for members who don't play its sheet: what it carries and its story */
import CharacterSheetTabs, { SHEET_TABS, type SheetTab } from '../../character/sheet/CharacterSheetTabs';
import { NO_VALUES } from '../../../lib/npcs/blockSheet';
import type { NpcSheetProps } from './npcSheet';

const WITHOUT_VALUES: readonly SheetTab[] = SHEET_TABS.filter((tab) => tab !== 'inventory' && tab !== 'persona');
const STORY_ONLY: readonly SheetTab[] = SHEET_TABS.filter((tab) => tab !== 'persona');

/** `carried`: the reader may see what the NPC carries */
export default function NpcPlainSheet({ carried, userId, lang, dictionary, content, labels, inventory, story, persona, portrait, top, head }: NpcSheetProps & { carried: boolean }) {
  return (
    <>
      {top(false)}
      {head({})}
      <CharacterSheetTabs
        sheet={NO_VALUES}
        build={null}
        story={story}
        notes=""
        content={content}
        labels={labels}
        dictionary={dictionary}
        lang={lang}
        userId={userId}
        inventory={inventory}
        portrait={portrait}
        persona={persona}
        hiddenTabs={carried ? WITHOUT_VALUES : STORY_ONLY}
        start="persona"
      />
    </>
  );
}
