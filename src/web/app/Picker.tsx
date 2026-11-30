import { useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardSummary, Session } from '../../shared/model';
import { ApiFailure, describeFailure, disconnect, listDashboards } from '../lib/api';
import { siteName } from '../lib/sites';
import { loadRecent } from '../lib/storage';
import { Icon, Mark } from './Icon';

interface PickerProps {
  session: Session;
  onOpen(id: string): void;
  onSession(session: Session): void;
}

/** "3 days ago", "today", or a date for anything older than a few weeks. */
export function changedLabel(iso: string | undefined, now = Date.now()): string | undefined {
  if (!iso) return undefined;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return undefined;
  const days = Math.floor((now - time) / 86_400_000);
  if (days < 1) return 'Changed today';
  if (days < 2) return 'Changed yesterday';
  if (days < 30) return `Changed ${days} days ago`;
  const date = new Date(time).toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    year: new Date(time).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric',
  });
  return `Changed ${date}`;
}

/** Recently shown boards first, in the order they were shown, then the rest by title. */
export function orderDashboards(list: DashboardSummary[], recent: string[]): DashboardSummary[] {
  const rank = new Map(recent.map((id, i) => [id, i]));
  return [...list].sort((a, b) => {
    const ra = rank.get(a.id) ?? Infinity;
    const rb = rank.get(b.id) ?? Infinity;
    if (ra !== rb) return ra - rb;
    return a.title.localeCompare(b.title);
  });
}

export function Picker({ session, onOpen, onSession }: PickerProps) {
  const [list, setList] = useState<DashboardSummary[]>();
  const [error, setError] = useState<string>();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const recent = useMemo(loadRecent, []);

  useEffect(() => {
    const controller = new AbortController();
    listDashboards(controller.signal)
      .then(setList)
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(describeFailure(e));
      });
    return () => controller.abort();
  }, [session.demo, session.connected]);

  useEffect(() => input.current?.focus(), []);

  const shown = useMemo(() => {
    const ordered = orderDashboards(list ?? [], recent);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return ordered;
    return ordered.filter((d) => {
      const text = `${d.title} ${d.description ?? ''} ${d.author ?? ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [list, recent, query]);

  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((a) => Math.min(shown.length - 1, a + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (event.key === 'Enter') {
      const choice = shown[active];
      if (choice) {
        event.preventDefault();
        onOpen(choice.id);
      }
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      setQuery('');
    }
  };

  const leave = async () => {
    setLeaving(true);
    try {
      onSession(await disconnect());
    } catch (e) {
      setError(
        e instanceof ApiFailure && e.code === 'keys_from_environment'
          ? describeFailure(e)
          : `Could not disconnect. ${describeFailure(e)}`,
      );
    } finally {
      setLeaving(false);
    }
  };

  const fromEnvironment = session.keySource === 'environment';
  const source = session.demo
    ? 'The demo boards, with made-up data'
    : session.site
      ? `Connected to ${siteName(session.site)}`
      : undefined;
  // DELETE /api/session forgets stored keys as well as leaving the demo, so it is
  // offered as "Disconnect" whenever stored keys exist. Environment keys stay.
  const leaveLabel =
    session.demo && (fromEnvironment || !session.connected) ? 'Leave the demo' : 'Disconnect';
  const canLeave = session.demo || !fromEnvironment;
  const forgets = !session.demo || (session.connected && !fromEnvironment);
  const [confirming, setConfirming] = useState(false);
  const onLeave = () => {
    if (session.demo && !session.connected && !fromEnvironment) {
      location.hash = '#/connect';
      return;
    }
    if (forgets && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    void leave();
  };

  return (
    <main className="app-screen app-picker">
      <div className="app-picker__inner">
        <header className="app-picker__head">
          <div className="app-brand">
            <Mark />
            <span className="app-wordmark">dd-wallboard</span>
          </div>
          <div className="app-picker__session">
            {source && <span>{source}</span>}
            {canLeave && confirming && <span>Forget the keys on this computer?</span>}
            {canLeave && (
              <button type="button" className="app-link" onClick={onLeave} disabled={leaving}>
                {confirming ? 'Yes, disconnect' : leaveLabel}
              </button>
            )}
            {confirming && (
              <button type="button" className="app-link" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            )}
          </div>
        </header>

        <h1 className="app-title">Choose a dashboard</h1>

        <div className="app-search">
          <Icon name="search" />
          <input
            ref={input}
            className="app-search__input"
            type="search"
            placeholder="Filter by name or description"
            aria-label="Filter dashboards"
            aria-controls="dashboards"
            aria-activedescendant={shown[active] ? `dash-${shown[active]!.id}` : undefined}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKey}
            autoComplete="off"
            spellCheck={false}
          />
          {list && (
            <span className="app-search__count tabular">
              {shown.length === list.length ? list.length : `${shown.length} of ${list.length}`}
            </span>
          )}
        </div>

        {error && (
          <p className="app-error app-error--block" role="alert">
            {error}
          </p>
        )}

        {!list && !error && (
          <ul className="app-rows app-rows--loading" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="app-row app-row--ghost">
                <span />
                <span />
              </li>
            ))}
          </ul>
        )}

        {list && (
          <ul
            className="app-rows"
            id="dashboards"
            role="listbox"
            ref={listRef}
            aria-label="Dashboards"
          >
            {shown.map((d, index) => {
              const changed = changedLabel(d.modifiedAt);
              const wasShown = recent.includes(d.id);
              return (
                <li
                  key={d.id}
                  id={`dash-${d.id}`}
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  className="app-row"
                  onPointerMove={() => setActive(index)}
                  onClick={() => onOpen(d.id)}
                >
                  <div className="app-row__main">
                    <span className="app-row__title">{d.title}</span>
                    {d.description && <span className="app-row__desc">{d.description}</span>}
                  </div>
                  <div className="app-row__meta">
                    {wasShown && <span className="app-row__recent">Shown recently</span>}
                    {changed && <span>{changed}</span>}
                    <span>{d.layout === 'free' ? 'Free layout' : 'Grid layout'}</span>
                  </div>
                </li>
              );
            })}
            {shown.length === 0 && (
              <li className="app-empty">
                {list.length === 0
                  ? 'This Datadog organization has no dashboards yet.'
                  : `No dashboard matches “${query}”.`}
              </li>
            )}
          </ul>
        )}
        <p className="app-hint">
          Up and down choose, Enter opens. On the wall, press ? for the keys.
        </p>
      </div>
    </main>
  );
}
