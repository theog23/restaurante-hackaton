"use client";

import { useCallback, useRef } from "react";

export interface TableShape {
  id: string;
  label: string;
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
  shape: "rect" | "circle";
  rotation: number;
  seats: number;
}

interface Props {
  perimeter: [number, number][];
  tables: TableShape[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
  onMove: (id: string, pos_x: number, pos_y: number) => void;
}

interface DragState {
  ids: string[];
  startPointer: { x: number; y: number };
  startPositions: Map<string, { x: number; y: number }>;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

export default function TopDownEditor({
  perimeter,
  tables,
  selectedIds,
  onSelectionChange,
  onMove,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const toSvgPoint = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const screenCTM = svg.getScreenCTM();
    if (!screenCTM) return { x: 0, y: 0 };
    const transformed = pt.matrixTransform(screenCTM.inverse());
    return { x: transformed.x, y: transformed.y };
  }, []);

  function handleBackgroundPointerDown() {
    onSelectionChange([]);
  }

  function handlePointerDown(e: React.PointerEvent, table: TableShape) {
    e.stopPropagation();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;

    let nextSelection: string[];
    if (additive) {
      nextSelection = selectedIds.includes(table.id)
        ? selectedIds.filter((id) => id !== table.id)
        : [...selectedIds, table.id];
    } else if (selectedIds.includes(table.id) && selectedIds.length > 1) {
      nextSelection = selectedIds; // dragging an already-selected group keeps it together
    } else {
      nextSelection = [table.id];
    }
    onSelectionChange(nextSelection);

    if (!nextSelection.includes(table.id)) {
      dragRef.current = null;
      return;
    }

    const p = toSvgPoint(e.clientX, e.clientY);
    const startPositions = new Map<string, { x: number; y: number }>();
    for (const t of tables) {
      if (nextSelection.includes(t.id)) {
        startPositions.set(t.id, { x: t.pos_x, y: t.pos_y });
      }
    }
    dragRef.current = { ids: nextSelection, startPointer: p, startPositions };
    (e.target as Element).setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const p = toSvgPoint(e.clientX, e.clientY);
    const dx = p.x - drag.startPointer.x;
    const dy = p.y - drag.startPointer.y;
    for (const id of drag.ids) {
      const start = drag.startPositions.get(id);
      if (!start) continue;
      onMove(id, clamp(start.x + dx, 2, 98), clamp(start.y + dy, 2, 98));
    }
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  const perimeterPoints = perimeter.map(([x, y]) => `${x},${y}`).join(" ");

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 100 100"
      className="aspect-square w-full touch-none rounded-lg border border-zinc-200 bg-zinc-50"
      onPointerDown={handleBackgroundPointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {perimeterPoints && (
        <polygon points={perimeterPoints} fill="#ffffff" stroke="#a1a1aa" strokeWidth={0.5} />
      )}
      {tables.map((t) => {
        const isSelected = selectedIds.includes(t.id);
        const fill = isSelected ? "#18181b" : "#6366f1";
        const stroke = isSelected ? "#f59e0b" : "#4338ca";
        const strokeWidth = isSelected ? 0.8 : 0.3;
        return (
          <g key={t.id} transform={`rotate(${t.rotation} ${t.pos_x} ${t.pos_y})`}>
            {t.shape === "circle" ? (
              <circle
                cx={t.pos_x}
                cy={t.pos_y}
                r={Math.min(t.width, t.height) / 2}
                fill={fill}
                stroke={stroke}
                strokeWidth={strokeWidth}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => handlePointerDown(e, t)}
              />
            ) : (
              <rect
                x={t.pos_x - t.width / 2}
                y={t.pos_y - t.height / 2}
                width={t.width}
                height={t.height}
                rx={0.8}
                fill={fill}
                stroke={stroke}
                strokeWidth={strokeWidth}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => handlePointerDown(e, t)}
              />
            )}
            <text
              x={t.pos_x}
              y={t.pos_y}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={3}
              fill="white"
              className="pointer-events-none select-none"
            >
              {t.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
