/**
 * One NPC (plan 20261211_plan_phaseP2e_npcs, phase P2e-4): profile and
 * inventory. DM roles edit name, role and story and set what the NPC
 * carries through the distribution wizard; the assigned member reads both.
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import Tabs, { tabPanelProps, type TabItem } from '../../base/Tabs';
import TextField from '../../base/TextField';
import IdentityGate from '../../identity/IdentityGate';
import CoinPurse from '../currency/CoinPurse';
import { itemsText, loadItemLabels } from '../distribution/shared';
import { getTranslations, type Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys, type CampaignKeys } from '../../../lib/campaign/keys';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, Holdings, ItemChange } from '../../../lib/campaign/inventory';
import { fetchInventory, holdingsOf, openInventory } from '../../../lib/campaign/inventoryStore';
import { campaignPlayersPath } from '../../../lib/campaign/dashboard';
import { fetchNpcs, npcCard, openNpcSection, saveNpcSection } from '../../../lib/npcs/client';
import type { NpcListResponse, NpcRecord } from '../../../lib/npcs/wire';
import type { SectionHandle } from '../../../lib/characters/client';
import { SECTION_VERSION, STORY_FIELDS, type CharacterCardSection, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { showToast } from '../../../lib/ui/toast';

export interface NpcPageProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  npcPublicId: string;
  isDm: boolean;
  sources: ContentSource[];
}

type NpcTab = 'profile' | 'inventory';
const TAB_PREFIX = 'npc';
const LIVE = ['campaign_npcs', 'campaign_inventory_entries', 'characters', 'character_key_grants'] as const;
const STORY_INPUTS = ['appearance', 'personality', 'ideals', 'bonds', 'flaws', 'backstory'] as const;
type StoryInput = (typeof STORY_INPUTS)[number];

interface Loaded {
  record: NpcRecord;
  list: NpcListResponse;
  keys: CampaignKeys;
  card: { value: CharacterCardSection; handle: SectionHandle } | null;
  story: { value: CharacterStorySection; handle: SectionHandle } | null;
  holdings: Holdings;
  book: CurrencyBook;
  labelOf: (item: HeldItem | ItemChange) => string;
}

export default function NpcPage(props: NpcPageProps) {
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
  const [tab, setTab] = useState<NpcTab>('profile');
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((value) => value + 1), []);
  useRealtime(campaignId, LIVE, reload, { throttleMs: 1500 });

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded | null> => {
      const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      const record = list.records.find((entry) => entry.publicId === props.npcPublicId);
      if (!record) return null;
      const [card, story, response, { book }, labelOf] = await Promise.all([
        openNpcSection(record, 'card', list, keys, identity),
        openNpcSection(record, 'story', list, keys, identity),
        fetchInventory(campaignId, [record.id], []),
        loadCurrencyBook(campaignId, keys, identity),
        loadItemLabels(campaignId, keys, identity, props.sources, dictionary, lang),
      ]);
      // DM roles read through the DM key, the assigned member as the reader of the NPC
      const { entries } = await openInventory(campaignId, response, isDm ? { kind: 'dm', keys } : { kind: 'owner', identity });
      return {
        record,
        list,
        keys,
        card: card.ok ? { value: card.value, handle: card.handle } : null,
        story: story.ok ? { value: story.value, handle: story.handle } : null,
        holdings: holdingsOf(entries, record.id, book),
        book,
        labelOf,
      };
    })()
      .then((next) => {
        if (!active) return;
        setLoaded(next);
        setState(next && next.card ? 'ready' : 'missing');
      })
      .catch((err) => {
        console.error('[npc] Loading failed:', err);
        if (active) setState('failed');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const { record, card, holdings, book, labelOf } = loaded;
  const tabs: TabItem<NpcTab>[] = [
    { id: 'profile', label: t.tabs.profile, icon: 'user' },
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
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={t.tabs.label} idPrefix={TAB_PREFIX} />

      <div {...tabPanelProps(TAB_PREFIX, 'profile', tab === 'profile')}>
        {tab === 'profile' &&
          (isDm ? (
            <ProfileForm key={`${card.handle.revision}-${loaded.story?.handle.revision ?? 0}`} loaded={loaded} campaignId={campaignId} identity={identity} dictionary={dictionary} onSaved={reload} />
          ) : (
            <ProfileView story={loaded.story?.value ?? null} dictionary={dictionary} />
          ))}
      </div>

      <div {...tabPanelProps(TAB_PREFIX, 'inventory', tab === 'inventory')}>
        {tab === 'inventory' && (
          <div className="space-y-4 rounded-xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-fg-muted max-w-2xl">{isDm ? t.inventoryIntro : t.inventoryIntroPlayer}</p>
              {isDm && (
                <a className="realm-btn realm-btn--secondary realm-btn--sm" href={equipHref}>
                  <Icon name="package" />
                  {t.equip}
                </a>
              )}
            </div>
            {empty ? (
              <p className="text-sm text-fg-muted">{t.inventoryEmpty}</p>
            ) : (
              <div className="space-y-3 text-sm">
                {Object.keys(holdings.coins).length > 0 && <CoinPurse purse={holdings.coins} book={book} labels={dictionary.currencies} lang={lang} />}
                {holdings.items.length > 0 && <p className="text-fg">{itemsText(holdings.items, labelOf, lang)}</p>}
              </div>
            )}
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
  const card = loaded.card!;
  const [name, setName] = useState(card.value.name);
  const [role, setRole] = useState(card.value.classLabel);
  const [story, setStory] = useState<Record<StoryInput, string>>(
    () => Object.fromEntries(STORY_INPUTS.map((field) => [field, loaded.story?.value.fields[field] ?? ''])) as Record<StoryInput, string>,
  );
  const [busy, setBusy] = useState(false);

  const cardChanged = name.trim() !== card.value.name || role.trim() !== card.value.classLabel;
  const storyChanged = STORY_INPUTS.some((field) => story[field].trim() !== (loaded.story?.value.fields[field] ?? ''));

  const save = async () => {
    setBusy(true);
    try {
      if (cardChanged) {
        await saveNpcSection(campaignId, loaded.record.id, 'card', { ...npcCard(name.trim(), role.trim(), card.value.portrait), level: card.value.level }, card.handle, loaded.keys, identity);
      }
      if (storyChanged && loaded.story) {
        const fields = Object.fromEntries(STORY_FIELDS.map((field) => [field, field === 'secrets' ? '' : story[field as StoryInput].trim()])) as CharacterStorySection['fields'];
        await saveNpcSection(campaignId, loaded.record.id, 'story', { version: SECTION_VERSION, fields }, loaded.story.handle, loaded.keys, identity);
      }
      showToast(t.profileSaved);
      onSaved();
    } catch (err) {
      console.error('[npc] Saving failed:', err);
      showToast(t.failedAction, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4 rounded-xl border border-line bg-surface p-5"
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
        {STORY_INPUTS.map((field) => (
          <TextField key={field} label={t[field]} value={story[field]} onChange={(value) => setStory({ ...story, [field]: value })} rows={field === 'backstory' ? 6 : 3} maxLength={4000} />
        ))}
      </div>
      <Button type="submit" variant="primary" icon="check" busy={busy} disabled={!name.trim() || (!cardChanged && !storyChanged)}>
        {t.saveProfile}
      </Button>
    </form>
  );
}
