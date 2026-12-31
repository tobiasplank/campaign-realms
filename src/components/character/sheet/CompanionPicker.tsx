/**
 * Picks a stat block for a companion or a summoned creature: a search over
 * the SRD monsters (names in every language), then its name (redesign,
 * stage 6). Shown in the windows of the Companions tab and where a DM role
 * assigns a companion.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import PictureRow from '../../base/PictureRow';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import { formatChallengeRating } from '../../content/statBlockLines';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/vocabulary';
import { loadMonsterIndex, type MonsterIndexEntry } from '../../../lib/companions/creatures';
import { COMPANION_LIMITS, srdMonsterRef } from '../../../lib/rules/srd521/companions';
import { searchWords, wordMatches } from '../../../lib/sheetSearch/search';
import { localize } from '../../../lib/srd/content';
import { formatMessage } from '../../../lib/ui/format';
import { srdKey } from '../../../lib/campaignContent/resolve';
import { useDisabledEntries } from '../disabledEntries';
import CreaturePicture from './CreaturePicture';

/** Most creatures listed at once */
const PICKER_LIMIT = 40;

/** Search over the SRD monsters (names in every language) and a name for the companion */
export default function CompanionPicker({
  dictionary,
  lang,
  hint,
  submitLabel,
  onSubmit,
  extra,
  failedText,
  filter,
  defaultName,
}: {
  dictionary: TranslationDictionary;
  lang: string;
  hint: string;
  submitLabel: string;
  /** Stores the companion; throws when it fails */
  onSubmit: (creature: string, name: string) => Promise<void>;
  /** More fields under the name (the DM's comment) */
  extra?: ReactNode;
  /** Message when `onSubmit` fails */
  failedText?: string;
  /** Only creatures this accepts are listed (summon spells) */
  filter?: (entry: MonsterIndexEntry) => boolean;
  /** Name to keep instead of the creature's name (a familiar taking a new form) */
  defaultName?: string;
}) {
  const t = dictionary.characters.companions;
  const disabled = useDisabledEntries();
  const [index, setIndex] = useState<MonsterIndexEntry[] | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<MonsterIndexEntry | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const creatureTypes = dictionary.vocabulary.creatureTypes as Record<string, string>;

  useEffect(() => {
    let active = true;
    void loadMonsterIndex().then((list) => active && setIndex(list));
    return () => {
      active = false;
    };
  }, []);

  const words = useMemo(() => new Map((index ?? []).map((entry) => [entry.slug, Object.values(entry.name).flatMap((text) => searchWords(text))])), [index]);
  const tokens = searchWords(query);
  const nameOf = (entry: MonsterIndexEntry) => localize(entry.name, lang, ['en']);
  const matches = (index ?? [])
    .filter((entry) => !disabled.has(srdKey('monster', entry.slug)) && (!filter || filter(entry)))
    .filter((entry) => tokens.every((token) => (words.get(entry.slug) ?? []).some((word) => wordMatches(token, word))))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b), lang));

  const choose = (entry: MonsterIndexEntry) => {
    setChosen(entry);
    setName(defaultName ?? nameOf(entry));
  };

  const submit = async () => {
    if (!chosen || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(srdMonsterRef(chosen.slug), name.trim());
    } catch (err) {
      console.error('[companions] Saving failed:', err);
      setError(failedText ?? t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  const facts = (entry: MonsterIndexEntry) =>
    [formatMessage(t.challenge, { cr: formatChallengeRating(entry.challengeRating) }), entry.creatureType ? creatureTypes[entry.creatureType] : null].filter(Boolean).join(', ');

  if (chosen) {
    return (
      <div className="space-y-4">
        <p className="text-xs text-fg-secondary">{hint}</p>
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          <PictureRow
            picture={<CreaturePicture image={chosen.image} />}
            name={nameOf(chosen)}
            detail={facts(chosen)}
            end={
              <Button onClick={() => setChosen(null)}>
                {t.change}
              </Button>
            }
          />
        </ul>
        <TextField label={t.name} value={name} onChange={setName} maxLength={COMPANION_LIMITS.name} required />
        {extra}
        {error && <Alert tone="danger">{error}</Alert>}
        <div>
          <Button variant="primary" className="w-full" busy={busy} disabled={busy || !name.trim()} onClick={() => void submit()}>
            {submitLabel}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-fg-secondary">{hint}</p>
      <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.searchPlaceholder} clearLabel={dictionary.ui.clearSearch} />
      {index === null ? (
        <p className="flex items-center gap-2 text-xs text-fg-secondary">
          <Icon name="loader" className="animate-spin" />
          {t.loading}
        </p>
      ) : index.length === 0 ? (
        <Alert tone="danger">{t.loadFailed}</Alert>
      ) : matches.length === 0 ? (
        <p className="text-xs text-fg-secondary">{t.noMatch}</p>
      ) : (
        <>
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {matches.slice(0, PICKER_LIMIT).map((entry) => (
              <PictureRow key={entry.slug} picture={<CreaturePicture image={entry.image} />} name={nameOf(entry)} detail={facts(entry)} onOpen={() => choose(entry)} />
            ))}
          </ul>
          {matches.length > PICKER_LIMIT && <p className="text-2xs text-fg-muted">{formatMessage(t.more, { count: matches.length - PICKER_LIMIT })}</p>}
        </>
      )}
    </div>
  );
}
