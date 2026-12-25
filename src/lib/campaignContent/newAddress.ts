/**
 * The address of the wizard for new content remembers that only DM roles
 * shall see it (`visibility=gm`), so loading the page again never makes the
 * entry one for the party. The server knows the visibility of every entry
 * anyway ([SEC-1]); names and descriptions stay out of the address.
 */
const PARAM = 'visibility';

/** Whether new content starts for DM roles only; anything but the party's own word counts as that */
export function startsHidden(search: string): boolean {
  const values = new URLSearchParams(search).getAll(PARAM);
  return values.some((value) => value !== 'party');
}

/** The same address with or without the word that only DM roles see the entry */
export function withHidden(href: string, hidden: boolean): string {
  const url = new URL(href);
  if (hidden) url.searchParams.set(PARAM, 'gm');
  else url.searchParams.delete(PARAM);
  return url.pathname + url.search + url.hash;
}
