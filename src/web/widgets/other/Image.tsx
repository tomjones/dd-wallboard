import { useState } from 'react';
import type { WidgetProps } from '../types';

/** An image from the dashboard, in the author's fit mode, with the dark-theme URL in dark. */
export function ImageBody({ widget, width, height, theme }: WidgetProps<'image'>) {
  const { url, urlDark, fit } = widget.spec;
  const src = theme === 'dark' && urlDark ? urlDark : url;
  // Remember which URL failed, so a new URL gets a fresh try. An effect that
  // reset a flag on mount raced a fast failure (a cached 404, a bad data URI).
  const [failedSrc, setFailedSrc] = useState<string>();
  const failed = failedSrc !== undefined && failedSrc === src;

  if (!src || failed) {
    const big = height >= 80 && width >= 120;
    return (
      <div className="ow-image ow-image--missing" style={{ width, height }}>
        {big && (
          <svg className="ow-image__icon" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4.5" width="18" height="15" rx="2" />
            <circle cx="8.5" cy="9.5" r="1.6" />
            <path d="M4 17.5l5-5 3.5 3.5 2.5-2.5 5 5" />
          </svg>
        )}
        <span>{src ? 'Image could not be loaded' : 'No image set'}</span>
      </div>
    );
  }

  return (
    <div className="ow-image" style={{ width, height }}>
      <img
        src={src}
        alt={widget.title ?? ''}
        onError={() => setFailedSrc(src)}
        style={{ objectFit: fit }}
        draggable={false}
      />
    </div>
  );
}
