/**
 * Which characters and memberships a player learns from the unlock recipients
 * (plan section 7.9, phases 10b and P4c): their own characters, and those of
 * the parties one of them is an active member of. Their own always count: a
 * character without a party carries papers, too.
 */
interface CharacterRow {
  id: string;
  owner_id: string;
}
interface MembershipRow {
  party_id: string;
  character_id: string;
  status: string;
}

export function recipientsForPlayer<C extends CharacterRow, M extends MembershipRow>(characters: readonly C[], memberships: readonly M[], userId: string): { characters: C[]; memberships: M[] } {
  const own = new Set(characters.filter((row) => row.owner_id === userId).map((row) => row.id));
  const parties = new Set(memberships.filter((row) => row.status === 'active' && own.has(row.character_id)).map((row) => row.party_id));
  const shown = memberships.filter((row) => row.status === 'active' && parties.has(row.party_id));
  const inParties = new Set(shown.map((row) => row.character_id));
  return { characters: characters.filter((row) => own.has(row.id) || inParties.has(row.id)), memberships: shown };
}
