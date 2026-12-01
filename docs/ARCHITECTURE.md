# Architecture

dd-wallboard has two halves. A Node process holds the Datadog keys and makes every Datadog call. A web app
draws the wall and talks only to that process. The `npx` command and the Windows app run the same two halves.

```
Datadog API  <──  Node server (src/server)  <── /api ──  web app (src/web)
                       │
                       └── started by the CLI (src/server/cli.ts) or by Electron (src/desktop)
```

The split exists because the Datadog API sends no CORS headers, so a page in a browser cannot call it.

## The contract

`src/shared/model.ts` is the contract between the halves. The server turns a Datadog dashboard definition
into a `Board`, and each widget's queries into a `WidgetData` value. The web app renders those and knows
nothing about the Datadog API.

| Type           | What it is                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `Board`        | A dashboard reduced to a title, tabs, template variables and a tree of widgets with grid positions |
| `BoardWidget`  | One of 20 normalized widget types, each with a `spec` of display options                           |
| `WidgetData`   | What a widget shows: series, a value, ranked rows, a table, stream rows, monitor states and so on  |
| `WidgetResult` | Data plus how long to wait before asking again, or an error with one sentence for the wall         |

`src/shared/format.ts` formats numbers with Datadog units, and `src/shared/timeframes.ts` lists the
timeframes.

## Server

| Folder                | What it does                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/server/datadog/` | The HTTP client. It adds the keys, queues requests per rate-limit bucket from the `X-RateLimit` headers, retries 429 and 5xx, shares identical requests in flight, and removes keys from every error   |
| `src/server/board/`   | The live source. `normalize.ts` turns a definition into a `Board`; `queries.ts`, `parse.ts`, `units.ts` and `tones.ts` build queries and read responses; `resolvers/` has one module per widget family |
| `src/server/demo/`    | The demo source: three invented boards whose data is a pure function of time                                                                                                                           |
| `src/server/http/`    | The local server: the `/api` routes, the NDJSON data stream, static files, and the Host and Origin checks                                                                                              |
| `src/server/config/`  | Key storage, CLI options, opening the browser                                                                                                                                                          |

Both sources implement `DataSource` in `src/server/types.ts`: `listDashboards`, `getBoard` and
`resolveWidget`. The HTTP layer only knows that interface.

### Routes

| Route                     | Response                                                                     |
| ------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/session`        | Whether keys are connected, the site, demo mode, launch options              |
| `POST /api/session`       | Checks both keys with Datadog, then stores them                              |
| `POST /api/session/demo`  | Switches to the demo boards                                                  |
| `DELETE /api/session`     | Forgets the keys                                                             |
| `GET /api/dashboards`     | The dashboard list                                                           |
| `GET /api/dashboards/:id` | One `Board`                                                                  |
| `POST /api/data`          | Newline-delimited JSON, one line per widget, written as each widget resolves |

### How a widget becomes data

1. The web app posts the ids of the widgets on the current page with a timeframe and template variable values.
2. The live source looks up each widget in the cached definition and substitutes template variables.
3. Requests with `queries` and `formulas` go to `POST /api/v2/query/timeseries` or `/api/v2/query/scalar`.
   Legacy `q` requests go to `GET /api/v1/query`. Legacy `log_query` style requests are translated to v2
   event queries. Streams use the log, event and RUM search endpoints, and monitor summaries use monitor
   search.
4. The response is parsed into the widget's `WidgetData` kind. Conditional formats become a `Tone`, which
   is how a value tile knows to turn red.

### Security

The server binds to `127.0.0.1`. It rejects requests whose `Host` header is not a local name, which stops
DNS rebinding, and requires a JSON content type and a matching `Origin` on writes. No route returns a key.
The CLI stores keys in a file only the user can read; the desktop app encrypts them with Windows DPAPI
through Electron `safeStorage`.

## Web app

| Folder                      | What it does                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/web/app/`              | Setup, the dashboard picker, and routing by URL hash                                                                                                                     |
| `src/web/board/`            | The wall: `layout.ts` turns a `Board` into pages of positioned frames, `Wall.tsx` draws them, `useBoardData.ts` fetches and refreshes, `Controls.tsx` is the control bar |
| `src/web/widgets/`          | One body per widget type, registered in `registry.ts`                                                                                                                    |
| `src/web/charts/`           | Chart primitives: scales, axes, legends, the figure fitter                                                                                                               |
| `src/web/styles/tokens.css` | Design tokens for both themes                                                                                                                                            |
| `src/web/theme/colors.ts`   | Data colors for SVG code                                                                                                                                                 |

### Layout

Datadog's ordered layout is a 12-column grid. `layout.ts` decides how many grid rows fit one screen at a
readable size, splits a taller tab into evenly filled pages at group boundaries, and stretches each page's
rows to fill the screen. A free layout up to twice the screen's height is scaled to fit whole; a taller
one is cut into pages at lines no widget crosses. The functions are pure and take the wall's pixel size,
so they are unit-tested without a browser.

The One page setting (`fit=one`) holds a board, or each tab, to one page. For a grid board the wall
bisects for the largest rem at which the ordinary layout comes out as one page (`onePageScale`), which
shrinks type and widgets together; a free board is fitted whole at any height.

Lists read `ListModeContext` (`src/web/charts/rows.ts`). Under `all` their rows shorten to a floor of
1.125rem and a top list wraps into as many as three columns before a row is left out; under `top` rows
keep their comfortable height and the last line counts the rest.

One rem is 16 pixels on a 1080p screen and scales with the screen's height, so the wall has the same
proportions on a 4K panel.

### Design rules

- Widgets sit directly on the wall with no cards or borders.
- A filled block of color always means a state: a value past its threshold or a monitor in alert.
- Categorical colors are assigned in a fixed order that was checked for color-blind separation against both
  wall colors, and a series keeps its color when others come and go.

## Desktop app

`src/desktop/main.ts` starts the server in-process on a free local port and opens one window on it. The
preload script exposes four functions to the page as `window.ddWallboardDesktop`: start at sign-in, keep
the display awake, full screen, and quit. The window runs sandboxed with context isolation and can only
navigate to the local server.

## Development

```bash
npm install
npm run dev -- --demo     # server on 4680, Vite on 5173, demo data
npm test
npm run typecheck
npm run build             # dist/web and dist/server
npm run build:desktop     # dist/desktop, for electron-builder
```

`http://127.0.0.1:5173/gallery.html` shows every widget body with fixture data. Add `?theme=light`,
`?set=charts` or `?only=timeseries` to narrow it.

`node scripts/shot.mjs <url> <out.png>` takes a screenshot with a Chromium that Playwright has cached,
which is how the README images are made:

```bash
npm run build
node dist/server/cli.js --demo --no-open &
node scripts/shot.mjs "http://127.0.0.1:4680/#/board/demo-storefront?theme=dark&rotate=0" docs/screenshots/dark.png --wait 3500
```

## Release

A `v*` tag runs `.github/workflows/release.yml` on a Windows runner. It builds the installer and the
portable executable with electron-builder, runs the packaged app's smoke test, packs the npm tarball, and
attaches all three files to the GitHub release.
