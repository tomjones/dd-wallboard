import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import type {
  BoardTab,
  TemplateVariable,
  ThemeSetting,
  TimeframeId,
  TimeSpan,
} from '../../shared/model';
import { presetFor, TIMEFRAMES } from '../../shared/timeframes';
import { Icon } from '../app/Icon';
import { useFontsVersion } from '../charts/measure';
import { desktop } from '../lib/device';
import {
  ROTATE_CHOICES,
  type Density,
  type Fit,
  type Lists,
  type RotateSeconds,
} from '../lib/route';
import { balancedBreaks } from './layout';

// ---------------------------------------------------------------- pieces

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: { value: T; label: string; title?: string }[];
  onChange(value: T): void;
}

/** A row of choices, one selected. Arrow keys move the selection, as in a radio group. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (event: ReactKeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const next = (index + step + options.length) % options.length;
    onChange(options[next]!.value);
    refs.current[next]?.focus();
  };
  return (
    <div className="wb-seg" role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className="wb-seg__item"
            title={option.title}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKey(event, index)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface MenuProps {
  label: string;
  /** What the button says: the current choice. */
  summary: ReactNode;
  children: (close: () => void) => ReactNode;
  onOpenChange?(open: boolean): void;
}

/** A button that opens a small panel above the bar. Escape or a click outside closes it. */
export function Menu({ label, summary, children, onOpenChange }: MenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const set = (value: boolean) => {
    setOpen(value);
    onOpenChange?.(value);
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) set(false);
    };
    window.addEventListener('pointerdown', onDown);
    // Focus the selected choice, or the first, so arrow keys work at once.
    const panel = root.current?.querySelector<HTMLElement>('[role="menu"]');
    const target =
      panel?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      panel?.querySelector<HTMLElement>('button, input');
    target?.focus();
    return () => window.removeEventListener('pointerdown', onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const close = () => {
    set(false);
    button.current?.focus();
  };
  const onKey = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="menu"] button') ?? [])];
    if (items.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  };
  return (
    <div className="wb-menu" ref={root} onKeyDown={onKey}>
      <button
        ref={button}
        type="button"
        className="wb-btn wb-menu__button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        title={label}
        onClick={() => set(!open)}
      >
        {summary}
        <Icon name="down" size="0.9em" />
      </button>
      {open && (
        <div className="wb-menu__panel" id={id} role="menu" aria-label={label}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

function Choice({
  checked,
  onSelect,
  children,
}: {
  checked: boolean;
  onSelect(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      className="wb-menu__item"
      onClick={onSelect}
    >
      <span className="wb-menu__check">{checked && <Icon name="check" size="1em" />}</span>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- variables

function variableSummary(variable: TemplateVariable, values: string[]): string {
  if (values.length === 0 || values.includes('*')) return 'all';
  return values.length === 1 ? values[0]! : `${values[0]} and ${values.length - 1} more`;
}

function VariableMenu({
  variable,
  values,
  onChange,
  onHold,
}: {
  variable: TemplateVariable;
  values: string[];
  onChange(values: string[]): void;
  onHold(hold: boolean): void;
}) {
  const [draft, setDraft] = useState(values.join(', '));
  const options = variable.availableValues ?? [];
  return (
    <Menu
      label={`Template variable ${variable.name}`}
      onOpenChange={onHold}
      summary={
        <span className="wb-var">
          <span className="wb-var__name">{variable.name}</span>
          <span className="wb-var__value">{variableSummary(variable, values)}</span>
        </span>
      }
    >
      {(close) =>
        options.length > 0 ? (
          <>
            <Choice
              checked={values.length === 0 || values.includes('*')}
              onSelect={() => {
                onChange(['*']);
                close();
              }}
            >
              All
            </Choice>
            {options.map((option) => (
              <Choice
                key={option}
                checked={values.length === 1 && values[0] === option}
                onSelect={() => {
                  onChange([option]);
                  close();
                }}
              >
                {option}
              </Choice>
            ))}
          </>
        ) : (
          <form
            className="wb-menu__form"
            onSubmit={(event) => {
              event.preventDefault();
              const next = draft
                .split(',')
                .map((v) => v.trim())
                .filter(Boolean);
              onChange(next.length ? next : ['*']);
              close();
            }}
          >
            <label className="wb-menu__label" htmlFor={`var-${variable.name}`}>
              Value for {variable.prefix ?? variable.name}, or * for all
            </label>
            <input
              id={`var-${variable.name}`}
              className="wb-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
          </form>
        )
      }
    </Menu>
  );
}

// ---------------------------------------------------------------- the bar

export interface ControlsProps {
  visible: boolean;
  timeframe: TimeframeId;
  onTimeframe(id: TimeframeId): void;
  /** The dashboard's own default span. One that matches no preset gets a segment of its own. */
  boardDefault?: TimeSpan;
  tabs: BoardTab[];
  /** An index into `tabs`, or every tab in turn. */
  tab: number | 'all';
  onTab(tab: number | 'all'): void;
  theme: ThemeSetting;
  onTheme(theme: ThemeSetting): void;
  variables: TemplateVariable[];
  values: Record<string, string[]>;
  onVariable(name: string, values: string[]): void;
  page: number;
  pageCount: number;
  paused: boolean;
  onPause(): void;
  onPrev(): void;
  onNext(): void;
  rotate: RotateSeconds;
  onRotate(seconds: RotateSeconds): void;
  density: Density;
  onDensity(density: Density): void;
  fit: Fit;
  onFit(fit: Fit): void;
  lists: Lists;
  onLists(lists: Lists): void;
  fullScreen: { on: boolean; available: boolean; toggle(): void };
  onBack(): void;
  onKeys(): void;
  /** Keeps the bar up while a menu is open. */
  onHold(hold: boolean): void;
  /** How much the bar is scaled from the wall's rem to its own size. */
  zoom: number;
  /** The width the bar may take on the screen, in pixels. */
  room: number;
}

/**
 * Keeps the bar on one row while it fits in `room`. A wider bar breaks into
 * the fewest rows, of even width, at the rules between its groups.
 */
function useBarRows(zoom: number, room: number) {
  const ref = useRef<HTMLDivElement>(null);
  const fonts = useFontsVersion();
  // No dependency list: the bar's content changes with the dashboard, the tab and the page count.
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || zoom <= 0) return;
    const kids = Array.from(bar.children) as HTMLElement[];
    for (const kid of kids) kid.removeAttribute('data-break');
    bar.style.width = '';
    const style = getComputedStyle(bar);
    const gap = parseFloat(style.columnGap) || 0;
    const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const limit = room / zoom;
    bar.style.maxWidth = `${limit}px`;

    const groups: { width: number; rule?: HTMLElement }[] = [];
    let current: { width: number; rule?: HTMLElement } | undefined;
    let ruleWidth = 0;
    for (const kid of kids) {
      if (kid.classList.contains('wb-controls__rule')) {
        const cs = getComputedStyle(kid);
        ruleWidth =
          kid.offsetWidth + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
        current = { width: 0, rule: kid };
        groups.push(current);
        continue;
      }
      if (!current) {
        current = { width: 0 };
        groups.push(current);
      }
      current.width += kid.getBoundingClientRect().width / zoom + (current.width > 0 ? gap : 0);
    }
    const filled = groups.filter((g) => g.width > 0);
    const widths = filled.map((g) => g.width);
    const between = ruleWidth + 2 * gap;
    const starts = balancedBreaks(widths, between, limit - pad - 1);
    if (starts.length === 0) return;
    let widest = 0;
    [...starts, widths.length].reduce((from, to) => {
      const row = widths.slice(from, to);
      widest = Math.max(widest, row.reduce((a, b) => a + b, 0) + (row.length - 1) * between);
      return to;
    }, 0);
    for (const index of starts) filled[index]!.rule?.setAttribute('data-break', '');
    bar.style.width = `${Math.min(limit, Math.ceil(widest + pad) + 2)}px`;
  });
  void fonts;
  return ref;
}

export function Controls(props: ControlsProps) {
  const bridge = desktop();
  const barRef = useBarRows(props.zoom, props.room);
  // A button that was clicked keeps the focus. When the bar hides, the focus
  // leaves it, so the space bar pauses the wall and does not press a hidden button.
  useEffect(() => {
    if (props.visible) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && barRef.current?.contains(focused)) focused.blur();
  }, [props.visible, barRef]);
  const [autoStart, setAutoStart] = useState<boolean>();
  useEffect(() => {
    if (!bridge) return;
    bridge
      .getAutoStart()
      .then(setAutoStart)
      .catch(() => setAutoStart(undefined));
  }, [bridge]);

  const paging = props.pageCount > 1;
  const ownDefault =
    props.boardDefault && !presetFor(props.boardDefault) ? props.boardDefault : undefined;
  const timeframes = [
    ...(ownDefault
      ? [
          {
            value: 'default' as TimeframeId,
            label: ownDefault.short,
            title: `${ownDefault.label}, the dashboard’s default`,
          },
        ]
      : []),
    ...TIMEFRAMES.map((t, i) => ({
      value: t.id as TimeframeId,
      label: t.short,
      title: `${t.label} (${i + 1})`,
    })),
  ];
  return (
    <div
      ref={barRef}
      className="wb-controls"
      data-visible={props.visible || undefined}
      role="toolbar"
      aria-label="Wall controls"
    >
      <button type="button" className="wb-btn" onClick={props.onBack} title="Dashboards (Escape)">
        <Icon name="grid" />
        <span>Dashboards</span>
      </button>

      {props.tabs.length > 0 && (
        <>
          <span className="wb-controls__rule" aria-hidden="true" />
          <Menu
            label="Tab"
            onOpenChange={props.onHold}
            summary={
              <span className="wb-var">
                <span className="wb-var__name">Tab</span>
                <span className="wb-var__value">
                  {props.tab === 'all' ? 'All tabs' : (props.tabs[props.tab]?.name ?? '')}
                </span>
              </span>
            }
          >
            {(close) => (
              <>
                {props.tabs.map((tab, index) => (
                  <Choice
                    key={tab.id}
                    checked={props.tab === index}
                    onSelect={() => {
                      props.onTab(index);
                      close();
                    }}
                  >
                    {tab.name}
                  </Choice>
                ))}
                <Choice
                  checked={props.tab === 'all'}
                  onSelect={() => {
                    props.onTab('all');
                    close();
                  }}
                >
                  All tabs
                </Choice>
              </>
            )}
          </Menu>
        </>
      )}

      <span className="wb-controls__rule" aria-hidden="true" />
      <Segmented
        label="Timeframe"
        value={props.timeframe}
        onChange={props.onTimeframe}
        options={timeframes}
      />

      {props.variables.length > 0 && <span className="wb-controls__rule" aria-hidden="true" />}
      {props.variables.map((variable) => (
        <VariableMenu
          key={variable.name}
          variable={variable}
          values={props.values[variable.name] ?? variable.defaults}
          onChange={(values) => props.onVariable(variable.name, values)}
          onHold={props.onHold}
        />
      ))}

      {paging && (
        <>
          <span className="wb-controls__rule" aria-hidden="true" />
          <div className="wb-pager" role="group" aria-label="Pages">
            <button
              type="button"
              className="wb-btn wb-btn--icon"
              onClick={props.onPrev}
              aria-label="Previous page"
              title="Previous page (left arrow)"
            >
              <Icon name="prev" />
            </button>
            <span className="wb-pager__count tabular" aria-live="polite">
              {props.page + 1} of {props.pageCount}
            </span>
            <button
              type="button"
              className="wb-btn wb-btn--icon"
              onClick={props.onNext}
              aria-label="Next page"
              title="Next page (right arrow)"
            >
              <Icon name="next" />
            </button>
            <button
              type="button"
              className="wb-btn wb-btn--icon"
              onClick={props.onPause}
              aria-pressed={props.paused}
              aria-label={props.paused ? 'Resume turning pages' : 'Pause on this page'}
              title={props.paused ? 'Resume (space)' : 'Pause (space)'}
              disabled={props.rotate === 0}
            >
              <Icon name={props.paused || props.rotate === 0 ? 'play' : 'pause'} />
            </button>
            <Menu
              label="Turn pages"
              summary={props.rotate ? `Every ${props.rotate} s` : 'Turning off'}
              onOpenChange={props.onHold}
            >
              {(close) =>
                ROTATE_CHOICES.map((seconds) => (
                  <Choice
                    key={seconds}
                    checked={props.rotate === seconds}
                    onSelect={() => {
                      props.onRotate(seconds);
                      close();
                    }}
                  >
                    {seconds ? `Every ${seconds} seconds` : 'Do not turn pages'}
                  </Choice>
                ))
              }
            </Menu>
          </div>
        </>
      )}

      <span className="wb-controls__rule" aria-hidden="true" />
      <Segmented
        label="Theme"
        value={props.theme}
        onChange={props.onTheme}
        options={[
          { value: 'dark', label: 'Dark' },
          { value: 'light', label: 'Light' },
          { value: 'system', label: 'System', title: 'Follow this computer’s setting' },
        ]}
      />
      <Segmented
        label="Density"
        value={props.density}
        onChange={props.onDensity}
        options={[
          { value: 'comfortable', label: 'Comfortable', title: 'Larger widgets' },
          { value: 'compact', label: 'Compact', title: 'More on one page' },
        ]}
      />
      <Segmented
        label="Pages"
        value={props.fit}
        onChange={props.onFit}
        options={[
          { value: 'auto', label: 'Auto', title: 'Split a tall dashboard into pages' },
          { value: 'one', label: 'One page', title: 'Fit the whole dashboard on one page' },
        ]}
      />
      <Segmented
        label="Lists"
        value={props.lists}
        onChange={props.onLists}
        options={[
          { value: 'all', label: 'All rows', title: 'Shorten list rows until every row shows' },
          { value: 'top', label: 'Top rows', title: 'Keep list rows tall and leave out the rest' },
        ]}
      />

      <span className="wb-controls__rule" aria-hidden="true" />
      {bridge && autoStart !== undefined && (
        <button
          type="button"
          className="wb-btn"
          role="switch"
          aria-checked={autoStart}
          onClick={() => {
            const next = !autoStart;
            setAutoStart(next);
            bridge.setAutoStart(next).catch(() => setAutoStart(!next));
          }}
        >
          <span className="wb-switch" aria-hidden="true" />
          <span>Start when I sign in</span>
        </button>
      )}
      {props.fullScreen.available && (
        <button
          type="button"
          className="wb-btn wb-btn--icon"
          onClick={props.fullScreen.toggle}
          aria-pressed={props.fullScreen.on}
          aria-label={props.fullScreen.on ? 'Leave full screen' : 'Full screen'}
          title={props.fullScreen.on ? 'Leave full screen (F)' : 'Full screen (F)'}
        >
          <Icon name={props.fullScreen.on ? 'contract' : 'expand'} />
        </button>
      )}
      <button
        type="button"
        className="wb-btn wb-btn--icon"
        onClick={props.onKeys}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
      >
        <Icon name="keys" />
      </button>
    </div>
  );
}

const KEYS: [string, string][] = [
  ['F', 'Full screen'],
  ['T', 'Next theme: dark, light, system'],
  ['1 to 8', 'Timeframe, from 15 minutes to 3 months'],
  ['Left, right', 'Previous and next page'],
  ['Up, down', 'Previous and next tab'],
  ['Space', 'Pause or resume turning pages'],
  ['P', 'Fit on one page, or split into pages'],
  ['Escape', 'Back to the dashboards'],
  ['?', 'This list'],
];

export function KeyList({ onClose, tabs = true }: { onClose(): void; tabs?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div className="wb-scrim" onPointerDown={onClose}>
      <div
        ref={ref}
        className="wb-keys"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wb-keys-title"
        tabIndex={-1}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="wb-keys__head">
          <h2 id="wb-keys-title">Keys</h2>
          <button
            type="button"
            className="wb-btn wb-btn--icon"
            onClick={onClose}
            aria-label="Close"
          >
            <Icon name="close" />
          </button>
        </div>
        <dl>
          {KEYS.filter(([key]) => tabs || key !== 'Up, down').map(([key, what]) => (
            <div key={key} className="wb-keys__row">
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
