/** Day and time as the overview writes them: "Heute um 17:08", "Gestern", "Sonntag", then the date */
export function dayTime(lang: string, iso: string, now = new Date()): string {
  const at = new Date(iso);
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  const days = day(now) - day(at);
  const capital = (text: string) => text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
  const relative = () => capital(new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-days, 'day'));
  if (days === 0) return `${relative()}, ${new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(at)}`;
  if (days === 1) return relative();
  if (days > 1 && days < 7) return capital(new Intl.DateTimeFormat(lang, { weekday: 'long' }).format(at));
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(at);
}
