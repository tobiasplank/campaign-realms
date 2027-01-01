/**
 * One NPC (plan 20261229_plan_npc_like_characters.md, phase 2): the page of a
 * character, with the same head, search and tabs. DM roles change picture,
 * name and story right here and give values; the member who leads the NPC
 * plays its sheet, others see what they know of it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../../base/Alert';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import { KeptArea } from '../../base/Placeholder';
import { withRules } from '../../base/withRules';
import { createRulesLabels } from '../../character/labels';
import PortraitImage from '../../character/PortraitImage';
import { useInventoryLedger, type InventoryLedgerView } from '../../character/useInventoryLedger';
import IdentityGate from '../../identity/IdentityGate';
import { SheetQuestsProvider } from '../../quests/SheetQuests';
import type { PlayStateWriter } from '../../play/usePlayState';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/npcs';
import '../../../i18n/parts/npcPage';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { textBoardPath } from '../../../lib/campaign/invites';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { campaignPlayersPath, npcPath } from '../../../lib/campaign/paths';
import { commonerContentSources } from '../../../lib/campaignContent/characterContent';
import type { CampaignLibrary } from '../../../lib/campaignContent/library';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import type { SectionHandle } from '../../../lib/characters/client';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../lib/npcs/client';
import { assignNpc, NpcNotesKept, saveNpcSection, setNpcCombat, setNpcRevealed } from '../../../lib/npcs/saving';
import { valuesWait, withCheckedValues } from '../../../lib/npcs/formerValues';
import { withSheetText, type NpcBase } from '../../../lib/npcs/secret';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet, type NpcStatBlockPlay, type NpcStatBlockSheet } from '../../../lib/npcs/statBlock';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import type { CharacterPlayState } from '../../../lib/play/state';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { createRulesContent, type ContentSource, type RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterCardSection, CharacterSheetSection, CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { LocalizedText } from '../../../lib/srd/content';
import { formatMessage } from '../../../lib/ui/format';
import { queueToast, showToast } from '../../../lib/ui/toast';
import NpcHead, { type NpcActions } from './NpcHead';
import NpcPlaceholder, { NpcBackLink, NpcPageFallback } from './NpcPlaceholder';
import NpcPicture, { type PictureActions } from './NpcPicture';
import NpcStory, { type StoryEdits } from './NpcStory';
import type { HeadParts, NpcSheetProps } from './npcSheet';
import type { BlockStore } from './useBlockUses';
import { npcRebase } from './npcPlayState';
import FormerNote, { type FormerRowMark } from '../former/FormerNote';
import '../../../styles/sheet.css';

// Each NPC needs one of them; the page asks for it as soon as it knows which
const NpcBlockSheet = later(() => import('./NpcBlockSheet'), { placeholder: NpcPlaceholder });
const NpcBuildSheet = later(() => import('./NpcBuildSheet'), { placeholder: NpcPlaceholder });
const NpcPlainSheet = later(() => import('./NpcPlainSheet'), { placeholder: NpcPlaceholder });
const NpcAssignDialog = later(() => import('./NpcAssignDialog'));
const NpcValuesDialog = later(() => import('./NpcValuesDialog'));
const NpcTemplateDialog = later(() => import('./NpcTemplateDialog'));
const NpcTemplateNotice = later(() => import('./NpcTemplateNotice'));

export interface NpcPageProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  npcPublicId: string;
  isDm: boolean;
  /** The campaign lets the member who plays the NPC change prepared spells only after a rest */
  spellsAfterRest: boolean;
  /** The quests module is on: items that belong to a quest say so */
  quests: boolean;
  sources: ContentSource[];
}

const LIVE = ['campaign_npcs', 'characters', 'character_key_grants'] as const;
const CONTENT = ['campaign_content'] as const;

interface Opened<T> {
  value: T;
  handle: SectionHandle;
}

interface Loaded {
  record: NpcRecord;
  list: NpcListResponse;
  keys: CampaignKeys;
  card: Opened<CharacterCardSection>;
  story: Opened<CharacterStorySection> | null;
  /** What only DM roles note; null for everyone else and while it can't be read */
  secret: string | null;
  sheet: Opened<CharacterSheetSection> | null;
  state: Opened<CharacterPlayState> | null;
  stateDamaged: boolean;
  /** The sheet and play state when the NPC has a stat block */
  statBlock: { sheet: NpcStatBlockSheet; handle: SectionHandle; state: Opened<NpcStatBlockPlay> | null; stateDamaged: boolean } | null;
  /** The creature its stat block comes from, for DM roles; `changed` while they haven't decided about its new state */
  template: { base: NpcBase; changed: { name: LocalizedText; print: string } | null } | null;
  /** Who stands for sections a former member wrote */
  former: FormerRowMark[];
  /** Values of a former member that can't be right, for DM roles */
  doubts: string[];
  library: CampaignLibrary;
  content: RulesContent;
}

const openedOf = <T,>(result: ({ ok: true } & Opened<T>) | { ok: false } | null): Opened<T> | null => (result?.ok ? { value: result.value, handle: result.handle } : null);

/** Only creatures of the campaign are asked about here; without an answer the page shows no hint */
const changeOf = async (base: NpcBase, library: CampaignLibrary) =>
  base.ref.startsWith('campaign:')
    ? await import('../../../lib/npcs/template')
        .then(({ changedTemplate }) => changedTemplate(base, library))
        .catch((err: unknown) => {
          console.error('[npc] Checking the creature failed:', err instanceof Error ? err.name : 'unknown');
          return null;
        })
    : null;

/** Without an answer the page only says that the values wait */
const doubtsOf = async (campaignId: string, record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity, dictionary: TranslationDictionary, lang: Locale): Promise<string[]> =>
  import('../former/npcDoubts')
    .then(({ npcDoubtTexts }) => npcDoubtTexts(campaignId, [record.id], keys, identity, dictionary, lang, list))
    .then((texts) => (texts.get(record.id) ?? []).map(({ text }) => text))
    .catch((err: unknown) => {
      console.error('[npc] Naming the values of a former member failed:', err instanceof Error ? err.name : 'unknown');
      return [];
    });

function NpcPage(props: NpcPageProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity} placeholder={<NpcPageFallback lang={props.lang} campaignPublicId={props.campaignPublicId} />}>
      {(identity) => (
        <SheetQuestsProvider campaignId={props.quests ? props.campaignId : null} identity={identity}>
          <Inner {...props} identity={identity} dictionary={dictionary} />
        </SheetQuestsProvider>
      )}
    </IdentityGate>
  );
}

type InnerProps = NpcPageProps & { identity: Identity; dictionary: TranslationDictionary };

function Inner(props: InnerProps) {
  const { campaignId, identity, dictionary, isDm } = props;
  const t = dictionary.npcs;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [state, setState] = useState<'loading' | 'missing' | 'failed' | 'ready'>('loading');
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((value) => value + 1), []);
  useRealtime(campaignId, LIVE, reload, { throttleMs: 1500 });
  // The creature alone is looked at again: content changes often, and mostly somewhere else
  const template = loaded?.template ?? null;
  const lookAtTemplate = () => {
    if (!loaded || !template) return;
    import('../../../lib/npcs/templateStore')
      .then(({ changedNow }) => changedNow(campaignId, template.base, loaded.keys, identity))
      .then((changed) => setLoaded((now) => (now?.template?.base === template.base ? { ...now, template: { base: template.base, changed } } : now)))
      .catch((err: unknown) => console.error('[npc] Checking the creature again failed:', err instanceof Error ? err.name : 'unknown'));
  };
  useRealtime(campaignId, CONTENT, lookAtTemplate, { throttleMs: 5000, enabled: template?.base.ref.startsWith('campaign:') === true });

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded | null> => {
      const secrets = isDm ? await import('../../../lib/npcs/secretStore') : null;
      const [list, keys] = secrets
        ? await ensureCampaignKeys(campaignId, identity).then(async (keys) => [await withCheckedValues(await secrets.fetchSettledNpcs(campaignId, props.npcPublicId, keys, identity), campaignId, keys, identity), keys] as const)
        : await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const record = list.records.find((entry) => entry.publicId === props.npcPublicId);
      if (!record) return null;
      const { combat } = record.settings;
      (!plays(record, identity, isDm) || combat === 'none' ? NpcPlainSheet : combat === 'build' ? NpcBuildSheet : NpcBlockSheet).preload();
      // The sheet and play state hold class levels or a stat block, as the combat kind says
      const [card, story, sheet, playState, blockSheet, blockState, context, note] = await Promise.all([
        openNpcSection(record, 'card', list, keys, identity),
        openNpcSection(record, 'story', list, keys, identity),
        combat === 'build' ? openNpcSection(record, 'sheet', list, keys, identity) : null,
        combat === 'build' ? openNpcSection(record, 'state', list, keys, identity) : null,
        combat === 'statblock' ? openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity) : null,
        combat === 'statblock' ? openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity) : null,
        loadCampaignContext(campaignId, keys, identity),
        secrets?.loadNpcSecret(campaignId, record.id, keys, identity).catch((err: unknown) => {
          console.error('[npc] Opening the note failed:', err instanceof Error ? err.name : 'unknown');
          return null;
        }) ?? null,
      ]);
      const opened = openedOf(card);
      if (!opened) return null;
      const base = note?.base ?? null;
      return {
        record,
        list,
        keys,
        card: opened,
        story: openedOf(story),
        // A text that could not be moved yet stands in the story
        secret: note === null ? null : withSheetText(note.text, story.ok ? story.value.fields.secrets : ''),
        sheet: openedOf(sheet),
        state: openedOf(playState),
        stateDamaged: playState ? !playState.ok && playState.reason === 'damaged' : false,
        statBlock: blockSheet?.ok
          ? {
              sheet: blockSheet.value,
              handle: blockSheet.handle,
              state: openedOf(blockState),
              stateDamaged: blockState ? !blockState.ok && blockState.reason === 'damaged' : false,
            }
          : null,
        template: base && blockSheet?.ok && base.assigned === blockSheet.value.assigned ? { base, changed: await changeOf(base, context.library) } : null,
        former: [card, story, sheet, playState, blockSheet, blockState].map((part, index): FormerRowMark => ({ id: record.id, campaignId, former: part?.ok ? part.former : undefined, npcValues: index > 1, npcText: index < 2 })).concat(note?.handle ? { ...note.handle, npcText: true } : []),
        doubts: isDm && valuesWait(record) ? await doubtsOf(campaignId, record, list, keys, identity, dictionary, props.lang) : [],
        library: context.library,
        // NPCs are DM content: every campaign option counts as unlocked, as for commoners
        content: createRulesContent(commonerContentSources(props.sources, context.library.ruleset.manifest, context.library.entries, context.revisions)),
      };
    })()
      .then((next) => {
        if (!active) return;
        setLoaded(next);
        setState(next ? 'ready' : 'missing');
      })
      .catch((err) => {
        console.error('[npc] Loading failed:', err);
        // A reload that fails keeps what is open
        if (active) setState((before) => (before === 'ready' ? before : 'failed'));
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts are fixed for the page; reload only for another NPC, role or signal
  }, [campaignId, identity, props.npcPublicId, isDm, run]);

  /** What was stored here shows at once; a load that started before must not bring the old one back */
  const stored = useCallback(
    (patch: Partial<Loaded>) => {
      setLoaded((before) => before && { ...before, ...patch });
      reload();
    },
    [reload],
  );

  const back = <NpcBackLink lang={props.lang} campaignPublicId={props.campaignPublicId} />;
  if (state === 'failed' || state === 'missing') {
    return (
      <div className="space-y-4">
        {back}
        {state === 'failed' ? <Alert tone="danger">{t.failed}</Alert> : <Alert tone="warning">{t.notFound}</Alert>}
      </div>
    );
  }
  return (
    <KeptArea
      area={`npc:${props.npcPublicId}`}
      ready={loaded !== null}
      placeholder={<NpcPageFallback lang={props.lang} campaignPublicId={props.campaignPublicId} />}
    >
      {loaded && <NpcView {...props} loaded={loaded} back={back} onStored={stored} onChanged={reload} />}
    </KeptArea>
  );
}

const leads = (record: NpcRecord, identity: Identity) => record.settings.controllerId === identity.userId;
/** Who sees and plays the sheet: DM roles, and the member it is assigned to with that permission */
const plays = (record: NpcRecord, identity: Identity, isDm: boolean) => isDm || (record.settings.canPlay && leads(record, identity));

/** What the member an NPC is assigned to sees without play permission: everything, but nothing to do */
const onlyLooking = (ledger: InventoryLedgerView): InventoryLedgerView => ({ ...ledger, readOnly: true, actor: 'dm', partners: [], parties: [], trades: [], negotiations: [], requestEntries: [], repairRequests: [], writeText: null, askItem: null, dmChange: null });

function NpcView({
  loaded,
  back,
  onStored,
  onChanged,
  lang,
  campaignId,
  campaignPublicId,
  isDm,
  spellsAfterRest,
  identity,
  dictionary,
}: InnerProps & { loaded: Loaded; back: React.ReactNode; onStored: (patch: Partial<Loaded>) => void; onChanged: () => void }) {
  const t = dictionary.npcs;
  const { record, list, keys, card, story, secret, content } = loaded;
  const { settings } = record;
  const { name: storedName, classLabel: role, portrait, art } = card.value;
  const name = storedName || t.unnamed;
  const playing = plays(record, identity, isDm);
  const carried = isDm || leads(record, identity);
  const [dialog, setDialog] = useState<'values' | 'assign' | 'template' | null>(null);
  const closeDialog = () => setDialog(null);
  const [edits, setEdits] = useState<StoryEdits>({});

  const references = loaded.sheet?.value.references;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  const ledger = useInventoryLedger(carried ? campaignId : null, record.id, identity, lang, isDm ? 'dm' : 'owner', isDm, textBoardPath(campaignPublicId));
  const inventory = ledger && !playing ? onlyLooking(ledger) : ledger;

  const storeBuild = useCallback<PlayStateWriter>((value, handle) => saveNpcSection(campaignId, record.id, 'state', value, handle, keys, identity), [campaignId, record.id, keys, identity]);
  const storeBlock = useCallback<PlayStateWriter<NpcStatBlockPlay>>((value, handle) => saveNpcSection(campaignId, record.id, 'state', value, handle, keys, identity), [campaignId, record.id, keys, identity]);
  // What another member stored (a rest, damage a fight booked) goes under the changes made here
  const newest = useRef(loaded);
  newest.current = loaded;
  const rebase = useMemo(() => npcRebase(() => newest.current, identity), [identity]);

  const blockStore = useMemo<BlockStore>(
    () => ({
      save: async (statBlock, handle, leaving) => {
        const sheet = { ...newest.current.statBlock!.sheet, statBlock };
        const stored = await saveNpcSection(campaignId, record.id, 'sheet', sheet, handle, keys, identity, leaving);
        onStored({ statBlock: { ...newest.current.statBlock!, sheet, handle: stored } });
        return stored;
      },
      read: async () => {
        const now = await fetchNpcs(campaignId);
        const own = now.records.find(({ id }) => id === record.id);
        const opened = own && (await openNpcSectionWith(own, 'sheet', parseNpcStatBlockSheet, now, keys, identity));
        return opened?.ok ? { value: opened.value.statBlock, handle: opened.handle } : null;
      },
    }),
    [campaignId, record.id, keys, identity, onStored],
  );

  const page = npcPath(campaignPublicId, record.publicId);
  const hrefs = { statblock: `${page}/edit?values=statblock`, build: `${page}/edit?values=build` };
  const hasValues = loaded.statBlock !== null || loaded.sheet !== null;
  /** There are values, but they can't be read here: never offered as an NPC without any */
  const unread = settings.combat !== 'none' && !hasValues;
  const editHref = isDm && hasValues && settings.combat !== 'none' ? `${page}/edit` : null;

  /** True when it worked; the toast says both */
  const act = async (action: () => Promise<unknown>, message: string): Promise<boolean> => {
    try {
      await action();
      showToast(message);
      return true;
    } catch (err) {
      console.error('[npc] Action failed:', err instanceof Error ? err.name : 'unknown');
      showToast(err instanceof NpcNotesKept ? t.notesKept : t.failedAction, 'danger');
      return false;
    } finally {
      onChanged();
    }
  };

  const template = loaded.template;
  const changed = template?.changed ?? null;
  const leaveTemplate =
    template && changed
      ? async () => {
          try {
            await (await import('../../../lib/npcs/secretStore')).saveTemplatePrint(campaignId, record.id, template.base, changed.print, keys, identity);
            onStored({ template: { base: { ...template.base, print: changed.print }, changed: null } });
            closeDialog();
          } catch (err) {
            console.error('[npc] Leaving the values as they are failed:', err instanceof Error ? err.name : 'unknown');
            showToast(t.failedAction, 'danger');
          }
        }
      : null;

  const actions: NpcActions | null = isDm
    ? {
        revealed: settings.revealed,
        editHref,
        unread,
        onValues: () => setDialog('values'),
        onCompare: loaded.template && (() => setDialog('template')),
        onReveal: async () => void (await act(() => setNpcRevealed(record, !settings.revealed, list, keys, identity), settings.revealed ? t.hiddenToast : t.revealedToast)),
        onAssign: () => setDialog('assign'),
        onDelete: async () => {
          try {
            await (await import('../../../lib/npcs/secretStore')).deleteNpcWithSecret(record, keys, identity, portrait);
            queueToast(t.deleted);
            window.location.assign(`${campaignPlayersPath(campaignPublicId)}?tab=npcs`);
          } catch (err) {
            console.error('[npc] Deleting failed:', err instanceof Error ? err.name : 'unknown');
            showToast(t.failedAction, 'danger');
          }
        },
        onRename: async (shown, typed) => {
          const { changeNpcCard, renamed } = await import('../../../lib/npcs/profileStore');
          onStored({ card: await changeNpcCard(record, card, (stored) => renamed(stored, shown, typed), keys, identity) });
        },
      }
    : null;
  const pictureActions: PictureActions | null = isDm
    ? {
        onUpload: async (file) => {
          const [{ compressImageToWebP, CHARACTER_AVATAR_PRESET }, { saveNpcPicture }] = await Promise.all([import('../../../lib/images/compressor'), import('../../../lib/npcs/pictureStore')]);
          onStored({ card: await saveNpcPicture(record, card, (await compressImageToWebP(file, CHARACTER_AVATAR_PRESET)).blob, keys, identity) });
        },
        onCrop: async (path, crops) => {
          const [{ changeNpcCard }, { withCrops }] = await Promise.all([import('../../../lib/npcs/profileStore'), import('../../../lib/npcs/pictureStore')]);
          onStored({ card: await changeNpcCard(record, card, (stored) => withCrops(stored, path, crops), keys, identity) });
        },
        onRemove: async () => onStored({ card: await (await import('../../../lib/npcs/pictureStore')).removeNpcPicture(record, card, keys, identity) }),
      }
    : null;

  const head = ({ about = '', ...parts }: HeadParts) => (
    <NpcHead
      names={{ name: storedName, role }}
      about={about}
      portrait={<NpcPicture card={card.value} actions={pictureActions} dictionary={dictionary} />}
      leading={!isDm && leads(record, identity)}
      actions={actions}
      parts={parts}
      dictionary={dictionary}
    />
  );
  const shared: NpcSheetProps = {
    name,
    userId: identity.userId,
    lang,
    dictionary,
    content,
    labels,
    inventory,
    story: story && { ...story.value, fields: { ...story.value.fields, secrets: secret ?? '' } },
    persona: {
      notesHint: t.statBlock.notesHint,
      story: (
        <NpcStory
          story={story?.value ?? null}
          secret={secret}
          onSave={
            isDm && story
              ? async (field, edit) => {
                  if (field === 'secrets') {
                    await (await import('../../../lib/npcs/secretStore')).saveNpcSecret(campaignId, record.id, { ...edit, text: edit.text.trim(), fromSheet: story.value.fields.secrets }, keys, identity);
                    onStored({ secret: edit.text.trim() });
                  } else onStored({ story: await (await import('../../../lib/npcs/profileStore')).saveNpcStoryField(record, story, field, edit, keys, identity) });
                }
              : null
          }
          edits={edits}
          setEdits={setEdits}
          dictionary={dictionary}
        />
      ),
    },
    portrait: <PortraitImage portrait={portrait} art={art} alt={formatMessage(dictionary.characters.card.portraitAlt, { name })} tall />,
    top: (saving) => (
      <div className="realm-sheet-back flex items-center justify-between gap-3">
        {back}
        {saving && (
          <span className="flex items-center gap-1.5 text-2xs text-fg-muted" role="status">
            <Icon name="loader" className="animate-spin" />
            {dictionary.characters.play.saving}
          </span>
        )}
      </div>
    ),
    head,
  };

  return (
    <div className="space-y-6">
      <FormerNote rows={loaded.former} isDm={isDm} doubts={loaded.doubts} />
      {isDm && unread && <Alert tone="warning">{dictionary.npcPage.valuesUnread}</Alert>}
      {playing && loaded.statBlock ? (
        <NpcBlockSheet {...shared} npcId={record.id} sheet={loaded.statBlock.sheet} handle={loaded.statBlock.handle} blockStore={isDm ? blockStore : null} onRefused={onChanged} state={loaded.statBlock.state} stateDamaged={loaded.statBlock.stateDamaged} keyVersion={record.keyVersion} store={storeBlock} rebase={rebase.statBlock} editHref={editHref} notice={changed && leaveTemplate && <NpcTemplateNotice template={labels.text(changed.name)} onLeave={leaveTemplate} onCompare={() => setDialog('template')} dictionary={dictionary} />} />
      ) : playing && loaded.sheet ? (
        <NpcBuildSheet {...shared} opened={{ sheet: loaded.sheet.value, story: shared.story, state: loaded.state, stateDamaged: loaded.stateDamaged }} keyVersion={record.keyVersion} store={storeBuild} rebase={rebase.build} spellsAfterRest={!isDm && spellsAfterRest} restsForPlayer={isDm && spellsAfterRest && settings.canPlay && settings.controllerId !== null} />
      ) : (
        <NpcPlainSheet {...shared} carried={carried} />
      )}
      {dialog === 'values' && (
        <NpcValuesDialog
          name={name}
          current={settings.combat}
          hasValues={hasValues || unread}
          unread={unread}
          hrefs={hrefs}
          onNone={async () => void (await act(() => setNpcCombat(record, 'none'), formatMessage(dictionary.npcPage.valuesRemoved, { name })))}
          onClose={closeDialog}
          dictionary={dictionary}
        />
      )}
      {dialog === 'template' && template && loaded.statBlock && (
        <NpcTemplateDialog
          name={name}
          sheet={loaded.statBlock.sheet}
          origin={template.base.ref}
          library={loaded.library}
          onLeave={leaveTemplate}
          onTake={async (given) => {
            const { handle } = loaded.statBlock!;
            const { giveNpcValues } = await import('../../../lib/npcs/giveStore');
            if (await act(() => giveNpcValues(record, given, { handle }, false, list, keys, identity), formatMessage(dictionary.npcPage.templateTaken, { name }))) closeDialog();
          }}
          onClose={closeDialog}
          lang={lang}
          dictionary={dictionary}
        />
      )}
      {dialog === 'assign' && (
        <NpcAssignDialog record={record} identity={identity} lang={lang} onSave={(userId, canPlay) => act(() => assignNpc(record, userId, canPlay, list, keys, identity), t.assigned)} onClose={closeDialog} dictionary={dictionary} />
      )}
    </div>
  );
}

export default withRules(NpcPage);
