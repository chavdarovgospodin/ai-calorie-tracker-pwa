'use client';

import { useEffect, useRef, useState } from 'react';
import type { WeightEntry } from '@/lib/types';
import { useLocale } from '@/lib/locale-context';

interface WeightChartProps {
  entries: WeightEntry[]; // ascending by date
  goalWeight: number | null;
}

const HEIGHT = 168;
const PAD = { top: 12, right: 12, bottom: 22, left: 34 };
// Line colour validated against the #111118 card surface (dark lightness band + ≥3:1).
const LINE = '#6366f1';
const SURFACE = '#111118';
const GRID = '#1E1E2E';
const MUTED = '#64748B';

const toTime = (date: string) => new Date(date + 'T00:00:00').getTime();

/**
 * Weight over time. The x-axis is proportional to real time, so irregular logging
 * (e.g. once a week) still shows the true pace of change. Goal weight is a labelled
 * reference line. Tap/hover snaps a crosshair to the nearest entry.
 */
export default function WeightChart({ entries, goalWeight }: WeightChartProps) {
  const { t } = useLocale();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const weights = entries.map((e) => Number(e.weight));
  const values = goalWeight != null ? [...weights, goalWeight] : weights;
  const yMin = Math.floor(Math.min(...values) - 1);
  // Even span → the middle gridline sits exactly halfway, on a whole number.
  const rawMax = Math.ceil(Math.max(...values) + 1);
  const yMax = (rawMax - yMin) % 2 === 0 ? rawMax : rawMax + 1;
  const t0 = toTime(entries[0].date);
  const t1 = toTime(entries[entries.length - 1].date);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (date: string) =>
    PAD.left +
    (t1 === t0 ? plotW / 2 : ((toTime(date) - t0) / (t1 - t0)) * plotW);
  const y = (w: number) => PAD.top + ((yMax - w) / (yMax - yMin)) * plotH;

  const ticks = [yMin, (yMin + yMax) / 2, yMax];
  const points = entries.map((e) => ({ x: x(e.date), y: y(Number(e.weight)) }));
  const path = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');

  const fmtDate = (date: string, withYear = false) =>
    new Date(date + 'T00:00:00').toLocaleDateString(t.dateLocale, {
      day: 'numeric',
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });

  function handlePointer(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left + PAD.left;
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.x - px) < Math.abs(points[nearest].x - px)) nearest = i;
    });
    setActive(nearest);
  }

  const activeEntry = active != null ? entries[active] : null;
  const activePoint = active != null ? points[active] : null;

  return (
    <div ref={wrapRef} className="relative w-full select-none">
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={t.weightLog}
          className="block"
        >
          {/* Recessive hairline grid + y labels */}
          {ticks.map((v) => (
            <g key={v}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(v)}
                y2={y(v)}
                stroke={GRID}
                strokeWidth={1}
              />
              <text
                x={PAD.left - 6}
                y={y(v)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={10}
                fill={MUTED}
              >
                {v}
              </text>
            </g>
          ))}

          {/* Goal weight reference line */}
          {goalWeight != null && (
            <g>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(goalWeight)}
                y2={y(goalWeight)}
                stroke={MUTED}
                strokeWidth={1}
              />
              <text
                x={width - PAD.right}
                y={y(goalWeight) - 4}
                textAnchor="end"
                fontSize={10}
                fill={MUTED}
              >
                {t.goalWeight} {goalWeight} {t.kg}
              </text>
            </g>
          )}

          {/* First / last date */}
          <text
            x={PAD.left}
            y={HEIGHT - 6}
            fontSize={10}
            fill={MUTED}
            textAnchor="start"
          >
            {fmtDate(entries[0].date)}
          </text>
          {entries.length > 1 && (
            <text
              x={width - PAD.right}
              y={HEIGHT - 6}
              fontSize={10}
              fill={MUTED}
              textAnchor="end"
            >
              {fmtDate(entries[entries.length - 1].date)}
            </text>
          )}

          {/* Series */}
          <path
            d={path}
            fill="none"
            stroke={LINE}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {points.map((p, i) => (
            <circle
              key={entries[i].id}
              cx={p.x}
              cy={p.y}
              r={4}
              fill={LINE}
              stroke={SURFACE}
              strokeWidth={2}
            />
          ))}

          {/* Crosshair */}
          {activePoint && (
            <g pointerEvents="none">
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={PAD.top}
                y2={HEIGHT - PAD.bottom}
                stroke={MUTED}
                strokeWidth={1}
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r={6}
                fill={LINE}
                stroke={SURFACE}
                strokeWidth={2}
              />
            </g>
          )}

          {/* Hit area — larger than the marks; the crosshair finds the nearest X */}
          <rect
            x={PAD.left}
            y={0}
            width={plotW}
            height={HEIGHT}
            fill="transparent"
            onPointerMove={handlePointer}
            onPointerDown={handlePointer}
            onPointerLeave={() => setActive(null)}
            style={{ touchAction: 'pan-y' }}
          />
        </svg>
      )}

      {activeEntry && activePoint && (
        <div
          className="absolute pointer-events-none bg-[#0A0A0F] border border-[#1E1E2E] rounded-lg px-2 py-1 text-xs whitespace-nowrap"
          style={{
            top: -4,
            left: Math.min(Math.max(activePoint.x, 60), width - 60),
            transform: 'translate(-50%, -100%)',
          }}
        >
          <span className="text-[#64748B]">
            {fmtDate(activeEntry.date, true)}
          </span>{' '}
          <span className="font-semibold text-[#F8FAFC] tabular-nums">
            {Number(activeEntry.weight)} {t.kg}
          </span>
        </div>
      )}
    </div>
  );
}
