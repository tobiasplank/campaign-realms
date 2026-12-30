/**
 * Buttons for zooming and for showing everything, beside what a camera moves
 * (`useCamera`): maps, the map editor and the family tree of the world.
 */
import type { ReactNode } from 'react';
import Button from './Button';
import Icon from './Icon';
import { formatMessage } from '../../lib/ui/format';

export interface ZoomLabels {
  zoom: string;
  zoomIn: string;
  zoomOut: string;
  fit: string;
  /** With `{percent}` */
  percent: string;
}

interface ZoomBarProps {
  labels: ZoomLabels;
  controls: { zoomIn: () => void; zoomOut: () => void; fit: () => void };
  percent: number;
  className: string;
  /** The button that shows everything stands first, with its name */
  named?: boolean;
  /** Further buttons in front */
  children?: ReactNode;
}

export default function ZoomBar({ labels: t, controls, percent, className, named = false, children }: ZoomBarProps) {
  const fit = (
    <Button variant="ghost" size="sm" aria-label={named ? undefined : t.fit} title={named ? undefined : t.fit} onClick={controls.fit}>
      {named ? t.fit : <Icon name="maximize" />}
    </Button>
  );
  return (
    <div className={className} role="group" aria-label={t.zoom} data-map-panel="">
      {children}
      {named && fit}
      <Button variant="ghost" size="sm" aria-label={t.zoomOut} title={t.zoomOut} onClick={controls.zoomOut}>
        <Icon name="minus" />
      </Button>
      <span className="min-w-12 text-center text-sm font-semibold tabular-nums">{formatMessage(t.percent, { percent })}</span>
      <Button variant="ghost" size="sm" aria-label={t.zoomIn} title={t.zoomIn} onClick={controls.zoomIn}>
        <Icon name="plus" />
      </Button>
      {!named && fit}
    </div>
  );
}
