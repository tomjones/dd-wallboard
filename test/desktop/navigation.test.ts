import { describe, expect, it } from 'vitest';
import { decideNavigation, isAppUrl } from '../../src/desktop/navigation';

const ORIGIN = 'http://127.0.0.1:52811';

describe('decideNavigation', () => {
  it('allows any page of the local server', () => {
    for (const url of [
      `${ORIGIN}/`,
      `${ORIGIN}/index.html`,
      `${ORIGIN}/?dashboard=abc-def-ghi&tf=1h#top`,
      `${ORIGIN}/api/session`,
    ]) {
      expect(decideNavigation(url, ORIGIN), url).toBe('allow');
    }
  });

  it('sends web and mail links to the default apps', () => {
    for (const url of [
      'https://app.datadoghq.com/dashboard/abc-def-ghi',
      'https://github.com/tomjones/dd-wallboard',
      'http://example.com/',
      'mailto:ops@example.com',
    ]) {
      expect(decideNavigation(url, ORIGIN), url).toBe('external');
    }
  });

  it('treats another port, host or scheme on this machine as outside the app', () => {
    expect(decideNavigation('http://127.0.0.1:52812/', ORIGIN)).toBe('external');
    expect(decideNavigation('http://localhost:52811/', ORIGIN)).toBe('external');
    expect(decideNavigation('https://127.0.0.1:52811/', ORIGIN)).toBe('external');
  });

  it('drops schemes that could run or open something locally', () => {
    for (const url of [
      'file:///C:/Windows/System32/calc.exe',
      'javascript:alert(1)',
      'data:text/html,<script>1</script>',
      'ms-settings:privacy',
      'vbscript:msgbox',
      'about:blank',
      'not a url',
      '',
    ]) {
      expect(decideNavigation(url, ORIGIN), url).toBe('deny');
    }
  });

  it('treats everything as outside the app before the server has an origin', () => {
    expect(decideNavigation(`${ORIGIN}/`, '')).toBe('external');
    expect(isAppUrl(`${ORIGIN}/`, '')).toBe(false);
  });

  it('drops URLs that carry credentials', () => {
    expect(decideNavigation('https://user:pass@example.com/', ORIGIN)).toBe('deny');
    expect(decideNavigation('http://a@127.0.0.1:52811/', ORIGIN)).toBe('deny');
  });
});

describe('isAppUrl', () => {
  it('recognizes the local server only', () => {
    expect(isAppUrl(`${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(isAppUrl(ORIGIN, ORIGIN)).toBe(true);
    expect(isAppUrl('http://127.0.0.1:1/', ORIGIN)).toBe(false);
    expect(isAppUrl('https://example.com/', ORIGIN)).toBe(false);
    expect(isAppUrl(undefined, ORIGIN)).toBe(false);
    expect(isAppUrl('', ORIGIN)).toBe(false);
  });
});
