/**
 * The two fields for a new password with what it needs: every point a red dot
 * that turns into a green check while someone types, below it the exact reason
 * when something is easy to guess, and a proposal made on the device. Used
 * wherever a password is set (registration, reset, settings, vault). Rules in
 * src/lib/auth/passwordRules.ts; the server asks them again for the account.
 *
 * It stops the submit of a form it is not ready for, so the forms around it,
 * islands and page scripts alike, only see passwords that pass. The proposal
 * is neither sent nor kept.
 */
import '../../styles/new-password.css';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Button from '../base/Button';
import Icon from '../base/Icon';
import TextField from '../base/TextField';
import { getTranslations } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import { pageLocale } from '../../i18n/load';
import '../../i18n/parts/base';
import { generatePassword } from '../../lib/auth/generatePassword';
import { checkPassword, loadCommonWords, PASSWORD_LENGTH, type AboutMember, type PasswordCheck, type PasswordKind, type Pattern } from '../../lib/auth/passwordRules';
import { formatMessage } from '../../lib/ui/format';
import { REFUSED, typedPassword, type Refusal } from '../../lib/ui/newPasswordForm';
import { showToast } from '../../lib/ui/toast';

export type NewPasswordLabels = TranslationDictionary['auth']['newPassword'];

interface NewPasswordProps {
  kind: PasswordKind;
  labels: NewPasswordLabels;
  passwordLabel: string;
  confirmLabel: string;
  /** What must not stand in it; the registration reads it from its own fields */
  about?: AboutMember;
  /** Names of the inputs in the same form that say who it is */
  aboutFields?: { username?: string; email?: string };
  /** There may be earlier ones, which are compared when it is saved */
  replaces?: boolean;
  /** What the server or the vault said against it */
  error?: string | null;
  /** That it is one of the last ones */
  wasUsed?: boolean;
}

type State = 'open' | 'met' | 'later';
const Mark = ({ state }: { state: State }) => <span className="realm-pass-needs__mark">{state === 'met' && <Icon name="check" />}</span>;
/** More reasons at once help nobody */
const REASONS_MAX = 3;

/** What is said about the patterns; a few characters are no reason while it is still short */
const reasonsOf = (check: PasswordCheck): Pattern[] => (check.patterns ?? []).filter((pattern) => pattern.kind !== 'few' || check.length).slice(0, REASONS_MAX);

export default function NewPassword({ kind, labels, passwordLabel, confirmLabel, about, aboutFields, replaces = false, error = null, wasUsed = false }: NewPasswordProps) {
  const root = useRef<HTMLDivElement>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [common, setCommon] = useState<ReadonlySet<string> | null>(null);
  const [typedAbout, setTypedAbout] = useState<AboutMember>({});
  const [proposed, setProposed] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ field: 'password' | 'confirm'; text: string; wasUsed?: boolean } | null>(null);
  const [said, setSaid] = useState('');
  const listId = useId();
  const member = useMemo<AboutMember>(() => ({ ...about, ...typedAbout }), [about, typedAbout]);
  const min = PASSWORD_LENGTH[kind];
  const check = useMemo(() => checkPassword(password, kind, common, member), [password, kind, common, member]);

  // The page came from the server: what was typed before this ran is taken over,
  // and the eye, which reads its language in the browser, gets its name
  useEffect(() => {
    const typed = (field: string) => root.current?.querySelector<HTMLInputElement>(`[data-field="${field}"]`)?.value ?? '';
    setPassword((now) => now || typed('password'));
    setConfirm((now) => now || typed('confirm'));
    for (const eye of root.current?.querySelectorAll('.realm-reveal') ?? []) eye.setAttribute('aria-label', getTranslations(pageLocale()).ui.showPassword);
  }, []);

  const readWords = useCallback(async () => {
    try {
      const words = await loadCommonWords();
      setCommon(words);
      return words;
    } catch (err) {
      console.error('[password] Loading the common words failed:', err instanceof Error ? err.name : 'unknown');
      return null;
    }
  }, []);

  const usernameField = aboutFields?.username;
  const emailField = aboutFields?.email;
  const readAbout = useCallback(
    (form: HTMLFormElement): AboutMember => {
      const value = (name: string | undefined) => (name ? form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value : undefined);
      return { ...(usernameField ? { username: value(usernameField) } : {}), ...(emailField ? { email: value(emailField) } : {}) };
    },
    [usernameField, emailField],
  );

  // The form around it
  useEffect(() => {
    const form = root.current?.closest('form');
    if (!form) return;
    let passing = false;
    const submit = (event: Event) => {
      if (passing) return;
      const typed = typedPassword(form);
      // Filled in by the browser without a word to the page
      setPassword(typed.password);
      setConfirm(typed.confirm);
      const nowAbout = readAbout(form);
      setTypedAbout(nowAbout);
      const stop = () => {
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      const refuse = (field: 'password' | 'confirm', text: string) => {
        setProblem({ field, text });
        form.querySelector<HTMLInputElement>(`[data-field="${field}"]`)?.focus();
      };
      const judge = (words: ReadonlySet<string>): boolean => {
        if (!checkPassword(typed.password, kind, words, { ...about, ...nowAbout }).ok) refuse('password', labels.notYet);
        else if (typed.password !== typed.confirm) refuse('confirm', labels.different);
        else return true;
        return false;
      };
      if (common) return judge(common) ? setProblem(null) : stop();
      stop();
      void readWords().then((words) => {
        if (!words) return refuse('password', labels.wordsMissing);
        if (!judge(words)) return;
        passing = true;
        form.requestSubmit();
        passing = false;
      });
    };
    // After React has read the field: rendering in between would put the old text back
    const input = () => void window.setTimeout(() => setTypedAbout(readAbout(form)));
    const refused = (event: CustomEventInit<Refusal>) => {
      if (event.detail) return setProblem({ field: 'password', ...event.detail });
      setPassword('');
      setConfirm('');
      setProposed(null);
      setProblem(null);
    };
    form.addEventListener('submit', submit, true);
    if (usernameField || emailField) form.addEventListener('input', input);
    form.addEventListener(REFUSED, refused);
    return () => {
      form.removeEventListener('submit', submit, true);
      form.removeEventListener('input', input);
      form.removeEventListener(REFUSED, refused);
    };
  }, [about, common, kind, labels, usernameField, emailField, readAbout, readWords]);

  const shown = problem ?? (error ? { field: 'password' as const, text: error, wasUsed } : null);
  const reasons = reasonsOf(check);
  const reasonText = ({ kind: why, part }: Pattern) => formatMessage(labels.why[why], { part });
  /** A red point never stands without its reason */
  const whyGuessed = (): string[] => {
    if (!password) return [labels.untyped];
    if (!check.patterns) return check.tooLong ? [] : [labels.checking];
    return reasons.length > 0 || check.patterns.length === 0 ? reasons.map(reasonText) : [labels.tooShort];
  };
  const needs: { key: string; text: string; state: State; why?: string[] }[] = [
    { key: 'length', text: formatMessage(labels.length, { min }), state: check.length && !check.tooLong ? 'met' : 'open', why: check.tooLong ? [labels.tooLong] : undefined },
    { key: 'letters', text: labels.letters, state: check.letters ? 'met' : 'open' },
    { key: 'digit', text: labels.digit, state: check.digit ? 'met' : 'open' },
    { key: 'special', text: labels.special, state: check.special ? 'met' : 'open' },
    { key: 'patterns', text: labels.patterns, state: check.patterns?.length === 0 ? 'met' : 'open', why: whyGuessed() },
    ...(replaces ? [{ key: 'used', text: labels.used, state: shown?.wasUsed ? ('open' as const) : ('later' as const) }] : []),
  ];
  const judged = needs.filter((need) => need.state !== 'later');
  const met = judged.filter((need) => need.state === 'met').length;

  // Said once someone pauses, not with every key
  const summary = password ? [formatMessage(labels.progress, { met, all: judged.length }), ...reasons.map(reasonText)].join(' ') : '';
  useEffect(() => {
    const timer = window.setTimeout(() => setSaid(summary), 900);
    return () => window.clearTimeout(timer);
  }, [summary]);

  // Typed before this ran, or filled in by the browser
  useEffect(() => {
    if (password && !common) void readWords();
  }, [password, common, readWords]);

  const isSame = password !== '' && password === confirm;
  const type = (next: string) => {
    setPassword(next);
    setProposed(null);
    setProblem(null);
  };
  const propose = async () => {
    const words = common ?? (await readWords());
    if (!words) return setProblem({ field: 'password', text: labels.wordsMissing });
    const next = generatePassword(kind, words, member);
    setPassword(next);
    setConfirm(next);
    setProposed(next);
    setProblem(null);
  };
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => showToast(labels.copied),
      () => showToast(labels.copyFailed, 'danger'),
    );

  const below = (field: 'password' | 'confirm') => (shown?.field === field ? shown.text : null);
  return (
    <div ref={root} className="space-y-4" onFocus={() => void (common ?? readWords())}>
      <TextField type="password" label={passwordLabel} field="password" value={password} onChange={type} autoComplete="new-password" error={below('password')} required />
      <div>
        <p id={listId} className="sr-only">
          {labels.listLabel}
        </p>
        <ul className="realm-pass-needs" aria-labelledby={listId}>
          {needs.map(({ key, text, state, why }) => (
            <li key={key} className="realm-pass-needs__item" data-state={state}>
              <Mark state={state} />
              <div>
                {text}
                {state !== 'later' && <span className="sr-only"> {state === 'met' ? labels.met : labels.open}</span>}
                {why?.map((reason) => (
                  <p key={reason} className="realm-pass-needs__why" data-open={!password || undefined}>
                    {reason}
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <p className="sr-only" role="status">
          {said}
        </p>
      </div>
      {proposed ? (
        <div className="realm-surface realm-pass-proposed">
          <code className="realm-pass-proposed__text">{proposed}</code>
          <div className="realm-pass-proposed__ways">
            <Button size="sm" icon="copy" onClick={() => void copy(proposed)}>
              {labels.copy}
            </Button>
            <Button size="sm" variant="ghost" icon="dices" onClick={() => void propose()}>
              {labels.another}
            </Button>
          </div>
          <p className="text-xs text-fg-secondary">{labels.proposedHint}</p>
        </div>
      ) : (
        <Button size="sm" icon="dices" className="-ml-2.5" onClick={() => void propose()}>
          {labels.propose}
        </Button>
      )}
      <div className="space-y-2">
        <TextField
          type="password"
          label={confirmLabel}
          field="confirm"
          value={confirm}
          onChange={(next) => {
            setConfirm(next);
            setProblem(null);
          }}
          autoComplete="new-password"
          error={below('confirm')}
          required
        />
        <div role="status">
          {/* Nothing to compare yet, or the field's own error says the same */}
          {confirm && !below('confirm') && (
            <p className="realm-pass-needs realm-pass-needs__item" data-state={isSame ? 'met' : 'open'}>
              <Mark state={isSame ? 'met' : 'open'} />
              {isSame ? labels.same : labels.notSame}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
