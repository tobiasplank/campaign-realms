/**
 * Asking several characters for one roll (plan
 * documentation/20261229_plan_fight_field.md): a check found by typing or
 * from the ones asked most, who rolls it, and the Difficulty Class for the
 * answer. Sending and what comes back is useAskedChecks.ts.
 */
import { useEffect, useMemo, useState } from 'react';
import Alert from '../../base/Alert';
import BottomSearch from '../../base/BottomSearch';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import NumberField from '../../base/NumberField';
import CharacterAvatar from '../../character/CharacterAvatar';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/askRolls';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetSearchWords';
import type { Identity } from '../../../lib/crypto/identity';
import { checkGroups, findChecks, type CheckEntry, type CheckGroup } from '../../../lib/encounters/checks';
import { DC_MAX, DC_MIN } from '../../../lib/play/askedChecks';
import { loadAskValues, type AskPerson, type AskValues } from '../../../lib/play/askPeople';
import { signed } from '../../../lib/play/dice';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import { useCampaignKeys } from '../workspace/useCampaignKeys';
import type { AskedChecks } from './useAskedChecks';
import styles from '../../../styles/ask-rolls.late.css?url';

export { styles };

interface AskRollDialogProps {
  dictionary: TranslationDictionary;
  lang: string;
  campaignId: string;
  identity: Identity;
  checks: readonly CheckEntry[];
  labelOf: (check: string) => string;
  asking: Pick<AskedChecks, 'people' | 'failed' | 'reload' | 'send'>;
  onClose: () => void;
}

export default function AskRollDialog({ dictionary, lang, campaignId, identity, checks, labelOf, asking, onClose }: AskRollDialogProps) {
  const t = dictionary.askRolls;
  const { people, send } = asking;
  const { keys, failed: noKeys } = useCampaignKeys(campaignId, identity);
  const [values, setValues] = useState<ReadonlyMap<string, AskValues> | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const [check, setCheck] = useState<CheckEntry | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [dc, setDc] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!people || !keys) return;
    let active = true;
    loadAskValues({ campaignId, keys, identity }, people, dictionary, lang).then(
      (loaded) => {
        if (!active) return;
        setValues(loaded);
        setFailed(false);
      },
      (err: unknown) => {
        console.error('[ask-rolls] Reading the sheets failed:', err);
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [people, keys, campaignId, identity, dictionary, lang, run]);

  const searching = query.trim() !== '';
  const groups = useMemo(() => checkGroups(findChecks(checks, query)), [checks, query]);
  const shown = searching || all ? groups : groups.filter(({ group }) => group === 'often');
  const texts = dictionary.characters.sheet;
  const headings: Record<CheckGroup, string> = { often: t.often, more: t.more, skill: texts.skills, check: texts.abilityChecks, save: texts.savingThrows };
  const hidden = check !== null && !shown.some(({ entries }) => entries.some(({ key }) => key === check.key));

  const askable = (people ?? []).filter(({ id }) => values?.has(id));
  const chosen = askable.filter(({ id }) => picked.has(id));
  const everyone = askable.length > 0 && chosen.length === askable.length;
  const toggle = (id: string) => setPicked((current) => new Set(current.has(id) ? [...current].filter((one) => one !== id) : [...current, id]));

  const submit = async () => {
    if (!check || !values || chosen.length === 0) return;
    setBusy(true);
    const missed = await send(check, labelOf(check.key), dc, chosen, values);
    setBusy(false);
    if (missed.length === 0) {
      showToast(t.sent, 'success');
      onClose();
      return;
    }
    // Those it reached are done, the others stay chosen for another try
    setPicked(new Set(missed));
    const names = chosen.filter(({ id }) => missed.includes(id)).map(({ name }) => name);
    showToast(formatMessage(t.sendFailed, { names: new Intl.ListFormat(lang).format(names) }), 'danger');
  };

  /** The long list and the search have done their part: the next question comes back into view */
  const choose = (entry: CheckEntry) => {
    setCheck(entry);
    setAll(false);
    setQuery('');
  };
  const chip = (entry: CheckEntry) => (
    <button key={entry.key} type="button" className="realm-ask-check" aria-pressed={check?.key === entry.key} onClick={() => choose(entry)}>
      {entry.name}
    </button>
  );
  const person = (one: AskPerson) => {
    const own = values?.get(one.id);
    const modifier = check && own?.checks.get(check.key)?.modifier;
    const on = own !== undefined && picked.has(one.id);
    return (
      <li key={one.id}>
        <button type="button" className="realm-ask-person" aria-pressed={on} disabled={!own} onClick={() => toggle(one.id)}>
          <CharacterAvatar portrait={one.card.portrait} art={one.card.art} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block break-words font-semibold text-heading">{one.name}</span>
            {values && !own && <span className="block text-xs text-fg-secondary">{formatMessage(t.notYet, { name: one.owner.name || t.someone })}</span>}
          </span>
          {typeof modifier === 'number' && <span className="font-semibold tabular-nums text-accent">{signed(modifier)}</span>}
          <Icon name={on ? 'check-circle' : 'circle'} className={on ? 'text-accent' : 'text-fg-muted'} />
        </button>
      </li>
    );
  };

  const broken = asking.failed || noKeys || failed;
  return (
    <Dialog
      open
      title={t.open}
      icon="dices"
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <Button variant="primary" icon="dices" fullWidth className="justify-center whitespace-normal" disabled={!check || chosen.length === 0} busy={busy} onClick={() => void submit()}>
          {chosen.length === 0 ? t.sendNone : chosen.length === 1 ? formatMessage(t.sendOne, { name: chosen[0].name }) : formatMessage(t.sendMany, { count: chosen.length })}
        </Button>
      }
    >
      <div className="realm-bottom-search-host">
        <h3 className="text-sm font-semibold text-heading">{t.what}</h3>
        <BottomSearch label={t.search} value={query} onChange={setQuery} clearLabel={t.searchClear} />
        <section className="space-y-2.5" aria-label={t.what}>
          {hidden && check && <div className="realm-ask-checks">{chip(check)}</div>}
          {shown.map(({ group, entries }) => (
            <div key={group} className="space-y-1.5" role="group" aria-label={headings[group]}>
              <p className="text-xs font-semibold text-fg-secondary">{headings[group]}</p>
              <div className="realm-ask-checks">{entries.map(chip)}</div>
            </div>
          ))}
          {searching && shown.length === 0 && (
            <p className="text-sm text-fg-secondary" role="status">
              {formatMessage(t.none, { query: query.trim() })}
            </p>
          )}
          {!searching && !all && (
            <Button size="sm" variant="ghost" icon="chevron-down" onClick={() => setAll(true)}>
              {t.showAll}
            </Button>
          )}
        </section>

        <section className="mt-2 space-y-2.5" aria-label={t.who}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-heading">{t.who}</h3>
            {askable.length > 1 && (
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set(everyone ? [] : askable.map(({ id }) => id)))}>
                {everyone ? t.nobody : t.everyone}
              </Button>
            )}
          </div>
          {broken ? (
            <Alert tone="danger">
              <span className="block">{t.loadFailed}</span>
              <Button
                size="sm"
                variant="secondary"
                className="mt-2"
                onClick={() => {
                  setFailed(false);
                  setRun((count) => count + 1);
                  asking.reload();
                }}
              >
                {t.retry}
              </Button>
            </Alert>
          ) : people === null ? (
            <Icon name="loader" className="animate-spin text-accent" />
          ) : people.length === 0 ? (
            <p className="text-sm text-fg-secondary">{t.noPeople}</p>
          ) : (
            <ul className="space-y-1.5">{people.map(person)}</ul>
          )}
        </section>

        <div className="mt-2">
          <NumberField label={t.dc} value={dc} onChange={setDc} min={DC_MIN} max={DC_MAX} optional hint={t.dcHint} />
        </div>
      </div>
    </Dialog>
  );
}
