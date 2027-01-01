/**
 * German dictionary: same keys as en.ts, "du" address and the German SRD
 * 5.2.1 terms ([I18N-2], [I18N-3], [I18N-5]). The texts stand in `de/<part>.ts`.
 */
import type { TranslationDictionary } from './en';
import { texts as base } from './de/base';
import { texts as settings } from './de/settings';
import { texts as identity } from './de/identity';
import { texts as campaign } from './de/campaign';
import { texts as sheetInfo } from './de/sheetInfo';
import { texts as spellbook } from './de/spellbook';
import { texts as ammunition } from './de/ammunition';
import { texts as askRolls } from './de/askRolls';
import { texts as asks } from './de/asks';
import { texts as aiMark } from './de/aiMark';
import { texts as openChoices } from './de/openChoices';
import { texts as takeover } from './de/takeover';
import { texts as assistant } from './de/assistant';
import { texts as crowns } from './de/crowns';
import { texts as closing } from './de/closing';
import { texts as dashboards } from './de/dashboards';
import { texts as campaignWizard } from './de/campaignWizard';
import { texts as characters } from './de/characters';
import { texts as vocabulary } from './de/vocabulary';
import { texts as arrivals } from './de/arrivals';
import { texts as fightField } from './de/fightField';
import { texts as terms } from './de/terms';
import { texts as characterEdits } from './de/characterEdits';
import { texts as characterWizard } from './de/characterWizard';
import { texts as checkpoints } from './de/checkpoints';
import { texts as sheetSearch } from './de/sheetSearch';
import { texts as sheetSearchWords } from './de/sheetSearchWords';
import { texts as levelUpMoment } from './de/levelUpMoment';
import { texts as rest } from './de/rest';
import { texts as restChoices } from './de/restChoices';
import { texts as swaps } from './de/swaps';
import { texts as rests } from './de/rests';
import { texts as questMarks } from './de/questMarks';
import { texts as wearers } from './de/wearers';
import { texts as handover } from './de/handover';
import { texts as supplies } from './de/supplies';
import { texts as toNpc } from './de/toNpc';
import { texts as advancing } from './de/advancing';
import { texts as items } from './de/items';
import { texts as trades } from './de/trades';
import { texts as content } from './de/content';
import { texts as keyNotice } from './de/keyNotice';
import { texts as onlyKey } from './de/onlyKey';
import { texts as library } from './de/library';
import { texts as players } from './de/players';
import { texts as advancement } from './de/advancement';
import { texts as npcs } from './de/npcs';
import { texts as npcPage } from './de/npcPage';
import { texts as encounters } from './de/encounters';
import { texts as fightStart } from './de/fightStart';
import { texts as chase } from './de/chase';
import { texts as fightLines } from './de/fightLines';
import { texts as complications } from './de/complications';
import { texts as codex } from './de/codex';
import { texts as world } from './de/world';
import { texts as worldEdit } from './de/worldEdit';
import { texts as worldPairs } from './de/worldPairs';
import { texts as maps } from './de/maps';
import { texts as mapDrawing } from './de/mapDrawing';
import { texts as mapRoads } from './de/mapRoads';
import { texts as unnamed } from './de/unnamed';
import { texts as mapFog } from './de/mapFog';
import { texts as mapFigures } from './de/mapFigures';
import { texts as quests } from './de/quests';
import { texts as documents } from './de/documents';
import { texts as presentation } from './de/presentation';
import { texts as shops } from './de/shops';
import { texts as itemRequests } from './de/itemRequests';
import { texts as journal } from './de/journal';
import { texts as planning } from './de/planning';
import { texts as logs } from './de/logs';
import { texts as versions } from './de/versions';
import { texts as admin } from './de/admin';
import { texts as rollCard } from './de/rollCard';
import { texts as valueInfo } from './de/valueInfo';
import { texts as rollStream } from './de/rollStream';
import { texts as server } from './de/server';
import { texts as imageUpload } from './de/imageUpload';
import { texts as wizardDialogs } from './de/wizardDialogs';

export const de: TranslationDictionary = {
  ...base,
  ...settings,
  ...identity,
  ...campaign,
  ...ammunition,
  ...spellbook,
  ...sheetInfo,
  ...askRolls,
  ...asks,
  ...aiMark,
  ...openChoices,
  ...takeover,
  ...assistant,
  ...crowns,
  ...closing,
  ...dashboards,
  ...campaignWizard,
  ...characters,
  ...vocabulary,
  ...arrivals,
  ...fightField,
  ...terms,
  ...characterEdits,
  ...characterWizard,
  ...checkpoints,
  ...sheetSearch,
  ...sheetSearchWords,
  ...levelUpMoment,
  ...rest,
  ...restChoices,
  ...swaps,
  ...rests,
  ...questMarks,
  ...wearers,
  ...handover,
  ...supplies,
  ...toNpc,
  ...advancing,
  ...items,
  ...trades,
  ...content,
  ...keyNotice,
  ...onlyKey,
  ...library,
  ...players,
  ...advancement,
  ...npcs,
  ...npcPage,
  ...encounters,
  ...fightStart,
  ...chase,
  ...fightLines,
  ...complications,
  ...codex,
  ...world,
  ...worldEdit,
  ...worldPairs,
  ...maps,
  ...mapDrawing,
  ...mapRoads,
  ...mapFog,
  ...mapFigures,
  ...unnamed,
  ...quests,
  ...documents,
  ...presentation,
  ...shops,
  ...itemRequests,
  ...journal,
  ...planning,
  ...logs,
  ...versions,
  ...admin,
  ...rollCard,
  ...valueInfo,
  ...rollStream,
  ...server,
  ...imageUpload,
  ...wizardDialogs,
};
