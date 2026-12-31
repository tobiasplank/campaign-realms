/**
 * What the forms of the content wizard are built from (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 10): a titled part of a step,
 * boxes and switches as rows on one surface, and lists whose entries stand as
 * rows with one of them open for writing.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Button from '../../base/Button';
import Checkbox from '../../base/Checkbox';
import { useConfirmation } from '../../base/ConfirmBar';
import Icon from '../../base/Icon';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/content';
import { formatMessage } from '../../../lib/ui/format';
import { useWide } from '../../../lib/ui/useWide';

/** From this width on the open entry of a long list stands beside it */
const BESIDE = '80rem';

/** A part of a step under its own title; `tag`: "Homebrew" beside it */
export function FieldPart({ title, hint, tag, children }: { title: string; hint?: string; tag?: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="space-y-1">
        <h3 className="flex flex-wrap items-center gap-x-3 gap-y-1 font-serif text-xl font-medium text-heading">
          {title}
          {tag && <Tag variant="gold">{tag}</Tag>}
        </h3>
        {hint && <p className="text-2xs text-fg-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Switches, boxes and other lines on one surface; every child is a row */
export function RowSurface({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`realm-surface realm-list-rule [&>*]:px-3 [&>*]:py-3 ${className}`}>{children}</div>;
}

/** Yes or no, as a row of `RowSurface` */
export function BoxRow(props: { checked: boolean; onChange: (checked: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  return <Checkbox {...props} className="w-full" />;
}

/** "2 mechanics", null without any */
export const mechanicsLine = (count: number, dictionary: TranslationDictionary): string | null =>
  count === 0 ? null : count === 1 ? dictionary.contentWizard.rows.mechanicOne : formatMessage(dictionary.contentWizard.rows.mechanics, { count });

/** An entry as its row shows it */
export interface EditRow {
  name: string;
  detail?: string;
  /** Before the name: a short word over a value, e.g. "Level" over "3" */
  lead?: { label: string; value: string };
}

interface EditRowsProps {
  /** Names the list for screen readers */
  label: string;
  rows: readonly EditRow[];
  /** The fields of an entry */
  editor: (index: number) => ReactNode;
  dictionary: TranslationDictionary;
  /** Missing: no entry may go now */
  onRemove?: (index: number) => void;
  onMove?: (index: number, by: number) => void;
  /** Adds an entry at the end, which then opens; without it the caller adds and names the new one with `added` */
  onAdd?: () => void;
  addLabel?: string;
  empty?: string;
  /** The open entry stands beside the list where there is room */
  beside?: boolean;
}

export function EditRows({ label, rows, editor, dictionary, onRemove, onMove, onAdd, addLabel, empty, beside = false }: EditRowsProps) {
  const t = dictionary.contentWizard.rows;
  const wide = useWide(BESIDE) && beside;
  const [open, setOpen] = useState<number | null>(rows.length === 1 ? 0 : null);
  const { ask, bar } = useConfirmation(dictionary.ui.cancel);
  const count = useRef(rows.length);
  const form = useRef<HTMLDivElement>(null);
  const focus = useRef(false);
  // A new entry opens and takes the focus, wherever it was added
  useEffect(() => {
    if (rows.length > count.current) {
      setOpen(rows.length - 1);
      focus.current = true;
    }
    count.current = rows.length;
  }, [rows.length]);
  useEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    form.current?.querySelector<HTMLElement>('input, textarea, [role="combobox"]')?.focus();
  }, [open]);

  const shown = open !== null && open < rows.length ? open : wide && rows.length > 0 ? 0 : null;
  const move = (index: number, by: number) => {
    onMove?.(index, by);
    if (shown === index) setOpen(index + by);
    else if (shown === index + by) setOpen(index);
  };
  const remove = (index: number) => {
    onRemove?.(index);
    if (shown !== null) setOpen(shown === index ? null : shown > index ? shown - 1 : shown);
  };
  const nameOf = (row: EditRow) => row.name.trim() || t.unnamed;
  const items = (index: number): ActionMenuItem[] => [
    ...(onMove
      ? ([
          { id: 'up', label: t.moveUp, icon: 'arrow-up', disabled: index === 0, onSelect: () => move(index, -1) },
          { id: 'down', label: t.moveDown, icon: 'arrow-down', disabled: index === rows.length - 1, onSelect: () => move(index, 1) },
        ] as const)
      : []),
    {
      id: 'remove',
      label: t.remove,
      icon: 'trash',
      tone: 'danger',
      disabled: !onRemove,
      onSelect: () => ask({ key: String(index), text: formatMessage(t.removeQuestion, { name: nameOf(rows[index]) }), label: t.remove, run: () => Promise.resolve(remove(index)) }),
    },
  ];

  const list = (
    <div className="space-y-2">
      {rows.length === 0 ? (
        empty && <p className="text-xs text-fg-muted">{empty}</p>
      ) : (
        <ol className="realm-surface realm-list-rule" aria-label={label}>
          {rows.map((row, index) => (
            <li key={index} className="px-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="flex min-h-13 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-left"
                  {...(wide ? { 'aria-current': shown === index } : { 'aria-expanded': shown === index })}
                  onClick={() => setOpen(shown === index && !wide ? null : index)}
                >
                  {row.lead && (
                    <span className="w-16 shrink-0">
                      <span className="block text-2xs text-fg-muted">{row.lead.label}</span>
                      <span className="block break-words text-sm text-fg">{row.lead.value}</span>
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={`block hyphens-auto break-words text-sm ${row.name.trim() ? 'text-fg' : 'text-fg-muted'} ${shown === index ? 'font-bold' : ''}`}>
                      <span className={shown === index ? 'realm-chosen inline-block pb-1.5' : undefined}>{nameOf(row)}</span>
                    </span>
                    {row.detail && <span className="mt-0.5 block text-2xs text-fg-muted">{row.detail}</span>}
                  </span>
                  {!wide && <Icon name={shown === index ? 'chevron-up' : 'chevron-down'} className="shrink-0 text-fg-muted" />}
                </button>
                <ActionMenu label={formatMessage(t.actions, { name: nameOf(row) })} items={items(index)} />
              </div>
              {bar(String(index))}
              {!wide && shown === index && (
                <div ref={form} className="space-y-4 pb-5 pt-1">
                  {editor(index)}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {onAdd && (
        <Button type="button" variant="ghost" icon="plus" onClick={onAdd}>
          {addLabel}
        </Button>
      )}
    </div>
  );
  if (!wide) return list;
  return (
    <div className="grid grid-cols-[18rem_minmax(0,1fr)] items-start gap-8">
      {list}
      {shown !== null && (
        <div ref={form} key={shown} className="space-y-4" role="group" aria-label={nameOf(rows[shown])}>
          {editor(shown)}
        </div>
      )}
    </div>
  );
}

/** One of a few short words, with its label above */
export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div>
      <p className="realm-field-label mb-1" aria-hidden="true">
        {label}
      </p>
      <SegmentedControl label={label} value={value} options={options} onChange={onChange} />
    </div>
  );
}

export interface FoldRow {
  key: string;
  title: string;
  /** What is entered, shown while the row is closed */
  detail?: string;
  content: ReactNode;
}

/** What only some entries need: closed rows on one surface, each with what it says now */
export function FoldRows({ rows }: { rows: readonly FoldRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="realm-surface realm-list-rule">
      {rows.map((row) => (
        <li key={row.key} className="px-3">
          <button type="button" className="flex min-h-13 w-full cursor-pointer items-center gap-3 py-2 text-left" aria-expanded={open === row.key} onClick={() => setOpen(open === row.key ? null : row.key)}>
            <span className="min-w-0 flex-1">
              <span className={`block break-words text-sm text-fg ${open === row.key ? 'font-bold' : ''}`}>{row.title}</span>
              {row.detail && open !== row.key && <span className="mt-0.5 block break-words text-2xs text-fg-muted">{row.detail}</span>}
            </span>
            <Icon name={open === row.key ? 'chevron-up' : 'chevron-down'} className="shrink-0 text-fg-muted" />
          </button>
          {open === row.key && <div className="space-y-4 pb-5 pt-1">{row.content}</div>}
        </li>
      ))}
    </ul>
  );
}
