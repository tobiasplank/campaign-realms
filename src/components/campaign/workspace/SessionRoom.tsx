/**
 * Keeps the room of the session bar and of the clock row on narrow windows
 * until they are loaded, so the page below never moves (`[UI-6]`). It stands
 * only while a session runs. A folded clock takes no room; whether this
 * device folded it says `data-clock-folded` on the page (SessionFold.astro).
 */
export default function SessionRoom({ session }: { session?: { plannedEndAt: string | null } }) {
  return (
    <div className="shrink-0" aria-hidden="true">
      {session?.plannedEndAt && <div className="h-1" />}
      <div className="h-10.5 border-b border-line-subtle lg:hidden in-data-[clock-folded]:hidden" />
    </div>
  );
}
