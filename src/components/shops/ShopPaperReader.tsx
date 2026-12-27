/**
 * A paper without a seal, read in the shop before anybody buys it (plan
 * 20261221_plan_next_stage/07): the same open paper as under "Documents",
 * with nothing to do on it but reading. Loaded with the first one opened.
 */
import { useMemo } from 'react';
import { SheetLinkProvider } from '../character/SheetLink';
import DocumentReader from '../documents/DocumentReader';
import { MentionProvider, useMentionDirectory } from '../mentions/mentions';
import { keepPicture } from '../quests/QuestPaper';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { ShelfReading } from '../../lib/shops/shelfCopies';
import type { WorldGraph } from '../../lib/world';
import styles from '../../styles/documents.late.css?url';

export { styles };

interface ShopPaperReaderProps {
  reading: ShelfReading;
  onClose: () => void;
  lang: string;
  dictionary: TranslationDictionary;
  isDm: boolean;
  campaignId: string;
  campaignPublicId: string;
  keys: CampaignKeys;
  identity: Identity;
  records: CampaignCharacterRecord[];
  ownCharacterIds: readonly string[];
  graph: WorldGraph | null;
  codexHref: string | null;
  questsHref: string | null;
  characterNames: ReadonlyMap<string, string>;
}

const NAMES = { parties: new Map<string, string>(), characters: new Map<string, string>() };

export default function ShopPaperReader({ reading, onClose, lang, dictionary, isDm, campaignId, campaignPublicId, keys, identity, records, ownCharacterIds, graph, codexHref, questsHref, characterNames }: ShopPaperReaderProps) {
  const mentions = useMentionDirectory({ campaignId, keys, identity, lang, dictionary, records, graph, quests: questsHref !== null, codexHref, questsHref, characterNames });
  const document = useMemo(() => {
    const { id, outside, inside, picture } = reading;
    const image = picture ? { ...keepPicture(id, picture.url), ink: picture.ink } : undefined;
    return { id, payload: outside, seal: null, secret: null, inside: { state: 'open' as const, row: { payload: { ...inside, ...(image ? { image } : {}) } }, fragments: [] } };
  }, [reading]);
  return (
    <SheetLinkProvider records={records} userId={identity.userId} campaignPublicId={campaignPublicId} dictionary={dictionary}>
      <MentionProvider value={mentions}>
        <DocumentReader document={document} dictionary={dictionary} isDm={isDm} ownCharacterIds={ownCharacterIds} names={NAMES} personName={() => ''} busy={false} onBreak={() => undefined} onClose={onClose} menu={[]} />
      </MentionProvider>
    </SheetLinkProvider>
  );
}
