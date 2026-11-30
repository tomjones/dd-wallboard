import type { CheckData, Tone, ToneLevel, WidgetOf } from '../../../shared/model';
import type { WidgetProps } from '../types';
import { fitLine, textWidth, useFontsReady, useRem } from './util';

type CheckState = CheckData['state'];

const LEVEL: Record<CheckState, ToneLevel> = {
  ok: 'good',
  warn: 'warning',
  critical: 'critical',
  unknown: 'neutral',
};

const LABEL: Record<CheckState, string> = {
  ok: 'OK',
  warn: 'Warning',
  critical: 'Critical',
  unknown: 'Unknown',
};

const GLYPH: Record<CheckState, string> = {
  ok: 'M7.2 12.4l3.2 3.2 6.4-7.2',
  warn: 'M12 6.8v6.4M12 16.9v.3',
  critical: 'M8.4 8.4l7.2 7.2M15.6 8.4l-7.2 7.2',
  unknown: 'M9.4 9.6a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.3 1-1.3 1.9v.4M12 17v.3',
};

/** A status mark: a disc in the state's color with a glyph in its ink. */
export function StateMark({
  state,
  size,
  onFill,
}: {
  state: CheckState;
  size: number;
  onFill: boolean;
}) {
  return (
    <svg
      className="ow-statemark"
      data-level={LEVEL[state]}
      data-on-fill={onFill ? '' : undefined}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r={onFill ? 10.6 : 11.5} className="ow-statemark__disc" />
      <path d={GLYPH[state]} className="ow-statemark__glyph" />
    </svg>
  );
}

/** Critical and warning checks paint the tile; OK and unknown stay on the wall. */
export function checkTone(_widget: WidgetOf<'check'>, data: CheckData): Tone | undefined {
  if (data.state === 'critical') return { level: 'critical', emphasis: 'fill' };
  if (data.state === 'warn') return { level: 'warning', emphasis: 'fill' };
  return undefined;
}

/** A single check state as a labeled mark, with counts by state when the check is grouped. */
export function CheckBody({ widget, data, width, height, onFill }: WidgetProps<'check'>) {
  const rem = useRem();
  useFontsReady();
  const counts = data.counts;
  const grouped = !!counts && counts.ok + counts.warn + counts.critical + counts.unknown > 1;
  const scope = widget.spec.scope && widget.spec.scope !== '*' ? widget.spec.scope : '';
  const footH = grouped || scope ? 1.75 * rem : 0;
  const showFoot = footH > 0 && height >= 4.5 * rem;
  const mainH = height - (showFoot ? footH : 0);
  const mark = Math.max(rem, Math.min(mainH * 0.62, 4 * rem));
  const label = LABEL[data.state];
  // Worst states first; trailing counts that would overflow the foot are left out.
  const shownCounts: { state: CheckState; text: string }[] = [];
  if (grouped && counts) {
    const fs = 0.875 * rem;
    let used = 0;
    for (const state of ['critical', 'warn', 'unknown', 'ok'] as const) {
      if (counts[state] <= 0) continue;
      const text = `${counts[state].toLocaleString('en-US')} ${state === 'ok' ? 'OK' : LABEL[state].toLowerCase()}`;
      // Mark, two inner gaps, text, and the gap before the next count.
      const need = 0.625 * rem + rem + textWidth(text, fs) + (shownCounts.length ? rem : 0);
      if (used + need > width && shownCounts.length > 0) break;
      used += need;
      shownCounts.push({ state, text });
    }
  }
  const fit = fitLine(
    label,
    Math.max(0, width - mark - 0.75 * rem),
    mainH,
    mark * 0.78,
    0.875 * rem,
    600,
    1.1,
  );

  return (
    <div className="ow-check" style={{ width, height }}>
      <div
        className="ow-check__main"
        style={{ height: mainH, gap: Math.max(0.5 * rem, mark * 0.22) }}
      >
        <StateMark state={data.state} size={mark} onFill={onFill} />
        <span
          className="ow-check__label"
          style={{ fontSize: fit.size, fontStretch: `${fit.stretch}%` }}
        >
          {label}
        </span>
      </div>
      {showFoot && (
        <div className="ow-check__foot" style={{ height: footH }}>
          {grouped && counts
            ? shownCounts.map(({ state }) => (
                <span key={state} className="ow-check__count">
                  <span className="ow-mark" data-level={LEVEL[state]} />
                  <span className="tabular">{counts[state].toLocaleString('en-US')}</span>{' '}
                  {state === 'ok' ? 'OK' : LABEL[state].toLowerCase()}
                </span>
              ))
            : scope}
        </div>
      )}
    </div>
  );
}
