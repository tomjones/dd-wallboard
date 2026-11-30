import type { DatadogSite } from '../../shared/model';

export interface SiteChoice {
  site: DatadogSite;
  /** The name Datadog uses for the region. */
  name: string;
}

/** Datadog's sites, by the names people see in their account's address. */
export const SITES: readonly SiteChoice[] = [
  { site: 'datadoghq.com', name: 'US1' },
  { site: 'us3.datadoghq.com', name: 'US3' },
  { site: 'us5.datadoghq.com', name: 'US5' },
  { site: 'datadoghq.eu', name: 'EU1' },
  { site: 'ap1.datadoghq.com', name: 'AP1' },
  { site: 'ap2.datadoghq.com', name: 'AP2' },
  { site: 'ddog-gov.com', name: 'US1-FED' },
];

export function siteName(site: DatadogSite | undefined): string {
  const found = SITES.find((s) => s.site === site);
  return found ? `${found.name}, ${found.site}` : (site ?? '');
}

/** Where a person manages keys on a site: Organization settings. */
export function keysUrl(site: DatadogSite, kind: 'api' | 'app'): string {
  const host =
    site === 'datadoghq.com'
      ? 'app.datadoghq.com'
      : site.startsWith('ap') || site.startsWith('us')
        ? site
        : `app.${site}`;
  return `https://${host}/organization-settings/${kind === 'api' ? 'api-keys' : 'application-keys'}`;
}
