import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session, ThemeSetting } from '../../shared/model';
import { Wall } from '../board/Wall';
import { describeFailure, getSession } from '../lib/api';
import { formatRoute, parseRoute, type Route } from '../lib/route';
import { loadRecent, loadTheme, saveTheme } from '../lib/storage';
import { applyTheme, useResolvedTheme } from '../lib/theme';
import { Mark } from './Icon';
import { Picker } from './Picker';
import { Setup } from './Setup';
import './app.css';
import '../board/board.css';

function useHash(): string {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

/** A theme in the address of any screen, for a kiosk link or a screenshot: "#/dashboards?theme=light". */
function themeInHash(hash: string): ThemeSetting | undefined {
  const value = new URLSearchParams(hash.split('?')[1] ?? '').get('theme');
  return value === 'dark' || value === 'light' || value === 'system' ? value : undefined;
}

export function navigate(route: Route, replace = false): void {
  const url = formatRoute(route);
  if (location.hash === url) return;
  if (replace) {
    history.replaceState(history.state, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = url;
  }
}

export function App() {
  const hash = useHash();
  const route = useMemo(() => parseRoute(hash), [hash]);
  const [session, setSession] = useState<Session>();
  const [failure, setFailure] = useState<string>();
  const [stored, setStored] = useState<ThemeSetting | undefined>(loadTheme);
  const [launchTheme, setLaunchTheme] = useState<ThemeSetting>();

  const load = useCallback(() => {
    setFailure(undefined);
    getSession()
      .then((s) => {
        setSession(s);
        if (s.launch?.theme) setLaunchTheme(s.launch.theme);
      })
      .catch((error: unknown) => setFailure(describeFailure(error)));
  }, []);
  useEffect(load, [load]);

  // The theme: the address wins, then a startup option, then what was chosen here before.
  const urlTheme = route.name === 'board' ? route.params.theme : themeInHash(hash);
  const setting: ThemeSetting = urlTheme ?? launchTheme ?? stored ?? 'dark';
  const theme = useResolvedTheme(setting);
  applyTheme(theme);
  const changeTheme = useCallback(
    (next: ThemeSetting) => {
      saveTheme(next);
      setStored(next);
      setLaunchTheme(undefined);
      if (route.name === 'board' && route.params.theme) {
        navigate({ ...route, params: { ...route.params, theme: undefined } }, true);
      }
    },
    [route],
  );

  // "#/" picks where to go.
  const ready = !!session && (session.connected || session.demo);
  useEffect(() => {
    if (!session) return;
    if (!ready && route.name !== 'connect') {
      navigate({ name: 'connect' }, true);
      return;
    }
    if (route.name !== 'home') return;
    const target = session.launch?.dashboardId ?? loadRecent()[0];
    navigate(
      target ? { name: 'board', id: target, params: { variables: {} } } : { name: 'dashboards' },
      true,
    );
  }, [session, ready, route]);

  if (failure) {
    return (
      <main className="app-screen app-screen--center">
        <div className="app-start">
          <Mark size="2.5rem" />
          <h1 className="app-title">The wallboard server did not answer</h1>
          <p className="app-lede">{failure}</p>
          <button type="button" className="app-btn app-btn--primary" onClick={load}>
            Try again
          </button>
        </div>
      </main>
    );
  }
  if (!session) {
    return (
      <main className="app-screen app-screen--center" aria-busy="true">
        <div className="app-start app-start--quiet">
          <Mark size="2.5rem" />
          <p className="app-wordmark">dd-wallboard</p>
        </div>
      </main>
    );
  }

  if (route.name === 'connect' || !ready) {
    return (
      <Setup
        session={session}
        onSession={(s) => {
          setSession(s);
          navigate({ name: 'dashboards' });
        }}
      />
    );
  }
  if (route.name === 'board') {
    return (
      <Wall
        key={route.id}
        id={route.id}
        params={route.params}
        session={session}
        theme={theme}
        themeSetting={setting}
        onTheme={changeTheme}
        onBack={() => navigate({ name: 'dashboards' })}
      />
    );
  }
  if (route.name === 'dashboards') {
    return (
      <Picker
        session={session}
        onOpen={(id) => navigate({ name: 'board', id, params: { variables: {} } })}
        onSession={(s) => {
          setSession(s);
          if (!s.connected && !s.demo) navigate({ name: 'connect' });
        }}
      />
    );
  }
  return null;
}
