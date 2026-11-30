/** Pure formatting for service level objectives. */
import type { SloItem, ToneLevel } from '../../../shared/model';

/** Decimal places written in a target: 99.9 has 1, 99.95 has 2, 99 has 0. */
export function targetDecimals(target: number): number {
  if (!Number.isFinite(target)) return 0;
  const text = String(target);
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : Math.min(4, text.length - dot - 1);
}

/**
 * The achieved percent to the target's precision (at least one place). It is
 * cut, never rounded up, so a miss never reads as meeting the target.
 */
export function formatAchieved(value: number | null, target: number): string {
  if (value === null || !Number.isFinite(value)) return '–';
  const digits = Math.max(1, targetDecimals(target));
  const factor = 10 ** digits;
  const cut = Math.floor(value * factor + 1e-9) / factor;
  return cut.toFixed(digits);
}

export function formatTarget(target: number): string {
  return target.toFixed(targetDecimals(target));
}

/** "7d" is "7 days"; anything else passes through. */
export function windowLabel(window: string): string {
  const match = /^(\d+)\s*([dwm])$/i.exec(window.trim());
  if (!match) return window;
  const n = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  const word = unit === 'd' ? 'day' : unit === 'w' ? 'week' : 'month';
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export const SLO_LEVEL: Record<SloItem['state'], ToneLevel> = {
  ok: 'good',
  warning: 'warning',
  breached: 'critical',
  no_data: 'neutral',
};

/** Share of the meter to fill, 0 to 1. */
export function budgetShare(budget: number | null): number {
  if (budget === null || !Number.isFinite(budget)) return 0;
  return Math.min(1, Math.max(0, budget / 100));
}

/** "64% of budget left", "Budget spent", "Over budget by 30%". */
export function budgetText(budget: number | null, short = false): string {
  if (budget === null || !Number.isFinite(budget)) return short ? '–' : 'No budget data';
  if (budget < 0) {
    const over = Math.round(-budget);
    return short ? `−${over}%` : `Over budget by ${over}%`;
  }
  const left = budget >= 10 ? Math.round(budget) : Math.round(budget * 10) / 10;
  if (left === 0) return short ? '0%' : 'Budget spent';
  return short ? `${left}%` : `${left}% of budget left`;
}
