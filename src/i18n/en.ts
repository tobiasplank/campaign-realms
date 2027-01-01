/**
 * English dictionary, the typed source of every user-facing text
 * (`TranslationDictionary`, [I18N-1]). The texts stand in `en/<part>.ts`;
 * browsers load only the parts a page needs (`parts/<part>.ts`).
 */
import { texts as base } from './en/base';
import { texts as settings } from './en/settings';
import { texts as identity } from './en/identity';
import { texts as campaign } from './en/campaign';
import { texts as sheetInfo } from './en/sheetInfo';
import { texts as spellbook } from './en/spellbook';
import { texts as ammunition } from './en/ammunition';
import { texts as askRolls } from './en/askRolls';
import { texts as asks } from './en/asks';
import { texts as aiMark } from './en/aiMark';
import { texts as openChoices } from './en/openChoices';
import { texts as takeover } from './en/takeover';
import { texts as assistant } from './en/assistant';
import { texts as crowns } from './en/crowns';
import { texts as closing } from './en/closing';
import { texts as dashboards } from './en/dashboards';
import { texts as campaignWizard } from './en/campaignWizard';
import { texts as characters } from './en/characters';
import { texts as vocabulary } from './en/vocabulary';
import { texts as arrivals } from './en/arrivals';
import { texts as fightField } from './en/fightField';
import { texts as terms } from './en/terms';
import { texts as characterEdits } from './en/characterEdits';
import { texts as characterWizard } from './en/characterWizard';
import { texts as checkpoints } from './en/checkpoints';
import { texts as sheetSearch } from './en/sheetSearch';
import { texts as sheetSearchWords } from './en/sheetSearchWords';
import { texts as levelUpMoment } from './en/levelUpMoment';
import { texts as rest } from './en/rest';
import { texts as restChoices } from './en/restChoices';
import { texts as swaps } from './en/swaps';
import { texts as rests } from './en/rests';
import { texts as questMarks } from './en/questMarks';
import { texts as wearers } from './en/wearers';
import { texts as handover } from './en/handover';
import { texts as supplies } from './en/supplies';
import { texts as toNpc } from './en/toNpc';
import { texts as advancing } from './en/advancing';
import { texts as items } from './en/items';
import { texts as trades } from './en/trades';
import { texts as content } from './en/content';
import { texts as keyNotice } from './en/keyNotice';
import { texts as onlyKey } from './en/onlyKey';
import { texts as library } from './en/library';
import { texts as players } from './en/players';
import { texts as advancement } from './en/advancement';
import { texts as npcs } from './en/npcs';
import { texts as npcPage } from './en/npcPage';
import { texts as encounters } from './en/encounters';
import { texts as fightStart } from './en/fightStart';
import { texts as chase } from './en/chase';
import { texts as fightLines } from './en/fightLines';
import { texts as complications } from './en/complications';
import { texts as codex } from './en/codex';
import { texts as world } from './en/world';
import { texts as worldEdit } from './en/worldEdit';
import { texts as worldPairs } from './en/worldPairs';
import { texts as maps } from './en/maps';
import { texts as mapDrawing } from './en/mapDrawing';
import { texts as mapRoads } from './en/mapRoads';
import { texts as unnamed } from './en/unnamed';
import { texts as mapFog } from './en/mapFog';
import { texts as mapFigures } from './en/mapFigures';
import { texts as quests } from './en/quests';
import { texts as documents } from './en/documents';
import { texts as presentation } from './en/presentation';
import { texts as shops } from './en/shops';
import { texts as itemRequests } from './en/itemRequests';
import { texts as journal } from './en/journal';
import { texts as planning } from './en/planning';
import { texts as logs } from './en/logs';
import { texts as versions } from './en/versions';
import { texts as admin } from './en/admin';
import { texts as rollCard } from './en/rollCard';
import { texts as valueInfo } from './en/valueInfo';
import { texts as rollStream } from './en/rollStream';
import { texts as server } from './en/server';
import { texts as imageUpload } from './en/imageUpload';
import { texts as wizardDialogs } from './en/wizardDialogs';

export const en = {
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

export type TranslationDictionary = typeof en;
