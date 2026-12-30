/**
 * Pictures of quests outside their papers (redesign, plan
 * 20261230_plan_redesign_foundation.md): a quest's own picture, else that of
 * the place it comes from, else a sign. Pictures of places come from the
 * world register and its articles, as on the world page.
 */
import { useEffect, useMemo, useState } from 'react';
import type { IconName } from '../base/Icon';
import WorldPicture, { hasPicture, type Articles } from '../world/WorldPicture';
import { QuestSign } from './QuestBoards';
import { useQuestImage } from './QuestPaper';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { QuestPayload } from '../../lib/quests/quest';
import { matchesKind, worldPath, type WorldGraph, type WorldNode } from '../../lib/world';
import { loadWiki } from '../../lib/wiki/store';

const NONE: Articles = new Map();

/** Articles the reader can open, for the pictures of places; none while the codex is off or not loaded */
export function useArticles(campaignId: string, keys: CampaignKeys, identity: Identity, codexOn: boolean): Articles {
  const [articles, setArticles] = useState<Articles>(NONE);
  useEffect(() => {
    if (!codexOn) return;
    let active = true;
    loadWiki(campaignId, keys, identity, ['wiki'])
      .then((load) => active && setArticles(new Map(load.items.map((item) => [item.id, item.payload]))))
      .catch((err) => console.error('[quests] Loading the articles failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, codexOn]);
  return articles;
}

/** The place a quest comes from, or the nearest one around it, that has a picture */
export function usePicturedPlace(payload: QuestPayload, graph: WorldGraph | null, articles: Articles): WorldNode | null {
  const id = payload.origin.worldId;
  return useMemo(() => (graph && id ? (worldPath(graph, id).findLast((node) => !matchesKind(node.payload.type, 'person') && hasPicture(node, articles)) ?? null) : null), [graph, id, articles]);
}

export function QuestPicture({ payload, graph, articles, icon }: { payload: QuestPayload; graph: WorldGraph | null; articles: Articles; icon: IconName }) {
  const url = useQuestImage(payload.image);
  const place = usePicturedPlace(payload, graph, articles);
  if (url) return <img src={url} alt="" decoding="async" className="realm-picture-rows__picture realm-picture-rows__picture--large object-cover" />;
  return place ? <WorldPicture node={place} articles={articles} large /> : <QuestSign icon={icon} />;
}
