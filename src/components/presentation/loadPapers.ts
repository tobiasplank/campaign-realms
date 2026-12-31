/**
 * DM roles: the quests and documents that can be presented (plan 07b), each
 * as everyone would see it (src/lib/presentation/sheet.ts), with what the
 * list and the question before showing need. Loaded late, once the list opens
 * or the queue holds something that is no picture.
 */
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/campaign';
import '../../i18n/parts/documents';
import '../../i18n/parts/items';
import '../../i18n/parts/presentation';
import '../../i18n/parts/quests';
import { characterNames } from '../../lib/campaign/characterCards';
import { loadCurrencyBook } from '../../lib/campaign/currencyStore';
import { defaultCurrencyBook } from '../../lib/campaign/currency';
import type { PaperLook } from '../../lib/campaign/paperLook';
import { fetchCampaignRecords } from '../../lib/characters/client';
import { isWhole, loadDocuments } from '../../lib/documents';
import type { PaperSource } from '../../lib/presentation/paper';
import { documentIsOpen, documentSheet, namesForAll, questIsOpen, questSheet, type KnownNames, type Sheet } from '../../lib/presentation/sheet';
import type { Opened } from '../../lib/presentation/store';
import { npcNamesForAll } from '../../lib/npcs/client';
import { loadQuestBook } from '../../lib/quests';
import { categoryOfOne, MAIN_CATEGORY, questPaperOf, SIDE_CATEGORY, type QuestReward } from '../../lib/quests/quest';
import { fetchSrdNames } from '../../lib/srd/client';
import { localize } from '../../lib/srd/content';
import { compareLabels } from '../../lib/ui/collate';
import { counted } from '../../lib/ui/counted';
import { formatMessage } from '../../lib/ui/format';
import { loadWorldNodes } from '../../lib/world';
import { formatPurse } from '../campaign/currency/labels';

export interface PresentPaper {
  id: string;
  source: PaperSource;
  /** For the DM; a sealed document is named here, never on the table */
  title: string;
  detail: string;
  sheet: Sheet;
  look: PaperLook;
  /** Every member can read it where it belongs anyway */
  open: boolean;
  /** What the search looks through, in small letters */
  words: string;
}

export interface PaperAreas {
  quests: boolean;
  documents: boolean;
}

/** Names of the SRD; without them such a mention is unknown for once */
const srdNames = async (lang: Locale): Promise<Map<string, string>> => {
  try {
    return new Map((await fetchSrdNames()).map((entry) => [`srd:${entry.kind}:${entry.slug}`, localize(entry.name, lang, ['en'])]));
  } catch (err) {
    console.error('[presentation] Loading the names of the SRD failed:', err instanceof Error ? err.name : 'unknown');
    return new Map();
  }
};

/** NPCs that were revealed to everyone; without them each is unknown for once */
const knownNpcs = async (...of: Parameters<typeof npcNamesForAll>): Promise<Map<string, string>> => {
  try {
    return await npcNamesForAll(...of);
  } catch (err) {
    console.error('[presentation] Loading the names of NPCs failed:', err instanceof Error ? err.name : 'unknown');
    return new Map();
  }
};

export async function loadPapers({ campaignId, keys, identity }: Opened, areas: PaperAreas, lang: Locale): Promise<PresentPaper[]> {
  const dictionary = getTranslations(lang);
  const { quests: q, documents: d, presentation: t } = dictionary;
  const [book, documents, nodes, characters, npcs, srd, currencies] = await Promise.all([
    loadQuestBook(campaignId, keys, identity),
    areas.documents ? loadDocuments(campaignId, keys, identity) : [],
    loadWorldNodes(campaignId, keys, identity),
    fetchCampaignRecords(campaignId).then((records) => characterNames(campaignId, records, identity)),
    knownNpcs(campaignId, keys, identity),
    srdNames(lang),
    loadCurrencyBook(campaignId, keys, identity),
  ]);
  const names: KnownNames = { ...namesForAll(nodes, areas.quests ? book.quests : []), characters: new Map([...npcs, ...characters]), srd, unknown: dictionary.mentions.unknown };

  const categoryName = (id: string) => book.settings.categories.find((category) => category.id === id)?.name || (id === SIDE_CATEGORY ? q.categories.side : q.categories.main);
  const rewardWords = (reward: QuestReward): string => {
    const known = reward.items.filter(({ ref }) => srd.has(ref));
    const others = reward.items.length - known.length;
    const line = [
      ...(reward.xp > 0 ? [formatMessage(q.rewardXp, { xp: reward.xp.toLocaleString(lang) })] : []),
      ...(Object.keys(reward.coins).length > 0 ? [formatPurse(reward.coins, currencies.unreadable ? defaultCurrencyBook() : currencies.book, dictionary.currencies, lang)] : []),
      ...known.map(({ ref, quantity }) => `${quantity > 1 ? `${quantity} × ` : ''}${srd.get(ref)}`),
      // An item of the campaign may be known to DM roles only
      ...(others > 0 ? [counted(t.paper.moreItems, others, lang)] : []),
    ].join(', ');
    return [reward.share === 'each' && line ? formatMessage(q.rewardEach, { reward: line }) : line, reward.text].filter(Boolean).join('\n');
  };

  const papers: PresentPaper[] = [];
  for (const quest of areas.quests ? book.quests : []) {
    const { payload } = quest;
    const category = categoryOfOne(categoryName(payload.category ?? MAIN_CATEGORY), q);
    const open = questIsOpen(quest);
    papers.push({
      id: quest.id,
      source: 'quest',
      title: payload.title,
      detail: [category, open ? q.statuses[payload.status] : t.present.notOpen].join(' · '),
      sheet: questSheet(quest, names, { category, reward: rewardWords(payload.reward) }),
      look: { kind: questPaperOf(payload), cover: '' },
      open,
      words: `${payload.title} ${payload.summary} ${category}`.toLowerCase(),
    });
  }
  for (const document of documents) {
    const sheet = documentSheet(document, names);
    // Templates are patterns for other documents
    if (!sheet || document.secret?.payload.template) continue;
    const { kind, cover, seal } = document.payload;
    const sealed = isWhole(document.seal);
    const title = document.inside.state === 'open' ? document.inside.row.payload.title : cover || d.kinds[kind];
    const open = documentIsOpen(document);
    papers.push({
      id: document.id,
      source: 'document',
      title,
      detail: [d.kinds[kind], ...(sealed ? [t.present.sealed] : []), ...(open ? [] : [t.present.notOpen])].join(' · '),
      sheet,
      look: { kind, cover, ...(seal ? { seal } : {}), ...(sealed ? { sealed } : {}) },
      open,
      words: `${title} ${cover} ${d.kinds[kind]} ${document.secret?.payload.folder ?? ''}`.toLowerCase(),
    });
  }
  return papers.sort((a, b) => compareLabels(a.title, b.title, lang));
}
