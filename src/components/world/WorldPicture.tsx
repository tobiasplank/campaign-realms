/**
 * The picture of a register entry (plan documentation/20261224_plan_world_tree.md,
 * phase 2): that of its article or its own, otherwise the symbol of its type.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '../base/Icon';
import { useWikiImage } from '../codex/useWikiImage';
import { matchesKind, worldIcon, type WorldNode } from '../../lib/world';
import { shownPicture } from '../../lib/world/shown';
import type { WikiPayload } from '../../lib/wiki/entry';
import '../../styles/world.css';

/** Articles the reader can open, by id */
export type Articles = ReadonlyMap<string, WikiPayload>;

const articleOf = (node: WorldNode, articles: Articles): WikiPayload | null => (node.payload.wikiId ? (articles.get(node.payload.wikiId) ?? null) : null);

export const hasPicture = (node: WorldNode, articles: Articles): boolean => shownPicture(node, articleOf(node, articles)) !== null;

/** Address of the picture; null or undefined while there is none to show */
export const useWorldPicture = (node: WorldNode, articles: Articles, wanted = true): string | null | undefined => useWikiImage(wanted ? shownPicture(node, articleOf(node, articles)) : null);

/** The small picture in lists. It loads only once it is scrolled to: a town may hold a hundred persons */
export default function WorldPicture({ node, articles, large = false }: { node: WorldNode; articles: Articles; large?: boolean }) {
  const frame = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!frame.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setSeen(true);
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  const url = useWorldPicture(node, articles, seen);
  return (
    <span ref={frame} className={`realm-world-pic ${large ? 'realm-world-pic--large' : ''}`} data-sign={url ? undefined : matchesKind(node.payload.type, 'group') ? 'group' : 'other'}>
      {url ? <img src={url} alt="" decoding="async" className="h-full w-full object-cover" /> : <Icon name={worldIcon(node.payload.type)} />}
    </span>
  );
}
