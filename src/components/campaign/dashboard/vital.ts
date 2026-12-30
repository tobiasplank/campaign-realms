/** What the campaign's overview shows of a character's sheet; read by Vitals.tsx, which loads late */
export interface Vital {
  /** null: not shared with the reader, or closed */
  hp: { current: number; max: number } | null;
  armor: number;
  initiative: number;
  spells: boolean;
}
