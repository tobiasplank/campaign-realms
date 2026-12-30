/**
 * The twelve recovery words, each in its place: typed one after the other,
 * pasted at once or read from the saved file. Used to open the vault again and
 * to set a new password for the sign-in. The words stay on this device.
 */
import '../../styles/words.css';
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { allSeedWords, placeSeedWords, SEED_WORDS, seedWordsIn } from '../../lib/crypto/seedText';
import { formatMessage } from '../../lib/ui/format';

export const NO_WORDS: readonly string[] = Array.from({ length: SEED_WORDS }, () => '');

/** More than any file with twelve words has */
const FILE_BYTES_MAX = 20_000;

interface WordsFieldProps {
  labels: TranslationDictionary['identity']['words'];
  words: readonly string[];
  onChange: (words: string[]) => void;
  error?: string | null;
}

export default function WordsField({ labels, words, onChange, error }: WordsFieldProps) {
  const id = useId();
  const root = useRef<HTMLFieldSetElement>(null);
  const [unread, setUnread] = useState<string | null>(null);
  // Shown once the browser is known to read the clipboard
  const [pastes, setPastes] = useState(false);
  useEffect(() => setPastes(typeof navigator.clipboard?.readText === 'function'), []);
  const problem = unread ?? error;
  const filled = words.filter(Boolean).length;

  const change = (next: string[]) => {
    setUnread(null);
    onChange(next);
  };
  const focusOn = (at: number) => root.current?.querySelectorAll<HTMLInputElement>('input[type="text"]')[Math.min(at, SEED_WORDS - 1)]?.focus();

  const paste = (event: ClipboardEvent, at: number) => {
    const text = event.clipboardData.getData('text/plain');
    const count = seedWordsIn(text).length;
    if (count < 2) return;
    event.preventDefault();
    change(placeSeedWords(words, at, text));
    focusOn(count >= SEED_WORDS ? SEED_WORDS - 1 : at + count);
  };
  // The space between two words leads to the next place
  const next = (event: KeyboardEvent, at: number) => {
    if (event.key !== ' ') return;
    event.preventDefault();
    if (words[at]) focusOn(at + 1);
  };
  const type = (at: number, text: string) => {
    // Keyboards of phones and password managers may bring several words without a paste
    if (seedWordsIn(text).length > 1) return change(placeSeedWords(words, at, text));
    change(words.map((word, index) => (index === at ? text.trim().toLowerCase() : word)));
  };
  const read = async (file: File | undefined) => {
    if (!file) return;
    const found = file.size > FILE_BYTES_MAX ? null : allSeedWords(await file.text().catch(() => ''));
    if (found) change(found);
    else setUnread(labels.unread);
  };
  const pasteAll = async () => {
    // Safari and Firefox ask once more; whoever says no pastes by hand
    const text = await navigator.clipboard.readText().catch(() => null);
    const found = text === null ? null : allSeedWords(text);
    if (!found) return setUnread(text === null ? labels.pasteFailed : labels.pasteEmpty);
    change(found);
    focusOn(SEED_WORDS - 1);
  };

  return (
    <fieldset ref={root} className="realm-words" aria-describedby={problem ? `${id}-error` : undefined}>
      <legend className="realm-field-label">{labels.label}</legend>
      {pastes && (
        <button type="button" className="realm-words__paste" onClick={() => void pasteAll()}>
          {labels.paste}
        </button>
      )}
      <ol className="realm-words__places">
        {words.map((word, index) => (
          <li key={index}>
            <small aria-hidden="true">{index + 1}</small>
            <input
              type="text"
              className="realm-input realm-input--field"
              value={word}
              required
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint={index < SEED_WORDS - 1 ? 'next' : 'done'}
              aria-label={formatMessage(labels.word, { number: index + 1 })}
              aria-invalid={error ? true : undefined}
              onChange={(event) => type(index, event.target.value)}
              onPaste={(event) => paste(event, index)}
              onKeyDown={(event) => next(event, index)}
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <label className="realm-btn realm-btn--ghost realm-btn--sm">
          <Icon name="files" />
          {labels.file}
          <input
            type="file"
            accept=".txt,text/plain"
            className="sr-only"
            onChange={(event) => {
              void read(event.target.files?.[0]);
              // The same file may be chosen again
              event.target.value = '';
            }}
          />
        </label>
        <span className="text-2xs text-fg-secondary">{formatMessage(labels.count, { count: filled })}</span>
      </div>
      {problem && (
        <p id={`${id}-error`} className="realm-field-error" role="alert">
          <Icon name="alert-circle" />
          <span>{problem}</span>
        </p>
      )}
    </fieldset>
  );
}
