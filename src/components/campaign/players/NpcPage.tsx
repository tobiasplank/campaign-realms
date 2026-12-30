/**
 * One NPC (plan 20261211_plan_phaseP2e_npcs, phase P2e-4): profile and
 * inventory. DM roles edit name, role and story and set what the NPC
 * carries through the distribution wizard; the assigned member reads both.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { later } from '../../base/Later';
import { withRules } from '../../base/withRules';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import Tabs, { tabPanelProps, type TabItem } from '../../base/Tabs';
import TextField from '../../base/TextField';
import IdentityGate from '../../identity/IdentityGate';
import PurseView from '../currency/PurseView';
import { itemTexts, type ItemTexts } from '../distribution/shared';
import SegmentedControl from '../../base/SegmentedControl';
import { createRulesLabels } from '../../character/labels';
import { useInventoryLedger } from '../../character/useInventoryLedger';
import { useCampaignSheet } from '../../character/useCampaignSheet';
import { PlaySession, PlayableSheet, type PlayOpened } from '../../play/PlayableSheet';
import type { PlayStateWriter } from '../../play/usePlayState';
import { npcRebase } from './npcPlayState';
import { loadCampaignContext } from '../../../lib/characters/campaignContext';
import { commonerContentSources } from '../../../lib/campaignContent/characterContent';
import { createRulesContent, type RulesContent } from '../../../lib/rules/srd521/content';
import { deriveCharacterSheet } from '../../../lib/rules/srd521/derive';
import type { CharacterPlayState } from '../../../lib/play/state';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import '../../../i18n/parts/items';
import '../../../i18n/parts/npcs';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { Holdings } from '../../../lib/campaign/inventory';
import { fetchInventory, holdingsOf, openInventory } from '../../../lib/campaign/inventoryStore';
import { textBoardPath } from '../../../lib/campaign/invites';
import { campaignPlayersPath } from '../../../lib/campaign/paths';
import { fetchNpcs, openNpcSection, openNpcSectionWith } from '../../../lib/npcs/client';
import { saveNpcSection, setNpcCombat } from '../../../lib/npcs/saving';
import { parseNpcStatBlockPlay, parseNpcStatBlockSheet, type NpcStatBlockPlay, type NpcStatBlockSheet } from '../../../lib/npcs/statBlock';
import type { NpcCombat, NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import { NPC_SECRET_MAX, withSheetText } from '../../../lib/npcs/secret';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import { SECTION_VERSION, STORY_FIELDS, type CharacterCardSection, type CharacterSheetSection, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { showToast } from '../../../lib/ui/toast';
import { activeStages } from '../../../lib/items/conditions';
import { loadConditionSettings } from '../../../lib/items/conditionStore';

const HeldItems = later(() => import('../distribution/HeldItems'));
// Only named persons who fight with a stat block show it
const NpcStatBlockPlayCard = later(() => import('./NpcStatBlockPlay'), { spinner: true });

export interface NpcPageProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  npcPublicId: string;
  isDm: boolean;
  sources: ContentSource[];
}

type NpcTab = 'profile' | 'sheet' | 'inventory';
const NPC_TABS: readonly NpcTab[] = ['profile', 'sheet', 'inventory'];
const TAB_PREFIX = 'npc';
const LIVE = ['campaign_npcs', 'campaign_inventory_entries', 'characters', 'character_key_grants'] as const;
const STORY_INPUTS = ['appearance', 'personality', 'ideals', 'bonds', 'flaws', 'backstory'] as const;
type StoryInput = (typeof STORY_INPUTS)[number] | 'secrets';

interface Loaded {
  record: NpcRecord;
  list: NpcListResponse;
  keys: CampaignKeys;
  card: { value: CharacterCardSection; handle: SectionHandle } | null;
  story: { value: CharacterStorySection; handle: SectionHandle } | null;
  /** What only DM roles note; null for the assigned member and while it can't be read */
  secret: string | null;
  sheet: { value: CharacterSheetSection; handle: SectionHandle } | null;
  state: { value: CharacterPlayState; handle: SectionHandle } | null;
  stateDamaged: boolean;
  /** The sheet and play state when the NPC fights with a stat block */
  statBlock: { sheet: NpcStatBlockSheet; state: { value: NpcStatBlockPlay; handle: SectionHandle } | null; stateDamaged: boolean } | null;
  content: RulesContent;
  holdings: Holdings;
  book: CurrencyBook;
  texts: ItemTexts;
}

function NpcPage(props: NpcPageProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => <Inner {...props} identity={identity} dictionary={dictionary} />}
    </IdentityGate>
  );
}

function Inner(props: NpcPageProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const { campaignId, identity, dictionary, lang, isDm } = props;
  const t = dictionary.npcs;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [state, setState] = useState<'loading' | 'missing' | 'failed' | 'ready'>('loading');
  const [tab, setTab] = useState<NpcTab>(() => {
    const requested = new URLSearchParams(window.location.search).get('tab');
    return NPC_TABS.find((candidate) => candidate === requested) ?? 'profile';
  });
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((value) => value + 1), []);
  useRealtime(campaignId, LIVE, reload, { throttleMs: 1500 });

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded | null> => {
      const secrets = isDm ? await import('../../../lib/npcs/secretStore') : null;
      const [list, keys] = secrets
        ? await ensureCampaignKeys(campaignId, identity).then(async (keys) => [await secrets.fetchSettledNpcs(campaignId, props.npcPublicId, keys, identity), keys] as const)
        : await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const record = list.records.find((entry) => entry.publicId === props.npcPublicId);
      if (!record) return null;
      // The sheet and play state hold class levels or a stat block, as the combat kind says
      const statBlockKind = record.settings.combat === 'statblock';
      const [card, story, sheet, playState, blockSheet, blockState, response, { book }, context, conditions, note] = await Promise.all([
        openNpcSection(record, 'card', list, keys, identity),
        openNpcSection(record, 'story', list, keys, identity),
        statBlockKind ? null : openNpcSection(record, 'sheet', list, keys, identity),
        statBlockKind ? null : openNpcSection(record, 'state', list, keys, identity),
        statBlockKind ? openNpcSectionWith(record, 'sheet', parseNpcStatBlockSheet, list, keys, identity) : null,
        statBlockKind ? openNpcSectionWith(record, 'state', parseNpcStatBlockPlay, list, keys, identity) : null,
        fetchInventory(campaignId, [record.id], []),
        loadCurrencyBook(campaignId, keys, identity),
        loadCampaignContext(campaignId, keys, identity),
        loadConditionSettings(campaignId, keys, identity)
          .then((loaded) => loaded.settings)
          .catch(() => null),
        secrets?.loadNpcSecret(campaignId, record.id, keys, identity).catch((err: unknown) => {
          console.error('[npc] Opening the note failed:', err instanceof Error ? err.name : 'unknown');
          return null;
        }) ?? null,
      ]);
      const content = createRulesContent(
        // NPCs are DM content: every campaign option counts as unlocked, as for commoners
        commonerContentSources(props.sources, context.library.ruleset.manifest, context.library.entries, context.revisions),
      );
      // DM roles read through the DM key, the assigned member as the reader of the NPC
      const { entries } = await openInventory(campaignId, response, isDm ? { kind: 'dm', keys } : { kind: 'owner', identity });
      return {
        record,
        list,
        keys,
        card: card.ok ? { value: card.value, handle: card.handle } : null,
        story: story.ok ? { value: story.value, handle: story.handle } : null,
        // A text that could not be moved yet stands in the story
        secret: note === null ? null : withSheetText(note, story.ok ? story.value.fields.secrets : ''),
        sheet: sheet?.ok ? { value: sheet.value, handle: sheet.handle } : null,
        state: playState?.ok ? { value: playState.value, handle: playState.handle } : null,
        stateDamaged: playState ? !playState.ok && playState.reason === 'damaged' : false,
        statBlock: blockSheet?.ok
          ? {
              sheet: blockSheet.value,
              state: blockState?.ok ? { value: blockState.value, handle: blockState.handle } : null,
              stateDamaged: blockState ? !blockState.ok && blockState.reason === 'damaged' : false,
            }
          : null,
        content,
        // NPCs with a build start with its equipment, as their inventory tab shows it
        holdings: holdingsOf(entries, record.id, book, sheet?.ok ? deriveCharacterSheet(sheet.value.build, content).equipment : undefined, conditions),
        book,
        texts: itemTexts(content, createRulesLabels(dictionary, lang, content), activeStages(conditions), dictionary),
      };
    })()
      .then((next) => {
        if (!active) return;
        setLoaded(next);
        setState(next && next.card ? 'ready' : 'missing');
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

  const backHref = `${campaignPlayersPath(props.campaignPublicId)}?tab=npcs`;
  const back = (
    <a className="realm-btn realm-btn--ghost realm-btn--sm" href={backHref}>
      <Icon name="arrow-left" />
      {t.back}
    </a>
  );

  if (state === 'failed') return <div className="space-y-4">{back}<Alert tone="danger">{t.failed}</Alert></div>;
  if (state === 'missing') return <div className="space-y-4">{back}<Alert tone="warning">{t.notFound}</Alert></div>;
  if (!loaded || !loaded.card) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }

  const { record, card, holdings, book, texts } = loaded;
  // The assigned member plays the sheet only with play permission (and then holds its key)
  const showSheet = isDm || (record.settings.canPlay && record.settings.controllerId === identity.userId && (loaded.sheet !== null || loaded.statBlock !== null));
  const activeTab: NpcTab = tab === 'sheet' && !showSheet ? 'profile' : tab;
  const tabs: TabItem<NpcTab>[] = [
    { id: 'profile', label: t.tabs.profile, icon: 'user' },
    ...(showSheet ? [{ id: 'sheet' as const, label: t.tabs.sheet, icon: 'swords' as const }] : []),
    { id: 'inventory', label: t.tabs.inventory, icon: 'package' },
  ];
  const empty = Object.keys(holdings.coins).length === 0 && holdings.items.length === 0;
  const equipHref = `${campaignPlayersPath(props.campaignPublicId)}/distribute?npc=${record.id}`;

  return (
    <div className="space-y-6">
      {back}
      <header className="space-y-1">
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-heading">{card.value.name || t.unnamed}</h1>
        {card.value.classLabel && <p className="text-sm text-fg-secondary">{card.value.classLabel}</p>}
      </header>
      <Tabs tabs={tabs} value={activeTab} onChange={setTab} label={t.tabs.label} idPrefix={TAB_PREFIX} />

      <div {...tabPanelProps(TAB_PREFIX, 'profile', activeTab === 'profile')}>
        {activeTab === 'profile' &&
          (isDm ? (
            <ProfileForm loaded={loaded} campaignId={campaignId} identity={identity} dictionary={dictionary} onSaved={reload} />
          ) : (
            <ProfileView story={loaded.story?.value ?? null} dictionary={dictionary} />
          ))}
      </div>

      {showSheet && (
        <div {...tabPanelProps(TAB_PREFIX, 'sheet', activeTab === 'sheet')}>
          {activeTab === 'sheet' && (
            <NpcSheetTab
              loaded={loaded}
              campaignId={campaignId}
              campaignPublicId={props.campaignPublicId}
              identity={identity}
              isDm={isDm}
              dictionary={dictionary}
              lang={lang}
              onChanged={reload}
            />
          )}
        </div>
      )}

      <div {...tabPanelProps(TAB_PREFIX, 'inventory', activeTab === 'inventory')}>
        {activeTab === 'inventory' && (
          <div className="space-y-4 rounded-xl border border-line realm-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg-muted max-w-2xl">{isDm ? t.inventoryIntro : t.inventoryIntroPlayer}</p>
              {isDm && (
                <a className="realm-btn realm-btn--secondary realm-btn--sm" href={equipHref}>
                  <Icon name="package" />
                  {t.equip}
                </a>
              )}
            </div>
            {empty && <p className="text-sm text-fg-muted">{t.inventoryEmpty}</p>}
            {Object.keys(holdings.coins).length > 0 && <PurseView coins={holdings.coins} book={book} labels={dictionary.currencies} lang={lang} />}
            <HeldItems items={holdings.items} texts={texts} book={book} dictionary={dictionary} lang={lang} />
          </div>
        )}
      </div>
    </div>
  );
}

function ProfileView({ story, dictionary }: { story: CharacterStorySection | null; dictionary: TranslationDictionary }) {
  const t = dictionary.npcs;
  const filled = STORY_INPUTS.filter((field) => story?.fields[field]?.trim());
  if (filled.length === 0) return <p className="text-sm text-fg-muted">{t.noStory}</p>;
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {filled.map((field) => (
        <div key={field} className={`space-y-1 rounded-xl border border-line bg-surface p-4 ${field === 'backstory' ? 'sm:col-span-2' : ''}`}>
          <dt className="text-xs font-semibold text-fg-secondary">{t[field]}</dt>
          <dd className="whitespace-pre-line text-sm text-fg">{story?.fields[field]}</dd>
        </div>
      ))}
    </dl>
  );
}

const storyTexts = (loaded: Pick<Loaded, 'story'>) => Object.fromEntries(STORY_INPUTS.map((field) => [field, loaded.story?.value.fields[field] ?? ''])) as Record<(typeof STORY_INPUTS)[number], string>;

/**
 * Card, story and notes are saved one by one. Each remembers what it was
 * typed over (`base`): a part without changes follows what others save, one
 * with changes stays as typed, and saving it is refused when others were
 * faster.
 */
function ProfileForm({
  loaded,
  campaignId,
  identity,
  dictionary,
  onSaved,
}: {
  loaded: Loaded;
  campaignId: string;
  identity: Identity;
  dictionary: TranslationDictionary;
  onSaved: () => void;
}) {
  const t = dictionary.npcs;
  const [base, setBase] = useState<Pick<Loaded, 'card' | 'story' | 'secret'>>(loaded);
  const card = base.card!;
  const [name, setName] = useState(card.value.name);
  const [role, setRole] = useState(card.value.classLabel);
  const [story, setStory] = useState<Record<StoryInput, string>>(() => ({ ...storyTexts(loaded), secrets: loaded.secret ?? '' }));
  // Secrets come only with a player character that became an NPC (FB-18)
  const inputs: readonly StoryInput[] = base.secret ? STORY_FIELDS : STORY_INPUTS;
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);

  const cardChanged = name.trim() !== card.value.name || role.trim() !== card.value.classLabel;
  const secretChanged = base.secret !== null && story.secrets.trim() !== base.secret.trim();
  const storyChanged = STORY_INPUTS.some((field) => story[field].trim() !== (base.story?.value.fields[field] ?? ''));

  useEffect(() => {
    if (busy) return;
    setBase((before) => ({ card: cardChanged ? before.card : loaded.card, story: storyChanged ? before.story : loaded.story, secret: secretChanged ? before.secret : loaded.secret }));
    if (!cardChanged) {
      setName(loaded.card!.value.name);
      setRole(loaded.card!.value.classLabel);
    }
    setStory((typed) => ({ ...typed, ...(storyChanged ? {} : storyTexts(loaded)), ...(secretChanged ? {} : { secrets: loaded.secret ?? '' }) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what was loaded anew is taken over, never while somebody types
  }, [loaded]);

  const save = async () => {
    setBusy(true);
    setConflict(false);
    try {
      if (secretChanged) {
        const text = story.secrets.trim();
        const { saveNpcSecret } = await import('../../../lib/npcs/secretStore');
        await saveNpcSecret(campaignId, loaded.record.id, { shown: base.secret ?? '', text, fromSheet: base.story?.value.fields.secrets }, loaded.keys, identity);
        setBase((before) => ({ ...before, secret: text }));
      }
      if (cardChanged) {
        const value = { ...card.value, name: name.trim(), classLabel: role.trim() };
        const handle = await saveNpcSection(campaignId, loaded.record.id, 'card', value, card.handle, loaded.keys, identity);
        setBase((before) => ({ ...before, card: { value, handle } }));
      }
      if (storyChanged && base.story) {
        // The secrets field stays as it is: only secretStore.ts empties it, once its text is stored elsewhere
        const fields = { ...base.story.value.fields, ...Object.fromEntries(STORY_INPUTS.map((field) => [field, story[field].trim()])) };
        const value: CharacterStorySection = { ...base.story.value, version: SECTION_VERSION, fields };
        const handle = await saveNpcSection(campaignId, loaded.record.id, 'story', value, base.story.handle, loaded.keys, identity);
        setBase((before) => ({ ...before, story: { value, handle } }));
      }
      showToast(t.profileSaved);
      onSaved();
    } catch (err) {
      console.error('[npc] Saving failed:', err);
      if ((err instanceof Error && err.name === 'NpcSecretChanged') || (err instanceof CharacterApiError && err.status === 409)) setConflict(true);
      else showToast(t.failedAction, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-xl border border-line realm-surface p-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.name} value={name} onChange={setName} required maxLength={80} />
        <TextField label={t.role} value={role} onChange={setRole} hint={t.roleHint} maxLength={80} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {inputs.map((field) => (
          <TextField key={field} label={t[field]} value={story[field]} onChange={(value) => setStory({ ...story, [field]: value })} rows={field === 'backstory' ? 6 : 3} maxLength={field === 'secrets' ? NPC_SECRET_MAX : 4000} />
        ))}
        {base.secret === null && (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-fg-secondary">{t.secrets}</p>
            <p className="text-sm text-fg-muted">{t.locked}</p>
          </div>
        )}
      </div>
      {conflict && <Alert tone="warning">{t.changedMeanwhile}</Alert>}
      <Button type="submit" variant="primary" icon="check" busy={busy} disabled={!name.trim() || (!cardChanged && !storyChanged && !secretChanged)}>
        {t.saveProfile}
      </Button>
    </form>
  );
}

/**
 * Combat sheet of the NPC. DM roles choose how it fights and build the sheet
 * with class levels; the sheet plays like a character's (hit points, rests,
 * rolls), with the play state sealed into the NPC's `state` section.
 */
function NpcSheetTab({
  loaded,
  campaignId,
  campaignPublicId,
  identity,
  isDm,
  dictionary,
  lang,
  onChanged,
}: {
  loaded: Loaded;
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  isDm: boolean;
  dictionary: TranslationDictionary;
  lang: Locale;
  onChanged: () => void;
}) {
  const t = dictionary.npcs;
  const { record, content } = loaded;
  const [busy, setBusy] = useState(false);
  const sheetHref = `${campaignPlayersPath(campaignPublicId)}/npcs/${record.publicId}/sheet`;
  const references = loaded.sheet?.value.references;
  const labels = useMemo(() => createRulesLabels(dictionary, lang, content, references), [dictionary, lang, content, references]);
  const inventory = useInventoryLedger(campaignId, record.id, identity, lang, isDm ? 'dm' : 'owner', isDm, textBoardPath(campaignPublicId));
  const sheet = useCampaignSheet(loaded.sheet?.value.build ?? null, content, inventory);
  const store = useCallback<PlayStateWriter>(
    (value, handle) => saveNpcSection(campaignId, record.id, 'state', value, handle, loaded.keys, identity),
    [campaignId, record.id, loaded.keys, identity],
  );
  const storeStatBlock = useCallback<PlayStateWriter<NpcStatBlockPlay>>(
    (value, handle) => saveNpcSection(campaignId, record.id, 'state', value, handle, loaded.keys, identity),
    [campaignId, record.id, loaded.keys, identity],
  );
  // What another member stored (a rest, damage a fight booked) goes under the changes made here
  const newest = useRef(loaded);
  newest.current = loaded;
  const rebase = useMemo(() => npcRebase(() => newest.current, identity), [identity]);
  const statBlockHref = `${campaignPlayersPath(campaignPublicId)}/npcs/${record.publicId}/statblock`;

  const chooseCombat = async (combat: NpcCombat) => {
    setBusy(true);
    try {
      await setNpcCombat(record, combat);
      onChanged();
    } catch (err) {
      console.error('[npc] Changing the combat kind failed:', err);
      showToast(t.failedAction, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const combat = record.settings.combat;
  const story = loaded.story && { ...loaded.story.value, fields: { ...loaded.story.value.fields, secrets: loaded.secret ?? '' } };
  const opened: PlayOpened = { sheet: loaded.sheet?.value ?? null, story, state: loaded.state, stateDamaged: loaded.stateDamaged };
  const name = loaded.card?.value.name || t.unnamed;

  return (
    <div className="space-y-5">
      {isDm && (
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-line-subtle bg-surface-sunken p-4">
          <div className="space-y-2">
            <p className="text-sm font-semibold text-fg">{t.combatLabel}</p>
            <SegmentedControl
              label={t.combatLabel}
              value={combat}
              onChange={(next) => void chooseCombat(next)}
              options={[
                { value: 'none', label: t.combat.none },
                { value: 'build', label: t.combat.build },
                { value: 'statblock', label: t.combat.statblock },
              ]}
            />
            <p className="text-2xs text-fg-muted">{t.combatHint}</p>
          </div>
          {combat === 'build' && (
            <a className={`realm-btn realm-btn--${loaded.sheet ? 'secondary' : 'primary'} realm-btn--sm${busy ? ' pointer-events-none opacity-60' : ''}`} href={sheetHref}>
              <Icon name={loaded.sheet ? 'pencil' : 'plus'} />
              {loaded.sheet ? t.sheetEdit : t.sheetCreate}
            </a>
          )}
          {combat === 'statblock' && (
            <a className={`realm-btn realm-btn--${loaded.statBlock ? 'secondary' : 'primary'} realm-btn--sm${busy ? ' pointer-events-none opacity-60' : ''}`} href={statBlockHref}>
              <Icon name={loaded.statBlock ? 'pencil' : 'plus'} />
              {loaded.statBlock ? t.statBlock.edit : t.statBlock.create}
            </a>
          )}
        </div>
      )}
      {combat === 'none' && isDm && <p className="text-sm text-fg-muted">{t.noCombat}</p>}
      {combat === 'build' && !loaded.sheet && <p className="text-sm text-fg-muted">{t.noSheet}</p>}
      {combat === 'statblock' && !loaded.statBlock && <p className="text-sm text-fg-muted">{t.statBlock.none}</p>}
      {combat === 'statblock' && loaded.statBlock && (
        <NpcStatBlockPlayCard
          name={name}
          sheet={loaded.statBlock.sheet}
          state={loaded.statBlock.state}
          stateDamaged={loaded.statBlock.stateDamaged}
          keyVersion={record.keyVersion}
          writable
          store={storeStatBlock}
          rebase={rebase.statBlock}
          userId={identity.userId}
          dictionary={dictionary}
          lang={lang}
        />
      )}
      {combat === 'build' && loaded.sheet && sheet && (
        <PlaySession lang={lang} keyVersion={record.keyVersion} writable store={store} rebase={rebase.build} heard={loaded.state?.handle.revision ?? null} userId={identity.userId} opened={opened} sheet={sheet} sheetRevision={null} content={content} dictionary={dictionary} name={name} dropOwnXp={false}>
          {(session) => <PlayableSheet session={session} opened={opened} content={content} labels={labels} dictionary={dictionary} lang={lang} userId={identity.userId} inventory={inventory} />}
        </PlaySession>
      )}
    </div>
  );
}

export default withRules(NpcPage);
