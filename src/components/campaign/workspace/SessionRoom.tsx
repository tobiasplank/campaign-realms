/**
 * Keeps the room of the session clock's row on narrow windows
 * until it is loaded, so the page below never moves (`[UI-6]`). It stands
 * only while a session runs. A folded clock takes no room; whether this
 * device folded it says `data-clock-folded` on the page (SessionFold.astro).
 */
export default function SessionRoom() {
  return (
    <div className="shrink-0" aria-hidden="true">
      <div className="h-10.5 border-b border-line-subtle lg:hidden in-data-[clock-folded]:hidden" />
    </div>
  );
}
