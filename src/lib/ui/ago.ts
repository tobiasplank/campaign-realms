/** "vor 2 Stunden", "gestern": how long ago something was, in minutes, hours or days; `short` where it is tight: "vor 2 Std." */
export function ago(lang: string, iso: string, now = Date.now(), style: Intl.RelativeTimeFormatStyle = 'long'): string {
  const time = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style });
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(minutes) < 60) return time.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return time.format(hours, 'hour');
  return time.format(Math.round(hours / 24), 'day');
}
