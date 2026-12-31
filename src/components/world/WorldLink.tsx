/**
 * World register (phase W0): a chosen node in a list, and the small card of it
 * for campaigns without the wiki page. A file of its own, because lists show
 * it at once and the picker comes only with a form.
 */
import { useState } from 'react';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import WorldBreadcrumb from './WorldBreadcrumb';
import type { TranslationDictionary } from '../../i18n/en';
import { wikiCode } from '../../lib/wiki/graph';
import type { WorldGraph } from '../../lib/world';

type Labels = TranslationDictionary['world'];
type TypeLabels = TranslationDictionary['codex']['types'];

/**
 * A chosen node in a list: links to its wiki article when it has one and
 * the codex is on, otherwise opens a small card with type, place and summary.
 * Who can't open the node reads `unknown` ("unknown place"), never its id;
 * nothing shows while the register loads. `shared`: others than DM roles read
 * what names it, so DM roles see which nodes stay hidden from them. `short`:
 * the name alone, in the text's own size, for lines that say what it is there.
 */
export function WorldLink({ shared = false, ...props }: { graph: WorldGraph | null; id: string; labels: Labels; types: TypeLabels; codexHref: string | null; shared?: boolean; unknown?: string; short?: boolean }) {
  if (!props.graph) return null;
  const link = <OpenLink {...props} />;
  if (!shared || props.graph.byId.get(props.id)?.visibility !== 'gm') return link;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      {link}
      <span className="inline-flex items-center gap-1 text-2xs text-fg-muted">
        <Icon name="eye-off" />
        {props.labels.hidden}
      </span>
    </span>
  );
}

function OpenLink(props: { graph: WorldGraph | null; id: string; labels: Labels; types: TypeLabels; codexHref: string | null; unknown?: string; short?: boolean }) {
  const [open, setOpen] = useState(false);
  const item = props.graph?.byId.get(props.id);
  const crumb = props.short && item ? item.payload.title : <WorldBreadcrumb graph={props.graph} id={props.id} labels={props.labels} unknown={props.unknown} />;
  const pin = !props.short && <Icon name="map-pin" />;
  if (!item) return <span className="inline-flex items-center gap-1 text-fg-muted">{pin}{crumb}</span>;
  if (props.codexHref && item.payload.wikiId) {
    return (
      <a className="inline-flex items-center gap-1 text-accent hover:underline" href={`${props.codexHref}?entry=${wikiCode(item.payload.wikiId)}`}>
        {pin}
        {crumb}
      </a>
    );
  }
  const type = props.types[item.payload.type];
  return (
    <>
      <button type="button" className={props.short ? 'cursor-pointer text-left font-bold text-accent hover:underline' : 'realm-details-link inline-flex items-center gap-1 text-left'} onClick={() => setOpen(true)}>
        {pin}
        {crumb}
      </button>
      <DetailDrawer open={open} title={item.payload.title} subtitle={type} onClose={() => setOpen(false)} closeLabel={props.labels.close}>
        <div className="space-y-3 text-sm">
          <p className="text-fg-secondary">
            <WorldBreadcrumb graph={props.graph} id={item.id} labels={props.labels} />
          </p>
          {item.payload.summary ? <p className="whitespace-pre-line text-fg">{item.payload.summary}</p> : <p className="text-fg-muted">{props.labels.noSummary}</p>}
        </div>
      </DetailDrawer>
    </>
  );
}
