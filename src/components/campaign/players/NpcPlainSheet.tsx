/** An NPC without values, or for members who don't play its sheet: what it carries and its story */
import SheetLayout from '../../character/SheetLayout';
import CharacterSheetTabs from '../../character/sheet/CharacterSheetTabs';
import { SHEET_PARTS, type SheetPart } from '../../../lib/characters/sheetTabs';
import { NO_VALUES } from '../../../lib/npcs/blockSheet';
import type { NpcSheetProps } from './npcSheet';

const WITHOUT_VALUES: readonly SheetPart[] = SHEET_PARTS.filter((part) => part !== 'inventory' && part !== 'persona');
const STORY_ONLY: readonly SheetPart[] = SHEET_PARTS.filter((part) => part !== 'persona');

/** `carried`: the reader may see what the NPC carries */
export default function NpcPlainSheet({ name, carried, userId, lang, dictionary, content, labels, inventory, story, persona, portrait, top, head }: NpcSheetProps & { carried: boolean }) {
  return (
    <>
      {top(false)}
      <SheetLayout whole head={head({})}>
      <CharacterSheetTabs
        brief={{ name }}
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
        hiddenParts={carried ? WITHOUT_VALUES : STORY_ONLY}
        start="persona"
      />
      </SheetLayout>
    </>
  );
}
