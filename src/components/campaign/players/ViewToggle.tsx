/**
 * Table or cards for the overviews of player management. The choice is
 * remembered per overview in this browser.
 */
import { useEffect, useState } from 'react';
import SegmentedControl from '../../base/SegmentedControl';

export type OverviewView = 'table' | 'cards';

const isView = (value: unknown): value is OverviewView => value === 'table' || value === 'cards';

export function useOverviewView(storageKey: string): [OverviewView, (view: OverviewView) => void] {
  const [view, setView] = useState<OverviewView>('cards');
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (isView(stored)) setView(stored);
    } catch {
      // Storage unavailable: keep the default
    }
  }, [storageKey]);
  const change = (next: OverviewView) => {
    setView(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // Storage unavailable: the choice lasts for this page only
    }
  };
  return [view, change];
}

export default function ViewToggle({ value, onChange, labels }: { value: OverviewView; onChange: (view: OverviewView) => void; labels: { label: string; table: string; cards: string } }) {
  return (
    <SegmentedControl
      label={labels.label}
      value={value}
      onChange={onChange}
      options={[
        { value: 'table', label: labels.table },
        { value: 'cards', label: labels.cards },
      ]}
    />
  );
}
