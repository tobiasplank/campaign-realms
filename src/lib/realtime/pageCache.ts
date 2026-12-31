/**
 * Browsers keep a page that was left, to show it at once when somebody goes
 * back. Its live streams would stay open there, and without HTTP/2 only six
 * connections to a server are allowed: after a few pages nothing would load
 * any more. So streams close when their page is left and open again when it
 * comes back.
 */

/** Returns what ends the watch. `back` runs only on a page that was kept. */
export function onPageKept({ away, back }: { away: () => void; back: () => void }): () => void {
  const onShow = (event: Event) => {
    if ((event as PageTransitionEvent).persisted) back();
  };
  window.addEventListener('pagehide', away);
  window.addEventListener('pageshow', onShow);
  return () => {
    window.removeEventListener('pagehide', away);
    window.removeEventListener('pageshow', onShow);
  };
}
