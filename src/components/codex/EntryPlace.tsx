/**
 * Where a place, organization or person of the wiki belongs, in the form of
 * its article (places and organizations, stage 3): the fields of its entry in
 * the world. An entry of the same name without an article is offered first.
 */
import { useMemo, useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import { LoadingNote } from '../base/Placeholder';
import TieFields, { loopIn, tiesFor } from '../world/TieFields';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/worldPairs';
import '../../styles/campaign.css';
import { formatMessage } from '../../lib/ui/format';
import type { WikiLinks } from '../../lib/wiki/entry';
import type { WorldGraph, WorldNode } from '../../lib/world';
import { isWorldType, linksBeside, linksSaid, namesake, type Stand } from '../../lib/world/articles';
import type { WikiArticle } from '../../lib/world/hints';
import { standsTheSame } from '../../lib/world/formBase';
import { NO_TIES, type WorldTies } from '../../lib/world/ties';
import { buildWorldView } from '../../lib/world/views';

interface Entered {
  parentId: string | null;
  ties: WorldTies;
  /** The entry it was entered over */
  opened: WorldNode | null;
}

export interface PlaceOfArticle extends Entered {
  graph: WorldGraph;
  /** The entry it has or is linked with; null: it gets one */
  node: WorldNode | null;
  /** Says what can't be, before anything is saved */
  problem: string | null;
  /** Somebody else moved the entry since something was entered here */
  outdated: boolean;
}

export interface PlaceForm {
  /** Null while the article can have no entry, or the register is not there */
  place: PlaceOfArticle | null;
  /** The article is of a type that has an entry, and is to have one */
  applies: boolean;
  same: WorldNode | null;
  apart: boolean;
  setApart: (apart: boolean) => void;
  change: (next: Partial<Omit<Entered, 'opened'>>) => void;
  /** Leaves what was entered and shows the entry as it is now */
  again: () => void;
}

/** `left`: a DM deleted its entry on purpose; then the article says itself where it belongs */
export function usePlaceForm(article: WikiArticle, graph: WorldGraph | null, left: boolean, lang: Locale, dictionary: TranslationDictionary): PlaceForm {
  const [entered, setEntered] = useState<Entered | null>(null);
  const [apart, setApart] = useState(false);
  const { id, payload } = article;
  const own = graph?.byWikiId.get(id) ?? null;
  const applies = isWorldType(payload.type) && (own !== null || !left);
  const same = (applies && !own && graph && namesake(payload, graph.nodes)) || null;
  const node = own ?? (apart ? null : same);
  const groups = useMemo(() => graph && buildWorldView(graph, [], 'organizational', lang), [graph, lang]);
  let place: PlaceOfArticle | null = null;
  if (applies && graph && groups) {
    // Until something is entered the form follows the entry
    const { parentId, ties, opened } = entered ?? { ...(node ? { parentId: node.payload.parentId, ties: node.ties ?? NO_TIES } : linksSaid(article, graph)), opened: node };
    const outdated = opened !== null && node !== null && !standsTheSame(opened, node);
    place = { graph, node, parentId, ties: tiesFor(payload.type, ties), opened, outdated, problem: loopIn(node, payload.type, parentId, ties, graph, groups, dictionary) };
  }
  const change = (next: Partial<Omit<Entered, 'opened'>>) => place && setEntered({ parentId: place.parentId, ties: place.ties, opened: node, ...entered, ...next });
  return {
    place,
    applies,
    same,
    apart,
    setApart: (next) => {
      setApart(next);
      setEntered(null);
    },
    change,
    again: () => setEntered(null),
  };
}

/** Where the entry stands with what the form says now */
export const standIn = (place: Entered, type: string): Stand => ({ type, parentId: place.parentId, ties: place.ties });

/** The connections the article itself shows in its form: where it belongs only as far as the entry can't say it */
export function linksShown({ applies, place }: PlaceForm, type: string, links: WikiLinks): WikiLinks {
  if (!applies) return links;
  return { ...(links.relations ? { relations: links.relations } : {}), ...(place ? linksBeside({ payload: { type, links } }, standIn(place, type), place.graph) : {}) };
}

const placesIn = ({ locatedIn, partOf, memberOf }: WikiLinks) => JSON.stringify([locatedIn, partOf?.id, partOf?.rank, memberOf]);

/** The links after a change of what `linksShown` gave. What stands behind them the entry says; the form holds on to that. */
export function linksChanged(form: PlaceForm, type: string, before: WikiLinks, next: WikiLinks): WikiLinks {
  if (!form.applies) return next;
  if (!form.place || placesIn(next) === placesIn(linksShown(form, type, before))) {
    const { relations: _relations, ...places } = before;
    return { ...places, ...(next.relations ? { relations: next.relations } : {}) };
  }
  // Without an entry the form reads where it belongs from the links that go now
  if (!form.place.node) form.change({});
  return next;
}

interface EntryPlaceProps {
  form: PlaceForm;
  type: string;
  failed: boolean;
  /** The article is not for all members, so neither is its entry */
  hidden: boolean;
  lang: Locale;
  dictionary: TranslationDictionary;
}

export default function EntryPlace({ form, type, failed, hidden, lang, dictionary }: EntryPlaceProps) {
  const t = dictionary.worldPairs.form;
  const { place, same } = form;
  const groups = useMemo(() => place && buildWorldView(place.graph, [], 'organizational', lang), [place, lang]);
  if (!form.applies) return null;
  return (
    <section className="space-y-5">
      <div>
        <h2 className="realm-section-title">{t.heading}</h2>
        <p className="text-2xs text-fg-secondary">{t.hint}</p>
      </div>
      {same && (
        <ChoiceRows
          label={formatMessage(t.sameName, { name: same.payload.title })}
          value={form.apart ? 'apart' : 'link'}
          onChange={(choice) => form.setApart(choice === 'apart')}
          options={[
            { value: 'link', label: t.sameLink },
            { value: 'apart', label: t.sameApart, detail: t.sameApartDetail },
          ]}
        />
      )}
      {place && groups ? (
        <TieFields
          type={type}
          node={place.node}
          graph={place.graph}
          groups={groups}
          dictionary={dictionary}
          parentId={place.parentId}
          ties={place.ties}
          hidden={place.node ? place.node.visibility !== 'party' : hidden}
          onParent={(parentId) => form.change({ parentId })}
          onTies={(ties) => form.change({ ties })}
        />
      ) : failed ? (
        <Alert tone="warning">{t.unavailable}</Alert>
      ) : (
        <LoadingNote>{t.loading}</LoadingNote>
      )}
      {place?.outdated && (
        <Alert tone="warning">
          <p>{t.moved}</p>
          <Button variant="secondary" size="sm" className="mt-2" onClick={form.again}>
            {t.movedShow}
          </Button>
        </Alert>
      )}
      {place?.problem && <Alert tone="danger">{place.problem}</Alert>}
    </section>
  );
}
