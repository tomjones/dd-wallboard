import type { WidgetProps } from '../types';

/** A widget the wall cannot draw: its title and the reason, small and calm. */
export function UnsupportedBody({ widget, width, height }: WidgetProps<'unsupported'>) {
  return (
    <div className="ow-unsupported" style={{ width, height }}>
      {widget.title && <div className="ow-unsupported__title">{widget.title}</div>}
      <div className="ow-unsupported__reason">{widget.spec.reason}</div>
    </div>
  );
}
