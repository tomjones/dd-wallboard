import { describe, expect, it } from 'vitest';
import {
  fitListRows,
  fitRowCount,
  newestFirst,
  planColumns,
  streamTime,
} from '../../src/web/widgets/other/streamLayout';
import { bestSingle, blockSize, hexPoints, packHexes } from '../../src/web/widgets/other/hexpack';

describe('stream row fitting', () => {
  it('keeps only whole rows', () => {
    expect(fitRowCount(30, 250, 32)).toBe(7);
    expect(fitRowCount(30, 256, 32)).toBe(8);
    expect(fitRowCount(3, 256, 32)).toBe(3);
  });

  it('leaves room for a header', () => {
    expect(fitRowCount(30, 256, 32, 24)).toBe(7);
  });

  it('shows nothing when not even one row fits', () => {
    expect(fitRowCount(10, 20, 32)).toBe(0);
    expect(fitRowCount(0, 500, 32)).toBe(0);
  });

  it('gives up one row to say how many more there are', () => {
    expect(fitListRows(5, 160, 32, 24)).toEqual({ visible: 5, hidden: 0 });
    expect(fitListRows(20, 160, 32, 24)).toEqual({ visible: 4, hidden: 16 });
  });

  it('orders rows newest first and keeps ties stable', () => {
    const rows = [
      { id: 'a', time: 1, message: '' },
      { id: 'b', time: 3, message: '' },
      { id: 'c', time: 3, message: '' },
      { id: 'd', time: 2, message: '' },
    ];
    expect(newestFirst(rows).map((row) => row.id)).toEqual(['b', 'c', 'd', 'a']);
  });

  it('writes a clock time today and a date otherwise', () => {
    const now = new Date(2026, 10, 30, 15, 0, 0).getTime();
    const today = streamTime(new Date(2026, 10, 30, 9, 5, 7).getTime(), now);
    expect(today).toMatch(/9.05.07|09.05.07/);
    const earlier = streamTime(new Date(2026, 10, 28, 9, 5, 7).getTime(), now);
    expect(earlier).toMatch(/28/);
    expect(earlier).not.toMatch(/:07/);
  });

  it('adds origin and extra columns only while the message keeps its width', () => {
    const base = {
      gap: 10,
      bar: 3,
      time: 80,
      origin: 100,
      showMessage: true,
      messageMin: 300,
      extras: [
        { key: 'status', width: 50 },
        { key: 'region', width: 80 },
      ],
    };
    expect(planColumns({ ...base, width: 400 })).toMatchObject({ showOrigin: false, extras: [] });
    expect(planColumns({ ...base, width: 520 })).toMatchObject({ showOrigin: true, extras: [] });
    expect(planColumns({ ...base, width: 580 })).toMatchObject({
      showOrigin: true,
      extras: ['status'],
    });
    const wide = planColumns({ ...base, width: 1000 });
    expect(wide.extras).toEqual(['status', 'region']);
    expect(wide.template).toBe('3px 80px 100px minmax(0, 1fr) 50px 80px');
  });

  it('lets the last column stretch when the message is hidden', () => {
    const plan = planColumns({
      width: 600,
      gap: 10,
      bar: 3,
      time: 80,
      origin: 0,
      showMessage: false,
      messageMin: 300,
      extras: [
        { key: 'a', width: 60 },
        { key: 'b', width: 60 },
      ],
    });
    expect(plan.template).toBe('3px 80px 60px minmax(0, 1fr)');
  });
});

describe('hex packing', () => {
  const SQRT3 = Math.sqrt(3);

  it('measures a block of hexagons', () => {
    expect(blockSize(1, 1, 10)).toEqual({ width: SQRT3 * 10, height: 20 });
    const two = blockSize(4, 2, 10);
    expect(two.width).toBeCloseTo(2.5 * SQRT3 * 10);
    expect(two.height).toBeCloseTo(35);
  });

  it('chooses the column count that gives the largest hexagons', () => {
    const wide = bestSingle(12, 1200, 100);
    const tall = bestSingle(12, 100, 1200);
    expect(wide.cols).toBeGreaterThan(tall.cols);
    expect(wide.r).toBeGreaterThan(0);
  });

  it('keeps every hexagon inside the box', () => {
    for (const [count, width, height] of [
      [1, 300, 200],
      [7, 300, 200],
      [64, 900, 250],
      [420, 900, 400],
      [1000, 400, 300],
    ] as const) {
      const layout = packHexes([{ count }], width, height);
      const cells = layout.groups.flatMap((group) => group.cells);
      expect(cells).toHaveLength(count);
      for (const cell of cells) {
        expect(cell.cx - (SQRT3 / 2) * layout.r).toBeGreaterThanOrEqual(-1e-6);
        expect(cell.cx + (SQRT3 / 2) * layout.r).toBeLessThanOrEqual(width + 1e-6);
        expect(cell.cy - layout.r).toBeGreaterThanOrEqual(-1e-6);
        expect(cell.cy + layout.r).toBeLessThanOrEqual(height + 1e-6);
      }
    }
  });

  it('caps the radius so a few hosts stay modest', () => {
    expect(packHexes([{ count: 3 }], 1000, 1000, { maxR: 30 }).r).toBe(30);
  });

  it('lays out named groups without overlap, each under its label', () => {
    const groups = [
      { name: 'eu-west-1a', count: 87 },
      { name: 'eu-west-1b', count: 38 },
      { name: 'eu-west-1c', count: 18 },
      { name: 'eu-north-1a', count: 7 },
    ];
    const width = 1100;
    const height = 380;
    const layout = packHexes(groups, width, height, { labelHeight: 22, gap: 20, minSlotWidth: 90 });
    expect(layout.groups.map((group) => group.name)).toEqual(groups.map((group) => group.name));
    expect(layout.height).toBeLessThanOrEqual(height + 1e-6);
    const boxes = layout.groups.map((group) => {
      const xs = group.cells.map((cell) => group.x + cell.cx);
      const ys = group.cells.map((cell) => group.y + cell.cy);
      return {
        left: Math.min(...xs) - layout.r,
        right: Math.max(...xs) + layout.r,
        top: group.y,
        bottom: Math.max(...ys) + layout.r,
        firstCellTop: Math.min(...ys) - layout.r,
      };
    });
    boxes.forEach((box, i) => {
      expect(box.right).toBeLessThanOrEqual(width + 1);
      expect(box.firstCellTop).toBeGreaterThanOrEqual(box.top + 22 - 1e-6);
      boxes.slice(i + 1).forEach((other) => {
        const apart =
          box.right <= other.left + 1e-6 ||
          other.right <= box.left + 1e-6 ||
          box.bottom <= other.top + 1e-6 ||
          other.bottom <= box.top + 1e-6;
        expect(apart).toBe(true);
      });
    });
  });

  it('gives a smaller common radius when more hosts share the box', () => {
    const few = packHexes(
      [
        { name: 'a', count: 10 },
        { name: 'b', count: 10 },
      ],
      600,
      300,
      {
        labelHeight: 20,
        gap: 16,
      },
    );
    const many = packHexes(
      [
        { name: 'a', count: 200 },
        { name: 'b', count: 200 },
      ],
      600,
      300,
      {
        labelHeight: 20,
        gap: 16,
      },
    );
    expect(many.r).toBeLessThan(few.r);
    expect(many.height).toBeLessThanOrEqual(300 + 1e-6);
  });

  it('draws a pointy-top hexagon', () => {
    const points = hexPoints(0, 0, 10).split(' ');
    expect(points).toHaveLength(6);
    expect(points[0]).toBe('0.00,-10.00');
  });
});
