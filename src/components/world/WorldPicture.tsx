/**
 * The picture of a register entry (plan documentation/20261224_plan_world_tree.md,
 * phase 2): that of its article or its own, otherwise the symbol of its type;
 * a character has its portrait.
 */
import PortraitImage from '../character/PortraitImage';
import EntryPicture from '../codex/EntryPicture';
import { useWikiImage } from '../codex/useWikiImage';
import { matchesKind, signOf, type WorldNode } from '../../lib/world';
import { shownPicture } from '../../lib/world/shown';
import type { WikiPayload } from '../../lib/wiki/entry';
import '../../styles/world.css';

/** Articles the reader can open, by id */
export type Articles = ReadonlyMap<string, WikiPayload>;

const articleOf = (node: WorldNode, articles: Articles): WikiPayload | null => (node.payload.wikiId ? (articles.get(node.payload.wikiId) ?? null) : null);

export const hasPicture = (node: WorldNode, articles: Articles): boolean => shownPicture(node, articleOf(node, articles)) !== null;

/** Address of the picture; null or undefined while there is none to show */
export const useWorldPicture = (node: WorldNode, articles: Articles): string | null | undefined => useWikiImage(shownPicture(node, articleOf(node, articles)));

/** The small picture in lists */
export default function WorldPicture({ node, articles, large = false }: { node: WorldNode; articles: Articles; large?: boolean }) {
  if (node.character) return <span className={`realm-world-pic ${large ? 'realm-world-pic--large' : ''}`}><PortraitImage portrait={node.character.portrait} art={node.character.art} alt="" className="h-full w-full" /></span>;
  return <EntryPicture image={shownPicture(node, articleOf(node, articles))} sign={signOf(node)} group={matchesKind(node.payload.type, 'group')} large={large} />;
}
