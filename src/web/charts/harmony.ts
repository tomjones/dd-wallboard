/**
 * Figures in neighboring tiles of the same size come out the same size. Each
 * value tile reports the size its own figure would take; every tile in the
 * group then draws at the smallest of those.
 */
import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from 'react';

export class FigureSizes {
  private readonly groups = new Map<string, Map<string, number>>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  set(group: string, id: string, size: number): void {
    let sizes = this.groups.get(group);
    if (!sizes) this.groups.set(group, (sizes = new Map()));
    if (sizes.get(id) === size) return;
    sizes.set(id, size);
    this.emit();
  }

  remove(group: string, id: string): void {
    const sizes = this.groups.get(group);
    if (!sizes?.delete(id)) return;
    if (sizes.size === 0) this.groups.delete(group);
    this.emit();
  }

  /** The smallest size reported in a group, or Infinity. */
  min(group: string): number {
    const sizes = this.groups.get(group);
    return sizes && sizes.size > 0 ? Math.min(...sizes.values()) : Infinity;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }
}

/** Where a tile reports: the wall's store, its group (same row, same size) and its own id. */
export interface FigureSlot {
  store: FigureSizes;
  group: string;
  id: string;
}

export const FigureSlotContext = createContext<FigureSlot | null>(null);

const noSubscribe = () => () => {};
const noVersion = () => 0;

/**
 * The size to draw a figure at: its own `natural` size, or a neighbor's when
 * that is smaller. Outside a wall (the gallery, tests) it is `natural`.
 */
export function useSharedFigureSize(natural: number): number {
  const slot = useContext(FigureSlotContext);
  useSyncExternalStore(
    slot ? slot.store.subscribe : noSubscribe,
    slot ? slot.store.getVersion : noVersion,
  );
  const rounded = Math.floor(natural * 2) / 2;
  useLayoutEffect(() => {
    if (slot && rounded > 0) slot.store.set(slot.group, slot.id, rounded);
  }, [slot, rounded]);
  useLayoutEffect(() => {
    if (!slot) return;
    return () => slot.store.remove(slot.group, slot.id);
  }, [slot]);
  if (!slot || !(rounded > 0)) return natural;
  return Math.min(natural, slot.store.min(slot.group));
}
