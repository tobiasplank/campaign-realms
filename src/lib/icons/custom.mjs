// @ts-check
/**
 * CampaignRealms' own icons (prefix `realm:` in manifest.mjs): thematic
 * stroke icons for the module areas, drawn on the Lucide grid (24 x 24,
 * round caps) so they sit next to the interface symbols. Project artwork,
 * licensed with the application.
 */
const STROKE = '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75">';

/** @param {string} paths */
const icon = (paths) => ({ viewBox: '0 0 24 24', body: STROKE + paths + '</g>' });

/** @type {Record<string, { viewBox: string; body: string }>} */
export const REALM_ICONS = {
  // Somebody on the ground with a bent knee: the condition Prone on maps
  prone: { viewBox: '0 0 24 24', body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -3)"><circle cx="3.6" cy="13.4" r="3" fill="currentColor" stroke="none"/><path d="M9.2 14.6h5.3" stroke-width="4.4"/><path d="M14.5 14.8l3.4-5.6 3.4 6.4" stroke-width="2.8"/><path d="M1.5 21h21" stroke-width="1.8"/></g>' },
  // Compass rose
  overview: icon('<circle cx="12" cy="12" r="9"/><path d="M12 4.5l1.8 5.7 5.7 1.8-5.7 1.8L12 19.5l-1.8-5.7L4.5 12l5.7-1.8z"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
  // Companions (hoods)
  players: icon('<path d="M2.5 20c0-5 1.6-9.5 5.5-11 3.9 1.5 5.5 6 5.5 11"/><path d="M5.5 15.5a2.5 2.5 0 0 1 5 0"/><path d="M13 9.4c.9-.9 2-1.7 3-2.4 3.9 1.5 5.5 6 5.5 11.5V20h-5"/><path d="M14.3 13.6a2.4 2.4 0 0 1 4.2 1.2"/>'),
  // Quill
  logs: icon('<path d="M20 3C13 3 8.5 8 7.5 15"/><path d="M20 3c0 6.5-4.5 11.5-12 12.3"/><path d="M11 10.5l3-.5M9.5 13l3.5-.3"/><path d="M7.5 15 5 21"/><path d="M3 21h8"/>'),
  // Folio with clasp
  codex: icon('<path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z"/><path d="M5 20.5A2.5 2.5 0 0 0 7.5 23"/><path d="M5 20.5V5.5"/><path d="M12 7.5l2 2.5-2 2.5-2-2.5z"/><path d="M19 9h2v3h-2"/>'),
  // Shield with crossed swords
  encounters: icon('<path d="M12 21c-3.6-1.7-5.5-4.3-5.5-8V8.5L12 6.5l5.5 2V13c0 3.7-1.9 6.3-5.5 8z"/><path d="M3 3l5 5M21 3l-5 5"/><path d="M2.5 6.5l2-2M21.5 6.5l-2-2"/><path d="M12 10v6M9.5 12.5h5"/>'),
  // Diary with bookmark
  journal: icon('<rect x="5" y="3" width="13" height="18" rx="1.5"/><path d="M8 3v18"/><path d="M14 3v6l1.5-1.2L17 9V3"/><path d="M11 13.5a2.5 2.5 0 1 0 3.5 2.3 2 2 0 0 1-3.5-2.3z"/>'),
  // Globe
  world: icon('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3z"/>'),
  // Folded map
  maps: icon('<path d="M3 6.5l5.5-2.5 7 2.5 5.5-2.5v13.5l-5.5 2.5-7-2.5L3 20z"/><path d="M8.5 4v13.5M15.5 6.5V20"/><path d="M10.5 10l3 3M13.5 10l-3 3"/>'),
  // Hourglass
  planning: icon('<path d="M6 3h12M6 21h12"/><path d="M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/><path d="M9.5 18.5c1-.9 1.8-1.3 2.5-1.3s1.5.4 2.5 1.3"/><path d="M10 7.5h4"/>'),
  // Scroll with seal
  quests: icon('<path d="M8 3h10a2 2 0 0 1 2 2v1.5h-4"/><path d="M8 3a2 2 0 0 0-2 2v13"/><path d="M16 5v11"/><path d="M6 18a3 3 0 0 0 3 3h7"/><circle cx="16" cy="18" r="3"/><path d="M15 19.8l-.8 2.7M17 19.8l.8 2.7"/><path d="M9 8h4M9 11h4"/>'),
  // Sealed letter
  documents: icon('<rect x="2.5" y="5" width="19" height="14" rx="1.5"/><path d="M3 6l6.9 5.6M21 6l-6.9 5.6"/><circle cx="12" cy="13" r="2.6"/><path d="M3.2 18.3l5-4.2M20.8 18.3l-5-4.2"/>'),
  // Market stall
  shops: icon('<path d="M3.5 9.5 5.5 4h13l2 5.5"/><path d="M3.5 9.5a2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0"/><path d="M5 11.5V20h14v-8.5"/><path d="M10 20v-4.5a2 2 0 0 1 4 0V20"/>'),
  // Stack of books
  content: icon('<rect x="3" y="16" width="16" height="4.5" rx="1"/><rect x="5" y="11.5" width="15" height="4.5" rx="1"/><rect x="3.5" y="7" width="14" height="4.5" rx="1"/><path d="M8 18.3h3M10 13.8h3M7.5 9.3h3"/><path d="M15 3.5l4 3.5"/>'),
  // Rune wheel
  settings: icon('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/><path d="M6.4 6.4l1.6 1.6M16 16l1.6 1.6M17.6 6.4 16 8M8 16l-1.6 1.6"/>'),
};
