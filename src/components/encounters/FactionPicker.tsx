/**
 * Chooses a faction for an encounter (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): the
 * organizations of the world with the first open picture of their codex
 * article, and the adventuring parties with theirs, or a new one. What
 * players don't see in the world starts hidden, and its picture with it.
 */
import { useEffect, useMemo, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import SearchField from '../base/SearchField';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/codex';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { fetchCampaignContent, openCampaignContent } from '../../lib/campaignContent/client';
import { WIKI_CONTENT } from '../../lib/wiki/kinds';
import type { Identity } from '../../lib/crypto/identity';
import { becomesOurs, type FactionSource } from '../../lib/encounters/factionDraft';
import { FACTION_TONES, type PreparedFaction } from '../../lib/encounters/factions';
import type { PreparedParticipant } from '../../lib/encounters/prepared';
import type { SlideImage } from '../../lib/encounters/slideImage';
import { formatMessage } from '../../lib/ui/format';
import { matchesKind, searchWorld, worldPath, worldRef, type WorldGraph } from '../../lib/world';
import type { PartyData } from '../campaign/workspace/CampaignParties';
import FactionBadge from './FactionBadge';
import '../../styles/play.css';

export interface FactionPickerProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  keys: CampaignKeys | null;
  identity: Identity;
  graph: WorldGraph | null;
  parties: Pick<PartyData, 'parties' | 'memberships' | 'nameOf'>;
  factions: readonly PreparedFaction[];
  participants: readonly PreparedParticipant[];
  onPick: (source: FactionSource) => void;
  onCreate: () => void;
  onClose: () => void;
}

/** A picture of an article and whether players may see it */
interface ArticlePicture {
  image: SlideImage;
  open: boolean;
}

/** The first open picture of the articles behind the world's organizations, by article */
function useArticlePictures({ campaignId, keys, identity, graph }: Pick<FactionPickerProps, 'campaignId' | 'keys' | 'identity' | 'graph'>): ReadonlyMap<string, ArticlePicture> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, ArticlePicture>>(new Map());
  const wanted = useMemo(() => new Set((graph?.nodes ?? []).flatMap((node) => (matchesKind(node.payload.type, 'group') && node.payload.wikiId ? [node.payload.wikiId] : []))), [graph]);
  useEffect(() => {
    if (!keys || wanted.size === 0) return;
    let active = true;
    void (async () => {
      const records = (await fetchCampaignContent(campaignId, ['wiki'])).filter((record) => wanted.has(record.id));
      const found = await Promise.all(
        records.map(async (record): Promise<[string, ArticlePicture][]> => {
          const opened = await openCampaignContent(WIKI_CONTENT, record, keys, identity).catch(() => null);
          if (!opened?.ok || opened.value.kind !== 'wiki') return [];
          const slot = opened.value.payload.gallery?.find((item) => item.kind === 'image' && !item.secret);
          if (slot?.kind !== 'image') return [];
          const { path, key, width, height } = slot.image;
          return [[record.id, { image: { path, key, width, height }, open: record.visibility === 'party' }]];
        }),
      );
      if (active) setPictures(new Map(found.flat()));
    })().catch((err: unknown) => console.error('[encounters] Loading the pictures of organizations failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, wanted]);
  return pictures;
}

export default function FactionPicker(props: FactionPickerProps) {
  const { dictionary, graph, parties, factions, participants, onPick, onCreate, onClose } = props;
  const t = dictionary.encounters.factions;
  const p = t.picker;
  const [query, setQuery] = useState('');
  const pictures = useArticlePictures(props);
  const present = new Set(factions.flatMap((item) => (item.ref ? [item.ref] : [])));
  const types: Record<string, string> = dictionary.codex.types;

  const world = (graph ? searchWorld(graph, query, 'group') : []).map((node, index) => {
    const picture = node.payload.wikiId ? pictures.get(node.payload.wikiId) : undefined;
    const hidden = node.visibility !== 'party';
    const above = graph ? worldPath(graph, node.id).slice(0, -1).map((item) => item.payload.title) : [];
    const source: FactionSource = {
      ref: worldRef(node.id),
      name: node.payload.title,
      side: 'enemies',
      symbol: 'crown',
      hidden,
      members: [],
      // A picture players may not see yet stays out of a faction they know
      ...(picture && (picture.open || hidden) ? { image: picture.image } : {}),
    };
    return { source, hidden, tone: FACTION_TONES[index % FACTION_TONES.length], sub: [types[node.payload.type] ?? node.payload.type, above.join(' › ')].filter(Boolean).join(' · ') };
  });

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = parties.parties.flatMap((party, index) => {
    const name = parties.nameOf(party.name);
    if (!words.every((word) => name.toLowerCase().includes(word))) return [];
    const ids = parties.memberships.filter((member) => member.partyId === party.id && member.status === 'active').map((member) => member.characterId);
    const count = ids.length;
    const pc = party.cast === 'pc';
    // Characters who stand here one by one stay so; otherwise the party joins as a whole
    const single = pc && count > 0 && ids.every((id) => participants.some((item) => item.source === 'pc' && item.ref === id));
    const source: FactionSource = {
      ref: `party:${party.id}`,
      name,
      side: pc ? 'players' : 'enemies',
      symbol: pc ? 'shield' : 'swords',
      members: pc && !single ? [{ source: 'party', ref: party.id }] : ids.map((ref) => ({ source: pc ? ('pc' as const) : ('npc' as const), ref })),
      ...(party.picture ? { image: { path: party.picture.path, key: party.picture.key, width: party.picture.width, height: party.picture.height } } : {}),
    };
    const texts = pc ? p.characters : p.npcs;
    return [{ source, hidden: false, tone: FACTION_TONES[index % FACTION_TONES.length], sub: [formatMessage(count === 1 ? texts.one : texts.many, { count }), becomesOurs(factions, source) && !present.has(source.ref) ? p.becomesOurs : ''].filter(Boolean).join(' · ') }];
  });

  const section = (title: string, rows: typeof world, empty: string) => (
    <section className="space-y-2" aria-label={title}>
      <h3 className="font-serif text-sm font-semibold text-fg-secondary">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-fg-muted">{query.trim() ? p.none : empty}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map(({ source, hidden, tone, sub }) => {
            const taken = present.has(source.ref);
            return (
              <li key={source.ref}>
                <button type="button" className="realm-tile flex w-full items-center gap-3 px-3 py-2 text-left disabled:opacity-60" disabled={taken} onClick={() => onPick(source)}>
                  <FactionBadge faction={{ tone, symbol: source.symbol, ...(source.image ? { image: source.image } : {}) }} size="lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-fg">{source.name}</span>
                    <span className="block break-words text-2xs text-fg-muted">{sub}</span>
                  </span>
                  {taken ? (
                    <Tag>{p.present}</Tag>
                  ) : (
                    hidden && (
                      <Tag variant="warning">
                        <Icon name="eye-off" />
                        {p.dmOnly}
                      </Tag>
                    )
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <Dialog
      open
      size="lg"
      icon="flag"
      title={t.add}
      description={p.description}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="secondary" icon="plus" onClick={onCreate}>
            {t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <SearchField label={p.search} value={query} onChange={setQuery} placeholder={p.search} clearLabel={dictionary.ui.clearSearch} hideLabel />
        {section(p.world, world, p.noWorld)}
        {section(p.parties, groups, dictionary.encounters.sourceEmpty.party)}
        <p className="flex gap-2 text-2xs text-fg-muted">
          <Icon name="info" className="mt-0.5 shrink-0" />
          <span>{p.hint}</span>
        </p>
      </div>
    </Dialog>
  );
}
