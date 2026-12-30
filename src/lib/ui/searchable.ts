/** Lower case without diacritics, for searching names in every language */
export const searchable = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
