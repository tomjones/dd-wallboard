import { useMemo } from 'react';
import { formatValue } from '../../../shared/format';
import { rampColor } from '../../theme/colors';
import type { WidgetProps } from '../types';
import { hexPoints, packHexes } from './hexpack';
import { ScaleLegend, rampPosition } from './ScaleLegend';
import { Empty, useRem } from './util';

/**
 * Hosts as hexagons packed into the box, grouped under small labels when the
 * author grouped them, colored by value along the palette's ramp.
 */
export function HostmapBody({ widget, data, width, height, theme }: WidgetProps<'hostmap'>) {
  const rem = useRem();
  const { palette, flip } = widget.spec;
  const nodes = data.nodes;

  const values = nodes.flatMap((node) => (node.value === null ? [] : [node.value]));
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;

  const groups = useMemo(() => {
    const grouped = nodes.some((node) => node.group);
    const byGroup = new Map<string | undefined, typeof nodes>();
    for (const node of nodes) {
      const key = grouped ? (node.group ?? 'Ungrouped') : undefined;
      const list = byGroup.get(key) ?? [];
      list.push(node);
      byGroup.set(key, list);
    }
    // Hottest first inside a group, so the high values gather at the start.
    const sorted = [...byGroup.entries()].map(([name, list]) => ({
      name,
      nodes: [...list].sort(
        (a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity) || a.name.localeCompare(b.name),
      ),
    }));
    return grouped
      ? sorted.sort(
          (a, b) => b.nodes.length - a.nodes.length || String(a.name).localeCompare(String(b.name)),
        )
      : sorted;
  }, [nodes]);

  if (nodes.length === 0) {
    return (
      <div style={{ width, height, position: 'relative' }}>
        <Empty>No hosts report in this window</Empty>
      </div>
    );
  }

  const legendH = values.length > 0 && height >= 5 * rem ? 1.75 * rem : 0;
  const named = groups.some((group) => group.name !== undefined);
  const boxH = Math.max(0, height - legendH);
  // A tall tile gets larger hexagons, up to a cap, so a few hosts fill the space they have.
  const maxR = Math.min(3.5 * rem, Math.max(2.25 * rem, boxH / 8));
  const layout = packHexes(
    groups.map((group) => ({
      ...(group.name !== undefined ? { name: group.name } : {}),
      count: group.nodes.length,
    })),
    width,
    boxH,
    {
      labelHeight: named ? 1.375 * rem : 0,
      gap: named ? 1.25 * rem : 0,
      maxR,
      minR: 3,
      minSlotWidth: named ? 6 * rem : 0,
    },
  );
  // A gap in the wall color between neighbors.
  const inset = Math.max(1, Math.min(3, layout.r * 0.1));
  const drawR = Math.max(1, layout.r - inset);
  // The packed hexagons sit in the middle of the space above the legend.
  const offsetY = Math.max(0, (boxH - layout.height) / 2);
  const offsetX = named ? 0 : Math.max(0, (width - layout.width) / 2);

  return (
    <div className="ow-hostmap" style={{ width, height }}>
      <svg width={width} height={boxH} className="ow-hostmap__svg">
        <g transform={`translate(${offsetX},${offsetY})`}>
          {layout.groups.map((group, g) => {
            const source = groups.find((item) => item.name === group.name) ?? groups[g]!;
            return (
              <g key={group.name ?? g} transform={`translate(${group.x},${group.y})`}>
                {group.name !== undefined && (
                  <foreignObject x={0} y={0} width={group.width} height={group.labelHeight}>
                    <div className="ow-hostmap__label">
                      <span className="ow-hostmap__name">{group.name}</span>
                      <span className="ow-hostmap__count tabular">{source.nodes.length}</span>
                    </div>
                  </foreignObject>
                )}
                {group.cells.map((cell, i) => {
                  const node = source.nodes[i]!;
                  const fill =
                    node.value === null
                      ? 'var(--track)'
                      : rampColor(theme, palette, rampPosition(node.value, min, max, flip));
                  return (
                    <polygon
                      key={node.name}
                      points={hexPoints(cell.cx, cell.cy, drawR)}
                      style={{ fill }}
                    >
                      <title>
                        {node.name}: {formatValue(node.value, data.unit).text}
                      </title>
                    </polygon>
                  );
                })}
              </g>
            );
          })}
        </g>
      </svg>
      {legendH > 0 && (
        <div className="ow-hostmap__legend" style={{ height: legendH }}>
          <ScaleLegend
            min={min}
            max={max}
            unit={data.unit}
            palette={palette}
            flip={flip}
            theme={theme}
          />
        </div>
      )}
    </div>
  );
}
