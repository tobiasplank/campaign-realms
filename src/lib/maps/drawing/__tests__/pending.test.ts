import { describe, expect, it } from 'vitest';
import { setPart, type DrawingEntry } from '../merge';
import type { RoomPart } from '../parts';
import { trackPending } from '../pending';
import { idOf, room } from './examples';

const [ADA, BEN, CEM] = ['a', 'b', 'c'].map((name) => name.repeat(16));
/** A state of the room with this counter */
const at = (step: number, writer: string, change: Partial<RoomPart>): DrawingEntry => ({ ...setPart(new Map(), { ...room(1), ...change }, writer), step });
const said = ({ part }: DrawingEntry) => (part?.kind === 'room' ? [part.name, part.decay] : []);

describe('states of a part from others', () => {
  it('keeps what is stored against a late packet with a higher counter, also without own changes', () => {
    const pending = trackPending(CEM);
    const stored = at(10, ADA, { name: 'Hall', decay: 50 });
    pending.arrived(undefined, stored);
    // Ben was cut off since counter 5 and typed on
    const late = at(12, BEN, { name: 'Vault', decay: 0 });
    const { entry, carried } = pending.arrived(stored, late, { made: { step: 5, writer: ADA }, set: new Map([['name', { step: 12, writer: BEN }]]) });
    expect([said(entry), entry.step, entry.writer, carried]).toEqual([['Vault', 50], 13, CEM, true]);
    // Coming in again it changes nothing
    expect(pending.arrived(entry, late, { made: { step: 5, writer: ADA }, set: new Map([['name', { step: 12, writer: BEN }]]) })).toEqual({ entry, carried: false });
  });

  it('takes a later state as it is when nothing here is newer', () => {
    const pending = trackPending(CEM);
    const first = at(3, ADA, {});
    pending.arrived(undefined, first);
    const live = at(4, ADA, { name: 'Hall' });
    expect(pending.arrived(first, live, { made: first, set: new Map([['name', { step: 4, writer: ADA }]]) })).toEqual({ entry: live, carried: false });
    const loaded = at(6, BEN, { name: 'Vault', decay: 20 });
    expect(pending.arrived(live, loaded)).toEqual({ entry: loaded, carried: false });
    expect(pending.arrived(loaded, live)).toEqual({ entry: loaded, carried: false });
  });

  it('ends the same whoever hears of two changes first', () => {
    const base = at(1, ADA, {});
    const [ada, ben] = [at(2, ADA, { name: 'Hall' }), at(2, BEN, { decay: 30 })];
    const stamps = { ada: { made: base, set: new Map([['name', { step: 2, writer: ADA }]]) }, ben: { made: base, set: new Map([['decay', { step: 2, writer: BEN }]]) } };
    const [one, other] = [trackPending(CEM), trackPending(CEM)];
    one.arrived(undefined, base);
    other.arrived(undefined, base);
    const first = one.arrived(one.arrived(base, ada, stamps.ada).entry, ben, stamps.ben);
    const second = other.arrived(other.arrived(base, ben, stamps.ben).entry, ada, stamps.ada);
    expect([said(first.entry), said(second.entry)]).toEqual([['Hall', 30], ['Hall', 30]]);
    expect(first.entry).toMatchObject({ id: idOf(1), step: 3 });
  });

  it('ends the same for two who made the same part anew at once', () => {
    const [ada, ben] = [at(7, ADA, { name: 'Hall' }), at(7, BEN, { name: 'Vault' })];
    const [one, other] = [trackPending(ADA), trackPending(BEN)];
    one.made(undefined, ada);
    other.made(undefined, ben);
    expect(one.arrived(ada, ben)).toEqual({ entry: ben, carried: false });
    expect(other.arrived(ben, ada)).toEqual({ entry: ben, carried: false });
  });
});
