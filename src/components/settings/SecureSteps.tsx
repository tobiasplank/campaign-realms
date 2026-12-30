/** The steps that shut someone else out of the account, the next one as the button (pages/settings/secure.astro) */
import '../../styles/settings.css';
import SignOutEverywhere from './SignOutEverywhere';
import Icon from '../base/Icon';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import { fromSecure, securePath, type SecureStep } from '../../lib/ui/settingsWays';

const STEPS = [
  { key: 'everywhere', href: null },
  { key: 'password', href: '/settings/password' },
  { key: 'app', href: '/settings/app' },
  { key: 'words', href: '/settings/vault?next=words' },
] as const satisfies readonly { key: SecureStep; href: string | null }[];

export default function SecureSteps({ lang, userId, done }: { lang: Locale; userId: string; done: readonly SecureStep[] }) {
  const t = getTranslations(lang).settings.secure;
  const next = STEPS.find(({ key }) => !done.includes(key));
  return (
    <div>
      <ul className="realm-surface realm-list-rule realm-settings-rows">
        {STEPS.map(({ key, href }) => {
          const isDone = done.includes(key);
          return (
            <li key={key}>
              <span className="realm-settings-rows__words">
                {href && !isDone ? (
                  <a href={fromSecure(href, done)} className="after:absolute after:inset-0">
                    {t[key]}
                  </a>
                ) : (
                  t[key]
                )}
                <span className="realm-settings-rows__detail">{isDone ? t.done : key === next?.key ? t.next : t[`${key}Hint`]}</span>
              </span>
              {(isDone || href) && <Icon name={isDone ? 'check-circle' : 'chevron-right'} size="1.25rem" />}
            </li>
          );
        })}
      </ul>
      <div className="realm-settings__ways">
        {next &&
          (next.href ? (
            <a href={fromSecure(next.href, done)} className="realm-btn realm-btn--primary">
              {t[next.key]}
            </a>
          ) : (
            <SignOutEverywhere lang={lang} userId={userId} back={securePath(['everywhere', ...done])} next />
          ))}
        <a href="/settings/profile" className={`realm-btn realm-btn--${next ? 'ghost' : 'primary'}`}>
          {next ? t.later : t.finished}
        </a>
      </div>
    </div>
  );
}
