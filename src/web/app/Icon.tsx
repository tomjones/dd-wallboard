/** Line icons, drawn on a 20-unit square with the current ink. */
const PATHS = {
  grid: 'M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z',
  prev: 'M12.5 4.5 7 10l5.5 5.5',
  next: 'M7.5 4.5 13 10l-5.5 5.5',
  down: 'M5 7.5l5 5 5-5',
  pause: 'M7 4.5v11M13 4.5v11',
  play: 'M6.5 4.2v11.6L15.5 10z',
  expand: 'M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4',
  contract: 'M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4',
  eye: 'M1.8 10S5 4.5 10 4.5 18.2 10 18.2 10 15 15.5 10 15.5 1.8 10 1.8 10zM10 12.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z',
  eyeOff:
    'M3 3l14 14M8.2 4.8A8 8 0 0 1 10 4.5c5 0 8.2 5.5 8.2 5.5a14 14 0 0 1-2.4 3M12.4 15a7.6 7.6 0 0 1-2.4.5c-5 0-8.2-5.5-8.2-5.5a14 14 0 0 1 3-3.6M8.2 8.2a2.6 2.6 0 0 0 3.6 3.6',
  check: 'M4.5 10.5l3.5 3.5 7.5-8',
  keys: 'M2.5 5.5h15v9h-15zM5.5 8.5h1M9.5 8.5h1M13.5 8.5h1M6.5 11.5h7',
  search: 'M8.8 14.6a5.8 5.8 0 1 0 0-11.6 5.8 5.8 0 0 0 0 11.6zM13 13l4.5 4.5',
  close: 'M5 5l10 10M15 5L5 15',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = '1.25em' }: { name: IconName; size?: string }) {
  const filled = name === 'play';
  return (
    <svg
      className="icon"
      viewBox="0 0 20 20"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={PATHS[name]}
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The app's mark, the same four tiles as the favicon, drawn with theme tokens. */
export function Mark({ size = '1.5rem' }: { size?: string }) {
  return (
    <svg className="mark" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <rect x="1" y="1" width="14" height="11" rx="2" fill="var(--good-fill)" />
      <rect x="18" y="1" width="13" height="11" rx="2" fill="var(--neutral-fill)" />
      <rect x="1" y="15" width="14" height="16" rx="2" fill="var(--neutral-fill)" />
      <rect x="18" y="15" width="13" height="16" rx="2" fill="var(--series-1)" />
    </svg>
  );
}
