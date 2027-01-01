/**
 * Every format members have stored encrypted (plan
 * 20261221_plan_next_stage/01_versioning.md, section 7, phase 5): which part
 * owns it, the version its writer stamps, the versions its parser reads, when
 * it last changed and which fields a stored value may lack. The server can't
 * migrate ciphertext, so what was stored once stays readable `[CODE-5]`.
 *
 * Changing a format: add the field as optional, name it here (a missing name
 * fails `pnpm check`), set `changed` to your change entry and add an example
 * with the field to `__tests__/fixtures/<format>.json`. Examples are never
 * changed or removed: they stand for what members have stored. The tests read
 * all of them with today's parsers. A new content kind, character section or
 * event type without an entry fails `pnpm check` as well.
 *
 * `release_note` is the one format here that is stored in plaintext: admins
 * write it, and a note its parser refuses would vanish for members.
 *
 * Only types are imported, like in parts.ts.
 */
import type { CampaignContentKind } from '../../types/database.types';
import type { AdvancementLedger, AdvancementRequest, LedgerEntry } from '../campaign/advancements';
import type { ChatPayload } from '../campaign/chat';
import type { Coin, CurrencyBook } from '../campaign/currency';
import type { ChangeKind, InventoryChange, ItemChange } from '../campaign/inventory';
import type { LogDetails } from '../campaign/logs';
import type { PartyPayload, PartyPicture } from '../campaign/party';
import type { CastRepair, RollMessage, RollOccasion } from '../campaign/rollStream';
import type { PaperLook } from '../campaign/paperLook';
import type { CharacterOptionRule, EntryKind, EntryPayload, NotePayload, RulesetManifest } from '../campaignContent/payload';
import type { CalendarMonth, CalendarPayload, LongRestEnd } from '../calendar/index';
import type { CatalogIndex } from '../catalog/model';
import type { CharacterEdit, EditedBuild } from '../characters/edits';
import type { CharacterSectionName } from '../crypto/characterSections';
import type { AesEncryptedPayload, HybridPrivateKeys } from '../crypto/types';
import type { UsedPasswords } from '../crypto/usedPasswords';
import type { DocumentPayload, DocumentSecretPayload, DocumentTextPayload } from '../documents/document';
import type { DocumentPlacePayload } from '../documents/place';
import type { Complication, PastEntry } from '../encounters/complicationEvents';
import type { RoundRules } from '../encounters/pursuitRules';
import type { AttackOption, DmEvent, JoinedCombatant, ReservedCombatant, PublicEvent, ResourceEntry, PlaceEntry, RewardGroup, RunEntry, RunnerEntry, SightEntry, StatsEntry } from '../encounters/events';
import type { EncounterLoot, EncounterPayload, LootLine, PreparedParticipant, Slide } from '../encounters/prepared';
import type { ChaseValues, PursuitSettings } from '../encounters/pursuit';
import type { Faction, PreparedFaction } from '../encounters/factions';
import type { EncounterNotePayload } from '../encounters/note';
import type { EncounterReport, ReportFighter, ReportLine } from '../encounters/report';
import type { HandedOver } from '../encounters/handedEffects';
import type { ChaseEnd, OwnEffect } from '../encounters/stateTypes';
import type { ConditionSettings, ConditionStage, RepairRules } from '../items/conditions';
import type { LeftText, PreparedText, TextItemNotes } from '../items/textNotes';
import type { RepairAnswerBody, RepairOfferBody } from '../items/repairOffers';
import type { DrawingHead } from '../maps/drawing/head';
import type { DrawingEntry } from '../maps/drawing/merge';
import type { Corner } from '../maps/drawing/outline';
import type { DrawingPart, RoomOpening } from '../maps/drawing/parts';
import type { RoadTrace } from '../maps/drawing/traces';
import type { PiecePayload } from '../maps/drawing/pieces';
import type { FogPayload } from '../maps/fog/state';
import type { Figure, SeenFigure } from '../maps/figures/figure';
import type { BoardHead } from '../maps/figures/head';
import type { MapViewPayload, ViewFile, ViewHead } from '../maps/fog/view';
import type { StampedSettings } from '../maps/drawing/settings';
import type { NpcBase, NpcSecretPayload } from '../npcs/secret';
import type { RoadLine, RoadsPart } from '../maps/network/roads';
import type { TravelMeans } from '../maps/travel/means';
import type { MapFog, MapGridSettings, MapLink, MapPayload, MapPlace, MapSecretPayload } from '../maps/map';
import type { CockpitNotesPayload, JournalCommentPayload, JournalEntryPayload, JournalPrivatePayload } from '../journal/entry';
import type { NpcStatBlockPlay, NpcStatBlockSheet } from '../npcs/statBlock';
import type { PlanEntryPayload, PlanFolderPayload } from '../planning/entry';
import type { CompanionPlay } from '../play/companions';
import type { WornItem } from '../play/equipment';
import type { OwnChange } from '../play/encounterTrack';
import type { Pack } from '../play/packs';
import type { PlayRequestBody, RollAsk } from '../play/requests';
import type { CharacterPlayState, EncounterMarker, GroupRest, RestWindow } from '../play/state';
import type { RestGains } from '../rests/gains';
import type { RestPlan } from '../rests/plan';
import type { ScenePicturePayload, StagePiece } from '../presentation/piece';
import type { Album, AlbumsPayload } from '../presentation/albums';
import type { Allowance, SheetAllowance } from '../characters/allowances';
import type { PaperPiece, PaperWriting } from '../presentation/paper';
import type { MapPiece } from '../presentation/mapPiece';
import type { StagePayload, StageQueuePayload } from '../presentation/stage';
import type { QuestBoardPayload } from '../quests/board';
import type { BoardPlacePayload } from '../quests/boardPlace';
import type { QuestItem } from '../quests/questItems';
import type { QuestObjective, QuestPayload, QuestReward, QuestSecretPayload, QuestSettingsPayload, QuestVeilPayload } from '../quests/quest';
import type { CharacterCardSection, CharacterSheetSection, CharacterStorySection, PortraitRef } from '../rules/srd521/parse';
import type { RestBase } from '../rules/srd521/parse';
import type { BuildChange, DmProposal, PlayerAnswers, ProposalItem } from '../rules/srd521/proposals';
import type { CharacterBuild } from '../rules/srd521/types';
import type { NoteContent } from '../releases/notes';
import type { ShopOrder } from '../shops/order';
import type { ShelfCopyPicture, ShelfCopyText } from '../shops/shelfCopy';
import type { RepairRecord, ShopEvent, ShopPayload, ShopSecretPayload, StockLine, TradeLine } from '../shops/shop';
import type { CommonerData, ContentDataByKind, ItemUse, ItemWearers, MonsterEntry, NpcBlockEntry } from '../srd/schema';
import type { TextFragmentPayload } from '../textFragments/fragment';
import type { WikiCommentPayload } from '../wiki/comments';
import type { WikiLinks, WikiOriginRef, WikiPayload } from '../wiki/entry';
import type { WikiFragmentPayload } from '../wiki/secrets';
import type { HiddenWhereaboutsPayload, WhereaboutsPayload } from '../world/whereabouts';
import type { WorldLinksPayload } from '../world/links';
import type { WorldNotes, WorldNotesPayload } from '../world/notes';
import type { WorldOpenedPayload } from '../world/opened';
import type { Membership, WorldTiesPayload } from '../world/ties';
import type { WorldNodePayload } from '../world/node';
import type { WorldSecretPayload } from '../world/secret';
import type { PartId } from './parts';

/** Keys a value of the type may lack; a union counts every member's */
type OptionalKeys<T> = T extends unknown ? { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T] & string : never;
/** The same below a path: `[]` stands for each entry of a list, `*` for each value of a map */
type Inside<Path extends string, T> = `${Path}.${OptionalKeys<T>}`;
/** Optional keys of every event type, as `<type>.<key>` */
type OfEvents<E extends { t: string }> = E extends unknown ? `${E['t']}.${OptionalKeys<E>}` : never;

type SchemaKind<K extends EntryKind> = K extends 'creature' ? 'monster' : K extends keyof ContentDataByKind ? K : never;
type EntryFields<K extends EntryKind> = OptionalKeys<EntryPayload> | Inside<'data', K extends 'commoner' ? CommonerData : ContentDataByKind[SchemaKind<K>]>;

type RewardFields<Path extends string> = Inside<Path, QuestReward> | Inside<`${Path}.items[]`, QuestReward['items'][number]>;

/** The fields a stored value may lack, per format */
interface OptionalFields {
  class: EntryFields<'class'>;
  subclass: EntryFields<'subclass'>;
  species: EntryFields<'species'>;
  background: EntryFields<'background'>;
  feat: EntryFields<'feat'>;
  spell: EntryFields<'spell'>;
  item: EntryFields<'item'> | Inside<'data.use', ItemUse> | Inside<'data.wearers', ItemWearers>;
  language: EntryFields<'language'>;
  creature: EntryFields<'creature'> | Inside<'data.sections.*.entries[]', MonsterEntry>;
  commoner: EntryFields<'commoner'> | Inside<'data.statBlock.sections.*.entries[]', MonsterEntry>;
  note: OptionalKeys<NotePayload>;
  party: OptionalKeys<PartyPayload> | Inside<'picture', PartyPicture>;
  ruleset: OptionalKeys<RulesetManifest> | Inside<'characterOptions.*', CharacterOptionRule>;
  advancements: OptionalKeys<AdvancementLedger> | Inside<'log[]', LedgerEntry>;
  currencies: OptionalKeys<CurrencyBook> | Inside<'currencies[].coins[]', Coin>;
  wiki: OptionalKeys<WikiPayload> | Inside<'links', WikiLinks> | Inside<'source', WikiOriginRef>;
  wiki_fragment: OptionalKeys<WikiFragmentPayload>;
  wiki_comment: OptionalKeys<WikiCommentPayload>;
  encounter:
    | OptionalKeys<EncounterPayload>
    | Inside<'participants[]', PreparedParticipant>
    | Inside<'factions[]', PreparedFaction>
    | Inside<'slides[]', Slide>
    | Inside<'loot', EncounterLoot>
    | Inside<'pursuit', PursuitSettings>
    | Inside<'loot.items[]', LootLine>;
  encounter_report: OptionalKeys<EncounterReport> | Inside<'chase', NonNullable<EncounterReport['chase']>> | Inside<'edited', NonNullable<EncounterReport['edited']>> | Inside<'fighters[]', ReportFighter> | Inside<'lines[]', ReportLine> | Inside<'acts[]', NonNullable<EncounterReport['acts']>[number]> | Inside<'chase.runners[]', ChaseEnd>;
  encounter_note: OptionalKeys<EncounterNotePayload>;
  journal: OptionalKeys<JournalEntryPayload>;
  journal_comment: OptionalKeys<JournalCommentPayload>;
  world: OptionalKeys<WorldNodePayload>;
  world_secret: OptionalKeys<WorldSecretPayload | WorldLinksPayload | HiddenWhereaboutsPayload | WorldNotesPayload | WorldOpenedPayload> | Inside<'wiki', Partial<WorldNotes>>;
  world_ties: OptionalKeys<WorldTiesPayload> | Inside<'member[]', Membership>;
  whereabouts: OptionalKeys<WhereaboutsPayload>;
  calendar: OptionalKeys<CalendarPayload> | Inside<'longRest', LongRestEnd> | Inside<'months[]', CalendarMonth>;
  plan_folder: OptionalKeys<PlanFolderPayload>;
  plan_entry: OptionalKeys<PlanEntryPayload>;
  map: OptionalKeys<MapPayload> | Inside<'fog', MapFog> | Inside<'grid', MapGridSettings> | Inside<'links[]', MapLink> | Inside<'places[]', MapPlace> | Inside<'roads', RoadsPart> | Inside<'roads.lines[]', Omit<RoadLine, 'shownAs'>>;
  map_secret: OptionalKeys<MapSecretPayload> | Inside<'roads.lines[]', RoadLine>;
  map_drawing: OptionalKeys<DrawingHead>;
  map_piece: OptionalKeys<PiecePayload> | Inside<'settings', StampedSettings> | Inside<'settings.finished', NonNullable<StampedSettings['finished']>> | Inside<'settings.finished.roads[]', RoadTrace> | Inside<'entries[]', DrawingEntry> | Inside<'entries[].part', DrawingPart> | Inside<'entries[].part.openings[]', RoomOpening> | Inside<'entries[].part.outline.corners[]', Corner>;
  map_view: OptionalKeys<ViewHead>;
  map_fog: OptionalKeys<FogPayload>;
  map_board: OptionalKeys<BoardHead>;
  travel_means: OptionalKeys<TravelMeans>;
  map_figures: Inside<'figures[]', Figure>;
  map_figures_seen: Inside<'figures[]', SeenFigure>;
  map_figure_move: never;
  map_view_state: OptionalKeys<MapViewPayload> | Inside<'grid', MapGridSettings> | Inside<'files[]', ViewFile> | Inside<'places[]', MapPlace>;
  text_item_notes: OptionalKeys<TextItemNotes> | Inside<'prepared[]', PreparedText> | Inside<'left[]', LeftText>;
  item_conditions: OptionalKeys<ConditionSettings> | Inside<'stages[]', ConditionStage> | Inside<'repair', RepairRules>;
  quest: OptionalKeys<QuestPayload> | Inside<'objectives[]', QuestObjective> | RewardFields<'reward'> | Inside<'items[]', QuestItem>;
  quest_secret: OptionalKeys<QuestSecretPayload | BoardPlacePayload> | Inside<'items[]', QuestItem>;
  quest_veil: OptionalKeys<QuestVeilPayload>;
  quest_settings: OptionalKeys<QuestSettingsPayload>;
  quest_board: OptionalKeys<QuestBoardPayload>;
  document: OptionalKeys<DocumentPayload>;
  document_text: OptionalKeys<DocumentTextPayload>;
  document_secret: OptionalKeys<DocumentSecretPayload>;
  document_place: OptionalKeys<DocumentPlacePayload>;
  scene_picture: OptionalKeys<ScenePicturePayload>;
  stage: OptionalKeys<StagePayload> | Inside<'shown', StagePiece | PaperPiece | MapPiece> | Inside<'shown.writing', PaperWriting> | Inside<'today[]', StagePiece>;
  stage_queue: OptionalKeys<StageQueuePayload>;
  picture_albums: OptionalKeys<AlbumsPayload> | Inside<'albums[]', Album>;
  sheet_allowance: OptionalKeys<SheetAllowance> | Inside<'points[]', Allowance>;
  shop: OptionalKeys<ShopPayload> | Inside<'stock[]', StockLine> | Inside<'adjustments[]', ShopPayload['adjustments'][number]>;
  shop_paper: OptionalKeys<ShelfCopyText | ShelfCopyPicture>;
  shop_secret: OptionalKeys<ShopSecretPayload> | Inside<'journal[]', ShopEvent> | Inside<'journal[].sold[]', TradeLine> | Inside<'journal[].repaired[]', RepairRecord>;
  text_fragment: OptionalKeys<TextFragmentPayload>;

  character_card: OptionalKeys<CharacterCardSection> | Inside<'portrait', PortraitRef>;
  character_sheet: OptionalKeys<CharacterSheetSection> | Inside<'build', CharacterBuild> | Inside<'build.abilities', NonNullable<CharacterBuild['abilities']>>;
  character_story: OptionalKeys<CharacterStorySection>;
  character_state:
    | OptionalKeys<CharacterPlayState>
    // Required today; states from before it are read with the current temporary hit points
    | 'tempMax'
    | Inside<'companions.*', CompanionPlay>
    | Inside<'encounter', EncounterMarker>
    | Inside<'restWindow', RestWindow>
    | Inside<'restBase.*', RestBase>
    | Inside<'groupRest', GroupRest>
    | Inside<'encounter.track.own[]', OwnChange>
    | Inside<'equipped.*', WornItem>
    | Inside<'packs.*', Pack>;
  npc_secret: OptionalKeys<NpcSecretPayload> | Inside<'base', NpcBase>;
  npc_sheet: OptionalKeys<NpcStatBlockSheet> | Inside<'statBlock.sections.*.entries[]', NpcBlockEntry>;
  npc_play: OptionalKeys<NpcStatBlockPlay>;
  character_proposal: OptionalKeys<DmProposal> | Inside<'items[]', ProposalItem> | Inside<'items[].change', BuildChange>;
  proposal_answers: OptionalKeys<PlayerAnswers>;
  character_edit: OptionalKeys<CharacterEdit> | Inside<'build.value', EditedBuild> | Inside<'story', NonNullable<CharacterEdit['story']>>;
  advancement_request: OptionalKeys<AdvancementRequest>;
  play_request: OptionalKeys<PlayRequestBody> | Inside<'roll', RollAsk> | Inside<'result', HandedOver> | Inside<'result.effects[]', OwnEffect>;
  rest_plan: OptionalKeys<RestPlan>;
  rest_gains: OptionalKeys<RestGains>;
  repair_offer: OptionalKeys<RepairOfferBody> | Inside<'cast', NonNullable<RepairOfferBody['cast']>>;
  repair_answer: OptionalKeys<RepairAnswerBody>;

  encounter_event: OfEvents<PublicEvent> | Inside<'join.combatants[]', JoinedCombatant> | Inside<'story.slides[]', Slide> | Inside<'factions.factions[]', Faction> | Inside<'pursuit.runners[]', RunnerEntry> | Inside<'run.runs[]', RunEntry> | Inside<'run.runs[].past[]', PastEntry> | Inside<'complication.entry', Complication> | Inside<'pursuit.rules', RoundRules> | Inside<'place.places[]', PlaceEntry> | Inside<'sight.quarry[]', SightEntry>;
  encounter_event_gm:
    | OfEvents<DmEvent>
    | Inside<'reserve.combatants[]', ReservedCombatant>
    | Inside<'factions.factions[]', Faction>
    | Inside<'stats.entries[]', StatsEntry>
    | Inside<'stats.entries[].attacks[]', AttackOption>
    | Inside<'stats.entries[].chase', ChaseValues>
    | Inside<'stats.entries[].resources[]', ResourceEntry>
    | Inside<'reward.groups[]', RewardGroup>;

  // `legacyCopper` is only what the parser makes of version 1
  inventory_change: Exclude<OptionalKeys<InventoryChange>, 'legacyCopper'> | Inside<'items[]', ItemChange> | Inside<'shop.order', ShopOrder>;
  trade_paper: OptionalKeys<PaperLook>;
  chat_message: OptionalKeys<ChatPayload>;
  roll_message: OptionalKeys<RollMessage> | Inside<'occasion', RollOccasion> | Inside<'occasion.repair', CastRepair>;
  log_details: OptionalKeys<LogDetails>;
  journal_private: OptionalKeys<JournalPrivatePayload>;
  cockpit_notes: OptionalKeys<CockpitNotesPayload>;
  // Required today; an index without it counts as the first hash scheme
  catalog_index: OptionalKeys<CatalogIndex> | 'hashScheme';
  key_vault: Exclude<OptionalKeys<AesEncryptedPayload>, 'tag'>;
  vault_keys: OptionalKeys<HybridPrivateKeys>;
  used_vault_passwords: OptionalKeys<UsedPasswords>;
  former_confirmation: never;
  release_note: OptionalKeys<NoteContent>;
}

type OtherFormat = Exclude<keyof OptionalFields, CampaignContentKind | `character_${CharacterSectionName}`>;
/** Content kinds and character sections come from their own lists, so none can be missing */
export type FormatId = CampaignContentKind | `character_${CharacterSectionName}` | OtherFormat;

export interface FormatDefinition<Fields extends string = string> {
  /** The part whose files hold the parser */
  part: PartId;
  /** The file with the type and the parser */
  file: string;
  /** Version stamped by the writer (`v` or `version`); null when the value carries none */
  writes: number | null;
  /** Versions the parser reads */
  reads: readonly number[];
  /**
   * When the format last changed: the application version for what the
   * repository's history holds, otherwise the change entry (numbers are
   * computed from the entries, never written by hand)
   */
  changed: { version: string } | { entry: string };
  /** Fields a stored value may lack */
  optional: Record<Fields, true>;
  /** Set when the parser reads past fields it doesn't know; all others refuse the value */
  ignoresUnknown?: true;
}

/** Version 1 of a format in the file, last changed with this application version */
const v1 = (part: PartId, file: string, version: string) => ({ part, file, writes: 1, reads: [1], changed: { version } });
/** Rules entries share one payload; all changed with the free casts that come back after a Short Rest (`recharge`) */
const ENTRY = { ...v1('content', 'src/lib/campaignContent/payload.ts', '0.29.0-alpha'), changed: { entry: '20261222-assistant-gaps' } };

export const FORMATS: { [K in FormatId]: FormatDefinition<OptionalFields[K]> } = {
  // Campaign content (kinds of `campaign_content`): rules entries of the campaign
  class: { ...ENTRY, optional: { ai: true, source: true, 'data.spellcasting': true, 'data.multiclass': true, 'data.optionLists': true, 'data.levelUpSwaps': true, 'data.restSwaps': true } },
  subclass: { ...ENTRY, optional: { ai: true, source: true, 'data.restSwaps': true } },
  species: { ...ENTRY, optional: { ai: true, source: true, 'data.edition': true, 'data.darkvision': true, 'data.options': true, 'data.restOptions': true, 'data.spellcastingAbilities': true, 'data.ownAbilityIncreases': true } },
  background: { ...ENTRY, optional: { ai: true, source: true, 'data.feat': true, 'data.featChoice': true, 'data.grants': true } },
  feat: { ...ENTRY, optional: { ai: true, source: true, 'data.levelUpSwaps': true, 'data.grants': true, 'data.category': true, 'data.prerequisite': true, 'data.variants': true } },
  spell: { ...ENTRY, optional: { ai: true, source: true, 'data.material': true, 'data.repair': true, 'data.facts': true } },
  item: { ...ENTRY, changed: { entry: '20261229-only-for' }, optional: { ai: true, source: true, 'data.wearers': true, 'data.wearers.species': true, 'data.wearers.classes': true, 'data.wearers.backgrounds': true, 'data.wearers.sizes': true, 'data.wearers.characters': true, 'data.edition': true, 'data.armor': true, 'data.use': true, 'data.cost': true, 'data.weight': true, 'data.groups': true, 'data.weapon': true, 'data.tool': true, 'data.base': true, 'data.bonus': true, 'data.contents': true, 'data.bundle': true, 'data.durability': true, 'data.repairs': true, 'data.spells': true, 'data.spellSaveDc': true, 'data.charges': true, 'data.magic': true, 'data.use.category': true, 'data.use.slots': true, 'data.use.consume': true, 'data.use.light': true, 'data.use.fuelFor': true, 'data.use.container': true, 'data.use.nourish': true, 'data.use.liquid': true, 'data.use.length': true } },
  language: { ...ENTRY, optional: { ai: true, source: true, 'data.roll': true, 'data.dialects': true, 'data.script': true } },
  creature: { ...ENTRY, changed: { entry: '20261229-npc-fields' }, optional: { ai: true, source: true, 'data.edition': true, 'data.swarmOf': true, 'data.defenses': true, 'data.languages': true, 'data.gear': true, 'data.xpLair': true, 'data.sections.*.entries[].item': true, 'data.sections.*.entries[].crumbles': true } },
  commoner: { ...ENTRY, changed: { entry: '20261229-npc-fields' }, optional: { ai: true, source: true, 'data.role': true, 'data.appearance': true, 'data.motives': true, 'data.secrets': true, 'data.statBlock': true, 'data.build': true, 'data.statBlock.sections.*.entries[].item': true, 'data.statBlock.sections.*.entries[].crumbles': true } },

  // Notes, parties and campaign settings
  note: { ...v1('content', 'src/lib/campaignContent/payload.ts', '0.4.0-alpha'), optional: {} },
  party: { ...v1('players', 'src/lib/campaign/party.ts', '0.15.0-alpha'), changed: { entry: '20261223-party-pictures' }, optional: { cast: true, picture: true, 'picture.crop': true } },
  ruleset: { ...v1('content', 'src/lib/campaignContent/payload.ts', '0.4.0-alpha'), changed: { entry: '20261231-disable-content' }, optional: { 'characterOptions.*.requiresApproval': true } },
  advancements: { ...v1('character-sheet', 'src/lib/campaign/advancements.ts', '0.23.0-alpha'), optional: { gifts: true, 'log[].request': true } },
  currencies: { ...v1('inventory', 'src/lib/campaign/currency.ts', '0.11.0-alpha'), optional: { 'currencies[].coins[].archived': true, 'currencies[].coins[].noChange': true } },
  text_item_notes: { part: 'inventory', file: 'src/lib/items/textNotes.ts', writes: 1, reads: [1], changed: { entry: '20261224-text-items-replace' }, optional: { 'prepared[].mark': true, 'left[].mark': true } },
  item_conditions: { ...v1('inventory', 'src/lib/items/conditions.ts', '0.27.0-alpha'), optional: { repair: true, quality: true, 'stages[].name': true, 'stages[].bonus': true, 'repair.materials': true } },

  // Encounters
  encounter: { ...v1('encounters', 'src/lib/encounters/prepared.ts', '0.30.0-alpha'), changed: { entry: '20261231-later-arrivals' }, optional: { 'participants[].arrives': true, 'participants[].announced': true, 'pursuit.distance': true, 'pursuit.surroundings': true, factions: true, relations: true, 'participants[].faction': true, 'factions[].name': true, 'factions[].image': true, 'factions[].showSymbol': true, 'factions[].own': true, 'factions[].ref': true, 'factions[].hidden': true, description: true, ai: true, xp: true, dmNotes: true, location: true, tags: true, slides: true, loot: true, lootMode: true, playedAt: true, pursuit: true, hideOpponents: true, hideKind: true, 'participants[].xp': true, 'participants[].loot': true, 'participants[].label': true, 'slides[].text': true, 'loot.items': true, 'loot.coins': true, 'loot.items[].condition': true } },
  encounter_report: { ...v1('encounters', 'src/lib/encounters/report.ts', '0.30.0-alpha'), changed: { entry: '20261226-secret-complications' }, optional: { chase: true, 'chase.round': true, 'chase.runners[].round': true, 'chase.runners[].by': true, escaped: true, acts: true, place: true, note: true, edited: true, 'edited.title': true, 'edited.result': true, 'fighters[].image': true, 'fighters[].characterId': true, 'fighters[].pc': true, 'fighters[].gaveUp': true, 'lines[].heals': true, 'lines[].save': true, 'acts[].target': true } },
  encounter_note: { part: 'encounters', file: 'src/lib/encounters/note.ts', writes: 1, reads: [1], changed: { entry: '20261223-paused-fight-notes' }, optional: { title: true, note: true } },
  encounter_event: { ...v1('encounters', 'src/lib/encounters/eventParse.ts', '0.30.0-alpha'), changed: { entry: '20261231-later-arrivals' }, optional: { 'join.combatants[].arrives': true, 'join.combatants[].init': true, 'leave.owed': true, 'turn.ends': true, 'roundend.die': true, 'roundend.hidden': true, 'complication.die': true, 'complication.entry': true, 'complication.entry.id': true, 'complication.entry.text': true, 'complication.entry.damage': true, 'complication.entry.veil': true, 'run.runs[].past[].harm': true, 'pursuit.rules.complicationDc': true, 'pursuit.rules.complicationLoss': true, 'ideaanswer.way': true, 'ideaanswer.free': true, 'run.runs[].past': true, 'sight.quarry[].reason': true, 'giveup.run': true, 'grab.run': true, 'grab.cost': true, 'save.ability': true, 'chaseoff.fates': true, 'chaseoff.fight': true, 'chaseoff.rolls': true, 'chaseoff.arrives': true, 'away.init': true, 'place.places[].at': true, 'place.places[].fate': true, 'place.places[].role': true, 'factions.relations': true, 'factions.factions[].image': true, 'brief.description': true, 'brief.place': true, 'brief.difficulty': true, 'unveil.image': true, 'pchp.critical': true, 'pchp.lower': true, 'pcset.deathSaves': true, 'pcset.temp': true, 'pcset.lower': true, 'pcstate.applied': true, 'attack.level': true, 'attack.cost': true, 'attack.paid': true, 'attack.later': true, 'attack.conc': true, 'attack.ranged': true, 'attack.more': true, 'attack.run': true, 'saveact.level': true, 'saveact.cost': true, 'saveact.condition': true, 'saveact.paid': true, 'saveact.conc': true, 'effect.level': true, 'effect.cost': true, 'effect.paid': true, 'effect.damage': true, 'effect.conc': true, 'effect.heal': true, 'resolve.target': true, 'resolve.override': true, 'act.cost': true, 'act.target': true, 'act.paid': true, 'roll.pid': true, 'move.speed': true, 'move.perception': true, 'move.con': true, 'chaseround.hidden': true, 'pursuit.runners[].exhaustion': true, 'pursuit.surroundings': true, 'run.runs[].sprint': true, 'run.runs[].push': true, 'run.runs[].con': true, 'end.xp': true, 'end.result': true, 'join.combatants[].creatureType': true, 'join.combatants[].image': true, 'join.combatants[].characterId': true, 'join.combatants[].hidden': true, 'join.combatants[].surprised': true, 'story.slides[].text': true } },
  encounter_event_gm: { ...v1('encounters', 'src/lib/encounters/eventParse.ts', '0.30.0-alpha'), changed: { entry: '20261231-later-arrivals' }, optional: { 'reserve.combatants[].init': true, 'reserve.combatants[].surprised': true, 'reserve.combatants[].image': true, 'reserve.combatants[].hidden': true, 'reserve.combatants[].creatureType': true, 'stats.entries[].chase.mods': true, 'stats.entries[].chase.skills': true, 'planned.distance': true, 'planned.surroundings': true, 'stats.entries[].chase.grab': true, 'stats.entries[].attacks[].reach': true, 'stats.entries[].attacks[].range': true, 'factions.relations': true, 'factions.factions[].image': true, 'roll.pid': true, 'reward.xp': true, 'reward.items': true, 'reward.coins': true, 'stats.entries[].name': true, 'stats.entries[].source': true, 'stats.entries[].image': true, 'stats.entries[].npcId': true, 'stats.entries[].temp': true, 'stats.entries[].saves': true, 'stats.entries[].hp': true, 'stats.entries[].chase': true, 'stats.entries[].chase.exhaustion': true, 'stats.entries[].chase.breath': true, 'stats.entries[].attacks': true, 'stats.entries[].conSave': true, 'stats.entries[].multi': true, 'stats.entries[].resources': true, 'stats.entries[].attacks[].concentration': true, 'stats.entries[].attacks[].cost': true, 'stats.entries[].attacks[].condition': true, 'stats.entries[].attacks[].save': true, 'stats.entries[].attacks[].ranged': true, 'stats.entries[].attacks[].effect': true, 'stats.entries[].attacks[].heal': true, 'stats.entries[].attacks[].mastery': true, 'stats.entries[].resources[].name': true, 'stats.entries[].resources[].min': true, 'stats.entries[].resources[].spent': true, 'reward.groups[].xp': true, 'reward.groups[].loot': true } },

  // Maps
  map: { part: 'maps', file: 'src/lib/maps/map.ts', writes: 1, reads: [1], changed: { entry: '20261231-map-roads' }, optional: { places: true, roads: true, 'roads.off': true, 'roads.lines[].terrain': true, 'roads.lines[].name': true, 'roads.lines[].miles': true, 'roads.lines[].current': true, 'roads.lines[].always': true, 'roads.lines[].source': true, 'roads.lines[].own': true, audience: true, 'grid.stretch': true, 'grid.dashed': true, 'grid.exact': true, 'places[].ownMap': true, fog: true, 'fog.title': true } },
  map_secret: { part: 'maps', file: 'src/lib/maps/map.ts', writes: 1, reads: [1], changed: { entry: '20261231-map-roads' }, optional: { roads: true, 'roads.lines[].terrain': true, 'roads.lines[].name': true, 'roads.lines[].miles': true, 'roads.lines[].current': true, 'roads.lines[].always': true, 'roads.lines[].source': true, 'roads.lines[].own': true, 'roads.lines[].shownAs': true } },
  map_drawing: { part: 'maps', file: 'src/lib/maps/drawing/head.ts', writes: 1, reads: [1], changed: { entry: '20261225-map-drawing-store' }, optional: {} },
  // Unpacked; stored as deflated JSON (pieces.ts)
  map_piece: { part: 'maps', file: 'src/lib/maps/drawing/pieces.ts', writes: 1, reads: [1], changed: { entry: '20270101-draw-keeps-later-change' }, optional: { settings: true, stamps: true, 'settings.placeId': true, 'settings.folder': true, 'settings.finished': true, 'settings.finished.places': true, 'settings.finished.roads': true, 'settings.finished.roads[].hid': true, 'settings.travel': true, 'entries[].secrets': true, 'entries[].part.secret': true, 'entries[].part.group': true, 'entries[].part.locked': true, 'entries[].part.ai': true, 'entries[].part.cuts': true, 'entries[].part.mirrored': true, 'entries[].part.shownIn': true, 'entries[].part.openings[].secret': true, 'entries[].part.outline.corners[].bend': true } },
  map_view: { part: 'maps', file: 'src/lib/maps/fog/view.ts', writes: 1, reads: [1], changed: { entry: '20261225-map-fog-store' }, optional: {} },
  // What DM roles want a group to see, in campaign_map_fogs
  map_fog: { part: 'maps', file: 'src/lib/maps/fog/state.ts', writes: 1, reads: [1], changed: { entry: '20261226-map-fog-browser' }, optional: {} },
  // What a group's players see, in campaign_map_views
  map_view_state: { part: 'maps', file: 'src/lib/maps/fog/view.ts', writes: 1, reads: [1], changed: { entry: '20261227-map-grid' }, optional: { 'places[].ownMap': true, 'grid.stretch': true, 'grid.dashed': true, 'grid.exact': true } },
  map_board: { part: 'maps', file: 'src/lib/maps/figures/head.ts', writes: 1, reads: [1], changed: { entry: '20261227-map-figures' }, optional: {} },
  travel_means: { part: 'maps', file: 'src/lib/maps/travel/means.ts', writes: 1, reads: [1], changed: { entry: '20270101-own-means-of-travel' }, optional: { slowed: true } },
  // All figures of a map, in campaign_map_boards
  map_figures: { part: 'maps', file: 'src/lib/maps/figures/board.ts', writes: 1, reads: [1], changed: { entry: '20261228-map-fight' }, optional: { 'figures[].kept': true, 'figures[].lost': true, 'figures[].npc': true } },
  // What a group's players see of them, in campaign_map_figures
  map_figures_seen: { part: 'maps', file: 'src/lib/maps/figures/copy.ts', writes: 1, reads: [1], changed: { entry: '20261227-map-figures' }, optional: { 'figures[].tag': true, 'figures[].spot': true } },
  // A player's own move, in campaign_map_moves
  map_figure_move: { part: 'maps', file: 'src/lib/maps/figures/copy.ts', writes: 1, reads: [1], changed: { entry: '20261227-map-figures' }, optional: {} },

  // Quests
  quest: { ...v1('quests', 'src/lib/quests/quest.ts', '0.30.0-alpha'), changed: { entry: '20261231-quest-items' }, optional: { items: true, 'items[].need': true, 'items[].objective': true, 'items[].keep': true, ai: true, category: true, kind: true, audience: true, veil: true, image: true, veils: true, share: true, advance: true, paper: true, board: true, place: true, endNote: true, 'objectives[].reward': true, 'reward.share': true, 'reward.items[].condition': true } },
  quest_secret: { ...v1('quests', 'src/lib/quests/quest.ts', '0.17.0-alpha'), changed: { entry: '20261231-quest-items' }, optional: { items: true, needs: true, 'items[].need': true, 'items[].objective': true, 'items[].keep': true, paid: true, paying: true, ignoredDeadline: true, links: true, worldId: true } },
  quest_veil: { ...v1('quests', 'src/lib/quests/quest.ts', '0.14.0-alpha'), changed: { entry: '20261222-quest-papers' }, optional: { paper: true } },
  quest_settings: { ...v1('quests', 'src/lib/quests/quest.ts', '0.14.0-alpha'), optional: {} },
  quest_board: { ...v1('quests', 'src/lib/quests/board.ts', '0.30.0-alpha'), changed: { entry: '20261224-boards-without-shops' }, optional: { audience: true, shopId: true } },

  // Documents
  document: { part: 'documents', file: 'src/lib/documents/document.ts', writes: 1, reads: [1], changed: { entry: '20261224-documents' }, optional: { wear: true, seal: true, ai: true } },
  document_text: { part: 'documents', file: 'src/lib/documents/document.ts', writes: 1, reads: [1], changed: { entry: '20261224-documents' }, optional: { sign: true, signatures: true, lines: true, sum: true, image: true, hand: true, ink: true, veils: true, puzzle: true, copy: true, ai: true } },
  document_secret: { part: 'documents', file: 'src/lib/documents/document.ts', writes: 1, reads: [1], changed: { entry: '20261224-documents' }, optional: { template: true } },
  document_place: { part: 'documents', file: 'src/lib/documents/place.ts', writes: 1, reads: [1], changed: { entry: '20261225-give-to-npcs' }, optional: {} },

  // The table and the pictures of scenes
  scene_picture: { part: 'presentation', file: 'src/lib/presentation/piece.ts', writes: 1, reads: [1], changed: { entry: '20261229-table-hint-on-sheet' }, optional: { name: true, line: true, note: true, once: true } },
  stage: { part: 'presentation', file: 'src/lib/presentation/stage.ts', writes: 1, reads: [1], changed: { entry: '20261231-present-maps' }, optional: { 'shown.line': true, 'shown.title': true, 'shown.places': true, 'shown.part': true, 'shown.wear': true, 'shown.seal': true, 'shown.broken': true, 'shown.cover': true, 'shown.writing.kicker': true, 'shown.writing.sign': true, 'shown.writing.signatures': true, 'shown.writing.lines': true, 'shown.writing.sum': true, 'shown.writing.image': true, 'shown.writing.hand': true, 'shown.writing.ink': true, 'shown.writing.puzzle': true, 'shown.writing.copy': true, 'shown.writing.goals': true, 'shown.writing.reward': true, 'today[].line': true } },
  stage_queue: { part: 'presentation', file: 'src/lib/presentation/stage.ts', writes: 1, reads: [1], changed: { entry: '20261227-table' }, optional: {} },
  picture_albums: { part: 'presentation', file: 'src/lib/presentation/albums.ts', writes: 1, reads: [1], changed: { entry: '20261230-picture-albums' }, optional: {} },

  // Characters: sections, NPC stat blocks and what Dungeon Masters and players send each other
  sheet_allowance: { part: 'character-sheet', file: 'src/lib/characters/allowances.ts', writes: 1, reads: [1], changed: { entry: '20261228-background-increases' }, optional: {} },
  character_card: { ...v1('rules-engine', 'src/lib/rules/srd521/parse.ts', '0.30.0-alpha'), changed: { entry: '20261229-npc-fields' }, optional: { art: true, ai: true, 'portrait.crop': true, 'portrait.cropTall': true, 'portrait.shared': true } },
  character_sheet: { ...v1('rules-engine', 'src/lib/rules/srd521/parse.ts', '0.9.0-alpha'), changed: { entry: '20261222-assistant-gaps' }, optional: { references: true, companions: true, 'build.training': true, 'build.multiclass': true, 'build.levelOrder': true, 'build.abilities.rolls': true, 'build.abilities.final': true } },
  character_story: { ...v1('rules-engine', 'src/lib/rules/srd521/parse.ts', '0.17.0-alpha'), optional: { profile: true } },
  // `trackers` was the list of the player's own counters until they were removed. Pages from before 2026-12-29 refuse
  // keys they don't know but still read and drop this one, so it now carries what the damage was counted on (`DamageOn`).
  // Once a release with `minClient` shuts those pages out, a key with a name of its own can take over
  character_state: { ...v1('character-sheet', 'src/lib/play/state.ts', '0.27.0-alpha'), changed: { entry: '20261231-edits-after-a-rest' }, optional: { restBase: true, 'restBase.*.sheet': true, 'restWindow.base': true, trackers: true, groupRest: true, 'groupRest.dice': true, restWindow: true, 'restWindow.before': true, fights: true, repairs: true, xp: true, wear: true, notes: true, companions: true, tempMax: true, conditions: true, exhaustion: true, chased: true, turnNote: true, summons: true, restChoices: true, favoriteSpells: true, attuned: true, encounter: true, equipped: true, packs: true, sustenance: true, liquids: true, stowedFuel: true, doses: true, 'companions.*.notes': true, 'companions.*.conditions': true, 'encounter.track': true, 'encounter.track.own[].damage': true, 'encounter.track.own[].exhaustion': true, 'encounter.track.own[].chased': true, 'encounter.track.own[].temp': true, 'encounter.track.own[].saves': true, 'encounter.track.own[].on': true, 'encounter.track.own[].off': true, 'equipped.*.condition': true, 'equipped.*.grip': true, 'equipped.*.fuel': true, 'packs.*.name': true, 'packs.*.companion': true } },
  npc_secret: { part: 'players', file: 'src/lib/npcs/secret.ts', writes: 1, reads: [1], changed: { entry: '20261229-npc-fields' }, optional: { base: true, 'base.print': true } },
  npc_sheet: { ...v1('players', 'src/lib/npcs/statBlock.ts', '0.26.0-alpha'), changed: { entry: '20261230-npc-weapons' }, optional: { assigned: true, 'statBlock.sections.*.entries[].use': true, 'statBlock.sections.*.entries[].item': true, 'statBlock.sections.*.entries[].crumbles': true } },
  npc_play: { ...v1('players', 'src/lib/npcs/statBlock.ts', '0.24.0-alpha'), changed: { entry: '20261229-npc-fields' }, optional: { fights: true, notes: true, conditions: true, encounter: true, legendaryActions: true, legendaryResistances: true, inLair: true, used: true, attuned: true, wear: true, repairs: true, equipped: true, packs: true, liquids: true, stowedFuel: true, doses: true } },
  character_proposal: { ...v1('rules-engine', 'src/lib/rules/srd521/proposals.ts', '0.9.0-alpha'), changed: { entry: '20261222-assistant-gaps' }, optional: { 'items[].key': true, 'items[].change.reset': true } },
  proposal_answers: { ...v1('rules-engine', 'src/lib/rules/srd521/proposals.ts', '0.5.0-alpha'), optional: {} },
  character_edit: {
    ...v1('character-sheet', 'src/lib/characters/edits.ts', ''),
    changed: { entry: '20261228-edit-for-player' },
    optional: { build: true, notes: true, name: true, profile: true, story: true, 'build.value.references': true, 'story.appearance': true, 'story.personality': true, 'story.ideals': true, 'story.bonds': true, 'story.flaws': true, 'story.backstory': true, 'story.secrets': true },
  },
  advancement_request: { ...v1('character-sheet', 'src/lib/campaign/advancements.ts', '0.8.0-alpha'), changed: { entry: '20261228-enter-experience' }, optional: { level: true } },
  rest_plan: { part: 'character-sheet', file: 'src/lib/rests/plan.ts', writes: 1, reads: [1], changed: { entry: '20261230-shared-rest' }, optional: { party: true } },
  rest_gains: { part: 'character-sheet', file: 'src/lib/rests/gains.ts', writes: 1, reads: [1], changed: { entry: '20261230-shared-rest' }, optional: { trance: true, down: true } },
  play_request: { part: 'character-sheet', file: 'src/lib/play/requests.ts', writes: null, reads: [], changed: { entry: '20261230-ask-for-rolls' }, optional: { merge: true, fight: true, result: true, 'result.edit': true, 'result.effects[].chased': true, 'result.effects[].temp': true, 'result.effects[].deathSaves': true, 'result.effects[].voided': true, 'result.effects[].attack': true, 'roll.critical': true, 'roll.percent': true, 'roll.ability': true, 'roll.skill': true, 'roll.then': true } },
  repair_offer: { ...v1('inventory', 'src/lib/items/repairOffers.ts', '0.20.0-alpha'), optional: { cast: true, 'cast.ref': true } },
  repair_answer: { ...v1('inventory', 'src/lib/items/repairOffers.ts', '0.19.0-alpha'), optional: { item: true, line: true } },

  // Codex, journal, world and planning
  wiki: { ...v1('codex', 'src/lib/wiki/entry.ts', '0.29.0-alpha'), changed: { entry: '20261223-planning-tables' }, optional: { ai: true, typeLabel: true, status: true, statusLabel: true, rank: true, summary: true, aliases: true, audience: true, gallery: true, source: true, 'links.locatedIn': true, 'links.partOf': true, 'links.memberOf': true, 'links.relations': true, 'source.taken': true } },
  wiki_fragment: { ...v1('codex', 'src/lib/wiki/secrets.ts', '0.12.0-alpha'), changed: { entry: '20261223-planning-tables' }, optional: { relations: true, hint: true, image: true } },
  wiki_comment: { ...v1('codex', 'src/lib/wiki/comments.ts', '0.12.0-alpha'), optional: {}, ignoresUnknown: true },
  text_fragment: { ...v1('codex', 'src/lib/textFragments/fragment.ts', '0.14.0-alpha'), optional: { held: true, also: true } },
  journal: { ...v1('journal', 'src/lib/journal/entry.ts', '0.29.0-alpha'), optional: { ai: true, placeId: true, veils: true } },
  journal_comment: { ...v1('journal', 'src/lib/journal/entry.ts', '0.14.0-alpha'), optional: {} },
  journal_private: { ...v1('journal', 'src/lib/journal/entry.ts', '0.29.0-alpha'), optional: { ai: true, quick: true } },
  cockpit_notes: { ...v1('journal', 'src/lib/journal/entry.ts', '0.14.0-alpha'), optional: {} },
  world: { ...v1('world', 'src/lib/world/node.ts', '0.29.0-alpha'), changed: { entry: '20261225-world-tree-data' }, optional: { ai: true, image: true, memberOf: true } },
  world_secret: { ...v1('world', 'src/lib/world/links.ts', ''), changed: { entry: '20261231-readers-of-entries' }, optional: { parentId: true, wikiId: true, 'wiki.apart': true, 'wiki.left': true, 'wiki.taken': true, 'wiki.quiet': true } },
  world_ties: { ...v1('world', 'src/lib/world/ties.ts', ''), changed: { entry: '20261231-world-ties' }, optional: { places: true, seat: true, partOf: true, member: true, ranks: true, shownRanks: true, 'member[].rank': true, 'member[].secret': true } },
  whereabouts: { ...v1('world', 'src/lib/world/whereabouts.ts', '0.30.0-alpha'), changed: { entry: '20261225-hidden-whereabouts' }, optional: { apart: true } },
  calendar: { ...v1('world', 'src/lib/calendar/index.ts', '0.14.0-alpha'), changed: { entry: '20261231-feast-days' }, optional: { time: true, clockOnly: true, longRest: true, 'longRest.party': true, 'months[].outsideWeek': true } },
  plan_folder: { ...v1('planning', 'src/lib/planning/entry.ts', '0.14.0-alpha'), changed: { entry: '20261230-planning-look' }, optional: { picture: true } },
  plan_entry: { ...v1('planning', 'src/lib/planning/entry.ts', '0.29.0-alpha'), changed: { entry: '20261223-planning-tables' }, optional: { ai: true } },

  // Shops and inventory
  shop: { ...v1('shops', 'src/lib/shops/shop.ts', '0.30.0-alpha'), changed: { entry: '20261226-shop-papers' }, optional: { papers: true, ai: true, type: true, audience: true, show: true, services: true, smith: true, 'stock[].name': true, 'stock[].category': true, 'stock[].condition': true, 'stock[].price': true, 'adjustments[].note': true } },
  shop_secret: { ...v1('shops', 'src/lib/shops/shop.ts', '0.27.0-alpha'), changed: { entry: '20261231-plunder-once' }, optional: { papers: true, plundered: true, plundering: true, 'journal[].papers': true, baseStock: true, adjustmentNotes: true, boards: true, links: true, 'journal[].reason': true, 'journal[].repaired': true, 'journal[].returnId': true, 'journal[].returned': true, 'journal[].sold[].condition': true, 'journal[].sold[].stockId': true, 'journal[].repaired[].roll': true, 'journal[].repaired[].from': true, 'journal[].repaired[].to': true } },
  shop_paper: { part: 'shops', file: 'src/lib/shops/shelfCopy.ts', writes: 1, reads: [1], changed: { entry: '20261226-shop-papers' }, optional: { picture: true } },
  // Version 1 counted coins as one copper value
  inventory_change: { part: 'inventory', file: 'src/lib/campaign/inventory.ts', writes: 2, reads: [1, 2], changed: { entry: '20261230-ammunition' }, optional: { from: true, request: true, kind: true, characterId: true, transfer: true, offers: true, shop: true, gift: true, partyId: true, 'items[].condition': true, 'items[].text': true, 'items[].image': true, 'items[].mark': true, 'shop.order.repair': true, 'shop.order.papers': true } },
  trade_paper: { part: 'inventory', file: 'src/lib/campaign/tradePapers.ts', writes: 1, reads: [1], changed: { entry: '20261226-trade-papers' }, optional: { seal: true, sealed: true } },

  // Streams, log, catalog and keys
  chat_message: { ...v1('streams', 'src/lib/campaign/chat.ts', '0.13.0-alpha'), optional: {}, ignoresUnknown: true },
  roll_message: { ...v1('streams', 'src/lib/campaign/rollStream.ts', '0.19.0-alpha'), changed: { entry: '20261230-ask-for-rolls' }, optional: { ask: true, 'occasion.fails': true, mode: true, natural: true, total: true, modifier: true, 'occasion.repair': true, 'occasion.repair.caster': true } },
  log_details: { ...v1('logs', 'src/lib/campaign/logs.ts', '0.10.0-alpha'), optional: { level: true, companions: true, character: true, changes: true, issues: true }, ignoresUnknown: true },
  catalog_index: { ...v1('content', 'src/lib/catalog/model.ts', '0.4.0-alpha'), optional: { hashScheme: true }, ignoresUnknown: true },
  key_vault: { part: 'encryption', file: 'src/lib/crypto/vaultWire.ts', writes: null, reads: [], changed: { version: '0.0.1-alpha' }, optional: {} },
  vault_keys: { part: 'encryption', file: 'src/lib/crypto/vaultWire.ts', writes: null, reads: [], changed: { version: '0.1.0-alpha' }, optional: { ed25519PrivateKey: true, mldsaSecretKey: true } },
  used_vault_passwords: { part: 'encryption', file: 'src/lib/crypto/usedPasswords.ts', writes: 1, reads: [1], changed: { entry: '20261230-password-rules' }, optional: {} },
  // A signature of a DM and what it names; it has to stay right as long as the row it stands for
  former_confirmation: { part: 'encryption', file: 'src/lib/crypto/formerMembers.ts', writes: null, reads: [], changed: { entry: '20270105-delete-account' }, optional: {} },
  release_note: { part: 'accounts', file: 'src/lib/releases/notes.ts', writes: null, reads: [], changed: { entry: '20261223-large-release-notes' }, optional: { details: true, art: true, image: true, alt: true } },
};

type Kinds<T extends string> = Record<T, true>;
const EVENTS: Kinds<PublicEvent['t']> = {
  start: true, brief: true, story: true, join: true, leave: true, look: true, init: true, inits: true, order: true, turn: true, health: true, reveal: true, hide: true, unveil: true,
  pchp: true, pcset: true, pcundo: true, withdraw: true, pcstate: true, attack: true, saveact: true, save: true, effect: true, resolve: true, dmg: true, reroll: true, cond: true, conc: true,
  concsave: true, deathsave: true, giveup: true, flee: true, lobbymode: true, act: true, roll: true, chase: true, move: true, chaseround: true, chaseoff: true, pursuit: true, run: true, place: true, grab: true, break: true, letgo: true, away: true, arrive: true, roundend: true, complication: true, idea: true, ideaanswer: true, obstruct: true, sight: true, slip: true, slipped: true, factions: true, belong: true, relate: true, end: true,
};
const GM_EVENTS: Kinds<DmEvent['t']> = { stats: true, reserve: true, arrive: true, notes: true, planned: true, ground: true, tabledie: true, reward: true, hp: true, use: true, recharge: true, roll: true, factions: true, belong: true, relate: true };
const CHANGES: Kinds<ChangeKind> = { exchange: true, deposit: true, withdrawal: true, leader: true, trade: true, condition: true, shop: true, use: true, gift: true, text: true, replace: true, ask: true, answer: true, recover: true };
const OCCASIONS: Kinds<RollOccasion['kind']> = { 'ability-scores': true, 'starting-hit-points': true, 'hit-points': true, sheet: true, cast: true, unrolled: true };
const PROPOSED: Kinds<BuildChange['kind']> = { field: true, pick: true, level: true, remove: true, choice: true, abilities: true, 'background-bonus': true, story: true, alignment: true, profile: true, training: true, note: true, companion: true };
const DRAWN: Kinds<DrawingPart['kind']> = { stroke: true, area: true, line: true, room: true, object: true, label: true, place: true };
const REQUESTS: Kinds<PlayRequestBody['kind']> = { change: true, roll: true };

/** Formats that hold values of several kinds: where the kind stands, and every kind; each one needs an example */
export const FORMAT_KINDS: Partial<Record<FormatId, { at: string; kinds: Record<string, true> }>> = {
  encounter_event: { at: 'event.t', kinds: EVENTS },
  encounter_event_gm: { at: 'event.t', kinds: GM_EVENTS },
  inventory_change: { at: 'kind', kinds: CHANGES },
  roll_message: { at: 'occasion.kind', kinds: OCCASIONS },
  character_proposal: { at: 'items[].change.kind', kinds: PROPOSED },
  play_request: { at: 'kind', kinds: REQUESTS },
  map_piece: { at: 'entries[].part.kind', kinds: DRAWN },
};
