/**
 * One entry of the planning as it is read and played (redesign, plan
 * 20261230_plan_redesign_foundation.md): what it is and where, its text with a
 * box at every section, the entries that link to it and whether it was played.
 */
import type { ReactNode } from 'react';
import ActionMenu from '../base/ActionMenu';
import Button from '../base/Button';
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import Toggle from '../base/Toggle';
import AiTag from '../campaign/assistant/AiTag';
import { WorldLink } from '../world/WorldLink';
import PlanDocView from './PlanDocView';
import { ENTRY_ICONS } from './planParts';
import type { Locale } from '../../i18n';
import '../../i18n/parts/codex';
import '../../i18n/parts/planning';
import '../../i18n/parts/world';
import type { TranslationDictionary } from '../../i18n/en';
import { planHeadings } from '../../lib/planning/doc';
import type { Backlink, PlanEntryType } from '../../lib/planning/entry';
import type { OpenPlanEntry } from '../../lib/planning/store';
import type { WorldGraph } from '../../lib/world';
import { formatMessage } from '../../lib/ui/format';
import FormerNote from '../campaign/former/FormerNote';
import '../../styles/campaign.css';
import '../../styles/writing.css';

interface PlanEntryViewProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  entry: OpenPlanEntry;
  graph: WorldGraph | null;
  codexHref: string | null;
  /** The prepared encounter of the entry and the way to start it */
  encounter: { name: string; href: string } | null;
  links: ReadonlyMap<string, Backlink[]>;
  typeOf: (entryId: string) => PlanEntryType | null;
  targetTitle: (entry: string, heading: string | null) => string | null;
  onNavigate: (entry: string, heading: string | null) => void;
  onSection: (heading: string, done: boolean) => void;
  onPlayed: (played: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemoveAi: () => Promise<void>;
  /** The entry has the page to itself: its title is the page's */
  page: boolean;
  back: ReactNode;
}

export default function PlanEntryView(props: PlanEntryViewProps) {
  const { dictionary, entry } = props;
  const t = dictionary.planning;
  const { payload } = entry;
  // Who links to the entry or one of its sections, everyone once
  const from = [...new Map([null, ...planHeadings(payload.doc).map((heading) => heading.id)].flatMap((heading) => props.links.get(`${entry.id}#${heading ?? ''}`) ?? []).filter((link) => link.entryId !== entry.id).map((link) => [link.entryId, link])).values()];
  const Title = props.page ? 'h1' : 'h2';
  return (
    <article id={`plan-${entry.id.slice(-12)}`} className="space-y-6">
      <header className={props.page ? 'realm-on-picture space-y-1' : 'space-y-1'}>
        {props.back}
        <Title className={props.page ? 'realm-module-header__title' : 'font-serif text-4xl font-medium leading-tight text-heading [overflow-wrap:anywhere]'} tabIndex={-1}>
          {payload.title}
        </Title>
        <p>
          {t.types[payload.type]}
          {payload.placeId && props.graph && (
            <>
              {', '}
              <WorldLink short graph={props.graph} id={payload.placeId} labels={dictionary.world} types={dictionary.codex.types} codexHref={props.codexHref} />
            </>
          )}
        </p>
        <AiTag lang={props.lang} marked={payload.ai} onRemove={props.onRemoveAi} />
      </header>
      <div className="flex flex-wrap items-center gap-x-4">
        <Button variant="ghost" icon="pencil" className="-ml-2" onClick={props.onEdit}>
          {t.edit}
        </Button>
        <Toggle checked={payload.played} onChange={props.onPlayed} label={t.played} />
        <span className="ml-auto">
          <ActionMenu label={formatMessage(t.entryMenu, { name: payload.title })} items={[{ id: 'delete', label: t.delete, icon: 'trash', tone: 'danger', onSelect: props.onDelete }]} />
        </span>
      </div>
      {props.encounter && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          <PictureRow
            picture={<Icon name="swords" className="shrink-0 text-xl text-fg-secondary" />}
            name={props.encounter.name}
            detail={t.encounter}
            end={
              <a className="realm-btn realm-btn--ghost realm-btn--sm shrink-0" href={props.encounter.href}>
                {t.start}
              </a>
            }
          />
        </ul>
      )}
      <FormerNote rows={[entry.handle]} isDm />
      <PlanDocView entryId={entry.id} doc={payload.doc} done={payload.done} onToggle={props.onSection} targetTitle={props.targetTitle} onNavigate={props.onNavigate} labels={{ done: t.sectionDone, missing: t.linkMissing }} />
      {from.length > 0 && (
        <section>
          <h3 className="realm-section-title">{t.linkedFrom}</h3>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {from.map((link) => {
              const type = props.typeOf(link.entryId) ?? 'note';
              return (
                <PictureRow
                  key={link.entryId}
                  picture={<Icon name={ENTRY_ICONS[type]} className="shrink-0 text-xl text-fg-secondary" />}
                  name={link.title}
                  detail={t.types[type]}
                  onOpen={() => props.onNavigate(link.entryId, null)}
                  end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
                />
              );
            })}
          </ul>
        </section>
      )}
    </article>
  );
}
