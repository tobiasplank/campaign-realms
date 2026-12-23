/**
 * "You're next" (plan 20261215_plan_session_one_feedback.md, S7): when the
 * turn before a player's character starts, the player gets a toast and a
 * polite live region; a short sound and a vibration are a device setting,
 * off by default (localStorage, never campaign data).
 */
import { useEffect, useRef, useState } from 'react';
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { upNext, type Combatant, type EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';

const SIGNAL_KEY = 'realm:up-next-signal';
const TONE_HZ = 660;
const TONE_S = 0.25;
const VIBRATE_MS = 200;

const readSignal = (): boolean => {
  try {
    return window.localStorage.getItem(SIGNAL_KEY) === 'on';
  } catch {
    return false;
  }
};

/** A short soft tone; browsers may refuse sound before the page had a click */
function playTone() {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = TONE_HZ;
    gain.gain.setValueAtTime(0.15, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + TONE_S);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + TONE_S);
    oscillator.onended = () => void context.close();
  } catch (err) {
    console.error('[encounters] Playing the turn signal failed:', err);
  }
}

/** Tells the player once per turn that one of their characters acts next; returns the live text */
export function useUpNext(state: EncounterState, own: (item: Combatant) => boolean, dictionary: TranslationDictionary): string {
  const t = dictionary.encounters.run.youreNext;
  const item = upNext(state, own);
  const key = item ? `${state.turnSeq}:${item.pid}` : null;
  const told = useRef<string | null>(null);
  const [live, setLive] = useState('');
  useEffect(() => {
    if (!key || !item || told.current === key) return;
    told.current = key;
    const text = formatMessage(t.text, { name: item.name });
    setLive(text);
    showToast(text);
    if (!readSignal()) return;
    playTone();
    navigator.vibrate?.(VIBRATE_MS);
  }, [key, item, t]);
  return item ? live : '';
}

/** The device setting for sound and vibration */
export function UpNextSignalToggle({ dictionary }: { dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.run.youreNext;
  const [on, setOn] = useState(false);
  useEffect(() => setOn(readSignal()), []);
  const change = (next: boolean) => {
    setOn(next);
    try {
      window.localStorage.setItem(SIGNAL_KEY, next ? 'on' : 'off');
    } catch (err) {
      console.error('[encounters] Storing the turn signal setting failed:', err);
    }
    if (next) playTone();
  };
  // A compact switch beside the notice: the fight's header has little room on phones (S8)
  return <Button variant="ghost" size="sm" icon={on ? 'bell' : 'bell-off'} aria-pressed={on} aria-label={t.signal} title={t.signal} onClick={() => change(!on)} />;
}
