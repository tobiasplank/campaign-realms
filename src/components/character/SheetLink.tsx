/**
 * The way from a character's picture or name to its sheet (plan
 * 20261221_plan_next_stage/04_audit_speed_and_structure.md, FB-12): the own
 * sheet for own characters, the campaign's view for all others. The sheet's
 * `BackLink` leads back to the page the reader came from and names it
 * (`src/lib/ui/backTarget.ts`). Characters that left the campaign, and
 * places without a provider, show the content without a link.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characters';
import { sheetHrefs } from '../../lib/characters/paths';
import type { CampaignCharacterRecord } from '../../lib/characters/wire';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/play.css';

interface SheetTargets {
  hrefs: ReadonlyMap<string, string>;
  /** "Open the sheet of {name}" */
  label: string;
}

const SheetContext = createContext<SheetTargets | null>(null);

interface SheetLinkProviderProps {
  records: readonly Pick<CampaignCharacterRecord, 'id' | 'publicId' | 'owner'>[];
  userId: string;
  campaignPublicId: string;
  dictionary: TranslationDictionary;
  children: ReactNode;
}

export function SheetLinkProvider({ records, userId, campaignPublicId, dictionary, children }: SheetLinkProviderProps) {
  const label = dictionary.characters.card.openNamed;
  const value = useMemo(() => ({ hrefs: sheetHrefs(records, userId, campaignPublicId), label }), [records, userId, campaignPublicId, label]);
  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
}

/** Address of a character's sheet for this reader; null when there is none to open */
export const useSheetHref = (characterId: string | null | undefined): string | null => {
  const targets = useContext(SheetContext);
  return (characterId && targets?.hrefs.get(characterId)) || null;
};

interface SheetLinkProps {
  characterId: string | null | undefined;
  name: string;
  /** A picture without text of its own: the link says whose sheet it opens */
  picture?: boolean;
  className?: string;
  children: ReactNode;
}

export default function SheetLink({ characterId, name, picture = false, className, children }: SheetLinkProps) {
  const targets = useContext(SheetContext);
  const href = useSheetHref(characterId);
  if (!targets || !href) return <>{children}</>;
  const label = formatMessage(targets.label, { name });
  return (
    <a href={href} className={['realm-sheet-link', className].filter(Boolean).join(' ')} data-picture={picture || undefined} title={label} aria-label={picture ? label : undefined}>
      {children}
    </a>
  );
}
