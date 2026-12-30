/** An NPC with class levels: the character sheet as it is, its play state in the NPC's `state` section */
import type { InventoryLedgerView } from '../../character/useInventoryLedger';
import { useCampaignSheet } from '../../character/useCampaignSheet';
import InspirationPortrait from '../../play/InspirationPortrait';
import { PlaySession, PlayableSheet, type PlayOpened } from '../../play/PlayableSheet';
import type { PlayStateRebase, PlayStateWriter } from '../../play/usePlayState';
import type { CharacterPlayState } from '../../../lib/play/state';
import type { RulesLabels } from '../../character/labels';
import { formatMessage } from '../../../lib/ui/format';
import '../../../i18n/parts/characters';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { NpcSheetProps } from './npcSheet';

const valuesLine = (build: CharacterBuild, content: RulesContent, labels: RulesLabels, dictionary: TranslationDictionary) =>
  [labels.entry('species', build.species), labels.classes(resolveBuild(build, content).classes.map((cls) => ({ ref: cls.entry.ref, level: cls.level }))), formatMessage(dictionary.characters.card.level, { level: build.level })].filter(Boolean).join(' · ');

export default function NpcBuildSheet({
  opened,
  keyVersion,
  store,
  rebase,
  name,
  userId,
  lang,
  dictionary,
  content,
  labels,
  inventory,
  spellsAfterRest,
  restsForPlayer,
  persona,
  portrait,
  top,
  head,
}: NpcSheetProps & {
  opened: PlayOpened & { sheet: NonNullable<PlayOpened['sheet']> };
  keyVersion: number;
  store: PlayStateWriter;
  rebase: PlayStateRebase<CharacterPlayState>;
  inventory: InventoryLedgerView | null;
  /** The assigned player changes prepared spells only right after a rest */
  spellsAfterRest: boolean;
  /** A DM role rests for the player this rule holds for */
  restsForPlayer: boolean;
}) {
  const { build } = opened.sheet;
  const sheet = useCampaignSheet(build, content, inventory);
  if (!sheet) return null;
  const values = valuesLine(build, content, labels, dictionary);
  return (
    <PlaySession lang={lang} keyVersion={keyVersion} writable store={store} rebase={rebase} heard={opened.state?.handle.revision ?? null} userId={userId} opened={opened} sheet={sheet} sheetRevision={null} content={content} dictionary={dictionary} name={name} dropOwnXp={false}>
      {(session) => (
        <>
          {top(session.play.saving)}
          <PlayableSheet
            session={session}
            opened={opened}
            content={content}
            labels={labels}
            dictionary={dictionary}
            lang={lang}
            userId={userId}
            inventory={inventory}
            portrait={portrait}
            persona={persona}
            spellsAfterRest={spellsAfterRest}
            restsForPlayer={restsForPlayer}
            head={(parts) =>
              head({
                ...parts,
                values,
                frame: (picture) => (
                  <InspirationPortrait active={session.play.state.inspiration} onChange={(inspiration) => session.play.update((now) => ({ ...now, inspiration }))} labels={dictionary.characters.play}>
                    {picture}
                  </InspirationPortrait>
                ),
              })
            }
          />
        </>
      )}
    </PlaySession>
  );
}
