import { useEffect, useState } from 'react';
import type { ThemeSetting } from '../../shared/model';
import type { Theme } from '../theme/colors';

const query = () =>
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: light)')
    : undefined;

export function systemTheme(): Theme {
  return query()?.matches ? 'light' : 'dark';
}

export function resolveTheme(setting: ThemeSetting): Theme {
  return setting === 'system' ? systemTheme() : setting;
}

/** Sets data-theme on <html>, which every token and the note ink read. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
}

/** The theme to draw with, following the system when the setting says so. */
export function useResolvedTheme(setting: ThemeSetting): Theme {
  const [system, setSystem] = useState<Theme>(systemTheme);
  useEffect(() => {
    const media = query();
    if (!media) return;
    const update = () => setSystem(media.matches ? 'light' : 'dark');
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return setting === 'system' ? system : setting;
}

export const THEME_ORDER: ThemeSetting[] = ['dark', 'light', 'system'];

export function nextTheme(setting: ThemeSetting): ThemeSetting {
  return THEME_ORDER[(THEME_ORDER.indexOf(setting) + 1) % THEME_ORDER.length]!;
}
