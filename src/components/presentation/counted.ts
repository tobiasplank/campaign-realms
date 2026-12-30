/** A text with a number in the form the language needs */
import type { Locale } from '../../i18n';
import { formatMessage } from '../../lib/ui/format';

export const counted = (forms: { one: string; other: string }, count: number, lang: Locale): string =>
  formatMessage(new Intl.PluralRules(lang).select(count) === 'one' ? forms.one : forms.other, { count: new Intl.NumberFormat(lang).format(count) });
