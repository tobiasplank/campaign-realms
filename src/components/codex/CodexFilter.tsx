/**
 * What the list of the wiki shows, on a page of its own on narrow screens and
 * in a dialog on wide ones: only what is new, a type, a status, for DM roles
 * who sees it, and for players with several characters what one of them knows.
 */
import { useEffect, useRef } from 'react';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import { ALL_KNOWN, type CodexLabels } from './shared';
import { formatMessage } from '../../lib/ui/format';
import { WIKI_STATUSES, WIKI_TYPES } from '../../lib/wiki/entry';
import type { WikiFilter } from '../../lib/wiki/filter';
import '../../styles/campaign.css';

interface CodexFilterProps {
  t: CodexLabels;
  isDm: boolean;
  /** In a dialog, or in place of the list */
  asDialog: boolean;
  filter: WikiFilter;
  onFilter: (filter: WikiFilter) => void;
  /** The player's characters when there are several, and whose knowledge shows */
  characters: readonly { id: string; name: string }[];
  knownAs: string;
  onKnowledge: (id: string) => void;
  newCount: number;
  found: number;
  total: number;
  onReset: () => void;
  onClose: () => void;
}

export default function CodexFilter({ t, isDm, asDialog, filter, onFilter, characters, knownAs, onKnowledge, newCount, found, total, onReset, onClose }: CodexFilterProps) {
  const f = t.filters;
  // In place of the list it begins at its top
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!page.current) return;
    window.scrollTo({ top: 0 });
    page.current.querySelector('button')?.focus({ preventScroll: true });
  }, []);
  const about = formatMessage(t.list.filtered, { shown: found, count: total });
  const fields = (
    <>
      <div className="realm-surface px-4 py-2">
        <Toggle checked={filter.onlyNew} onChange={(onlyNew) => onFilter({ ...filter, onlyNew })} label={t.reads.onlyNew} description={newCount === 1 ? t.list.one : formatMessage(t.list.count, { count: newCount })} disabled={newCount === 0 && !filter.onlyNew} />
      </div>
      <SelectField
        label={f.type}
        value={filter.type}
        options={[{ value: '', label: f.allTypes }, ...[...WIKI_TYPES, 'custom' as const].map((value) => ({ value, label: t.types[value] }))]}
        onChange={(type) => onFilter({ ...filter, type })}
      />
      <SelectField
        label={f.status}
        value={filter.status}
        options={[{ value: '', label: f.allStatuses }, ...[...WIKI_STATUSES, 'custom' as const].map((value) => ({ value, label: t.statuses[value] }))]}
        onChange={(status) => onFilter({ ...filter, status })}
      />
      {isDm && (
        <SelectField
          label={f.visibility}
          value={filter.visibility}
          options={[{ value: '', label: f.allVisibility }, ...(['party', 'selected', 'gm'] as const).map((value) => ({ value, label: t.visibility[value] }))]}
          onChange={(visibility) => onFilter({ ...filter, visibility })}
        />
      )}
      {characters.length > 1 && (
        <ChoiceRows
          label={t.knowledge.label}
          value={knownAs}
          onChange={onKnowledge}
          options={[
            { value: ALL_KNOWN, label: t.knowledge.all, detail: t.knowledge.allHint },
            ...characters.map(({ id, name }) => ({ value: id, label: formatMessage(t.knowledge.one, { name }), detail: formatMessage(t.knowledge.oneHint, { name }) })),
          ]}
        />
      )}
    </>
  );
  const show = found === 1 ? f.showOne : formatMessage(f.show, { count: found });
  if (asDialog)
    return (
      <Dialog
        open
        keepsInput
        title={f.title}
        description={about}
        onClose={onClose}
        closeLabel={t.encyclopedia.close}
        footer={
          <>
            <Button variant="ghost" onClick={onReset}>
              {f.reset}
            </Button>
            <Button variant="primary" onClick={onClose}>
              {show}
            </Button>
          </>
        }
      >
        <div className="space-y-5">{fields}</div>
      </Dialog>
    );
  return (
    <section ref={page} className="space-y-6" data-own-head>
      <header className="realm-on-picture space-y-1">
        <Button variant="ghost" size="sm" icon="arrow-left" className="-ml-2" onClick={onClose}>
          {f.back}
        </Button>
        <h1 className="realm-module-header__title">{f.title}</h1>
        <p role="status">{about}</p>
      </header>
      {fields}
      <div className="grid justify-items-center gap-2">
        <Button variant="primary" className="w-full" onClick={onClose}>
          {show}
        </Button>
        <Button variant="ghost" onClick={onReset}>
          {f.reset}
        </Button>
      </div>
    </section>
  );
}
