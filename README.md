# dd-wallboard

A full-screen wallboard for Datadog dashboards. Paste your Datadog keys, pick one of your dashboards, and it
fills the screen in a layout sized to be read from across a room.

![A dd-wallboard wall in the dark theme, showing the demo storefront dashboard](docs/screenshots/dark.png)

![The same wall in the light theme](docs/screenshots/light.png)

Every screenshot here shows the built-in demo, which uses invented data.

## Install

### Windows

1. Download `dd-wallboard-0.1.1-setup.exe` from the
   [latest release](https://github.com/tomjones/dd-wallboard/releases/latest) and run it.
2. Open **DD Wallboard** from the Start menu.

The installer needs no administrator rights. The files are not code-signed, so Windows may show "Windows
protected your PC". Choose **More info**, then **Run anyway**.

`dd-wallboard-0.1.1-portable.exe` on the same page runs without installing.

### macOS, Linux, or any computer with Node 20

```bash
npx https://github.com/tomjones/dd-wallboard/releases/latest/download/dd-wallboard.tgz
```

The command starts a server on `127.0.0.1:4680` and opens your browser. Add `--demo` to look around with
made-up data before you connect anything.

## Connect

![The setup screen, with a site menu and two key fields](docs/screenshots/setup.png)

Datadog needs three things, all found under **Organization settings** in Datadog.

| Field           | Where it comes from                                                                        |
| --------------- | ------------------------------------------------------------------------------------------ |
| Datadog site    | The address you sign in at, such as `datadoghq.com`, `us5.datadoghq.com` or `datadoghq.eu` |
| API key         | **API keys**                                                                               |
| Application key | **Application keys**                                                                       |

An application key without scopes works. If you scope it, grant `dashboards_read`, `timeseries_query`,
`metrics_read`, `monitors_read`, `logs_read_data`, `rum_apps_read`, `events_read`, `slos_read` and
`hosts_read`, and add `cloud_cost_management_read` if your dashboards chart cloud cost. dd-wallboard only
reads from Datadog.

The keys stay on your computer and are sent only to Datadog. The Windows app encrypts them with your Windows
account. The `npx` command keeps them in `~/.config/dd-wallboard/keys.json`, readable only by you, or reads
`DD_API_KEY`, `DD_APP_KEY` and `DD_SITE` from the environment when they are set.

## The wall

Pick a dashboard and it opens on the timeframe its author set as the default. Move the pointer or press a
key to show the controls. They hide again after three seconds.

![A tabbed dashboard with the control bar showing](docs/screenshots/controls.png)

- The wall keeps the arrangement you built in Datadog, including groups, tabs and free layouts.
- A dashboard taller than the screen is split into evenly filled pages at group boundaries, and the wall
  turns a page every 30 seconds. A line along the bottom edge shows which page is up.
- **One page** in the control bar holds a dashboard to a single screen. A long dashboard is drawn
  smaller, type and widgets together, until it fits.
- Each Datadog tab is its own set of pages. The wall stays on one tab, or cycles through all of them.
- A list shortens its rows, and a top list wraps into columns, until every row shows. **Top rows** in the
  control bar keeps the rows tall and counts the ones left out.
- A filled block of color always means a state: a value past one of its thresholds, or monitors in alert.
- The dark and light themes can follow the operating system.
- Template variables can be changed from the control bar.
- Text and charts scale with the height of the screen, so a 4K panel shows the same wall as a 1080p one.
- The display is kept awake while a wall is showing, and the picture shifts by a pixel or two every minute
  to protect the panel.
- The app reopens on the last wall you showed.

![One page of a taller dashboard, with a map, a donut chart and a treemap](docs/screenshots/page.png)

### Keys

| Key         | What it does                           |
| ----------- | -------------------------------------- |
| `F`         | Full screen                            |
| `T`         | Next theme: dark, light, system        |
| `1` to `8`  | Timeframe, from 15 minutes to 3 months |
| Left, right | Previous and next page                 |
| Up, down    | Previous and next tab                  |
| Space       | Pause or resume turning pages          |
| `P`         | Fit on one page, or split into pages   |
| Escape      | Back to the dashboards                 |
| `?`         | The key list                           |

### Opening straight onto a wall

The address of a wall carries its settings, so a kiosk browser can be pointed at one:

```
http://127.0.0.1:4680/#/board/abc-def-ghi?tf=4h&theme=dark&tab=2&rotate=60&fit=one&var.env=prod
```

| Part         | Values                                                                                  |
| ------------ | --------------------------------------------------------------------------------------- |
| `tf`         | `15m`, `1h`, `4h`, `1d`, `2d`, `1w`, `1mo`, `3mo`, or `default` for the dashboard's own |
| `theme`      | `dark`, `light`, `system`                                                               |
| `tab`        | A tab's name, its number, or `all`                                                      |
| `rotate`     | Seconds per page: `15`, `30`, `60`, or `off`                                            |
| `density`    | `comfortable` or `compact`                                                              |
| `fit`        | `one` to hold the dashboard, or each tab, to one page                                   |
| `lists`      | `top` to keep list rows tall and leave out the ones that do not fit                     |
| `var.<name>` | A template variable value, or several separated by commas                               |

## Command-line options

| Option                          | What it does                                                                                                        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `--demo`                        | Starts on the demo boards with no keys                                                                              |
| `--dashboard <id or URL>`       | Opens this dashboard, given its id or its Datadog address                                                           |
| `--timeframe <id>`              | Starts on this timeframe                                                                                            |
| `--theme <dark\|light\|system>` | Starts in this theme                                                                                                |
| `--port <n>`                    | Listens on this port. The default is 4680                                                                           |
| `--host <address>`              | Listens on this address. Anything but the default `127.0.0.1` lets other people on your network see your dashboards |
| `--no-open`                     | Leaves the browser closed                                                                                           |

## Widgets

| Datadog widget                                                     | On the wall                                                                                |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Timeseries                                                         | Lines, stacked areas and stacked bars, with markers and a legend of latest values          |
| Query value                                                        | A figure fitted to its tile, filled with the state color when a conditional format says so |
| Top list, table, change                                            | Ranked bars and tables with toned cells                                                    |
| Pie, sunburst, treemap                                             | A donut and a one-hue treemap                                                              |
| Heatmap, distribution                                              | Supported                                                                                  |
| Geomap, host map                                                   | A world map and a honeycomb, shaded by value                                               |
| Monitor summary, check status                                      | Counts by state and the worst monitors first                                               |
| SLO, SLO list                                                      | The achieved figure, the target and the error budget left                                  |
| Log stream, event stream, list stream                              | The newest rows, for logs, events and RUM                                                  |
| Note, free text, image, group                                      | Supported. A one-line note becomes a section heading                                       |
| Alert graph, alert value                                           | Drawn from the monitor's query                                                             |
| Funnel, scatter plot, service map, topology map, iframe, powerpack | A one-line note in place of the widget, because the Datadog API cannot supply them         |

Queries on metrics, logs, RUM, events and cloud cost are supported, in both the formula format and the
older `q` format.

## Troubleshooting

- **A widget says a permission is missing.** The application key is scoped and lacks the permission named in
  the message. Add it to the key in Datadog.
- **Datadog rejects the keys.** A key works only on the site it was made on. Sign in to Datadog and pick
  the site shown in the address bar.
- **Port 4680 is taken.** Start with `--port 4700` or any free port.
- **You want to start over.** Choose **Disconnect** on the dashboard list, or delete the `dd-wallboard`
  folder under `%APPDATA%` on Windows or `~/.config` elsewhere.

## Build from source

You need Node 20 or later.

```bash
git clone https://github.com/tomjones/dd-wallboard.git
cd dd-wallboard
npm install
npm run dev -- --demo
```

`npm test` runs the tests and `npm run build` writes the server and the web app to `dist/`.
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the code, the local API and how the Windows app is
packaged.

## License

dd-wallboard is released under the [MIT License](LICENSE). It bundles the IBM Plex Sans typeface under the SIL Open
Font License and map data from Natural Earth; [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists
everything it includes.

dd-wallboard is an independent project and is not affiliated with Datadog, Inc. Datadog is a trademark of
Datadog, Inc.
