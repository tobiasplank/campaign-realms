/**
 * @-mentions in islands (phase M): the directory of what the reader can
 * mention and resolve, the chip with its preview card, the details drawer
 * and the picker. Names are resolved from what the reader can open; a
 * mention of something hidden shows "unknown".
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import DetailDrawer from '../base/DetailDrawer';
import Icon, { type IconName } from '../base/Icon';
import { useSheetHref } from '../character/SheetLink';
import SearchField from '../base/SearchField';
import { later } from '../base/Later';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/codex';
import '../../i18n/parts/npcs';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { characterNames } from '../../lib/campaign/characterCards';
import type { SrdIndexEntry, ResolvedEntry } from '../../lib/campaignContent/resolve';
import { localize } from '../../lib/srd/content';
import { matchesKind, worldPath, type WorldGraph } from '../../lib/world';
import { wikiCode } from '../../lib/wiki/graph';
import { loadQuests } from '../../lib/quests';
import { formatMessage } from '../../lib/ui/format';
import { parseMentionRef, splitMentions } from '../../lib/mentions';
import type { VeilHints } from '../../lib/textFragments/fragment';
import Veil from '../codex/Veil';
import { compareLabels } from '../../lib/ui/collate';
import { fetchSrdNames } from '../../lib/srd/client';
import { fetchNpcs, openNpcSection } from '../../lib/npcs/client';

/** Only the details of SRD entries need it, and it brings the character sheet */
const EntryPicture = later(() => import('../content/EntryPicture'));
const EntryDetail = later(() => import('../content/EntryDetail'), { spinner: true });

export const MENTION_GROUPS = ['place', 'group', 'person', 'character', 'quest', 'monster', 'spell', 'item'] as const;
export type MentionGroup = (typeof MENTION_GROUPS)[number];

export const MENTION_ICONS: Record<MentionGroup, IconName> = {
  place: 'map-pin',
  group: 'users',
  person: 'user',
  character: 'user-check',
  quest: 'scroll-text',
  monster: 'skull',
  spell: 'wand',
  item: 'backpack',
};

export interface MentionTarget {
  ref: string;
  group: MentionGroup;
  name: string;
  /** Breadcrumb, challenge rating, spell level */
  detail: string;
  summary?: string;
}

type Labels = TranslationDictionary['mentions'];

export interface MentionDirectory {
  targets: MentionTarget[];
  resolve: (ref: string) => MentionTarget | null;
  /** SRD names load on first use of the picker */
  loadSrd: () => void;
  srdState: 'idle' | 'loading' | 'ready' | 'failed';
  graph: WorldGraph | null;
  codexHref: string | null;
  questsHref: string | null;
  lang: string;
  dictionary: TranslationDictionary;
  /** Names of NPCs that were player characters when a text mentioned them; loaded only when such a mention shows */
  npcState: 'waiting' | 'idle' | 'loaded';
  loadNpcs: () => void;
}

const MentionContext = createContext<MentionDirectory | null>(null);

export function MentionProvider({ value, children }: { value: MentionDirectory; children: ReactNode }) {
  return <MentionContext.Provider value={value}>{children}</MentionContext.Provider>;
}

export const useMentions = (): MentionDirectory | null => useContext(MentionContext);

let srdCache: Promise<SrdIndexEntry[]> | null = null;
function fetchSrdIndex(): Promise<SrdIndexEntry[]> {
  srdCache ??= fetchSrdNames().catch((err) => {
      srdCache = null;
      throw err;
    });
  return srdCache;
}

interface DirectoryInput {
  campaignId: string;
  keys: CampaignKeys | null;
  identity: Identity;
  lang: string;
  dictionary: TranslationDictionary;
  records: readonly CampaignCharacterRecord[];
  graph: WorldGraph | null;
  /** Quest module on: quests can be mentioned */
  quests: boolean;
  codexHref: string | null;
  questsHref: string | null;
  /** Names the caller already knows (skips opening the cards again) */
  characterNames?: ReadonlyMap<string, string>;
}

/** Builds the directory of an island from the world graph, the character cards, quests and SRD names */
export function useMentionDirectory(input: DirectoryInput): MentionDirectory {
  const { campaignId, keys, identity, lang, dictionary, graph } = input;
  const t = dictionary.mentions;
  const [characters, setCharacters] = useState<ReadonlyMap<string, string>>(input.characterNames ?? new Map());
  const [charactersReady, setCharactersReady] = useState(input.characterNames !== undefined);
  const [npcs, setNpcs] = useState<ReadonlyMap<string, string>>(new Map());
  const [npcsAsked, setNpcsAsked] = useState(false);
  const [quests, setQuests] = useState<{ id: string; title: string; summary: string }[]>([]);
  const [srd, setSrd] = useState<SrdIndexEntry[]>([]);
  const [srdState, setSrdState] = useState<MentionDirectory['srdState']>('idle');

  useEffect(() => {
    if (input.characterNames) {
      setCharacters(input.characterNames);
      return;
    }
    let active = true;
    characterNames(campaignId, input.records, identity)
      .then((names) => {
        if (!active) return;
        setCharacters(names);
        setCharactersReady(true);
      })
      .catch((err) => console.warn('[mentions] Opening character cards failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, input.records, identity, input.characterNames]);

  useEffect(() => {
    if (!input.quests || !keys) return;
    let active = true;
    loadQuests(campaignId, keys, identity)
      .then((loaded) => active && setQuests(loaded.map((quest) => ({ id: quest.id, title: quest.payload.title, summary: quest.payload.summary }))))
      .catch((err) => console.warn('[mentions] Loading quests failed:', err));
    return () => {
      active = false;
    };
  }, [input.quests, keys, campaignId, identity]);

  const loadSrd = useCallback(() => {
    if (srdState === 'loading' || srdState === 'ready') return;
    setSrdState('loading');
    fetchSrdIndex()
      .then((entries) => {
        setSrd(entries);
        setSrdState('ready');
      })
      .catch((err) => {
        console.warn('[mentions] Loading SRD names failed:', err);
        setSrdState('failed');
      });
  }, [srdState]);

  const loadNpcs = useCallback(() => {
    if (npcsAsked || !keys) return;
    setNpcsAsked(true);
    (async () => {
      const list = await fetchNpcs(campaignId);
      const names = new Map<string, string>();
      for (const record of list.records) {
        const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
        if (card?.ok) names.set(record.id, card.value.name);
      }
      setNpcs(names);
    })().catch((err) => console.warn('[mentions] Loading NPC names failed:', err));
  }, [npcsAsked, keys, campaignId, identity]);

  const targets = useMemo(() => {
    const list: MentionTarget[] = [];
    for (const node of graph?.nodes ?? []) {
      const group: MentionGroup = matchesKind(node.payload.type, 'group') ? 'group' : matchesKind(node.payload.type, 'person') ? 'person' : 'place';
      const path = worldPath(graph!, node.id)
        .slice(0, -1)
        .map((item) => item.payload.title)
        .join(' > ');
      const type = dictionary.codex.types[node.payload.type];
      list.push({ ref: `world:${node.id}`, group, name: node.payload.title, detail: path ? formatMessage(t.inPlace, { type, place: path }) : type, summary: node.payload.summary || undefined });
    }
    for (const [id, name] of characters) list.push({ ref: `character:${id}`, group: 'character', name, detail: t.groups.character });
    for (const quest of quests) list.push({ ref: `quest:${quest.id}`, group: 'quest', name: quest.title, detail: t.groups.quest, summary: quest.summary || undefined });
    for (const entry of srd) {
      if (entry.kind !== 'monster' && entry.kind !== 'spell' && entry.kind !== 'item') continue;
      const name = localize(entry.name, lang, ['en']);
      const detail =
        entry.kind === 'monster' && entry.facts.challengeRating !== undefined
          ? formatMessage(t.challenge, { cr: formatCr(entry.facts.challengeRating) })
          : entry.kind === 'spell' && entry.facts.level !== undefined
            ? entry.facts.level === 0
              ? t.cantrip
              : formatMessage(t.spellLevel, { level: entry.facts.level })
            : t.groups[entry.kind];
      list.push({ ref: `srd:${entry.kind}:${entry.slug}`, group: entry.kind, name, detail });
    }
    return list;
  }, [graph, characters, quests, srd, lang, dictionary, t]);

  const byRef = useMemo(() => new Map(targets.map((target) => [target.ref, target])), [targets]);
  // NPCs are resolved but not offered in the picker
  const resolve = useCallback(
    (ref: string) => {
      const known = byRef.get(ref);
      if (known) return known;
      const name = ref.startsWith('character:') ? npcs.get(ref.slice('character:'.length)) : undefined;
      return name ? { ref, group: 'character' as const, name, detail: dictionary.npcs.npcLabel } : null;
    },
    [byRef, npcs, dictionary],
  );

  return { targets, resolve, loadSrd, srdState, loadNpcs, npcState: npcsAsked ? 'loaded' : charactersReady && keys ? 'idle' : 'waiting', graph, codexHref: input.codexHref, questsHref: input.questsHref, lang, dictionary };
}

const formatCr = (value: number): string => (value === 0.125 ? '1/8' : value === 0.25 ? '1/4' : value === 0.5 ? '1/2' : String(value));

/** Targets matching every word of the query, in one group or all; names starting with the query first */
export function searchMentions(targets: readonly MentionTarget[], query: string, group: MentionGroup | 'all', limit = 40): MentionTarget[] {
  const needle = query.trim().toLowerCase();
  const words = needle.split(/\s+/).filter(Boolean);
  const matches = targets.filter((target) => (group === 'all' || target.group === group) && words.every((word) => target.name.toLowerCase().includes(word)));
  return matches
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(needle)) - Number(!b.name.toLowerCase().startsWith(needle)) || compareLabels(a.name, b.name))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Chip, preview card and details
// ---------------------------------------------------------------------------

/** A mention inside a text: the name with a card on hover and details on click */
export function MentionChip({ refValue }: { refValue: string }) {
  const directory = useMentions();
  const [open, setOpen] = useState(false);
  const target = directory?.resolve(refValue) ?? null;
  const t = directory?.dictionary.mentions;
  // An SRD mention in a text loads the SRD names so it can be shown
  const needsSrd = !target && refValue.startsWith('srd:') && directory?.srdState === 'idle';
  const loadSrd = directory?.loadSrd;
  useEffect(() => {
    if (needsSrd) loadSrd?.();
  }, [needsSrd, loadSrd]);
  // A character nobody plays any more may have become an NPC
  const needsNpcs = !target && refValue.startsWith('character:') && directory?.npcState === 'idle';
  const loadNpcs = directory?.loadNpcs;
  useEffect(() => {
    if (needsNpcs) loadNpcs?.();
  }, [needsNpcs, loadNpcs]);
  if (!directory || !t || !target) {
    return <span className="realm-mention realm-mention--unknown">@{t?.unknown ?? '?'}</span>;
  }
  return (
    <span className="realm-mention-wrap">
      <button type="button" className="realm-mention" onClick={() => setOpen(true)} aria-label={formatMessage(t.openDetails, { name: target.name })}>
        <Icon name={MENTION_ICONS[target.group]} size="1em" />
        {target.name}
      </button>
      <span className="realm-mention-card" aria-hidden="true">
        <span className="block font-semibold text-heading">{target.name}</span>
        <span className="block text-2xs text-fg-muted">{target.detail}</span>
        {target.summary && <span className="mt-1 block line-clamp-3 text-xs text-fg-secondary">{target.summary}</span>}
      </span>
      {open && <MentionDetails target={target} directory={directory} onClose={() => setOpen(false)} />}
    </span>
  );
}

function MentionDetails({ target, directory, onClose }: { target: MentionTarget; directory: MentionDirectory; onClose: () => void }) {
  const t = directory.dictionary.mentions;
  const ref = parseMentionRef(target.ref);
  const sheet = useSheetHref(ref?.kind === 'character' ? ref.id : null);
  let body: ReactNode = <p className="text-sm text-fg-secondary">{target.detail}</p>;
  let entry: ResolvedEntry | null = null;
  if (ref?.kind === 'world') {
    const node = directory.graph?.byId.get(ref.id);
    body = (
      <div className="space-y-3 text-sm">
        <p className="text-fg-secondary">{target.detail}</p>
        {node?.payload.summary ? <p className="whitespace-pre-line text-fg">{node.payload.summary}</p> : <p className="text-fg-muted">{directory.dictionary.world.noSummary}</p>}
        {node?.payload.wikiId && directory.codexHref && (
          <a className="inline-flex items-center gap-1 text-accent hover:underline" href={`${directory.codexHref}?entry=${wikiCode(node.payload.wikiId)}`}>
            <Icon name="book-open" />
            {t.openWiki}
          </a>
        )}
      </div>
    );
  } else if (ref?.kind === 'quest') {
    body = (
      <div className="space-y-3 text-sm">
        {target.summary && <p className="text-fg">{target.summary}</p>}
        {directory.questsHref && (
          <a className="inline-flex items-center gap-1 text-accent hover:underline" href={`${directory.questsHref}?quest=${ref.id}`}>
            <Icon name="scroll-text" />
            {t.openQuest}
          </a>
        )}
      </div>
    );
  } else if (sheet) {
    body = (
      <a className="inline-flex items-center gap-1 text-sm text-accent hover:underline" href={sheet}>
        <Icon name="user-check" />
        {formatMessage(directory.dictionary.characters.card.openNamed, { name: target.name })}
      </a>
    );
  } else if (ref?.kind === 'srd') {
    entry = { key: target.ref, kind: ref.srdKind, source: 'srd', name: { en: target.name }, facts: {}, srdKey: target.ref };
    body = (
      <EntryDetail entry={entry} locale={directory.lang} dictionary={directory.dictionary} />
    );
  }
  return (
    <DetailDrawer open title={target.name} subtitle={t.groups[target.group]} picture={entry && <EntryPicture entry={entry} />} onClose={onClose} closeLabel={t.close}>
      {body}
    </DetailDrawer>
  );
}

/** A plain text with mentions as chips; line breaks kept. `inline`: within a paragraph of the caller */
export function MentionText({ text, className, inline = false }: { text: string; className?: string; inline?: boolean }) {
  if (inline) return <MentionSegments text={text} />;
  return (
    <p className={`whitespace-pre-line ${className ?? ''}`}>
      <MentionSegments text={text} />
    </p>
  );
}

function MentionSegments({ text, depth = 0 }: { text: string; depth?: number }) {
  const segments = useMemo(() => splitMentions(text), [text]);
  return (
    <>
      {segments.map((segment, index) =>
        'ref' in segment ? (
          segment.ref.startsWith('veil:') ? (
            depth === 0 ? <VeilSegment key={index} id={segment.ref.slice('veil:'.length)} /> : null
          ) : (
            <MentionChip key={index} refValue={segment.ref} />
          )
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Secret passages (src/lib/textFragments)
// ---------------------------------------------------------------------------

export interface VeilScope {
  /** Passages the reader can open, by fragment id */
  passages: ReadonlyMap<string, string>;
  /** Hints of veiled passages; ids missing here are hidden */
  hints?: VeilHints;
  /** Accessible name of a veil */
  veilLabel: string;
  /** "Only for ..." of an open passage, for readers who see it */
  secretTitle?: (id: string) => string | undefined;
}

const VeilContext = createContext<VeilScope | null>(null);

/** Passages and veils for the `@[veil:<id>]` tokens of the texts inside */
export function VeilProvider({ value, children }: { value: VeilScope; children: ReactNode }) {
  return <VeilContext.Provider value={value}>{children}</VeilContext.Provider>;
}

function VeilSegment({ id }: { id: string }) {
  const scope = useContext(VeilContext);
  if (!scope) return null;
  const passage = scope.passages.get(id);
  if (passage !== undefined) {
    return (
      <span className="realm-text-secret" title={scope.secretTitle?.(id)}>
        <MentionSegments text={passage} depth={1} />
      </span>
    );
  }
  if (scope.hints && id in scope.hints) return <Veil size={2} block={false} seed={id} hint={scope.hints[id] || undefined} label={scope.veilLabel} />;
  return null;
}

type ReadablePart = { text: string } | { veil: string } | null;

/**
 * A text in the words its reader has, for writing that shows no chips (papers
 * that must be deciphered): names for mentions, open passages, and the token
 * of a veil that carries a hint. `null` is a name or passage that is not theirs.
 */
export function useReadableParts(text: string): readonly ReadablePart[] {
  const directory = useMentions();
  const scope = useContext(VeilContext);
  const parts = useMemo(() => {
    const nameOf = (ref: string): ReadablePart => {
      const name = directory?.resolve(ref)?.name;
      return name === undefined ? null : { text: name };
    };
    return splitMentions(text).flatMap((segment): ReadablePart[] => {
      if (!('ref' in segment)) return [segment];
      if (!segment.ref.startsWith('veil:')) return [nameOf(segment.ref)];
      const id = segment.ref.slice('veil:'.length);
      const passage = scope?.passages.get(id);
      if (passage !== undefined) return splitMentions(passage).map((part) => ('ref' in part ? nameOf(part.ref) : part));
      return scope?.hints && id in scope.hints ? [{ veil: segment.ref }] : [];
    });
  }, [text, directory, scope]);
  const wants = (prefix: string) => parts.includes(null) && splitMentions(text).some((segment) => 'ref' in segment && segment.ref.startsWith(prefix));
  const needsSrd = wants('srd:') && directory?.srdState === 'idle';
  const needsNpcs = wants('character:') && directory?.npcState === 'idle';
  const { loadSrd, loadNpcs } = directory ?? {};
  useEffect(() => {
    if (needsSrd) loadSrd?.();
    if (needsNpcs) loadNpcs?.();
  }, [needsSrd, needsNpcs, loadSrd, loadNpcs]);
  return parts;
}

// ---------------------------------------------------------------------------
// Picker
// ---------------------------------------------------------------------------

interface PickerProps {
  labels: Labels;
  options: MentionTarget[];
  active: number;
  group: MentionGroup | 'all';
  onGroup: (group: MentionGroup | 'all') => void;
  onPick: (target: MentionTarget) => void;
  onHover: (index: number) => void;
  loading: boolean;
  /** Own search field (opened by the button); typing after @ needs none */
  search?: { value: string; onChange: (value: string) => void; onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void };
  listId: string;
}

export function MentionPicker(props: PickerProps) {
  const { labels } = props;
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${props.active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [props.active]);
  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-3 shadow-lg" role="dialog" aria-label={labels.pickerTitle}>
      {props.search && (
        <SearchField label={labels.search} value={props.search.value} onChange={props.search.onChange} placeholder={labels.search} clearLabel={labels.clear} hideLabel onKeyDown={props.search.onKeyDown} />
      )}
      <div className="flex flex-wrap gap-1" role="group" aria-label={labels.filter}>
        {(['all', ...MENTION_GROUPS] as const).map((group) => (
          <button
            key={group}
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => props.onGroup(group)}
            aria-pressed={props.group === group}
            className={`rounded-full border px-2.5 py-0.5 text-2xs font-medium transition-colors ${props.group === group ? 'border-line-accent bg-surface-hover text-accent' : 'border-line-subtle text-fg-secondary hover:bg-surface-hover'}`}
          >
            {group === 'all' ? labels.all : labels.groups[group]}
          </button>
        ))}
      </div>
      {props.options.length === 0 ? (
        <p className="px-1 py-2 text-xs text-fg-muted">{props.loading ? labels.loading : labels.noResults}</p>
      ) : (
        <ul ref={list} id={props.listId} role="listbox" aria-label={labels.pickerTitle} className="max-h-64 space-y-0.5 overflow-y-auto">
          {props.options.map((target, index) => (
            // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- the editor drives the options with arrow keys and Enter (aria-activedescendant)
            <li
              key={target.ref}
              id={`${props.listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === props.active}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => props.onHover(index)}
              onClick={() => props.onPick(target)}
              className={`flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 ${index === props.active ? 'bg-surface-hover' : ''}`}
            >
              <Icon name={MENTION_ICONS[target.group]} className="mt-0.5 text-fg-muted" />
              <span className="min-w-0">
                <span className="block truncate text-sm text-fg">{target.name}</span>
                <span className="block truncate text-2xs text-fg-muted">{target.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-2xs text-fg-faint">{labels.keys}</p>
    </div>
  );
}
