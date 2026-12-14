/**
 * The lobby of a running encounter (phase E3), before the first turn:
 * where it happens, the description, the presentation every member pages
 * through on their own, and the sides face to face with the reader's own
 * characters marked. Players roll their initiative here; DM roles start
 * the fight once everyone is ready.
 */
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { campOf } from '../../lib/encounters/prepared';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import SlideViewer from './SlideViewer';

interface EncounterLobbyProps {
  dictionary: TranslationDictionary;
  state: EncounterState;
  isDm: boolean;
  mine: (item: Combatant) => boolean;
  busy: boolean;
  onRoll: (item: Combatant) => void;
}

export default function EncounterLobby({ dictionary, state, isDm, mine, busy, onRoll }: EncounterLobbyProps) {
  const t = dictionary.encounters.lobby;
  const w = dictionary.encounters.wizard;
  const waiting = state.combatants.filter((item) => item.kind === 'pc' && item.initiative === null);
  const ownWaiting = waiting.filter(mine);
  const camps = [
    { camp: 'friend' as const, title: w.ourSide },
    { camp: 'foe' as const, title: w.opponents },
    { camp: 'neutral' as const, title: dictionary.encounters.sides.neutral },
  ];

  return (
    <section className="space-y-4 rounded-lg border border-line-subtle bg-surface-sunken p-4" aria-labelledby="encounter-lobby">
      <div className="space-y-1">
        <h3 id="encounter-lobby" className="font-serif text-lg font-semibold text-heading">
          {t.title}
        </h3>
        {state.brief?.place && (
          <p className="flex items-center gap-1 text-xs text-fg-muted">
            <Icon name="map-pin" />
            {state.brief.place}
          </p>
        )}
      </div>
      {state.brief?.description && <p className="whitespace-pre-line text-sm text-fg-secondary">{state.brief.description}</p>}
      {state.slides.length > 0 && <SlideViewer slides={state.slides} dictionary={dictionary} />}

      <div className="grid gap-3 md:grid-cols-2">
        {camps.map(({ camp, title }) => {
          const items = state.combatants.filter((item) => campOf(item.side) === camp);
          if (camp === 'neutral' && items.length === 0) return null;
          return (
            <div key={camp} className={`realm-camp space-y-1 px-3 py-2 ${camp === 'neutral' ? 'md:col-span-2' : ''}`} data-camp={camp}>
              <span className="block text-2xs font-semibold text-fg-muted">{title}</span>
              {items.length === 0 ? (
                <span className="text-sm text-fg-muted">{w.nobody}</span>
              ) : (
                <ul className="flex flex-wrap gap-x-3 gap-y-1">
                  {items.map((item) => (
                    <li key={item.pid} className={`text-sm ${mine(item) ? 'font-semibold text-accent' : 'text-fg'}`}>
                      {item.name}
                      {item.kind === 'pc' && item.initiative === null && <span className="text-2xs text-fg-muted"> ({t.notRolled})</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {!isDm && ownWaiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {ownWaiting.map((item) => (
            <Button key={item.pid} variant="primary" icon="dices" disabled={busy} onClick={() => onRoll(item)}>
              {ownWaiting.length > 1 ? formatMessage(t.rollFor, { name: item.name }) : t.roll}
            </Button>
          ))}
        </div>
      )}
      <p className="text-xs text-fg-muted">{isDm ? (waiting.length > 0 ? formatMessage(t.dmWaiting, { count: waiting.length }) : t.dmReady) : t.playerWaiting}</p>
    </section>
  );
}
