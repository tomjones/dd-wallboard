import { describe, expect, it } from 'vitest';
import type { Board, BoardWidget, GroupWidget } from '../../src/shared/model';
import {
  balancedBreaks,
  layoutBoard,
  metricsFor,
  onePagePerTab,
  onePageScale,
  solveRow,
  type HeadingFrame,
  type LayoutMetrics,
  type Page,
  type WidgetFrame,
} from '../../src/web/board/layout';

/** Round numbers make the arithmetic in these tests easy to follow. */
const M: LayoutMetrics = {
  gap: 10,
  minRow: 40,
  maxRow: 100,
  headingHeight: 30,
  rem: 10,
  valueRow: 60,
  headingGap: 10,
  sectionGap: 20,
};

function value(id: string, x: number, y: number, w: number, h: number): BoardWidget {
  return {
    id,
    type: 'value',
    sourceType: 'query_value',
    title: id,
    rect: { x, y, w, h },
    needsData: true,
    spec: { autoscale: true, align: 'left', trend: 'none' },
  };
}

function note(id: string, x: number, y: number, w: number, h: number): BoardWidget {
  return {
    id,
    type: 'note',
    sourceType: 'note',
    rect: { x, y, w, h },
    needsData: false,
    spec: { markdown: 'hi', size: 1, align: 'left', valign: 'top', padded: true },
  };
}

function group(id: string, y: number, rows: number, children: BoardWidget[]): GroupWidget {
  return {
    id,
    type: 'group',
    sourceType: 'group',
    title: `Group ${id}`,
    rect: { x: 0, y, w: 12, h: rows + 1 },
    needsData: false,
    spec: { swatch: { hue: 'blue', vivid: false }, showTitle: true, columns: 12, rows },
    children,
  };
}

function board(widgets: BoardWidget[], extra: Partial<Board> = {}): Board {
  const rows = Math.max(...widgets.map((w) => w.rect.y + w.rect.h));
  return {
    id: 'b',
    title: 'Board',
    layout: 'ordered',
    columns: 12,
    rows,
    widgets,
    templateVariables: [],
    ...extra,
  };
}

const widgetsOf = (page: Page) => page.frames.filter((f): f is WidgetFrame => f.kind === 'widget');
const headingsOf = (page: Page) =>
  page.frames.filter((f): f is HeadingFrame => f.kind === 'heading');

describe('ordered layout', () => {
  it('fits a short board on one page and stretches its rows to the height', () => {
    const b = board([value('a', 0, 0, 6, 2), value('b', 6, 0, 6, 2), value('c', 0, 2, 12, 1)]);
    const { pages } = layoutBoard(b, { width: 1210, height: 280 }, M);
    expect(pages).toHaveLength(1);
    const [a, bb, c] = widgetsOf(pages[0]!);
    // Columns: (1210 + 10) / 12 - 10 = 91.67 wide; six of them with five gaps is 600.
    expect(a).toMatchObject({ x: 0, y: 0 });
    expect(a!.w).toBeCloseTo(600);
    expect(bb!.x).toBeCloseTo(610);
    // Three rows and two gaps fill 280: rows of 260 / 3.
    const row = 260 / 3;
    expect(a!.h).toBeCloseTo(2 * row + 10);
    expect(c!.y).toBeCloseTo(2 * row + 20);
    expect(pages[0]!.height).toBeCloseTo(280);
    expect(pages[0]!.dataIds).toEqual(['a', 'b', 'c']);
  });

  it('caps the row height so a sparse board does not balloon', () => {
    const b = board([value('a', 0, 0, 12, 1)]);
    const { pages } = layoutBoard(b, { width: 1200, height: 900 }, M);
    expect(widgetsOf(pages[0]!)[0]!.h).toBe(M.maxRow);
  });

  it('draws a heading band for each group and puts children under it', () => {
    const b = board([group('g', 0, 2, [value('a', 0, 0, 12, 2)])]);
    const { pages } = layoutBoard(b, { width: 1200, height: 1000 }, M);
    const [heading] = headingsOf(pages[0]!);
    const [a] = widgetsOf(pages[0]!);
    expect(heading).toMatchObject({ y: 0, h: 30, continued: false });
    expect(a!.y).toBe(30 + 10);
    expect(a!.h).toBe(2 * M.maxRow + 10);
  });

  it('lays children on the group grid inside a narrow group', () => {
    const g: GroupWidget = {
      ...group('g', 0, 1, [value('a', 6, 0, 6, 1)]),
      rect: { x: 6, y: 0, w: 6, h: 2 },
    };
    const { pages } = layoutBoard(board([g]), { width: 1210, height: 400 }, M);
    const [heading] = headingsOf(pages[0]!);
    const [a] = widgetsOf(pages[0]!);
    expect(heading!.x).toBeCloseTo(610);
    expect(heading!.w).toBeCloseTo(600);
    // Half of a 600 px group on its own 12 columns: (600 + 10) / 2.
    expect(a!.x).toBeCloseTo(610 + 305);
    expect(a!.w).toBeCloseTo(295);
  });

  it('turns a tall board into pages at group boundaries', () => {
    // Each group needs 30 + 10 + 2 * 40 + 10 = 130 px at the minimum row.
    const b = board([
      group('one', 0, 2, [value('a', 0, 0, 12, 2)]),
      group('two', 3, 2, [value('b', 0, 0, 12, 2)]),
      group('three', 6, 2, [value('c', 0, 0, 6, 1), value('d', 0, 1, 6, 1)]),
    ]);
    // Two groups need 130 + 20 + 130 = 280; three need 430.
    const { pages } = layoutBoard(b, { width: 1200, height: 300 }, M);
    expect(pages.map((p) => headingsOf(p).map((h) => h.group.id))).toEqual([
      ['one', 'two'],
      ['three'],
    ]);
    expect(pages.map((p) => p.dataIds)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    // Every page starts at the top and stays inside the height.
    for (const page of pages) {
      expect(Math.min(...page.frames.map((f) => f.y))).toBe(0);
      expect(page.height).toBeLessThanOrEqual(300 + 0.001);
    }
  });

  it('splits a group taller than a page at its own rows and repeats its heading', () => {
    const b = board([
      group('tall', 0, 6, [
        value('a', 0, 0, 12, 2),
        value('b', 0, 2, 6, 2),
        value('c', 6, 2, 6, 2),
        value('d', 0, 4, 12, 2),
      ]),
    ]);
    // Heading 30 + 10, then 6 rows of 40 and 5 gaps: 330 in all. A page holds 200.
    const { pages } = layoutBoard(b, { width: 1200, height: 200 }, M);
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.flatMap((p) => p.dataIds)).toEqual(['a', 'b', 'c', 'd']);
    expect(headingsOf(pages[0]!)[0]!.continued).toBe(false);
    for (const page of pages.slice(1)) {
      const [heading] = headingsOf(page);
      expect(heading).toMatchObject({ continued: true, y: 0 });
      expect(Math.min(...widgetsOf(page).map((f) => f.y))).toBe(40);
    }
    // Widgets side by side stay on the same page: no cut runs through b and c.
    const withB = pages.find((p) => p.dataIds.includes('b'));
    expect(withB!.dataIds).toContain('c');
  });

  it('never separates a heading from its first row', () => {
    const b = board([value('top', 0, 0, 12, 3), group('g', 3, 2, [value('a', 0, 0, 12, 2)])]);
    // "top" needs 140; the group needs 130 after a 20 section gap.
    const { pages } = layoutBoard(b, { width: 1200, height: 200 }, M);
    expect(pages).toHaveLength(2);
    expect(headingsOf(pages[1]!)[0]!.group.id).toBe('g');
    expect(pages[1]!.dataIds).toEqual(['a']);
  });

  it('leaves widgets that need no data out of the data ids', () => {
    const b = board([note('n', 0, 0, 6, 2), value('v', 6, 0, 6, 2)]);
    const { pages } = layoutBoard(b, { width: 1200, height: 400 }, M);
    expect(pages[0]!.dataIds).toEqual(['v']);
    expect(widgetsOf(pages[0]!).map((f) => f.key)).toEqual(['n', 'v']);
  });

  it('returns no pages for an empty board or no room', () => {
    expect(
      layoutBoard(board([value('a', 0, 0, 1, 1)], { widgets: [] }), { width: 100, height: 100 }, M)
        .pages,
    ).toEqual([]);
    expect(
      layoutBoard(board([value('a', 0, 0, 1, 1)]), { width: 0, height: 100 }, M).pages,
    ).toEqual([]);
  });
});

function label(id: string, y: number, text = `## Section ${id}`): BoardWidget {
  return {
    id,
    type: 'note',
    sourceType: 'note',
    rect: { x: 0, y, w: 12, h: 1 },
    needsData: false,
    spec: { markdown: text, size: 1, align: 'left', valign: 'bottom', padded: false },
  };
}

describe('balanced pages', () => {
  it('splits evenly where greedy paging would leave one widget on its own page', () => {
    // Six full-width tiles of two rows and one small tile: 13 rows, 640 px at the minimum.
    const tiles = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => value(id, 0, 2 * i, 12, 2));
    const b = board([...tiles, value('g', 0, 12, 3, 1)]);
    // 12 rows fit in 600 px, so greedy paging would put "g" alone on page 2.
    const { pages } = layoutBoard(b, { width: 1200, height: 600 }, M);
    expect(pages).toHaveLength(2);
    expect(pages.map((p) => p.dataIds)).toEqual([
      ['a', 'b', 'c'],
      ['d', 'e', 'f', 'g'],
    ]);
  });

  it('keeps a board that fits one screen on one page', () => {
    const b = board([value('a', 0, 0, 12, 2), value('b', 0, 2, 3, 1)]);
    expect(layoutBoard(b, { width: 1200, height: 600 }, M).pages).toHaveLength(1);
  });

  it('cuts between groups when the balance is close', () => {
    // Groups of 3 and 6 rows: 180 and 330 px. Cutting inside the taller group
    // would balance better, but by less than the preference allows.
    const b = board([
      group('x', 0, 3, [value('a', 0, 0, 12, 3)]),
      group('y', 4, 6, [value('b', 0, 0, 12, 1), value('c', 0, 1, 12, 5)]),
    ]);
    const { pages } = layoutBoard(b, { width: 1200, height: 500 }, M);
    expect(pages.map((p) => headingsOf(p).map((h) => [h.group.id, h.continued]))).toEqual([
      [['x', false]],
      [['y', false]],
    ]);
  });

  it('keeps a note used as a heading with the rows under it, and cuts there', () => {
    const b = board([
      label('n1', 0),
      value('a', 0, 1, 12, 2),
      value('b', 0, 3, 12, 2),
      label('n2', 5),
      value('c', 0, 6, 12, 2),
      value('d', 0, 8, 12, 2),
    ]);
    const { pages } = layoutBoard(b, { width: 1200, height: 300 }, M);
    expect(pages.map((p) => widgetsOf(p).map((f) => f.key))).toEqual([
      ['n1', 'a', 'b'],
      ['n2', 'c', 'd'],
    ]);
  });

  it('draws a row of heading notes as a heading band', () => {
    const b = board([label('n', 0), value('a', 0, 1, 12, 2)]);
    const [page] = layoutBoard(b, { width: 1200, height: 600 }, M).pages;
    const [n, a] = widgetsOf(page!);
    expect(n!.h).toBe(M.headingHeight);
    expect(a!.y).toBe(M.headingHeight + M.headingGap);
  });

  it('gives a row of prose notes the height its text needs and the rest to other rows', () => {
    const prose = note('p', 0, 0, 12, 2) as Extract<BoardWidget, { type: 'note' }>;
    prose.spec.markdown = 'Counts lag about two minutes behind the depot scanners.';
    const b = board([prose, value('a', 0, 2, 12, 2)]);
    const [page] = layoutBoard(b, { width: 1200, height: 400 }, M).pages;
    const [p, a] = widgetsOf(page!);
    // Uniform rows would give each of the four rows (400 - 30) / 4 = 92.5 px.
    // One line of note text at 11.25 px needs about 16 px plus 10 px of padding.
    expect(p!.h).toBeLessThan(40);
    expect(p!.h).toBeGreaterThanOrEqual(M.headingHeight);
    // The value tile takes the freed room, up to the cap of 100 a row.
    expect(a!.h).toBeCloseTo(2 * 100 + 10);
  });

  it('keeps long prose at the height its lines need, at most a stretched row', () => {
    const prose = note('p', 0, 0, 3, 1) as Extract<BoardWidget, { type: 'note' }>;
    prose.spec.markdown = 'Parcel counts lag behind the scanners. '.repeat(12);
    const b = board([prose, value('a', 0, 1, 12, 3)]);
    const [page] = layoutBoard(b, { width: 1200, height: 400 }, M).pages;
    const [p] = widgetsOf(page!);
    expect(p!.h).toBeCloseTo((400 - 30) / 4);
  });

  it('gives one-row value tiles a readable minimum when rows are squeezed', () => {
    const tiles = [0, 1, 2, 3, 4, 5].map((i) => value(`v${i}`, 0, i, 6, 1));
    const b = board([...tiles, value('w', 6, 0, 6, 6), value('x', 0, 6, 12, 1)]);
    const { pages } = layoutBoard(b, { width: 1200, height: 420 }, M);
    for (const page of pages) {
      for (const f of widgetsOf(page)) {
        if (f.widget.id.startsWith('v')) expect(f.h).toBeGreaterThanOrEqual(M.valueRow - 1e-6);
      }
      expect(page.height).toBeLessThanOrEqual(420 + 1e-6);
    }
  });

  it('never makes a page of a heading note alone', () => {
    const b = board([value('a', 0, 0, 12, 5), label('n', 5), value('c', 0, 6, 12, 1)]);
    const { pages } = layoutBoard(b, { width: 1200, height: 300 }, M);
    for (const page of pages) {
      expect(widgetsOf(page).some((f) => f.widget.type !== 'note')).toBe(true);
    }
  });
});

describe('tabs', () => {
  it('lays out each tab from the top and marks its pages', () => {
    const tabbed = (w: BoardWidget, tabId: string) => ({ ...w, tabId }) as BoardWidget;
    const b = board(
      [
        tabbed(value('a', 0, 0, 12, 2), 'one'),
        tabbed(value('b', 0, 2, 12, 2), 'one'),
        tabbed(value('c', 0, 0, 12, 3), 'two'),
        // A widget with no tab joins the first.
        value('d', 0, 4, 12, 1),
      ],
      {
        tabs: [
          { id: 'one', name: 'One' },
          { id: 'two', name: 'Two' },
          { id: 'three', name: 'Empty' },
        ],
      },
    );
    const { pages } = layoutBoard(b, { width: 1200, height: 600 }, M);
    expect(pages.map((p) => [p.tab, p.dataIds])).toEqual([
      [0, ['a', 'b', 'd']],
      [1, ['c']],
    ]);
    expect(Math.min(...pages[1]!.frames.map((f) => f.y))).toBe(0);
  });
});

describe('free layout', () => {
  const free = (widgets: BoardWidget[], columns: number, rows: number) =>
    board(widgets, { layout: 'free', columns, rows });

  it('scales the board to the width when it fits the height', () => {
    const b = free([value('a', 0, 0, 50, 10), value('b', 50, 0, 50, 20)], 100, 20);
    const { pages } = layoutBoard(b, { width: 1000, height: 600 }, M);
    expect(pages).toHaveLength(1);
    const [a, bb] = widgetsOf(pages[0]!);
    expect(a).toMatchObject({ x: 0, y: 0, w: 500, h: 100 });
    expect(bb).toMatchObject({ x: 500, y: 0, w: 500, h: 200 });
  });

  it('fits a board a little taller than the screen whole, centered', () => {
    // At the width's scale it is 10 px per unit and 640 tall; 600 / 64 is 9.375 per unit.
    const b = free([value('a', 0, 0, 100, 64)], 100, 64);
    const { pages } = layoutBoard(b, { width: 1000, height: 600 }, M);
    expect(pages).toHaveLength(1);
    const [a] = widgetsOf(pages[0]!);
    expect(a!.h).toBeCloseTo(600);
    expect(a!.w).toBeCloseTo(937.5);
    expect(a!.x).toBeCloseTo(31.25);
  });

  it('cuts a much taller board at lines no widget crosses', () => {
    const b = free(
      [
        value('a', 0, 0, 100, 30),
        value('b', 0, 30, 50, 40),
        value('c', 50, 40, 50, 40), // crosses y = 70, so 70 is not a clean cut
        value('d', 0, 80, 100, 30),
        value('e', 0, 110, 100, 30),
      ],
      100,
      140,
    );
    // 10 px per unit, so a page holds 60 units: a (30) cannot take b and c along (50 more).
    const { pages } = layoutBoard(b, { width: 1000, height: 600 }, M);
    expect(pages.map((p) => p.dataIds)).toEqual([['a'], ['b', 'c'], ['d', 'e']]);
    // The second page starts at its own top, at the width's scale.
    const [bFrame, cFrame] = widgetsOf(pages[1]!);
    expect(bFrame).toMatchObject({ x: 0, y: 0, w: 500, h: 400 });
    expect(cFrame!.y).toBe(100);
  });
});

describe('one page', () => {
  it('holds an ordered board that would take several pages to one', () => {
    const b = board([
      group('tall', 0, 6, [
        value('a', 0, 0, 12, 2),
        value('b', 0, 2, 6, 2),
        value('c', 6, 2, 6, 2),
        value('d', 0, 4, 12, 2),
      ]),
    ]);
    expect(layoutBoard(b, { width: 1200, height: 200 }, M).pages.length).toBeGreaterThan(1);
    const { pages } = layoutBoard(b, { width: 1200, height: 200 }, M, 'one');
    expect(pages).toHaveLength(1);
    expect(pages[0]!.dataIds).toEqual(['a', 'b', 'c', 'd']);
    expect(pages[0]!.height).toBeLessThanOrEqual(200 + 1e-6);
    for (const f of pages[0]!.frames) {
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.y + f.h).toBeLessThanOrEqual(200 + 1e-6);
    }
    // Rows keep their order down the page.
    const y = Object.fromEntries(widgetsOf(pages[0]!).map((f) => [f.key, f.y]));
    expect(y.a).toBeLessThan(y.b!);
    expect(y.b).toBe(y.c);
    expect(y.b).toBeLessThan(y.d!);
  });

  it('gives each tab of a tabbed board one page', () => {
    const b = board(
      [
        { ...value('a', 0, 0, 12, 6), tabId: 'one' },
        { ...value('b', 0, 6, 12, 6), tabId: 'one' },
        { ...value('c', 0, 0, 12, 6), tabId: 'two' },
      ],
      {
        tabs: [
          { id: 'one', name: 'One' },
          { id: 'two', name: 'Two' },
        ],
      },
    );
    expect(layoutBoard(b, { width: 1200, height: 200 }, M).pages.length).toBeGreaterThan(2);
    const { pages } = layoutBoard(b, { width: 1200, height: 200 }, M, 'one');
    expect(pages.map((p) => [p.tab, p.dataIds])).toEqual([
      [0, ['a', 'b']],
      [1, ['c']],
    ]);
  });

  it('fits a free board of any height whole', () => {
    const b = board([value('a', 0, 0, 100, 30), value('b', 0, 30, 100, 110)], {
      layout: 'free',
      columns: 100,
      rows: 140,
    });
    expect(layoutBoard(b, { width: 1000, height: 600 }, M).pages).toHaveLength(2);
    const { pages } = layoutBoard(b, { width: 1000, height: 600 }, M, 'one');
    expect(pages).toHaveLength(1);
    const [a, bb] = widgetsOf(pages[0]!);
    expect(a!.y).toBe(0);
    expect(bb!.y + bb!.h).toBeCloseTo(600);
  });
});

describe('onePageScale', () => {
  it('keeps the largest scale when the board already fits', () => {
    expect(onePageScale(1, 0.25, () => true)).toBe(1);
  });
  it('finds the largest scale that fits', () => {
    expect(onePageScale(1, 0.25, (s) => s <= 0.6)).toBeCloseTo(0.6, 2);
  });
  it('stops at the smallest scale when nothing fits', () => {
    expect(onePageScale(1, 0.25, () => false)).toBe(0.25);
  });
  it('shrinks the rem until a tall ordered board is one page', () => {
    const b = board([value('a', 0, 0, 12, 4), value('b', 0, 4, 12, 4), value('c', 0, 8, 12, 4)]);
    const size = { width: 1200, height: 300 };
    const at = (s: number) => layoutBoard(b, size, metricsFor(16 * s));
    expect(at(1).pages.length).toBeGreaterThan(1);
    const scale = onePageScale(1, 0.25, (s) => onePagePerTab(at(s)));
    expect(scale).toBeLessThan(1);
    expect(at(scale).pages).toHaveLength(1);
  });
});

describe('balancedBreaks', () => {
  it('keeps one row when the groups fit', () => {
    expect(balancedBreaks([100, 200, 300], 10, 620)).toEqual([]);
  });
  it('breaks into the fewest rows, as even as the groups allow', () => {
    // 100 + 300 + 250 + 350 with three separators is 1030. Filling the first
    // row to 700 would leave 350 alone; 410 and 610 is the even split.
    expect(balancedBreaks([100, 300, 250, 350], 10, 700)).toEqual([2]);
  });
  it('uses a third row only when two cannot hold the groups', () => {
    expect(balancedBreaks([300, 300, 300, 300, 300], 10, 620)).toEqual([2, 4]);
  });
  it('gives a group wider than the limit a row of its own', () => {
    expect(balancedBreaks([100, 900, 100], 10, 500)).toEqual([1, 2]);
  });
});

describe('onePagePerTab', () => {
  const page = (tab?: number) => ({ frames: [], width: 0, height: 0, dataIds: [], tab });
  it('counts pages tab by tab, or for the one tab asked about', () => {
    expect(onePagePerTab({ pages: [page(), page()] })).toBe(false);
    expect(onePagePerTab({ pages: [page(0), page(1)] })).toBe(true);
    expect(onePagePerTab({ pages: [page(0), page(1), page(1)] })).toBe(false);
    expect(onePagePerTab({ pages: [page(0), page(1), page(1)] }, 0)).toBe(true);
  });
});

describe('free layout in a short window', () => {
  it('keeps a board up to twice the height of the screen whole', () => {
    // A 16:9 board in a window with browser bars: 9.1 px per unit by height, 11.5 by width.
    const b = board([value('a', 0, 0, 162, 10), value('b', 0, 15, 162, 75)], {
      layout: 'free',
      columns: 162,
      rows: 90,
    });
    expect(layoutBoard(b, { width: 1858, height: 819 }, M).pages).toHaveLength(1);
  });
});

describe('solveRow', () => {
  it('finds the common height that fills the room above each floor', () => {
    expect(solveRow(300, [0, 0, 0], 200, 5)).toBeCloseTo(100);
    expect(solveRow(300, [150, 0, 0], 200, 5)).toBeCloseTo(75);
    expect(solveRow(1000, [0, 0], 200, 5)).toBe(200);
    expect(solveRow(10, [50, 0], 200, 5)).toBe(5);
  });
});

describe('metrics', () => {
  it('gives compact density shorter rows', () => {
    const roomy = metricsFor(16, 'comfortable');
    const compact = metricsFor(16, 'compact');
    expect(compact.minRow).toBeLessThan(roomy.minRow);
    expect(roomy.gap).toBe(28);
  });
});
