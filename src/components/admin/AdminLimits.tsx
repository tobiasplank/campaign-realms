/**
 * Admin area: limits of the plan (plan_limits, redesign stage 11), grouped by
 * whom they hold for. Storage in megabytes; a wrong number is named in its
 * row before anything is sent.
 */
import { useId, useRef, useState, type SubmitEvent } from 'react';
import Button from '../base/Button';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/admin';
import { parsePlanLimitsInput, PLAN_LIMIT_FIELDS, type PlanLimitKey, type PlanLimitValues } from '../../lib/storage/planLimits';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import '../../styles/admin.css';
import { postAdmin } from './adminFetch';
import { useUnsaved } from './useUnsaved';

const GROUPS = {
  account: ['user_text_bytes', 'user_media_bytes', 'max_owned_campaigns', 'max_owned_characters', 'max_reserve_characters'],
  campaign: ['campaign_text_bytes', 'campaign_media_bytes', 'campaign_map_bytes', 'max_campaign_seats'],
  both: ['max_rows_per_subject', 'max_revisions_per_item'],
} as const satisfies Record<string, readonly PlanLimitKey[]>;

type Texts = Record<PlanLimitKey, string>;
const textsOf = (values: PlanLimitValues): Texts => {
  const texts = {} as Texts;
  for (const { key } of PLAN_LIMIT_FIELDS) texts[key] = String(values[key]);
  return texts;
};

/** `limits` in the units of the form (toFormValue) */
export default function AdminLimits({ limits, lang }: { limits: PlanLimitValues; lang: Locale }) {
  const { limitsSection: text, messages } = getTranslations(lang).admin;
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [saved, setSaved] = useState(() => textsOf(limits));
  const [values, setValues] = useState(saved);
  const [wrong, setWrong] = useState<PlanLimitKey[]>([]);
  const [busy, setBusy] = useState(false);
  const whole = new Intl.NumberFormat(lang);

  const keys = PLAN_LIMIT_FIELDS.map((field) => field.key);
  const changed = keys.filter((key) => values[key].trim() !== saved[key]);
  useUnsaved(changed.length > 0);

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    const invalid = keys.filter((key) => !parsePlanLimitsInput({ [key]: values[key].trim() }).ok);
    setWrong(invalid);
    if (invalid.length > 0) {
      const first = [...Object.values(GROUPS).flat()].find((key) => invalid.includes(key));
      form.current?.querySelector<HTMLInputElement>(`[data-limit="${first}"]`)?.focus();
      return;
    }
    if (changed.length === 0) {
      showToast(messages.nothingChanged, 'info');
      return;
    }
    setBusy(true);
    try {
      // Only what changed: megabytes are rounded, and another admin's change stays
      const result = await postAdmin('/api/admin/plan-limits', Object.fromEntries(changed.map((key) => [key, Number(values[key])])));
      if (!result.ok) {
        showToast(result.status === 400 ? messages.limitsInvalid : messages.limitsError, 'danger');
        return;
      }
      setSaved(textsOf(Object.fromEntries(keys.map((key) => [key, Number(values[key])])) as PlanLimitValues));
      showToast(messages.limitsSaved, 'success');
    } catch (err) {
      console.error('[admin] Saving the limits failed:', err instanceof Error ? err.name : 'unknown');
      showToast(messages.limitsError, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const rangeOf = (key: PlanLimitKey) => {
    const field = PLAN_LIMIT_FIELDS.find((entry) => entry.key === key);
    if (!field) return '';
    const pattern = field.unit === 'mb' ? text.rangeMb : key === 'max_campaign_seats' ? text.rangeSeats : key === 'max_reserve_characters' ? text.rangeReserve : text.rangeCount;
    return formatMessage(pattern, { min: whole.format(field.min), max: whole.format(field.max) });
  };

  const group = (name: keyof typeof GROUPS) => (
    <section key={name} aria-labelledby={`${id}-${name}`}>
      <h2 id={`${id}-${name}`} className="realm-on-picture mb-1.5 font-serif text-2xl text-heading">
        {text.groups[name]}
      </h2>
      <div className="realm-surface realm-list-rule px-4">
        {GROUPS[name].map((key) => {
          const isWrong = wrong.includes(key);
          return (
            <div key={key} className="flex items-center justify-between gap-4 py-2.5">
              <label htmlFor={`${id}-${key}`} className="min-w-0 text-sm font-bold">
                {text.labels[key]}
                <span id={`${id}-${key}-range`} className={`block text-2xs font-normal ${isWrong ? 'text-danger' : 'text-fg-secondary'}`}>
                  {isWrong ? `${messages.limitsInvalid} ${rangeOf(key)}` : rangeOf(key)}
                </span>
              </label>
              <span className="w-28 shrink-0">
                <input
                  id={`${id}-${key}`}
                  data-limit={key}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  className="realm-input realm-input--field text-center font-serif text-lg"
                  value={values[key]}
                  aria-invalid={isWrong || undefined}
                  aria-describedby={`${id}-${key}-range`}
                  onChange={(event) => {
                    setValues((current) => ({ ...current, [key]: event.target.value }));
                    setWrong((current) => current.filter((entry) => entry !== key));
                  }}
                />
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <form ref={form} onSubmit={save} className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2" noValidate>
      <p className="text-xs lg:col-span-2">{text.intro}</p>
      <div className="contents lg:block lg:space-y-6">
        {group('account')}
        <div className="order-1">{group('both')}</div>
      </div>
      <div className="contents lg:block lg:space-y-4">
        {group('campaign')}
        <p className="order-2 text-xs">{text.lowerNote}</p>
      </div>
      <div className="realm-admin__action order-3">
        <Button type="submit" variant="primary" busy={busy}>
          {text.saveBtn}
        </Button>
      </div>
    </form>
  );
}
