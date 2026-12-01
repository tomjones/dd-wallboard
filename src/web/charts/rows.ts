/**
 * How a list fits its rows into a tile. Under `all` the rows get shorter, and
 * a top list wraps into columns, so that every row shows; a row is left out
 * only when the rows would be too small to read. Under `top` the rows keep
 * their comfortable height and the last line says how many were left out.
 */
import { createContext, useContext } from 'react';

export type ListMode = 'all' | 'top';

export const ListModeContext = createContext<ListMode>('all');

export function useListMode(): ListMode {
  return useContext(ListModeContext);
}

/** The shortest a list row gets under `all`, in rem: 12px type on a 1080p screen. */
export const FLOOR_ROW_REM = 1.125;
/** The smallest type a shortened row is set in, in rem. */
export const FLOOR_TYPE_REM = 0.75;

export interface RowFit {
  visible: number;
  hidden: number;
  rowHeight: number;
}

/**
 * How many rows fit, and how tall each is: rows share the height between a
 * comfortable minimum and a maximum. When they do not all fit, they shrink as
 * far as `floorRow` if one is given; past that, or without one, the last line
 * says how many more there are.
 */
export function fitRows(
  count: number,
  height: number,
  minRow: number,
  maxRow: number,
  moreHeight: number,
  floorRow?: number,
): RowFit {
  if (count <= 0) return { visible: 0, hidden: 0, rowHeight: minRow };
  if (count * minRow <= height) {
    return { visible: count, hidden: 0, rowHeight: Math.min(maxRow, height / count) };
  }
  const least = floorRow !== undefined ? Math.min(floorRow, minRow) : minRow;
  if (count * least <= height + 1e-6) {
    return { visible: count, hidden: 0, rowHeight: height / count };
  }
  const visible = Math.min(count, Math.max(1, Math.floor((height - moreHeight) / least)));
  return { visible, hidden: count - visible, rowHeight: least };
}

export interface ColumnFit extends RowFit {
  columns: number;
  /** Rows in each column. */
  perColumn: number;
}

export interface ColumnRules {
  /** The comfortable least and the most a row gets. */
  minRow: number;
  maxRow: number;
  /** Rows shrink this far in fewer columns before another column is added. */
  tightRow: number;
  /** The least a row gets in the most columns, before rows are left out. */
  floorRow: number;
  /** The least width of a column, and the gutter between two. */
  minColumn: number;
  gap: number;
  maxColumns: number;
  moreHeight: number;
}

/**
 * Rows wrapped into as few columns as show them all: one column while the rows
 * stay above `tightRow`, then more columns, then rows as short as `floorRow`.
 */
export function fitColumns(
  count: number,
  width: number,
  height: number,
  rules: ColumnRules,
): ColumnFit {
  const { minRow, maxRow, tightRow, floorRow, minColumn, gap, maxColumns, moreHeight } = rules;
  if (count <= 0) return { visible: 0, hidden: 0, rowHeight: minRow, columns: 1, perColumn: 0 };
  const most = Math.max(
    1,
    Math.min(maxColumns, count, Math.floor((width + gap) / (minColumn + gap))),
  );
  for (let columns = 1; columns <= most; columns++) {
    const perColumn = Math.ceil(count / columns);
    const rowHeight = height / perColumn;
    const enough = columns < most ? Math.min(tightRow, minRow) : Math.min(floorRow, minRow);
    if (rowHeight + 1e-6 >= enough) {
      return {
        visible: count,
        hidden: 0,
        rowHeight: Math.min(maxRow, rowHeight),
        columns,
        perColumn,
      };
    }
  }
  const least = Math.min(floorRow, minRow);
  const perColumn = Math.max(1, Math.floor((height - moreHeight) / least));
  const visible = Math.min(count, perColumn * most);
  return { visible, hidden: count - visible, rowHeight: least, columns: most, perColumn };
}

/** The type size for a row of this height: `base` at a comfortable height, smaller in a short row. */
export function rowType(rowHeight: number, base: number, rem: number): number {
  return Math.min(base, Math.max(FLOOR_TYPE_REM * rem, 0.56 * rowHeight));
}
