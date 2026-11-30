import { useEffect, useState, type FormEvent } from 'react';
import type { DatadogSite, Session } from '../../shared/model';
import { ApiFailure, connect, describeFailure, startDemo } from '../lib/api';
import { keysUrl, siteName, SITES } from '../lib/sites';
import { Icon, Mark } from './Icon';

interface SetupProps {
  session: Session;
  onSession(session: Session): void;
}

type Field = 'site' | 'apiKey' | 'appKey' | 'form';

/** Which field a server error belongs next to. */
function fieldFor(error: unknown): Field {
  if (!(error instanceof ApiFailure)) return 'form';
  if (error.code === 'invalid_keys') {
    const text = error.message.toLowerCase();
    if (text.includes('application key')) return 'appKey';
    return 'apiKey';
  }
  return 'form';
}

function KeyField({
  id,
  label,
  value,
  onChange,
  help,
  error,
  autoFocus,
}: {
  id: string;
  label: string;
  value: string;
  onChange(value: string): void;
  help: React.ReactNode;
  error?: string;
  autoFocus?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="app-field" data-invalid={error ? true : undefined}>
      <label className="app-label" htmlFor={id}>
        {label}
      </label>
      <div className="app-well">
        <input
          id={id}
          className="app-input app-input--key"
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value.trim())}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          autoFocus={autoFocus}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`}
        />
        <button
          type="button"
          className="app-reveal"
          onClick={() => setShown(!shown)}
          aria-label={shown ? `Hide the ${label.toLowerCase()}` : `Show the ${label.toLowerCase()}`}
          aria-pressed={shown}
        >
          <Icon name={shown ? 'eyeOff' : 'eye'} />
        </button>
      </div>
      {error && (
        <p className="app-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
      <p className="app-help" id={`${id}-help`}>
        {help}
      </p>
    </div>
  );
}

export function Setup({ session, onSession }: SetupProps) {
  const [site, setSite] = useState<DatadogSite>(session.site ?? 'datadoghq.com');
  const [apiKey, setApiKey] = useState('');
  const [appKey, setAppKey] = useState('');
  const [busy, setBusy] = useState<'connect' | 'demo'>();
  const [error, setError] = useState<{ field: Field; message: string }>();

  const fromEnvironment = session.keySource === 'environment';
  const where = session.desktop
    ? 'The keys stay on this computer, encrypted by Windows, and go only to Datadog.'
    : 'The keys stay on this computer, in a file only your user account can read, and go only to Datadog.';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!apiKey) {
      setError({ field: 'apiKey', message: 'Paste the API key.' });
      return;
    }
    if (!appKey) {
      setError({ field: 'appKey', message: 'Paste the application key.' });
      return;
    }
    setBusy('connect');
    setError(undefined);
    try {
      const next = await connect({ site, apiKey, appKey });
      setApiKey('');
      setAppKey('');
      onSession(next);
    } catch (e) {
      setError({ field: fieldFor(e), message: describeFailure(e) });
    } finally {
      setBusy(undefined);
    }
  };

  const demo = async () => {
    setBusy('demo');
    setError(undefined);
    try {
      onSession(await startDemo());
    } catch (e) {
      setError({ field: 'form', message: describeFailure(e) });
    } finally {
      setBusy(undefined);
    }
  };

  // Take the eye and the cursor to whatever needs fixing.
  useEffect(() => {
    const id =
      error?.field === 'apiKey' ? 'api-key' : error?.field === 'appKey' ? 'app-key' : undefined;
    if (id) document.getElementById(id)?.focus();
  }, [error]);

  const errorFor = (field: Field) => (error?.field === field ? error.message : undefined);

  return (
    <main className="app-screen app-screen--center">
      <div className="app-setup">
        <div className="app-brand">
          <Mark />
          <span className="app-wordmark">dd-wallboard</span>
        </div>
        <h1 className="app-title">Connect to Datadog</h1>

        {fromEnvironment ? (
          <>
            <p className="app-lede">
              This wallboard reads its keys from the DD_API_KEY and DD_APP_KEY environment variables
              {session.site ? `, for ${siteName(session.site)}` : ''}.
              {session.connected
                ? ' Datadog accepted them.'
                : ' Datadog did not accept them. Fix the variables and restart dd-wallboard.'}
            </p>
            <div className="app-actions">
              {session.connected && (
                <a className="app-btn app-btn--primary" href="#/dashboards">
                  Choose a dashboard
                </a>
              )}
              <button
                type="button"
                className="app-btn app-btn--quiet"
                onClick={demo}
                disabled={!!busy}
              >
                {busy === 'demo' ? 'Opening the demo' : 'Try the demo'}
              </button>
            </div>
            {errorFor('form') && (
              <p className="app-error" role="alert">
                {errorFor('form')}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="app-lede">
              Paste an API key and an application key, pick a dashboard, and it becomes a wall.
              {session.connected && session.site
                ? ` You are connected to ${siteName(session.site)}; new keys replace those.`
                : ''}
            </p>
            <form className="app-form" onSubmit={submit} noValidate>
              <div className="app-field">
                <label className="app-label" htmlFor="site">
                  Datadog site
                </label>
                <div className="app-well app-well--select">
                  <select
                    id="site"
                    className="app-input"
                    value={site}
                    onChange={(event) => setSite(event.target.value as DatadogSite)}
                    aria-describedby="site-help"
                  >
                    {SITES.map((s) => (
                      <option key={s.site} value={s.site}>
                        {s.name}, {s.site}
                      </option>
                    ))}
                  </select>
                  <span className="app-chevron" aria-hidden="true">
                    <Icon name="down" />
                  </span>
                </div>
                <p className="app-help" id="site-help">
                  The address you sign in to Datadog at tells you the site.
                </p>
              </div>

              <KeyField
                id="api-key"
                label="API key"
                value={apiKey}
                onChange={setApiKey}
                error={errorFor('apiKey')}
                autoFocus
                help={
                  <>
                    In Datadog, open Organization settings, then{' '}
                    <a href={keysUrl(site, 'api')} target="_blank" rel="noreferrer">
                      API keys
                    </a>
                    .
                  </>
                }
              />
              <KeyField
                id="app-key"
                label="Application key"
                value={appKey}
                onChange={setAppKey}
                error={errorFor('appKey')}
                help={
                  <>
                    Organization settings, then{' '}
                    <a href={keysUrl(site, 'app')} target="_blank" rel="noreferrer">
                      Application keys
                    </a>
                    . It needs read access to dashboards, metrics, monitors, logs, RUM, events and
                    SLOs.
                  </>
                }
              />

              {errorFor('form') && (
                <p className="app-error" role="alert">
                  {errorFor('form')}
                </p>
              )}

              <div className="app-actions">
                <button type="submit" className="app-btn app-btn--primary" disabled={!!busy}>
                  {busy === 'connect' ? 'Checking the keys' : 'Connect'}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn--quiet"
                  onClick={demo}
                  disabled={!!busy}
                >
                  {busy === 'demo' ? 'Opening the demo' : 'Try the demo'}
                </button>
                {(session.connected || session.demo) && (
                  <a className="app-btn app-btn--quiet app-push" href="#/dashboards">
                    Back to dashboards
                  </a>
                )}
              </div>
            </form>
            <p className="app-note">{where}</p>
          </>
        )}
      </div>
    </main>
  );
}
