export type NavigationDecision =
  /** Same origin as the local server: load it in the app. */
  | 'allow'
  /** A web or mail link: hand it to the default browser or mail app. */
  | 'external'
  /** Anything else (file:, javascript:, custom schemes, junk): drop it. */
  | 'deny';

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** What the app does with a navigation or window.open to `target`. */
export function decideNavigation(target: string, appOrigin: string): NavigationDecision {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return 'deny';
  }
  if (url.username || url.password) return 'deny';
  if (isAppOrigin(url, appOrigin)) return 'allow';
  return EXTERNAL_PROTOCOLS.has(url.protocol) ? 'external' : 'deny';
}

/** True when `url` belongs to the local server whose origin is `appOrigin`. */
export function isAppUrl(url: string | undefined, appOrigin: string): boolean {
  if (!url) return false;
  try {
    return isAppOrigin(new URL(url), appOrigin);
  } catch {
    return false;
  }
}

function isAppOrigin(url: URL, appOrigin: string): boolean {
  if (url.protocol !== 'http:') return false;
  try {
    return url.origin === new URL(appOrigin).origin;
  } catch {
    // No server yet: nothing belongs to the app.
    return false;
  }
}
