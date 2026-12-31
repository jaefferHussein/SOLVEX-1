"use client";
import { useState } from "react";

type Point = { label: string; full: string; value: number };

/** One measure over time. Hover, tap or tab to a column for its number; the table below the charts has them all. */
export function ColumnChart({ title, unit, points, top, ticks }: { title: string; unit: string; points: Point[]; top: number; ticks: string[] }) {
  const [on, setOn] = useState<number | null>(null);
  const max = Math.max(...points.map((p) => p.value));
  const peak = max > 0 ? points.findIndex((p) => p.value === max) : -1;
  const every = Math.ceil(points.length / 6);
  const now = on === null ? null : points[on]!;
  const text = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return (
    <figure className="panel p-5">
      <figcaption className="mb-4 flex min-h-11 flex-wrap items-baseline justify-between gap-x-4"><h3>{title}</h3><span className="hint" aria-live="polite">{now ? <><b className="text-ink">{text(now.value)} {unit}</b>, {now.full}</> : " "}</span></figcaption>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div className="relative h-40 min-w-8 text-right text-xs text-muted" aria-hidden><span className="invisible">{ticks[2]}</span>{ticks.map((t, i) => <span key={i} className="absolute right-0 translate-y-1/2" style={{ bottom: `${i * 50}%` }}>{t}</span>)}</div>
        <div className="relative h-40" onPointerLeave={() => setOn(null)}>
          {[0, 50, 100].map((b) => <div key={b} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${b}%` }} aria-hidden />)}
          <div className="absolute inset-0 flex items-stretch">
            {points.map((p, i) => (
              <button key={p.full} type="button" className="group relative min-w-0 flex-1 cursor-default" aria-label={`${p.full}: ${text(p.value)} ${unit}`} onPointerEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)}>
                <span className={`absolute bottom-0 left-1/2 w-[calc(100%-2px)] max-w-6 -translate-x-1/2 rounded-t-[4px] transition-colors ${on === i ? "bg-brand" : "bg-chart"}`} style={{ height: p.value > 0 ? `max(3px, ${(p.value / top) * 100}%)` : 0 }} />
                {i === peak && on === null && <span className={`absolute text-xs font-semibold whitespace-nowrap ${i > points.length * 0.8 ? "right-0" : i < points.length * 0.2 ? "left-0" : "left-1/2 -translate-x-1/2"}`} style={{ bottom: `calc(${(p.value / top) * 100}% + 4px)` }}>{text(p.value)}</span>}
              </button>
            ))}
          </div>
        </div>
        <span />
        <div className="mt-2 flex text-xs text-muted" aria-hidden>{points.map((p, i) => <span key={p.full} className="relative h-4 min-w-0 flex-1">{(i % every === 0 && (points.length - i > every / 2 || points.length <= 6)) && <span className={`absolute whitespace-nowrap ${points.length > 12 ? "left-0" : "left-1/2 -translate-x-1/2"}`}>{p.label}</span>}</span>)}</div>
      </div>
    </figure>
  );
}
