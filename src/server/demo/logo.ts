/**
 * The invented Mossgrove logo: a leaf in a rounded square and a wordmark.
 * Brand colors live inside the image, like any logo uploaded to Datadog.
 */

function logo(ink: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 64" role="img" aria-label="Mossgrove">
<rect x="2" y="6" width="52" height="52" rx="14" fill="#2f9e5b"/>
<path d="M17 45c0-16 10-27 26-29-1 16-11 27-26 29z" fill="#e9f7ee"/>
<path d="M17 45c6-8 12-14 20-20" stroke="#2f9e5b" stroke-width="3" stroke-linecap="round" fill="none"/>
<text x="68" y="43" font-family="IBM Plex Sans, Helvetica, Arial, sans-serif" font-size="30" font-weight="700" fill="${ink}">mossgrove</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const LOGO_LIGHT = logo('#1d2a24');
export const LOGO_DARK = logo('#eef2f7');
