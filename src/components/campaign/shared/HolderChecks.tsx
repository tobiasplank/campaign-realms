/**
 * Several of the people and chests of a campaign (plan 20261211, sections 3
 * and 4; redesign step 19): a heading, rows with picture, name and a box.
 * Used by the distribution. Long lists begin with the first few and those
 * chosen, the rest opens on request and can be searched.
 */
import { useId, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/players';
import '../../../styles/campaign.css';
import { formatMessage } from '../../../lib/ui/format';
import HolderFace, { type HolderPicture } from './HolderFace';

export interface CheckableHolder {
  /** Id of a character or NPC, or `party:<id>` for a chest */
  key: string;
  /** Whose picture, where the key is something else */
  holder?: string;
  name: string;
  /** Below the name: the party, what a chest holds, why it can't be chosen */
  detail?: string;
  picture?: HolderPicture;
  disabled?: boolean;
}

interface HolderChecksProps {
  title: string;
  holders: readonly CheckableHolder[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
  /** Whole groups to choose with one press, beside "All" */
  groups?: readonly { key: string; name: string; members: readonly string[] }[];
  /** So many rows before the rest waits behind a button */
  first?: number;
  /** Shown instead of an empty list */
  empty?: string;
  t: TranslationDictionary['distribution'];
  lang: string;
  children?: ReactNode;
}

/** From so many on the open list has a search */
const SEARCHED_FROM = 12;

export default function HolderChecks({ title, holders, chosen, onChange, groups = [], first, empty, t, lang, children }: HolderChecksProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const free = holders.filter((holder) => !holder.disabled).map((holder) => holder.key);
  const all = free.length > 0 && free.every((key) => chosen.includes(key));
  const folded = first !== undefined && !open && holders.length > first;
  const words = query.trim().toLocaleLowerCase(lang);
  const shown = folded ? holders.filter((holder, index) => index < first || chosen.includes(holder.key)) : words ? holders.filter((holder) => holder.name.toLocaleLowerCase(lang).includes(words)) : holders;
  const toggle = (key: string, on: boolean) => onChange(on ? [...chosen, key] : chosen.filter((entry) => entry !== key));
  const toggleAll = (keys: readonly string[], on: boolean) => onChange(on ? [...new Set([...chosen, ...keys])] : chosen.filter((key) => !keys.includes(key)));

  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-4">
        <h3 id={id} className="font-serif text-2xl font-medium text-heading">
          {title}
        </h3>
        {folded ? (
          <Button size="sm" variant="ghost" aria-expanded={false} onClick={() => setOpen(true)}>
            {formatMessage(t.allOf, { count: holders.length.toLocaleString(lang) })}
          </Button>
        ) : (
          first === undefined &&
          free.length > 1 && (
            <Button size="sm" variant="ghost" onClick={() => toggleAll(free, !all)}>
              {all ? t.none : t.all}
            </Button>
          )
        )}
      </div>
      {groups.length > 1 && (
        <div className="flex flex-wrap gap-x-2">
          {groups.map((group) => {
            const complete = group.members.every((key) => chosen.includes(key));
            return (
              <button key={group.key} type="button" className="realm-chip" aria-pressed={complete} onClick={() => toggleAll(group.members, !complete)}>
                {group.name}
              </button>
            );
          })}
        </div>
      )}
      {!folded && first !== undefined && holders.length >= SEARCHED_FROM && <SearchField label={t.holderSearch} value={query} onChange={setQuery} placeholder={t.holderSearch} clearLabel={t.itemSearchClear} />}
      {holders.length === 0 ? (
        <p className="text-sm text-fg-secondary">{empty}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.holderNoMatch}</p>
      ) : (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {shown.map((holder) => (
            <li key={holder.key}>
              <label className={holder.disabled ? 'realm-picture-rows__link realm-holder-check realm-checkbox--disabled' : 'realm-picture-rows__link realm-holder-check'}>
                <input type="checkbox" className="realm-checkbox__input" checked={chosen.includes(holder.key)} disabled={holder.disabled} onChange={(event) => toggle(holder.key, event.target.checked)} />
                <span className="realm-checkbox__box" aria-hidden="true">
                  <Icon name="check" size="0.875rem" className="realm-checkbox__check" />
                </span>
                <HolderFace holder={holder.holder ?? holder.key} picture={holder.picture} />
                <span className="min-w-0 flex-1">
                  <span className="realm-picture-rows__name">{holder.name}</span>
                  {holder.detail && <span className="realm-picture-rows__detail">{holder.detail}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}
